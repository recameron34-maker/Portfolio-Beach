import { sql } from 'drizzle-orm';
import type { SQL } from 'drizzle-orm';
import type { Tx } from '@pb/db';
import { inChunks } from '../common/batch.js';
import { OUT_TABLE_NAMES, keyOf, mayBeTakenOut, tableOf } from './tables.js';
import type { OutTableName, RowKey } from './tables.js';

/*
 * What the database itself says of its tables, so that a record is never taken out while a row
 * anywhere names it, also in a table that was built after this page was written: every column that
 * may name a record is asked, whether a foreign key stands on it or not.
 */

/** A row that names one of the records asked about. */
export interface Naming {
  key: RowKey;
  table: string;
  column: string;
  /** The record it names. */
  names: string;
  /** Named inside a document of its own, such as the content of a report, and not by a link. */
  inside: boolean;
}

/**
 * What names records without resting on them: walls, who did what, and what only passes through. Whom
 * a comment names and whom an entry of the schedule is for is read with that comment or entry. A view
 * somebody keeps leaves out a filter whose record is not in the book any more (views/views.service.ts).
 * What an approver had before them when they looked for a conflict is read with the record it is of.
 */
export const NOT_ASKED: ReadonlySet<string> = new Set([
  'core.app_user',
  'core.book_correction',
  'core.wall',
  'core.wall_member',
  'core.walled_record',
  'deal.conflict_match',
  'ops.comment_mention',
  'ops.feature_flag',
  'ops.first_view',
  'ops.idempotency_key',
  'ops.job',
  'ops.kept_view',
  'ops.outbox',
  'ops.schedule_person',
  'ops.schema_migration',
  'ops.systems_issue',
]);
/**
 * A column that says what a deal was into on the day somebody looked for a conflict. The look stays
 * as it was written, and a deal that is into something else since asks for another one
 * (pipeline/conflict-check.ts).
 */
const AS_IT_WAS: ReadonlySet<string> = new Set(['deal.conflict_check.sponsor_fund_id']);
/**
 * What somebody withdrew again on its own page: it stays on record, says nothing any more and holds
 * on to nothing. It is read with what it is about, so by nobody once that has left the book. The
 * task of a background check holds on to nothing by itself: its check does, for as long as it stands.
 */
const WITHDRAWN: Readonly<Record<string, string>> = {
  'deal.background_check': "t.state = 'Cancelled'",
  'deal.diligence_task': 't.background_check_id is not null',
  'deal.paper_part': "t.words = ''",
  'deal.split': "t.state in ('Returned', 'Withdrawn')",
  'deal.split_line':
    "exists (select 1 from deal.split p where p.id = t.split_id and p.state in ('Returned', 'Withdrawn'))",
  'mon.deal_change_request': "t.state = 'Rejected'",
  'mon.trade_ticket': "t.state = 'Withdrawn'",
  'mon.underwriting_case': "t.state = 'Withdrawn'",
  'rel.interaction': 't.removed_at is not null',
};
/** Which of the rows `t` of a table were withdrawn; null for a table where nothing is. */
export const withdrawnFrom = (table: string): SQL | null => {
  const withdrawn = WITHDRAWN[table];
  return withdrawn === undefined ? null : sql`(${named(withdrawn)})`;
};
/** The condition that leaves those out. */
export const notWithdrawn = (table: string): SQL => {
  const withdrawn = withdrawnFrom(table);
  return withdrawn === null ? sql`` : sql`and not ${withdrawn}`;
};
/** Where records are kept. The staged rows are asked in their own way (rests.ts). */
const SCHEMAS = ['core', 'deal', 'doc', 'mon', 'ops', 'rel', 'rpt'];

interface Column {
  table: string;
  column: string;
  type: string;
}

const isKept = (table: string): boolean => !NOT_ASKED.has(table) && !table.endsWith('_history');

/** The columns of every table that holds records, of the types asked for. */
async function columnsOf(tx: Tx, types: readonly string[]): Promise<Column[]> {
  const found = await tx.execute<{ table: string; column: string; type: string }>(sql`
    select n.nspname || '.' || c.relname as "table", a.attname as "column",
        format_type(a.atttypid, null) as "type"
      from pg_class c
      join pg_namespace n on n.oid = c.relnamespace
      join pg_attribute a on a.attrelid = c.oid and a.attnum > 0 and not a.attisdropped
     where c.relkind = 'r' and n.nspname = any(${asArray(SCHEMAS)}::text[])
       and format_type(a.atttypid, null) = any(${asArray(types)}::text[])
     order by 1, a.attnum`);
  return found.rows.filter(({ table }) => isKept(table));
}

