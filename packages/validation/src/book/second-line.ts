import type { BookParty } from '@pb/contracts';
import { isCheck, isSum } from './across-parts.js';
import { isDay } from './contents.js';
import { currencyNamed } from './currencies.js';
import {
  describesRow,
  fieldsOfHeading,
  isOtherDay,
  knownHeading,
  namesFigure,
  readHeading,
} from './headings.js';
import type { Heading } from './headings.js';
import { saysHowFar } from './in-pipeline.js';
import { BOOK_KIND_ORDER, bookField } from './kinds.js';
import { FileNames } from './names.js';
import type { BookCell, BookGrid } from './reading.js';
import { mergedRanges, plainTable } from './table.js';
import type { GridTable } from './table.js';
import { numberParts } from './values.js';
import { canBeName, partyOfNames } from './whose.js';

/*
 * A line of words under the names across a table, or over them (decision 0041, D51): the currency
 * of each company, the sponsor, the vintage of each fund. It says something of every name, and is
 * not the row of the headings even where it begins with a word that is one: the figures would be
 * the sponsors'. Which of the lines has the names is told by what each is of. A company goes
 * before its fund, a fund before the client, that before the vehicle, and the sponsor comes last.
 */

/** Whom the columns can be of, the last one first. */
const ORDER: readonly BookParty[] = ['sponsor', 'vehicle', 'client', 'fund', 'company'];
const COMPANY = ORDER.length;
/** How many of the lines around the headings are looked at. */
const LINES = 5;
/** How many rows under them are looked at for what they are of. */
const ROWS = 40;

/** A row of words: what stands first, and what stands over or under the columns of figures. */
interface Line {
  row: number;
  /** The column of its first word; null where nothing stands before the others. */
  first: number | null;
  heading: Heading;
  words: ReadonlyMap<number, string>;
}

const textOf = (cell: BookCell | undefined): string => cell?.text.trim() ?? '';
const isFilled = (cell: BookCell | undefined): boolean =>
  cell !== undefined && cell.kind !== 'empty';
const isYear = (text: string): boolean => /^(?:19|20)\d{2}$/.test(text);

/** Whether a heading is over years that are none of the figures: "Vintage". */
export const isOverVintages = (heading: Heading): boolean =>
  fieldsOfHeading('commitment', heading).some(
    ({ field, strength }) => field === 'vintage' && strength === 'strong',
  );

/** Whether a heading gives what only an investment has: its sponsor, its sector, its vintage. */
export const isOfInvestments = (heading: Heading): boolean =>
  isOverVintages(heading) ||
  partiesOf(heading).includes('sponsor') ||
  fieldsOfHeading('holding', heading).some(
    ({ field, strength }) => field === 'sector' && strength === 'strong',
  );

/** Whether a heading only describes the names, as a sponsor and a strategy do: a status says what is not made yet. */
export const isOfEach = (heading: Heading): boolean =>
  isOfInvestments(heading) || (isOverTerms(heading) && !saysHowFar(heading));

/** Whether a heading is over those who can hold one company beside each other: vehicles and clients. */
export const isOfAHolder = (heading: Heading): boolean =>
  partiesOf(heading).some((party) => party === 'vehicle' || party === 'client');

/** Whose names a heading is over. "Programme" is over vehicles as well, and "Name" over anybody's. */
function partiesOf(heading: Heading): BookParty[] {
  const all = BOOK_KIND_ORDER.flatMap((kind) =>
    fieldsOfHeading(kind, heading).flatMap(({ field, strength }) => {
      const party = bookField(kind, field ?? '')?.party;
      return party === undefined ? [] : [{ party, strength }];
    }),
  );
  const strong = all.filter(({ strength }) => strength === 'strong');
  const parties = [...new Set((strong.length > 0 ? strong : all).map(({ party }) => party))];
  return strong.length > 0 || parties.length < 3 ? parties : [];
}

