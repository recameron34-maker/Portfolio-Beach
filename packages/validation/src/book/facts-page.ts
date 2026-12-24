import type { BookFinding, BookKind, BookParty, BookSheet } from '@pb/contracts';
import { cellReference } from '@pb/xlsx';
import { normalizeName } from '../linking.js';
import type { ReadByFigure } from './by-figure.js';
import {
  isCompanyLike,
  isDay,
  isFundLike,
  isNumber,
  isNumbered,
  isOurs,
  isProjectName,
} from './contents.js';
import { coversOf } from './covers.js';
import { currencyOfCell } from './currencies.js';
import { COUNTS_THEM } from './heading-words.js';
import { fieldsOfHeading, headingKey, knownHeading, namesFigure, readHeading } from './headings.js';
import type { Heading } from './headings.js';
import { BOOK_KIND_ORDER, BOOK_KIND_SPECS, bookField } from './kinds.js';
import { isLabel, pairInside } from './labels.js';
import { unmarked } from './measures.js';
import { wordsOfName } from './names.js';
import type { FileNames } from './names.js';
import { noAccount } from './no-account.js';
import { orChoose } from './no-place.js';
import { isPageOfOne, partyOfPage } from './page-of-party.js';
import { withPlanned } from './planned.js';
import { sampleOf } from './read-table.js';
import type { BookCell, BookGrid } from './reading.js';
import { recognize } from './recognize.js';
import type { ColumnUse, Recognition, SheetContext } from './recognize.js';
import { REASONS, columnsRead, isNote, rowText } from './rows.js';
import { say, spans } from './say.js';
import { IDENTITY } from './sections.js';
import { factsAround, titlesOf, trustOf } from './sheet-facts.js';
import type { NamedFact, SheetFacts } from './sheet-facts.js';
import type { GridTable, Place, TableColumn } from './table.js';
import { standsOverFigures } from './under-headings.js';

/*
 * One page about one thing (decision 0041, D51): a label on each row and its value beside it, in
 * one block or in several side by side. A label says what a heading says over a list, so the page
 * is turned into a table of one row and read like any other. Whose page it is often stands in its
 * title alone. Taken for a table, its first row was the headings, and each label became a name.
 */

/** A label of a page, without its colon, and what stands beside it. */
interface PageFact {
  label: string;
  /** Whether it is a label by itself, and not only by what stands beside it. */
  isLabel: boolean;
  at: Place;
  value: BookCell;
  valueAt: Place;
}

export interface FactsPage {
  /** Its part of the sheet, for what its titles and its notes say. No row of it is one of headings. */
  table: GridTable;
  /** Its labels as the columns of one row. */
  row: GridTable;
  /** Its rows without a fact, with the reason. */
  others: BookSheet['skipped'];
  /** What stands under it and is no part of it. */
  under: BookSheet['skipped'];
  /** A heading over its values says which time they are for, so it is an account: "Since inception". */
  isTimed: boolean;
  /** It is the column of the base case among others, with what is said of those. */
  otherCases?: BookFinding;
}

/** So many labels with a value make a page. Fewer stand over many a table. */
const FEWEST = 3;

const keysOf = (phrases: string): ReadonlySet<string> =>
  new Set(phrases.split('|').map(headingKey));
/** What stands over the labels and over their values, where they have headings. */
const OVER_LABELS = keysOf(
  'field|item|label|term|data point|metric|attribute|key|category|particulars|description|column|heading|topic|name|detail',
);
const OVER_VALUES = keysOf(
  'value|detail|details|description|answer|response|information|data|input|comment|comments|terms|summary|meaning|entry',
);
const NOTHING_BESIDE = 'Nothing stands beside it.';
const NO_LABEL = 'Nothing says what it is.';
const OVER_BOTH = 'It is the heading of the labels and their values.';
const UNDER_IT = 'It stands under the page, and no heading over it is one this portal knows.';

