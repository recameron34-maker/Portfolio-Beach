import type { BookKind } from '@pb/contracts';
import { isMoney } from './columns.js';
import { readHeading } from './headings.js';
import { bookField } from './kinds.js';
import type { ColumnUse } from './recognize.js';
import type { GridTable } from './table.js';

/*
 * A column of local currencies beside amounts that are not in them (decision 0041, D51). A team
 * that reports in one currency writes "$m" over each of its amounts, and keeps a column "Local ccy"
 * for what each company earns in. The column must not turn the dollars of a row into euros.
 */

/** Marks the amounts that stand under a currency of their own, where the column gives a local one. */
export function markReported(kind: BookKind, table: GridTable, uses: readonly ColumnUse[]): void {
  const isLocal = uses.some(
    ({ field, column }) => field === 'currency' && column.heading.flags.has('local'),
  );
  const over = table.header === 0 ? undefined : table.grid.rows[table.header - 1];
  if (!isLocal || over === undefined) return;
  const isAmount = (key: string | null): boolean => {
    const field = key === null ? undefined : bookField(kind, key);
    return field !== undefined && isMoney(field);
  };
  const amounts = uses.filter(({ field }) => isAmount(field));
  const under = amounts.filter(({ column }) => {
    const { core, currency } = readHeading(over[column.index]?.text ?? '');
    return core === '' && currency !== null;
  });
  // One sign alone over the table can be anybody's: over each amount it is theirs.
  if (under.length < 2 || under.length < amounts.length) return;
  for (const use of under) if (use.twin === undefined) use.twin = null;
}
