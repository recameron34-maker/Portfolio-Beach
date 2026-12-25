import { sql } from 'drizzle-orm';
import type { Tx } from '@pb/db';
import type { BookLists } from '@pb/validation';
import { correctionStep } from '../common/correction-step.js';
import { fmtDate } from '../common/dates.js';
import { asArray, named } from './catalog.js';
import { afterwards } from './first-dates.js';
import { rowsOf } from './gather.js';
import type { Row } from './gather.js';
import type { Plan } from './plan.js';
import type { OutTableName } from './tables.js';
import { idsNamed, labelOf, labelsIn, namesOf, shownAs, titleOfRow } from './titles.js';
import { patchOf } from './write.js';

/*
 * Whether what goes back still has its place (decision 0041 D39, docs/18 section 28). The rules of
 * the database hold a value to others: an exit is not before the investment, and a number is one
 * investment's alone. Where a later file or form changed the other one, the value from before does
 * not fit any more. That is said on the page, with both of them, before anybody asks, and not by an
 * error once a second person approves. The rules are read from the database, so one that is added
 * later is asked as well.
 */

type Returning = Plan['returns'] extends ReadonlyMap<unknown, infer T> ? T : never;

/** A rule of a table: one that a row keeps by itself, or a place that only one row may have. */
interface Rule extends Record<string, unknown> {
  holds: string;
  /** What makes the place, for a rule about one place; null for a row by itself. */
  place: string[] | null;
  /** Whether two rows without a value have the same place. */
  emptyToo: boolean;
  columns: string[];
}
interface Misfit {
  of: Returning;
  columns: readonly string[];
  /** The record that has the place by now; null where the values of the row itself do not go together. */
  other: Row | null;
}

const rulesOf = async (tx: Tx, table: OutTableName): Promise<Rule[]> => {
  const found = await tx.execute<Rule>(sql`
    select pg_get_expr(c.conbin, c.conrelid) as holds, null::text[] as place, false as "emptyToo",
        array(select a.attname::text from pg_attribute a
               where a.attrelid = c.conrelid and a.attnum = any(c.conkey) order by a.attnum) as columns
      from pg_constraint c
     where c.contype = 'c' and c.conrelid = ${table}::regclass and array_length(c.conkey, 1) > 1
    union all
    select coalesce(pg_get_expr(i.indpred, i.indrelid), 'true'),
        array(select pg_get_indexdef(i.indexrelid, k, true) from generate_series(1, i.indnkeyatts) as k),
        i.indnullsnotdistinct,
        array(select a.attname::text from pg_attribute a
               where a.attrelid = i.indrelid and a.attnum = any(i.indkey::int2[]) order by a.attnum)
      from pg_index i
     where i.indrelid = ${table}::regclass and i.indisunique and not i.indisprimary`);
  return found.rows;
};

/** The first record of a table that would break a rule of it, or take a place that is taken. */
async function misfitIn(
  tx: Tx,
  table: OutTableName,
  back: ReadonlyMap<string, Returning>,
  leaving: readonly string[],
): Promise<Misfit | null> {
  const going = new Set([...back.values()].flatMap(({ columns }) => [...columns.keys()]));
  // A row keeps a rule of its own for as long as nothing the rule is about goes back.
  const rules = (await rulesOf(tx, table)).filter(
    ({ place, columns }) => place !== null || columns.some((column) => going.has(column)),
  );
  if (rules.length === 0) return null;
  const list = JSON.stringify(
    [...back].map(([id, { columns }]) => ({ id, patch: patchOf(columns) })),
  );
  const asked = rules.map(({ holds, place, emptyToo }, no) => {
    const rule = named(holds);
    if (place === null)
      return sql`select ${no}::int as no, id::text as id, null::text as other from becoming where not (${rule})`;
    const keys = named(place.join(', '));
    const counts = emptyToo ? rule : sql`(${rule}) and num_nulls(${keys}) = 0`;
    return sql`select ${no}::int as no, mine.id::text as id, theirs.id::text as other
      from (select id, jsonb_build_array(${keys}) as place from becoming where ${counts}) as mine
      join (select id, jsonb_build_array(${keys}) as place from ${named(table)} where ${counts}
               and id not in (select id from becoming)
               and id not in (select unnest(${asArray(leaving)}::uuid[]))) as theirs using (place)`;
  });
  const found = await tx.execute<{ no: number; id: string; other: string | null }>(sql`
    with becoming as materialized (
      select p.* from jsonb_to_recordset(${list}::jsonb) as x (id uuid, patch text)
        join ${named(table)} t on t.id = x.id
       cross join lateral jsonb_populate_record(t, x.patch::jsonb) as p)
    ${sql.join(asked, sql` union all `)} order by no, id limit 1`);
  const [first] = found.rows;
  const of = back.get(first?.id ?? '');
  if (first === undefined || of === undefined) return null;
  const [other = null] = first.other === null ? [] : await rowsOf(tx, table, [first.other]);
  return { of, columns: rules[first.no]?.columns ?? [], other };
}

