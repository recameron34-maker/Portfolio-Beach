import type { BookFinding } from '@pb/contracts';
import type { BookCell, BookGrid } from './reading.js';
import { listed, say } from './say.js';
import { cellAt } from './table.js';
import type { GridTable } from './table.js';

/*
 * What the letters in a column stand for (decision 0041, D51). Whoever keeps a list by hand writes
 * "C", "D" and "V" on its lines and says once, under the table or over it, that C is capital
 * called. A person reads the line and then the letters, so each letter is read as the words the
 * sheet has for it. Without that the letters had to be asked for one by one, and the lines with a
 * V, which are worth a value and no payment, were offered as payments.
 */

export interface Legend {
  /** The words for each letter, by the letter in small. */
  words: ReadonlyMap<string, string>;
  /** Where the sheet says it. */
  row: number;
  column: number;
}

/** One thing said of one code: "C = capital called", "(D): distribution", "V means value". */
const ONE = /^["'(]?([a-z]{1,4})["')]?\s*(?:=|:|-|means|stands for)\s*([a-z].*)$/i;
const APART = /[;,.]| and | \| /i;

/** What a line says of codes, by the code in small; nothing where it says it of fewer than two. */
export function codesIn(text: string): ReadonlyMap<string, string> {
  const words = new Map<string, string>();
  for (const part of text.replace(/\s+/g, ' ').split(APART)) {
    const [, code = '', means = ''] = ONE.exec(part.trim()) ?? [];
    const key = code.toLowerCase();
    if (key === '' || means === '') continue;
    // A line that says two things of one code is no legend.
    if (words.has(key)) return new Map();
    words.set(key, means.trim());
  }
  return words.size > 1 ? words : new Map();
}

const isFilled = (cell: BookCell | undefined): cell is BookCell =>
  cell !== undefined && cell.text.trim() !== '';

/** The lines of a sheet that say what codes stand for: each has one cell with words and no other. */
function legendsOf({ rows }: BookGrid, headings: ReadonlySet<number>): Legend[] {
  return rows.flatMap((cells, row): Legend[] => {
    if (headings.has(row)) return [];
    const at = cells.findIndex(isFilled);
    const cell = cells[at];
    if (cell?.kind !== 'text' || cells.some((other, i) => i !== at && isFilled(other))) return [];
    const words = codesIn(cell.text);
    return words.size === 0 ? [] : [{ words, row, column: at }];
  });
}

/** Whether a column holds the codes of a legend: at least two of them, on most of its lines. */
function holdsCodes({ grid, header, end }: GridTable, index: number, { words }: Legend): boolean {
  const seen = new Set<string>();
  let [filled, known] = [0, 0];
  for (let row = header + 1; row < end; row += 1) {
    const cells = grid.rows[row] ?? [];
    const cell = cells[index];
    // The line with the legend itself, and notes like it, are no lines of the table.
    if (!isFilled(cell) || cells.filter(isFilled).length < 2) continue;
    filled += 1;
    const key = cell.text.trim().toLowerCase();
    if (!words.has(key)) continue;
    known += 1;
    seen.add(key);
  }
  return seen.size > 1 && known * 2 > filled;
}

/** A table with the words of its legend in place of the codes, and what to say of it. */
export function withLegend(table: GridTable): { table: GridTable; findings: BookFinding[] } {
  const { grid, header, headerTop, end } = table;
  const headings = new Set<number>();
  for (let row = headerTop; row <= header; row += 1) headings.add(row);
  for (const legend of legendsOf(grid, headings)) {
    const column = table.columns.find(({ index }) => holdsCodes(table, index, legend));
    if (column === undefined) continue;
    const { index, letter } = column;
    const said = new Map<string, string>();
    const rows = grid.rows.map((cells, row): BookCell[] => {
      const cell = cells[index];
      const means = legend.words.get(cell?.text.trim().toLowerCase() ?? '');
      if (row <= header || row >= end || cell === undefined || means === undefined)
        return [...cells];
      said.set(cell.text.trim(), means);
      return cells.map((one, i) => (i === index ? { ...one, text: means } : one));
    });
    const pairs = [...said].map(([code, means]) => `"${code}" as "${means}"`);
    const where = cellAt(table, legend.row, legend.column);
    return {
      table: { ...table, grid: { ...grid, rows } },
      findings: [
        say(
          'codes_said',
          'note',
          `Column ${letter}, "${column.heading.text}", is read by what ${where} says of it: ${listed(pairs)}.`,
          null,
          column.cell,
        ),
      ],
    };
  }
  return { table, findings: [] };
}
