import { columnWords } from './columns.js';
import { idsUnder } from './headings.js';
import { BOOK_KIND_SPECS } from './kinds.js';
import { isNoName, isTotal, noneAmong } from './no-name.js';
import { isWholeNumber, namesSomebody, shown } from './no-names.js';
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
 * The names of the rows in a column. A text alone on its line is a heading over some rows, a day or
 * a stage, and what stands under the last name or the last total says something of the list, such as
 * what is left to commit: neither is a row of it.
 */
function namesIn(table: GridTable, column: number): string[] {
  const rows = rowsUnder(table).flatMap((row) => {
    if (row <= table.header || table.repeats.has(row)) return [];
    const texts = (table.grid.rows[row] ?? []).map(({ text }) => text.trim());
    const filled = texts.filter((text) => text !== '');
    const name = texts[column] ?? '';
    if (filled.length < 2) return [];
    return { name, isTotal: isTotal(filled[0] ?? ''), isNone: name === '' || isNoName(name) };
  });
  const total = rows.findLastIndex((one) => one.isTotal);
  const own = total > 0 ? rows.slice(0, total) : rows;
  const last = own.findLastIndex(({ isNone }) => !isNone);
  const all = last < 0 ? own : own.slice(0, last + 1);
  return [...new Set(all.flatMap(({ name }) => (isWholeNumber(name) ? [] : name || [])))];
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
    if (field === null || strength === 'given' || idsUnder(column.heading) !== null) continue;
    if (!IDENTITY[kind].includes(field) || !namesSomebody(kind, field)) continue;
    const none = noneAmong(namesIn(table, column.index));
    if (none.length === 0) continue;
    const rows = BOOK_KIND_SPECS[kind].plural.toLowerCase();
    const message = `${upper(columnWords(column))} would say of whom each row is, and says ${shown(none)}, which name nobody. So its rows are no ${rows}, and nothing on it is read. If they are a record all the same, say what they are.`;
    return notRead(table, kind, say(OF_NO_NAMES, 'warning', message, null, column.cell));
  }
  return null;
}
