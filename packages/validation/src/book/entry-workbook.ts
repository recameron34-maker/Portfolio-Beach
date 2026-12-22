import type { BookFinding, BookKind } from '@pb/contracts';
import { columnLetters } from '@pb/xlsx';
import { LATER_COLUMNS, LATER_SHEETS } from './guide.js';
import type { LaterColumn, LaterSheet } from './guide.js';
import { BOOK_KIND_ORDER, BOOK_KIND_SPECS } from './kinds.js';
import type { BookField } from './kinds.js';
import type { BookGrid } from './reading.js';
import { counted, inSentence, say } from './say.js';

/*
 * The entry workbook: what the portal gives out to be filled in, with a sheet for each kind under
 * its plain name, the labels of its fields as headings, and three sheets that explain them
 * (decision 0041, D7). Its sheets are known by name and headings, in the workbook or each as a
 * text file, so nothing about them is guessed: a column is what its heading says, every row is a
 * record, and a blank cell is blank.
 */

/** "Vehicle" over the names of vehicles, where the form of a vehicle says "Name". */
export const entryHeading = (kind: BookKind, { label, party }: BookField): string =>
  party === kind ? BOOK_KIND_SPECS[kind].label : label;

/** The sheets that explain the others, in the order they stand in: the first leads, the others close. */
export const ENTRY_EXPLAINS = ['Read me', 'Field guide', 'Lists'] as const;
export const NOT_KEPT_YET = 'this portal does not keep it yet';

/** The columns of a kind's sheet that no field takes yet. They close the sheet. */
export const laterColumnsOf = (kind: BookKind): readonly LaterColumn[] =>
  (LATER_COLUMNS[kind] ?? []).filter(
    ({ label }) => !BOOK_KIND_SPECS[kind].fields.some((field) => field.label === label),
  );
/** The sheets that no kind stands for yet. They come after the sheets of the kinds. */
export const laterSheets = (): readonly LaterSheet[] =>
  LATER_SHEETS.filter(
    ({ name }) => !BOOK_KIND_ORDER.some((kind) => BOOK_KIND_SPECS[kind].plural === name),
  );

/** One sheet of the workbook. */
export interface EntrySheet {
  /** What its rows are; null when no records are taken from it. */
  kind: BookKind | null;
  /** The row of its headings, zero-based; null for a sheet that explains the others. */
  header: number | null;
  /** What each column with a heading of the workbook holds, by letter; null when it has no place yet. */
  columns: Readonly<Record<string, string | null>>;
  /** Why no records are taken from it; null when they are. */
  reason: BookFinding | null;
}

const keyOf = (text: string): string => text.trim().replace(/\s+/g, ' ').toLowerCase();

interface Known {
  kind: BookKind | null;
  /** The field under each heading, or null for one without a place. */
  headings: ReadonlyMap<string, string | null>;
}
const KNOWN: ReadonlyMap<string, Known> = new Map([
  ...BOOK_KIND_ORDER.map((kind): [string, Known] => [
    keyOf(BOOK_KIND_SPECS[kind].plural),
    {
      kind,
      headings: new Map([
        ...laterColumnsOf(kind).map(({ label }) => [keyOf(label), null] as const),
        ...BOOK_KIND_SPECS[kind].fields.map(
          (field) => [keyOf(entryHeading(kind, field)), field.key] as const,
        ),
      ]),
    },
  ]),
  ...laterSheets().map(({ name, columns }): [string, Known] => [
    keyOf(name),
    { kind: null, headings: new Map(columns.map(({ label }) => [keyOf(label), null])) },
  ]),
]);

/** How far down the headings can stand: a line over them is all the workbook has. */
const ROWS_TO_LOOK_AT = 5;
/** The least part of a row that must be headings of the workbook, and, in a file that is not known to be the workbook, of its headings that must be there. */
const MOST = 0.6;

function sheetBy(
  grid: BookGrid,
  { kind, headings }: Known,
  isWorkbook: boolean,
): EntrySheet | null {
  for (const [header, row] of grid.rows.slice(0, ROWS_TO_LOOK_AT).entries()) {
    const filled = row.filter(({ kind: holds }) => holds !== 'empty').length;
    const columns: Record<string, string | null> = {};
    const seen = new Set<string>();
    for (const [at, { text }] of row.entries()) {
      const key = keyOf(text);
      const field = headings.get(key);
      if (field === undefined || seen.has(key)) continue;
      seen.add(key);
      columns[columnLetters(at)] = field;
    }
    const enough = isWorkbook ? 1 : headings.size * MOST;
    if (seen.size < enough || seen.size < filled * MOST) continue;
    return { kind, header, columns, reason: null };
  }
  return null;
}

/** Why a sheet with no kind is left out, with what it holds. */
function notKept({ name, rows }: BookGrid, header: number): BookFinding {
  const held = rows
    .slice(header + 1)
    .filter((row) => row.some(({ kind }) => kind !== 'empty')).length;
  return held === 0
    ? say('no_rows', 'note', 'It has headings and no rows under them.')
    : say(
        'not_kept',
        'warning',
        `This portal does not take ${inSentence(name)} from a file yet, so nothing on this sheet is read. It holds ${counted(held, 'row')}.`,
      );
}

/** The sheets of a file that are the entry workbook's. A file of a team's own has none. */
export function entrySheetsOf(grids: readonly BookGrid[]): ReadonlyMap<BookGrid, EntrySheet> {
  const names = new Set(grids.map(({ name }) => keyOf(name)));
  const isWorkbook = ENTRY_EXPLAINS.filter((name) => names.has(keyOf(name))).length >= 2;
  const found = new Map<BookGrid, EntrySheet>();
  for (const grid of grids) {
    const name = keyOf(grid.name);
    if (isWorkbook && ENTRY_EXPLAINS.some((one) => keyOf(one) === name)) {
      const reason = say('no_records', 'note', 'It explains the workbook and holds no records.');
      found.set(grid, { kind: null, header: null, columns: {}, reason });
      continue;
    }
    const known = KNOWN.get(name);
    const sheet = known === undefined ? null : sheetBy(grid, known, isWorkbook);
    if (sheet === null) continue;
    const { kind, header } = sheet;
    found.set(
      grid,
      kind === null && header !== null ? { ...sheet, reason: notKept(grid, header) } : sheet,
    );
  }
  return found;
}
