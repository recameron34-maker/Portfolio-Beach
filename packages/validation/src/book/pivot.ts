import type { BookFinding, BookKind } from '@pb/contracts';
import { contentsOf, isNumber, isNumbered } from './contents.js';
import { PIVOT_FIGURES, PIVOT_ROWS } from './heading-words.js';
import { readHeading } from './headings.js';
import type { Heading } from './headings.js';
import { areNoNames, isTotal } from './no-name.js';
import type { BookCell, BookGrid } from './reading.js';
import { byCells } from './rows-of.js';
import { say } from './say.js';
import { rowsUnder } from './table.js';
import type { GridTable, TableColumn } from './table.js';
import type { TermLists } from './terms.js';

/*
 * A pivot table pasted as values (decision 0041, D51). Beside the rows that it adds up it is left
 * out, because they give the same figures one by one. A file that has nothing else has its figures
 * here alone, so nothing may be said of another sheet: where it has a line for each investment it is
 * read like any list of them, with the vehicle over its companies, and else the words say what it
 * adds up by. "Row Labels" says nothing of the names under it, so the names have to.
 */

export const PIVOT_OF_OTHERS = 'It is a pivot table: it adds up rows that stand on another sheet.';
const PIVOT_OF_ITS_SHEET = 'It is a pivot table: it adds up rows that stand on this sheet as well.';

/** What is known of a pivot beside its cells. */
export interface PivotContext extends TermLists {
  /** No other sheet of the file has rows that it could add up. */
  alone?: boolean;
  /** Another table of its own sheet has them. */
  beside?: boolean;
  /** What a person says it holds. */
  kind?: BookKind | undefined;
}

/** The figures that are sums, by what they are the sum of. */
const SUM_OF = /^(?:sum of|summe von|somme de) (?=\S)/i;

const over = ({ columns }: GridTable, words: RegExp): number =>
  columns.filter(({ heading }) => words.test(heading.text)).length;
const hasItsHeadings = (table: GridTable): boolean =>
  over(table, PIVOT_ROWS) > 0 || over(table, PIVOT_FIGURES) * 2 > table.columns.length;
export const isPivot = (table: GridTable): boolean =>
  table.isUnfolded !== true && hasItsHeadings(table);

/** Rows with a figure beside something else, before a sheet can be what another one adds up. */
const ROWS = 2;
const isRow = (cells: readonly BookCell[]): boolean =>
  cells.filter(({ kind }) => kind !== 'empty').length > 1 && cells.some(isNumber);
/** Whether a sheet has rows that a pivot can add up, or a check can look at. */
export const hasRows = ({ rows }: BookGrid): boolean => rows.filter(isRow).length >= ROWS;
/** The same of one table of a sheet, for a pivot that stands beside it or under it. */
export const canBeAddedUp = (table: GridTable): boolean =>
  !hasItsHeadings(table) &&
  rowsUnder(table).filter((row) => isRow(table.grid.rows[row] ?? [])).length >= ROWS;

/** A heading with other words to know it by. What stands on the sheet is still what a person sees. */
const knownAs = (column: TableColumn, words: string): TableColumn => {
  const heading: Heading = { ...readHeading(words), text: column.heading.text };
  return { ...column, heading };
};

/** What the lines of a pivot are, when they are no investments: "sector", "vehicle", "year". */
function addsUpBy(table: GridTable, lists: TermLists): string | null {
  const [first] = table.columns;
  const contents = first === undefined ? undefined : contentsOf(table).get(first.index);
  return contents === undefined ? null : byCells(contents, lists);
}

/** Whether the lines of a pivot can be read as investments, by what stands on them. */
function areInvestments(table: GridTable, lists: TermLists): boolean {
  const [first] = table.columns;
  const { texts = new Set<string>(), numbers = 0 } =
    first === undefined ? {} : (contentsOf(table).get(first.index) ?? {});
  if (numbers > 0 || texts.size === 0 || areNoNames(texts)) return false;
  // "Sample Beach I" and "Sample Beach II" are as well our own vehicles as the funds of a sponsor.
  const names = [...texts].filter((name) => !isTotal(name));
  return addsUpBy(table, lists) === null && !names.every(isNumbered);
}

/**
 * A pivot as the list it is, with "Row Labels" for the investments and "Sum of Cost" for the cost;
 * null for another table, for one beside the rows it adds up, and for one whose lines are no names
 * of investments. A person who says what it holds has settled all that.
 */
export function asList(table: GridTable, context: PivotContext): GridTable | null {
  const { alone = false, beside = false, kind } = context;
  // With the vehicles across it, what is added up stands over the table and not over each column.
  if (!isPivot(table) || (over(table, SUM_OF) === 0 && kind === undefined)) return null;
  const [first, ...others] = table.columns;
  if (first === undefined || !(PIVOT_ROWS.test(first.heading.text) || first.heading.text === ''))
    return null;
  if (kind === undefined && !(alone && !beside && areInvestments(table, context))) return null;
  const columns = others.map((column) => {
    const { text } = column.heading;
    return SUM_OF.test(text) ? knownAs(column, text.replace(SUM_OF, '')) : column;
  });
  return { ...table, columns: [knownAs(first, 'Investment'), ...columns], isUnfolded: true };
}

/** Why a pivot is left out: beside other sheets for the rows they have, and alone for what it is. */
export function leavePivot(table: GridTable, context: PivotContext): BookFinding {
  if (context.beside === true) return say('no_records', 'note', PIVOT_OF_ITS_SHEET);
  if (context.alone !== true) return say('no_records', 'note', PIVOT_OF_OTHERS);
  const by = addsUpBy(table, context);
  return say(
    'no_records',
    'note',
    by === null
      ? 'It is a pivot table: it adds up rows that are not in this file, so nothing on it is read. If it has a line for each investment, say what they are to have them read.'
      : `It is a pivot table: it adds its figures up by ${by}, without a line for each investment, so there is nothing to record from it.`,
  );
}
