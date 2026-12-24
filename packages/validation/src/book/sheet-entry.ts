import type { BookSheet } from '@pb/contracts';
import { asSaved, columnOf } from './read-table.js';
import { REASONS, rowText } from './rows.js';
import type { GridTable, TableColumn } from './table.js';

/** How a sheet became the table that was put together from it. */
export interface PutTogether {
  /** The sheet as the file has it. */
  table: GridTable;
  /** The table that was read in its place. */
  together: GridTable;
  /** The rows of the sheet that are on none of its rows, zero-based, with the reason of each. */
  left: Iterable<readonly [row: number, reason: string]>;
  /** The column of that table which one of the sheet was read as. */
  readAs: (column: TableColumn) => TableColumn | undefined;
}

/**
 * The entry of a sheet as the file has it, from that of the table that was read in its place:
 * every column and every row of the sheet is there, read or left out with the reason.
 */
export function entryOfSheet(
  sheet: BookSheet,
  { table, together, left, readAs }: PutTogether,
): BookSheet {
  const skipped = new Map<number, BookSheet['skipped'][number]>();
  const skip = (row: number, reason: string): void => {
    const text = rowText(table.grid.rows[row] ?? []);
    const why = text === '' ? REASONS.empty : reason;
    if (!skipped.has(row)) skipped.set(row, { row: row + 1, reason: why, text });
  };
  for (let row = table.top; row < table.headerTop; row += 1)
    if (table.saidOfNames?.has(row) !== true) skip(row, REASONS.title);
  for (const [row, reason] of left) skip(row, reason);
  for (const { row, reason } of sheet.skipped) skip(row - 1, reason);
  const entries = new Map(together.columns.map((column, i) => [column, sheet.columns[i]]));
  return {
    ...sheet,
    headerRow: table.header + 1,
    columns: table.columns.map((column) => {
      const read = entries.get(readAs(column) ?? column);
      const entry = columnOf(table, column);
      return read === undefined ? entry : { ...entry, field: read.field, scale: read.scale };
    }),
    skipped: [...skipped.values()].sort((a, b) => a.row - b.row),
    // A table on the sheet itself has said it already.
    findings: [...(together.grid === table.grid ? [] : asSaved(table)), ...sheet.findings],
  };
}
