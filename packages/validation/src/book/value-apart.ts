import { fieldsOfHeading } from './headings.js';
import { standTogether } from './ledger-form.js';
import { givesValueNow } from './ledger-lines.js';
import type { GridTable, TableColumn } from './table.js';
import type { TermWords } from './terms.js';
import { typeOfLines } from './types-by-cells.js';

/*
 * "Value (USD)" beside "Amount" is often the same money in the currency of the book, and stands on
 * the lines of the amounts. Where it has lines of its own, and nothing on them says that money
 * moved, it is what the investment is worth (decision 0041, D51).
 */

const MONEY = new Set(['amount', 'contribution', 'distribution']);

/** Whether a column gives what an investment is worth, on lines that have no payment. */
export function standsBesidePayments(
  table: GridTable,
  column: TableColumn,
  types: TermWords,
): boolean {
  if (!givesValueNow(column.heading)) return false;
  const others = table.columns.filter((one) => one !== column);
  const paid = others.filter(({ heading }) =>
    fieldsOfHeading('cash_flow', heading).some(
      ({ field, strength }) => strength === 'strong' && MONEY.has(field ?? ''),
    ),
  );
  if (paid.length === 0) return false;
  if (paid.some(({ index }) => standTogether(table, [index], [column.index]))) return false;
  return typeOfLines(table, others, [column.index], types) === null;
}
