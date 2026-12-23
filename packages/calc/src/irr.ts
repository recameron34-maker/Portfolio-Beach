import type { CashFlow, DatedAmount } from './cashflows.js';
import { normalizeFlows } from './cashflows.js';
import { daysBetween, toDayNumber } from './dates.js';
import type { Decimal } from './decimal.js';
import { D, Decimal as Dec, ONE, ZERO, narrow, wide } from './decimal.js';
import type { Crossing, Side } from './irr-search.js';
import { crossings, zeroOf } from './irr-search.js';

export type IrrReason =
  'insufficient_flows' | 'same_sign' | 'no_root' | 'multiple_irr' | 'no_convergence';

/** A rate, or no rate and always the reason why: never a misleading number. */
export type IrrResult =
  | {
      /** Annualized rate as a decimal (0.125 = 12.5%). */
      value: Decimal;
      reason?: undefined;
      /** True when the span from first to last flow is under one year (docs/08 section 3). */
      shortPeriod: boolean;
      /** Passes over the flows in decimals, from the place the search found. */
      iterations: number;
    }
  | { value: null; reason: IrrReason; shortPeriod: boolean; iterations: number };

/** Under this many days from the first flow to the last, a yearly rate says little (docs/08 section 3). */
export const SHORT_PERIOD_DAYS = 365;

export interface IrrOptions {
  /** Day count basis: 365 (default) or 365.25. */
  dayCountBasis?: 365 | 365.25;
  /** The rate to start from, taken when it lies in the bracket the root was found in. */
  initialGuess?: string;
  /**
   * Absolute NPV tolerance, for the halvings: within it, twelve decimal places of the rate are
   * enough. Newton's steps end when the rate itself stands still.
   */
  tolerance?: string;
  /** The most of Newton's steps, never above 12, and then the most halvings. */
  maxIterations?: number;
}

const LOWEST = new Dec('-0.9999');
const HIGHEST = new Dec('100');

/**
 * What a rate is worked out in: 48 digits, for the rounding that builds up on the way. The factor
 * of a flow ten thousand days out is reached by at most twenty thousand multiplications and
 * additions, each rounded in its last digit, so it is right to 43 digits: nine more than the 34 an
 * answer holds.
 */
const Work = Dec.clone({ precision: 48 });

/** Newton's steps before the halvings take over: two are enough for any root that is not flat. */
const NEWTON_STEPS = 12;
/** As near as the growth of a day is brought: a rate of 0.01% or more is right to its 34th digit. */
const SETTLED = new Work('1e-40');
/** Near enough where the value is within the tolerance: twelve decimal places of any rate. */
const CLOSE = new Work('1e-17');
/** What is left of a sum beyond its fortieth digit is rounding: it comes to nothing. */
const NOTHING = new Work('1e-40');
/** More than a growth in floating point can be off the rate it stands for. */
const HAIR = 1e-14;

/** What a day comes to on one side: as a decimal, and as the number the search weighs. */
interface DayTotal {
  readonly day: number;
  readonly amount: Decimal;
  readonly size: number;
}

/** One side of the flows, its days from the last back to the first. */
interface ExactSide extends Side {
  readonly days: readonly DayTotal[];
}

interface DayNet {
  readonly day: number;
  readonly net: Decimal;
}

/**
 * The flows of each day added up, from the last day back to the first. The sums are exact: what
 * rounding left of a day that comes to nothing would count as money.
 */
function netByDay(flows: readonly DatedAmount[]): DayNet[] {
  const nets = new Map<number, Decimal>();
  for (const { date, amount } of flows) {
    const day = toDayNumber(date);
    nets.set(day, (nets.get(day) ?? wide(ZERO)).plus(amount));
  }
  return [...nets].map(([day, net]) => ({ day, net })).sort((a, b) => b.day - a.day);
}

/** The days that bring money in on the whole, or take it out; null when there is none. */
function sideOf(nets: readonly DayNet[], start: number, out: boolean): ExactSide | null {
  const days = nets
    .filter(({ net }) => net.isNegative() === out)
    .map(({ day, net }) => ({ day: day - start, amount: net.abs(), size: net.abs().toNumber() }));
  const last = days[0];
  const first = days[days.length - 1];
  return first && last ? { first: first.day, last: last.day, days } : null;
}

