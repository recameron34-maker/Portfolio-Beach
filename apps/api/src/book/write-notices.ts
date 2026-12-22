import { randomUUID } from 'node:crypto';
import { sql } from 'drizzle-orm';
import { schema } from '@pb/db';
import { inChunks, updateEach } from '../common/batch.js';
import { holderName, keyOf } from './model.js';
import type { NoticeOnRecord, NoticeWrite } from './model.js';
import { FIRST_STATE } from './plan-notices.js';
import { noted } from './write-flows.js';
import { notWritten } from './work.js';
import type { ApprovedRow, Work } from './work.js';

/*
 * The capital notices of an approval, written to mon.capital_notice inside the system step. One is
 * opened at the first state of its workflow (docs/18 section 3) and is put right only there: a
 * notice somebody has taken on is not touched, whatever the form was opened on.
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

async function addNotices(work: Work, notices: readonly NoticeToWrite[]): Promise<void> {
  const { tx, currency } = work.approval;
  const all = notices.map((notice) => ({ ...notice, id: randomUUID() }));
  for (const batch of inChunks(all))
    await tx.insert(schema.capitalNotice).values(
      batch.map(({ id, write }) => ({
        id,
        ...keyOf(write.holder),
        vehicleId: write.holder.vehicle.id,
        noticeType: write.noticeType,
        issueDate: write.issueDate,
        dueDate: write.dueDate,
        amount: write.amount,
        currency,
        state: FIRST_STATE,
      })),
    );
  for (const { id, write, row } of all) {
    work.figures.set(row, id);
    work.event('capital_notice.create', TABLE, id, row, {
      about: holderName(write.holder),
      state: FIRST_STATE,
      ...Object.fromEntries(SAID.map((key) => [key, { before: null, after: write[key] }])),
      ...noted(row),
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
             due_date = x.due_date, amount = x.amount
        from jsonb_to_recordset(${list})
          as x(id uuid, investment_id uuid, commitment_id uuid, vehicle_id uuid, notice_type text,
               issue_date date, due_date date, amount numeric)
       where n.id = x.id and n.state = ${FIRST_STATE}
      returning n.id`,
    notices.map(({ write, corrects }) => {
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
      ...noted(row),
    });
}
