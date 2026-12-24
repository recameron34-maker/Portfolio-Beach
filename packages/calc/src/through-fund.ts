import type { IsoDate } from './dates.js';
import type { Decimal, DecimalInput } from './decimal.js';
import { CalcError, D, ZERO, travels, wide } from './decimal.js';

/*
 * Our part of what a fund holds (docs/08 section 27, rule 27.3, decision 0041 D27). It is an
 * estimate, for a list of companies whoever holds them: the fund's own value is in the NAV
 * already, so nothing of this is ever added to it.
 */

export interface HeldThroughFund {
  /** What our pools have committed to the fund and hold on the date; a client's own account is not ours. */
  commitments: readonly { amount: DecimalInput; currency: string }[];
  /** What the fund closed at; null while nobody has given it. */
  finalSize: DecimalInput | null;
  /** The currency of the fund, which its size is in. */
  currency: string;
  /** What the fund last stated of the company on or before the date; null while it has stated nothing. */
  stated: { asOf: IsoDate; value: DecimalInput | null; cost: DecimalInput | null } | null;
  /** The last day on or before the date for which the fund stated figures of any company. */
  fundStatedOn: IsoDate | null;
}

/** Why there is no estimate, in the order they are asked in: the first one is the first to settle. */
export const NO_PART_REASONS = [
  'no_commitment',
  'no_final_size',
  'other_currency',
  'above_final_size',
  'not_stated',
  'no_longer_stated',
] as const;
export type NoPart = (typeof NO_PART_REASONS)[number];

export interface PartThroughFund {
  /** What our commitments are of the fund's final size. */
  share: string | null;
  /** That share of the value and of the cost the fund states, each worked out in one step. */
  value: string | null;
  cost: string | null;
  /** Why the value is open; null when it is not. */
  reason: NoPart | null;
}

const invalid = (message: string): CalcError => new CalcError(message, 'invalid_commitment');

/** Rule 27.3. Every answer is given as it travels. */
export function partThroughFund(held: HeldThroughFund): PartThroughFund {
  const size = held.finalSize === null ? ZERO : D(held.finalSize);
  if (size.lt(ZERO)) throw invalid('the size of a fund cannot be below zero');
  let ours: Decimal = ZERO;
  for (const { amount } of held.commitments) {
    if (D(amount).lt(ZERO)) throw invalid('a commitment cannot be below zero');
    ours = ours.plus(amount);
  }
  const none = (reason: NoPart): PartThroughFund => ({
    share: null,
    value: null,
    cost: null,
    reason,
  });
  if (ours.isZero()) return none('no_commitment');
  if (size.isZero()) return none('no_final_size');
  if (held.commitments.some(({ currency }) => currency !== held.currency))
    return none('other_currency');
  if (ours.gt(size)) return none('above_final_size');

  const partOf = (whole: DecimalInput): string => travels(wide(ours).times(whole).div(wide(size)));
  const share = partOf('1');
  const { stated } = held;
  if (stated === null) return { ...none('not_stated'), share };
  // A fund's report names all it holds: a company that is not in the last one is not counted on.
  if (held.fundStatedOn !== null && stated.asOf < held.fundStatedOn)
    return { ...none('no_longer_stated'), share };
  return {
    share,
    value: stated.value === null ? null : partOf(stated.value),
    cost: stated.cost === null ? null : partOf(stated.cost),
    reason: stated.value === null ? 'not_stated' : null,
  };
}
