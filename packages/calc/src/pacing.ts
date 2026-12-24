import type { Decimal, DecimalInput } from './decimal.js';
import { CalcError, D, ONE, ZERO, heldAsItTravels, travels, wide } from './decimal.js';

/*
 * Pacing and exposure targets (docs/08 section 14, decision 0033): what the record holds set
 * beside a plan and beside target ranges. Actuals against a plan only: nothing here forecasts a
 * call, a distribution or a NAV. The plan and the ranges are configuration (config/pacing.json),
 * never code. Both rules answer as the figures travel (decimal strings, section 1), so the API
 * and a page work them out by one rule; a figure that is missing says why and is never a zero,
 * and amounts in two currencies are never added.
 */

/** Why a year, or the total, has no planned amount, difference or share; the first that applies. */
export const PACING_REASONS = ['plan_in_another_currency', 'no_plan', 'zero_plan'] as const;
export type PacingReason = (typeof PACING_REASONS)[number];

export interface PacingCommitment {
  /** The vintage of the commitment's fund, a year of four digits; null when the record has none. */
  vintage: number | null;
  /** The commitment's amount as recorded, never below zero. */
  amount: DecimalInput;
  currency: string;
}

export interface PacingPlan {
  currency: string;
  /** The planned amount by vintage year ("2024"), never below zero. */
  years: Readonly<Record<string, DecimalInput>>;
}

export interface PacingInput {
  /** The currency of the answer: the vehicle's. Nothing in another currency is added to it. */
  currency: string;
  commitments: readonly PacingCommitment[];
  /** The plan of the vehicle; null when config has none for it. */
  plan: PacingPlan | null;
}

export interface PacingFigures {
  committed: string | null;
  planned: string | null;
  /** Committed less planned: above zero is over the plan. */
  difference: string | null;
  /** Committed over planned, at the ten places a result travels with. */
  shareOfPlan: string | null;
  reason: PacingReason | null;
}

export interface PacingYear extends PacingFigures {
  year: number;
  /** Zero for a plan year with no commitment: nothing committed is a fact of the record. */
  committed: string;
}

export interface PacingAnswer {
  currency: string;
  /** Every year with a commitment or a plan figure, earliest first. */
  years: PacingYear[];
  /** Over the years with a plan figure only, so the share compares like with like. */
  total: PacingFigures & { plannedYears: number };
  /** Every commitment placed in a year, whether the year has a plan or not. */
  committedAllYears: string;
  /** What is in no year: never placed by a date, never converted. */
  apart: { noVintage: { count: number; amount: string }; otherCurrency: { count: number } };
}

const YEAR_KEY = /^[1-9][0-9]{3}$/;

const refusal =
  (code: string) =>
  (message: string): CalcError =>
    new CalcError(message, code);
const pacingInput = refusal('invalid_pacing_input');
const pacingPlan = refusal('invalid_pacing_plan');
const exposureInput = refusal('invalid_exposure_input');
const exposureRanges = refusal('invalid_exposure_ranges');

/** The exact quotient, rounded once to the ten places it travels with. */
const quotient = (part: Decimal, whole: Decimal): string => travels(wide(part).div(wide(whole)));

const isVintage = (year: number): boolean => Number.isInteger(year) && year >= 1000 && year <= 9999;

/** Rule 14.1: the commitments of one vehicle by vintage year, beside its plan. */
export function pacingByVintage(input: PacingInput): PacingAnswer {
  // The plan is read first and whole, so a bad one is refused whatever else is given.
  const plan = new Map<number, Decimal>();
  for (const [key, raw] of Object.entries(input.plan?.years ?? {})) {
    if (!YEAR_KEY.test(key)) throw pacingPlan(`not a vintage year: ${key}`);
    const amount = D(raw);
    if (amount.lt(ZERO)) throw pacingPlan(`the plan of ${key} is below zero`);
    plan.set(Number(key), amount);
  }
  const compared = input.plan !== null && input.plan.currency === input.currency;
  const missing: PacingReason =
    input.plan !== null && !compared ? 'plan_in_another_currency' : 'no_plan';

  const byYear = new Map<number, Decimal>();
  let placed = ZERO;
  let unplaced = ZERO;
  let noVintage = 0;
  let otherCurrency = 0;
  for (const commitment of input.commitments) {
    const amount = D(commitment.amount);
    if (amount.lt(ZERO)) throw pacingInput('a commitment cannot be below zero');
    const { vintage } = commitment;
    if (vintage !== null && !isVintage(vintage))
      throw pacingInput(`not a vintage year: ${String(vintage)}`);
    if (commitment.currency !== input.currency) {
      otherCurrency += 1;
    } else if (vintage === null) {
      noVintage += 1;
      unplaced = unplaced.plus(amount);
    } else {
      byYear.set(vintage, (byYear.get(vintage) ?? ZERO).plus(amount));
      placed = placed.plus(amount);
    }
  }

  const figures = (committed: Decimal, planned: Decimal | undefined): PacingFigures =>
    planned === undefined
      ? {
          committed: travels(committed),
          planned: null,
          difference: null,
          shareOfPlan: null,
          reason: missing,
        }
      : {
          committed: travels(committed),
          planned: travels(planned),
          difference: travels(committed.minus(planned)),
          shareOfPlan: planned.isZero() ? null : quotient(committed, planned),
          reason: planned.isZero() ? 'zero_plan' : null,
        };

  const planOf = (year: number): Decimal | undefined => (compared ? plan.get(year) : undefined);
  const years = [...new Set([...byYear.keys(), ...plan.keys()])].sort((a, b) => a - b);
  const inPlan = years.filter((year) => planOf(year) !== undefined);
  const committedOf = (year: number): Decimal => byYear.get(year) ?? ZERO;
  const sum = (amounts: readonly Decimal[]): Decimal =>
    amounts.reduce((total, amount) => total.plus(amount), ZERO);

  return {
    currency: input.currency,
    years: years.map((year) => {
      const committed = committedOf(year);
      return { year, ...figures(committed, planOf(year)), committed: travels(committed) };
    }),
    total:
      inPlan.length === 0
        ? {
            plannedYears: 0,
            committed: null,
            planned: null,
            difference: null,
            shareOfPlan: null,
            reason: missing,
          }
        : {
            plannedYears: inPlan.length,
            ...figures(sum(inPlan.map(committedOf)), sum(inPlan.map((year) => plan.get(year)!))),
          },
    committedAllYears: travels(placed),
    apart: {
      noVintage: { count: noVintage, amount: travels(unplaced) },
      otherCurrency: { count: otherCurrency },
    },
  };
}

