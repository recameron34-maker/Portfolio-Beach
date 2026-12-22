import { isCompanyLike, isFundLike, isNumber, isVehicleLike } from './contents.js';
import { coversOf } from './covers.js';
import { figureRows } from './figure-rows.js';
import { describesRow, fieldsOfHeading, readHeading } from './headings.js';
import { bookField } from './kinds.js';
import { FileNames } from './names.js';
import { isActual, isPlanned } from './plan-words.js';
import type { BookCell, BookGrid } from './reading.js';
import { factsAround } from './sheet-facts.js';
import { tableFrom } from './table.js';
import type { GridTable } from './table.js';

/*
 * A sheet with a label and one amount on each row (decision 0041, D7): a capital account copied
 * from the page a sponsor sends, under its title. No row of headings stands over it, and none
 * is needed: the labels say what each amount is, and the title says of whom and of which day.
 */

/** The row the lines begin on and the column of their amounts, zero-based; null for any other sheet. */
function linesOf({ rows }: BookGrid): { first: number; amounts: number } | null {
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
  // "Quarter to date", "Budget" or "Company" alone right over the first line is said of the lines, and is no title.
  const above = rows[found.first - 1] ?? [];
  const [only, another] = above.filter(({ kind }) => kind !== 'empty');
  const isPart =
    only !== undefined && another === undefined && above[found.label] === only && isOfPart(only);
  return { first: isPart ? found.first - 1 : found.first, amounts: found.amounts };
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
  const table = tableFrom(grid, lines.first, lines.amounts);
  const rows = figureRows({ table, given: {}, names: new FileNames(), sections: null });
  return rows === null ? null : table;
}

/** Whether such a sheet says of whom it is, or is by its lines the account of somebody. */
export function isOfSomebody(table: GridTable, fileName: string): boolean {
  const { names, labelled } = factsAround(table, 'statement', fileName);
  const hasParty = [...labelled.keys()].some(
    (key) => bookField('statement', key)?.party !== undefined,
  );
  const isNamed = names.some(({ value }) =>
    [isCompanyLike, isFundLike, isVehicleLike].some((isLike) => isLike(value)),
  );
  if (hasParty || isNamed) return true;
  const [label] = table.columns;
  return table.grid.rows.slice(table.header + 1, table.end).some((row) => {
    const cell = row[label?.index ?? 0];
    return (
      cell?.kind === 'text' &&
      fieldsOfHeading('statement', readHeading(cell.text))[0]?.field === 'opening'
    );
  });
}
