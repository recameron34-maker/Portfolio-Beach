import type { BookFinding, BookSheetChoice } from '@pb/contracts';
import { cellReference, columnLetters } from '@pb/xlsx';
import { datesIn, wordsIn } from './beside-name.js';
import { isDay, isNumber } from './contents.js';
import { factsPage, headsLabels } from './facts-page.js';
import type { FactsPage } from './facts-page.js';
import { isCommitment } from './whose-fund.js';
import {
  dayIn,
  isOverFigures,
  isOverParties,
  knownHeading,
  namesFigure,
  readHeading,
} from './headings.js';
import { isLabel, measureBeside } from './labels.js';
import { measureOf } from './measures.js';
import type { BookCell, BookGrid } from './reading.js';
import { listed, say } from './say.js';
import { labelsDay } from './sheet-facts.js';
import { sideOf, tablesOn, withTitles } from './sides.js';
import type { Run } from './sides.js';
import { filledIn, plainTable, rowsUnder, tablesOf } from './table.js';
import type { GridTable, PlacedCell } from './table.js';

/*
 * A page of labels beside a table (decision 0041, D51): the facts of an investment in two columns,
 * and next to them its results by quarter, its values by day, its payments or what a fund holds.
 * Read as one table, the first label was a heading, and the labels under it became the names of
 * companies or of our vehicles. So each half is read as if it stood alone. What the labels say of
 * whose the figures are, of their day and of their currency holds for the table as well, as it does
 * where they stand over it.
 */

/** One part of such a sheet, to be read like a sheet of its own. */
export interface SheetPart {
  /** The sheet with nothing left but this part and the titles over all of it, every cell at its place. */
  grid: BookGrid;
  /** What the first of its tables is called: like the sheet on the left, else by the column it begins in. */
  name: string;
  /** What the labels in another part say of its rows as well. */
  said: readonly (readonly PlacedCell[])[];
  /** It is the page of labels: as many as make a page, or one or two beside a table. */
  labels?: 'page' | 'few';
  /** The row its tables begin on, zero-based, where they stand under both halves. */
  from?: number;
}

/** A page stands at the top of its sheet. */
const ROWS_LOOKED_AT = 60;

const isFilled = (cell: BookCell | undefined): cell is BookCell =>
  cell !== undefined && cell.kind !== 'empty';
const columnsWith = (row: readonly BookCell[] = []): number[] =>
  row.flatMap((cell, column) => (isFilled(cell) ? [column] : []));
/** Words, and no figure or day: a name, a heading, a remark. */
const isWords = (cell: BookCell | undefined): cell is BookCell =>
  cell?.kind === 'text' && !isNumber(cell) && !isDay(cell);
const isFigure = (cell: BookCell): boolean =>
  isNumber(cell) && !isDay(cell) && !/^(?:19|20)\d{2}$/.test(cell.text.trim());

/* ---- Where the labels are ---- */

/** A column of labels and the one of what stands beside them, zero-based. */
interface Labels {
  label: number;
  value: number;
}

/** Whether a label says whose the rows beside it are, or of which day. */
const isOfRows = (text: string): boolean => {
  const heading = readHeading(text);
  return isOverParties(heading) || labelsDay('holding', text, heading);
};

/**
 * The columns with a label and something beside it, from the left. One label alone is enough
 * where it says whose the figures are: "Company | Example Software".
 */
function labelsOf({ rows }: BookGrid): Labels[] {
  const found = new Map<string, Labels & { count: number; isOfRows: boolean }>();
  for (const row of rows.slice(0, ROWS_LOOKED_AT)) {
    const filled = columnsWith(row);
    for (const [i, label] of filled.entries()) {
      const [cell, value] = [row[label], filled[i + 1]];
      if (cell?.kind !== 'text' || value === undefined || !isLabel(cell.text)) continue;
      const one = found.get(`${label} ${value}`) ?? { label, value, count: 0, isOfRows: true };
      found.set(`${label} ${value}`, {
        ...one,
        count: one.count + 1,
        isOfRows: one.isOfRows && isOfRows(cell.text),
      });
    }
  }
  return [...found.values()]
    .filter((one) => one.count > 1 || one.isOfRows)
    .sort((a, b) => a.label - b.label || a.value - b.value);
}

/* ---- Whether a table stands beside them ---- */

/** The first table of a side: by its headings, or by words over a row of like width where none is known. */
function tableIn(grid: BookGrid): GridTable | null {
  const [own] = tablesOf(grid);
  if (own !== undefined && own.isLonely !== true) return own;
  const at = grid.rows.findIndex((row) => columnsWith(row).length > 1);
  const row = grid.rows[at] ?? [];
  const isOver = at >= 0 && columnsWith(row).every((column) => isWords(row[column]));
  return isOver && columnsWith(grid.rows[at + 1]).length > 1 ? plainTable(grid, at) : null;
}