/** The powers of a day's factor, each made of its two halves and kept: no exponential for a flow. */
function powersOf(factor: Decimal): (days: number) => Decimal {
  const known = new Map<number, Decimal>([
    [0, new Work(1)],
    [1, factor],
  ]);
  const power = (days: number): Decimal => {
    const kept = known.get(days);
    if (kept !== undefined) return kept;
    const half = Math.floor(days / 2);
    const made = power(half).times(power(days - half));
    known.set(days, made);
    return made;
  };
  return power;
}

/**
 * What a side is worth on the first day: the sum of amount x factor^day. Worked from the last day
 * back, so a day costs one addition and one multiplication, by the factor of the days between it and
 * the one before.
 */
function worth(side: ExactSide, power: (days: number) => Decimal): Decimal {
  let sum: Decimal = new Work(0);
  let later = side.last;
  for (const { day, amount } of side.days) {
    sum = sum.times(power(later - day)).plus(amount);
    later = day;
  }
  return sum.times(power(later));
}

/** What comes in is worth at a day's factor, and what is left of it after what goes out. */
function valueAt(
  inflows: ExactSide,
  outflows: ExactSide,
  factor: Decimal,
): { coming: Decimal; net: Decimal } {
  const power = powersOf(factor);
  const coming = worth(inflows, power);
  return { coming, net: coming.minus(worth(outflows, power)) };
}

/** What a day discounts by at a growth the search gives. */
const factorAt = (growth: number): Decimal => new Work(1).plus(Math.expm1(-growth));

/**
 * The rate a day's factor stands for. The factor is right to 43 digits, and with it 1 + rate to
 * forty places: what stands beyond them is rounding, so a rate of nothing comes out as zero.
 */
function rateOf(factor: Decimal, basis: number): Decimal {
  const rate = narrow(factor.pow(-basis).minus(1).toDecimalPlaces(40));
  return rate.isZero() ? ZERO : rate;
}

/**
 * The factor of a day at which the net present value is zero, inside the crossing the search found.
 *
 * With days as whole numbers the net present value is a sum of amount x factor^day, so it is solved
 * for the factor with multiplications alone. Newton's steps start from the search's place and take
 * its slope, which decides how fast they close in and never on what: the value they bring to zero is
 * worked out in decimals at every step. When a step leaves the crossing, or they do not settle, it
 * is halved instead, which always ends.
 */
function solve(
  inflows: ExactSide,
  outflows: ExactSide,
  crossing: Crossing,
  start: { growth: number; closing: number },
  tolerance: Decimal,
  maxIterations: number,
): { factor: Decimal | null; passes: number } {
  let passes = 0;
  const pass = (factor: Decimal): { coming: Decimal; net: Decimal } => {
    passes++;
    return valueAt(inflows, outflows, factor);
  };
  // The lower the growth, the higher the factor. The root may lie between a rate looked at and the
  // growth that stands for it, so the crossing is taken a hair wider at both its ends.
  let high = factorAt(crossing.from - HAIR);
  let low = factorAt(crossing.to + HAIR);

  let factor = factorAt(start.growth);
  let before: Decimal | null = null;
  while (passes < Math.min(NEWTON_STEPS, maxIterations)) {
    const { coming, net } = pass(factor);
    if (net.isZero()) return { factor, passes };
    const step = net.div(coming.times(start.closing));
    const next = factor.minus(factor.times(step));
    if (!next.gt(low) || !next.lt(high)) break;
    // The slope stays, so a step is to the one before it what the next would be to this one.
    if (before !== null && step.times(step).div(before).abs().lt(SETTLED)) {
      return { factor: next, passes };
    }
    before = step;
    factor = next;
  }

  for (let halvings = 0; halvings < maxIterations; halvings++) {
    const middle = low.plus(high).div(2);
    const { net } = pass(middle);
    // The tolerance alone says little: where the value is flat, a tenth of a point lies within it.
    const near = net.abs().lte(tolerance) ? CLOSE : SETTLED;
    if (high.minus(low).lt(near)) return { factor: middle, passes };
    if (net.isNegative() === crossing.ahead) low = middle;
    else high = middle;
  }
  return { factor: null, passes };
}

