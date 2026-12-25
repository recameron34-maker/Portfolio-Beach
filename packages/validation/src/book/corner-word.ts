import type { BookFinding } from '@pb/contracts';
import { blocksAt, levelsOf } from './across-blocks.js';
import type { Blocks } from './across-blocks.js';
import { isClientLike } from './client-names.js';
import { contentsOf, isOurs, isSponsorsFund, mostAre } from './contents.js';
import type { Contents } from './contents.js';
import { knownHeading, namesFigure, readHeading } from './headings.js';
import type { Heading } from './headings.js';
import { formOf } from './names-by-form.js';
import type { FileNames } from './names.js';
import type { Recognition } from './recognize.js';
import { listed, say } from './say.js';
import type { GridTable, TableColumn } from './table.js';
import type { TermLists } from './terms.js';
import { CALLED, couldBeNames, PARTIES, partiesUnder, partyUnder } from './whose.js';
import type { Party } from './whose.js';
import { notRead } from './wide.js';

/*
 * The word in the corner of a table with names across the top (decision 0041, D51). It stands over
 * the first column, and as often says what the names beside it are: "Vehicle" over a list of
 * companies, with our vehicles across. The names tell: where the ones across are what the word
 * says and those under it are not, it is no heading of the rows, which go by their own names then.
 */

/** Whose some names are beyond doubt: the file lists them, or only they are called so. */
function surelyOf(names: ReadonlySet<string>, file: FileNames): Party | null {
  const listed = PARTIES.find((party) => mostAre(names, (name) => file.has(party, name)));
  if (listed !== undefined) return listed;
  if (mostAre(names, isOurs)) return 'vehicle';
  return mostAre(names, isClientLike) ? 'client' : null;
}

/** Whose some names are by the file or by their form, or null where neither tells. */
const likelyOf = (names: ReadonlySet<string>, file: FileNames): Party | null =>
  surelyOf(names, file) ?? formOf(names);

export interface InTheCorner {
  column: TableColumn;
  /** What stands under it. */
  cells: Contents | undefined;
  /** The names beside it. */
  across: readonly string[];
  /** Whose names a person says the rows are. */
  told: Party | null;
}
/** The word in the corner, told apart: what the rows go by, and what the names across are called. */
export interface Corner {
  column: TableColumn;
  /** The heading of the rows, with nothing in it where they have none. */
  rows: Heading;
  names: string;
  /** The word is of the names alone. */
  isWhole: boolean;
  /** What the rows are is only known by what stands beside them. */
  isGuess: boolean;
}

const textsOf = (cells: Contents | undefined): ReadonlySet<string> => cells?.texts ?? new Set();
/** Whether some cells can be names: they are no days and no figures. */
const areNames = (cells: Contents | undefined): boolean =>
  cells !== undefined &&
  cells.filled > 0 &&
  Math.max(cells.numbers, cells.dates) * 2 <= cells.filled;

/** Whether a column says what the figures beside it are: "Cost", "Fair value". Such a sheet lies on its side. */
const areLabels = (texts: ReadonlySet<string>): boolean =>
  mostAre(texts, (text) => {
    const heading = readHeading(text);
    return knownHeading(heading) !== null || namesFigure(heading);
  });

/** Whether a word in the corner is over the names across, and not over its own column. */
function isOfNamesAcross(
  { column: { heading }, cells, across, told }: InTheCorner,
  file: FileNames,
): boolean {
  const could = partiesUnder(heading);
  const rows = textsOf(cells);
  // "Name" can be over anybody's, and says nothing.
  if (could.length === 0 || could.length > 2) return false;
  if (told !== null) return !could.includes(told);
  // No day is a company or a fund, so over days it is of the names beside it.
  if (cells !== undefined && cells.dates > 1 && cells.dates * 2 > cells.filled) return true;
  const sure = surelyOf(rows, file);
  const ofRows = sure ?? formOf(rows);
  if (ofRows !== null && could.includes(ofRows)) return false;
  const ofNames = likelyOf(new Set(across), file);
  if (ofNames === null) return sure !== null;
  if (!could.includes(ofNames)) return false;
  // "Fund" is over the funds of sponsors as often as over vehicles of ours.
  return ofRows !== null || could.length === 1 || ![...rows].some(isSponsorsFund);
}

