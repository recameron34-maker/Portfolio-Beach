import { columnLetters } from '@pb/xlsx';
import { figureOf } from './figures.js';
import { fieldsOfHeading, readHeading } from './headings.js';
import { BOOK_KIND_ORDER, BOOK_KIND_SPECS, bookField } from './kinds.js';
import type { BookCell, BookGrid } from './reading.js';
import { mergedRanges, tablesOf } from './table.js';
import type { GridTable, TableColumn } from './table.js';

/*
 * Tables side by side on a sheet (decision 0041, D7). A column that is blank from top to bottom
 * is mostly air inside one table. It parts two when each side has names and amounts of its own
 * and nothing ties a row of the one to the row beside it: read as one, a company would take the
 * figures of the fund next to it. Parting one table by mistake loses no more than that tie.
 */

const EMPTY: BookCell = { text: '', kind: 'empty', percent: false };
const isFilled = (cell: BookCell): boolean => cell.kind !== 'empty';

/** Columns side by side, zero-based and inclusive. */
interface Run {
  left: number;
  right: number;
}

/** The runs of columns with something in them, parted by columns that are blank all the way down. */
function runsOf({ rows }: BookGrid): Run[] {
  const used: boolean[] = [];
  for (const row of rows)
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
function sideOf(grid: BookGrid, side: Run): BookGrid {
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
const isAmount = ({ heading }: TableColumn): boolean =>
  KINDS.some((kind) =>
    fieldsOfHeading(kind, heading).some(({ field, strength }) => {
      const type = field === null ? undefined : bookField(kind, field)?.type;
      return strength === 'strong' && (type === 'amount' || type === 'signed');
    }),
  );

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
function wholeOf(grid: BookGrid): Whole | null {
  const [table] = tablesOf(grid);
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

/** The rows over a side's headings, with a title that stands alone over the sheet and so over all of it. */
function withTitles(grid: BookGrid, side: BookGrid, { table }: Whole): BookGrid {
  const rows = side.rows.map((own, row) => {
    const all = grid.rows[row] ?? [];
    const isOverAll = !own.some(isFilled) && all.filter(isFilled).length === 1;
    return row < table.headerTop && isOverAll ? all : own;
  });
  return { ...side, rows };
}

/** The tables of a sheet, from the left and then from the top; the ones beside the first are named by their column. */
export function tablesOn(grid: BookGrid): GridTable[] {
  const runs = runsOf(grid);
  if (runs.length < 2) return tablesOf(grid);
  const sides: { run: Run; grid: BookGrid; whole: Whole | null }[] = [];
  for (const run of runs) {
    const last = sides.at(-1);
    const own = sideOf(grid, run);
    const whole = wholeOf(own);
    if (last === undefined) sides.push({ run, grid: own, whole });
    else if (whole !== null && last.whole !== null && areApart(last.whole, whole))
      sides.push({ run, grid: own, whole });
    else {
      const wider = { left: last.run.left, right: run.right };
      const both = sideOf(grid, wider);
      sides[sides.length - 1] = { run: wider, grid: both, whole: wholeOf(both) };
    }
  }
  if (sides.length < 2) return tablesOf(grid);
  return sides.flatMap(({ run, grid: own, whole }, i) => {
    if (i === 0 || whole === null) return tablesOf(own);
    return tablesOf(withTitles(grid, own, whole)).map((table) => ({
      ...table,
      name: table.name.replace(grid.name, `${grid.name}, from column ${columnLetters(run.left)}`),
    }));
  });
}
