import type { BookFinding } from '@pb/contracts';
import type { Heading } from './headings.js';
import type { BookCell } from './reading.js';
import { isTotalName } from './rows.js';
import type { GridTable, Place, TableColumn } from './table.js';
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
  is: 'a check' | 'a share' | 'a sum' | 'of nobody' | 'given once';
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
