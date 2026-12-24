import type { CashFlow } from './cashflows.js';
import type { Decimal, DecimalInput } from './decimal.js';
import { D, ZERO, toDecimalString } from './decimal.js';
import type { IrrReason } from './irr.js';
import { xirr } from './irr.js';
import { dpi, moic, rvpi, tvpi } from './multiples.js';
import type { PaymentsBasis } from './payments.js';

/*
 * Pooled gross returns over a set of positions (docs/08 sections 2 and 3): the one rule behind
 * every pooled view (a vehicle, a sponsor, a client slice, the whole portfolio, an entry metric
 * cohort). The caller sums what it holds, each position on one date (value.ts: typed flows on the
 * server, travelling rows in a page); the multiples and the IRR with its flag are decided here.
 */

/** Why an IRR is missing, or that its period is short (docs/08 section 3); null for a plain rate. */
export type IrrFlag =
  | 'short_period'
  | 'no_valuation'
  | 'payments_missing'
  | 'undated_flows'
  | 'rate_missing'
  | IrrReason
  | null;

/**
 * The gross IRR over signed flows that already end in the NAV, and its flag. While something
 * still held has no Locked mark the NAV is not calculable, and an IRR without it would be an
 * invented number, so there is none (`no_valuation`). Nor is there one while a payment behind the
 * figures is not on record (`payments_missing`) or known only within a total (`undated_flows`,
 * docs/08 section 18), nor while an amount it runs over waits for an exchange rate
 * (`rate_missing`, section 19): said last, since a rate alone would not close the others.
 */
export function flaggedIrr(
  signed: readonly CashFlow[],
  navCalculable: boolean,
  payments: PaymentsBasis,
  isRateMissing = false,
): { grossIrr: Decimal | null; irrFlag: IrrFlag } {
  if (!navCalculable) return { grossIrr: null, irrFlag: 'no_valuation' };
  if (payments === 'missing') return { grossIrr: null, irrFlag: 'payments_missing' };
  if (payments === 'stated') return { grossIrr: null, irrFlag: 'undated_flows' };
  if (isRateMissing) return { grossIrr: null, irrFlag: 'rate_missing' };
  const irr = signed.length >= 2 ? xirr(signed) : null;
  if (irr === null) return { grossIrr: null, irrFlag: 'insufficient_flows' };
  if (irr.value === null) return { grossIrr: null, irrFlag: irr.reason };
  return { grossIrr: irr.value, irrFlag: irr.shortPeriod ? 'short_period' : null };
}

/**
 * The sum of a figure over the positions of a pool. One position that does not have it leaves the
 * pool without it: never a partial sum.
 */
export function sumOfAll(values: readonly (Decimal | null)[]): Decimal | null {
  return values.reduce<Decimal | null>(
    (acc, value) => (acc === null || value === null ? null : acc.plus(value)),
    ZERO,
  );
}

/** What a pool sums before its returns are worked out. */
export interface PoolTotals {
  /** How many positions are pooled; a pool of none has no figure at all. */
  count: number;
  /**
   * The contributions paid in, as a positive sum. Fees and expenses are not invested capital. Null
   * while one position holds a value and no payment before it is known.
   */
  contributions: DecimalInput | null;
  /** The distributions, interest, principal and recallable distributions received; null likewise. */
  distributions: DecimalInput | null;
  /** The value on the date, what is still owed after a sale included; null while one position has none. */
  nav: DecimalInput | null;
  /** What each position's own IRR runs over (`returnFlows`), taken together: its value among them. */
  flows: readonly CashFlow[];
  /** How the payments are known, as the least known among the positions (docs/08 section 18). */
  payments: PaymentsBasis;
  /**
   * There while a value, or an amount the IRR runs over, waits for an exchange rate (section 19):
   * whether each position has a value in its own currency, so that a NAV that is open waits for a
   * rate and for no mark.
   */
  rateMissing?: { isValued: boolean };
}

