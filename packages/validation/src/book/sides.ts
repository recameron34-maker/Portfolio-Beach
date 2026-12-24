import type { BookKind } from '@pb/contracts';
import { columnLetters } from '@pb/xlsx';
import { figureOf } from './figures.js';
import { PIVOT_ROWS } from './heading-words.js';
import { fieldsOfHeading, readHeading } from './headings.js';
import type { HeadingMatch } from './headings.js';
import { BOOK_KIND_ORDER, BOOK_KIND_SPECS, bookField } from './kinds.js';
import type { BookCell, BookGrid } from './reading.js';
import { isTotalName } from './rows.js';
import { isOfSums } from './sections.js';
import { mergedRanges, plainTable, tablesOf } from './table.js';
import type { GridTable, TableColumn } from './table.js';

/*
 * Tables side by side on a sheet (decision 0041, D7). A column that is blank from top to bottom
 * is mostly air inside one table. It parts two when each side has names and amounts of its own
 * and nothing ties a row of the one to the row beside it: read as one, a company would take the
 * figures of the fund next to it. So does a small table that adds the holdings up by sector or
 * lists the exchange rates, once its rows show that they are not those of the holdings. Parting
 * one table by mistake loses no more than that tie.
 */

const EMPTY: BookCell = { text: '', kind: 'empty', percent: false };
const isFilled = (cell: BookCell): boolean => cell.kind !== 'empty';

/** Columns side by side, zero-based and inclusive. */
export interface Run {
  left: number;
  right: number;
}

/** The runs of columns with something in them, parted by columns that are blank over all of the rows. */
function runsOf({ rows }: BookGrid, top = 0, end = rows.length): Run[] {
  const used: boolean[] = [];
  for (const row of rows.slice(top, end))
    for (let column = 0; column < row.length; column += 1)
      if (row[column]?.kind !== 'empty') used[column] = true;
  const runs: Run[] = [];
  for (let column = 0; column < used.length; column += 1) {
    if (used[column] !== true) continue;
    const last = runs.at(-1);
    if (last?.right === column - 1) last.right = column;
    else runs.push({ left: column, right: column });
  }
  return runs;
}

const isIn = ({ left, right }: Run, column: number): boolean => left <= column && column <= right;

/** The sheet with one side of it left, every cell at its own place. */
export function sideOf(grid: BookGrid, side: Run): BookGrid {
  const letters = (column: number): string => columnLetters(column);
  return {
    ...grid,
    rows: grid.rows.map((row) => row.map((cell, column) => (isIn(side, column) ? cell : EMPTY))),
    merged: mergedRanges(grid)
      .filter(({ left }) => isIn(side, left))
      .map(({ top, bottom, left, right }) =>
        [`${letters(left)}${top + 1}`, `${letters(right)}${bottom + 1}`].join(':'),
      ),
  };
}

/** What names the rows of a table by themselves. A vehicle or a sponsor is of whom they are. */
const SUBJECTS = new Set(['company', 'fund', 'name']);
const KINDS = BOOK_KIND_ORDER.filter((kind) => kind === 'deal' || BOOK_KIND_SPECS[kind].figures);

const namesRows = ({ heading }: TableColumn): boolean =>
  KINDS.some((kind) =>
    fieldsOfHeading(kind, heading).some(
      ({ field, strength }) => field !== null && SUBJECTS.has(field) && strength === 'strong',
    ),
  );
/** Whether one meaning of a heading is an amount of its kind. */
function isOfAmounts(kind: BookKind, { field, strength }: HeadingMatch): boolean {
  const type = field === null ? undefined : bookField(kind, field)?.type;
  return strength === 'strong' && (type === 'amount' || type === 'signed');
}
const isAmount = ({ heading }: TableColumn): boolean =>
  KINDS.some((kind) => fieldsOfHeading(kind, heading).some((match) => isOfAmounts(kind, match)));