const isFilled = (cell: BookCell | undefined): cell is BookCell =>
  cell !== undefined && cell.kind !== 'empty';
const columnsWith = (row: readonly BookCell[]): number[] =>
  row.flatMap((cell, column) => (isFilled(cell) ? [column] : []));

/* ---- Where a page is ---- */

/** The column of some labels and the one of their values. */
interface Block {
  label: number;
  value: number;
}

/** Where labels stand beside their values on so many rows. */
function blocksOf({ rows }: BookGrid, fewest: number): Block[] {
  const seen = new Map<string, Block & { count: number }>();
  for (const row of rows) {
    const filled = columnsWith(row);
    for (let i = 0; i + 1 < filled.length; i += 1) {
      const [label = 0, value = 0] = [filled[i], filled[i + 1]];
      const cell = row[label];
      if (cell?.kind !== 'text' || !isLabel(cell.text)) continue;
      const key = `${label} ${value}`;
      const block = seen.get(key) ?? { label, value, count: 0 };
      seen.set(key, block);
      block.count += 1;
      // What stands beside a label is its value, whatever it says.
      i += 1;
    }
  }
  const kept: Block[] = [];
  for (const { label, value, count } of [...seen.values()].sort((a, b) => b.count - a.count))
    if (count >= fewest && kept.every((one) => value < one.label || one.value < label))
      kept.push({ label, value });
  return kept.sort((a, b) => a.label - b.label);
}

/** Words, and no figure or day: what a remark is, and a heading. */
const isWords = (cell: BookCell | undefined): cell is BookCell =>
  cell?.kind === 'text' && !isNumber(cell) && !isDay(cell);

/** A row that has its place on a page. */
interface PageRow {
  at: number;
  facts: PageFact[];
  /** Columns with words behind a value, that say more of it. */
  behind: number[];
  /** What on it is no fact, with the reason. */
  aside: { reason: string; text: string } | null;
}

/** What the cells of a row are on a page, or the columns of it that have no place on one. */
function readRow(
  row: readonly BookCell[],
  at: number,
  blocks: readonly Block[],
): PageRow | readonly number[] {
  const facts: PageFact[] = [];
  const left = new Set(columnsWith(row));
  let aside: PageRow['aside'] = null;
  for (const { label, value } of blocks) {
    const [name, said] = [row[label], row[value]];
    if (!isFilled(said) || (isFilled(name) && name.kind !== 'text')) continue;
    if (isFilled(name))
      facts.push({
        label: unmarked(name.text.trim(), ': '),
        isLabel: isLabel(name.text),
        at: { row: at, column: label },
        value: said,
        valueAt: { row: at, column: value },
      });
    else if (isWords(said)) aside = { reason: NO_LABEL, text: said.text.trim() };
    else continue;
    left.delete(label);
    left.delete(value);
  }
  const isBehind = (column: number): boolean =>
    blocks.some(({ value }) => value < column && isFilled(row[value]));
  const [behind, alone, odd]: [number[], BookCell[], number[]] = [[], [], []];
  for (const column of left) {
    const cell = row[column];
    const inside = cell?.kind === 'text' ? pairInside(cell.text) : null;
    const place = { row: at, column };
    if (inside !== null)
      facts.push({
        label: inside.label,
        isLabel: true,
        at: place,
        value: { text: inside.value, kind: 'text', percent: false },
        valueAt: place,
      });
    else if (!isWords(cell)) odd.push(column);
    else if (isBehind(column)) behind.push(column);
    else alone.push(cell);
  }
  // One word more can stand behind each value. Without a value, a second word is of another column.
  const isTooMuch = behind.length > blocks.length || (facts.length === 0 && alone.length > 1);
  if (odd.length > 0 || isTooMuch) return isTooMuch ? [...left] : odd;
  const [only] = alone;
  if (facts.length === 0 && only !== undefined) {
    const text = only.text.trim();
    aside = { reason: isNote(text) ? REASONS.note : NOTHING_BESIDE, text };
  }
  return { at, facts, behind, aside };
}