/** What a pool comes to but for its return, which costs more to work out than all the rest. */
export interface PooledMultiples {
  count: number;
  invested: Decimal | null;
  distributions: Decimal | null;
  nav: Decimal | null;
  dpi: Decimal | null;
  rvpi: Decimal | null;
  tvpi: Decimal | null;
  grossMoic: Decimal | null;
}

export interface PooledReturns extends PooledMultiples {
  grossIrr: Decimal | null;
  irrFlag: IrrFlag;
}

/**
 * Pooled returns: the multiples over the sums, and the IRR over the flows of every position, each
 * ending in its own value on the date that is counted from (docs/08 section 2). Pooled flows can
 * change sign more than once, so the IRR flag matters.
 *
 * A pool of no position has nothing to pool: every figure is null, never 0, and the flag says
 * why. A NAV that is not calculable leaves RVPI, TVPI, MOIC and the IRR not calculable too:
 * counting the unmarked position as 0 would understate NAV and invent the rest. The same holds for
 * what was paid in and what was received.
 */
export function pooledReturns(totals: PoolTotals): PooledReturns {
  const multiples = pooledMultiples(totals);
  const { count, flows, payments, rateMissing } = totals;
  const rate: Pick<PooledReturns, 'grossIrr' | 'irrFlag'> =
    count === 0
      ? { grossIrr: null, irrFlag: 'insufficient_flows' }
      : flaggedIrr(
          flows,
          rateMissing?.isValued ?? multiples.nav !== null,
          payments,
          rateMissing !== undefined,
        );
  return { ...multiples, ...rate };
}

/** The same without the IRR, for whoever does not show it. */
export function pooledMultiples(
  totals: Pick<PoolTotals, 'count' | 'contributions' | 'distributions' | 'nav'>,
): PooledMultiples {
  if (totals.count === 0) {
    return {
      count: 0,
      invested: null,
      distributions: null,
      nav: null,
      dpi: null,
      rvpi: null,
      tvpi: null,
      grossMoic: null,
    };
  }
  const read = (value: DecimalInput | null): Decimal | null => (value === null ? null : D(value));
  const contributions = read(totals.contributions);
  const nav = read(totals.nav);
  const invested = contributions === null || contributions.isZero() ? null : contributions;
  const distributions = invested === null ? null : read(totals.distributions);
  const whole = invested === null || distributions === null || nav === null;
  return {
    count: totals.count,
    invested,
    distributions,
    nav,
    dpi: invested === null || distributions === null ? null : dpi(distributions, invested),
    rvpi: invested === null || nav === null ? null : rvpi(nav, invested),
    tvpi: whole ? null : tvpi(distributions, nav, invested),
    grossMoic: whole ? null : moic(distributions, nav, invested),
  };
}

/** Pooled returns as they travel (docs/08 section 1): every figure a decimal string, null stays null. */
export interface PooledFigures {
  count: number;
  invested: string | null;
  distributions: string | null;
  nav: string | null;
  dpi: string | null;
  rvpi: string | null;
  tvpi: string | null;
  grossMoic: string | null;
  grossIrr: string | null;
  irrFlag: IrrFlag;
}

export type PooledMultipleFigures = Omit<PooledFigures, 'grossIrr' | 'irrFlag'>;

export const pooledFigures = (pooled: PooledReturns): PooledFigures => ({
  ...pooledMultipleFigures(pooled),
  grossIrr: toDecimalString(pooled.grossIrr),
  irrFlag: pooled.irrFlag,
});

export function pooledMultipleFigures(pooled: PooledMultiples): PooledMultipleFigures {
  return {
    count: pooled.count,
    invested: toDecimalString(pooled.invested),
    distributions: toDecimalString(pooled.distributions),
    nav: toDecimalString(pooled.nav),
    dpi: toDecimalString(pooled.dpi),
    rvpi: toDecimalString(pooled.rvpi),
    tvpi: toDecimalString(pooled.tvpi),
    grossMoic: toDecimalString(pooled.grossMoic),
  };
}
