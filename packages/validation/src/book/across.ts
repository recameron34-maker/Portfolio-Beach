import type { BookFinding, BookParty } from '@pb/contracts';
import { columnLetters } from '@pb/xlsx';
import { isCompanyLike, isFundLike, isVehicleLike } from './contents.js';
import { isUnitAlone } from './corner-units.js';
import { fieldsOfInvestment, knownHeading, readHeading } from './headings.js';
import type { BookCell, BookGrid } from './reading.js';
import { isTotalName } from './rows.js';
import { listed, say } from './say.js';
import { isSecurity } from './securities.js';
import { numberParts } from './values.js';
import { canBeName } from './whose.js';

/*
 * A sheet on its side: a column for each investment, and a row for each thing known of it. One
 * line of names over the figures is read as a row for each figure is. Whatever else was made of
 * such a sheet gave the figures of one investment to the name or the day of another, or took
 * "Cost" for a company, so it is known for what it is. It is turned where it is clear how
 * (`on-its-side.ts`), and else the words say how to turn it.
 */

/** A row that names an investment, or its vehicle, over each column of figures. */
export interface NamesAcross {
  /** Its row and the column of the words before it, zero-based. */
  row: number;
  label: number;
  names: readonly { column: number; name: string }[];
  /** What the word before them says they are of: "Company", "Vehicle". */
  party: BookParty | null;
}

/** Such a sheet has a row for each fact, and so its names near the top. */
const ROWS_LOOKED_AT = 60;
/** So many names are said; the rest are counted. */
const NAMES_SAID = 3;

const isWord = (cell: BookCell | undefined): cell is BookCell =>
  cell?.kind === 'text' && cell.text.trim() !== '' && numberParts(cell.text) === null;
const isAmount = (cell: BookCell | undefined): boolean =>
  cell?.kind === 'number' || (cell?.kind === 'text' && numberParts(cell.text) !== null);
const isParty = (name: string): boolean =>
  isCompanyLike(name) || isFundLike(name) || isVehicleLike(name);

/**
 * The rows of a sheet without those of a page of two blocks, on which a second label stands behind
 * the first one and its value: "Invested | 22,000,000 | Fair value | 37,300,000". What stands there
 * is said by the label before it, and is under no name.
 */
function withoutPage(rows: readonly (readonly BookCell[])[]): readonly (readonly BookCell[])[] {
  const known = new Map<number, number>();
  for (const row of rows) {
    const first = row.findIndex(({ kind }) => kind !== 'empty');
    row.forEach((cell, column) => {
      const isLabel = column > first && isWord(cell) && isAmount(row[column + 1]);
      if (isLabel && knownHeading(readHeading(cell.text)) !== null)
        known.set(column, (known.get(column) ?? 0) + 1);
    });
  }
  const labels = [...known].flatMap(([column, times]) => (times > 1 ? [column] : []));
  const isOfPage = (row: readonly BookCell[]): boolean =>
    labels.some((column) => isWord(row[column]) && (row[column + 1]?.kind ?? 'empty') !== 'empty');
  return rows.map((row) => (isOfPage(row) ? [] : row));
}

/**
 * The columns with amounts on the rows of a sheet that begin with the name of a figure: "Cost",
 * "Fair value". Null where most rows begin with something else, as those of a list do.
 */
function columnsOfFigures(
  rows: readonly (readonly BookCell[])[],
): { label: number; columns: number[]; last: number } | null {
  const columns = new Set<number>();
  let label = -1;
  let last = 0;
  let [facts, figures, others] = [0, 0, 0];
  rows.forEach((row, at) => {
    const first = row.findIndex(({ kind }) => kind !== 'empty');
    const cell = row[first];
    if (!isWord(cell) || !row.some(({ kind }, column) => column > first && kind !== 'empty'))
      return;
    if (knownHeading(readHeading(cell.text)) === null) {
      others += 1;
      return;
    }
    facts += 1;
    const amounts = row.flatMap((one, column) => (column > first && isAmount(one) ? [column] : []));
    if (amounts.length < 2 || (label !== -1 && first !== label)) return;
    label = first;
    figures += 1;
    last = at;
    for (const column of amounts) columns.add(column);
  });
  if (figures < 2 || facts < others) return null;
  return { label, columns: [...columns].sort((a, b) => a - b), last };
}

/** A row of words over the columns of figures, none of which is a heading or a day. */
interface WordsAcross extends NamesAcross {
  /** What stands before them. */
  word: string;
  /** No other row of more than one cell stands over it. */
  isFirst: boolean;
}

