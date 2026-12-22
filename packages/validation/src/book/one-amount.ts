import { isCompanyLike, isFundLike, isNumber, isVehicleLike } from './contents.js';
import { coversOf } from './covers.js';
import { figureRows } from './figure-rows.js';
import { describesRow, fieldsOfHeading, isOverFigures, readHeading } from './headings.js';
import { bookField } from './kinds.js';
import { isLabel } from './labels.js';
import { lineOver } from './line-over.js';
import { FileNames } from './names.js';
import { isActual, isPlanned } from './plan-words.js';
import type { BookCell, BookGrid } from './reading.js';
import { factsAround } from './sheet-facts.js';
import { tableFrom, tableUnder } from './table.js';
import type { GridTable } from './table.js';

/*
 * A sheet with a label and one amount on each row (decision 0041, D7): a capital account copied
 * from the page a sponsor sends, under its title. No row of headings stands over it, and none
 * is needed: the labels say what each amount is, and the title says of whom and of which day.
 */

/**
 * The row the lines begin on and the column of their amounts, zero-based, with the row of the
 * headings where a word stands over both: "Metric | LTM". Null for any other sheet.
 */
function linesOf({ rows }: BookGrid): {
  first: number;
  amounts: number;
  header: number | null;
} | null {
  let found: { first: number; label: number; amounts: number } | null = null;
  for (let row = 0; row < rows.length; row += 1) {
    const cells = rows[row] ?? [];
    const filled = cells.flatMap(({ kind }, column) => (kind === 'empty' ? [] : [column]));
    const [label, amounts, ...more] = filled;
    if (label === undefined || amounts === undefined) continue;
    const isLine = more.length === 0 && cells[label]?.kind === 'text' && isNumber(cells[amounts]);
    // A line with more on it than the others is of a table, or of a sheet that is no list.
    if (found === null ? more.length > 0 : !isLine) return null;
    if (!isLine) continue;
    found ??= { first: row, label, amounts };
    if (found.label !== label || found.amounts !== amounts) return null;
  }
  if (found === null) return null;
  const { first, label, amounts } = found;
  // Between the headings and the first line only names, dates and units stand, each on its own.
  let over = first - 1;
  while (over > 0 && (rows[over] ?? []).every(({ kind }, i) => i === label || kind === 'empty'))
    over -= 1;
  if (areHeadings(rows[over] ?? [], label, amounts)) return { first, amounts, header: over };
  // "Quarter to date", "Budget" or "Company" alone right over the first line is said of the lines, and is no title.
  const above = rows[first - 1] ?? [];
  const [only, another] = above.filter(({ kind }) => kind !== 'empty');
  const isPart =
    only !== undefined && another === undefined && above[label] === only && isOfPart(only);
  return { first: isPart ? first - 1 : first, amounts, header: null };
}
/** Whether a row holds a word over the names of the figures and one over their amounts, and no more. */
function areHeadings(row: readonly BookCell[], label: number, amounts: number): boolean {
  const [names, over] = [row[label], row[amounts]];
  if (row.some(({ kind }, i) => kind !== 'empty' && i !== label && i !== amounts)) return false;
  if (names?.kind !== 'text' || over?.kind !== 'text' || isLabel(names.text)) return false;
  const heading = readHeading(names.text);
  return heading.period === null && isOverFigures(heading);
}
/** Whether a cell says how long the amounts under it run, or which they are, and is no name of anybody. */
function isOfPart({ text }: BookCell): boolean {
  const heading = readHeading(text);
  const covers = coversOf(heading);
  if (covers?.isSure === true && covers.name === '') return true;
  const isSide = heading.core === '' && heading.flags.size > 0;
  return isSide || isPlanned(text) || isActual(text) || describesRow(heading);
}

/** The table of such a sheet; null when its labels are not the names of figures. */
export function oneAmount(grid: BookGrid): GridTable | null {
  const lines = linesOf(grid);
  // On the very first row nothing can stand over it that says whose they are.
  if (lines === null || lines.first === 0) return null;
  const { first, amounts, header } = lines;
  const table =
    header === null
      ? tableFrom(grid, first, amounts)
      : tableUnder(grid, header, 0, grid.rows.length);
  const rows = figureRows({ table, given: {}, names: new FileNames(), sections: null });
  return rows === null ? null : table;
}

/** Whether such a sheet says of whom it is, or is by its lines the account of somebody. */
export function isOfSomebody(table: GridTable, fileName: string): boolean {
  const { names, labelled } = factsAround(table, 'statement', fileName);
  const hasParty = [...labelled.keys()].some(
    (key) => bookField('statement', key)?.party !== undefined,
  );
  const isLikeOne = (name: string): boolean =>
    [isCompanyLike, isFundLike, isVehicleLike].some((isLike) => isLike(name));
  if (hasParty || names.some(({ value }) => isLikeOne(value))) return true;
  const [label] = table.columns;
  return table.grid.rows.slice(table.header + 1, table.end).some((row) => {
    const cell = row[label?.index ?? 0];
    if (cell?.kind !== 'text') return false;
    const isAlone = row.every((other) => other === cell || other.kind === 'empty');
    const heading = readHeading(cell.text);
    if (isAlone) return !describesRow(heading) && isLikeOne(lineOver(cell.text).name);
    return fieldsOfHeading('statement', heading)[0]?.field === 'opening';
  });
}
