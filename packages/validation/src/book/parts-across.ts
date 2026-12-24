import { D } from '@pb/calc';
import { isNumbered } from './contents.js';
import type { FileNames } from './names.js';
import type { BookCell } from './reading.js';
import { isTotalName } from './rows.js';
import { oneInvestment } from './rows-of.js';
import { rowsUnder } from './table.js';
import type { GridTable, TableColumn } from './table.js';
import { numberParts } from './values.js';

/*
 * Parts of one investment beside their total (decision 0041, D51): "Common | Preferred | Total",
 * "Class A | Class B | Total", "Domestic | International | Total". Beside the names of several
 * companies a total is worked out and left out. Beside the parts of one it is the figure itself,
 * and the first of the parts was read in its place, or each of them as a company.
 */

type Amount = ReturnType<typeof D>;
/** A column of figures, with the words of its heading that say whose or which they are. */
export interface Beside {
  column: TableColumn;
  beside: string;
}

/** The kinds of parts, each with its letter or its number: "Class A", "Tranche 2". */
const A_PART = /^(?:class|series|tranche|round|phase|part|lot|closing|leg)\b/i;
/** What the total of some parts is called besides: a row of a list is never told by these words. */
const ALL_OF_IT = /^(?:all|combined|overall|together|aggregate|whole|consolidated)$/i;
const isWhole = (text: string): boolean => isTotalName(text) || ALL_OF_IT.test(text.trim());

function amountOf(cell: BookCell | undefined): Amount | null {
  if (cell === undefined || cell.percent) return null;
  if (cell.kind === 'number') return D(cell.text);
  const parts = cell.kind === 'text' ? numberParts(cell.text) : null;
  const said = parts?.point ?? parts?.comma ?? null;
  return parts === null || said === null || parts.suffix !== null ? null : D(said);
}

/** Whether some columns add up to another one, to within a hundredth, on half of the rows that have all of them. */
function addUp(table: GridTable, parts: readonly TableColumn[], total: TableColumn): boolean {
  let [all, right] = [0, 0];
  for (const row of rowsUnder(table)) {
    const amountIn = ({ index }: TableColumn): Amount | null =>
      amountOf(table.grid.rows[row]?.[index]);
    const [whole, amounts] = [amountIn(total), parts.map(amountIn)];
    const some = amounts.flatMap((amount) => amount ?? []);
    if (whole === null || whole.isZero() || some.length === 0) continue;
    all += 1;
    const sum = some.reduce((one, other) => one.plus(other), D('0'));
    if (sum.minus(whole).abs().times(100).lte(whole.abs())) right += 1;
  }
  return right > 0 && right * 2 >= all;
}

/**
 * The total that gives the figures of the one investment a table is of, when the columns beside it
 * are its parts; null when they can be investments. `areNames` holds the words that no list knows,
 * which are taken for names unless something over the table has the name they are parts of.
 */
export function totalOfParts(
  table: GridTable,
  columns: readonly Beside[],
  areNames: ReadonlySet<string>,
  isSomebody: (name: string, names: FileNames) => boolean,
  names: FileNames,
): TableColumn | null {
  const [total, ...others] = columns.filter(({ beside }) => isWhole(beside));
  const parts = columns.filter(({ beside }) => !isWhole(beside));
  if (total === undefined || others.length > 0 || parts.length < 2) return null;
  const could = parts.filter(({ beside }) => areNames.has(beside));
  if (could.some(({ beside }) => isSomebody(beside, names))) return null;
  // "Fund II" is one of our vehicles in short, and "Class II" is a part of one.
  if (parts.some(({ beside }) => isNumbered(beside) && !A_PART.test(beside.trim()))) return null;
  const one = could.length === 0 ? null : oneInvestment(table, '');
  if (could.length > 0 && (one === null || one.isTab)) return null;
  const isTheirs = addUp(
    table,
    parts.map(({ column }) => column),
    total.column,
  );
  return isTheirs ? total.column : null;
}
