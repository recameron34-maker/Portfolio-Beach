import { D } from '@pb/calc';
import { placeOf } from './columns.js';
import { amountIn } from './ledger-form.js';
import type { ColumnUse } from './recognize.js';
import type { GridTable } from './table.js';
import { rowsUnder } from './table.js';

/*
 * What was called in a quarter beside what is left to call (decision 0041, D51): "Unfunded at
 * start | Called | Unfunded at end". The rows prove that it is of the quarter, as the one less it
 * gives the other, and the record of a commitment keeps what was called since the first day.
 */

/** Leaves out what was called in a period, where the rows roll what is left to call forward. */
export function leaveCallsOfPeriod(table: GridTable, uses: readonly ColumnUse[]): void {
  const useOf = (key: string): ColumnUse | undefined => uses.find(({ field }) => field === key);
  const [called, left, committed] = [useOf('paidIn'), useOf('unfunded'), useOf('committed')];
  if (called === undefined || left === undefined || called.strength === 'given') return;
  const rows = rowsUnder(table).map((row) => {
    const cells = table.grid.rows[row] ?? [];
    return (use: ColumnUse): string | null => amountIn(cells[use.column.index]);
  });
  /** Whether a column less what was called gives what is left, on every row that has all three. */
  const comesTo = (from: ColumnUse): boolean => {
    const all = rows.flatMap((of) => {
      const [start, less, end] = [of(from), of(called), of(left)];
      return start === null || less === null || end === null
        ? []
        : [{ start: D(start), less: D(less).abs(), end: D(end) }];
    });
    const moved = all.filter(({ less }) => !less.isZero());
    return moved.length > 0 && all.every(({ start, less, end }) => start.minus(less).eq(end));
  };
  if (committed !== undefined && comesTo(committed)) return;
  const before = uses.find((use) => use.field === null && use !== called && comesTo(use));
  if (before === undefined) return;
  called.field = null;
  called.strength = null;
  called.reason = `it is what was called in the period, as ${placeOf(before.column)} ("${before.column.heading.text}") less it gives ${placeOf(left.column)}, and the record keeps what was called to date`;
}