/* ---- Where a page ends ---- */

/** Whether two words are the headings of labels and of their values: "Field | Value". */
export const headsLabels = (label: string, value: string): boolean =>
  OVER_LABELS.has(headingKey(label)) && OVER_VALUES.has(headingKey(value));
/** Whether a row stands over the labels and their values. */
const isOverBoth = ([fact, another]: readonly PageFact[]): boolean =>
  fact !== undefined && another === undefined && headsLabels(fact.label, fact.value.text);

const isHeading = (cell: BookCell | undefined): boolean =>
  isWords(cell) && knownHeading(readHeading(cell.text)) === 'certain';

/** Whether a heading is over figures or days, which a cell shows by itself. */
function isOverFigures(text: string): boolean {
  const heading = readHeading(text);
  return namesFigure(heading) || BOOK_KIND_ORDER.some((kind) => isOverDays(kind, heading));
}
const isOverDays = (kind: BookKind, heading: Heading): boolean =>
  fieldsOfHeading(kind, heading).some(
    ({ field, strength }) => strength === 'strong' && bookField(kind, field ?? '')?.type === 'date',
  );

const isCurrency = (cell: BookCell | undefined): boolean =>
  cell?.kind === 'text' && currencyOfCell(cell.text) !== null;

/**
 * "Currency | Rate" with a currency and its rate on the row under it (D26). On a page about one
 * thing a currency stands beside that word: "Currency | EUR".
 */
function isOverRates({ rows }: BookGrid, { label, value, at, valueAt }: PageFact): boolean {
  const under = rows[at.row + 1] ?? [];
  return (
    isCurrency(under[at.column]) &&
    isNumber(under[valueAt.column]) &&
    !isCurrency(value) &&
    fieldsOfHeading('exchange_rate', readHeading(label)).some(({ field }) => field === 'currency')
  );
}

/**
 * Whether a row on a page is the headings of a table under it: what stands beside its first word
 * is what other columns are called, or its two words stand over names and their figures.
 */
function isOfHeadings(grid: BookGrid, { at, facts }: PageRow, blocks: readonly Block[]): boolean {
  const row = grid.rows[at] ?? [];
  const filled = columnsWith(row);
  if (!filled.every((column) => isWords(row[column]))) return false;
  if (facts[0] !== undefined && isOverRates(grid, facts[0])) return true;
  if (standsOverFigures(grid, at)) return true;
  const beside = filled.filter((column) => !blocks.some(({ label }) => label === column));
  const headings = beside.filter((column) => isHeading(row[column]));
  if (beside.length > 1) return headings.length * 2 > beside.length;
  const [fact] = facts;
  if (fact === undefined || headings.length === 0) return false;
  let [others, all] = [0, 0];
  for (const under of grid.rows.slice(at + 1)) {
    const [name, value] = [under[fact.at.column], under[fact.valueAt.column]];
    if (!isFilled(name) || !isFilled(value)) break;
    all += 1;
    const isShown = isOverFigures(fact.value.text)
      ? isNumber(value) || isDay(value)
      : isWords(value);
    if (isShown && !isLabel(name.text)) others += 1;
  }
  const isFirst = columnsWith(grid.rows[at - 1] ?? []).length < 2;
  // "Type | Fund" is a fact like any other. Over names alone two headings begin a part of the sheet.
  return isOverFigures(fact.value.text)
    ? others * 2 > all
    : isFirst && isHeading(row[fact.at.column]) && others > 1 && others === all;
}

