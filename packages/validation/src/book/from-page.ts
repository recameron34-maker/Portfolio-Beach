import type { BookKind, BookPiece, BookSheet } from '@pb/contracts';
import { bookFieldsOf } from './kinds.js';
import type { BookField, BookFieldType } from './kinds.js';

/*
 * What a page of a paper can give a record (decision 0041, D41): the fields a person can point at
 * it for, and which of the things on it each of them takes. The reader goes by it and so does the
 * page that offers the fields.
 */

/** Our number of an investment, and the quarter it is measured from: no paper prints either. */
const OURS: ReadonlySet<string> = new Set(['investmentNumber', 'atEntry']);
/** The companies a fund holds are a row each. A page is asked for what holds for all of them. */
const OF_ALL_ROWS: Readonly<Partial<Record<BookKind, readonly string[]>>> = {
  fund_holding: ['fund', 'sponsor', 'asOf', 'currency'],
};

export const fieldsFromPage = (kind: BookKind): BookField[] =>
  bookFieldsOf(kind).filter(
    ({ key }) => !OURS.has(key) && (OF_ALL_ROWS[kind]?.includes(key) ?? true),
  );

/** The figure a kind is about, and its date: a paper that lacks one is worth a look. */
const MAIN: Readonly<Partial<Record<BookKind, readonly string[]>>> = {
  statement: ['asOf', 'value'],
  notice: ['dueDate', 'amount'],
  quarter: ['periodEnd', 'revenueLtm', 'ebitdaLtm'],
};
export const mainFields = (kind: BookKind): readonly string[] => MAIN[kind] ?? [];

/**
 * Whether a sheet of a workbook was read as the page it is laid out as: its figures stand beside
 * their labels, each in a cell of its own, and under no heading.
 */
export const isLaidOut = ({ columns }: Pick<BookSheet, 'columns'>): boolean =>
  columns.some(({ cell }) => cell !== undefined);

const DATES: ReadonlySet<BookFieldType> = new Set(['date', 'quarter_end']);
const FIGURES: ReadonlySet<BookFieldType> = new Set([
  'amount',
  'signed',
  'percent',
  'multiple',
  'quantity',
  'count',
  'year',
]);

/** Whether a field can take what was pressed. Its reader has the last word on what it is worth. */
export function takesPiece(
  { type }: Pick<BookField, 'type'>,
  { kind, text }: Pick<BookPiece, 'kind' | 'text'>,
): boolean {
  if (kind === 'date') return DATES.has(type);
  if (kind === 'words') return !DATES.has(type) && !FIGURES.has(type) && type !== 'flag';
  // Its sign says what a figure is. One without can be any: a column of percentages has none.
  if (/%\s*\)?$/.test(text)) return type === 'percent';
  if (/\d\s*x\s*\)?$/i.test(text)) return type === 'multiple';
  return FIGURES.has(type);
}
