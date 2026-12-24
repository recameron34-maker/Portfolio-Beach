import { randomUUID } from 'node:crypto';
import { sql } from 'drizzle-orm';
import type { CapitalNoticeState } from '@pb/contracts';
import { schema, SYSTEM_USER_ID } from '@pb/db';
import { attempt, capitalNoticeMachine } from '@pb/workflows';
import { inChunks, updateEach } from '../common/batch.js';
import { workflowProblem } from '../common/problem.js';
import { holderName, keyOf } from './model.js';
import type { NoticeOnRecord, NoticeWrite } from './model.js';
import { noted } from './write-flows.js';
import { notWritten } from './work.js';
import type { ApprovedRow, Work } from './work.js';

/*
 * The capital notices of an approval, written to mon.capital_notice inside the system step. One is
 * opened at the start of its workflow and taken on to where operations review it (docs/18 section
 * 3). One that is put right stays in the state its form was compared in: a notice somebody has
 * moved on meanwhile is not touched.
 */

const TABLE = 'mon.capital_notice';
const SAID = ['noticeType', 'issueDate', 'dueDate', 'amount'] as const;

interface NoticeToWrite {
  write: NoticeWrite;
  row: ApprovedRow;
}
interface Correction extends NoticeToWrite {
  corrects: NoticeOnRecord;
}

export async function writeNotices(work: Work): Promise<void> {
  const added: NoticeToWrite[] = [];
  const corrected: Correction[] = [];
  for (const row of work.approval.rows)
    for (const write of row.writes) {
      if (write.what !== 'notice') continue;
      if (write.corrects === null) added.push({ write, row });
      else corrected.push({ write, row, corrects: write.corrects });
    }
  await addNotices(work, added);
  await correctNotices(work, corrected);
}

const OPENS_AT = capitalNoticeMachine.initial;

/** The step a document's extraction takes for any other notice: this one was read in its row. */
function readInItsRow(): CapitalNoticeState {
  const read = attempt(capitalNoticeMachine, OPENS_AT, 'extract', {
    actorId: SYSTEM_USER_ID,
    actorRoles: ['service'],
    record: { rowApproved: true },
  });
  if (!read.ok) throw workflowProblem(read);
  return read.to;
}

async function addNotices(work: Work, notices: readonly NoticeToWrite[]): Promise<void> {
  const { tx, currency } = work.approval;
  const all = notices.map((notice) => ({ ...notice, id: randomUUID() }));
  const state = readInItsRow();
  for (const batch of inChunks(all))
    await tx.insert(schema.capitalNotice).values(
      batch.map(({ id, write, row }) => ({
        id,
        ...keyOf(write.holder),
        // The place on it is on the row that names the notice (records.ts).
        sourceDocumentId: work.lineage(row).sourceDocumentId,
        vehicleId: write.holder.vehicle.id,
        noticeType: write.noticeType,
        issueDate: write.issueDate,
        dueDate: write.dueDate,
        amount: write.amount,
        currency: row.currency ?? currency,
        state,
      })),
    );
  for (const { id, write, row } of all) {
    work.figures.set(row, id);
    work.event('capital_notice.create', TABLE, id, row, {
      about: holderName(write.holder),
      state: OPENS_AT,
      ...Object.fromEntries(SAID.map((key) => [key, { before: null, after: write[key] }])),
      ...noted(row),
    });
    work.event('capital_notice.extract', TABLE, id, row, {
      state: { before: OPENS_AT, after: state },
    });
  }
}

async function correctNotices(work: Work, notices: readonly Correction[]): Promise<void> {
  const changed = await updateEach(
    work.approval.tx,
    (list) => sql`
      update mon.capital_notice n
         set investment_id = x.investment_id, commitment_id = x.commitment_id,
             vehicle_id = x.vehicle_id, notice_type = x.notice_type, issue_date = x.issue_date,
             due_date = x.due_date, amount = x.amount, currency = x.currency,
             source_document_id = coalesce(x.source_document_id, n.source_document_id)
        from jsonb_to_recordset(${list})
          as x(id uuid, investment_id uuid, commitment_id uuid, vehicle_id uuid, notice_type text,
               issue_date date, due_date date, amount numeric, currency text, state text,
               source_document_id uuid)
       where n.id = x.id and n.state::text = x.state
      returning n.id`,
    notices.map(({ write, row, corrects }) => {
      const { investmentId, commitmentId } = keyOf(write.holder);
      return {
        id: corrects.id,
        investment_id: investmentId,
        commitment_id: commitmentId,
        vehicle_id: write.holder.vehicle.id,
        notice_type: write.noticeType,
        issue_date: write.issueDate,
        due_date: write.dueDate,
        amount: write.amount,
        currency: row.currency ?? corrects.currency,
        state: corrects.state,
        // The paper it is put right by is the one it is read on now; a form names none.
        source_document_id: work.lineage(row).sourceDocumentId,
      };
    }),
  );
  if (changed !== notices.length) throw notWritten('A capital notice');
  for (const { write, row, corrects } of notices)
    work.event('capital_notice.update', TABLE, corrects.id, row, {
      about: holderName(write.holder),
      ...(write.movedFrom === null
        ? {}
        : { position: { before: holderName(write.movedFrom), after: holderName(write.holder) } }),
      ...Object.fromEntries(
        SAID.flatMap((key) =>
          corrects[key] === write[key]
            ? []
            : [[key, { before: corrects[key], after: write[key] }] as const],
        ),
      ),
      ...(row.currency === null || row.currency === corrects.currency
        ? {}
        : { currency: { before: corrects.currency, after: row.currency } }),
      ...noted(row),
    });
}
