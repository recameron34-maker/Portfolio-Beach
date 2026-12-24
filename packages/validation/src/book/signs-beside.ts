import { cellReference } from '@pb/xlsx';
import { currencyOfCell } from './currencies.js';
import { namesFigure, readHeading } from './headings.js';
import type { BookCell, BookGrid } from './reading.js';
import { isGap, numberParts } from './values.js';

/*
 * A sign in a cell of its own beside its amount (decision 0041, D26): "€ | 3,500,000", as a table
 * has it that was taken from a PDF or a ledger, with one heading over the two. Read cell by cell the
 * amount was the word "€", or a number whose euros went in as dollars. So the sign goes to its
 * number before anything is read of the sheet, as if the format of that cell showed it. One column
 * of currencies beside several amounts is none of these: it can speak of something else, and is
 * asked about (currency-columns.ts).
 */

/** The rows under a row of headings, all zero-based. */
interface List {
  header: number;
  rows: number[];
}
/** A column of signs, and that of their amounts. */
interface Pair {
  sign: number;
  amount: number;
}

const EMPTY: BookCell = { text: '', kind: 'empty', percent: false };
const textOf = (cell: BookCell | undefined): string => cell?.text.trim() ?? '';
const isWord = ({ kind, text }: BookCell): boolean => kind === 'text' && numberParts(text) === null;

/** Whether a cell holds a currency and nothing else. "Ron" is a person. */
function isSign(cell: BookCell | undefined): boolean {
  const text = textOf(cell);
  return text !== '' && text.length <= 4 && text !== 'Ron' && currencyOfCell(text) !== null;
}
/** Whether a cell holds a number that says nothing of its currency. */
function isBare(cell: BookCell | undefined): boolean {
  if (cell === undefined || cell.percent || cell.shown?.currency !== undefined) return false;
  if (cell.kind === 'number') return true;
  const parts = cell.kind === 'text' ? numberParts(cell.text) : null;
  return parts !== null && parts.currency === null && parts.suffix === null;
}
/** Whether a heading is one that amounts stand under: "Fair value", "31 Dec 2024", and no rate. */
function isOverAmounts(text: string): boolean {
  const heading = readHeading(text);
  const isKnown = namesFigure(heading) || heading.period !== null || /\bprice\b/i.test(text);
  return isKnown && !/\brates?\b/i.test(text);
}

/** The lists of a sheet: under each row of words, up to the next one. */
function listsOf({ rows }: BookGrid): List[] {
  const lists: List[] = [];
  rows.forEach((cells, row) => {
    const isHeader = cells.filter(isWord).length > 1 && !cells.some(isBare);
    if (isHeader) lists.push({ header: row, rows: [] });
    else lists.at(-1)?.rows.push(row);
  });
  return lists;
}

/** The signs of a list with their amounts, where nothing else can be meant by them. */
function pairsOf({ rows }: BookGrid, list: List): Pair[] {
  const cellAt = (row: number, column: number): BookCell | undefined => rows[row]?.[column];
  const signsIn = (column: number): number[] =>
    list.rows.filter((row) => isSign(cellAt(row, column)));
  const isPair = ({ sign, amount }: Pair): boolean => {
    const headings = [sign, amount].map((column) => textOf(cellAt(list.header, column)));
    const [heading = '', another] = headings.filter((text) => text !== '');
    const beside = signsIn(sign).map((row) => cellAt(row, amount));
    return (
      another === undefined &&
      isOverAmounts(heading) &&
      beside.some(isBare) &&
      beside.every((cell) => isBare(cell) || isGap(textOf(cell)))
    );
  };
  const width = Math.max(0, ...list.rows.map((row) => rows[row]?.length ?? 0));
  const signs = Array.from({ length: width }, (_, column) => column).filter((column) => {
    const isFree = (row: number): boolean => {
      const cell = cellAt(row, column);
      return isSign(cell) || isGap(textOf(cell));
    };
    return signsIn(column).length > 0 && list.rows.every(isFree);
  });
  const [before = [], behind = []] = [1, -1].map((side) =>
    signs.map((sign) => ({ sign, amount: sign + side })).filter(isPair),
  );
  const paired = new Set([...before, ...behind].map(({ sign }) => sign));
  // One between two numbers can be of either, unless all of them are on the same side of theirs.
  const [pairs = [], another] = [before, behind].filter(({ length }) => length === paired.size);
  if (another !== undefined) return [];
  const isOverSigns = pairs.every(({ sign }) => textOf(cellAt(list.header, sign)) !== '');
  // Beside the only amount "€" is its sign, and "EUR" can be what the investment is in.
  const isOnly = pairs.every(({ sign }) =>
    signsIn(sign).every(
      (row) =>
        (rows[row]?.filter(isBare).length ?? 0) < 2 &&
        !/^[a-z]{3}$/i.test(textOf(cellAt(row, sign))),
    ),
  );
  return pairs.length > 1 || isOverSigns || isOnly ? pairs : [];
}

/** A sheet with each sign that stands in a cell of its own put to the amount beside it. */
export function withSignsBeside(grid: BookGrid): BookGrid {
  if (!grid.rows.some((cells) => cells.some(isSign))) return grid;
  const rows = grid.rows.map((cells) => [...cells]);
  const starts = new Set<string>();
  for (const list of listsOf(grid))
    for (const { sign, amount } of pairsOf(grid, list)) {
      const headings = rows[list.header] ?? [];
      const heading = headings[sign] ?? EMPTY;
      if (textOf(heading) !== '') [headings[sign], headings[amount]] = [EMPTY, heading];
      starts.add(cellReference({ row: list.header, column: sign }));
      for (const row of list.rows) {
        const cells = rows[row] ?? [];
        const [currency, beside] = [textOf(cells[sign]), cells[amount]];
        if (!isSign(cells[sign])) continue;
        cells[sign] = EMPTY;
        if (beside !== undefined && isBare(beside))
          cells[amount] = { ...beside, shown: { ...beside.shown, currency } };
      }
    }
  if (starts.size === 0) return grid;
  // A heading over the sign is over its amount now, and no longer in the first cell of a merged range.
  const merged = grid.merged?.filter((range) => !starts.has(range.split(':')[0] ?? ''));
  return { ...grid, rows, merged };
}
