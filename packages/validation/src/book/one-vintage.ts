import type { BookKind } from '@pb/contracts';
import { fieldsOfHeading } from './headings.js';
import { IDENTITY } from './sections.js';
import type { GridTable, TableColumn } from './table.js';
import { rowsUnder } from './table.js';

/*
 * A fund has one vintage (decision 0041, D51). "Vehicle | Year | Plan" gives a vehicle a line for
 * each year of its plan, and read as vintages those years would make the vehicle twice, each time
 * of another year.
 */

/** Kinds that have one row for each name. */
const ONE_ROW_EACH: ReadonlySet<BookKind> = new Set(['vehicle', 'fund'] as const);

/** Whether the years of a column cannot be vintages, as one name stands beside two of them. */
export function areNoVintages(kind: BookKind, table: GridTable, column: TableColumn): boolean {
  if (!ONE_ROW_EACH.has(kind)) return false;
  const name = table.columns.find(({ heading }) =>
    fieldsOfHeading(kind, heading).some(({ field }) => IDENTITY[kind].includes(field ?? '')),
  );
  if (name === undefined) return false;
  const years = new Map<string, string>();
  return rowsUnder(table).some((row) => {
    const textOf = ({ index }: TableColumn): string => table.grid.rows[row]?.[index]?.text ?? '';
    const [who, year] = [textOf(name).trim().toLowerCase(), textOf(column).trim()];
    if (who === '' || year === '') return false;
    const first = years.get(who) ?? year;
    years.set(who, first);
    return first !== year;
  });
}
