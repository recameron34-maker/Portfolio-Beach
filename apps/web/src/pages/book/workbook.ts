import { isRelationKind } from '@pb/contracts';
import type { BookKind, BookRecord } from '@pb/contracts';
import { BOOK_KIND_ORDER, BOOK_KIND_SPECS, entryHeading, laterColumnsOf } from '@pb/validation';
import type { BookField, LaterColumn } from '@pb/validation';
import { aboutSheet } from '@pb/report-engine';
import type { FileFacts } from '@pb/report-engine';
import { decimalProblem, writeTableWorkbook } from '@pb/xlsx';
import type { HeadingShades, StyledCell, StyledSheetInput } from '@pb/xlsx';
import { tokens } from '../../app/theme.js';
import { MISSING } from '../../lib/format.js';
import { fieldsUsed, neededWords, oneOfWords, valueText } from './book.js';
import { asTyped } from './form-values.js';
import type { GapRow } from './gaps.js';
import { fieldWords } from './missing-words.js';

/*
 * The team's records as a workbook: one sheet for each kind, its headings the labels of the
 * kind's fields. With the records under the headings it is everything on record, and reads back in
 * on Add files; with a row for each that lacks something it is what is missing. Its sheets and
 * headings are those of the entry workbook (entry-workbook.ts), so what is filled in there and what
 * comes from here are one. It holds the writer, so a page loads it only when somebody asks for a
 * workbook.
 */

type OnRecord = Readonly<Partial<Record<BookKind, readonly BookRecord[]>>>;

type NumberStyle = 'money' | 'percent' | 'integer' | 'plain';

const NUMBER_STYLES: Partial<Record<BookField['type'], NumberStyle>> = {
  amount: 'money',
  signed: 'money',
  multiple: 'money',
  percent: 'percent',
  count: 'integer',
};

/**
 * How a field's figures stand in a cell; none for words, and for a ratio, which reads "2:1". An
 * exchange rate shows every digit it has: to the cent, 1.0832 would read as 1.08.
 */
