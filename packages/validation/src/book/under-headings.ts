import { isDay, isNumber } from './contents.js';
import type { BookCell, BookGrid } from './reading.js';

/*
 * A row of headings that no list of ours knows (decision 0041, D51). Two labels over a bank
 * statement, "Account" and "Period", made a page with a label on each row of all of it: "Booked"
 * was a label, and so was every day under it. What stands under a row says what the row is. Under
 * a label stands another one, and under the headings of a table stand its days and its figures.
 */

/** With fewer it can be a label with its value and a remark. */
const FEWEST = 4;
/** One row under some words can be a label with what is known of it. */
const FEWEST_ROWS = 2;

const isFigure = (cell: BookCell | undefined): boolean => isNumber(cell) || isDay(cell);

/** Whether figures and days stand under most of the cells of a row, which are all words. */
export function standsOverFigures({ rows }: BookGrid, row: number): boolean {
  const cells = rows[row] ?? [];
  const words = cells.flatMap((cell, column) => (cell.kind === 'empty' ? [] : [column]));
  const [first] = words;
  if (first === undefined || words.length < FEWEST) return false;
  // What stands under an empty line can be another table, with figures under other words.
  const below = rows.slice(row + 1);
  const end = below.findIndex((other) => other.every(({ kind }) => kind === 'empty'));
  const under = end < 0 ? below : below.slice(0, end);
  const over = words.filter(
    (column) => under.filter((other) => isFigure(other[column])).length >= FEWEST_ROWS,
  );
  // Its lines begin on the very next row, under the first of its words.
  const begins = (under[0]?.[first]?.kind ?? 'empty') !== 'empty';
  return begins && over.length * 2 > words.length;
}
