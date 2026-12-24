import { D } from '@pb/calc';
import type { BookFinding, BookKind } from '@pb/contracts';
import { placeOf, placesOf } from './columns.js';
import { amountIn } from './ledger-form.js';
import { onOrdinaryDays } from './payments.js';
import type { ColumnUse } from './recognize.js';
import { say, upper } from './say.js';
import { NAMES_INVESTMENT } from './sections.js';
import type { GridTable } from './table.js';

/*
 * The lines of a bank account (decision 0041, D51). The balance of one looks like the closing
 * balance of a statement, and a fund would be worth what is in the bank. The amounts tell it from
 * a statement: each balance is the one before it with what the line moved. What a list says of
 * itself, by its title or its headings, is in other-list-words.ts.
 */

/** The code of what is said of such a list. */
export const AT_THE_BANK = 'at_the_bank';

/** The columns that move a balance from each line to the next one, or null when none do. */
function moversOf(
  { grid, header, end, repeats }: GridTable,
  balance: number,
  free: readonly number[],
): number[] | null {
  const rows: number[] = [];
  for (let row = header + 1; row < end; row += 1)
    if (!repeats.has(row) && amountIn(grid.rows[row]?.[balance]) !== null) rows.push(row);
  const at = (row: number, column: number): ReturnType<typeof D> =>
    D(amountIn(grid.rows[row]?.[column]) ?? '0');
  // The newest line is first in some.
  const ways = [rows, [...rows].reverse()];
  const areMovedBy = (columns: readonly number[], signs: readonly number[]): boolean =>
    ways.some((lines) => {
      let moved = 0;
      for (const [i, row] of lines.entries()) {
        const before = lines[i - 1];
        if (before === undefined) continue;
        let sum = at(before, balance);
        columns.forEach((column, j) => (sum = sum.plus(at(row, column).times(signs[j] ?? 1))));
        if (!sum.equals(at(row, balance))) return false;
        if (!at(before, balance).equals(at(row, balance))) moved += 1;
      }
      return moved > 1;
    });
  for (const [i, one] of free.entries()) {
    if (areMovedBy([one], [1]) || areMovedBy([one], [-1])) return [one];
    for (const other of free.slice(i + 1))
      if (areMovedBy([one, other], [1, -1]) || areMovedBy([one, other], [-1, 1]))
        return [one, other];
  }
  return null;
}

/** Why the lines of a bank account are not read; null for every other table. */
export function movedAtBank(
  table: GridTable,
  { kind, columns }: { kind: BookKind; columns: readonly ColumnUse[] },
): BookFinding | null {
  const balance = columns.find(({ field }) => field === 'value')?.column;
  if (kind !== 'statement' || balance === undefined) return null;
  if (columns.some(({ field }) => NAMES_INVESTMENT.has(field ?? ''))) return null;
  const free = columns.filter(({ field }) => field === null).map(({ column }) => column);
  const moved = moversOf(
    table,
    balance.index,
    free.map(({ index }) => index),
  );
  if (moved === null || !onOrdinaryDays(table, columns, 'asOf')) return null;
  const by = placesOf(free.filter(({ index }) => moved.includes(index)));
  return say(
    AT_THE_BANK,
    'warning',
    `${upper(placeOf(balance))} moves with each line, by what ${by} ${moved.length === 1 ? 'gives' : 'give'}, so these are the lines of a bank account and no capital account statement, and nothing is read. To record what was paid for investments and what came back, list those lines with the company or the fund of each.`,
    null,
    balance.cell,
  );
}
