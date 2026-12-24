import { columnWords } from './columns.js';
import { BOOK_KIND_SPECS } from './kinds.js';
import { isTotal, noneAmong } from './no-name.js';
import { namesSomebody, shown } from './no-names.js';
import type { Recognition, SheetContext } from './recognize.js';
import { say, upper } from './say.js';
import { IDENTITY } from './sections.js';
import { rowsUnder } from './table.js';
import type { GridTable } from './table.js';
import { notRead } from './wide.js';

/*
 * A list whose rows go by names that are none (decision 0041, D51). Where a good part of them are
 * none the list is not what it was taken for: a plan of the cash of a vehicle is no list of
 * payments with companies, and the labels of a page are no clients. It is left out with words, and
 * not line by line, for the lines that look right on it are of the same thing.
 */

/** The code of what is said of such a list. */
export const OF_NO_NAMES = 'no_names';

/**
 * The names in a column, down to the last total of the list: what stands under it, such as what is
 * left to commit, is said of the total and is no row of the list.
 */
function namesIn({ grid, ...table }: GridTable, column: number): string[] {
  const texts = rowsUnder({ grid, ...table }).map((row) => {
    const cells = grid.rows[row] ?? [];
    const first = cells.find(({ text }) => text.trim() !== '')?.text ?? '';
    return { text: cells[column]?.text.trim() ?? '', isTotal: isTotal(first) };
  });
  const last = texts.findLastIndex(({ isTotal: closes }) => closes);
  const own = last > 0 ? texts.slice(0, last) : texts;
  return [...new Set(own.flatMap(({ text }) => text || []))];
}

/** The entry of a table whose rows go by names that are none; null for every other one. */
export function ofNoNames(
  table: GridTable,
  recognition: Recognition | null,
  context: SheetContext,
): Recognition | null {
  if (recognition === null || context.kind !== undefined) return null;
  const { kind, columns, plain, finding } = recognition;
  // A question which of two kinds the rows are has no right answer then either.
  if (kind === null || plain === true || finding?.code === OF_NO_NAMES) return null;
  if (!recognition.use && finding?.code !== 'which_kind') return null;
  for (const { field, column, strength } of columns) {
    if (field === null || strength === 'given') continue;
    if (!IDENTITY[kind].includes(field) || !namesSomebody(kind, field)) continue;
    const none = noneAmong(namesIn(table, column.index));
    if (none.length === 0) continue;
    const rows = BOOK_KIND_SPECS[kind].plural.toLowerCase();
    const message = `${upper(columnWords(column))} would say of whom each row is, and says ${shown(none)}, which name nobody. So its rows are no ${rows}, and nothing on it is read. If they are a record all the same, say what they are.`;
    return notRead(table, kind, say(OF_NO_NAMES, 'warning', message, null, column.cell));
  }
  return null;
}
