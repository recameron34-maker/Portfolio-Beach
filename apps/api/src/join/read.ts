import { sql } from 'drizzle-orm';
import type { SQL } from 'drizzle-orm';
import type { DoubleKind } from '@pb/contracts';
import type { Tx } from '@pb/db';
import { NOT_STATED } from '../book/model.js';
import { companiesPastWalls } from '../book/record.js';
import { FUND_STAND_IN_DESCRIPTION } from '../portfolio/commitment-position.js';
import { asArray, askEach, goingById, named, withdrawnFrom } from '../take-back/catalog.js';
import type { Image } from '../take-back/gather.js';
import type { Naming } from '../take-back/catalog.js';
import { keyOf, mayBeTakenOut } from '../take-back/tables.js';
import type { RowKey } from '../take-back/tables.js';
import { RECORD_TABLE, linksOf } from './tables.js';

/*
 * How the two records of a pair and the rows that name them are read (decision 0041 D39): each of
 * these under whichever identity is in force, the person's or, in the step of a correction, the
 * system's, which sees all of it.
 */

/** One of the two records: every value it has, as the text of its JSON, so that no figure loses a part. */
export interface Side {
  id: string;
  name: string;
  values: ReadonlyMap<string, string>;
}
/** A row of any table that keeps records. */
export interface NamedRow {
  key: RowKey;
  table: string;
  id: string;
  image: Image;
}

export const idList = (ids: Iterable<string>): SQL => sql`(select unnest(${asArray(ids)}::uuid[]))`;

/** The column a record of the kind is called by. */
export const nameColumn = (kind: DoubleKind): 'full_name' | 'name' =>
  kind === 'contact' ? 'full_name' : 'name';

/** The text a value is; null for one that is none. */
export function textOf(json: string | undefined): string | null {
  const value: unknown = json === undefined ? null : JSON.parse(json);
  return typeof value === 'string' ? value : null;
}
export const said = (side: Side, column: string): string | null => textOf(side.values.get(column));
/** A list of texts, such as the other addresses of a person. */
export function listOf(side: Side, column: string): string[] {
  const value: unknown = JSON.parse(side.values.get(column) ?? '[]');
  return Array.isArray(value) ? value.filter((one) => typeof one === 'string') : [];
}

/**
 * Whether a row t is a record of the kind to whoever asks. What only stands for something is none:
 * the company of a fund's position is its fund, and "Not stated" is nobody. A fund is read by
 * everybody, and named to who reads its sponsor.
 */
export function isARecord(kind: DoubleKind): SQL {
  switch (kind) {
    case 'company':
      return sql`t.description is distinct from ${FUND_STAND_IN_DESCRIPTION}`;
    case 'sponsor':
      return sql`t.name <> ${NOT_STATED}`;
    case 'fund':
      return sql`exists (select 1 from core.sponsor s where s.id = t.sponsor_id)`;
    case 'client':
    case 'contact':
      return sql`true`;
  }
}

/** Records of a kind by their ids, as whoever asks may read them. */
export async function sidesOf(
  tx: Tx,
  kind: DoubleKind,
  ids: readonly string[],
): Promise<Map<string, Side>> {
  const table = named(RECORD_TABLE[kind]);
  const isOne = isARecord(kind);
  const found = await tx.execute<{ id: string; said: Record<string, string> }>(sql`
    select t.id::text as id, (
        select jsonb_object_agg(e.key, e.value::text) from jsonb_each(to_jsonb(t)) as e
         where e.value <> 'null'::jsonb) as said
      from ${table} t where t.id in ${idList(ids)} and ${isOne}`);
  return new Map(
    found.rows.map(({ id, said: values }) => {
      const side: Side = { id, name: '', values: new Map(Object.entries(values)) };
      return [id, { ...side, name: said(side, nameColumn(kind)) ?? '' }];
    }),
  );
}

