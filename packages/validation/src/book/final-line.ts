import type { BookFinding } from '@pb/contracts';
import { columnWords } from './columns.js';
import type { ColumnUse } from './recognize.js';
import { say, upper } from './say.js';
import { cellAt } from './table.js';
import type { GridTable, TableColumn } from './table.js';

/*
 * An estimate and the final value under it (decision 0041, D51). A tracker of values has two lines
 * for one investment and day: "36.8, Estimate" when the sponsor calls, and "37.3, Final" when the
 * statement comes. Only the final one goes on record, and an estimate alone is said to be one.
 */

const NOT_FINAL =
  /^(?:an? )?(?:estimate[ds]?|est\.?|preliminary|prelim\.?|provisional|draft|flash|unaudited|indicative|gp estimate|not final)$/i;
const FINAL =
  /^(?:final|finali[sz]ed|audited|approved|confirmed|agreed|actual|reported|final statement|as reported)$/i;

/** A line with a value, and whose it is: the same investment and day have the same key. */
export interface DatedLine {
  /** The row of the grid. */
  row: number;
  of: string;
}

const textAt = (table: GridTable, row: number, { index }: TableColumn): string =>
  table.grid.rows[row]?.[index]?.text.trim() ?? '';

/** The column that says which of the values are final, where one does. */
export function columnOfFinal(
  table: GridTable,
  uses: readonly ColumnUse[],
  lines: readonly DatedLine[],
): TableColumn | null {
  const saying = uses.find(({ field, strength, column }) => {
    if (field !== null && field !== 'note' && field !== 'basis') return false;
    if (strength === 'given') return false;
    const texts = lines.map(({ row }) => textAt(table, row, column)).filter((text) => text !== '');
    const said = texts.filter((text) => NOT_FINAL.test(text) || FINAL.test(text));
    return texts.some((text) => NOT_FINAL.test(text)) && said.length * 2 > texts.length;
  });
  return saying?.column ?? null;
}

/** The lines that are only an estimate: the reason where another line is final, and a word else. */
export function estimatesIn(
  table: GridTable,
  column: TableColumn,
  lines: readonly DatedLine[],
): ReadonlyMap<number, { reason: string } | { finding: BookFinding }> {
  const found = new Map<number, { reason: string } | { finding: BookFinding }>();
  for (const { row, of } of lines) {
    const text = textAt(table, row, column);
    if (!NOT_FINAL.test(text)) continue;
    const says = `${upper(columnWords(column))} says "${text}"`;
    const final = lines.find(
      (line) => line.of === of && line.row !== row && FINAL.test(textAt(table, line.row, column)),
    );
    if (final !== undefined) {
      found.set(row, { reason: `${says}, and row ${final.row + 1} gives the final value.` });
      continue;
    }
    const message = `${says}: the value is not final. Load the final one when it comes.`;
    const at = cellAt(table, row, column.index);
    found.set(row, { finding: say('not_final', 'warning', message, null, at) });
  }
  return found;
}