/** "#" and "No." over the numbers of the rows, before the column that names them. */
const NUMBERS_ROWS = /^(?:#|no\.?|nr\.?|rank)$/i;

/**
 * Whether the rows of a table are told apart in the table itself: words or days stand in its first
 * column, and figures behind them. What is left of a table that was cut in two begins with figures.
 */
function namesItsRows(table: GridTable): boolean {
  const rows = rowsUnder(table)
    .map((row) => table.grid.rows[row] ?? [])
    .filter((row) => columnsWith(row).length > 1);
  const isNumbered = NUMBERS_ROWS.test(table.columns[0]?.heading.text ?? '');
  const [first, ...others] = isNumbered ? table.columns.slice(1) : table.columns;
  if (first === undefined || rows.length === 0) return false;
  const under = (column: number): BookCell[] => rows.map((row) => row[column]).filter(isFilled);
  const names = under(first.index);
  if (names.length * 2 < rows.length || names.some(isFigure)) return false;
  return others.some(({ index }) => {
    const cells = under(index);
    return cells.filter(isFigure).length * 2 > cells.length;
  });
}

/**
 * Whether a table says for certain what its rows are, by a name or a day, and that figures stand
 * behind it; or whether it has a row for each figure and a column for each quarter.
 */
function isKnown({ columns, header, end, grid }: GridTable): boolean {
  const [first, ...others] = columns;
  if (first === undefined) return false;
  const { heading, index } = first;
  const under = grid.rows.slice(header + 1, end).flatMap((row) => row[index] ?? []);
  const cells = under.filter(isFilled);
  const isByDay = cells.length > 0 && cells.every(isDay);
  if (isByDay || isOverParties(heading) || labelsDay('quarter', heading.text, heading))
    return others.some((column) => namesFigure(column.heading));
  const figures = cells.filter((cell) => isWords(cell) && namesFigure(readHeading(cell.text)));
  const days = others.filter(({ heading: { period, yearless } }) => (period ?? yearless) !== null);
  return isOverFigures(heading) && figures.length > 1 && days.length > 1;
}

/** What the labels have on a row of the headings beside them: a fact as below, or headings as well. */
type OnHeadings = 'fact' | 'headings' | 'either';
function onHeadings(row: readonly BookCell[], labels: ReadonlySet<number>): OnHeadings {
  const [first, second] = columnsWith(row);
  if (first === undefined) return 'fact';
  const [label, value] = [row[first], row[second ?? -1]];
  // A word over the labels alone is what they are of: "Our investment".
  if (value === undefined) return labels.has(first) ? 'fact' : 'headings';
  if (!isWords(label)) return 'headings';
  if (headsLabels(label.text, value.text)) return 'either';
  if (isWords(value) && knownHeading(readHeading(value.text)) === 'certain') return 'headings';
  return isLabel(label.text) ? 'fact' : 'either';
}

/**
 * One or two labels are no page by themselves. Beside a table they say what it is of, when each is
 * one for certain and nothing else stands with them.
 */
function fewLabels(grid: BookGrid): FactsPage | null {
  const page = factsPage(grid, 1);
  if (page === null || page.others.length > 0 || page.under.length > 0) return null;
  const isSure = ({ heading }: GridTable['columns'][number]): boolean =>
    isOfRows(heading.text) || knownHeading(heading) === 'certain';
  return page.row.columns.every(isSure) ? page : null;
}

/** A page of labels and the table beside it, each with its part of the sheet. */
interface Pair {
  page: FactsPage;
  /** It has one or two labels, and is a page only beside the table. */
  isFew: boolean;
  labels: BookGrid;
  table: BookGrid;
  /** The first row of the headings of the table. */
  headerTop: number;
}

/**
 * The halves of a sheet as a page of labels and a table beside it, or null where they are not. One
 * list can have words in its first two columns as well, and a column of air behind them. So where
 * nothing blank parts the two, or the labels could have headings of their own on the row of the
 * headings beside them, the table must be one by its own headings.
 */
function pairOf(grid: BookGrid, page: Run, table: Run, hasGap: boolean): Pair | null {
  const labels = sideOf(grid, page);
  const many = factsPage(labels);
  const facts = many ?? fewLabels(labels);
  if (facts === null) return null;
  const rows = sideOf(grid, table);
  const own = tableIn(rows);
  if (own === null || !namesItsRows(own) || factsPage(rows) !== null) return null;
  const { columns, origin } = facts.row;
  const beside = columns.filter(({ index }) => {
    const row = origin?.cell(1, index).row ?? -1;
    return own.headerTop <= row && row < own.end;
  });
  if (beside.length < Math.min(columns.length, 2)) return null;
  const columnsOfLabels = new Set(labelsOf(labels).map(({ label }) => label));
  const said = labels.rows
    .slice(own.headerTop, own.header + 1)
    .map((row) => onHeadings(row, columnsOfLabels));
  if (said.includes('headings')) return null;
  const doubts = [!hasGap, said.includes('either'), many === null].filter(Boolean).length;
  if (doubts > 1 || (doubts > 0 && !isKnown(own))) return null;
  return { page: facts, isFew: many === null, labels, table: rows, headerTop: own.headerTop };
}

/* ---- What the labels say of the table ---- */

const saysDay = (text: string): boolean =>
  datesIn(text).dates.length > 0 || dayIn(wordsIn(text)) !== null;

/** What a page says of the rows beside it: whose they are, of which day and in which currency. */
function saidOf({ page: { row, table }, labels }: Pair): PlacedCell[][] {
  const facts = row.columns.flatMap(({ index, heading, cell }): PlacedCell[][] => {
    const value = row.grid.rows[1]?.[index];
    const place = row.origin?.cell(1, index);
    if (value === undefined || place === undefined) return [];
    const { text } = heading;
    const isDayOfFigures =
      (isDay(value) || saysDay(value.text)) && labelsDay('holding', text, heading);
    const isSaid =
      isOverParties(heading) || isDayOfFigures || measureBeside(text, value.text) !== null;
    // What we have promised a fund says that the companies beside it are those the fund holds.
    if (!isSaid && !isCommitment(heading)) return [];
    const label: BookCell = { text, kind: 'text', percent: false };
    return [
      [
        { cell: label, at: cell },
        { cell: value, at: cellReference(place) },
      ],
    ];
  });
  // Of its titles, only what is said of the figures: "Our investment" is of the labels alone.
  const titles = Array.from({ length: table.headerTop }, (_, at) =>
    filledIn(labels, at).filter(
      ({ cell: { kind, text } }) => kind === 'text' && (saysDay(text) || measureOf(text) !== null),
    ),
  );
  return [...titles.filter((cells) => cells.length > 0), ...facts];
}

/* ---- The parts of a sheet ---- */

/** The first rows of a sheet, every cell at its own place. */
const upTo = (grid: BookGrid, end: number): BookGrid => ({
  ...grid,
  rows: grid.rows.map((row, at) => (at < end ? row : [])),
});

/** Where a sheet has a page beside a table. */
interface Found {
  pair: Pair;
  /** The page is the one on the left. */
  isFirst: boolean;
  /** The first column on the right. */
  from: number;
  /** One past their last row, where a wider table stands under both. */
  end: number;
}

/** A place between two columns at which a sheet can be parted. */
interface Cut {
  /** The first column on the right. */
  from: number;
  isFirst: boolean;
  /** The column before it is blank, as far down as the two stand side by side. */
  hasGap: boolean;
}

/** Where a sheet can be parted: at an empty column first, and then where none parts the two. */
function cutsOf(labels: readonly Labels[], last: number): Cut[] {
  const behind = labels.flatMap(({ value }): Cut[] =>
    Array.from({ length: Math.max(0, last - value - 1) }, (_, i) => ({
      from: value + 2 + i,
      isFirst: true,
      hasGap: true,
    })),
  );
  const before = [...labels].reverse().map(({ label }): Cut => ({
    from: label,
    isFirst: false,
    hasGap: true,
  }));
  const close = [
    ...labels.map(({ value }): Cut => ({ from: value + 1, isFirst: true, hasGap: false })),
    ...before.map((cut): Cut => ({ ...cut, hasGap: false })),
  ];
  return [...behind, ...before, ...close].filter(({ from }) => 0 < from && from <= last);
}

/**
 * The row from which on something stands in a column, with the title right over it. A text by
 * itself is a title or a note of the sheet, wherever it stands.
 */
function usedFrom({ rows }: BookGrid, column: number): number {
  const at = rows.findIndex((row) => isFilled(row[column]) && columnsWith(row).length > 1);
  if (at < 0) return rows.length;
  return columnsWith(rows[at - 1]).length === 1 ? at - 1 : at;
}

function pairOn(grid: BookGrid): Found | null {
  const { rows } = grid;
  const last = rows.reduce((most, row) => Math.max(most, columnsWith(row).at(-1) ?? 0), 0);
  const top = { ...grid, rows: rows.slice(0, ROWS_LOOKED_AT) };
  const isUsed = (column: number, end: number): boolean =>
    rows.slice(0, end).some((row) => isFilled(row[column]) && columnsWith(row).length > 1);
  let tables: readonly number[] | null = null;
  const isUnder = (row: number): boolean => {
    tables ??= tablesOn(grid).map((table) => table.top);
    return tables.some((first) => first >= row);
  };
  for (const { from, isFirst, hasGap } of cutsOf(labelsOf(grid), last)) {
    const blank = hasGap ? usedFrom(grid, from - 1) : rows.length;
    if (!isUsed(from, blank) || (hasGap && blank === 0)) continue;
    const left = { left: 0, right: from - 1 };
    const right = { left: from, right: last };
    const [page, table] = isFirst ? [left, right] : [right, left];
    // What fills the empty column further down is a table under both halves, or more of what they say.
    const end = blank < rows.length && isUnder(blank) ? blank : rows.length;
    const own = upTo(top, blank);
    if ((factsPage(sideOf(own, page)) ?? fewLabels(sideOf(own, page))) === null) continue;
    if (blank < end && pairOf(upTo(grid, blank), page, table, hasGap) === null) continue;
    const pair = pairOf(upTo(grid, end), page, table, hasGap);
    if (pair !== null) return { pair, isFirst, from, end };
  }
  return null;
}

/** The parts of a sheet with a page of labels beside a table, from the left; null for any other sheet. */
export function labelsBeside(grid: BookGrid, name = grid.name): SheetPart[] | null {
  const found = pairOn(grid);
  if (found === null) return null;
  const { pair, isFirst, from, end } = found;
  const own = upTo(grid, end);
  const said = saidOf(pair);
  const second = `${grid.name}, from column ${columnLetters(from)}`;
  const labels: SheetPart = {
    grid: withTitles(own, pair.labels, pair.page.table.headerTop),
    name: isFirst ? name : second,
    said: [],
    labels: pair.isFew ? 'few' : 'page',
  };
  const table = withTitles(own, pair.table, pair.headerTop);
  const nameOfTable = isFirst ? second : name;
  // Another page can stand on the other side of the table.
  const parts = labelsBeside(table, nameOfTable) ?? [{ grid: table, name: nameOfTable, said: [] }];
  const told = parts.map((part) => ({ ...part, said: [...part.said, ...said] }));
  return [
    ...(isFirst ? [labels, ...told] : [...told, labels]),
    ...(end < grid.rows.length ? [{ grid, name: grid.name, said, from: end }] : []),
  ];
}

/** What to say of a page beside a table that is no record of its own. */
export function besideTable({ row }: FactsPage): BookFinding {
  const isSaid = ({ index, heading: { text } }: GridTable['columns'][number]): boolean =>
    isOfRows(text) || measureBeside(text, row.grid.rows[1]?.[index]?.text ?? '') !== null;
  const others = row.columns.filter((column) => !isSaid(column));
  const holds = 'whose the figures are and of which day holds for the table beside it.';
  const [first] = row.columns;
  if (others.length === 0)
    return say(
      'says_of_table',
      'note',
      `It is a page with a label on each row and no figure. What it says of ${holds}`,
      null,
      first?.cell ?? null,
    );
  const labels = listed(others.map(({ heading }) => `"${heading.text}"`));
  const rest = others.length < row.columns.length ? ` What it says of ${holds}` : '';
  return say(
    'not_recognized',
    'warning',
    `It is a page with a label on each row, and the labels do not say what it is of, so ${labels} ${others.length === 1 ? 'is' : 'are'} not read. Say what it is to have it read.${rest}`,
    null,
    others[0]?.cell ?? null,
  );
}

/** So many headings tell a person which table is meant. */
const HEADINGS_SHOWN = 4;
/** The other half of a sheet is read, so a table nobody can tell the rows of says what it holds. */
export function ofThisHalf(
  finding: BookFinding | null,
  { columns }: GridTable,
): BookFinding | null {
  if (finding?.code !== 'not_recognized') return finding;
  const named = columns.flatMap(({ heading: { text } }) => (text === '' ? [] : [`"${text}"`]));
  if (named.length === 0) return finding;
  const some =
    named.length > HEADINGS_SHOWN ? [...named.slice(0, HEADINGS_SHOWN), 'others'] : named;
  const [has, does] = named.length === 1 ? ['heading is', 'does'] : ['headings are', 'do'];
  const message = `The ${has} ${listed(some)}. ${named.length === 1 ? 'It' : 'They'} ${does} not say what its rows are, so this half of the sheet is not read. Say what they are to have them read.`;
  return { ...finding, message };
}

/** What a table or a page of a part is called on the sheet it stands on. */
export const nameOnSheet = ({ name, grid }: SheetPart, own: string): string =>
  `${name}${own.slice(grid.name.length)}`;

/** The answers for a part, by what its tables are called when it is read like a sheet of its own. */
export const choicesFor = (
  { name, grid }: SheetPart,
  choices: ReadonlyMap<string, BookSheetChoice>,
): ReadonlyMap<string, BookSheetChoice> =>
  new Map(
    [...choices].flatMap(([sheet, choice]) =>
      sheet === name || sheet.startsWith(`${name}, `)
        ? [[`${grid.name}${sheet.slice(name.length)}`, choice] as const]
        : [],
    ),
  );