/** Rows of any tables by their ids, as whoever asks may read them. */
export async function rowsBy(
  tx: Tx,
  keys: Iterable<{ table: string; id: string }>,
): Promise<Map<RowKey, NamedRow>> {
  const byTable = new Map<string, Set<string>>();
  for (const { table, id } of keys)
    byTable.set(table, (byTable.get(table) ?? new Set<string>()).add(id));
  const known = await goingById(tx, byTable.keys());
  const out = new Map<RowKey, NamedRow>();
  for (const [table, ids] of byTable) {
    if (!known.has(table)) continue;
    const found = await tx.execute<{ id: string; image: Image }>(sql`
      select t.id::text as id,
          jsonb_strip_nulls(to_jsonb(t) - array['search_text', 'text_excerpt', 'content']) as image
        from ${named(table)} t where t.id in ${idList(ids)}`);
    for (const { id, image } of found.rows)
      out.set(keyOf(table, id), { key: keyOf(table, id), table, id, image });
  }
  return out;
}

/**
 * The rows that hold on to nothing and name a record: a join in force left them out of the book, or
 * somebody withdrew them again. They follow the record they name, so that undoing that join finds
 * them where they belong, and a page that goes on listing them has the name.
 */
export async function leftOutOf(tx: Tx, kind: DoubleKind, id: string): Promise<Naming[]> {
  const asked = linksOf(kind).flatMap(({ table, column }) => {
    const withdrawn = withdrawnFrom(table);
    const isOut = mayBeTakenOut(table);
    const which = [
      ...(isOut ? [sql`t.taken_out_by in (select id from joins)`] : []),
      ...(withdrawn === null
        ? []
        : [isOut ? sql`t.taken_out_by is null and ${withdrawn}` : withdrawn]),
    ];
    return which.length === 0
      ? []
      : [
          sql`
        select ${table}::text as "table", ${column}::text as "column", t.id::text as id from ${named(table)} t
         where ${named(`t.${column}`)} = ${id}::uuid and (${sql.join(which, sql` or `)})`,
        ];
  });
  const found = await askEach<{ table: string; column: string; id: string }>(
    tx,
    asked,
    sql`with joins as materialized (
      select c.id from core.book_correction c where c.kind = 'join' and c.state = 'Done')`,
  );
  return found.map(({ table, column, id: of }) => ({
    key: keyOf(table, of),
    table,
    column,
    names: id,
    inside: false,
  }));
}

/** The rows a person may be told of: what a table shows them, but for companies whose positions are all behind a wall. */
export async function readableRows(
  tx: Tx,
  keys: Iterable<{ table: string; id: string }>,
): Promise<Map<RowKey, NamedRow>> {
  const rows = await rowsBy(tx, keys);
  const hidden = await companiesPastWalls(tx);
  for (const [key, { image }] of rows) {
    const company = image.portfolio_company_id;
    if (typeof company === 'string' && hidden.has(company)) rows.delete(key);
  }
  return rows;
}

/**
 * The walls a record stands behind, as one text; an empty one for none. A company has no wall of its
 * own: it is known to everyone once one position in it is, and to nobody outside while all of them,
 * or their sponsors, stand behind one. Read as the system.
 */
export async function wallsOf(
  tx: Tx,
  kind: DoubleKind,
  ids: readonly string[],
): Promise<Map<string, string>> {
  const out = new Map(ids.map((id) => [id, '']));
  if (kind === 'sponsor') {
    const found = await tx.execute<{ id: string; walls: string }>(sql`
      select w.entity_id::text as id, string_agg(w.wall_id::text, ',' order by w.wall_id) as walls
        from core.walled_record w
       where w.entity = 'sponsor' and w.entity_id in ${idList(ids)} group by w.entity_id`);
    for (const { id, walls } of found.rows) out.set(id, walls);
  }
  if (kind === 'company') {
    const found = await tx.execute<{ id: string; walls: string | null }>(sql`
      with held as (
        select i.portfolio_company_id as company, i.id, array(
            select distinct w.wall_id from core.walled_record w
             where (w.entity = 'investment' and w.entity_id = i.id)
                or (w.entity = 'sponsor' and w.entity_id = i.sponsor_id) order by 1) as walls
          from core.investment i
         where i.portfolio_company_id in ${idList(ids)} and i.taken_out_by is null)
      select h.company::text as id, case when bool_or(h.walls = '{}') then null
          else string_agg(distinct h.walls::text, ';' order by h.walls::text) end as walls
        from held h group by h.company`);
    for (const { id, walls } of found.rows) out.set(id, walls ?? '');
  }
  return out;
}
