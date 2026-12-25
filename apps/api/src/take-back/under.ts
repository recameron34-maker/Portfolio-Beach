import { sql } from 'drizzle-orm';
import type { SQL } from 'drizzle-orm';
import type { Tx } from '@pb/db';
import { dealTypeIn } from '../book/finish.js';
import { underwritingFormOf } from '../underwriting/comparison.js';
import { asArray, askEach, inTheBook, named, notWithdrawn } from './catalog.js';
import { idsOf, sayingSince } from './gather.js';
import type { ChangedRow, Written } from './gather.js';
import { keyOf, mayBeTakenOut } from './tables.js';
import type { RowKey } from './tables.js';

/*
 * What later rows were entered under (decision 0041 D39). Which company an investment is in, who
 * holds it, whose fund it is, what its amounts are in and whether it is a loan say how everything
 * that came to it since is read. Taken back from under a class of shares, it would make one of
 * another company of it, and dollars of an amount in euros. So such a change stays for as long as a
 * row that came after it says the same. The database itself says which rows may.
 *
 * What the file changed along with it goes the same way: the position a commitment is kept as is in
 * its currency, what clients committed to a vehicle is in that of the vehicle, and an investment has
 * the sponsor of its fund. Either all of them go back or none does.
 */

/** A row that came after the file and says of a record what the file made it say. */
export interface Under {
  on: RowKey;
  table: string;
  id: string;
  /** When it came to say so. */
  at: number;
}

/** What a record says that the rows about it say again, each in a column of the same name. */
const SAID_AGAIN = [
  'currency',
  'portfolio_company_id',
  'sponsor_fund_id',
  'sponsor_id',
  'vehicle_id',
];
/** All that says how the rows about a record are read. */
export const READ_UNDER = [...SAID_AGAIN, 'deal_type', 'vehicle_type'];
const INVESTMENT = 'core.investment';

/** Where rows name a record and say something of it: in a column, or by the table they stand in. */
interface Place extends Record<string, unknown> {
  table: string;
  names: string;
  says: string | null;
  /** What a row of the table says by standing there; left out where that is whatever the record says. */
  always?: string;
  /** Which rows `t` of the table say it; left out where each of them does. */
  only?: string;
}
const ofForm = (table: string, always: string): Place => ({
  table,
  names: 'investment_id',
  says: null,
  always,
});
/** What only an investment in the equity of a company has, and what only a loan has. */
const OF_ONE_FORM: readonly Place[] = [
  ofForm('mon.security_class', 'equity'),
  ofForm('mon.quarterly_performance', 'equity'),
  ofForm('mon.credit_terms', 'credit'),
  ofForm('mon.credit_performance', 'credit'),
  { table: 'mon.underwriting_case', names: 'investment_id', says: 'form' },
];
/** What was asked for, shared out or decided in the pipeline is in the currency of the deal, and keeps none of its own. */
const OF_A_DEAL: readonly Place[] = [
  { table: 'deal.allocation', names: 'opportunity_id', says: null },
  { table: 'deal.closing', names: 'opportunity_id', says: null },
  { table: 'deal.ic_decision', names: 'opportunity_id', says: null, only: 't.amount is not null' },
  { table: 'deal.split', names: 'opportunity_id', says: null },
];
/** A new investment that names no deal type has that of its vehicle. */
const IN_A_VEHICLE: readonly Place[] = [
  { table: INVESTMENT, names: 'vehicle_id', says: 'deal_type' },
];

/** The records, figures and deals that name a record of this table and say one of these again. */
async function placesOf(tx: Tx, table: string, columns: readonly string[]): Promise<Place[]> {
  const found = await tx.execute<Place>(sql`
    select n.nspname || '.' || c.relname as "table", a.attname as names, b.attname as says
      from pg_constraint k
      join pg_class c on c.oid = k.conrelid
      join pg_namespace n on n.oid = c.relnamespace and n.nspname in ('core', 'deal', 'mon')
      join pg_attribute a on a.attrelid = c.oid and k.conkey = array[a.attnum]
      join pg_attribute b on b.attrelid = c.oid and not b.attisdropped
       and b.attname = any(${asArray(columns)}::text[])
     where k.contype = 'f' and k.confrelid = ${table}::regclass
     order by 1, 2, 3`);
  return found.rows;
}

/** A change that would go back, by the column of the record, and what a row under it says. */
interface Asked {
  on: RowKey;
  id: string;
  column: string;
  now: string;
}

