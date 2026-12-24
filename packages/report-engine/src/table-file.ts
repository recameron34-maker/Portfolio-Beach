import { D, isCalendarDate } from '@pb/calc';
import { CURRENCY_COLUMN, KEPT_IN_COLUMN } from '@pb/contracts';
import type { ExportRecord, ValueKind } from '@pb/contracts';
import { decimalProblem, writeTableWorkbook } from '@pb/xlsx';
import type { TableCell, TableSheetInput } from '@pb/xlsx';

/*
 * The workbook a list, the whole book or the audit trail is taken away in (decision 0041, D31): a
 * first sheet that says what the file is, then the rows, each figure in full. The pages and the
 * API make theirs here, so every file the portal hands over says the same things in one place.
 */

export interface FileValue {
  kind: ValueKind;
  /** Null is a value that is not on record. Words in a column of figures stay words ("NM"). */
  value: string | null;
}
export type FileLine = readonly FileValue[];
export interface TableRows {
  columns: readonly (readonly [heading: string, kind: ValueKind])[];
  lines: readonly FileLine[];
}

/** What the first sheet says of a file. */
export interface FileFacts {
  title: string;
  /** What a row of it is, in a sentence. */
  what: string;
  /** The record the table belongs to. */
  record?: string | undefined;
  /** What the rows are narrowed by, in words: "Vehicle", "Sample Beach Co-Invest I". Null for a file that is of no list. */
  narrowed?: readonly (readonly [label: string, words: string])[] | null | undefined;
  /** The date the figures are as of; left out where a list has none. */
  asOf?: string | null | undefined;
  /** The one currency of its amounts; left out where that is the book's. */
  currency?: string | undefined;
  /** Whether each amount has its currency beside it, or some were converted into that of the file. */
  amounts?: 'each in its own' | 'converted' | undefined;
  rows: number;
  reason?: string | undefined;
  /** What else there is to say of this one: how its hash is worked out, the version of its columns. */
  more?: readonly (readonly [label: string, words: string])[] | undefined;
  /** What the trail answered when it was told. */
  made: ExportRecord;
}

export const ABOUT_SHEET = 'About this file';
const EMPTY_CELL = 'Not on record, or not calculable. It never means zero.';

const text = (v: string): TableCell => ({ t: 'text', v });
const said = (v: string): TableCell => ({ t: 'text', v, style: 'fact' });

/** A spreadsheet counts the days before this one wrongly, or not at all. */
const FIRST_COUNTED = '1900-03-01';
/**
 * Whether a day can stand in a file as one. What is no day of the calendar stays words, as the
 * pages show it, and so does a year that was typed as 0025.
 */
const isCounted = (v: string): boolean => isCalendarDate(v) && v >= FIRST_COUNTED;

/** Which currency the amounts are in: nobody may take one for another once the file has left the page. */
const inWhichCurrency = ({ amounts, currency, made }: FileFacts): string => {
  if (amounts === 'each in its own') return 'The one beside each amount, amounts in full';
  const one = currency ?? made.currency;
  return amounts === 'converted'
    ? `${one}, amounts in full. What is kept in another currency is converted at the exchange rates on record`
    : `${one} unless a column says otherwise, amounts in full`;
};

/** The first sheet of every file the portal hands over (SEC-2.2, SEC-5.5). */
export function aboutSheet(facts: FileFacts): TableSheetInput {
  const { title, what, record, narrowed = [], asOf } = facts;
  const { rows, reason, more = [], made } = facts;
  const lines: (readonly [string, TableCell] | null)[] = [
    ['What it is', said(what)],
    record === undefined ? null : ['Record', said(record)],
    ...(narrowed?.length === 0
      ? [['Filters', said('None: every row of the list')] as const]
      : (narrowed ?? []).map(([name, words]) => [`Filter: ${name}`, said(words)] as const)),
    asOf === undefined || asOf === null
      ? null
      : ['As of', isCounted(asOf) ? { t: 'day', v: asOf, style: 'fact' } : said(asOf)],
    ['Currency', said(inWhichCurrency(facts))],
    ['Rows', { t: 'number', v: String(rows), style: 'fact_count' }],
    ['Made by', said(made.by)],
    ['Made at (UTC)', { t: 'moment', v: made.at, style: 'fact' }],
    reason === undefined ? null : ['Reason', said(reason)],
    ...more.map(([name, words]) => [name, said(words)] as const),
    ['An empty cell', said(EMPTY_CELL)],
  ];
  return {
    name: ABOUT_SHEET,
    columnWidths: [26, 80],
    paper: 'portrait',
    rows: [
      [{ t: 'text', v: title, style: 'title' }],
      [text(made.classification)],
      [],
      ...lines.flatMap((line): TableCell[][] =>
        line === null ? [] : [[{ t: 'text', v: line[0], style: 'fact_name' }, line[1]]],
      ),
    ],
  };
}

