import { randomUUID } from 'node:crypto';
import { sql } from 'drizzle-orm';
import { D } from '@pb/calc';
import { schema } from '@pb/db';
import { inChunks, updateEach } from '../common/batch.js';
import { holderName, isHolder, keyOf } from './model.js';
import type { FlowOnRecord, FlowWrite, Text } from './model.js';
import { TARGET_ENTITY } from './staged.js';
import { notWritten } from './work.js';
import type { ApprovedRow, Work } from './work.js';

/*
 * The cash flows of an approval, written to mon.cash_flow inside the system step (docs/03
 * section 3: approved flows are what the returns are computed from). A flow is corrected in place
 * and its history keeps what it was; one whose amount is set to zero is superseded, so it counts
 * nowhere and can still be read.
 */

const TABLE = 'mon.cash_flow';

interface FlowToWrite {
  write: FlowWrite;
  row: ApprovedRow;
}
interface Correction extends FlowToWrite {
  corrects: FlowOnRecord;
}

export async function writeFlows(work: Work): Promise<void> {
  const added: FlowToWrite[] = [];
  const corrected: Correction[] = [];
  for (const row of work.approval.rows)
    for (const write of row.writes) {
      if (write.what !== 'flow') continue;
      if (write.corrects === null) added.push({ write, row });
      else corrected.push({ write, row, corrects: write.corrects });
    }
  await addFlows(work, added);
  await correctFlows(work, corrected);
}

async function addFlows(work: Work, flows: readonly FlowToWrite[]): Promise<void> {
  const { tx, currency, principal, at, reason } = work.approval;
  const all = flows.map((flow) => ({ ...flow, id: randomUUID() }));
  for (const batch of inChunks(all))
    await tx.insert(schema.cashFlow).values(
      batch.map(({ id, write, row }) => ({
        id,
        ...keyOf(write.holder),
        flowDate: write.date,
        flowType: write.type,
        amount: write.amount,
        currency: row.currency ?? currency,
        status: 'record_status.approved',
        approvedBy: principal.userId,
        approvedAt: at,
        approvalReason: reason,
        ...work.lineage(row),
      })),
    );
  for (const { id, write, row } of all) {
    // The first flow of a row stands for the row; each has its own event.
    if (!work.figures.has(row)) work.figures.set(row, id);
    work.event('cash_flow.create', TABLE, id, row, {
      about: holderName(write.holder),
      date: { before: null, after: write.date },
      flowType: { before: null, after: write.type },
      amount: { before: null, after: write.amount },
      ...noted(row),
    });
  }
}

async function correctFlows(work: Work, flows: readonly Correction[]): Promise<void> {
  const { tx, principal, at, reason } = work.approval;
  const changed = await updateEach(
    tx,
    // What another document gave is not what the flow says any more: it comes from this row.
    (list) => sql`
      update mon.cash_flow f
         set investment_id = x.investment_id, commitment_id = x.commitment_id,
             flow_date = x.flow_date, flow_type = x.flow_type, amount = x.amount,
             currency = x.currency, status = x.status,
             approved_by = ${principal.userId}::uuid, approved_at = ${at.toISOString()}::timestamptz,
             approval_reason = ${reason}, source_locator = x.source_locator,
             source_document_id = x.source_document_id, source_page = x.source_page,
             extraction_run_id = null, prompt_version = null, model_id = null
        from jsonb_to_recordset(${list})
          as x(id uuid, investment_id uuid, commitment_id uuid, flow_date date, flow_type text,
               amount numeric, currency text, status text, source_locator text,
               source_document_id uuid, source_page integer)
       where f.id = x.id and f.status = 'record_status.approved'
      returning f.id`,
    flows.map(({ write, row, corrects }) => {
      const out = D(write.amount).isZero();
      const key = keyOf(write.holder);
      const from = work.lineage(row);
      return {
        id: corrects.id,
        investment_id: key.investmentId,
        commitment_id: key.commitmentId,
        flow_date: write.date,
        flow_type: write.type,
        // What was taken out is read as it stood.
        amount: out ? corrects.amount : write.amount,
        currency: out ? corrects.currency : (row.currency ?? corrects.currency),
        status: out ? 'record_status.superseded' : 'record_status.approved',
        source_locator: from.sourceLocator,
        source_document_id: from.sourceDocumentId,
        source_page: from.sourcePage,
      };
    }),
  );
  if (changed !== flows.length) throw notWritten('A cash flow');
  for (const { write, row, corrects } of flows) {
    const details: Record<string, unknown> = { about: holderName(write.holder) };
    const note = (field: string, before: string, after: string): void => {
      if (before !== after) details[field] = { before, after };
    };
    if (write.movedFrom !== null)
      note('position', holderName(write.movedFrom), holderName(write.holder));
    note('date', corrects.date, write.date);
    note('flowType', corrects.type, write.type);
    note('amount', corrects.amount, write.amount);
    note('currency', corrects.currency, row.currency ?? corrects.currency);
    work.event(
      D(write.amount).isZero() ? 'cash_flow.supersede' : 'cash_flow.update',
      TABLE,
      corrects.id,
      row,
      { ...details, ...noted(row) },
    );
  }
}

/** The note of a row: a flow and a notice have no place for one, so the trail keeps it, with what it was. */
export const noted = (row: ApprovedRow): { note?: string | { before: Text; after: Text } } => {
  const changed = row.changes.find(({ field }) => field === 'note');
  if (changed !== undefined) return { note: { before: changed.before, after: changed.after } };
  const note = row.values.note ?? null;
  return note === null ? {} : { note };
};

/** A form that gives a record another note and nothing else writes no figure: the trail says what it did. */
export function writeNotes(work: Work): void {
  for (const row of work.approval.rows) {
    const { recordId, subject } = row;
    if (recordId === null || !row.changes.some(({ field }) => field === 'note')) continue;
    // One that keeps its note has an event for it already.
    if (row.writes.some((write) => write.what !== 'fact' || write.field === 'note')) continue;
    const table = TARGET_ENTITY[row.kind];
    work.event(`${table.replace(/^\w+\./, '')}.update`, table, recordId, row, {
      ...(subject !== null && isHolder(subject) ? { about: holderName(subject) } : {}),
      ...noted(row),
    });
  }
}
