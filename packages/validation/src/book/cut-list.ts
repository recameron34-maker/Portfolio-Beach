import { cellReference } from '@pb/xlsx';
import type { BookFinding, BookSheet } from '@pb/contracts';
import { goesOn, partOfList } from './list-lines.js';
import type { PartOfList } from './list-lines.js';
import type { BookGrid, BookReadRow } from './reading.js';
import { say } from './say.js';

/*
 * A list that was saved from its first page (decision 0041, D23). Every total agrees with the rows
 * that are there, for the ones that are missing are in neither. What tells is the line that says
 * which part of the list, or which page of it, a sheet has.
 */

/** Whether the parts of a list that a file has are all of it. */
function isAll(parts: readonly PartOfList[], { what, of }: PartOfList): boolean {
  let done = 0;
  for (const { from, to } of parts
    .filter((part) => part.what === what && part.of === of)
    .sort((a, b) => a.from - b.from))
    if (from <= done + 1) done = Math.max(done, to);
  return done >= of;
}

/** A sheet of the file, with the names its tables are read under. */
interface SheetTables {
  grid: BookGrid;
  names: readonly string[];
}

/**
 * The sheets as they are read, with a word on each whose list goes on where no sheet of the file
 * has the rest. A remark on a row that is a record is about that record.
 */
export function withCutLists(
  sheets: readonly BookSheet[],
  rows: readonly BookReadRow[],
  tables: readonly SheetTables[],
): BookSheet[] {
  const records = new Set(rows.map(({ sheet, row }) => `${row} ${sheet}`));
  const found = tables.map(({ grid, names }) =>
    grid.rows.flatMap((cells, row) =>
      names.some((name) => records.has(`${row + 1} ${name}`))
        ? []
        : cells.flatMap(({ kind, text }, column) => {
            const part = kind === 'text' ? partOfList(text.trim()) : null;
            return part === null ? [] : [{ part, row, column, text: text.trim() }];
          }),
    ),
  );
  const parts = found.flat().map(({ part }) => part);
  const cut = new Map<string, BookFinding>();
  for (const [i, lines] of found.entries()) {
    const line = lines.find(({ part }) => !isAll(parts, part));
    const sheet = sheets.find(
      ({ name, rowCount }) => rowCount > 0 && tables[i]?.names.includes(name) === true,
    );
    if (line === undefined || sheet === undefined) continue;
    const { row, column, text } = line;
    const cell = cellReference({ row, column });
    cut.set(sheet.name, say('list_cut', 'warning', goesOn(row + 1, `"${text}"`), null, cell));
  }
  return sheets.map((sheet) => {
    const finding = cut.get(sheet.name);
    return finding === undefined ? sheet : { ...sheet, findings: [...sheet.findings, finding] };
  });
}