/** Whether a heading is over the days of the rows: "Quarter end", "As of", "Date". */
const isOverDays = (heading: Heading): boolean =>
  !isOtherDay(heading) &&
  BOOK_KIND_ORDER.some((kind) =>
    fieldsOfHeading(kind, heading).some(({ field }) =>
      ['date', 'quarter_end'].includes(bookField(kind, field ?? '')?.type ?? ''),
    ),
  );

/** Whether a heading is over words of a list: "Status", "Decision", "Sector". */
const isOverTerms = (heading: Heading): boolean =>
  BOOK_KIND_ORDER.some((kind) =>
    fieldsOfHeading(kind, heading).some(
      ({ field }) => bookField(kind, field ?? '')?.type === 'term',
    ),
  );

/**
 * How near a line with some heading is to be the one the columns go by: 0 for what is no name, as
 * a currency and a sector are. Null where the heading says nothing of the names.
 */
function rankOf(heading: Heading): number | null {
  const parties = partiesOf(heading);
  if (parties.length > 0) return Math.max(...parties.map((party) => ORDER.indexOf(party))) + 1;
  if (isOverDays(heading)) return null;
  return describesRow(heading) || isOverTerms(heading) ? 0 : null;
}

/** The names by their form, where the word before them says nothing of them. */
function rankByForm(names: readonly string[]): number {
  const party = partyOfNames(names, new FileNames());
  return party === null ? COMPANY : ORDER.indexOf(party) + 1;
}

/** A row as a line of words, from a column on; null where it holds a figure or a heading of several. */
function lineAt({ rows }: BookGrid, row: number, from: number): Line | null {
  const cells = rows[row] ?? [];
  const label = cells[from];
  if (cells.slice(0, from).some(isFilled) || (isFilled(label) && label?.kind !== 'text'))
    return null;
  const heading = readHeading(textOf(label));
  const canBeYears = isOverVintages(heading);
  const words = new Map<number, string>();
  for (let column = from + 1; column < cells.length; column += 1) {
    const cell = cells[column];
    if (!isFilled(cell)) continue;
    const text = textOf(cell);
    if (!(canBeYears && isYear(text)) && (cell?.kind !== 'text' || numberParts(text) !== null))
      return null;
    words.set(column, text);
  }
  return words.size < 2 ? null : { row, first: isFilled(label) ? from : null, heading, words };
}

/**
 * Whether what stands behind the first word of a line are no headings themselves. A word of a list
 * can be one by chance, as "Growth" is behind "Strategy" and "Closed" behind "Status".
 */
function areValues({ first, heading, words }: Line): boolean {
  const known = [...words.values()].filter(isHeading);
  const canBeOfList = first === null || rankOf(heading) === 0;
  return known.length === 0 || (canBeOfList && known.length * 2 <= words.size);
}

/** Whether a word is a heading for certain, and no unit alone. */
function isHeading(text: string): boolean {
  const heading = readHeading(text);
  return heading.core !== '' && knownHeading(heading) === 'certain';
}

/** The words of a line in the columns that every line has some in, without a total beside them. */
const wordsIn = ({ words }: Line, columns: ReadonlySet<number>): string[] =>
  [...words].flatMap(([column, text]) => (columns.has(column) ? [text] : []));

/** Whether the words of a line can be names, not all of them the same. */
function areNames(line: Line, columns: ReadonlySet<number>): boolean {
  const names = wordsIn(line, columns);
  return (
    names.length > 1 &&
    names.length * 2 > columns.size &&
    new Set(names).size > 1 &&
    names.every((name) => {
      const heading = readHeading(name);
      return heading.period === null && canBeName(heading);
    })
  );
}

/** What the rows under some lines begin with, and whether figures stand under the words of the lines. */
interface Under {
  days: number;
  figures: number;
  names: string[];
  hasFigures: boolean;
}
function under(
  { rows }: BookGrid,
  from: number,
  end: number,
  columns: ReadonlySet<number>,
  first: number,
): Under {
  const found: Under = { days: 0, figures: 0, names: [], hasFigures: false };
  let [numbers, filled] = [0, 0];
  for (let row = from; row < Math.min(end, from + ROWS); row += 1) {
    const cells = rows[row] ?? [];
    const own = [...columns].map((column) => cells[column]).filter(isFilled);
    const text = textOf(cells[first]);
    if (own.length === 0 || text === '') continue;
    filled += own.length;
    numbers += own.filter((cell) => numberParts(textOf(cell)) !== null).length;
    if (isDay(cells[first])) found.days += 1;
    else if (knownHeading(readHeading(text)) !== null) found.figures += 1;
    else found.names.push(text);
  }
  return { ...found, hasFigures: numbers > 0 && numbers * 2 >= filled };
}