/** A list as one parameter: a file of thousands of rows is asked about in one statement. */
export const asArray = (values: Iterable<string>): string =>
  `{${[...values].map((value) => `"${value.replace(/["\\]/g, '\\$&')}"`).join(',')}}`;

/** An identifier out of the catalog or this module's own lists, never out of a request. */
export const named = (identifier: string): SQL => sql.raw(identifier);
/** The same as a text in a statement. */
const text = (identifier: string): SQL => sql.raw(`'${identifier}'`);

/** The time the database takes to plan a statement grows much faster than the tables in it. */
const TABLES_AT_ONCE = 12;

/** One question to each of many tables, a few of them in each statement; `before` is what every question reads. */
export async function askEach<T extends Record<string, unknown>>(
  tx: Tx,
  questions: readonly SQL[],
  before: SQL = sql``,
): Promise<T[]> {
  const answers: T[][] = [];
  for (const some of inChunks(questions, TABLES_AT_ONCE)) {
    const found = await tx.execute<T>(sql`${before} ${sql.join(some, sql` union all `)}`);
    answers.push(found.rows as T[]);
  }
  return answers.flat();
}

const namesNoRecord = ({ table, column }: Column): boolean =>
  column === 'id' ||
  column === 'taken_out_by' ||
  column.endsWith('_by') ||
  AS_IT_WAS.has(`${table}.${column}`);
const A_UUID = sql.raw("'[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}'");

/**
 * Whether a row of a table that takes the mark is in the book; one that a join left out counts as
 * in it where the joins are given, for undoing the join brings it back.
 */
export const inTheBook = (row: string, joins: readonly string[] = []): SQL => {
  const mark = named(`${row}.taken_out_by`);
  return joins.length === 0
    ? sql`${mark} is null`
    : sql`(${mark} is null or ${mark} = any(${asArray(joins)}::uuid[]))`;
};

/**
 * Every row in the book that names one of these records, once for each column that does, but for
 * those that were withdrawn. A row of a table without an id, such as one that lies between two
 * others, goes by what it names: it holds that record where it is like any other row, and nobody
 * looks it up (goingById).
 */
export async function namingOf(
  tx: Tx,
  ids: readonly string[],
  joins: readonly string[] = [],
): Promise<Naming[]> {
  if (ids.length === 0) return [];
  const byTable = new Map<string, Column[]>();
  const withId = new Set<string>();
  for (const column of await columnsOf(tx, ['uuid', 'uuid[]', 'jsonb'])) {
    if (column.column === 'id') withId.add(column.table);
    if (!namesNoRecord(column))
      byTable.set(column.table, [...(byTable.get(column.table) ?? []), column]);
  }
  const inside = new Set<string>();
  const asked = [...byTable].map(([table, columns]) => {
    for (const { column, type } of columns) if (type === 'jsonb') inside.add(`${table}.${column}`);
    const each = columns.map(({ column, type }) => {
      const value = named(`t.${column}`);
      if (type === 'uuid') return sql`select ${text(column)}, ${value}`;
      if (type === 'uuid[]') return sql`select ${text(column)}, unnest(${value})`;
      return sql`select ${text(column)}, (m.found)[1]::uuid from regexp_matches(${value}::text, ${A_UUID}, 'g') as m (found)`;
    });
    const inBook = mayBeTakenOut(table) ? sql`and ${inTheBook('t', joins)}` : sql``;
    const id = named(withId.has(table) ? 't.id' : 'v.ref');
    // "Is true" keeps the list a question about each row, looked up in what is made of it once. As a
    // table to join it would be gone through again for each row, for its length is not known.
    return sql`select distinct ${text(table)} as "table", ${id}::text as id, v.col as "column", v.ref::text as "names"
      from ${named(table)} t cross join lateral (${sql.join(each, sql` union all `)}) as v (col, ref)
      where (v.ref in (select id from asked)) is true ${inBook} ${notWithdrawn(table)}`;
  });
  const found = await askEach<{ table: string; id: string; column: string; names: string }>(
    tx,
    asked,
    sql`with asked as materialized (select unnest(${asArray(ids)}::uuid[]) as id)`,
  );
  return found.map(({ table, id, column, names }) => ({
    key: keyOf(table, id),
    table,
    column,
    names,
    inside: inside.has(`${table}.${column}`),
  }));
}

