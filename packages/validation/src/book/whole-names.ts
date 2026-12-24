import { isClientLike } from './client-names.js';
import { isCompanyLike, isDay, isFundLike, isOurs } from './contents.js';
import { knownHeading, namesFigure, readHeading } from './headings.js';
import { houseOf } from './names.js';
import { isActual, isPlanned } from './plan-words.js';
import type { BookCell, BookGrid } from './reading.js';
import { rowText } from './rows.js';
import { mergedRanges } from './table.js';
import { numberParts } from './values.js';
import { canBeName, namesNobody } from './whose.js';
import type { BookSheet } from '@pb/contracts';

/*
 * A name over two rows (decision 0041, D51). To keep its columns narrow a team types "Trial
 * Bluewater" over "Co-Invest II", or merges the house over all its vehicles. The lower half is
 * nobody by itself: it gives no house. Both are one name then, and it is put together before
 * anything is read of the sheet, so that no record is of "Co-Invest II".
 */

const FIRST_HALF = 'It is the first half of the names under it.';
/** How many rows under a name are looked at for what they are of. */
const ROWS = 40;

/** A number of its own is no name: "II", "3", "II-A". */
const NUMBER = /^(?:[ivx]{1,5}|\d{1,2})(?:-?[a-z])?$/i;
/** What a fund is for or where it invests, before its number: "Growth III", "Europe IV". */
const AFTER_THE_HOUSE =
  /^(?:growth|europe|european|global|asia|us|uk|north american?|infrastructure|energy|healthcare|technology) (?:[ivx]{1,5}|\d{1,2})$/i;
/** Words that sort what stands under them, and are no house. */
const SORTS =
  /^(?:open|closed|active|inactive|new|old|legacy|current|existing|live|direct|indirect|core|other|others|gross|net|internal|external|onshore|offshore|domestic|foreign|europe|asia|americas?|us|uk|global|international|hard|soft|first|second|third|final|main|parallel|discretionary|approved|signed|proposed)$/i;

const textOf = (cell: BookCell | undefined): string => cell?.text.trim() ?? '';
const isWord = (cell: BookCell | undefined): boolean =>
  cell?.kind === 'text' && numberParts(textOf(cell)) === null;

/** Whether a word is the end of a name without what comes before it: "Co-Invest II", "Fund VII", "III". */
function isSecondHalf(text: string): boolean {
  if (NUMBER.test(text) || AFTER_THE_HOUSE.test(text)) return true;
  const isOne = isOurs(text) || isFundLike(text);
  return isOne && houseOf(text) === '' && !namesFigure(readHeading(text));
}

/** Whether a word is the beginning of one: a house, and nothing that has another meaning. */
function isFirstHalf(text: string): boolean {
  const heading = readHeading(text);
  const isSaid = isPlanned(text, true) || isActual(text) || SORTS.test(text);
  const isWhole = isClientLike(text) || (isCompanyLike(text) && !isOurs(text));
  return (
    houseOf(text) !== '' &&
    canBeName(heading) &&
    heading.period === null &&
    heading.currency === null &&
    heading.unit === null &&
    knownHeading(heading) === null &&
    !namesNobody(text) &&
    !isSaid &&
    !isWhole &&
    !/(?:^|\s)(?:[ivx]{1,5}|\d{1,2})$/i.test(text)
  );
}

/** Whether the rows under some names are of companies, funds or clients: over days a word can be a company. */
function areOfSomebody({ rows }: BookGrid, from: number, columns: readonly number[]): boolean {
  const first = Math.min(...columns);
  let [named, others, figures] = [0, 0, 0];
  for (const cells of rows.slice(from, from + ROWS)) {
    const label = cells.slice(0, first).find((cell) => textOf(cell) !== '');
    if (label === undefined) continue;
    const text = textOf(label);
    if (columns.some((column) => numberParts(textOf(cells[column])) !== null)) figures += 1;
    if (isDay(label) || !isWord(label) || knownHeading(readHeading(text)) !== null) others += 1;
    else named += 1;
  }
  return figures > 0 && named > others;
}

/** The names of two rows, by their column, where the lower row has the second halves of the upper one. */
function joined(grid: BookGrid, row: number): Map<number, string> | null {
  const [upper = [], lower = []] = [grid.rows[row], grid.rows[row + 1]];
  if (upper.every((cell) => textOf(cell) === '')) return null;
  // "Programme" heads the names under it, and is the end of one only under a word of its own.
  const canBeHalf = (text: string, column: number): boolean =>
    isSecondHalf(text) &&
    (knownHeading(readHeading(text)) === null || textOf(upper[column]) !== '');
  const halves = lower.flatMap((cell, column) =>
    isWord(cell) && canBeHalf(textOf(cell), column) ? [column] : [],
  );
  if (halves.length < 2) return null;
  const merged = mergedRanges(grid).filter(({ top, bottom }) => top <= row && row <= bottom);
  const names = new Map<number, string>();
  let over = '';
  for (let column = Math.min(...halves); column <= Math.max(...halves); column += 1) {
    const own = textOf(upper[column]);
    const range = merged.find(({ left, right }) => left <= column && column <= right);
    const before = merged.find(({ left, right }) => left <= column - 1 && column - 1 <= right);
    // A merged cell ends where it ends, and a word without one runs on over what has none.
    if (own !== '') over = own;
    else if (range !== undefined) over = textOf(upper[range.left]);
    else if (before !== undefined && before.right > before.left) over = '';
    if (!halves.includes(column)) continue;
    if (over === '' || !isFirstHalf(over)) return null;
    names.set(column, `${over} ${textOf(lower[column])}`);
  }
  if (new Set(names.values()).size < names.size) return null;
  return areOfSomebody(grid, row + 2, halves) ? names : null;
}

/** A sheet with the names of its columns whole, where they are typed over two rows. */
export function withWholeNames(grid: BookGrid): BookGrid {
  const halves = new Map<number, string>();
  let rows = grid.rows;
  for (let row = 0; row < rows.length - 2; row += 1) {
    const names = joined({ ...grid, rows }, row);
    if (names === null) continue;
    halves.set(row, rowText(rows[row] ?? []));
    rows = rows.map((cells, at) => {
      if (at === row)
        return cells.map((cell) =>
          [...names.values()].some((name) => name.startsWith(`${textOf(cell)} `))
            ? { text: '', kind: 'empty', percent: false }
            : cell,
        );
      if (at !== row + 1) return cells;
      return cells.map((cell, column) => {
        const text = names.get(column);
        return text === undefined ? cell : { ...cell, text };
      });
    });
  }
  return halves.size === 0 ? grid : { ...grid, rows, halves };
}

/** The entry of a sheet with what its rows of first halves are, which have nothing left in them. */
export function withHalves(sheet: BookSheet, { halves }: BookGrid): BookSheet {
  if (halves === undefined) return sheet;
  const skipped = sheet.skipped.map((one) => {
    const text = halves.get(one.row - 1);
    return text === undefined ? one : { ...one, reason: FIRST_HALF, text };
  });
  return { ...sheet, skipped };
}