/** The rows of a page from its first fact, and whether nothing else stands under them. */
function rowsOfPage(
  grid: BookGrid,
  blocks: readonly Block[],
): { kept: PageRow[]; isAlone: boolean } | null {
  const kept: PageRow[] = [];
  for (const [at, row] of grid.rows.entries()) {
    const filled = columnsWith(row).length;
    if (filled === 0) continue;
    const read = readRow(row, at, blocks);
    const isOdd = !('facts' in read);
    if (kept.length === 0 && (isOdd || read.facts.length === 0)) {
      // A table stands over it, and what is under that is no page of its own.
      if (filled > 2) return null;
      continue;
    }
    if (isOdd) {
      // The headings over such a row have words in the same columns.
      let last = kept.at(-1);
      for (let over = at - 1; last?.at === over; over -= 1) {
        if (!last.behind.some((column) => read.includes(column))) break;
        kept.pop();
        last = kept.at(-1);
      }
      return { kept, isAlone: false };
    }
    if (!isOverBoth(read.facts) && isOfHeadings(grid, read, blocks))
      return { kept, isAlone: false };
    kept.push(read);
  }
  return { kept, isAlone: true };
}

/** Whether a heading over the values of a page says of which day they are, or how long they run. */
function isTimed({ rows }: BookGrid, end: number, blocks: readonly Block[]): boolean {
  const saysTime = (cell: BookCell): boolean => {
    const heading = readHeading(cell.text);
    return cell.kind === 'date' || heading.period !== null || coversOf(heading)?.isSure === true;
  };
  return blocks.some(({ label, value }) => {
    const over = rows.slice(0, end).find((row) => isFilled(row[value])) ?? [];
    const [name, said] = [over[label], over[value]];
    if (!isFilled(said) || !saysTime(said)) return false;
    // "USD in thousands | LTM Q3 2026" is a row of headings, and "As of | September 30, 2026" a fact.
    return !isFilled(name) || knownHeading(readHeading(name.text)) === null;
  });
}

const keyOf = ({ label }: PageFact): string => readHeading(label).key;

/** Whether some facts are those of a page, and not the rows of something else. */
function areOfPage(facts: readonly PageFact[], fewest: number): boolean {
  const known = facts.filter((fact) => fact.isLabel);
  if (known.length < fewest || known.length * 3 < facts.length) return false;
  const words = facts.filter(({ value }) => value.kind === 'text');
  // A list that says which heading of theirs is which of ours has headings on both sides.
  return (
    words.length < FEWEST ||
    words.filter(({ value }) => isHeading(value)).length * 2 <= words.length
  );
}

/** Looks for a page of labels and values at the top of a sheet. */
export function factsPage(grid: BookGrid, fewest = FEWEST): FactsPage | null {
  const { rows } = grid;
  const isOfOne = fewest === FEWEST && isPageOfOne(grid);
  const blocks = blocksOf(grid, isOfOne ? 1 : Math.min(fewest, 2));
  const page = rowsOfPage(grid, blocks);
  const start = page?.kept[0];
  if (page === null || start === undefined) return null;
  const all: PageFact[] = [];
  const others: BookSheet['skipped'] = [];
  for (const { at, facts, aside } of page.kept) {
    if (isOverBoth(facts))
      others.push({ row: at + 1, reason: OVER_BOTH, text: rowText(rows[at] ?? []) });
    else all.push(...facts);
    if (aside !== null) others.push({ row: at + 1, ...aside });
  }
  if (!isOfOne && !areOfPage(all, fewest)) return null;

  const times = new Map<string, number>();
  for (const fact of all) times.set(keyOf(fact), (times.get(keyOf(fact)) ?? 0) + 1);
  const isTwice = (fact: PageFact): boolean => (times.get(keyOf(fact)) ?? 0) > 1;
  const twice = all.filter(isTwice);
  // The same labels again and again are the lines of several things.
  if (twice.length * 3 > all.length) return null;
  for (const { label, at, value } of twice)
    others.push({
      row: at.row + 1,
      reason: `The page says "${label}" more than once, and nothing tells which is meant.`,
      text: `${label} | ${value.text.trim()}`,
    });
  const facts = all.filter((fact) => !isTwice(fact));
  if (facts.length < fewest) return null;
  // What stands between the last fact and a table under the page is said of that table.
  const last = Math.max(...all.map(({ at }) => at.row));
  const end = page.isAlone ? rows.length : last + 1;
  return {
    table: {
      name: grid.name,
      grid,
      top: 0,
      headerTop: start.at,
      header: start.at,
      headings: headingsOver(grid, start.at, blocks),
      columns: [],
      end,
      repeats: new Set(),
    },
    row: asRow(grid.name, facts),
    others: others.filter(({ row }) => row <= end),
    under: rows
      .slice(end)
      .flatMap((row, i) =>
        columnsWith(row).length === 0
          ? []
          : [{ row: end + i + 1, reason: UNDER_IT, text: rowText(row) }],
      ),
    isTimed: isTimed(grid, end, blocks),
  };
}

