import { D } from '@pb/calc';
import { amountIn } from './ledger-form.js';
import type { GridTable } from './table.js';

/*
 * Columns that make another one, row by row (decision 0041, D7): the value at the end out of the
 * one at the start and what moved between them. What headings leave open the amounts often prove.
 */

export type Amount = ReturnType<typeof D>;
export const ZERO: Amount = D('0');

/** The rows of a table with an amount in the first and the last of some columns, and all of theirs. */
export function rowsWith(
  { grid, header, end, repeats }: GridTable,
  at: readonly number[],
): Amount[][] {
  const rows: Amount[][] = [];
  for (let row = header + 1; row < end; row += 1) {
    if (repeats.has(row)) continue;
    const amounts = at.map((index) => amountIn(grid.rows[row]?.[index]));
    if (amounts[0] === null || amounts.at(-1) === null) continue;
    rows.push(amounts.map((amount) => D(amount ?? '0')));
  }
  return rows;
}

/** How many columns can stand between: to try more of them costs too long. */
const MOST_BETWEEN = 7;
/** So many rows prove it, and a long list need not be gone through for every way to add up. */
const ROWS_TRIED = 200;
/** One row proves it when it moved by so many units of what all its amounts are whole in. */
const NO_ACCIDENT = 1000;
const COARSEST = 9;

/** An amount is added, taken off, or neither. */
const SIGNS = [1, -1, 0] as const;

/**
 * The columns between the first and the last that make the last amount of each row out of the
 * first one, counted from nought; null when they do not. As many as can be: a column of noughts
 * moved nothing.
 */
export function makersOf(all: readonly (readonly Amount[])[]): number[] | null {
  const rows = all.slice(0, ROWS_TRIED);
  const count = (rows[0]?.length ?? 0) - 2;
  if (count < 1 || count > MOST_BETWEEN || !isNoAccident(rows)) return null;
  // Each figure is rounded, and so their sum can be off by one of the last place.
  const off = lastPlaceOf(rows.flat());
  const isMadeBy = (signs: readonly number[]): boolean =>
    rows.every((row) => {
      const [first = ZERO, ...between] = row;
      const sum = signs.reduce((so, sign, i) => so.plus((between[i] ?? ZERO).times(sign)), first);
      const last = row.at(-1) ?? ZERO;
      return sum.minus(last).abs().lte(off);
    });
  let best: number[] = [];
  const tryFrom = (signs: readonly number[]): void => {
    if (best.length === count) return;
    if (signs.length < count) {
      for (const sign of SIGNS) tryFrom([...signs, sign]);
      return;
    }
    const used = signs.flatMap((sign, i) => (sign === 0 ? [] : i));
    if (used.length > best.length && isMadeBy(signs)) best = used;
  };
  tryFrom([]);
  return best.length === 0 ? null : best;
}

/** One of the last place that amounts are written to: "0.1" of 33.8 and 61. */
export const lastPlaceOf = (amounts: readonly Amount[]): Amount =>
  D('10').pow(-Math.max(0, ...amounts.map((amount) => amount.decimalPlaces())));

/** The largest power of ten that amounts are whole in, up to a thousand million. */
export function grainOf(amounts: readonly Amount[]): Amount {
  const least = lastPlaceOf(amounts);
  let grain = D('10').pow(COARSEST);
  while (grain.gt(least) && amounts.some((amount) => !amount.mod(grain).isZero()))
    grain = grain.div('10');
  return grain;
}

/** Whether enough of the last amounts differ from the first for a sum to be met by no accident. */
function isNoAccident(rows: readonly (readonly Amount[])[]): boolean {
  const off = lastPlaceOf(rows.flat());
  const changes = rows
    .map((row) => (row.at(-1) ?? ZERO).minus(row[0] ?? ZERO).abs())
    .filter((change) => change.gt(off));
  if (changes.length !== 1) return changes.length > 1;
  const least = grainOf(rows.flat()).times(NO_ACCIDENT);
  return changes.some((change) => change.gte(least));
}