/** Whether the first column of a table names a figure on most of its rows: "LTM Revenue", "Net debt". */
function listsFigures({ grid, header, end }: GridTable, { index }: TableColumn): boolean {
  let filled = 0;
  let named = 0;
  for (let row = header + 1; row < end; row += 1) {
    const cell = grid.rows[row]?.[index];
    if (cell === undefined || !isFilled(cell)) continue;
    filled += 1;
    if (cell.kind === 'text' && figureOf(readHeading(cell.text)) !== null) named += 1;
  }
  return named >= 2 && named * 2 >= filled;
}

/** A side that is a table of its own: its first table, with the column that names its rows. */
interface Whole {
  table: GridTable;
  names: TableColumn;
  /** Its rows are the figures of one company, and the column names them. */
  byFigure: boolean;
}
function wholeOf(table: GridTable | undefined): Whole | null {
  const [first] = table?.columns ?? [];
  if (table === undefined || first === undefined || table.columns.length < 2) return null;
  if (listsFigures(table, first)) return { table, names: first, byFigure: true };
  const names = table.columns.find(namesRows);
  return names === undefined || !table.columns.some(isAmount)
    ? null
    : { table, names, byFigure: false };
}

/** Whether every row of a table has a name no other row has. */
function namesEachOnce({ table, names }: Whole): boolean {
  const seen = new Set<string>();
  for (let row = table.header + 1; row < table.end; row += 1) {
    const cell = table.grid.rows[row]?.[names.index];
    if (cell === undefined || !isFilled(cell)) continue;
    if (seen.has(cell.text)) return false;
    seen.add(cell.text);
  }
  return seen.size > 0;
}

/** Whether two sides have nothing to do with each other: what shows it, any of these. */
function areApart(one: Whole, other: Whole): boolean {
  if (one.byFigure || other.byFigure || one.table.header !== other.table.header) return true;
  if (one.names.heading.key === other.names.heading.key) return true;
  return namesEachOnce(one) && namesEachOnce(other);
}

/** A side that lists something else than companies and funds: sectors, vehicles, currencies, days. */
interface List {
  table: GridTable;
  labels: TableColumn;
}
const A_TIME =
  /^(?:date|day|month|quarter|period|year|as of(?: date)?|(?:month|quarter|period|year) end(?:ed|ing)?)$/i;
/** Whether a column names what others are added up by, or a day. */
const isGroup = ({ heading: { text } }: TableColumn): boolean =>
  isOfSums(text) || isOfSums(`by ${text.replace(/s$/i, '')}`);
const isTime = ({ heading: { text } }: TableColumn): boolean => A_TIME.test(text.trim());

/** What stands in a column under the headings of a table, by row. */
function wordsIn(
  { grid, header, end, repeats }: GridTable,
  { index }: TableColumn,
): Map<number, string> {
  const words = new Map<number, string>();
  for (let row = header + 1; row < end; row += 1) {
    const cell = grid.rows[row]?.[index];
    if (cell !== undefined && isFilled(cell) && !repeats.has(row)) words.set(row, cell.text.trim());
  }
  return words;
}

/** A side as a list, with its headings where it has some, or on the row the table beside it has its own. */
function listOf(grid: BookGrid, { header }: GridTable): List | null {
  const words = (grid.rows[header] ?? []).filter(({ kind }) => kind === 'text').length;
  const table = tablesOf(grid)[0] ?? (words >= 2 ? plainTable(grid, header) : undefined);
  const [labels] = table?.columns ?? [];
  if (table === undefined || labels === undefined || table.columns.length < 2) return null;
  // Amounts that stand first are more of what the table says of its rows: "Cost (USD)" behind "Cost (EUR)".
  return isAmount(labels) ? null : { table, labels };
}