/**
 * XIRR per docs/08 section 3. The flows of a day are added up, a search in floating point finds
 * where the net present value changes its sign on [-0.9999, 100] (`irr-search.ts`), and the rate is
 * solved there in decimals. Returns null (with a reason) rather than a misleading number.
 */
export function xirr(flows: readonly CashFlow[], options: IrrOptions = {}): IrrResult {
  const basis = options.dayCountBasis ?? 365;
  const tolerance = new Dec(options.tolerance ?? '1e-10');
  const none = (reason: IrrReason, shortPeriod: boolean, iterations = 0): IrrResult => ({
    value: null,
    reason,
    shortPeriod,
    iterations,
  });

  const dated = flows.map(({ date, amount }) => ({ date, amount: D(amount) }));
  if (dated.length < 2) return none('insufficient_flows', false);
  const nets = netByDay(dated);
  const last = nets[0];
  const first = nets[nets.length - 1];
  // No time passes between flows on one date: either no rate fits them or every rate does.
  if (!first || !last || first.day === last.day) return none('insufficient_flows', false);
  const shortPeriod = last.day - first.day < SHORT_PERIOD_DAYS;

  // Asked of the flows and not of the days: on a day of both signs the net has only one of them.
  if (!dated.some((f) => f.amount.isNegative()) || !dated.some((f) => f.amount.gt(0))) {
    return none('same_sign', shortPeriod);
  }
  // A day that comes to nothing moves no rate. Counted from one years before the money, the value
  // would only fade, until at a high enough rate it passed for zero.
  const moving = nets.filter(({ net }) => !net.isZero());
  const start = moving[moving.length - 1]?.day ?? 0;
  const inflows = sideOf(moving, start, false);
  const outflows = sideOf(moving, start, true);
  if (inflows === null || outflows === null) return none('no_root', shortPeriod);

  // The sign at a rate, in decimals: the search asks where its own numbers cannot tell.
  const exactSign = (rate: string): number => {
    const factor = new Work(rate).plus(1).pow(new Work(-1).div(basis));
    const { coming, net } = valueAt(inflows, outflows, factor);
    return net.abs().lt(coming.times(NOTHING)) ? 0 : net.comparedTo(0);
  };
  const [crossing, ...others] = crossings(inflows, outflows, basis, exactSign);
  if (crossing === undefined) return none('no_root', shortPeriod);
  if (others.length > 0) return none('multiple_irr', shortPeriod);

  const guess = Math.log1p(new Dec(options.initialGuess ?? '0.1').toNumber()) / basis;
  const { factor, passes } = solve(
    inflows,
    outflows,
    crossing,
    zeroOf(inflows, outflows, crossing, guess),
    tolerance,
    options.maxIterations ?? 200,
  );
  if (factor === null) return none('no_convergence', shortPeriod, passes);
  const value = rateOf(factor, basis);
  // The search looks a hair past both ends to find a rate exactly there; past them there is none.
  if (value.lt(LOWEST) || value.gt(HIGHEST)) return none('no_root', shortPeriod, passes);
  return { value, shortPeriod, iterations: passes };
}

/**
 * NPV of flows at a given annual rate, exposed for tests and the Python cross-check. Worked out from
 * its definition, flow by flow, it is a check on the solver above, which works in another way.
 * ln(1 + rate) is taken once: amount x exp(-t x ln(1 + rate)) is amount x (1 + rate)^(-t).
 */
export function npv(
  flows: readonly CashFlow[],
  rate: Decimal,
  dayCountBasis: 365 | 365.25 = 365,
): Decimal {
  const sorted = normalizeFlows(flows);
  const first = sorted[0];
  if (!first) return ZERO;
  const growth = ONE.plus(rate).ln();
  return sorted.reduce((total, { date, amount }) => {
    const years = new Dec(daysBetween(first.date, date)).div(dayCountBasis);
    return total.plus(amount.times(years.times(growth).neg().exp()));
  }, ZERO);
}
