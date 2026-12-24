import { sql } from 'drizzle-orm';
import type { Tx } from '@pb/db';
import { APPROVED } from '../book/figures.js';
import { FIRST_ON_RECORD, STATED } from '../book/model.js';
import { asArray, askEach, micros, named } from './catalog.js';
import { BEGAN, hasBegun, rowsOf } from './gather.js';
import type { Image, Row } from './gather.js';
import type { Plan, Return } from './plan.js';
import { partnersOf, textOf } from './said.js';
import { goesBackTo, ofRecord } from './stack.js';
import type { Step } from './stack.js';

/*
 * When a position began, once a file is taken back (docs/03, core.investment; decision 0041 D39).
 * The day and how it is known are one fact in two columns: somebody stated it, or it is the first
 * day the record knows of the position. So the two go back together, and a day that nobody stated
 * is the first one of what stays. Put back column by column, the wrong year of one payment would
 * stand on an investment that a later list is right about, and a date that a later list states
 * would go with the payment it was first known from.
 */

/** The figures that make a day known, each with the column of its day (book/finish.ts). */
const DAY_OF: Readonly<Record<string, string>> = {
  'mon.cash_flow': 'flow_date',
  'mon.position_statement': 'as_of',
  'mon.valuation': 'period_end',
};

type Outcome = Pick<Plan, 'written' | 'leaves' | 'stays' | 'returns'>;
type Returning = Outcome['returns'] extends ReadonlyMap<unknown, infer T> ? T : never;

/** A record as it is once its values went back. */
export const afterwards = ({
  row: { image },
  columns,
}: Pick<Returning, 'columns'> & { row: Pick<Row, 'image'> }): { image: Image } => ({
  image: {
    ...image,
    ...Object.fromEntries([...columns].map(([c, { to }]) => [c, JSON.parse(to) as unknown])),
  },
});
/** Whose figure it is: what belongs to a commitment is kept by the commitment alone (docs/03). */
const holderOf = (figure: { image: Image }): string | null =>
  textOf(figure, 'commitment_id') ?? textOf(figure, 'investment_id');

/** The positions and commitments whose date goes back, or of which a figure leaves or goes back. */
function touchedBy({ leaves, returns }: Outcome): Set<string> {
  const figures: { image: Image }[] = [...leaves.values()].filter(({ table }) => table in DAY_OF);
  const holders: string[] = [];
  for (const one of returns.values()) {
    const { table, id } = one.row;
    if (table in DAY_OF) figures.push(one.row, afterwards(one));
    if (hasBegun(table) && Object.values(BEGAN[table]).some((column) => one.columns.has(column)))
      holders.push(id);
  }
  return new Set([...holders, ...figures.flatMap((figure) => holderOf(figure) ?? [])]);
}

/** The first day known of each position and commitment once the file has left, as far as anything says one. */
async function firstDays(
  tx: Tx,
  fileId: string,
  ids: readonly string[],
  { leaves, returns }: Outcome,
): Promise<ReadonlyMap<string, string>> {
  const asked = sql`(select unnest(${asArray(ids)}::uuid[]))`;
  const moving = [...leaves.values(), ...[...returns.values()].map(({ row }) => row)];
  const isStill = sql`t.taken_out_by is null
    and t.id not in (select unnest(${asArray(moving.map(({ id }) => id))}::uuid[]))`;
  const found = await askEach<{ holder: string; day: string | null }>(tx, [
    sql`select coalesce(t.commitment_id, t.investment_id)::text as holder, min(t.flow_date)::text as day
          from mon.cash_flow t where ${isStill} and t.status = ${APPROVED}
           and (t.commitment_id in ${asked} or t.investment_id in ${asked}) group by 1`,
    sql`select coalesce(t.commitment_id, t.investment_id)::text, min(t.as_of)::text
          from mon.position_statement t where ${isStill} and t.status = ${APPROVED}
           and (t.commitment_id in ${asked} or t.investment_id in ${asked}) group by 1`,
    sql`select t.investment_id::text, min(t.period_end)::text
          from mon.valuation t where ${isStill} and t.investment_id in ${asked} group by 1`,
    // A list may name a position as of a day and give no figure of it.
    sql`select r.target_id::text, min(r.payload -> 'values' ->> 'asOf')
          from stg.intake_row r join stg.intake_file f on f.id = r.intake_file_id
         where r.target_id in ${asked} and r.status = 'promoted' and r.taken_out_by is null
           and f.taken_out_by is null and f.id <> ${fileId}::uuid
           and r.payload ->> 'kind' in ('holding', 'commitment') group by 1`,
  ]);
  const days = found.map(({ holder, day }) => [holder, day] as const);
  for (const one of returns.values()) {
    const column = DAY_OF[one.row.table];
    const figure = afterwards(one);
    if (column !== undefined && (textOf(figure, 'status') ?? APPROVED) === APPROVED)
      days.push([holderOf(figure) ?? '', textOf(figure, column)]);
  }
  const first = new Map<string, string>();
  for (const [holder, day] of days) {
    const known = first.get(holder);
    if (day !== null && (known === undefined || day < known)) first.set(holder, day);
  }
  return first;
}