export type ExposureStatus = 'below' | 'within' | 'above';

/** Why a line has no status; the first that applies. */
export const EXPOSURE_REASONS = ['no_base', 'no_amount', 'no_range', 'unplaced'] as const;
export type ExposureReason = (typeof EXPOSURE_REASONS)[number];

export interface ExposureLineInput {
  /** The bucket of one dimension, each listed once: a taxonomy code, or what the reader names a bucket without one. */
  key: string;
  /** The bucket's part of the base, never below zero; null when it holds no figure. */
  amount: DecimalInput | null;
  /** What has no bucket on record: any of the others may be where it belongs. */
  unplaced?: boolean;
}

/** A target range as shares of the base from 0 to 1; a floor, a ceiling or both. */
export interface ExposureRange {
  low: DecimalInput | null;
  high: DecimalInput | null;
}

export interface ExposureLine {
  key: string;
  /** Zero for a key with a range and no line: nothing on record is held there. */
  amount: string | null;
  share: string | null;
  low: string | null;
  high: string | null;
  /** On a bound is within; null as well where what is unplaced could change it. */
  status: ExposureStatus | null;
  reason: ExposureReason | null;
}

export interface ExposureAnswer {
  /** The sum of the amounts there are; null when no line has one. */
  base: string | null;
  /** Every key with a line or a range, in the order of the keys. */
  lines: ExposureLine[];
  /** The lines below their floor or above their ceiling. */
  outOfRange: number;
}

interface Bounds {
  low: Decimal | null;
  high: Decimal | null;
}

/** Where a share stands against its range; on a bound is within. */
function standing(share: string, { low, high }: Bounds): ExposureStatus {
  if (low !== null && D(share).lt(low)) return 'below';
  return high !== null && D(share).gt(high) ? 'above' : 'within';
}

/** Rule 14.2: the shares of one base by one dimension, beside the target range of each. */
export function exposureAgainstRanges(
  lines: readonly ExposureLineInput[],
  ranges: Readonly<Record<string, ExposureRange>>,
): ExposureAnswer {
  // The ranges are read first and whole, so a bad one is refused whatever the lines.
  const bounds = new Map<string, Bounds>();
  for (const [key, range] of Object.entries(ranges)) {
    const low = range.low === null ? null : D(range.low);
    const high = range.high === null ? null : D(range.high);
    if (low === null && high === null) throw exposureRanges(`${key} has neither bound`);
    const floor = low ?? ZERO;
    const ceiling = high ?? ONE;
    if (floor.lt(ZERO) || ceiling.gt(ONE) || floor.gt(ceiling))
      throw exposureRanges(`${key} needs 0 <= low <= high <= 1`);
    // A bound is compared as it travels, so a status can be checked from the figures beside it.
    bounds.set(key, {
      low: low === null ? null : heldAsItTravels(low),
      high: high === null ? null : heldAsItTravels(high),
    });
  }

  const amounts = new Map<string, Decimal | null>();
  const unplaced = new Set<string>();
  let sum: Decimal | null = null;
  let free = ZERO;
  for (const line of lines) {
    if (amounts.has(line.key)) throw exposureInput(`${line.key} is listed twice`);
    const amount = line.amount === null ? null : D(line.amount);
    if (amount !== null) {
      if (amount.lt(ZERO)) throw exposureInput(`the amount of ${line.key} is below zero`);
      sum = (sum ?? ZERO).plus(amount);
      if (line.unplaced === true) free = free.plus(amount);
    }
    amounts.set(line.key, amount);
    if (line.unplaced === true) unplaced.add(line.key);
  }
  const base = sum?.gt(ZERO) ? sum : null;

  let outOfRange = 0;
  const keys = [...new Set([...amounts.keys(), ...bounds.keys()])].sort((a, b) => (a < b ? -1 : 1));
  const answered = keys.map((key): ExposureLine => {
    const listed = amounts.get(key);
    const amount = listed === undefined ? ZERO : listed;
    const range = bounds.get(key);
    const share = base === null || amount === null ? null : quotient(amount, base);
    let status: ExposureStatus | null = null;
    let reason: ExposureReason | null = null;
    if (base === null) reason = 'no_base';
    else if (amount === null || share === null) reason = 'no_amount';
    else if (range === undefined) reason = 'no_range';
    else {
      // The share lies between what is placed here and that with all that is unplaced: a status
      // stands where both ends give it.
      const least = standing(share, range);
      const most = unplaced.has(key) ? share : quotient(amount.plus(free), base);
      if (standing(most, range) === least) status = least;
      else reason = 'unplaced';
    }
    if (status === 'below' || status === 'above') outOfRange += 1;
    return {
      key,
      amount: travels(amount),
      share,
      low: travels(range?.low ?? null),
      high: travels(range?.high ?? null),
      status,
      reason,
    };
  });
  return { base: travels(sum), lines: answered, outOfRange };
}
