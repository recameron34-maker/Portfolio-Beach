import { D, isQuarterEnd } from '@pb/calc';
import { oneDay } from './heading-text.js';
import type { BookCell } from './reading.js';
import type { ColumnUse } from './recognize.js';
import type { GridTable } from './table.js';
import { dateParts, isGap, numberParts } from './values.js';

/*
 * Whether a table is a list of payments (decision 0041, D7). A ledger often carries more on its
 * lines than the payment: what is left to call after it, the balance, the fund's commitment. By
 * its headings it could then be an account at several dates. Its lines tell: a type on each, or
 * money in and money back that never stand on one line, on days that are no ends of quarters.
 */

/** The amount a cell writes, whatever its unit; null when it writes none. */
export function amountIn(cell: BookCell | undefined): string | null {
  if (cell?.kind === 'number') return cell.text;
  if (cell?.kind !== 'text' || isGap(cell.text)) return null;
  const parts = numberParts(cell.text);
  return parts?.point ?? parts?.comma ?? null;
}

const columnsOf = (columns: readonly ColumnUse[], ...fields: string[]): number[] =>
  columns.flatMap(({ field, column }) =>
    field !== null && fields.includes(field) ? [column.index] : [],
  );

/** The rows of a table that can hold a record. */
function* rowsOf({ grid, header, end, repeats }: GridTable): Generator<readonly BookCell[]> {
  for (let row = header + 1; row < end; row += 1) if (!repeats.has(row)) yield grid.rows[row] ?? [];
}

/** Which of some groups of columns hold an amount other than nought on a row. */
const said = (cells: readonly BookCell[], groups: readonly (readonly number[])[]): number[] =>
  groups.flatMap((group, i) =>
    group.some((index) => {
      const amount = amountIn(cells[index]);
      return amount !== null && !D(amount).isZero();
    })
      ? [i]
      : [],
  );

/** Whether two groups of columns ever hold an amount on one row. */
export function standTogether(
  table: GridTable,
  one: readonly number[],
  other: readonly number[],
): boolean {
  for (const cells of rowsOf(table)) if (said(cells, [one, other]).length > 1) return true;
  return false;
}

/**
 * Whether what is paid in and what comes back never stand on one row, and each stands alone on
 * some: a line for each payment. A row of totals to date has what was paid in on every one.
 */
export function standApart(table: GridTable, columns: readonly ColumnUse[]): boolean {
  const groups = [columnsOf(columns, 'contribution'), columnsOf(columns, 'distribution')];
  const [date] = columnsOf(columns, 'date');
  const alone = new Set<number>();
  for (const cells of rowsOf(table)) {
    // A line without its day is a sum of the others, with what went out and what came back.
    if (date !== undefined && dateParts(cells[date]?.text ?? '') === null) continue;
    const held = said(cells, groups);
    if (held.length > 1) return false;
    for (const group of held) alone.add(group);
  }
  return alone.size === 2;
}

/** Whether every day of a column ends a quarter, as the days of an account do. */
function areQuarterEnds(table: GridTable, columns: readonly ColumnUse[]): boolean {
  const [date] = columnsOf(columns, 'date');
  if (date === undefined) return false;
  for (const cells of rowsOf(table)) {
    const parts = dateParts(cells[date]?.text ?? '');
    const day = parts === null ? null : oneDay(parts);
    if (day !== null && !isQuarterEnd(day)) return false;
  }
  return true;
}

/** Whether the lines of a table read as cash flows can only be payments. */
export function isLedger(table: GridTable, columns: readonly ColumnUse[]): boolean {
  const typed = columns.some(({ field, bears }) => field === 'flowType' && bears === true);
  if (typed && columnsOf(columns, 'amount').length > 0) return true;
  return standApart(table, columns) && !areQuarterEnds(table, columns);
}
