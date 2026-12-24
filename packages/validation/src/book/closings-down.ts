import { D } from '@pb/calc';
import type { BookFinding } from '@pb/contracts';
import { apartFrom, cellOf } from './across-parts.js';
import type { Named } from './across-parts.js';
import { areClosings, closingOver } from './closings.js';
import { oneDay } from './heading-text.js';
import { readHeading } from './headings.js';
import { amountIn } from './ledger-form.js';
import type { BookCell } from './reading.js';
import { say } from './say.js';
import { isAhead } from './still-to-come.js';
import type { GridTable, TableColumn } from './table.js';
import { dateParts } from './values.js';

/*
 * What was signed at each closing of a vehicle, with the closings down the side (decision 0041,
 * D51): "First close", "Second close" and "Final close", or their days alone, and a client over
 * each column. The names of the closings give their numbers, and the last goes by how many there
 * were. A closing that is still to come has been signed by nobody. What had been committed in all
 * until each closing would count the first of them again and again, so it is not read.
 */

interface ClosingDown {
  row: number;
  number: number | null;
  /** The day in its name: "First close (28 March 2024)". */
  named: string | null;
  /** Its day, wherever the row gives it. */
  day: string | null;
  isAhead: boolean;
}

export interface ClosingsDown {
  /** The column with their names; null where their days alone tell them apart. */
  column: TableColumn | null;
  byRow: ReadonlyMap<number, ClosingDown>;
}

/** The columns of the rows, the names over the figures, and the rows that have some. */
interface Down {
  table: GridTable;
  own: readonly TableColumn[];
  named: readonly Named[];
  rows: readonly number[];
  /** The one column of the rows, where it gives the day of each. */
  days: TableColumn | null;
  /** The row that adds the others up, or null. */
  total: number | null;
  today: string | undefined;
}

export const STILL_AHEAD =
  'It is of a closing still to come, and what is expected of one is not on record.';
export const ALL_AHEAD = say(
  'closings_ahead',
  'warning',
  'Every closing on it is still to come, and what is expected of one is not on record, so nothing on it is read.',
);
export const NO_DAYS_DOWN =
  'No day stands with the closings, and a client commitment that is not on record yet needs one. Write the day of each closing in a column beside its name and add the file again, or give the day here if it is the same for them all.';

/** The closings of one vehicle after those of the other: each begins again with its first. */
function runsOf(closings: readonly ClosingDown[]): ClosingDown[][] {
  const runs: ClosingDown[][] = [];
  for (const one of closings) {
    const run = runs.at(-1);
    if (run === undefined || one.number === 1) runs.push([one]);
    else run.push(one);
  }
  return runs;
}

/** Gives the last closing its number, where the others are numbered in the order they stand in. */
function numberTheLast(run: readonly ClosingDown[]): void {
  const last = run.at(-1);
  const others = run.slice(0, -1);
  if (
    last?.number === null &&
    others.length > 0 &&
    others.every(({ number }, i) => number === i + 1)
  )
    last.number = run.length;
}

/** The closings down the side of a table; null where its rows are of something else. */
export function closingsDown({ table, own, rows, days, today }: Down): ClosingsDown | null {
  const textAt = (row: number, column: TableColumn): string =>
    cellOf(table, row, column)?.text.trim() ?? '';
  const column =
    own.find((one) => areClosings(rows.map((row) => textAt(row, one)).filter(Boolean))) ?? null;
  if (column === null && days === null) return null;
  const others = own.filter((one) => one !== column);
  const closings = rows.map((row): ClosingDown => {
    const heading = readHeading(column === null ? '' : textAt(row, column));
    const { number = null, isAhead: isExpected = false } = closingOver(heading) ?? {};
    const named = heading.spans === true ? null : heading.period;
    const [beside] = others.flatMap((one) => dateParts(textAt(row, one)) ?? []);
    const day = named ?? (beside === undefined ? null : oneDay(beside));
    return { row, number, named, day, isAhead: isExpected || isAhead(day, today) };
  });
  if (column !== null) runsOf(closings).forEach(numberTheLast);
  return { column, byRow: new Map(closings.map((one) => [one.row, one])) };
}

/** Whether several closings were held and none has its day, so that one day is not asked for as if it were of them all. */
export function areWithoutDays(closings: ClosingsDown | null): boolean {
  const held = [...(closings?.byRow.values() ?? [])].filter(({ isAhead: isOpen }) => !isOpen);
  return held.length > 1 && held.every(({ day }) => day === null);
}

/** Whether amounts never fall, and none is missing once there was one. */
function areNeverLess(amounts: readonly (string | null)[]): boolean {
  const own = amounts.slice(amounts.findIndex((amount) => amount !== null));
  return own.every((amount, i) => i === 0 || D(amount ?? '0').gte(own[i - 1] ?? '0'));
}

/** What to say where the figures of each closing can be what had been committed in all until then; null where they are not. */
export function sayToDate(
  { column, byRow }: ClosingsDown,
  { table, named, total }: Down,
): BookFinding | null {
  const held = [...byRow.values()].filter((one) => !one.isAhead);
  const cellsOf = (one: Named, rows: readonly ClosingDown[]): (BookCell | undefined)[] =>
    rows.map(({ row }) => cellOf(table, row, one.column));
  const isToDate = runsOf(held).some((run) => {
    const isDated = run.every(({ day }) => day !== null);
    const inOrder = isDated
      ? [...run].sort((a, b) => ((a.day ?? '') < (b.day ?? '') ? -1 : 1))
      : run;
    const series = named.map((one) => cellsOf(one, inOrder).map(amountIn));
    const several = series.filter((amounts) => amounts.filter((one) => one !== null).length > 1);
    return several.length > 0 && series.every(areNeverLess);
  });
  if (!isToDate) return null;
  // A line that adds the closings up says that each has its own.
  const sums = named.flatMap((one) => {
    const parts = cellsOf(one, held);
    const isOfSeveral = parts.filter((part) => amountIn(part) !== null).length > 1;
    return total === null || !isOfSeveral
      ? []
      : (apartFrom(cellOf(table, total, one.column), parts) ?? []);
  });
  if (sums.length > 0 && sums.every(({ isApart }) => !isApart)) return null;
  const each = column === null ? 'day' : 'closing';
  return say(
    'to_date',
    'warning',
    `No amount falls from one ${each} to the next, so each can be what had been committed in all until then, and would be counted again. So nothing is read. Keep the last ${each} alone, or, if they are what was signed at each, add a line with the total of every column.`,
    null,
    named[0]?.column.cell,
  );
}