function styleOf({ type, counts }: BookField): NumberStyle | undefined {
  if (type !== 'quantity') return NUMBER_STYLES[type];
  switch (counts) {
    case 'ratio':
      return undefined;
    case 'price':
      return 'money';
    case 'rate':
      return 'plain';
    case undefined:
      return 'integer';
  }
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

/** Fields that workbook has no column for. A sheet gets one where a record of it holds such a field. */
const NOT_ASKED: Readonly<Partial<Record<BookKind, readonly string[]>>> = {
  deal: ['note'],
  // What investor relations knows of a client has a workbook of its own (decision 0041 D40).
  client: BOOK_KIND_SPECS.client.fields.flatMap(({ key }) => (key === 'client' ? [] : key)),
};
/** Six digits of a colour of the brand, as a workbook writes them. */
const ink = (hex: string): string => hex.slice(1).toUpperCase();
/** How much a heading is needed, in the colours of the brand (docs/06). */
export const HEADING_SHADES: HeadingShades = {
  needed: { fill: ink(tokens.brand.primary), text: ink(tokens.ui.card) },
  wanted: { fill: ink(tokens.brand.sand), text: ink(tokens.brand.primary) },
  later: { fill: ink(tokens.ui.card), text: ink(tokens.ui.muted) },
};

/** A column of a sheet, as its heading and the field guide have it. */
export interface Column extends LaterColumn {
  need: 'needed' | 'wanted' | 'later';
  /** "Yes", "One of Cost, Value or Commitment", or nothing. */
  needed: string;
  /** The type whose words say how it is written, where they are not those of its own. */
  writtenAs?: LaterColumn['type'];
}

/**
 * What is left to call is explained as the amount it nearly always is, in the words of the workbook
 * that teams were given. A minus before it is read all the same.
 */
const WRITTEN_AS: Readonly<Record<string, LaterColumn['type']>> = { unfunded: 'amount' };

/**
 * The columns of the sheet of a kind. What no field takes yet closes it, so its columns are the
 * same ones everywhere.
 */
export function columnsOf(kind: BookKind, fields: readonly BookField[]): Column[] {
  // A group of which the sheet has one field alone needs that one.
  const groups = (BOOK_KIND_SPECS[kind].oneOf ?? []).map((group) =>
    group.filter((key) => fields.some((field) => field.key === key)),
  );
  return [
    ...fields.map((field): Column => {
      const group = groups.find((keys) => keys.includes(field.key)) ?? [];
      const isNeeded = field.required === true || group.length === 1;
      const writtenAs = WRITTEN_AS[field.key];
      return {
        ...field,
        ...(writtenAs === undefined ? {} : { writtenAs }),
        label: entryHeading(kind, field),
        means: field.means ?? '',
        need: isNeeded ? 'needed' : 'wanted',
        needed: isNeeded ? 'Yes' : group.length > 1 ? `One of ${oneOfWords(kind, group)}` : '',
      };
    }),
    ...laterColumnsOf(kind).map((column): Column => ({ ...column, need: 'later', needed: '' })),
  ];
}

const NARROWEST = 16;
/** Headings over texts that take more than a line. */
const LONG_TEXTS: ReadonlySet<string> = new Set(['Note', 'Description', 'Commentary', 'Summary']);
/** Wide enough for what the column holds, and for its heading, in characters. */
function widthOf({ type, label }: Column): number {
  const holds =
    type === 'name' || type === 'email'
      ? 30
      : LONG_TEXTS.has(label)
        ? 50
        : type === 'text' || type === 'term' || type === 'country'
          ? 24
          : NARROWEST;
  return Math.max(holds, label.length + 2);
}

/** The line over the headings and the headings stay in view. */
const FROZEN_ROWS = 2;

/** A sheet of records: one line that says what a row holds, the headings, then the rows. */
export const recordSheet = (
  name: string,
  over: string,
  columns: readonly Column[],
  lines: readonly StyledCell[][] = [],
): StyledSheetInput => ({
  name,
  columnWidths: columns.map(widthOf),
  frozenRows: FROZEN_ROWS,
  rows: [
    [{ t: 'text', v: over, style: 'note' }],
    columns.map(({ label, need }) => ({ t: 'text', v: label, style: need })),
    ...lines,
  ],
});

/** The fields under the words of their headings: "Vehicle" over the names of vehicles, where the form says "Name". */
const headed = (kind: BookKind, fields: readonly BookField[]): BookField[] =>
  fields.map((field) => ({ ...field, label: entryHeading(kind, field) }));

/** The sheet of a kind, over what is given of it. */
export const sheetOfKind = (
  kind: BookKind,
  fields: readonly BookField[],
  lines?: readonly StyledCell[][],
): StyledSheetInput =>
  recordSheet(
    BOOK_KIND_SPECS[kind].plural,
    `${BOOK_KIND_SPECS[kind].says} Needed: ${neededWords(kind, headed(kind, fields))}.`,
    columnsOf(kind, fields),
    lines,
  );

/** The fields of that workbook where they stand in it, so a row copied from it fits, then the ones added since. */
export function fieldsGiven(
  kind: BookKind,
  records: readonly Pick<BookRecord, 'values'>[],
): BookField[] {
  const fields = fieldsUsed(kind, records).filter(
    ({ key }) =>
      NOT_ASKED[kind]?.includes(key) !== true ||
      records.some(({ values }) => (values[key] ?? null) !== null),
  );
  return [
    ...fields.filter(({ added }) => added !== true),
    ...fields.filter(({ added }) => added === true),
  ];
}

export const bookSheets = (
  onRecord: OnRecord,
  kinds: readonly BookKind[] = BOOK_KIND_ORDER,
): StyledSheetInput[] =>
  kinds.flatMap((kind) => {
    const records = onRecord[kind] ?? [];
    if (records.length === 0 && isRelationKind(kind)) return [];
    const fields = fieldsGiven(kind, records);
    return sheetOfKind(
      kind,
      fields,
      records.map(({ values }) => fields.map((field) => cellOf(field, values[field.key] ?? null))),
    );
  });

/** The file: a sheet in front says what it is, which the reader leaves out when it comes back. */
const written = (sheets: readonly StyledSheetInput[], facts: FileFacts): Uint8Array =>
  writeTableWorkbook({
    sheets: [aboutSheet({ ...facts, amounts: 'each in its own' }), ...sheets],
    headings: HEADING_SHADES,
  });

export const bookWorkbook = (
  records: OnRecord,
  facts: FileFacts,
  kinds?: readonly BookKind[],
): Uint8Array => written(bookSheets(records, kinds), facts);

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
    const fields = fieldsGiven(kind, own);
    const open = headed(kind, fields).filter(({ key }) => own.some((r) => r.open.includes(key)));
    return recordSheet(
      BOOK_KIND_SPECS[kind].plural,
      `${BOOK_KIND_SPECS[kind].says} Fill in the empty cells under ${fieldWords(open.map(({ label }) => label))}.${MORE_ROWS[kind] ?? ''} The rest is what is on record, and a cell that stays empty changes nothing.`,
      columnsOf(kind, fields),
      own.map(({ values }) =>
        fields.map((field): StyledCell => {
          const value = values[field.key] ?? null;
          return value === null ? { t: 'empty' } : cellOf(field, value);
        }),
      ),
    );
  });

export const gapWorkbook = (rows: readonly GapRow[], facts: FileFacts): Uint8Array =>
  written(gapSheets(rows), facts);
