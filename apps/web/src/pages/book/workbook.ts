import type { BookKind, BookRecord } from '@pb/contracts';
import { BOOK_KIND_ORDER, BOOK_KIND_SPECS, CAME_LATER } from '@pb/validation';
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

const NUMBER_STYLES: Partial<Record<BookField['type'], 'money' | 'percent' | 'integer'>> = {
  amount: 'money',
  signed: 'money',
  multiple: 'money',
  percent: 'percent',
  count: 'integer',
};

/**
 * One value in its cell (docs/06 section 3): a figure as a number, a missing one said to be, a date
 * in words. A name that is missing is said to be as well: under another name an empty cell reads as
 * the same one.
 */
function cellOf(field: BookField, value: string | null): StyledCell {
  const style = NUMBER_STYLES[field.type];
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
 * Headings of that workbook that no field takes yet. They keep their place in their sheet, with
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

/** A column: the field it holds, or the heading alone where no field takes it yet. */
type Column = BookField | string;
const headingOf = (column: Column): string => (typeof column === 'string' ? column : column.label);
const fieldsIn = (columns: readonly Column[]): BookField[] =>
  columns.filter((column) => typeof column !== 'string');

/** The field under its heading: "Vehicle" over the names of vehicles, where the form says "Name". */
const headed = (kind: BookKind, field: BookField): BookField =>
  isOwnName(kind, field.party) ? { ...field, label: BOOK_KIND_SPECS[kind].label } : field;

/** The columns teams were given, in their order, and behind them the fields that came later. */
function columnsOf(kind: BookKind, records: readonly Pick<BookRecord, 'values'>[]): Column[] {
  const fields = fieldsUsed(kind, records).map((field) => headed(kind, field));
  const cameLater = ({ key }: BookField): boolean => CAME_LATER[kind]?.includes(key) === true;
  return [
    ...fields.filter((field) => !cameLater(field)),
    ...(LATER[kind] ?? []),
    ...fields.filter(cameLater),
  ];
}

/** A record on its row: a cell for each column. */
const rowOf = (
  columns: readonly Column[],
  values: BookRecord['values'],
  cell: (field: BookField, value: string | null) => StyledCell,
): StyledCell[] =>
  columns.map((column) =>
    typeof column === 'string' ? { t: 'empty' } : cell(column, values[column.key] ?? null),
  );

/** That line and the headings stay in view. */
const FROZEN_ROWS = 2;

/** A sheet of records of a kind: one line that says what a row holds, the headings, then the rows. */
const sheetOf = (
  kind: BookKind,
  columns: readonly Column[],
  over: string,
  lines: readonly StyledCell[][],
): StyledSheetInput => ({
  name: BOOK_KIND_SPECS[kind].plural,
  columnWidths: columns.map((column) =>
    typeof column === 'string' ? headingWidth(column) : widthOf(column),
  ),
  frozenRows: FROZEN_ROWS,
  rows: [
    [{ t: 'text', v: over, style: 'note' }],
    columns.map((column) => ({ t: 'text', v: headingOf(column), style: 'header' })),
    ...lines,
  ],
});

export const bookSheets = (
  onRecord: OnRecord,
  kinds: readonly BookKind[] = BOOK_KIND_ORDER,
): StyledSheetInput[] =>
  kinds.map((kind) => {
    const records = onRecord[kind] ?? [];
    const columns = columnsOf(kind, records);
    return sheetOf(
      kind,
      columns,
      `${BOOK_KIND_SPECS[kind].says} Needed: ${neededWords(kind, fieldsIn(columns))}.`,
      records.map(({ values }) => rowOf(columns, values, cellOf)),
    );
  });

export const bookWorkbook = (records: OnRecord, kinds?: readonly BookKind[]): Uint8Array =>
  writeStyledWorkbook({ sheets: bookSheets(records, kinds) });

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
    const open = fieldsIn(columns).filter(({ key }) => own.some((row) => row.open.includes(key)));
    return sheetOf(
      kind,
      columns,
      `${BOOK_KIND_SPECS[kind].says} Fill in the empty cells under ${fieldWords(open.map(({ label }) => label))}.${MORE_ROWS[kind] ?? ''} The rest is what is on record, and a cell that stays empty changes nothing.`,
      own.map(({ values }) =>
        rowOf(columns, values, (field, value) =>
          value === null ? { t: 'empty' } : cellOf(field, value),
        ),
      ),
    );
  });

export const gapWorkbook = (rows: readonly GapRow[]): Uint8Array =>
  writeStyledWorkbook({ sheets: gapSheets(rows) });
