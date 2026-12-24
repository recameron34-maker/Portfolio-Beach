import { sql } from 'drizzle-orm';
import type { Principal } from '@pb/adapters';
import type { TakeBackResult } from '@pb/contracts';
import { schema } from '@pb/db';
import type { Tx } from '@pb/db';
import { forTheTrail } from '../audit/records.js';
import type { Change } from '../audit/records.js';
import { locatorIn } from '../book/staged.js';
import { inChunks, updateEach } from '../common/batch.js';
import { correctionStep } from '../common/correction-step.js';
import { ProblemError } from '../common/problem.js';
import type { AuditEntry, AuditWriter } from '../db/db.service.js';
import { asArray, inTheBook, named, namingOf } from './catalog.js';
import { BEGAN, hasBegun, idsOf } from './gather.js';
import type { Row } from './gather.js';
import type { Plan, Return } from './plan.js';
import { BOOKKEEPING, keyOf } from './tables.js';
import type { OutTableName, RowKey } from './tables.js';
import { saysNothing } from './titles.js';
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
    'The book has changed since this was shown. Read what it would do now, then try again.',
  );

const idList = (ids: Iterable<string>) => sql`(select unnest(${asArray(ids)}::uuid[]))`;

function byTable<T>(
  items: Iterable<T>,
  tableOf: (item: T) => OutTableName,
): Map<OutTableName, T[]> {
  const out = new Map<OutTableName, T[]>();
  for (const item of items) {
    const known = out.get(tableOf(item));
    if (known === undefined) out.set(tableOf(item), [item]);
    else known.push(item);
  }
  return out;
}

/** The figures of each row that leaves, as the text they are: their old value on the audit trail. */
type Figures = ReadonlyMap<RowKey, Readonly<Record<string, string>>>;

async function takeOut(
  tx: Tx,
  correctionId: string,
  rows: Iterable<Row>,
  joins: readonly string[],
): Promise<Figures> {
  const figures = new Map<RowKey, Readonly<Record<string, string>>>();
  for (const [table, of] of byTable(rows, (row) => row.table))
    for (const batch of inChunks(of)) {
      const left = await tx.execute<{ id: string; figures: Record<string, string> | null }>(sql`
        update ${named(table)} t set taken_out_by = ${correctionId}::uuid
         where t.id in ${idList(batch.map(({ id }) => id))} and ${inTheBook('t', joins)}
        returning t.id::text as id, (
          select jsonb_object_agg(fact.key, fact.value #>> '{}')
            from jsonb_each(to_jsonb(t)) as fact where jsonb_typeof(fact.value) = 'number') as figures`);
      if (left.rows.length !== batch.length) throw changedMeanwhile();
      for (const row of left.rows) figures.set(keyOf(table, row.id), row.figures ?? {});
    }
  return figures;
}

interface Returning {
  row: Row;
  columns: ReadonlyMap<string, Return>;
}

/** The values as one JSON text, each as the text it is: a figure keeps every decimal it has. */
export const patchOf = (columns: ReadonlyMap<string, Return>): string =>
  `{${[...columns].map(([column, { to }]) => `${JSON.stringify(column)}:${to}`).join(',')}}`;