/** The amounts a table gives, by what they are read as in any kind, their currency and their day. */
const amountsIn = ({ columns }: GridTable): Set<string> =>
  new Set(
    columns.flatMap(({ heading }) =>
      KINDS.flatMap((kind) =>
        fieldsOfHeading(kind, heading).flatMap((match) =>
          isOfAmounts(kind, match)
            ? [[match.field, heading.currency, heading.period].map(String).join(' ')]
            : [],
        ),
      ),
    ),
  );

/** The last row of a table with something in one of its columns, or -1. */
function lastFilled({ grid, columns, header, end }: GridTable): number {
  for (let row = end - 1; row > header; row -= 1)
    if (columns.some(({ index }) => isFilled(grid.rows[row]?.[index] ?? EMPTY))) return row;
  return -1;
}

/**
 * Whether the rows of a list are not those of the table beside it. One table says of each company
 * its sector and its currency, so the same come again, a total has none, and no amount is given
 * twice. What is sold has a day and proceeds, and the rows under it none: that is no list.
 */
function isApartFrom({ table, names }: Whole, { table: other, labels }: List): boolean {
  const [own, listed] = [wordsIn(table, names), wordsIn(other, labels)];
  const lastOf = (rows: Iterable<number>): number => Math.max(...rows);
  const [first, last] = [Math.min(...listed.keys()), lastOf(listed.keys())];
  // Headings beside a company, or a line of the list beside the headings.
  if (own.has(other.header) || first <= table.header) return true;
  const [total, another] = [...listed].filter(([, label]) => isTotalName(label));
  const ofTotal = total === undefined ? undefined : own.get(total[0]);
  const closes = total !== undefined && another === undefined && [first, last].includes(total[0]);
  if (closes && ofTotal !== undefined && !isTotalName(ofTotal)) return true;
  const named = [...listed].filter(([, label]) => !isTotalName(label));
  if (named.length < 2 || new Set(named.map(([, label]) => label)).size < named.length)
    return false;
  const amounts = amountsIn(table);
  if ([...amountsIn(other)].some((amount) => amounts.has(amount))) return true;
  // Three currencies and none of them twice are a list of rates.
  if (labels.heading.key === 'currency' && named.length >= 3) return true;
  if (!isGroup(labels) && !isTime(labels)) return false;
  if (named.some(([row]) => isTotalName(own.get(row) ?? ''))) return true;
  // One that is not known leaves the rest of its row; a list that has ended leaves nothing.
  const records = [...own].filter(([, name]) => !isTotalName(name)).map(([row]) => row);
  return last === lastFilled(other) && last !== lastOf(records);
}

/** The rows over a side's headings, with a title that stands alone over the sheet and so over all of it. */
export function withTitles(grid: BookGrid, side: BookGrid, headerTop: number): BookGrid {
  const rows = side.rows.map((own, row) => {
    const all = grid.rows[row] ?? [];
    const isOverAll = !own.some(isFilled) && all.filter(isFilled).length === 1;
    return row < headerTop && isOverAll ? all : own;
  });
  return { ...side, rows };
}

/** One side of a sheet, and what it is where it is a table or a list by itself. */
interface Side {
  run: Run;
  grid: BookGrid;
  whole: Whole | null;
  /** Its headings, where it only lists something beside a table, and that table. */
  list: { table: GridTable; beside: Whole } | null;
  /** Its first table, where it has one, and whether that is a pivot. */
  table: GridTable | undefined;
  isPivot: boolean;
}

/** A side by itself. "Row Labels" is what Excel puts over the first column of a pivot, and nobody else. */
function sideFrom(run: Run, grid: BookGrid): Side {
  const [table] = tablesOf(grid);
  const isPivot = PIVOT_ROWS.test(table?.columns[0]?.heading.text ?? '');
  return { run, grid, whole: wholeOf(table), list: null, table, isPivot };
}

