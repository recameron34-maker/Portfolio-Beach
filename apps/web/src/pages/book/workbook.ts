import type { BookKind, BookRecord } from '@pb/contracts';
import { BOOK_KIND_ORDER, BOOK_KIND_SPECS, bookField } from '@pb/validation';
import type { BookField } from '@pb/validation';
import { decimalProblem, writeStyledWorkbook } from '@pb/xlsx';
import type { StyledCell, StyledSheetInput } from '@pb/xlsx';
import { MISSING } from '../../lib/format.js';
import { fieldsUsed, neededWords, valueText } from './book.js';
import { asTyped, LONG_TEXTS } from './form-values.js';
import { isOwnName } from './names.js';

/*
 * The team's records as a workbook: one sheet for each kind, its headings the labels of the
 * kind's fields. Blank, it is what a team without a file of its own fills in; with the records
 * under the headings it is everything on record, and reads back in on Add files. It holds the
 * writer, so a page loads it only when somebody asks for a workbook.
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

/** Wide enough for what the column holds, in characters. */
function widthOf(field: BookField): number {
  const holds =
    field.type === 'name' || field.type === 'email'
      ? 30
      : LONG_TEXTS.has(field.key)
        ? 50
        : field.type === 'text' || field.type === 'term'
          ? 24
          : 16;
  return Math.max(holds, field.label.length + 2);
}

/** "Vehicle" over the names of vehicles, where the form of a vehicle says "Name". */
const headingOf = (kind: BookKind, field: BookField): string =>
  isOwnName(kind, field.party) ? BOOK_KIND_SPECS[kind].label : field.label;

/** What a row holds and what it needs, in one line over the headings. */
function lineOver(kind: BookKind, columns: readonly BookField[]): string {
  const sign = kind === 'cash_flow' ? ` ${bookField(kind, 'amount')?.help ?? ''}` : '';
  return `${BOOK_KIND_SPECS[kind].says} Needed: ${neededWords(kind, columns)}.${sign}`;
}

/** That line and the headings stay in view. */
const FROZEN_ROWS = 2;

export const bookSheets = (onRecord: OnRecord): StyledSheetInput[] =>
  BOOK_KIND_ORDER.map((kind) => {
    const records = onRecord[kind] ?? [];
    const columns = fieldsUsed(kind, records);
    return {
      name: BOOK_KIND_SPECS[kind].plural,
      columnWidths: columns.map(widthOf),
      frozenRows: FROZEN_ROWS,
      rows: [
        [{ t: 'text', v: lineOver(kind, columns), style: 'note' }],
        columns.map((field) => ({ t: 'text', v: headingOf(kind, field), style: 'header' })),
        ...records.map(({ values }) =>
          columns.map((field) => cellOf(field, values[field.key] ?? null)),
        ),
      ],
    };
  });

export const bookWorkbook = (records: OnRecord): Uint8Array =>
  writeStyledWorkbook({ sheets: bookSheets(records) });
