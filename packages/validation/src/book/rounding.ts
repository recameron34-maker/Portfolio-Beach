import { D } from '@pb/calc';
import type { DecimalValue } from '@pb/calc';

/*
 * What rounding can leave between a total and the figures it is of (decision 0041, D23). A
 * difference that rounding is said to explain is one that nobody looks at, so the bound is what
 * rounding does and not the most it could ever do.
 */

/** Below half a cent there is no difference: money is kept to the cent. */
export const HALF_A_CENT = D('0.005');

/**
 * How far the sum of some figures can be from the true one when each was rounded to a place: half
 * of that place for each, while they are three at the most. Many never all fall the same way, so
 * more than three leave no more than three standard deviations of their sum, which is half the
 * square root of three for each. Of sixty figures in thousands that is 7,000 and not 30,000: a
 * position of 25,000 that is missing is no rounding.
 */
export function roundingLeft(figures: number, place: DecimalValue | string): DecimalValue {
  const count = D(String(figures));
  const most = figures > 3 ? count.times('3').sqrt() : count;
  return most.times(place).div('2');
}
