import { D } from '@pb/calc';
import { amountIn } from './ledger-form.js';
import type { BookCell } from './reading.js';
import type { GridTable } from './table.js';
import { dateParts, isGap } from './values.js';

/*
 * A line under each block that adds it up and says nothing (decision 0041, D51). It has no name,
 * no day and no word, only the sums. Taken for one more line of the list it ended the block, so
 * that the name over it no longer held for the lines under it, and a list of payments with both a
 * sum of what went out and one of what came back on such a line was no list of payments any more.
 */

const isDay = ({ kind, text }: BookCell): boolean =>
  kind === 'date' || (kind === 'text' && dateParts(text) !== null);

/** The rows of a table that hold nothing but the sums of the lines over them, zero-based. */
export function sumsWithoutWords({
  grid,
  header,
  end,
  repeats,
  columns,
}: GridTable): ReadonlySet<number> {
  const found = new Set<number>();
  let block: number[] = [];
  const at = (row: number, column: number): string | null => {
    const cell = grid.rows[row]?.[column];
    return cell === undefined || isDay(cell) ? null : amountIn(cell);
  };
  for (let row = header + 1; row < end; row += 1) {
    if (repeats.has(row)) continue;
    const filled = (grid.rows[row] ?? []).flatMap((cell, column) =>
      cell.kind === 'empty' || isGap(cell.text) ? [] : [{ cell, column }],
    );
    const isBare = filled.length > 0 && filled.every(({ column }) => at(row, column) !== null);
    if (!isBare || block.length < 2) {
      if (filled.length > 0) block.push(row);
      continue;
    }
    const given = columns.filter(({ index }) => at(row, index) !== null);
    let sums = 0;
    const fits = given.every(({ index }) => {
      const stated = D(at(row, index) ?? '0');
      const above = block.flatMap((line) => at(line, index) ?? []);
      const sum = above.reduce((all, amount) => all.plus(amount), D('0'));
      if (above.length > 0 && stated.equals(sum)) {
        sums += 1;
        return true;
      }
      // What a column has come to so far stands on the line once more.
      return stated.equals(above.at(-1) ?? '0');
    });
    if (fits && sums > 0) {
      found.add(row);
      block = [];
    } else block.push(row);
  }
  return found;
}