/** The cells over the labels of a page: the heading of a block of them is no value of the one before it. */
const headingsOver = ({ rows }: BookGrid, end: number, blocks: readonly Block[]): Set<string> =>
  new Set(
    rows
      .slice(0, end)
      .flatMap((row, at) =>
        blocks.flatMap(({ label }) =>
          isFilled(row[label]) ? [cellReference({ row: at, column: label })] : [],
        ),
      ),
  );

/** The labels as columns, with what stands beside them as their one row. */
function asRow(name: string, facts: readonly PageFact[]): GridTable {
  const placeOf = (index: number): Place => facts[index]?.valueAt ?? { row: 0, column: 0 };
  return {
    name,
    grid: { name, rows: [[], facts.map(({ value }) => value)] },
    top: 0,
    headerTop: 0,
    header: 0,
    columns: facts.map(({ label, at }, index): TableColumn => {
      const cell = cellReference(at);
      return { index, letter: cell, heading: readHeading(label), cell, place: `cell ${cell}` };
    }),
    end: 2,
    repeats: new Set(),
    origin: {
      row: () => facts[0]?.at.row ?? 0,
      cell: (_, index) => placeOf(index),
      currency: () => null,
    },
  };
}

/* ---- What a page is about ---- */

/** A name a title, the tab or the file gives, with what it is of. */
interface Named {
  party: BookParty;
  fact: NamedFact;
}

/** Whose names the labels of a page give, or could: "Deal" and "Name" are said of more than one. */
function partiesOf({ columns }: GridTable, { orCould }: { orCould: boolean }): Set<BookParty> {
  const parties = new Set<BookParty>();
  for (const { heading } of columns)
    for (const kind of BOOK_KIND_ORDER)
      for (const { field, strength } of fieldsOfHeading(kind, heading)) {
        const party = field === null ? undefined : bookField(kind, field)?.party;
        if (party !== undefined && (orCould || strength === 'strong')) parties.add(party);
      }
  return parties;
}

/** Which of the three a list of the file has a name as. */
const listedAs = ({ value, whole }: NamedFact, names: FileNames): BookParty | undefined =>
  (['company', 'fund', 'vehicle'] as const).find(
    (party) => names.has(party, value) || (whole !== undefined && names.has(party, whole)),
  );

/**
 * What a name is of: by the lists of the file, by its form, else a company. "Terms" and "Details"
 * are what a page is called, and name nobody.
 */
function partyOf(fact: NamedFact, names: FileNames, isGuessed: boolean): BookParty | null {
  const { value } = fact;
  const listed = listedAs(fact, names);
  if (listed !== undefined) return listed;
  if (isOurs(value)) return 'vehicle';
  if (isFundLike(value)) return 'fund';
  if (isCompanyLike(value)) return 'company';
  // "SBCI II" is one of a row of vehicles or funds, whatever its letters stand for.
  if (isNumbered(value)) return null;
  // Over a table a name of no form is as often what the table is called.
  return !isGuessed || knownHeading(readHeading(value)) !== null ? null : 'company';
}

