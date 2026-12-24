import { D } from '@pb/calc';
import type { BookFinding } from '@pb/contracts';
import { columnWords } from './columns.js';
import type { Heading } from './headings.js';
import { amountIn } from './ledger-form.js';
import type { BookCell } from './reading.js';
import { REASONS, isTotalName, rowText } from './rows.js';
import { say, spans, upper } from './say.js';
import { cellAt } from './table.js';
import type { GridTable, Place, TableColumn, WorthAt } from './table.js';
import { roundingOf } from './totals.js';
import { isValue } from './unfold.js';
import { CALLED } from './whose.js';
import type { Over } from './whose.js';

/* What a table with names across the top is made of (decision 0041, D7). */

/** A name over a column of figures. */
export interface Named {
  name: string;
  at: Place;
  column: TableColumn;
  /** The heading of the column without the words over it that all the names share. */
  heading: Heading;
}

/** A column of figures that is of no name, and why nothing is read of it. */
export interface Left {
  column: TableColumn;
  heading: Heading;
  reason: (over: Over) => string;
  /** Something is lost with it. */
  isLost: boolean;
  is: 'a check' | 'a share' | 'a sum' | 'of nobody' | 'given once' | 'done';
}

/** What the figures under the names are. */
export interface Figure {
  heading: Heading;
  /** The field a person or the kind of the sheet gives them. */
  field: string | null;
  /** The end of the sentence that says what they are read as: where that is said. */
  why: string;
  /** Nought is nothing: no vehicle commits an amount of 0, and no payment is one of 0. */
  noughtIsNothing: boolean;
  /** They are payments. */
  areFlows: boolean;
}

/** What a row of the table is, by its cells under the names. */
export type Row =
  | { is: 'record' }
  /** In every group: a total under the figures, or words over rows. */
  | { is: 'every' }
  | { is: 'left'; reason: string };

/** What the rows of a table are, and what a person should know of them. */
export interface Sorted {
  rows: ReadonlyMap<number, Row>;
  findings: readonly BookFinding[];
  /** What each name is worth, where a line under its payments says so. */
  worth?: readonly WorthAt[];
}

/** What begins the name of a total, of all rows or of some: "Total buyout". */
export const A_TOTAL =
  /^(?:(?:grand|net|overall) )?(?:sub[- ]?)?totals?\b|\b(?:sub[- ]?)?totals?\s?:?$/i;
export const isTotal = (label: string): boolean => A_TOTAL.test(label) || isTotalName(label);

/** A cell of a table by its row and its column. */
export const cellOf = (
  { grid }: GridTable,
  row: number,
  { index }: Pick<TableColumn, 'index'>,
): BookCell | undefined => grid.rows[row]?.[index];

/* ---- What the columns beside the names are ---- */

const CHECKS = /^(?:check|control|diff(?:erence)?|variance|rounding)\b/i;
const ALL = /^(?:all|both|combined|together|sum)\b/i;
/** Whether some words over a column say that it checks the others: "Check", "Difference". */
export const isCheck = (words: string): boolean => CHECKS.test(words);
/** Whether some words over a column say that it adds the others up: "Total", "Combined". */
export const isSum = (words: string): boolean => isTotalName(words) || ALL.test(words);

const NOT_SETTLED =
  /\b(?:indicat\w*|expected|exp|anticipated|target(?:ed)?|planned|proposed|projected|forecast|est|estimated?|soft|verbal|pending|tb[acd])\b/i;
/** Whether a name has it in brackets that nothing under it is settled yet: "Fund IV (indicated)". */
export const isNotSettled = (words: string): boolean =>
  NOT_SETTLED.test(/\(([^()]*)\)/.exec(words)?.[1] ?? '');

/** A figure beside what the figures it adds up come to. */
export interface Apart {
  stated: string;
  sum: string;
  figures: string[];
  isApart: boolean;
}

/** How many places a figure shows behind its point. */
function placesOf(figure: string): number {
  const point = figure.indexOf('.');
  return point < 0 ? 0 : figure.length - point - 1;
}