/** Of these tables, the ones whose rows go by an id and say when they were written: every table of records. */
export async function goingById(tx: Tx, tables: Iterable<string>): Promise<ReadonlySet<string>> {
  const [known, others] = [new Set<string>(), new Set<string>()];
  for (const table of tables) (mayBeTakenOut(table) ? known : others).add(table);
  if (others.size === 0) return known;
  const found = await tx.execute<{ table: string }>(sql`
    select t.name as "table" from unnest(${asArray(others)}::text[]) as t (name)
      join pg_attribute a on a.attrelid = to_regclass(t.name) and not a.attisdropped
       and (a.attname = 'id' and a.atttypid = 'uuid'::regtype or a.attname = 'created_at')
     group by 1 having count(*) = 2`);
  for (const { table } of found.rows) known.add(table);
  return known;
}

/** Microseconds since 1970: what a time is compared by, without losing a part of it. */
export const micros = (column: string): SQL =>
  sql`(extract(epoch from ${named(column)}) * 1000000)::bigint`;

/**
 * The tables beside those of tables.ts in which something was written at one of these times. An
 * approval writes in none; with one, what the file wrote is not all known, and it is left alone.
 */
export async function writtenElsewhere(tx: Tx, times: readonly number[]): Promise<string[]> {
  const columns = await tx.execute<{ table: string; column: string }>(sql`
    select n.nspname || '.' || c.relname as "table", a.attname as "column"
      from pg_class c
      join pg_namespace n on n.oid = c.relnamespace
      join pg_attribute a on a.attrelid = c.oid and a.attnum > 0 and not a.attisdropped
     where c.relkind = 'r' and n.nspname = any(${asArray(SCHEMAS)}::text[])
       and a.attname = case when c.relname like '%\\_history' and c.relname <> 'opportunity_stage_history' then 'at' else 'created_at' end`);
  const asked = columns.rows.flatMap(({ table, column }) => {
    const base = table.endsWith('_history') ? table.slice(0, -'_history'.length) : table;
    if (NOT_ASKED.has(base) || mayBeTakenOut(base) || mayBeTakenOut(table)) return [];
    return [
      sql`select ${text(base)} as "table" where exists (select 1 from ${named(table)} t where ${micros(`t.${column}`)} in (select at from times))`,
    ];
  });
  const found = await askEach<{ table: string }>(
    tx,
    asked,
    sql`with times as materialized (select unnest(${asArray(times.map(String))}::bigint[]) as at)`,
  );
  return [...new Set(found.map(({ table }) => table))].sort();
}

/** The tables of tables.ts that keep what each of their rows was before. */
export async function withHistory(tx: Tx): Promise<ReadonlySet<OutTableName>> {
  const found = await tx.execute<{ table: string }>(sql`
    select t.name as "table" from unnest(${asArray(OUT_TABLE_NAMES)}::text[]) as t (name)
     where to_regclass(t.name || '_history') is not null`);
  return new Set(found.rows.map(({ table }) => table).filter(mayBeTakenOut));
}

/**
 * What each column that is never empty says where nobody filled it, by table, as the text of one
 * JSON object: an image that is older than a column has no word of it, and every row had this one
 * from the day the column came.
 */
export async function defaultsOf(tx: Tx): Promise<ReadonlyMap<string, string>> {
  const found = await tx.execute<{ table: string; column: string; said: string }>(sql`
    select n.nspname || '.' || c.relname as "table", a.attname as "column",
        pg_get_expr(d.adbin, d.adrelid) as said
      from pg_attrdef d
      join pg_attribute a on a.attrelid = d.adrelid and a.attnum = d.adnum
      join pg_class c on c.oid = d.adrelid
      join pg_namespace n on n.oid = c.relnamespace
     where a.attgenerated = '' and not a.attisdropped
       and n.nspname || '.' || c.relname = any(${asArray(OUT_TABLE_NAMES)}::text[])`);
  if (found.rows.length === 0) return new Map();
  const values = await tx.execute<{ table: string; values: string }>(sql`
    select v."table", jsonb_object_agg(v."column", v.said)::text as "values" from (values ${sql.join(
      found.rows.map(
        ({ table, column, said }) =>
          sql`(${table}::text, ${column}::text, to_jsonb((${named(said)})))`,
      ),
      sql`, `,
    )}) as v ("table", "column", said) group by v."table"`);
  return new Map(values.rows.map((row) => [row.table, row.values]));
}

/** The column that says when a row was written. */
export const writtenAt = (table: OutTableName): string => tableOf(table).written ?? 'created_at';