async function putBack(tx: Tx, returns: Iterable<Returning>): Promise<void> {
  for (const [table, rows] of byTable(returns, ({ row }) => row.table)) {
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

/**
 * When a position began may be a day that it never said before, found anew in what stays
 * (first-dates.ts). The database holds a correction to what a record said before, so such a record
 * is written as the app writes that day at any approval.
 */
const beganAnew = ({ row: { table }, columns }: Returning): boolean =>
  hasBegun(table) && columns.has(BEGAN[table].day);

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
          Object.entries(before).map(([link, of]) => [
            link,
            of !== null && left.has(of) ? null : of,
          ]),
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
  const { added, changed } = plan.written;
  const stay = [...plan.stays.keys()].flatMap((key) => added.get(key) ?? changed.get(key) ?? []);
  // One row of a ledger may give several payments, and is about the first: it is of the book for as
  // long as one of them is, for what was said of that one is read from it (book/notes.ts).
  const places = stay.flatMap(({ image: { source_locator: place } }) =>
    typeof place === 'string' ? [place] : [],
  );
  await tx.execute(sql`
    update stg.intake_row r set taken_out_by = ${id}::uuid
     where r.intake_file_id = ${fileId}::uuid and r.status = 'promoted' and r.taken_out_by is null
       and not coalesce(r.target_id in ${idList(stay.map((row) => row.id))}, false)
       and ${locatorIn('r')} <> all(${asArray(places)}::text[])`);
  await tx.execute(sql`
    update stg.intake_file set taken_out_by = ${id}::uuid where id = ${fileId}::uuid`);
}

/** A value for the audit trail: a figure as the text it is. */
const said = (json: string): unknown => (/^-?\d/.test(json) ? json : (JSON.parse(json) as unknown));

/** A column that says something of the record, or whether it counts: what the trail gives both values of. */
const onTrail = (table: string, column: string): boolean =>
  ['state', 'status'].includes(column) ||
  !(saysNothing(table, column) || (BOOKKEEPING as readonly string[]).includes(column));

/** A column by the name the other events use for it. */
export const fieldOf = (column: string): string =>
  column.replaceAll(/_(\w)/g, (_, letter: string) => letter.toUpperCase());

/** Facts of a record for the trail, with both of their values where the trail may have them. */
export const factsOf = (
  table: string,
  of: Iterable<readonly [column: string, before: unknown, after: unknown]>,
): Record<string, Change | string[]> =>
  forTheTrail(
    table,
    Object.fromEntries(
      [...of].flatMap(([column, before, after]) =>
        onTrail(table, column) ? [[fieldOf(column), { before, after }]] : [],
      ),
    ),
  );

/**
 * One event for each record: the figures that left with it, or what each of its values was and is
 * (CLAUDE.md rule 6). A person's name and address are never on the trail (SEC-9.3).
 */
function eventsFor({ plan, reason, fileId, id }: Correction, figures: Figures): AuditEntry[] {
  const from = { intakeFileId: fileId, correctionId: id };
  return [
    ...[...plan.leaves.values()].map((row) => ({
      action: 'record.take_out',
      entity: row.table,
      entityId: row.id,
      reason,
      details: {
        ...from,
        ...factsOf(
          row.table,
          Object.entries(figures.get(row.key) ?? {}).map(([c, was]) => [c, was, null]),
        ),
      },
    })),
    ...[...plan.returns.values()].map(({ row, columns }) => ({
      action: 'record.put_back',
      entity: row.table,
      entityId: row.id,
      reason,
      details: {
        ...from,
        ...factsOf(
          row.table,
          [...columns].map(([c, { from: was, to }]) => [c, said(was), said(to)]),
        ),
        fields: [...columns.keys()],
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

/** The records on file that stay as the file had left them: what a later correction goes by (stack.ts). */
const keptOf = ({ stays, written }: Plan): string[] =>
  [...stays.keys()].flatMap((key) => written.changed.get(key)?.id ?? []);

export async function carryOut(
  tx: Tx,
  audit: AuditWriter,
  principal: Principal,
  correction: Correction,
  at: Date,
): Promise<TakeBackResult> {
  const { id, plan, fileId } = correction;
  const result = resultOf(plan);
  // A record of the file that was joined with another one of it is out already, and leaves with it.
  const joins = idsOf(plan.written.joins);
  const figures = await correctionStep(
    tx,
    async () => {
      // What left makes room first: the version before it is in force again, under its name.
      const left = await takeOut(tx, id, plan.leaves.values(), joins);
      const returns = [...plan.returns.values()];
      await putBack(
        tx,
        returns.filter((one) => !beganAnew(one)),
      );
      await correctionStep(tx, () => putBack(tx, returns.filter(beganAnew)));
      await restore(tx, plan);
      await documents(tx, audit, plan, { intakeFileId: fileId, correctionId: id });
      await file(tx, principal, correction, at);
      const [naming] = await namingOf(
        tx,
        [...plan.leaves.values()].map((row) => row.id),
        joins,
      );
      if (naming !== undefined)
        throw new Error(`a row of ${naming.table} still names one that was taken out`);
      await tx
        .update(schema.bookCorrection)
        .set({ state: 'Done', result: { ...result, kept: keptOf(plan) } })
        .where(sql`${schema.bookCorrection.id} = ${id}::uuid`);
      return left;
    },
    id,
  );
  await audit(eventsFor(correction, figures));
  return result;
}