/** Marks a side as a list where its rows are not those of a table beside it, and says whether it is one. */
function isList(side: Side, beside: Whole | undefined): boolean {
  const list = beside === undefined ? null : listOf(side.grid, beside.table);
  if (beside === undefined || list === null || !isApartFrom(beside, list)) return false;
  side.list = { table: list.table, beside };
  return true;
}

/** Whether what stands right of a side has nothing to do with it. */
function parts(last: Side, next: Side): boolean {
  // The rows of a pivot are its own, wherever it stands (decision 0041, D51).
  if (next.isPivot) return last.table !== undefined;
  if (last.isPivot && next.whole !== null) return true;
  if (next.whole === null) return isList(next, last.whole ?? last.list?.beside);
  if (last.whole !== null) return areApart(last.whole, next.whole);
  return last.list !== null || isList(last, next.whole);
}

/** The sides of a sheet, or of some rows of it, from the left: one where nothing parts it. */
function sidesOf(grid: BookGrid): Side[] {
  const runs = runsOf(grid);
  if (runs.length < 2) return [];
  const sides: Side[] = [];
  for (const run of runs) {
    const last = sides.at(-1);
    const next = sideFrom(run, sideOf(grid, run));
    if (last === undefined || parts(last, next)) sides.push(next);
    else {
      const wider = { left: last.run.left, right: run.right };
      sides[sides.length - 1] = { ...sideFrom(wider, sideOf(grid, wider)), list: last.list };
    }
  }
  return sides;
}

/** The tables on the sides of a sheet, from the left and then from the top; `from` names the first of each. */
const onSides = (grid: BookGrid, sides: readonly Side[], from = ''): GridTable[] =>
  sides.flatMap(({ run, grid: own, whole, list, table: pivot, isPivot }, i) => {
    const first = i === 0 ? undefined : isPivot ? pivot : (whole?.table ?? list?.table);
    const name =
      first === undefined ? grid.name : `${grid.name}, from column ${columnLetters(run.left)}`;
    const side = first === undefined ? own : withTitles(grid, own, first.headerTop);
    return tablesOf(side).map((table, at) => ({
      ...table,
      name: `${name}${at === 0 ? from : table.name.slice(grid.name.length)}`,
    }));
  });

/** The sheet with some of its rows left, every cell at its own place. */
const rowsOf = (grid: BookGrid, top: number, end: number): BookGrid => ({
  ...grid,
  rows: grid.rows.map((row, i) => (top <= i && i < end ? row : [])),
  merged: (grid.merged ?? []).filter((_, i) => {
    const range = mergedRanges(grid)[i];
    return range !== undefined && top <= range.top && range.top < end;
  }),
});

/**
 * A table among others of its sheet, parted by a column that is blank over its own rows alone: a
 * wider table over or under it uses that column. The titles of the sheet stay over all its parts.
 */
function partedAlone(grid: BookGrid, table: GridTable, first: GridTable): GridTable[] {
  if (runsOf(grid, table.top, table.end).length < 2) return [table];
  const own = rowsOf(grid, table.top, table.end);
  const sides = sidesOf(own);
  if (sides.length < 2) return [table];
  if (table === first) return onSides(own, sides);
  return onSides(own, sides, `, from row ${table.top + 1}`).map((part) => ({
    ...part,
    top: Math.max(part.top, table.top),
    grid: {
      ...part.grid,
      rows: part.grid.rows.map((row, i) => (i < first.headerTop ? (grid.rows[i] ?? []) : row)),
    },
  }));
}

/** The tables of a sheet; the ones beside or under the first are named by their column and row. */
export function tablesOn(grid: BookGrid): GridTable[] {
  const sides = sidesOf(grid);
  if (sides.length > 1) return onSides(grid, sides);
  const tables = tablesOf(grid);
  const [first] = tables;
  if (first === undefined || tables.length < 2) return tables;
  return tables.flatMap((table) =>
    partedAlone(grid, table, first).map((part) =>
      table === first ? part : { ...part, titleRows: first.headerTop },
    ),
  );
}
