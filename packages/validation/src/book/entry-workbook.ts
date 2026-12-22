import type { BookFinding, BookKind } from '@pb/contracts';
import { columnLetters } from '@pb/xlsx';
import { BOOK_KIND_ORDER, BOOK_KIND_SPECS } from './kinds.js';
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

/**
 * Fields a kind got after the workbook was first given out: a sheet from before has none of them.
 * They tell it as well as any other, and none of them is missed (decision 0041, D33).
 */
export const CAME_LATER: Readonly<Partial<Record<BookKind, readonly string[]>>> = {
  fund: ['nextRaise', 'investedShare', 'investedAsOf', 'decidedBy', 'wantedToSee'],
  deal: [
    'answerBy',
    'expectedClose',
    'nextStep',
    'owner',
    'parkedUntil',
    'strategy',
    'roundSize',
    'offeredAmount',
    'offeredFee',
    'offeredCarry',
    'offeredCostShare',
    'termsFrom',
    'previousFund',
    'outcome',
    'decidedOn',
    'passReason',
    'askedAmount',
    'receivedAmount',
  ],
};

const EXPLAINS = ['Read me', 'Field guide', 'Lists'];
/** Columns of the workbook given out on 2026-12-22 that no kind has a field for yet. */
const LATER_COLUMNS: Readonly<Partial<Record<BookKind, readonly string[]>>> = {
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
const INVESTMENT = 'Investment number|Company|Vehicle';
/** Its sheets that no kind stands for yet, with their headings. */
const LATER_SHEETS: Readonly<Record<string, string>> = {
  'Base cases': `${INVESTMENT}|Case date|Planned exit|Exit multiple|Gross multiple|Gross IRR|Currency|Note`,
  'Base case years': `${INVESTMENT}|Case date|Period end|Revenue, last twelve months|EBITDA, last twelve months|Net debt|Currency`,
  'Commitment plan': 'Vehicle|Year|Planned commitments|Currency',
  'Exchange rates': 'Date|Currency|US dollars for one unit|Note',
  Securities: `${INVESTMENT}|Class|Type|Terms from|Shares held|Cost|Cost per share|Issue price|Rank in a sale|Liquidation preference|Preference on|Participation|Participation cap|Dividend or interest rate|Cumulative|Dividend form|Compounding|Accrues from|Convertible|Conversion price|Conversion ratio|Accrued on conversion|Anti-dilution|Exercise price|Expiry|Maturity|Votes per share|Shares outstanding|Currency|Note`,
  'Security rights': `${INVESTMENT}|Class|Right|Summary|Changes who is paid what|Note`,
};
export const NOT_KEPT_YET = 'this portal does not keep it yet';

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
  /** How many headings the sheet has had from the start. */
  size: number;
}
function sheetOfKind(kind: BookKind): Known {
  const later = LATER_COLUMNS[kind] ?? [];
  const { plural, fields } = BOOK_KIND_SPECS[kind];
  return {
    name: plural,
    kind,
    headings: new Map([
      ...later.map((heading) => [keyOf(heading), null] as const),
      ...fields.map((field) => [keyOf(entryHeading(kind, field)), field.key] as const),
    ]),
    size:
      later.length +
      fields.length -
      (SECOND_WAY[kind]?.length ?? 0) -
      (CAME_LATER[kind]?.length ?? 0),
  };
}
function laterSheet([name, line]: [string, string]): Known {
  const headings = line.split('|');
  return {
    name,
    kind: null,
    headings: new Map(headings.map((one) => [keyOf(one), null])),
    size: headings.length,
  };
}
const KNOWN: ReadonlyMap<string, Known> = new Map(
  [...BOOK_KIND_ORDER.map(sheetOfKind), ...Object.entries(LATER_SHEETS).map(laterSheet)].map(
    (known) => [keyOf(known.name), known],
  ),
);

/** What the rows of the workbook's sheet of this name are; null when it has none. */
export const entryKindOf = (name: string): BookKind | null => KNOWN.get(keyOf(name))?.kind ?? null;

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

/**
 * The sheet of the workbook that these headings tell, whatever this one is called; null when they
 * tell none. Of two, the one with more of its headings here.
 */
export function entryByHeadings(grid: BookGrid): EntrySheet | null {
  const told = [...KNOWN.values()].flatMap((known) => {
    const sheet = sheetBy(grid, known, false);
    return sheet?.isTold === true ? [sheet] : [];
  });
  const held = ({ columns }: EntrySheet): number => Object.keys(columns).length;
  return told.reduce<EntrySheet | null>(
    (best, sheet) => (best === null || held(sheet) > held(best) ? sheet : best),
    null,
  );
}

/** The sheets of a file that are the entry workbook's. A file of a team's own has none. */
export function entrySheetsOf(grids: readonly BookGrid[]): ReadonlyMap<BookGrid, EntrySheet> {
  const names = new Set(grids.map(({ name }) => keyOf(name)));
  const isWorkbook = EXPLAINS.filter((name) => names.has(keyOf(name))).length >= 2;
  const found = new Map<BookGrid, EntrySheet>();
  for (const grid of grids) {
    const name = keyOf(grid.name);
    const explains = isWorkbook ? EXPLAINS.find((one) => keyOf(one) === name) : undefined;
    if (explains !== undefined) {
      const reason = say('no_records', 'note', 'It explains the workbook and holds no records.');
      const none = { kind: null, header: null, columns: {}, isTold: false };
      found.set(grid, { name: explains, ...none, reason });
      continue;
    }
    const known = KNOWN.get(name);
    const sheet = known === undefined ? null : sheetBy(grid, known, isWorkbook);
    if (sheet !== null) found.set(grid, sheet);
  }
  return found;
}
