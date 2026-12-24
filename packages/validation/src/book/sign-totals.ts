import { D } from '@pb/calc';
import type { DecimalValue } from '@pb/calc';

/*
 * The two sums under a ledger that has one column for all its amounts (decision 0041, D51): "Paid
 * out" is what the negative ones add up to and "Received" the positive ones. Neither says "total",
 * and no line over them has such an amount, so they were read as two more flows of an unknown type.
 */

export interface LedgerLine {
  /** Zero-based. */
  row: number;
  amount: DecimalValue;
  /** It gives no day and names nobody, as a sum does. */
  isBare: boolean;
}

export type Sign = 'negative' | 'positive';

/** The lines at the end of a ledger that add up all its amounts of one sign, whatever sign they have. */
export function sumsBySign(lines: readonly LedgerLine[]): ReadonlyMap<number, Sign> {
  const found = new Map<number, Sign>();
  const last = lines.findLastIndex(({ isBare }) => !isBare);
  const moved = lines.slice(0, last + 1).filter(({ isBare }) => !isBare);
  for (const sign of ['negative', 'positive'] as const) {
    const own = moved.filter(({ amount }) => (sign === 'negative' ? amount.lt(0) : amount.gt(0)));
    if (own.length < 2) continue;
    const sum = own.reduce((so, { amount }) => so.plus(amount), D('0')).abs();
    for (const { row, amount } of lines.slice(last + 1))
      if (amount.abs().eq(sum)) found.set(row, sign);
  }
  return found;
}