/** The names around a page that no label of its own gives, the surest place first. */
function namesOver(page: FactsPage, fileName: string, names: FileNames, isNamed: boolean): Named[] {
  const { table, row } = page;
  const given = partiesOf(row, { orCould: false });
  // A name of no form is a guess, and a label that can name the company goes before it.
  const isGuessed = isNamed && !partiesOf(row, { orCould: true }).has('company');
  const values = (row.grid.rows[1] ?? []).map(({ text }) => new Set(wordsOfName(text)));
  const isGiven = ({ value }: NamedFact): boolean => {
    const words = wordsOfName(value);
    return words.length > 0 && values.some((own) => words.every((word) => own.has(word)));
  };
  const found: Named[] = [];
  const around = factsAround(table, 'holding', fileName);
  // "Company | Northwind" over a page whose labels stand further to the right.
  for (const [key, fact] of around.labelled) {
    const party = bookField('holding', key)?.party;
    if (party === undefined || given.has(party)) continue;
    given.add(party);
    found.push({ party, fact });
  }
  // "Project Crane: Example Granite Foods" is the name of a deal, and then the company's own.
  const isLater = ({ value }: NamedFact): number => Number(isProjectName(value));
  const facts = [...around.names].sort(
    (a, b) => trustOf(a) - trustOf(b) || isLater(a) - isLater(b),
  );
  for (const fact of facts) {
    const party = partyOf(fact, names, isGuessed);
    if (party === null || given.has(party)) continue;
    // The sheet is called "Ivy" and a label says "Demo Ivy Packaging": that is its name.
    if (isGiven(fact)) {
      given.add(party);
      continue;
    }
    const isKnown = found.some(
      (one) => one.party === party || normalizeName(one.fact.value) === normalizeName(fact.value),
    );
    if (!isKnown) found.push({ party, fact });
  }
  return found;
}

/** Whether a page says of how many investments its figures are: more than one. */
const isOfMany = ({ columns, grid }: GridTable): boolean =>
  columns.some(({ heading, index }) => {
    const said = grid.rows[1]?.[index]?.text.trim() ?? '';
    return COUNTS_THEM.test(heading.text) && /^\d{1,4}$/.test(said) && Number(said) !== 1;
  });

/** What is read of a page, with how many labels on it and over it are, names and days apart. */
export interface PageRead extends ReadByFigure {
  labels: number;
  /** It is known for something that holds no record, however its figures are put together. */
  isSettled?: true;
}

/** What is said of a page whose labels do not tell what it is of. */
export const unknownPage = (): BookFinding =>
  say(
    'not_recognized',
    'warning',
    'It is a page with a label on each row, and the labels do not say what it is of, so nothing on it is read. Say what it is to have it read.',
  );
const ofMany = (): BookFinding =>
  say(
    'added_up',
    'note',
    'It adds up several investments, without a line for each, so there is nothing to record from it.',
  );
/** Why the figures of one of our vehicles, all its investments together, are not recorded. */
export const ofVehicle = (vehicle: string): BookFinding =>
  say(
    'added_up',
    'warning',
    `It gives the figures of ${vehicle} as a whole, and the portal adds those up from its investments, so nothing on it is read. If it is an account with a fund, say so to have it read.`,
  );

/** The fields some columns give, without the name and the day of the record. */
export const labelsAmong = (kind: BookKind, fields: Iterable<string>): number =>
  [...new Set(fields)].filter((field) => !IDENTITY[kind].includes(field)).length;

/** Whether what stands beside the labels is what a record of the kind keeps there. */
function bearsOut(kind: BookKind, columns: readonly ColumnUse[]): boolean {
  const said = columns.filter(({ field, bears }) => field !== null && bears === true);
  const typeOf = ({ field }: ColumnUse): string => bookField(kind, field ?? '')?.type ?? '';
  const isFigure = (use: ColumnUse): boolean =>
    ['amount', 'signed', 'quantity'].includes(typeOf(use));
  if (BOOK_KIND_SPECS[kind].figures) return said.some(isFigure);
  // Anything can be a name or a remark. A date, a number and a word of a list cannot.
  return said.filter((use) => !['name', 'text'].includes(typeOf(use))).length >= 2;
}

