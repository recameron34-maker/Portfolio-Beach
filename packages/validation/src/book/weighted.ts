import { D } from '@pb/calc';
import type { BookFinding } from '@pb/contracts';
import { amountIn } from './ledger-form.js';
import { counted, say } from './say.js';
import type { GridTable } from './table.js';

/*
 * A value worked out from several (decision 0041, D51). A valuation gives one line for each method
 * with its weight, "Market multiple 70%" and "Discounted cash flow 30%", and a last line for the
 * result, "Weighted 100%". Only the result is the value: three values of one company on one day
 * would leave the last one written to win.
 */

/** Headings of the column that says how much of the value a line stands for. */
const WEIGHTS: ReadonlySet<string> = new Set(['weight', 'weighting', 'weight %', '% weight']);

/** A line with a value, and whose it is: the same company, vehicle and day have the same key. */
export interface ValueLine {
  /** The row of the grid. */
  row: number;
  of: string;
  value: string;
  /** How the value was come to, where a column says so. */
  method: string | null;
}

/** Said of a line that another line of the sheet is worked out from. */
export const partOf = (row: number): string =>
  `It is one of the methods the value in row ${row + 1} is weighted from.`;

const HALF = 0.005;

/** The lines that only go into another one, each with the row that gives what they come to. */
export function partsOfAWeight(
  table: GridTable,
  lines: readonly ValueLine[],
): ReadonlyMap<number, number> {
  const parts = new Map<number, number>();
  const column = table.columns.find(({ heading }) =>
    WEIGHTS.has(heading.text.trim().toLowerCase()),
  );
  if (column === undefined) return parts;
  const weightOf = (row: number): string | null => {
    const cell = table.grid.rows[row]?.[column.index];
    const said = cell === undefined ? null : amountIn(cell);
    if (said === null) return null;
    // "70" under "Weight %" is as much as 70%.
    return D(said).abs().gt(1) ? D(said).div(100).toFixed() : said;
  };
  for (const of of new Set(lines.map((line) => line.of))) {
    const own = lines.flatMap((line) => {
      const weight = line.of === of ? weightOf(line.row) : null;
      return weight === null ? [] : [{ ...line, weight }];
    });
    const whole = own.filter(({ weight }) => D(weight).eq(1));
    const some = own.filter(({ weight }) => D(weight).lt(1));
    const [result] = whole;
    if (result === undefined || whole.length !== 1 || some.length < 2) continue;
    const sum = some.reduce((all, { weight }) => all.plus(weight), D('0'));
    const worth = some.reduce((all, { weight, value }) => all.plus(D(weight).times(value)), D('0'));
    // The rows prove it: the weights make a whole, and the values by their weights the result.
    const isWhole = sum.minus(1).abs().lte(HALF);
    const isResult = worth.minus(result.value).abs().lte(D(result.value).abs().times(HALF));
    if (isWhole && isResult) for (const { row } of some) parts.set(row, result.row);
  }
  return parts;
}

/**
 * The lines that each give a value of the same investment on the same day by another method, where
 * nothing says which of them is the value: how many there are, by row.
 */
export function valuesByMethod(lines: readonly ValueLine[]): ReadonlyMap<number, number> {
  const open = new Map<number, number>();
  for (const of of new Set(lines.map((line) => line.of))) {
    const own = lines.filter((line) => line.of === of);
    const methods = new Set(own.flatMap(({ method }) => method ?? []));
    const values = new Set(own.map(({ value }) => value));
    if (methods.size < own.length || own.length < 2 || values.size < 2) continue;
    for (const { row } of own) open.set(row, own.length);
  }
  return open;
}

export const sayMethods = (count: number): BookFinding =>
  say(
    'several_values',
    'error',
    `The sheet gives ${counted(count, 'value')} of this investment for the same day, one for each method, and does not say which is the value. Leave out the rows that are not.`,
    'value',
  );
