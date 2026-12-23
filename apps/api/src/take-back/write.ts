import { sql } from 'drizzle-orm';
import type { Principal } from '@pb/adapters';
import type { TakeBackResult } from '@pb/contracts';
import { schema } from '@pb/db';
import type { Tx } from '@pb/db';
import { updateEach } from '../common/batch.js';
import { correctionStep } from '../common/correction-step.js';
import { ProblemError } from '../common/problem.js';
import type { AuditEntry, AuditWriter } from '../db/db.service.js';
import { asArray, named, namingOf } from './catalog.js';
import type { Row } from './gather.js';
import type { Plan, Return } from './plan.js';
import { keyOf } from './tables.js';
import type { OutTableName, RowKey } from './tables.js';
import { resultOf } from './view.js';
import { turnDownWaiting } from './waiting.js';

/*
 * Carrying a correction out (decision 0041 D39, docs/18 section 28), in the one transaction in which
 * it was approved: the rows leave, what was changed goes back, and the file says what became of it.
 * Nothing is deleted. Each record has its own event on the audit trail. At the end every table is
 * asked again whether a row in the book names one that left: with one, nothing of it is done.
 */

export interface Correction {
  id: string;
  fileId: string;
  reason: string;
  plan: Plan;
}

const PAPER = 'doc.document';
const LINKS = ['investment_id', 'sponsor_fund_id', 'sponsor_id', 'opportunity_id'] as const;
/** Said on the rows of the file that still waited. */
const TAKEN_BACK = 'The file was taken back.';

/** What a page showed is not what the book says any more. */
export const changedMeanwhile = (): ProblemError =>
  new ProblemError(
    409,
    'conflict',
    'What the file wrote has changed since this page was opened. Open the file again.',
  );

const idList = (ids: Iterable<string>) => sql`(select unnest(${asArray(ids)}::uuid[]))`;

function byTable<T extends { table: OutTableName }>(rows: Iterable<T>): Map<OutTableName, T[]> {
  const out = new Map<OutTableName, T[]>();
  for (const row of rows) out.set(row.table, [...(out.get(row.table) ?? []), row]);
  return out;
}

async function takeOut(tx: Tx, correctionId: string, rows: Iterable<Row>): Promise<void> {
  for (const [table, of] of byTable(rows)) {
    const written = await updateEach(
      tx,
      (list) => sql`
        update ${named(table)} t set taken_out_by = ${correctionId}::uuid
          from jsonb_to_recordset(${list}) as x(id uuid)
         where t.id = x.id and t.taken_out_by is null
        returning t.id`,
      of.map(({ id }) => ({ id })),
    );
    if (written !== of.length) throw changedMeanwhile();
  }
}

type Returning = { row: Row; columns: ReadonlyMap<string, Return> };

/** The values as one JSON text, each as the text it is: a figure keeps every decimal it has. */
const patchOf = (columns: ReadonlyMap<string, Return>): string =>
  `{${[...columns].map(([column, { to }]) => `${JSON.stringify(column)}:${to}`).join(',')}}`;

async function putBack(tx: Tx, returns: Iterable<Returning>): Promise<void> {
  const of = new Map<OutTableName, Returning[]>();
  for (const one of returns) of.set(one.row.table, [...(of.get(one.row.table) ?? []), one]);
  for (const [table, rows] of of) {
    const columns = [...new Set(rows.flatMap((one) => [...one.columns.keys()]))];
    const written = await updateEach(
      tx,
      (list) => sql`
        update ${named(table)} t
           set ${sql.join(
             columns.map(
               (column) =>
                 sql`${named(column)} = case when x.patch::jsonb ? ${column}::text then p.${named(column)} else t.${named(column)} end`,
             ),
             sql`, `,
           )}
          from jsonb_to_recordset(${list}) as x(id uuid, patch text)
          cross join lateral jsonb_populate_record(null::${named(table)}, x.patch::jsonb) as p
         where t.id = x.id and t.taken_out_by is null
        returning t.id`,
      rows.map(({ row, columns: values }) => ({ id: row.id, patch: patchOf(values) })),
    );
    if (written !== rows.length) throw changedMeanwhile();
  }
}

/** Rows that a file took out of a plan, as they were: the plan is a draft, and its history has them. */
async function restore(tx: Tx, { restored }: Plan): Promise<void> {
  if (restored.length === 0) return;
  await tx.execute(sql`
    insert into mon.underwriting_case_point
    select (jsonb_populate_record(null::mon.underwriting_case_point, image - 'taken_out_by')).*
      from jsonb_array_elements(${`[${restored.map(({ image }) => image).join(',')}]`}::jsonb) as image`);
}

/**
 * What became of the documents on file: a copy follows the one it is a copy of, one that nobody but
 * the file had said the type of waits for a person again, and none names a record that left.
 */
