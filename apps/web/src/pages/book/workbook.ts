import type { BookKind, BookRecord } from '@pb/contracts';
import { BOOK_KIND_ORDER, BOOK_KIND_SPECS } from '@pb/validation';
import type { BookField } from '@pb/validation';
import { decimalProblem, writeStyledWorkbook } from '@pb/xlsx';
import type { StyledCell, StyledSheetInput } from '@pb/xlsx';
import { MISSING } from '../../lib/format.js';
import { fieldsUsed, neededWords, valueText } from './book.js';
import { asTyped, LONG_TEXTS } from './form-values.js';
import type { GapRow } from './gaps.js';
import { fieldWords } from './missing-words.js';
import { isOwnName } from './names.js';

/*
 * The team's records as a workbook: one sheet for each kind, its headings the labels of the
 * kind's fields. Blank, it is what a team without a file of its own fills in; with the records
 * under the headings it is everything on record, and reads back in on Add files. Its sheets and
 * headings are those of the workbook teams were given on 2026-12-22, so what is filled in there
 * and what comes from here are one. It holds the writer, so a page loads it only when somebody
 * asks for a workbook.
 */

type OnRecord = Readonly<Partial<Record<BookKind, readonly BookRecord[]>>>;

type NumberStyle = 'money' | 'percent' | 'integer';

const NUMBER_STYLES: Partial<Record<BookField['type'], NumberStyle>> = {
  amount: 'money',
  signed: 'money',
  multiple: 'money',
  percent: 'percent',
  count: 'integer',
};

/** How a field's figures stand in a cell; none for words, and for a ratio, which reads "2:1". */
function styleOf({ type, counts }: BookField): NumberStyle | undefined {
  if (type !== 'quantity') return NUMBER_STYLES[type];
  if (counts === 'ratio') return undefined;
  return counts === 'price' ? 'money' : 'integer';
}

/**
 * One value in its cell (docs/06 section 3): a figure as a number, a missing one said to be, a date
 * in words. A name that is missing is said to be as well: under another name an empty cell reads as
 * the same one.
 */
function cellOf(field: BookField, value: string | null): StyledCell {
  const style = styleOf(field);
  if (value === null)
    return style === undefined && field.party === undefined
      ? { t: 'empty' }
      : { t: 'text', v: MISSING };
  if (style === undefined) return { t: 'text', v: valueText(field, value, null) };
  // A spreadsheet rounds a number of more digits than it keeps, so that one is written out.
  if (decimalProblem(value) !== null)
    return { t: 'text', v: style === 'money' ? asTyped(field, value) : value };
  return { t: 'number', v: value, style };
}

/**
 * Headings of that workbook that no field takes yet. They stay at the end of their sheet, with
 * nothing under them, so its columns are the same ones.
 */
const LATER: Readonly<Partial<Record<BookKind, readonly string[]>>> = {
  vehicle: ['Investment period end', 'Term end'],
  fund: [
    'Management fee',
    'Carried interest',
    'Preferred return',
    'Investment period end',
    'Term end',
  ],
  company: ['Head office city', 'Head office country'],
  fund_holding: ['As of', "Fund's cost", "Fund's value", "Fund's ownership", 'Currency'],
  deal: ['Stage'],
};

const NARROWEST = 16;
/** Wide enough for its heading, in characters. */
const headingWidth = (heading: string): number => Math.max(NARROWEST, heading.length + 2);
/** Wide enough for what the column holds. */
function widthOf(field: BookField): number {
  const holds =
    field.type === 'name' || field.type === 'email'
      ? 30
      : LONG_TEXTS.has(field.key)
        ? 50
        : field.type === 'text' || field.type === 'term'
          ? 24
          : NARROWEST;
  return Math.max(holds, headingWidth(field.label));
}

/** The field under its heading: "Vehicle" over the names of vehicles, where the form says "Name". */
const headed = (kind: BookKind, field: BookField): BookField =>
  isOwnName(kind, field.party) ? { ...field, label: BOOK_KIND_SPECS[kind].label } : field;

/** That line and the headings stay in view. */
const FROZEN_ROWS = 2;

/** A sheet of records of a kind: one line that says what a row holds, the headings, then the rows. */
function sheetOf(
  kind: BookKind,
  columns: readonly BookField[],
  over: string,
  lines: readonly StyledCell[][],
): StyledSheetInput {
  const later = LATER[kind] ?? [];
  return {
    name: BOOK_KIND_SPECS[kind].plural,
    columnWidths: [...columns.map(widthOf), ...later.map(headingWidth)],
    frozenRows: FROZEN_ROWS,
    rows: [
      [{ t: 'text', v: over, style: 'note' }],
      [...columns.map(({ label }) => label), ...later].map((v) => ({
        t: 'text',
        v,
        style: 'header',
      })),
      ...lines,
    ],
  };
}

/** The columns of that workbook where they stand in it, so a row copied from it fits, then the ones added since. */
function columnsOf(kind: BookKind, records: readonly Pick<BookRecord, 'values'>[]): BookField[] {
  const columns = fieldsUsed(kind, records).map((field) => headed(kind, field));
  return [
    ...columns.filter(({ added }) => added !== true),
    ...columns.filter(({ added }) => added === true),
  ];
}

export const bookSheets = (onRecord: OnRecord): StyledSheetInput[] =>
  BOOK_KIND_ORDER.map((kind) => {
    const records = onRecord[kind] ?? [];
    const columns = columnsOf(kind, records);
    return sheetOf(
      kind,
      columns,
      `${BOOK_KIND_SPECS[kind].says} Needed: ${neededWords(kind, columns)}.`,
      records.map(({ values }) => columns.map((field) => cellOf(field, values[field.key] ?? null))),
    );
  });

export const bookWorkbook = (records: OnRecord): Uint8Array =>
  writeStyledWorkbook({ sheets: bookSheets(records) });

/* ---- What is missing (decision 0041, D17) ---- */

/** What the line over the headings adds where a gap takes more than one row. */
const MORE_ROWS: Readonly<Partial<Record<BookKind, string>>> = {
  cash_flow: ' Each payment is a row of its own, so copy the row for the next one.',
};

/**
 * The same workbook with a row for each record that closes a gap: only the sheets that have one.
 * What is known is filled in, so that nobody writes over it unawares, and what is not is an empty
 * cell, a name too: on a sheet of this workbook an empty cell is read as nothing said.
 */
export const gapSheets = (rows: readonly GapRow[]): StyledSheetInput[] =>
  BOOK_KIND_ORDER.flatMap((kind) => {
    const own = rows.filter((row) => row.kind === kind);
    if (own.length === 0) return [];
    const columns = columnsOf(kind, own);
    const open = columns.filter(({ key }) => own.some((row) => row.open.includes(key)));
    return sheetOf(
      kind,
      columns,
      `${BOOK_KIND_SPECS[kind].says} Fill in the empty cells under ${fieldWords(open.map(({ label }) => label))}.${MORE_ROWS[kind] ?? ''} The rest is what is on record, and a cell that stays empty changes nothing.`,
      own.map(({ values }) =>
        columns.map((field): StyledCell => {
          const value = values[field.key] ?? null;
          return value === null ? { t: 'empty' } : cellOf(field, value);
        }),
      ),
    );
  });

export const gapWorkbook = (rows: readonly GapRow[]): Uint8Array =>
  writeStyledWorkbook({ sheets: gapSheets(rows) });
