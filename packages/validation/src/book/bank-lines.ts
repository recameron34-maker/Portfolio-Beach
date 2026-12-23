import { D } from '@pb/calc';
import type { BookFinding, BookKind } from '@pb/contracts';
import { placeOf, placesOf } from './columns.js';
import { amountIn } from './ledger-form.js';
import { onOrdinaryDays } from './payments.js';
import type { ColumnUse } from './recognize.js';
import { say, upper } from './say.js';
import type { GridTable } from './table.js';

/*
 * Money that moves between a vehicle and its bank (decision 0041, D51). What is drawn from a
 * credit line and paid back looks like a call and a distribution, and the balance of a cash
 * account like the closing balance of a statement. Neither is of an investment: recorded, a
 * vehicle would have paid its lender as if it were a company it holds, or a fund would be worth
 * what is in the bank.
 */

/** What a vehicle borrows with, over a list. A fund that lends has such words in its name. */
const BORROWED =
  /\b(?:subscription|sub|capital call|credit|nav|revolving|revolving credit|working capital|overdraft|bank) (?:lines?|facilit(?:y|ies))\b(?! (?:fund|partners|capital|opportunities)\b)|\b(?:sublines?|revolvers?|overdrafts?|borrowings?)\b/i;

/** Whether some words over a list say so; a file may have them as "capital-call-line". */
const isBorrowed = (name: string): boolean => BORROWED.test(name.replace(/[-_.\s]+/g, ' '));

const NAMES: ReadonlySet<string> = new Set(['company', 'fund', 'investmentNumber']);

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

/**
 * Why a list of what went in and out of an account is not read; null when it is none. `names` are
 * the words over the table: its titles, its tab, the name of its file.
 */
export function movedAtBank(
  table: GridTable,
  { kind, columns }: { kind: BookKind; columns: readonly ColumnUse[] },
  names: readonly string[],
): BookFinding | null {
  if (kind !== 'cash_flow' && kind !== 'statement') return null;
  if (columns.some(({ field }) => field !== null && NAMES.has(field))) return null;
  const borrowed = names.find(isBorrowed);
  if (borrowed !== undefined)
    return say(
      'at_the_bank',
      'warning',
      `It is about borrowed money ("${borrowed}"). A cash flow here is between one of our vehicles and an investment or a fund, so nothing is read. If the money was lent to an investment, say that the rows are cash flows to have them read.`,
    );
  const balance = columns.find(({ field }) => field === 'value')?.column;
  if (kind !== 'statement' || balance === undefined) return null;
  const free = columns.filter(({ field }) => field === null).map(({ column }) => column);
  const moved = moversOf(
    table,
    balance.index,
    free.map(({ index }) => index),
  );
  if (moved === null || !onOrdinaryDays(table, columns, 'asOf')) return null;
  const by = placesOf(free.filter(({ index }) => moved.includes(index)));
  return say(
    'at_the_bank',
    'warning',
    `${upper(placeOf(balance))} moves with each line, by what ${by} ${moved.length === 1 ? 'gives' : 'give'}, so these are the lines of a bank account and no capital account statement, and nothing is read. To record what was paid for investments and what came back, list those lines with the company or the fund of each.`,
    null,
    balance.cell,
  );
}
