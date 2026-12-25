import type { BookFinding, BookKind } from '@pb/contracts';
import { columnLetters } from '@pb/xlsx';
import { LATER_COLUMNS, LATER_SHEETS } from './guide.js';
import type { LaterColumn, LaterSheet } from './guide.js';
import { BOOK_KIND_ORDER, BOOK_KIND_SPECS, bookFieldsOf, readFieldsOf } from './kinds.js';
import type { BookField } from './kinds.js';
import type { BookGrid } from './reading.js';
import { counted, inSentence, say } from './say.js';
import { normalizeName } from '../linking.js';

/*
 * The entry workbook: what the portal gives out to be filled in, with a sheet for each kind under
 * its plain name, the labels of its fields as headings, and three sheets that explain them
 * (decision 0041, D7). Its sheets are known by name and headings, in the workbook or each as a
 * text file, so nothing about them is guessed: a column is what its heading says, every row is a
 * record, and a blank cell is blank. A program that writes the workbook again writes names its own
 * way ("as_of", "AsOf", "As of *"), so names are compared by their letters and digits.
 */

/** "Vehicle" over the names of vehicles, where the form of a vehicle says "Name". */
export const entryHeading = (kind: BookKind, { label, party }: BookField): string =>
  party === kind ? BOOK_KIND_SPECS[kind].label : label;

/**
 * A flow is a type and an amount, or an amount under the heading of its type. Beside each other the
 * two read as twice the money, so the workbook and the forms have the first way alone.
 */
export const SECOND_WAY: Readonly<Partial<Record<BookKind, readonly string[]>>> = {
  cash_flow: ['contribution', 'distribution', 'recallable', 'fee', 'expense'],
};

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
  /** Its name in the workbook. */
  name: string;
  /** What its rows are; null when no records are taken from it. */
  kind: BookKind | null;
  /** The row of its headings, zero-based; null for a sheet that explains the others. */
  header: number | null;
  /** What each column with a heading of the workbook holds, by letter; null when it has no place yet. */
  columns: Readonly<Record<string, string | null>>;
  /** Whether its headings tell which sheet it is, without its name. */
  isTold: boolean;
  /** Why no records are taken from it; null when they are. */
  reason: BookFinding | null;
}

const keyOf = normalizeName;

interface Known {
  /** The name of the sheet in the workbook. */
  name: string;
  kind: BookKind | null;
  /** The field under each heading, or null for one without a place. */
  headings: ReadonlyMap<string, string | null>;
  /** How many headings the sheet has had from the start: one from before has none that were added since. */
  size: number;
}
function sheetWith(kind: BookKind, fields: readonly BookField[]): Known {
  const later = laterColumnsOf(kind);
  return {
    name: BOOK_KIND_SPECS[kind].plural,
    kind,
    headings: new Map([
      ...later.map(({ label }) => [keyOf(label), null] as const),
      ...fields.map((field) => [keyOf(entryHeading(kind, field)), field.key] as const),
    ]),
    size:
      later.length +
      fields.filter(({ added }) => added !== true).length -
      (SECOND_WAY[kind]?.length ?? 0),
  };
}
/**
 * The sheets of a kind. The entry workbook has one with the names of the clients alone, and the
 * workbook of investor relations one with all it knows of them: each is known by its own headings.
 */
function sheetsOfKind(kind: BookKind): Known[] {
  const [own, all] = [readFieldsOf(kind), bookFieldsOf(kind)];
  return (own.length < all.length ? [own, all] : [all]).map((fields) => sheetWith(kind, fields));
}
function laterSheet({ name, columns }: LaterSheet): Known {
  return {
    name,
    kind: null,
    headings: new Map(columns.map(({ label }) => [keyOf(label), null])),
    size: columns.length,
  };
}
const KNOWN: ReadonlyMap<string, readonly Known[]> = new Map<string, readonly Known[]>([
  ...BOOK_KIND_ORDER.map(
    (kind) => [keyOf(BOOK_KIND_SPECS[kind].plural), sheetsOfKind(kind)] as const,
  ),
  ...laterSheets().map((sheet) => [keyOf(sheet.name), [laterSheet(sheet)]] as const),
]);