const DIGITS_KEPT = 15;
const CENTS = 2;
const DECIMAL = /^-?\d+(?:\.\d+)?$/;

/** A figure of more digits than a spreadsheet keeps is rounded to those it does, far below the cent; one so large that its cents would go is written out. */
function figureCell(
  value: string,
  style: 'money' | 'percent' | 'multiple' | 'integer' | 'year',
): TableCell {
  if (!DECIMAL.test(value)) return text(value);
  if (decimalProblem(value) === null) return { t: 'number', v: value, style };
  const figure = D(value);
  const whole = figure.abs().lt(1) ? 0 : figure.abs().trunc().toFixed().length;
  const places = DIGITS_KEPT - whole;
  if (places < CENTS) return text(value);
  return { t: 'number', v: figure.toDecimalPlaces(places).toFixed(), style };
}

function cellOf({ kind, value }: FileValue): TableCell {
  if (value === null) return { t: 'empty' };
  switch (kind) {
    case 'text':
      return text(value);
    case 'day':
      return isCounted(value) ? { t: 'day', v: value } : text(value);
    case 'moment':
      return { t: 'moment', v: value };
    case 'count':
      return figureCell(value, 'integer');
    case 'number':
      return figureCell(value, 'money');
    case 'money':
    case 'percent':
    case 'multiple':
    case 'year':
      return figureCell(value, kind);
  }
}

const WIDTHS: Readonly<Record<Exclude<ValueKind, 'text'>, number>> = {
  money: 20,
  percent: 12,
  multiple: 12,
  number: 12,
  count: 12,
  year: 10,
  day: 16,
  moment: 20,
};
const NARROWEST = 8;
const WIDEST = 60;
/** Wide enough for each heading and for what stands under it, in characters. */
function widthsOf({ columns, lines }: TableRows): number[] {
  const longest = columns.map(([heading]) => Math.max(NARROWEST, heading.length));
  for (const line of lines)
    for (const [c, { kind, value }] of line.entries())
      if (value !== null)
        longest[c] = Math.max(longest[c] ?? 0, kind === 'text' ? value.length : WIDTHS[kind]);
  return longest.map((width) => Math.min(WIDEST, width + 2));
}

/** What stands in a column of figures without being one, such as NM, stands on their side. */
const amongFigures = (cell: TableCell): TableCell =>
  cell.t === 'text' ? { t: 'text', v: cell.v, style: 'among_figures' } : cell;

/** The rows under their headings, which stay in view. */
export function rowsSheet(name: string, rows: TableRows): TableSheetInput {
  const isWords = rows.columns.map(([, kind]) => kind === 'text');
  return {
    name,
    frozenRows: 1,
    columnWidths: widthsOf(rows),
    rows: [
      rows.columns.map(([v], c): TableCell => ({
        t: 'text',
        v,
        style: isWords[c] === true ? 'header' : 'over_figures',
      })),
      ...rows.lines.map((line) =>
        line.map((value, c) => (isWords[c] === true ? cellOf(value) : amongFigures(cellOf(value)))),
      ),
    ],
  };
}

/** What the headings of a table say of the currency of its amounts. */
const amountsUnder = ({ columns }: TableRows): FileFacts['amounts'] => {
  const has = (name: string): boolean => columns.some(([heading]) => heading === name);
  return has(CURRENCY_COLUMN) ? 'each in its own' : has(KEPT_IN_COLUMN) ? 'converted' : undefined;
};

/** A file of one table, ready to print: what it is, then its rows on a sheet of its name. */
export const tableWorkbook = (facts: FileFacts, rows: TableRows): Uint8Array =>
  writeTableWorkbook({
    sheets: [
      aboutSheet({ amounts: amountsUnder(rows), ...facts }),
      { ...rowsSheet(facts.title, rows), paper: 'landscape' },
    ],
  });