/** A page with the names over it as columns of their own, given as a person gives one. */
function withNames(row: GridTable, over: readonly Named[]): { table: GridTable; given: Given } {
  const { length: count } = row.columns;
  const keyOfName = ({ party }: Named): string => `the ${party} over the page`;
  const cells = over.map(({ fact }): BookCell => ({
    text: fact.value,
    kind: 'text',
    percent: false,
  }));
  const columns = over.map((one, i): TableColumn => ({
    index: count + i,
    letter: keyOfName(one),
    heading: readHeading(''),
    cell: '',
  }));
  return {
    table: {
      ...row,
      grid: { ...row.grid, rows: [[], [...(row.grid.rows[1] ?? []), ...cells]] },
      columns: [...row.columns, ...columns],
    },
    given: Object.fromEntries(over.map((one) => [keyOfName(one), one.party])),
  };
}
type Given = NonNullable<SheetContext['given']>;

/** The vehicle of ours a page is of, by its label or by a name over it. */
function vehicleOf(columns: readonly ColumnUse[], table: GridTable): string | null {
  const own = columns.find(({ field }) => field === 'vehicle');
  return own === undefined ? null : (table.grid.rows[1]?.[own.column.index]?.text.trim() ?? null);
}

/**
 * Reads a page of labels as one record, or gives null when they do not say what it is. Over a
 * table a name of no form is taken for that of a company only where the rows under it take it too.
 */
export function recognizePage(
  page: FactsPage,
  context: SheetContext,
  names: FileNames,
  { isOver, isNamed }: { isOver: boolean; isNamed: boolean },
): PageRead | null {
  const { row, table } = page;
  const over = namesOver(page, context.fileName, names, isNamed);
  const named = withNames(row, over);
  const found = withPlanned(
    named.table,
    recognize(named.table, {
      ...context,
      titles: titlesOf(table),
      given: { ...context.given, ...named.given },
      page: true,
    }),
  );
  const { kind } = found;
  const isTold = context.kind !== undefined;
  const isOfPage = ({ column }: ColumnUse): boolean => column.index < row.columns.length;
  // A status of the page is that of its one record, which it can leave out.
  const columns = columnsRead(found.columns).filter(isOfPage);
  const refused = (finding: BookFinding): PageRead => ({
    recognition: { ...found, use: false, columns: [], finding },
    turned: null,
    labels: 0,
    isSettled: true,
  });
  if (!isTold && isOfMany(row)) return refused(ofMany());
  const party = isTold || isOver ? null : partyOfPage(row);
  const ofParty = (): PageRead | null =>
    party === null
      ? null
      : recognizePage(page, { ...context, kind: party }, names, { isOver, isNamed });
  if (kind === null) return ofParty();
  const read = columns.map(({ field }) => field);
  const another = noAccount(table, context, kind, read);
  if (another !== null) return refused(another);
  const labels = labelsAmong(
    kind,
    columns.flatMap(({ field }) => field ?? []),
  );
  if (!isTold) {
    if (labels < 2 || !bearsOut(kind, found.columns)) return ofParty();
    const isNamed = found.columns.some(({ field }) => IDENTITY[kind].includes(field ?? ''));
    const vehicle = vehicleOf(found.columns, named.table);
    if (!isNamed && vehicle !== null) return refused(ofVehicle(vehicle));
    if (!isNamed) return null;
    if (!found.use) return { recognition: { ...found, columns: [] }, turned: null, labels: 0 };
  }
  const isLeftOut = (context.choice?.leaveOut ?? []).includes(rowOf(page) + 1);
  // A file is named in a hurry: what stands there alone tells what the page is, and is asked about
  // before it goes on record (names-around.ts), unless a list of the file has it.
  const taken = over.filter(
    ({ party, fact }) =>
      bookField(kind, party) !== undefined &&
      (trustOf(fact) < 2 || listedAs(fact, names) !== undefined),
  );
  const said = [...factsAround(table, kind, context.fileName).labelled.keys()].filter(
    (key) => bookField(kind, key) !== undefined,
  );
  return {
    recognition: {
      ...found,
      columns,
      notes: [layoutOf(kind, row), ...(found.notes ?? []), ...unread(found, row, isOfPage)],
    },
    turned: {
      table: isLeftOut ? { ...row, end: 1 } : row,
      facts: (around) => ({ ...withNamesOf(around, taken), titles: titlesOf(table) }),
      entry: (sheet) => entryOf(page, withoutStatus(sheet, columns), { isLeftOut, isOver }),
    },
    labels: labelsAmong(kind, [...columns.flatMap(({ field }) => field ?? []), ...said]),
  };
}