/** Whether every word of a line is what its heading says: a currency, or a year. */
const areAsSaid = ({ heading, words }: Line): boolean =>
  [...words.values()].every((text) => currencyNamed(text) !== null) ||
  (isOverVintages(heading) && [...words.values()].every(isYear));

/**
 * Whether the rows under a line are not what its first word says: its word would be their
 * heading then, as "Client" is over clients whatever stands over it.
 */
function isOfTheNames(line: Line, names: Line, { days, figures, names: rows }: Under): boolean {
  if (days > figures + rows.length) return true;
  if (figures >= rows.length) return false;
  if (names.first !== null && (partiesOf(names.heading).length > 0 || namesFigure(names.heading)))
    return true;
  if (areAsSaid(line)) return true;
  const own = partiesOf(line.heading);
  const party = own.length === 0 ? null : partyOfNames(rows, new FileNames());
  return party !== null && !own.includes(party);
}

/** The line with the names among those around the headings of a table, and the others; null where there are none. */
interface Lines {
  names: Line;
  others: readonly Line[];
}
function linesAround(table: GridTable, before: GridTable | undefined): Lines | null {
  const { grid, header, end } = table;
  // The names can be the headings of the table before, whose rows would be the lines then.
  const top = before?.grid === grid ? Math.min(before.header, table.top) : table.top;
  const from = (grid.rows[header] ?? []).findIndex(isFilled);
  // A line that begins further in has its first word over the names of the rows, which is blank.
  const starts = [from, ...(table.columns[0] === undefined ? [] : [table.columns[0].index])];
  const first = Math.min(...starts.filter((column) => column >= 0));
  const own = lineAt(grid, header, first);
  if (own === null) return null;
  const lines = [own];
  for (const step of [-1, 1])
    for (let row = header + step; row >= top && row < end && lines.length < LINES; row += step) {
      const line = lineAt(grid, row, first);
      if (line === null) break;
      const isTied = [...line.words.keys()].filter((column) => own.words.has(column)).length > 1;
      if (!isTied || (step === 1 && rankOf(line.heading) === null)) break;
      lines.push(line);
    }
  if (lines.length < 2) return null;
  lines.sort((a, b) => a.row - b.row);
  const last = lines.at(-1) ?? own;
  // Beside the names a total can stand, or what is left to allocate, of which no line says anything.
  const columns = new Set(
    [...own.words.keys()].filter((column) => lines.every(({ words }) => words.has(column))),
  );
  const areTies = lines.every((line) =>
    areValues({ ...line, words: new Map([...line.words].filter(([at]) => columns.has(at))) }),
  );
  const rows = under(grid, last.row + 1, end, columns, first);
  if (columns.size < 2 || !areTies || !rows.hasFigures) return null;
  const ranked = lines.flatMap((line) => {
    const rank = rankOf(line.heading);
    const isOfRows = rank !== null && rank > 0 && rows.names.length > rows.days && line !== last;
    if (rank === null || isOfRows)
      return areNames(line, columns) ? [{ line, rank: rankByForm(wordsIn(line, columns)) }] : [];
    return rank === 0 || areNames(line, columns) ? [{ line, rank }] : [];
  });
  const [best] = [...ranked].sort((a, b) => b.rank - a.rank || a.line.row - b.line.row);
  if (best === undefined || best.rank === 0) return null;
  const others = lines.filter((line) => line !== best.line);
  // Words beside each other under one name part its figures: "Hard | Soft" under a vehicle.
  const isUnder = ({ words }: Line): boolean =>
    [...words.keys()].every((column) => best.line.words.has(column));
  const isSure = others.every(
    (line) => line.row < best.line.row || (isUnder(line) && isOfTheNames(line, best.line, rows)),
  );
  return isSure ? { names: best.line, others } : null;
}