function wordsOver(
  { rows: all }: BookGrid,
  { top, end }: { top: number; end: number },
): WordsAcross[] {
  const rows = withoutPage(all.slice(top, Math.min(end, top + ROWS_LOOKED_AT)));
  const found = columnsOfFigures(rows);
  if (found === null) return [];
  const { label, columns, last } = found;
  const first = rows.findIndex((row) => row.filter(({ kind }) => kind !== 'empty').length > 1);
  return rows.slice(0, last + 1).flatMap((row, i) => {
    const names = columns.flatMap((column) => {
      const cell = row[column];
      return isWord(cell) && !isTotalName(cell.text) ? [{ column, name: cell.text.trim() }] : [];
    });
    if (names.length < 2) return [];
    const headings = names.map(({ name }) => readHeading(name));
    if (headings.some((one) => one.period !== null || knownHeading(one) !== null)) return [];
    const own = row[label];
    const word = isWord(own) ? own.text.trim() : '';
    const fields = word === '' ? [] : fieldsOfInvestment(readHeading(word));
    // "Fund" can be over our own vehicles and over the funds they are in.
    const parties = fields.flatMap((field) => field.party ?? []);
    const party = parties.find((one) => one !== 'vehicle') ?? parties[0] ?? null;
    if (party === null && (fields.length > 0 || isParty(word))) return [];
    return [{ row: top + i, label, names, party, word, isFirst: i === first }];
  });
}

const hasNoWord = ({ word }: WordsAcross): boolean => word === '' || isUnitAlone(readHeading(word));

/**
 * The rows of names over the columns of figures of a sheet, or of a part of one. Words without the
 * form of a name are some only where nothing else can be made of the sheet (`isElseUnread`), and
 * where they stand over all the rest or have no word or a unit before them.
 */
export function namesAcross(
  grid: BookGrid,
  range: { top: number; end: number },
  isElseUnread = false,
): NamesAcross[] {
  return wordsOver(grid, range).filter((one) => {
    if (one.party !== null) return true;
    const names = one.names.map(({ name }) => name);
    if (new Set(names).size < 2) return false;
    if (names.some(isParty)) return true;
    const canBeNames = names.every((name) => canBeName(readHeading(name)));
    return (
      isElseUnread &&
      (hasNoWord(one) || one.isFirst) &&
      (canBeNames || names.every((name) => isSecurity(name)))
    );
  });
}

/** Words over the columns of figures that name nobody: "Actual | Budget", "QTD | YTD". */
export const wordsAcross = (
  grid: BookGrid,
  range: { top: number; end: number },
): NamesAcross | null =>
  wordsOver(grid, range).find((one) => one.party === null && hasNoWord(one)) ?? null;

const letters = (name: string): string => name.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');

/** Whether the names a reading gives its figures are the ones of the only such row. */
export function areTheirs(across: readonly NamesAcross[], used: readonly string[]): boolean {
  const [only, another] = across;
  if (only === undefined || another !== undefined || only.party === 'vehicle') return false;
  const names = only.names.map(({ name }) => letters(name));
  return used.length > 0 && used.every((one) => names.some((name) => name.includes(letters(one))));
}

/** Whose a column is can be a vehicle only where no other name stands over it, and hardly a sponsor. */
const LAST: readonly (BookParty | null)[] = ['vehicle', 'sponsor'];
/** The row that says whose each column is. */
export const ofNames = (across: readonly NamesAcross[]): NamesAcross | undefined =>
  across.find(({ party }) => !LAST.includes(party)) ??
  LAST.flatMap((one) => across.find(({ party }) => party === one) ?? [])[0];

/** Some names with their columns, as a sentence gives them: the first ones, and how many more. */
export function whichNames(names: NamesAcross['names'], most: number): string {
  const more = names.length - most;
  const said = names
    .slice(0, more > 1 ? most : names.length)
    .map(({ column, name }) => `${columnLetters(column)} "${name}"`);
  return listed(more > 1 ? [...said, `${more} more`] : said);
}

/** What is said where the words over the figures of a sheet on its side are no names. */
export const ofNoNames = ({ names }: NamesAcross): BookFinding =>
  say(
    'not_recognized',
    'warning',
    `It has a row for each figure, and what stands over its columns (${whichNames(names, NAMES_SAID)}) is neither a name nor a day, so nothing on it is read.`,
  );

/** What is said of a sheet on its side that cannot be turned here. */
export function onItsSide(across: readonly NamesAcross[]): BookFinding {
  const { names, party } = ofNames(across) ?? { names: [], party: null };
  const which = whichNames(names, NAMES_SAID);
  const of = party === 'vehicle' || party === 'fund' ? party : 'investment';
  return say(
    'on_its_side',
    'warning',
    `It has a column for each ${of} (${which}), and is not read yet: this portal takes one row for each investment. In Excel, copy the table, paste it with Paste Special and Transpose on a new sheet, and load the file again.`,
  );
}
