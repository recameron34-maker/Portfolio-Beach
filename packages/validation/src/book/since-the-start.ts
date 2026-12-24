import { D } from '@pb/calc';
import { ZERO, grainOf, lastPlaceOf, rowsWith } from './adds-up.js';
import type { Amount } from './adds-up.js';
import { WORKED_OUT } from './heading-words.js';
import { fieldsOfHeading } from './headings.js';
import { IN_PERIOD } from './moved-between.js';
import type { ColumnUse } from './recognize.js';
import type { GridTable } from './table.js';

/*
 * Totals since the start, and nothing of a period (decision 0041, D7 and D51). A list of
 * investments with what was invested, what came back, the gain and the value has the headings of a
 * capital account statement, where the first two are those of a quarter. In a statement the value
 * is mostly what the account began the quarter with. In the list it is made of the others alone:
 * what was paid and the gain are the value, or the multiple is what came back and the value over
 * what was paid.
 */

/** One row in so many units of what its amounts are whole in adds up by no accident. */
const NO_ACCIDENT = 100;
const FEES_TO_DATE =
  'it gives the fees since the start, and a statement keeps the ones of its period';

/** Takes the amounts of a statement for totals to date where the account began with nothing. */
export function takeSinceTheStart(table: GridTable, uses: readonly ColumnUse[]): void {
  const of = (...fields: string[]): ColumnUse[] =>
    uses.filter(({ field }) => field !== null && fields.includes(field));
  const paid = [...of('contributionsInPeriod', 'paidIn'), ...uses.filter(isPaidElsewhere)][0];
  const [value] = of('value');
  const isOpen = of('gainInPeriod', 'feesInPeriod').length > 0 && of('opening').length === 0;
  if (value === undefined || paid === undefined || !isOpen) return;
  const back = of('distributionsInPeriod', 'distributions');
  const places = (own: readonly ColumnUse[]): number[] => own.map(({ column }) => column.index);
  const at = { paid: paid.column.index, back: places(back), value: value.column.index };
  const [gains, fees] = [places(of('gainInPeriod')), places(of('feesInPeriod'))];
  const [multiple] = places(of('statedMultiple'));
  const isTotal =
    (gains.length > 0 && isMadeOf(table, { ...at, gains, fees })) ||
    (multiple !== undefined && isMultipleOf(table, { ...at, multiple }));
  if (!isTotal) return;
  for (const use of uses) {
    if (use.strength === 'given') continue;
    const total = [...IN_PERIOD].find(([, period]) => period === use.field)?.[0];
    if (total !== undefined && of(total).length === 0) use.field = total;
    if (use.field === 'gainInPeriod') Object.assign(use, { field: null, reason: WORKED_OUT });
    if (use.field === 'feesInPeriod') Object.assign(use, { field: null, reason: FEES_TO_DATE });
  }
}

/** "Invested" and "Cost" are no words of a statement, and say what was paid for an investment. */
const isPaidElsewhere = ({ field, unknown, column }: ColumnUse): boolean =>
  field === null &&
  unknown === true &&
  fieldsOfHeading('holding', column.heading).some(
    ({ field: own, strength }) => strength === 'strong' && (own === 'paidIn' || own === 'cost'),
  );

interface At {
  paid: number;
  back: readonly number[];
  value: number;
}

/** Whether most rows give as their value what was paid and the gain, less what came back. */
function isMadeOf(
  table: GridTable,
  { paid, back, value, gains, fees }: At & { gains: readonly number[]; fees: readonly number[] },
): boolean {
  const rows = rowsWith(table, [paid, ...gains, ...back, ...fees, value]);
  const amounts = rows.flat();
  const off = lastPlaceOf(amounts);
  // What was paid is written with a minus in some lists, down the whole column.
  const isLess = rows.every(([first = ZERO]) => first.lte(ZERO));
  const total = (own: readonly Amount[]): Amount =>
    own.reduce((so, amount) => so.plus(amount), ZERO);
  const isMade = (row: readonly Amount[]): boolean => {
    const [first = ZERO] = row;
    const gain = total(row.slice(1, 1 + gains.length));
    const backAt = 1 + gains.length;
    const came = total(row.slice(backAt, backAt + back.length)).abs();
    const cost = total(row.slice(backAt + back.length, -1)).abs();
    const all = (isLess ? first.neg() : first).plus(gain);
    const last = row.at(-1) ?? ZERO;
    // The gain can be before the fees or after them, and of what was sold or of what is left.
    return [ZERO, came].some((less) =>
      [ZERO, cost].some((more) => all.minus(less).minus(more).minus(last).abs().lte(off)),
    );
  };
  const told = rows.filter((row) => !(row[0] ?? ZERO).isZero() && !(row.at(-1) ?? ZERO).isZero());
  const made = told.filter(isMade);
  if (made.length * 2 < told.length || made.length === 0) return false;
  if (made.length > 1) return true;
  const least = grainOf(amounts).times(NO_ACCIDENT);
  return made.some((row) => (row.at(-1) ?? ZERO).abs().gte(least));
}

/** Whether most rows give as their multiple what came back and the value over what was paid. */
function isMultipleOf(
  table: GridTable,
  { paid, back, value, multiple }: At & { multiple: number },
): boolean {
  const rows = rowsWith(table, [multiple, paid, ...back, value]).filter(
    ([, first = ZERO]) => !first.isZero(),
  );
  const step = lastPlaceOf(rows.flatMap(([stated = ZERO]) => stated));
  // "2x" is too coarse to say anything.
  if (rows.length === 0 || step.gte('1')) return false;
  const off = step.lt('0.005') ? D('0.005') : step;
  const alike = rows.filter(([stated = ZERO, first = ZERO, ...others]) =>
    others
      .reduce((so, amount) => so.plus(amount.abs()), ZERO)
      .div(first.abs())
      .minus(stated)
      .abs()
      .lte(off),
  );
  return alike.length * 2 >= rows.length;
}
