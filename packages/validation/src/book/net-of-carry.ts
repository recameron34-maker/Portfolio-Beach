import { D } from '@pb/calc';
import type { DecimalValue } from '@pb/calc';
import type { BookFinding } from '@pb/contracts';
import { namedAt } from './columns.js';
import { SPONSORS_SHARE } from './heading-words.js';
import { amountIn } from './ledger-form.js';
import type { ColumnUse } from './recognize.js';
import { say, upper } from './say.js';
import { rowsUnder } from './table.js';
import type { GridTable } from './table.js';

/*
 * A gain before the sponsor's share of it (decision 0041, D51). The standard template of an account
 * has the gains of the quarter on some lines and "Accrued incentive allocation" on one of its own.
 * The record keeps the net gain. Whether the lines give it already the closing balance proves, and
 * without that proof the share stays left out.
 */

/** Amounts in whole units are each rounded by up to a half, over some lines of an account. */
const NEARLY = 2;
const isNear = (one: DecimalValue, other: DecimalValue): boolean =>
  one.minus(other).abs().lte(NEARLY);

/** Counts the sponsor's share with the gain where the accounts come to their closing only so. */
export function countCarry(table: GridTable, uses: ColumnUse[]): BookFinding[] {
  const shares = uses.filter(({ field, reason }) => field === null && reason === SPONSORS_SHARE);
  const of = (field: string): readonly ColumnUse[] => uses.filter((use) => use.field === field);
  const [share] = shares;
  const [opening] = of('opening');
  const [closing] = of('value');
  const gains = of('gainInPeriod');
  if (share === undefined || shares.length > 1 || gains.length === 0) return [];
  if (opening === undefined || closing === undefined) return [];
  /** What each account is off by without the share, beside the share as it is written. */
  const off = rowsUnder(table).flatMap((row) => {
    const cells = table.grid.rows[row] ?? [];
    const at = ({ column }: ColumnUse): string | null => amountIn(cells[column.index]);
    const sum = (field: string, sized: (amount: DecimalValue, use: ColumnUse) => DecimalValue) =>
      of(field).reduce((all, use) => all.plus(sized(D(at(use) ?? '0'), use)), D('0'));
    const [start, end, own] = [at(opening), at(closing), at(share)];
    if (start === null || end === null || own === null || gains.every((use) => at(use) === null))
      return [];
    const isOff = ({ counts }: ColumnUse): boolean => counts !== undefined;
    const size = (amount: DecimalValue, use: ColumnUse): DecimalValue =>
      isOff(use) ? amount.abs().neg() : amount.abs();
    const without = D(start)
      .plus(sum('contributionsInPeriod', size))
      .minus(sum('distributionsInPeriod', size))
      .minus(sum('feesInPeriod', size))
      .plus(sum('gainInPeriod', (amount, use) => (isOff(use) ? amount.abs().neg() : amount)));
    return [{ by: D(end).minus(without), own: D(own) }];
  });
  if (!off.some(({ own }) => own.abs().gt(NEARLY))) return [];
  const isAsWritten = off.every(({ by, own }) => isNear(by, own));
  // "Carried interest" can be written without a minus, as an amount that is taken off.
  const isTakenOff = off.every(({ by, own }) => own.gte(0) && isNear(by, own.neg()));
  if (!isAsWritten && !isTakenOff) return [];
  Object.assign(share, { field: 'gainInPeriod', strength: 'strong', reason: null, also: 'add' });
  if (isTakenOff) share.counts = 'a loss';
  const { cell } = share.column;
  const message = `${upper(namedAt(share.column))} is counted with the gain: the account comes to its closing balance only so.`;
  return [say('gain_net', 'note', message, 'gainInPeriod', cell)];
}
