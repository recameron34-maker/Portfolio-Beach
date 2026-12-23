import type {
  BookChoices,
  BookFinding,
  BookKind,
  BookPlace,
  BookSheet,
  BookValues,
} from '@pb/contracts';

/*
 * What passes between the parts that take a file in (decision 0041): a workbook or a CSV becomes
 * grids, the reader makes rows of them, and the staging links, compares and writes the rows. The
 * reader is pure: it has no clock, no database and no file system, so the same code answers in
 * the API, in a test and in the browser.
 */

/** One cell as the file holds it. */
export interface BookCell {
  /**
   * The cell as text: a number in plain digits with the file's own precision (never '1.25E7',
   * and never binary noise), a date as '2026-09-30', text as typed.
   */
  text: string;
  kind: 'empty' | 'text' | 'number' | 'date' | 'flag' | 'error';
  /** The number is formatted as a percentage: 0.125 is shown as 12.5%. */
  percent: boolean;
  /** What the cell's format shows beside the value, when it shows more. A CSV file never says it. */
  shown?: BookCellFormat | undefined;
}

/** What a format says of the cell under it: the reader needs it to know what a person sees there. */
export interface BookCellFormat {
  /** The currency sign or code beside the number, as the format writes it: '$', '€', 'EUR'. */
  currency?: string;
  /** The number is shown divided by this (4,700,000 as 4.7). `text` is always the whole number. */
  dividedBy?: '1000' | '1000000' | '1000000000';
  /** The date is shown as a month and a year, without its day. */
  monthOnly?: true;
}

/** One sheet, or one CSV file. `rows[0]` is the first row of the sheet, blank rows included. */
export interface BookGrid {
  name: string;
  rows: readonly (readonly BookCell[])[];
  /** What the workbook hides: the sheet itself, rows as the spreadsheet counts them, columns by letter. */
  hidden?: { sheet: boolean; rows: readonly number[]; columns: readonly string[] } | undefined;
  /** Merged ranges ("A5:A9"). Only the first cell of one holds its value. */
  merged?: readonly string[] | undefined;
}

/** The lists a coded value is chosen from: core.taxonomy_term, active terms, by domain. */
export type BookLists = ReadonlyMap<string, readonly { code: string; label: string }[]>;

export interface BookReadInput {
  fileName: string;
  grids: readonly BookGrid[];
  choices?: BookChoices | undefined;
  lists: BookLists;
  /** The currency of the book, taken only when neither the file nor the person names one, and said so. */
  bookCurrency: string;
  limits: { maxRows: number };
}

/** One row read from a file, before it is linked to the record. */
export interface BookReadRow {
  sheet: string;
  /** As the spreadsheet counts rows. */
  row: number;
  kind: BookKind;
  values: BookValues;
  /** The cell each value was read from ("F12"), by field key; a value given for the whole sheet has none. */
  cells: Readonly<Record<string, string>>;
  /** The words each value was read from, by field key, where its place is a page and not a cell. */
  words?: Readonly<Record<string, string>>;
  /** Where on its page each value stands, by field key, as far as that is known. */
  places?: Readonly<Record<string, BookPlace>>;
  /** The fields a person pointed at on the page. */
  pointed?: readonly string[];
  /** The fields of a paper that a person gave: pointed at, typed, or put in another field than the reader had. */
  byHand?: readonly string[];
  findings: BookFinding[];
}

export interface BookFileReading {
  sheets: BookSheet[];
  rows: BookReadRow[];
  /** About the file as a whole. */
  findings: BookFinding[];
}