async function documents(tx: Tx, audit: AuditWriter, plan: Plan, from: object): Promise<void> {
  const { returns, papersStay, leaves, written, expectedAgain } = plan;
  if (expectedAgain.length > 0)
    await tx.execute(sql`
      update doc.expected_document set received_document_id = null where id in ${idList(expectedAgain)}`);
  const back = [...returns.values()].filter(({ row }) => row.table === PAPER);
  const waits = back.filter(({ columns }) => columns.get('review_status')?.to === '"NeedsReview"');
  if (waits.length > 0)
    await tx.execute(sql`
      update doc.document set classified_by = null, classified_at = null
       where id in ${idList(waits.map(({ row }) => row.id))}`);
  const follow = [...LINKS, 'period_end'];
  const moved = back.filter(({ columns }) => follow.some((column) => columns.has(column)));
  if (moved.length > 0)
    await tx.execute(sql`
      update doc.document c
         set ${sql.join(
           follow.map((column) => sql`${named(column)} = o.${named(column)}`),
           sql`, `,
         )}
        from doc.document o
       where o.id = c.duplicate_of_id and o.id in ${idList(moved.map(({ row }) => row.id))}`);
  const papers = [
    ...[...papersStay].map((key) => key.slice(PAPER.length + 1)),
    ...[...written.changed.values()].flatMap(({ table, id }) => (table === PAPER ? [id] : [])),
  ];
  const gone = [...leaves.values()].map(({ id }) => id);
  if (papers.length === 0 || gone.length === 0) return;
  const cleared = await tx.execute<{ id: string; before: Record<string, string | null> }>(sql`
    with gone as materialized (select unnest(${asArray(gone)}::uuid[]) as id),
    named as (
      select t.id, jsonb_build_object('investmentId', t.investment_id, 'sponsorFundId', t.sponsor_fund_id,
          'sponsorId', t.sponsor_id, 'opportunityId', t.opportunity_id) as before
        from doc.document t
       where t.taken_out_by is null and (t.id in ${idList(papers)} or t.duplicate_of_id in ${idList(papers)})
         and (${sql.join(
           LINKS.map((column) => sql`t.${named(column)} in (select id from gone)`),
           sql` or `,
         )}))
    update doc.document t
       set ${sql.join(
         LINKS.map(
           (column) =>
             sql`${named(column)} = case when t.${named(column)} in (select id from gone) then null else t.${named(column)} end`,
         ),
         sql`, `,
       )}
      from named where t.id = named.id
    returning t.id::text as id, named.before`);
  const left = new Set(gone);
  await audit(
    cleared.rows.map(({ id, before }) => ({
      action: 'document.link',
      entity: PAPER,
      entityId: id,
      details: {
        before,
        after: Object.fromEntries(
          Object.entries(before).map(([link, of]) => [link, of !== null && left.has(of) ? null : of]),
        ),
        ...from,
      },
    })),
  );
}

/** The file and its rows say what became of them: rows in the book leave it, and waiting ones are turned down. */
async function file(
  tx: Tx,
  principal: Principal,
  { id, fileId, plan }: Correction,
  at: Date,
): Promise<void> {
  await turnDownWaiting(tx, principal, fileId, TAKEN_BACK, at);
  const stay = [...plan.stays.keys()].map((key) => key.slice(key.indexOf('|') + 1));
  await tx.execute(sql`
    update stg.intake_row r set taken_out_by = ${id}::uuid
     where r.intake_file_id = ${fileId}::uuid and r.status = 'promoted' and r.taken_out_by is null
       and not coalesce(r.target_id in ${idList(stay)}, false)`);
  await tx.execute(sql`
    update stg.intake_file set taken_out_by = ${id}::uuid where id = ${fileId}::uuid`);
}

/** A value for the audit trail: a figure as the text it is. */
const said = (json: string): unknown =>
  /^-?\d/.test(json) ? json : (JSON.parse(json) as unknown);

/** One event for each record, with what each column said before and says now. */
function eventsFor({ plan, reason, fileId, id }: Correction): AuditEntry[] {
  const from = { intakeFileId: fileId, correctionId: id };
  return [
    ...[...plan.leaves.values()].map((row) => ({
      action: 'record.take_out',
      entity: row.table,
      entityId: row.id,
      reason,
      details: from,
    })),
    ...[...plan.returns.values()].map(({ row, columns }) => ({
      action: 'record.put_back',
      entity: row.table,
      entityId: row.id,
      reason,
      details: {
        ...from,
        fields: [...columns.keys()],
        // A person's name and address are never on the trail (SEC-9.3).
        ...(row.table === 'rel.contact'
          ? {}
          : {
              before: Object.fromEntries([...columns].map(([c, { from: was }]) => [c, said(was)])),
              after: Object.fromEntries([...columns].map(([c, { to }]) => [c, said(to)])),
            }),
      },
    })),
    ...plan.restored.map(({ table, id: rowId }) => ({
      action: 'record.put_back',
      entity: table,
      entityId: rowId,
      reason,
      details: from,
    })),
  ];
}

/** The positions still in the book of which a figure left or went back. */
export function positionsTouched({ leaves, returns }: Plan): string[] {
  const rows = [...leaves.values(), ...[...returns.values()].map(({ row }) => row)];
  const gone = new Set<RowKey>(leaves.keys());
  return [
    ...new Set(
      rows.flatMap(({ image }) => {
        const id = image.investment_id;
        return typeof id === 'string' && !gone.has(keyOf('core.investment', id)) ? [id] : [];
      }),
    ),
  ];
}

export async function carryOut(
  tx: Tx,
  audit: AuditWriter,
  principal: Principal,
  correction: Correction,
  at: Date,
): Promise<TakeBackResult> {
  const { id, plan, fileId } = correction;
  const result = resultOf(plan);
  await correctionStep(
    tx,
    async () => {
      // What left makes room first: the version before it is in force again, under its name.
      await takeOut(tx, id, plan.leaves.values());
      await putBack(tx, plan.returns.values());
      await restore(tx, plan);
      await documents(tx, audit, plan, { intakeFileId: fileId, correctionId: id });
      await file(tx, principal, correction, at);
      const left = await namingOf(
        tx,
        [...plan.leaves.values()].map((row) => row.id),
      );
      if (left.length > 0)
        throw new Error(`a row of ${left[0]?.table ?? ''} still names one that was taken out`);
      await tx
        .update(schema.bookCorrection)
        .set({ state: 'Done', result })
        .where(sql`${schema.bookCorrection.id} = ${id}::uuid`);
    },
    id,
  );
  await audit(eventsFor(correction));
  return result;
}