/** Every change of when a position began and of how that is known, as the one fact it is, oldest first. */
async function changesOf(tx: Tx, ids: readonly string[]): Promise<ReadonlyMap<string, Step[]>> {
  const found = await askEach<{ id: string; no: string; at: string; began: string }>(
    tx,
    Object.entries(BEGAN).map(
      ([table, { day, basis }]) => sql`
        select h.row_id::text as id, h.history_id::text as no, ${micros('h.at')}::text as at,
            jsonb_build_array(h.row_image ->> ${day}::text,
              coalesce(h.row_image ->> ${basis}::text, ${STATED}::text))::text as began
          from ${named(`${table}_history`)} h
         where h.op <> 'DELETE' and h.row_id in (select unnest(${asArray(ids)}::uuid[]))`,
    ),
  );
  const images = new Map<string, Step[]>();
  const last = new Map<string, string>();
  for (const { id, at, began } of found.sort((a, b) => Number(a.no) - Number(b.no))) {
    const before = last.get(id);
    last.set(id, began);
    if (before !== undefined)
      images.set(id, [...(images.get(id) ?? []), { at: Number(at), before, after: began }]);
  }
  return images;
}

/** What goes back, with the days on which positions began as they are once the file has left. */
export async function withFirstDates(
  tx: Tx,
  fileId: string,
  outcome: Outcome,
): Promise<Plan['returns']> {
  const { written, leaves, stays, returns } = outcome;
  const touched = touchedBy(outcome);
  if (touched.size === 0) return returns;
  const partners = await partnersOf(tx, touched);
  const ids = [...new Set([...touched, ...partners.keys()])];
  const holders: Row[] = [
    ...(await rowsOf(tx, 'core.investment', ids)),
    ...(await rowsOf(tx, 'core.commitment', ids)),
  ].filter(({ key }) => !leaves.has(key));
  const [days, changes] = [await firstDays(tx, fileId, ids, outcome), await changesOf(tx, ids)];
  const mine = new Set(written.times);

  const out = new Map(returns);
  for (const row of holders) {
    if (!hasBegun(row.table)) continue;
    const { day, basis } = BEGAN[row.table];
    const [began, known] = [textOf(row, day) ?? '', textOf(row, basis) ?? STATED];
    // What something rests on keeps what it says; a day that nobody stated is found anew all the same.
    const goes = stays.has(row.key)
      ? undefined
      : goesBackTo(changes.get(row.id) ?? [], mine, ofRecord(written.corrections, row.id));
    const [said = began, how = known] =
      goes?.what === 'back' ? (JSON.parse(goes.to) as string[]) : [];
    const ended = textOf(
      afterwards({ row, columns: out.get(row.key)?.columns ?? new Map() }),
      'exit_date',
    );
    const [first = said] = [
      ...[row.id, ...(partners.get(row.id) ?? [])].flatMap((id) => days.get(id) ?? []),
      ...(ended === null ? [] : [ended]),
    ].sort();
    const columns = new Map<string, Return>(out.get(row.key)?.columns);
    for (const [column, from, to] of [
      [day, began, how === FIRST_ON_RECORD ? first : said],
      [basis, known, how],
    ] as const)
      if (from === to) columns.delete(column);
      else columns.set(column, { from: JSON.stringify(from), to: JSON.stringify(to) });
    if (columns.size === 0) out.delete(row.key);
    else out.set(row.key, { row, columns });
  }
  return out;
}
