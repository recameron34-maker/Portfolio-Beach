import { CURRENCY_COLUMN, EVERYTHING, KEPT_IN_COLUMN } from '@pb/contracts';
import type { Everything, EverythingCommand } from '@pb/contracts';
import { ABOUT_SHEET, aboutSheet, rowsSheet } from '@pb/report-engine';
import type { FileFacts } from '@pb/report-engine';
import { toCsv } from '@pb/validation';
import { writeTableWorkbook } from '@pb/xlsx';
import { encodeUtf8, writeZip } from '@pb/xlsx/package';
import { plural } from './format.js';

/*
 * "Everything, for your own models" as a file (decision 0041, D31): the answer of the API written
 * down, sheet by sheet, and nothing worked out here. Loaded when somebody asks for the file.
 */

const WHAT = `Every record that the person who made this file may see, and what the portal works out from it. ${EVERYTHING.without} Its sheets and columns keep their names and places from one file to the next, so a model that finds its figures by them keeps working when the next file takes the place of this one. Find a row by its key: rows move as records come and go.`;
const NOT_READ = 'Not for the role of the person who made this file: the headings, and no rows.';
const OTHER_CURRENCIES = `The column ${CURRENCY_COLUMN} says what the amounts of a row are in: a vehicle has its figures in its own currency, and a record keeps the one it was given in. Beside the column ${KEPT_IN_COLUMN}, what is kept in another currency was converted at the exchange rates on record.`;
const AS_VALUES =
  'UTF-8, with the names of the columns in the first line of each file. Days are written 2026-09-30, percentages as a share of one (0.125 is 12.5%) and amounts in full. A text that begins with =, +, - or @ has an apostrophe before it, so that no spreadsheet takes it for a formula.';

type Format = NonNullable<EverythingCommand['format']>;

const factsOf = (
  { made, asOf, version, sheets }: Everything,
  format: Format,
  reason: string | undefined,
): FileFacts => ({
  title: EVERYTHING.title,
  what: WHAT,
  narrowed: null,
  asOf,
  rows: sheets.reduce((sum, { lines }) => sum + lines.length, 0),
  reason,
  more: [
    ['Version of the names', String(version)],
    ['Other currencies', OTHER_CURRENCIES],
    ...(format === 'csv' ? [['How it is written', AS_VALUES] as const] : []),
    ...sheets.map(
      ({ name, says, isRead, lines }) =>
        [name, isRead ? `${says} ${plural(lines.length, 'row')}.` : `${says} ${NOT_READ}`] as const,
    ),
  ],
  made,
});

type Sheet = Everything['sheets'][number];
const workbookOf = (sheets: readonly Sheet[], facts: FileFacts): Uint8Array =>
  writeTableWorkbook({
    sheets: [
      aboutSheet(facts),
      ...sheets.map(({ name, columns, lines }) =>
        rowsSheet(name, {
          columns: columns.map((column) => [column.name, column.kind]),
          lines: lines.map((line) =>
            columns.map(({ kind }, i) => ({ kind, value: line[i] ?? null })),
          ),
        }),
      ),
    ],
  });

/** What a spreadsheet would run and not show, as it opens a file of values (OWASP, CSV injection). */
const FORMULA = /^[=+\-@\t\r]/;
/** Without this mark a spreadsheet reads the letters past the first 128 as others. */
const MARK = '\ufeff';
const valuesOf = ({ columns, lines }: Sheet): string =>
  MARK +
  toCsv(
    columns.map(({ name }) => name),
    lines.map((line) =>
      columns.map(({ kind }, i) => {
        const value = line[i] ?? '';
        return kind === 'text' && FORMULA.test(value) ? `'${value}` : value;
      }),
    ),
  );
/** The first sheet of the workbook, in lines of text. */
const aboutText = (facts: FileFacts): string =>
  aboutSheet(facts)
    .rows.map((row) => row.map((cell) => ('v' in cell ? cell.v : '')).join(': '))
    .join('\r\n');

/** The bytes of the file, in the form it was asked for. */
export function everythingFile(
  answer: Everything,
  format: Format,
  reason: string | undefined,
): Uint8Array {
  const facts = factsOf(answer, format, reason);
  if (format === 'workbook') return workbookOf(answer.sheets, facts);
  return writeZip([
    { name: `${ABOUT_SHEET}.txt`, data: encodeUtf8(MARK + aboutText(facts)) },
    ...answer.sheets.map((sheet) => ({
      name: `${sheet.name}.csv`,
      data: encodeUtf8(valuesOf(sheet)),
    })),
  ]);
}