/** Where the word stands that is said of each name, by the column of the name. */
type Said = ReadonlyMap<number, number>;

/**
 * What a line over the names says of each of them, or null where it is a title in several cells. A
 * vehicle runs on over the companies after it, up to the next one or to a total.
 */
function saidOver(
  grid: BookGrid,
  { first, heading, row, words }: Line,
  { words: names }: Line,
): Said | null {
  if (![...words.keys()].every((column) => names.has(column))) return null;
  const texts = [...words.values()];
  const each = new Map([...words.keys()].map((column) => [column, column] as const));
  if (texts.every((text) => currencyNamed(text) !== null)) return each;
  const party = partyOfNames(texts, new FileNames());
  // Words that nothing explains are no title either, where they begin over the names: "Core | Other".
  const isPlain = first === null && texts.every((text) => isWordAlone(readHeading(text)));
  if (rankOf(heading) === null && party !== 'vehicle' && !isPlain) return null;
  const merged = mergedRanges(grid).filter(({ top, bottom }) => top <= row && row <= bottom);
  let last: number | null = null;
  for (const [column, name] of [...names].sort(([a], [b]) => a - b)) {
    const own = merged.find(({ left, right }) => left <= column && column <= right);
    if (words.has(column)) last = column;
    else if (own !== undefined) last = words.has(own.left) ? own.left : null;
    else if (isSum(name) || isCheck(name) || (last !== null && mergedOver(merged, last)))
      last = null;
    if (last !== null) each.set(column, last);
  }
  return [...names].every(([column, name]) => each.has(column) || isSum(name) || isCheck(name))
    ? each
    : null;
}

/** Whether a word is no day, no unit and no figure, which a line over a table says of all of it. */
const isWordAlone = (heading: Heading): boolean =>
  heading.core !== '' &&
  heading.period === null &&
  heading.yearless === null &&
  heading.unit === null &&
  heading.currency === null &&
  !namesFigure(heading);

/** Whether the word in a column stands in a merged cell, which ends where it ends. */
const mergedOver = (merged: readonly { left: number; right: number }[], column: number): boolean =>
  merged.some(({ left, right }) => left === column && right > left);

/**
 * The tables of a sheet with the row of the names for their headings, where a line that says
 * something of each name was taken for it. Every such line is known from then on, and is neither
 * a row of the table nor a title.
 */
export function onTheirNames(tables: readonly GridTable[]): GridTable[] {
  const found: GridTable[] = [];
  for (const table of tables) {
    const before = found.at(-1);
    const lines = linesAround(table, before);
    if (lines === null) {
      found.push(table);
      continue;
    }
    const { names, others } = lines;
    const said = others.flatMap((line) => {
      const under = [...line.words.keys()].map((column) => [column, column] as const);
      const each = line.row > names.row ? new Map(under) : saidOver(table.grid, line, names);
      return each === null ? [] : [[line.row, each] as const];
    });
    // Nothing is said of the names, and the headings stand where they were found.
    if (said.length === 0 && names.row === table.header) {
      found.push(table);
      continue;
    }
    // The line stood under the headings of the table before, and its rows are that table's.
    const own = before?.grid === table.grid && before.header === names.row ? before : null;
    const whole = own ?? withHeadings(table, names.row);
    if (own !== null) found.pop();
    found.push({
      ...whole,
      end: Math.max(whole.end, table.end),
      saidOfNames: new Map(said),
    });
  }
  return found;
}

/** A table with one row for its headings, which are its own as they stand. */
function withHeadings(table: GridTable, row: number): GridTable {
  if (table.header === row && table.headerTop === row) return table;
  const { name, end, titleRows } = table;
  const plain = plainTable(table.grid, row);
  return { ...plain, name, top: Math.min(table.top, row), end, titleRows };
}
