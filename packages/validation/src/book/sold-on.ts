import { dayIn } from './days-under.js';
import { headingKey } from './headings.js';
import type { ColumnUse } from './recognize.js';
import type { GridTable } from './table.js';

/*
 * "Closed" beside "Invested on" (decision 0041, D51). On a list of investments it is the day the
 * purchase closed, and on a list of those that were sold it is the day of the sale. The days tell
 * them apart: a purchase closes some weeks after it is agreed, and a sale years after it.
 */

const CLOSED = new Set(
  'closed|date closed|closing date|completed|date completed|completion|completion date'
    .split('|')
    .map(headingKey),
);
/** Between the day of a purchase and that of its sale lie more days than this. */
const LONG_AFTER = 183;
const DAY = 86_400_000;

const isOfEntry = ({ field, second }: ColumnUse): boolean =>
  field === 'entryDate' || second?.field === 'entryDate';

/** Reads the day a sale closed as that, where the day of the investment stands beside it. */
export function findSale(table: GridTable, uses: readonly ColumnUse[]): void {
  if (uses.some(({ field }) => field === 'exitDate')) return;
  const isClosed = (use: ColumnUse): boolean =>
    use.strength !== 'given' && CLOSED.has(use.column.heading.key);
  const closed = uses.filter((use) => isClosed(use) && isOfEntry(use));
  const bought = uses.filter((use) => !isClosed(use) && isOfEntry(use));
  const [sale, entry] = [closed[0], bought[0]];
  if (sale === undefined || entry === undefined || closed.length > 1) return;
  let years = 0;
  for (let row = table.header + 1; row < table.end; row += 1) {
    if (table.repeats.has(row)) continue;
    const dayOf = ({ column }: ColumnUse): string | null =>
      dayIn(table.grid.rows[row]?.[column.index]?.text ?? '');
    const [from, to] = [dayOf(entry), dayOf(sale)];
    if (from === null || to === null) continue;
    if ((Date.parse(to) - Date.parse(from)) / DAY <= LONG_AFTER) return;
    years += 1;
  }
  if (years === 0) return;
  if (entry.field !== 'entryDate')
    Object.assign(entry, { field: 'entryDate', strength: 'strong', reason: null });
  Object.assign(sale, { field: 'exitDate', strength: 'strong', reason: null });
}
