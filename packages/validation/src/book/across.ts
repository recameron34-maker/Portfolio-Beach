import type { BookFinding, BookParty } from '@pb/contracts';
import { columnLetters } from '@pb/xlsx';
import { isCompanyLike, isFundLike, isVehicleLike } from './contents.js';
import { fieldsOfInvestment, knownHeading, readHeading } from './headings.js';
import type { BookCell, BookGrid } from './reading.js';
import { isTotalName } from './rows.js';
import { listed, say } from './say.js';
import { numberParts } from './values.js';

/*
 * A sheet on its side: a column for each investment, and a row for each thing known of it. One
 * line of names over the figures can be read. Whatever else is made of such a sheet gives the
 * figures of one investment to the name or the day of another, or takes "Cost" for a company, so
 * it is known for what it is, and the words say how to turn it.
 */

/** A row that names an investment, or its vehicle, over each column of figures. */
export interface NamesAcross {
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

/**
 * The rows of names over the columns of figures of a sheet, or of a part of one. Words without the
 * form of a name are some only where nothing else can be made of the sheet (`isElseUnread`).
 */
export function namesAcross(
  { rows: all }: BookGrid,
  { top, end }: { top: number; end: number },
  isElseUnread = false,
): NamesAcross[] {
  const rows = withoutPage(all.slice(top, Math.min(end, top + ROWS_LOOKED_AT)));
  const found = columnsOfFigures(rows);
  if (found === null) return [];
  const { label, columns, last } = found;
  return rows.slice(0, last + 1).flatMap((row) => {
    const names = columns.flatMap((column) => {
      const cell = row[column];
      return isWord(cell) && !isTotalName(cell.text) ? [{ column, name: cell.text.trim() }] : [];
    });
    if (names.length < 2) return [];
    const headings = names.map(({ name }) => readHeading(name));
    if (headings.some((one) => one.period !== null || knownHeading(one) !== null)) return [];
    const own = row[label];
    const word = isWord(own) ? own.text : '';
    const fields = word === '' ? [] : fieldsOfInvestment(readHeading(word));
    // "Fund" can be over our own vehicles and over the funds they are in.
    const parties = fields.flatMap((field) => field.party ?? []);
    const party = parties.find((one) => one !== 'vehicle') ?? parties[0] ?? null;
    if (party === null && (fields.length > 0 || isParty(word))) return [];
    const texts = new Set(names.map(({ name }) => name));
    const isOfNames =
      party !== null || (texts.size > 1 && (isElseUnread ? word === '' : [...texts].some(isParty)));
    return isOfNames ? [{ names, party }] : [];
  });
}

const letters = (name: string): string => name.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');

/** Whether the names a reading gives its figures are the ones of the only such row. */
export function areTheirs(across: readonly NamesAcross[], used: readonly string[]): boolean {
  const [only, another] = across;
  if (only === undefined || another !== undefined || only.party === 'vehicle') return false;
  const names = only.names.map(({ name }) => letters(name));
  return used.length > 0 && used.every((one) => names.some((name) => name.includes(letters(one))));
}

/** What is said of a sheet on its side. */
export function onItsSide(across: readonly NamesAcross[]): BookFinding {
  const { names, party } = across.find((one) => one.party !== 'vehicle') ??
    across[0] ?? { names: [], party: null };
  const more = names.length - NAMES_SAID;
  const said = names
    .slice(0, more > 1 ? NAMES_SAID : names.length)
    .map(({ column, name }) => `${columnLetters(column)} "${name}"`);
  const which = listed(more > 1 ? [...said, `${more} more`] : said);
  const of = party === 'vehicle' || party === 'fund' ? party : 'investment';
  return say(
    'on_its_side',
    'warning',
    `It has a column for each ${of} (${which}), and is not read yet: this portal takes one row for each investment. In Excel, copy the table, paste it with Paste Special and Transpose on a new sheet, and load the file again.`,
  );
}
