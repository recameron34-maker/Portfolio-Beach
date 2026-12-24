import { D } from '@pb/calc';
import type { DecimalValue } from '@pb/calc';
import type { BookFinding } from '@pb/contracts';
import { placeOf } from './columns.js';
import type { Contents } from './contents.js';
import { fieldsOfHeading } from './headings.js';
import { amountIn } from './ledger-form.js';
import type { ColumnUse } from './recognize.js';
import { say, upper } from './say.js';
import { rowsUnder } from './table.js';
import type { GridTable } from './table.js';

/*
 * A distribution in shares (decision 0041, D51). A fund can pay in shares of a company it held,
 * and we sell them some days later. What it paid out is what they were worth on the day they
 * came. What they brought is money of another day, and the difference is ours. A list of them has
 * all of it on one line, so the proceeds were read as paid out on a day on which nothing was sold.
 * The amounts say which column is the value: the shares by the price of that day.
 */

/** "Received on": something came that day. On "Bought on" we paid for it. */
const CAME = /\b(?:received|receipt|distributed|distribution|delivered|came)\b/i;
const SOLD = /\b(?:sold|sale|disposed|disposal)\b/i;

const ZERO = D('0');

/** Whether a column is the product of two others on every line that has all three. */
function areProducts(table: GridTable, value: number, one: number, other: number): boolean {
  const lines = rowsUnder(table).flatMap((row) => {
    const cells = table.grid.rows[row] ?? [];
    const [is, many, price] = [value, one, other].map((at) => amountIn(cells[at]));
    return is && many && price ? [{ is: D(is), of: D(many).times(price) }] : [];
  });
  // A price is written with two decimals, so many shares by it are off by a little.
  const isNear = (is: DecimalValue, of: DecimalValue): boolean =>
    is.minus(of).abs().lte(is.abs().times('0.002').plus('1'));
  return lines.length > 0 && lines.every(({ is, of }) => is.gt(ZERO) && isNear(is, of));
}

/** The first two of some columns whose product another one is, or null. */
function factorsOf(
  table: GridTable,
  value: ColumnUse,
  among: readonly ColumnUse[],
): readonly [ColumnUse, ColumnUse] | null {
  const at = value.column.index;
  for (const [i, one] of among.entries())
    for (const other of among.slice(i + 1))
      if (areProducts(table, at, one.column.index, other.column.index)) return [one, other];
  return null;
}

function leave(use: ColumnUse, reason: string): void {
  delete use.unknown;
  Object.assign(use, { field: null, reason });
}

/** Reads what shares were worth on the day they came as the distribution, and not what they brought. */
export function takeInKind(
  table: GridTable,
  uses: readonly ColumnUse[],
  contentsOf: (use: ColumnUse) => Contents,
): BookFinding[] {
  const at = ({ column }: ColumnUse): number => column.index;
  const [proceeds, another] = uses.filter(({ field }) => field === 'distribution');
  const day = uses.find(({ field }) => field === 'date');
  if (proceeds === undefined || another !== undefined || day === undefined) return [];
  if (proceeds.strength === 'given' || !CAME.test(day.column.heading.text)) return [];
  const sold = uses.find((use) => {
    const { filled, dates } = contentsOf(use);
    const isLater = at(use) > at(day) && at(use) < at(proceeds);
    return isLater && dates * 2 > filled && SOLD.test(use.column.heading.text);
  });
  if (sold === undefined || sold.strength === 'given') return [];
  const numbers = uses.filter((use) => {
    const { filled, numbers: count } = contentsOf(use);
    return at(use) < at(sold) && count * 2 > filled;
  });
  for (const value of numbers) {
    const { column } = value;
    const isPaidIn = fieldsOfHeading('cash_flow', column.heading).some(
      ({ field }) => field === 'contribution',
    );
    if (value.strength === 'given' || isPaidIn) continue;
    const others = numbers.filter((use) => use !== value);
    const [shares, price] = factorsOf(table, value, others) ?? [];
    if (shares === undefined || price === undefined) continue;
    delete value.unknown;
    Object.assign(value, { field: 'distribution', strength: 'strong', reason: null });
    leave(proceeds, `it is what the shares brought on the day in ${placeOf(sold.column)}`);
    leave(sold, 'on that day the shares were sold, and nothing was paid out');
    const message = `${upper(placeOf(column))} is read as the distribution: it is what the shares were worth on the day they came, ${placeOf(shares.column)} by ${placeOf(price.column)}.`;
    return [say('in_kind', 'note', message, 'distribution', column.cell)];
  }
  return [];
}
