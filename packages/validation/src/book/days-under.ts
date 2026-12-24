import type { TableColumn, GridTable } from './table.js';
import { cellsUnder } from './columns.js';
import { dateParts } from './values.js';

/** The day a cell gives, as the last one it can be: "05/06/2026", "Q3 2026"; null when it gives none. */
export function dayIn(text: string): string | null {
  const { dayFirst = null, monthFirst = null, period = null } = dateParts(text) ?? {};
  const all = [dayFirst, monthFirst, period].filter((day) => day !== null);
  return all.sort().at(-1) ?? null;
}

/** The days under a column, the earliest first. */
export const daysUnder = (table: GridTable, column: TableColumn): string[] =>
  [...cellsUnder(table, column)].flatMap(({ text }) => dayIn(text) ?? []).sort();