/** The changes of one column that would go back, by what each says today and would say again. */
function goingBack(
  rows: readonly ChangedRow[],
  column: string,
  as: (value: string | null) => string | null = (value) => value,
): Asked[] {
  return rows.flatMap(({ key, id, columns }) => {
    const goes = columns.get(column);
    if (goes?.what !== 'back') return [];
    const [now, before] = [goes.from, goes.to].map((json) => as(JSON.parse(json) as string | null));
    const isSame = now === null || now === undefined || now === before;
    return isSame ? [] : [{ on: key, id, column, now }];
  });
}

const formOf = (dealType: string | null): string | null =>
  dealType === null ? null : underwritingFormOf(dealType);

async function questionsOf(tx: Tx, { changed, joins }: Written): Promise<SQL[]> {
  const byTable = new Map<string, ChangedRow[]>();
  for (const row of changed.values())
    byTable.set(row.table, [...(byTable.get(row.table) ?? []), row]);
  const said = ({ says, always }: Place): SQL =>
    says !== null
      ? sql`t.${named(says)}::text`
      : always === undefined
        ? sql`x.now`
        : sql`${always}::text`;
  const ask = (place: Place, asked: readonly Asked[]): SQL => {
    const { table, names, says, only = 'true' } = place;
    return sql`
    select ${table}::text as "table", t.id::text as id, ${names}::text as names, ${says}::text as says,
        x."on", x."column"
      from jsonb_to_recordset(${JSON.stringify(asked)}::jsonb)
        as x ("on" text, id uuid, "column" text, now text)
      join ${named(table)} t on t.${named(names)} = x.id and ${said(place)} = x.now
     where ${named(only)} and ${mayBeTakenOut(table) ? inTheBook('t', idsOf(joins)) : sql`true`} ${notWithdrawn(table)}`;
  };
  const questions: SQL[] = [];
  for (const [table, rows] of byTable) {
    const again = new Map(SAID_AGAIN.map((column) => [column, goingBack(rows, column)] as const));
    const columns = SAID_AGAIN.filter((column) => (again.get(column) ?? []).length > 0);
    if (columns.length > 0)
      for (const place of await placesOf(tx, table, columns))
        questions.push(ask(place, again.get(place.says ?? '') ?? []));
    const [places, asked] =
      table === INVESTMENT
        ? [OF_ONE_FORM, goingBack(rows, 'deal_type', formOf)]
        : table === 'core.vehicle'
          ? [IN_A_VEHICLE, goingBack(rows, 'vehicle_type', dealTypeIn)]
          : table === 'deal.opportunity'
            ? [OF_A_DEAL, goingBack(rows, 'currency')]
            : [[], []];
    if (asked.length > 0) questions.push(...places.map((place) => ask(place, asked)));
  }
  return questions;
}

export interface EnteredUnder {
  /** What came after the file and was entered under what it made a record on file say. */
  since: readonly Under[];
  /** The rows of the file itself that say the same, each with those that stay when it does. */
  tied: ReadonlyMap<RowKey, readonly RowKey[]>;
}

export async function enteredUnder(tx: Tx, written: Written): Promise<EnteredUnder> {
  const { added, changed } = written;
  const found = await askEach<{
    table: string;
    id: string;
    names: string;
    says: string | null;
    on: RowKey;
    column: string;
  }>(tx, await questionsOf(tx, written));
  const tied = new Map<RowKey, RowKey[]>();
  const tie = (key: RowKey, to: RowKey): void => {
    const those = tied.get(key);
    if (those === undefined) tied.set(key, [to]);
    else those.push(to);
  };
  const others = found.flatMap(({ table, id, names, says, ...of }) => {
    const key = keyOf(table, id);
    const columns = says === null ? [names] : [names, says];
    const isAdded = added.has(key);
    const goesBack = (column: string): boolean =>
      changed.get(key)?.columns.get(column)?.what === 'back';
    if (!isAdded && !columns.some(goesBack)) return [{ ...of, table, id, key, columns }];
    tie(key, of.on);
    // One that the file added may leave from under the change, and not the other way round.
    if (!isAdded) tie(of.on, key);
    return [];
  });
  if (others.length === 0) return { since: [], tied };
  const saying = await sayingSince(
    tx,
    written,
    others.flatMap(({ on, key }) => [on, key]),
  );
  const since = others.flatMap(({ on, column, table, id, key, columns }) => {
    const at = saying(key, columns);
    return at > saying(on, [column]) ? [{ on, table, id, at }] : [];
  });
  return { since, tied };
}
