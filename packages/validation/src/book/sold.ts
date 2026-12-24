import type { BookKind, BookSheet } from '@pb/contracts';
import { namedAt } from './columns.js';
import { keysOf } from './figures.js';
import type { ColumnUse } from './recognize.js';
import { REASONS, rowText } from './rows.js';
import type { SortedRows } from './rows.js';
import type { GridTable } from './table.js';

/*
 * What a fund has sold (decision 0041, D41). A manager lists it beside what the fund still holds,
 * with a word in a column of its own or over a group of rows. It is not what the fund holds, so
 * such a row is set aside with the word that says so; the totals of the sheet count it all the same.
 */

const OVER_STATUS = keysOf(
  'status|investment status|realization status|realized or unrealized|realized unrealized|' +
    'current status|holding status|position status|held or sold|stage',
);
/** Every word says that nothing is left: "Partially realized" and "Unrealized" are still held. */
const SOLD =
  /^(?:(?:fully|100%) )?(?:reali[sz]ed|exited|sold|divested|disposed(?: of)?|liquidated)(?: (?:in full|investments?|holdings?|positions?|companies|portfolio))?$/i;

const saysSold = (text: string): boolean => SOLD.test(text.trim().replace(/[:.]$/, ''));

/** The lines that a fund still holds, and the rows of those it does not, each with its reason. */
export function stillHeld<Line extends { index: number; row: number }>(
  kind: BookKind,
  { table, uses, sorted }: { table: GridTable; uses: readonly ColumnUse[]; sorted: SortedRows },
  lines: readonly Line[],
): { lines: Line[]; sold: BookSheet['skipped'] } {
  if (kind !== 'fund_holding') return { lines: [...lines], sold: [] };
  const status = uses.filter(({ column }) => OVER_STATUS.has(column.heading.key));
  const over = sorted.skipped.filter(({ reason }) => reason === REASONS.howFar);
  const whyNot = ({ index, row }: Line): string | null => {
    for (const { column } of status) {
      const text = table.grid.rows[index]?.[column.index]?.text ?? '';
      if (saysSold(text)) return `${namedAt(column)} says "${text.trim()}"`;
    }
    const heading = over.filter((one) => one.row < row).at(-1);
    return heading !== undefined && saysSold(heading.text)
      ? `the heading in row ${heading.row} says "${heading.text.trim()}"`
      : null;
  };
  const sold: BookSheet['skipped'] = [];
  const held = lines.filter((line) => {
    const said = whyNot(line);
    if (said === null) return true;
    const reason = `The fund no longer holds it: ${said}.`;
    sold.push({ row: line.row, reason, text: rowText(table.grid.rows[line.index] ?? []) });
    return false;
  });
  return { lines: held, sold };
}