async function misfitOf(tx: Tx, { returns, leaves }: Plan): Promise<Misfit | null> {
  const tables = new Map<OutTableName, Map<string, Returning>>();
  for (const one of returns.values()) {
    const back = tables.get(one.row.table) ?? new Map<string, Returning>();
    tables.set(one.row.table, back.set(one.row.id, one));
  }
  const leaving = [...leaves.values()];
  for (const [table, back] of tables) {
    const gone = leaving.flatMap((row) => (row.table === table ? [row.id] : []));
    const misfit = await misfitIn(tx, table, back, gone);
    if (misfit !== null) return misfit;
  }
  return null;
}

const A_DAY = /^\d{4}-\d{2}-\d{2}$/;
const inside = (label: string): string => `${label.charAt(0).toLowerCase()}${label.slice(1)}`;
const an = (words: string): string => `${/^[aeiou]/.test(words) ? 'an' : 'a'} ${words}`;

/** Why the plan cannot be carried out as things stand, for the person whose transaction it is. */
export async function whatIsInTheWay(
  tx: Tx,
  plan: Plan,
  lists: BookLists,
  zone: string,
): Promise<string | null> {
  if (plan.returns.size === 0) return null;
  const misfit = await correctionStep(tx, () => misfitOf(tx, plan));
  if (misfit === null) return null;
  const { of, columns, other } = misfit;
  const { row } = of;
  const { image } = afterwards(of);
  const goesBack = [...of.columns].filter(([column]) => columns.includes(column));
  const told = goesBack.length > 0 ? goesBack : [...of.columns];
  const names = await namesOf(
    tx,
    idsNamed(
      [row, ...(other === null ? [] : [other])],
      told.flatMap(([, { to }]) => (to.startsWith('"') ? [JSON.parse(to) as string] : [])),
    ),
    zone,
  );
  const name = titleOfRow(row, names) ?? 'A record';
  if (other !== null) {
    const [said] = told.flatMap(([column, { to }]) => {
      const value = shownAs(column, to, names, labelsIn(lists));
      return value === null ? [] : [`the ${inside(labelOf(column))} ${value}`];
    });
    const who = titleOfRow(other, names) ?? 'another record';
    return `${name} cannot go back to ${said ?? 'what it said'}: ${who} has it by now. Correct that first, then take this file back.`;
  }
  const days = columns
    .flatMap((column) => {
      const day = image[column];
      return typeof day === 'string' && A_DAY.test(day) ? [{ day, is: labelOf(column) }] : [];
    })
    .sort((a, b) => (a.day < b.day ? -1 : 1));
  const [early, late] = days;
  if (early !== undefined && late !== undefined && days.length === 2)
    return `${name} would have ${an(inside(early.is))}, ${fmtDate(early.day)}, ${early.day === late.day ? 'on' : 'before'} its ${inside(late.is)}, ${fmtDate(late.day)}. Correct one of the two first, then take this file back.`;
  const labels = columns.map((column) => inside(labelOf(column))).join(', ');
  return `What ${name} says would not go together any more: ${labels}. Correct that first, then take this file back.`;
}