/** The row of the sheet the record of a page stands on, zero-based: the one of its first label. */
const rowOf = ({ row }: FactsPage): number => row.origin?.row(1) ?? 0;

/** Why the record of a page is left out is said with its row, and not once more of the label that says so. */
function withoutStatus(sheet: BookSheet, columns: readonly ColumnUse[]): BookSheet {
  if (sheet.rowCount > 0) return sheet;
  const labels = new Set(
    columns.flatMap(({ field, column }) => (field === null ? column.cell : [])),
  );
  return { ...sheet, findings: sheet.findings.filter(({ cell }) => !labels.has(cell ?? '')) };
}

/** The entry of a page as the file has it: a label in the place of each column, and no headings. */
function entryOf(
  page: FactsPage,
  sheet: BookSheet,
  { isLeftOut, isOver }: { isLeftOut: boolean; isOver: boolean },
): BookSheet {
  const at = rowOf(page);
  const own = isLeftOut
    ? [{ row: at + 1, reason: REASONS.leftOut, text: rowText(page.table.grid.rows[at] ?? []) }]
    : [];
  const under = isOver ? [] : page.under;
  return {
    ...sheet,
    headerRow: null,
    skipped: [...page.others, ...sheet.skipped, ...own, ...under].sort((a, b) => a.row - b.row),
    findings: under.length === 0 ? sheet.findings : [...sheet.findings, restUnread(under)],
  };
}

const restUnread = (under: BookSheet['skipped']): BookFinding =>
  say(
    'rest_unread',
    'warning',
    `What stands under the page is not read, in ${spans(under.map(({ row }) => row))}: no heading over it is one this portal knows.`,
  );

const layoutOf = (kind: BookKind, { columns }: GridTable): BookFinding =>
  say(
    'by_label',
    'note',
    `It is a page with a label on each row: what stands beside them is read together, as one ${BOOK_KIND_SPECS[kind].label.toLowerCase()}.`,
    null,
    columns[0]?.cell ?? null,
  );

/** The labels that are not read, each with the reason and with what stands beside it. */
const unread = (
  { columns }: Recognition,
  { grid }: GridTable,
  isOfPage: (use: ColumnUse) => boolean,
): BookFinding[] =>
  columns.filter(isOfPage).flatMap(({ column, field, reason, unknown }) => {
    const cell = grid.rows[1]?.[column.index];
    if (field !== null || cell === undefined) return [];
    const why = reason ?? 'another label gives the same';
    return say(
      unknown === true ? 'column_unknown' : 'column_left_out',
      unknown === true ? 'warning' : 'note',
      `"${column.heading.text}" in ${column.cell} is not read: ${why}.${orChoose(reason)} It says "${sampleOf(cell)}".`,
      null,
      column.cell,
    );
  });

/** The facts around a page with the names over it, each said to be of what it is. */
function withNamesOf(around: SheetFacts, named: readonly Named[]): SheetFacts {
  const labelled = new Map(around.labelled);
  for (const { party, fact } of named)
    if (!labelled.has(party))
      labelled.set(party, { ...fact, cell: { text: fact.value, kind: 'text', percent: false } });
  return { ...around, labelled };
}