/** What the rows of the workbook's sheet of this name are; null when it has none. */
export const entryKindOf = (name: string): BookKind | null =>
  KNOWN.get(keyOf(name))?.[0]?.kind ?? null;

/** How far down the headings can stand: a line over them is all the workbook has. */
const ROWS_TO_LOOK_AT = 5;
/** The least part of a row that must be headings of the workbook, and, in a file that is not known to be the workbook, of its headings that must be there. */
const MOST = 0.6;
/**
 * A row tells which sheet it heads, whatever the sheet is called and whatever else is on it, when it
 * has nearly all of the sheet's headings and this many; or when it has all of them and nothing else.
 * A workbook given out earlier can lack a heading that a kind has now.
 */
const TELLING = 4;
const NEARLY_ALL = 0.8;

function sheetBy(
  grid: BookGrid,
  { name, kind, headings, size }: Known,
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
    const isTold =
      seen.size >= Math.max(TELLING, size * NEARLY_ALL) ||
      (seen.size === size && seen.size === filled);
    const enough = isWorkbook ? 1 : size * MOST;
    if (!isTold && (seen.size < enough || seen.size < filled * MOST)) continue;
    return {
      name,
      kind,
      header,
      columns,
      isTold,
      reason: kind === null ? notKept(name, grid, header) : null,
    };
  }
  return null;
}

/** Why a sheet with no kind is left out, with what it holds. */
function notKept(name: string, { rows }: BookGrid, header: number): BookFinding {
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

/** Told by the name of its sheet alone: a list of who is away has a name, a reason and two days too. */
const TOLD_BY_NAME: BookKind = 'restricted_name';

/** Of the sheets a grid can be, the one with more of its headings here; null when it can be none. */
function fullest(sheets: readonly EntrySheet[]): EntrySheet | null {
  const held = ({ columns }: EntrySheet): number => Object.keys(columns).length;
  return sheets.reduce<EntrySheet | null>(
    (best, sheet) => (best === null || held(sheet) > held(best) ? sheet : best),
    null,
  );
}

/**
 * The sheet of the workbook that these headings tell, whatever this one is called; null when they
 * tell none.
 */
export const entryByHeadings = (grid: BookGrid): EntrySheet | null =>
  fullest(
    [...KNOWN.values()].flat().flatMap((known) => {
      const sheet = known.kind === TOLD_BY_NAME ? null : sheetBy(grid, known, false);
      return sheet?.isTold === true ? [sheet] : [];
    }),
  );

/** The sheets of a file that are the entry workbook's. A file of a team's own has none. */
export function entrySheetsOf(grids: readonly BookGrid[]): ReadonlyMap<BookGrid, EntrySheet> {
  const names = new Set(grids.map(({ name }) => keyOf(name)));
  const isWorkbook = ENTRY_EXPLAINS.filter((name) => names.has(keyOf(name))).length >= 2;
  const found = new Map<BookGrid, EntrySheet>();
  for (const grid of grids) {
    const name = keyOf(grid.name);
    const explains = isWorkbook ? ENTRY_EXPLAINS.find((one) => keyOf(one) === name) : undefined;
    if (explains !== undefined) {
      const reason = say('no_records', 'note', 'It explains the workbook and holds no records.');
      const none = { kind: null, header: null, columns: {}, isTold: false };
      found.set(grid, { name: explains, ...none, reason });
      continue;
    }
    const known = KNOWN.get(name) ?? [];
    const sheet = fullest(known.flatMap((one) => sheetBy(grid, one, isWorkbook) ?? []));
    if (sheet !== null) found.set(grid, sheet);
  }
  return found;
}
