import { D } from '@pb/calc';
import type { BookKind } from '@pb/contracts';
import { lastPlaceOf } from './adds-up.js';
import { oneDay, type Heading } from './headings.js';
import { amountIn } from './ledger-form.js';
import type { GridTable, TableColumn } from './table.js';
import { dateParts } from './values.js';

/*
 * The sums of each quarter, and no totals to date (decision 0041, D7 and D51). "Capital paid in by
 * quarter" has for every quarter what was paid in it, and "Calls" over the quarters of a year too.
 * Read as what was paid in until then, a fund that called nothing last quarter would never have
 * called anything. A total to date does not fall from one quarter to the next, and the sums of
 * quarters do so all the time.
 */

/** Words over a table, or over a column, that say its figures are of one period each. */
const BY_PERIOD =
  /\b(?:by|per|each|every|for each|in each) (?:calendar |fiscal )?(?:quarter|month|year|half[- ]?year|period)\b|\b(?:quarterly|monthly|yearly|annual)\b/i;
export const OF_ALL_TIME =
  /\b(?:to[- ]?date|cumulative|since inception|itd|so far|running total)\b/i;

const SO_FAR = /\b(?:ytd|year[- ]to[- ]date|so far)\b/i;

/** A total can be put right by a little. A sum of another quarter is mostly far from the last one. */
const FAR_BELOW = '0.8';
/**
 * A total to date is put right now and then, and rises or stays the rest of the time. Sums of
 * periods fall about as often as they rise, and are seldom the same twice.
 */
const FOR_EACH_FALL = 3;
/** So many rises without a fall are no accident: the figures are totals to date. */
const RISES_OF_A_TOTAL = 3;

/**
 * Whether amounts over time are the sums of each period. `series` are those of each investment in
 * the order of their days, and `names` the words over the table.
 */
export function areSumsOfPeriods(
  series: readonly (readonly string[])[],
  names: readonly string[],
): boolean {
  let [rises, falls, ends, stays] = [0, 0, 0, 0];
  for (const amounts of series)
    for (const [i, amount] of amounts.entries()) {
      const before = amounts[i - 1];
      if (before === undefined) continue;
      const [now, last] = [D(amount).abs(), D(before).abs()];
      if (now.gt(last)) rises += 1;
      else if (now.lt(last.times(FAR_BELOW))) falls += 1;
      else if (!now.isZero()) stays += 1;
      if (now.isZero() && !last.isZero()) ends += 1;
    }
  const isSaid = names.some((name) => BY_PERIOD.test(name) && !OF_ALL_TIME.test(name));
  // Nothing in a quarter after something in the one before: under such a title that is a sum.
  if (falls > 0) return (isSaid && ends > 0) || falls * FOR_EACH_FALL >= rises + stays;
  // Without an amount there is nothing to be the sum of anything.
  if (series.flat().every((amount) => D(amount).isZero())) return false;
  return isSaid && stays === 0 && rises < RISES_OF_A_TOTAL;
}

/** Whether amounts over time are totals to date: they rise time and again, and never fall. */
export function areTotalsToDate(series: readonly (readonly string[])[]): boolean {
  let rises = 0;
  for (const amounts of series)
    for (const [i, amount] of amounts.entries()) {
      const [now, last] = [D(amount).abs(), D(amounts[i - 1] ?? amount).abs()];
      if (now.lt(last)) return false;
      if (now.gt(last)) rises += 1;
    }
  return rises >= RISES_OF_A_TOTAL;
}

/** "YTD", "2026 so far": the sum of the periods of a year, beside the ones it adds up. */
export const isSoFar = ({ text }: Heading): boolean => SO_FAR.test(text);

/**
 * Whether another column of a table adds up the ones of each period: "Total", "YTD", "FY 2026".
 * Nobody adds up totals to date. `isRow` tells the rows that count.
 */
export function areAddedUp(
  table: GridTable,
  parts: readonly TableColumn[],
  isRow: (row: number) => boolean = () => true,
): boolean {
  const { grid, columns, header, end, repeats } = table;
  if (parts.length < 2) return false;
  const rows: number[] = [];
  for (let row = header + 1; row < end; row += 1)
    if (!repeats.has(row) && isRow(row)) rows.push(row);
  return columns.some((total) => {
    if (parts.includes(total)) return false;
    let proven = 0;
    for (const row of rows) {
      const cells = grid.rows[row] ?? [];
      const said = amountIn(cells[total.index]);
      const amounts = parts.map(({ index }) => D(amountIn(cells[index]) ?? '0'));
      if (said === null) {
        if (amounts.some((amount) => !amount.isZero())) return false;
        continue;
      }
      const sum = amounts.reduce((so, amount) => so.plus(amount), D('0'));
      const off = lastPlaceOf([...amounts, D(said)])
        .times(amounts.length)
        .div('2');
      if (sum.minus(said).abs().gt(off)) return false;
      // One amount in a row is as well the total as the last one of them.
      if (amounts.filter((amount) => !amount.isZero()).length > 1) proven += 1;
    }
    return proven > 0;
  });
}

/** Whether a person said that the sheet holds figures of a day, and so no sums. */
export const saysOtherwise = ({ kind }: { kind?: BookKind | undefined }): boolean =>
  kind !== undefined && kind !== 'cash_flow';

/** The amounts of each row under columns that stand in the order of their days. */
export function alongRows(
  { grid, header, end, repeats }: GridTable,
  columns: readonly TableColumn[],
): string[][] {
  const series: string[][] = [];
  for (let row = header + 1; row < end; row += 1)
    if (!repeats.has(row))
      series.push(columns.flatMap(({ index }) => amountIn(grid.rows[row]?.[index]) ?? []));
  return series;
}

/** The amounts of one column for each name of a table, in the order of the days beside them. */
export function byDay(
  { grid, header, end, repeats }: GridTable,
  { whose, day, amount }: { whose: readonly number[]; day: number; amount: number },
): string[][] {
  const all = new Map<string, { on: string; said: string }[]>();
  for (let row = header + 1; row < end; row += 1) {
    const cells = grid.rows[row] ?? [];
    const parts = dateParts(cells[day]?.text ?? '');
    const on = parts === null ? null : oneDay(parts);
    const said = amountIn(cells[amount]);
    if (repeats.has(row) || on === null || said === null) continue;
    const name = whose.map((index) => cells[index]?.text.trim() ?? '').join('|');
    all.set(name, [...(all.get(name) ?? []), { on, said }]);
  }
  return [...all.values()].map((own) =>
    own.sort((a, b) => (a.on < b.on ? -1 : 1)).map(({ said }) => said),
  );
}