/** Whether a figure is what some others add up to, but for rounding; null where one side is missing. */
export function apartFrom(
  total: BookCell | undefined,
  parts: readonly (BookCell | undefined)[],
): Apart | null {
  const stated = amountIn(total);
  const figures = parts.flatMap((part) => amountIn(part) ?? []);
  if (stated === null || figures.length === 0) return null;
  const sum = figures.reduce((all, figure) => all.plus(figure), D('0'));
  const isApart = sum
    .minus(stated)
    .abs()
    .gt(roundingOf([...figures, stated], '1'));
  const places = Math.max(...[...figures, stated].map(placesOf));
  return { stated, sum: sum.toFixed(places), figures, isApart };
}

/** What to say of a column that is not the sum of the names beside it, in the rows where it is not. */
export function notTheSum(
  table: GridTable,
  column: TableColumn,
  over: Over,
  rows: readonly (Pick<Apart, 'stated' | 'sum'> & { row: number })[],
): BookFinding[] {
  const [first] = rows;
  if (first === undefined) return [];
  const where = `row${rows.length > 1 ? 's' : ''} ${spans(rows.map(({ row }) => row + 1))}`;
  const there = rows.length > 1 ? `in row ${first.row + 1}` : 'there';
  return [
    say(
      'total_disagrees',
      'warning',
      `${upper(columnWords(column))} is not the sum of the columns of the ${CALLED[over].many} in ${where}: it states ${first.stated} ${there}, and they add up to ${first.sum}. Check that no ${over} is missing.`,
      null,
      cellAt(table, first.row, column.index),
    ),
  ];
}

/* ---- Rows that begin with what they are of ---- */

export const NO_FIGURE = 'It has no figure under any name.';
const UNDER_THE_TOTAL = 'It stands under the total.';
const A_PART = 'It is a part of the rows over it.';
/** What begins a line that says more of the ones over it: "of which signed". */
const OF_WHICH = /^(?:(?:there)?of which|o\/w)\b/i;
export const isOfWhich = (label: string): boolean => OF_WHICH.test(label);

/** The rows of a table, by what they begin with and what stands under the names. */
export interface Labelled {
  table: GridTable;
  /** One past the last of them. */
  end: number;
  /** The words a row begins with, and in how many columns it says what it is of. */
  label: (row: number) => string;
  wordsOf: (row: number) => number;
  /** Its cells under the names. */
  cells: (row: number) => readonly (BookCell | undefined)[];
}

/** The row that adds all the others up, or null: what stands under it is no row of the table. */
export function totalRow({ table, end, label, cells }: Labelled): number | null {
  let total: number | null = null;
  let records = 0;
  for (let row = table.header + 1; row < end; row += 1) {
    const words = label(row);
    if (A_TOTAL.test(words)) {
      if (records > 0 && !/\bsub/i.test(words)) total = row;
    } else if (cells(row).some(isValue)) records += 1;
  }
  return total;
}

/** What each row of such a table is, but for those that something else has settled already. */
export function sortLabelled(
  rows: Labelled,
  settled: ReadonlyMap<number, Row>,
  isNothing: (cell: BookCell | undefined) => boolean,
): Map<number, Row> {
  const { table, end } = rows;
  const total = totalRow(rows) ?? end;
  const sort = (row: number): Row => {
    const label = rows.label(row);
    const words = rows.wordsOf(row);
    // A line that names one thing under the total of all rows says more of the columns, not of a row.
    if (row > total && words < 2 && rowText(table.grid.rows[row] ?? []) !== '')
      return { is: 'left', reason: isTotalName(label) ? REASONS.workedOut : UNDER_THE_TOTAL };
    if (isTotal(label)) return { is: 'every' };
    if (isOfWhich(label)) return { is: 'left', reason: A_PART };
    const cells = rows.cells(row);
    if (cells.some((cell) => !isNothing(cell))) return { is: 'record' };
    const isBlank = cells.every((cell) => (cell?.kind ?? 'empty') === 'empty');
    return isBlank && words < 2 ? { is: 'every' } : { is: 'left', reason: NO_FIGURE };
  };
  const found = new Map<number, Row>();
  for (let row = table.header + 1; row < end; row += 1)
    found.set(row, settled.get(row) ?? sort(row));
  // A line under the last record heads nothing: "IRR 17.3%" at the foot is no name of the rows
  // that are read for the next column.
  for (let row = end - 1; row > table.header; row -= 1) {
    const { is } = found.get(row) ?? { is: 'left' };
    if (is === 'record') break;
    if (is === 'every' && !isTotal(rows.label(row)) && rows.wordsOf(row) > 0)
      found.set(row, { is: 'left', reason: REASONS.note });
  }
  return found;
}