const ARROWS = /[\u2190-\u2193\u25b2-\u25c4]/g;
const ACROSS = /[\u2190\u2192\u25b6\u25ba\u25c0\u25c4]/;
/** What parts the two: "Company / Vehicle", "Investment by vehicle", "Vehicle \u2192 Company \u2193". */
const BETWEEN = /[\\/|]|\b(?:by|vs|x|and)\b/i;
/** The two words of a corner that has one for each side: "Company / Vehicle". The rows' is the first. */
function twoWords({ column, cells, across }: InTheCorner, file: FileNames): Corner | null {
  const { heading } = column;
  if (partiesUnder(heading).length > 0 || knownHeading(heading) !== null) return null;
  const words = heading.text.replaceAll(ARROWS, (arrow) => `${arrow}|`).split(BETWEEN);
  const [one, two, more] = words.map((word) => word.trim()).filter((word) => word !== '');
  if (one === undefined || two === undefined || more !== undefined) return null;
  const wordOf = (word: string): Heading => readHeading(word.replaceAll(ARROWS, '').trim());
  const [first, second] = [wordOf(one), wordOf(two)];
  const [ofFirst, ofSecond] = [partiesUnder(first), partiesUnder(second)];
  if (ofFirst.length === 0 || ofSecond.length === 0) return null;
  const fits = (names: Party | null, party: readonly Party[], other: readonly Party[]): boolean =>
    names !== null && party.includes(names) && !other.includes(names);
  const isTurned =
    ACROSS.test(one) ||
    fits(likelyOf(new Set(across), file), ofFirst, ofSecond) ||
    fits(likelyOf(textsOf(cells), file), ofSecond, ofFirst);
  const [ofRows, ofNames] = isTurned ? [second, first] : [first, second];
  return { column, rows: ofRows, names: ofNames.text, isWhole: false, isGuess: false };
}

/** What the word in the corner says of the names across, or null where it is a heading like any other. */
export function wordOfNames(corner: InTheCorner, file: FileNames): Corner | null {
  const { column, cells, across } = corner;
  if (areLabels(textsOf(cells))) return null;
  if (!isOfNamesAcross(corner, file)) return twoWords(corner, file);
  const { text } = column.heading;
  const known = areNames(cells) ? likelyOf(textsOf(cells), file) : null;
  // Beside companies, funds or clients stand the vehicles that hold them.
  const isOfVehicles =
    areNames(cells) && partyUnder(column.heading, new Set(across), file) !== 'vehicle';
  const party = known ?? (isOfVehicles ? 'vehicle' : null);
  const rows = party === null ? readHeading('') : { ...readHeading(CALLED[party].heading), text };
  const isGuess = party !== null && surelyOf(textsOf(cells), file) !== party;
  return { column, rows, names: text, isWhole: true, isGuess };
}

/** What is said of a word in the corner that is no heading of its column. */
export function sayInTheCorner(corner: Corner | null): BookFinding[] {
  if (corner?.isWhole !== true) return [];
  const { heading, letter, cell } = corner.column;
  const said = `"${heading.text}" says what the names beside it are, and not what is in column ${letter}.`;
  return [say('corner_word', 'note', said, null, cell)];
}

/** The first column of a table with several columns under each name, with the word in its corner. */
export function cornerOf({ shared, names, called }: Blocks): TableColumn | null {
  const [column] = shared.keys();
  if (column === undefined || called.length > 0) return null;
  return names.every(({ at }) => at.column >= column.index) ? column : null;
}

/**
 * The question where a word in the corner could be over its own column as well as over the names
 * beside it: "Vehicle" over "Cedar", with "SB One" and "SB Two" across.
 */
export function openCorner(
  table: GridTable,
  lists: TermLists,
  file: FileNames,
): Recognition | null {
  if (table.headerTop === table.header) return null;
  for (const level of levelsOf(table)) {
    const blocks = blocksAt(table, level);
    const corner = blocks === null ? null : cornerOf(blocks);
    if (blocks === null || corner === null) continue;
    const across = blocks.names.map(({ name }) => name);
    const rows = contentsOf(table).get(corner.index)?.texts ?? new Set<string>();
    const isKnown = [rows, new Set(across)].some((names) => surelyOf(names, file) !== null);
    const [party, , more] = partiesUnder(corner.heading);
    if (isKnown || party === undefined || more !== undefined) continue;
    if (!couldBeNames(across, lists)) continue;
    const shown = across.map((name) => `"${name}"`);
    const names = listed(shown.length > 3 ? [...shown.slice(0, 2), 'others'] : shown);
    const { heading, letter, cell } = corner;
    return notRead(
      table,
      null,
      say(
        'corner_word',
        'warning',
        `"${heading.text}" can be over column ${letter} or over the names beside it, ${names}, and nothing says which, so nothing on this sheet is read. Say that it holds "Holdings", and that column ${letter} is the company or the vehicle.`,
        null,
        cell,
      ),
    );
  }
  return null;
}
