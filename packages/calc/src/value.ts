import type { CashFlow, FlowSummary, TypedCashFlow } from './cashflows.js';
import { summarizeFlows, toSignedFlows } from './cashflows.js';
import type { IsoDate } from './dates.js';
import { daysBetween } from './dates.js';
import type { Decimal, DecimalInput } from './decimal.js';
import { D, ZERO, travels } from './decimal.js';
import type { MarkRow } from './periods.js';
import type { PooledReturns } from './pooled.js';
import { pooledReturns } from './pooled.js';

/*
 * A position's value and its cash on one date (docs/08 section 2, "Value on a date", decision
 * 0042). A sponsor reports a value once a quarter and cash moves in between, so the last mark is
 * brought to the date by what was paid in and received since, and an IRR ends in the mark on its
 * own date. Every view that shows a value, a multiple or an IRR of ours takes it from here: a
 * position, a commitment, every pool of positions and a client package.
 */

/** A valuation as the rule reads it: only a Locked one counts. */
export interface ValuedMark extends MarkRow {
  fairValue: DecimalInput;
}

/** The mark behind a value, and what moved since. */
export interface ReportedValue {
  /** What the mark says. */
  amount: Decimal;
  /** The date the mark carries. */
  date: IsoDate;
  /** The date the mark holds the flows up to: its own, or that of the first payment it was given for. */
  countedFrom: IsoDate;
  /** Contributions dated after that and on or before the date asked for. */
  paidInSince: Decimal;
  /** Distributions, interest, principal and recallable distributions in the same span. */
  receivedSince: Decimal;
  /** More was received than the mark and what was paid in since can hold: the value is 0. */
  usedUp: boolean;
}

/** The latest Locked mark dated on or before a date; on equal dates the first listed. */
export function latestLocked<T extends MarkRow>(marks: readonly T[], asOf: IsoDate): T | null {
  let best: T | null = null;
  for (const mark of marks) {
    if (mark.state !== 'Locked' || mark.periodEnd > asOf) continue;
    if (best === null || mark.periodEnd > best.periodEnd) best = mark;
  }
  return best;
}

/** How soon after a mark the first payment has to follow for the mark to have been given for it. */
const FIRST_PAYMENT_DAYS = 30;

/**
 * The date a mark holds the flows up to. That is its own, but for a mark above zero given for a
 * first payment that followed it: a deal valued at its closing and paid days later, a statement
 * that counts a call due just after the quarter. Money that came back before the mark, or a first
 * payment on record that comes later than that, says instead that the payments the mark rests on
 * are not on record. A mark of zero says that nothing was held yet.
 */
function countedFrom(
  mark: Pick<ValuedMark, 'periodEnd' | 'fairValue'>,
  known: readonly TypedCashFlow[],
): IsoDate {
  const { periodEnd } = mark;
  const first = summarizeFlows(known).firstContributionDate;
  const givenForIt =
    D(mark.fairValue).gt(ZERO) &&
    first !== null &&
    first > periodEnd &&
    daysBetween(periodEnd, first) <= FIRST_PAYMENT_DAYS &&
    summarizeFlows(known.filter((f) => f.date <= periodEnd)).distributions.isZero();
  return givenForIt ? first : periodEnd;
}

/**
 * The value a mark gives on a date on or after its own: the mark, plus what was paid in and less
 * what was received after the date it is counted from, and never below zero. Fees and expenses are
 * paid outside the value and move nothing.
 */
export function valueOnDate(
  mark: Pick<ValuedMark, 'periodEnd' | 'fairValue'>,
  flows: readonly TypedCashFlow[],
  asOf: IsoDate,
): { value: Decimal; reported: ReportedValue } {
  const amount = D(mark.fairValue);
  const known = flows.filter((f) => f.date <= asOf);
  const from = countedFrom(mark, known);
  const since = summarizeFlows(known.filter((f) => f.date > from));
  const left = amount.plus(since.contributions).minus(since.distributions);
  const usedUp = left.lt(ZERO);
  return {
    value: usedUp ? ZERO : left,
    reported: {
      amount,
      date: mark.periodEnd,
      countedFrom: from,
      paidInSince: since.contributions,
      receivedSince: since.distributions,
      usedUp,
    },
  };
}

export interface PositionOnDateInput {
  /** The approved flows; one dated after `asOf` is left out. */
  flows: readonly TypedCashFlow[];
  /** The marks in any state; of two on one date list the one that counts first. */
  marks: readonly ValuedMark[];
  asOf: IsoDate;
  /** Held on the as-of date; a position realized by then holds nothing. */
  isActive: boolean;
}

/** What a position has paid in, received and is worth on a date. */
export interface PositionOnDate {
  /** The sums of its flows on or before the date. */
  totals: FlowSummary;
  /** Its value on the date: 0 once realized, null while held with no Locked mark. */
  nav: Decimal | null;
  /** The mark behind the value; null once realized and while unmarked. */
  reported: ReportedValue | null;
  /** Its flows on or before the date, signed: fees and expenses paid out like a contribution. */
  signed: CashFlow[];
}

export function positionOnDate(input: PositionOnDateInput): PositionOnDate {
  const flows = input.flows.filter((f) => f.date <= input.asOf);
  const totals = summarizeFlows(flows);
  const signed = toSignedFlows(flows);
  if (!input.isActive) return { totals, nav: ZERO, reported: null, signed };
  const mark = latestLocked(input.marks, input.asOf);
  if (mark === null) return { totals, nav: null, reported: null, signed };
  const { value, reported } = valueOnDate(mark, flows, input.asOf);
  return { totals, nav: value, reported, signed };
}

/**
 * The flows an IRR runs over: those up to the date the mark behind the value is counted from, and
 * the mark last. With no mark behind it (a realized position) and with one the cash used up, the
 * cash is the whole return: every flow, and no terminal value.
 */
export function returnFlows(
  signed: readonly CashFlow[],
  reported: Pick<ReportedValue | ReportedFacts, 'amount' | 'countedFrom' | 'usedUp'> | null,
): readonly CashFlow[] {
  if (reported === null || reported.usedUp) return signed;
  const { countedFrom, amount } = reported;
  return [...signed.filter((f) => f.date <= countedFrom), { date: countedFrom, amount }];
}

/** The pooled returns of a set of positions, each on the same date (docs/08 sections 2 and 3). */
export function pooledOnDate(positions: readonly PositionOnDate[]): PooledReturns {
  const sum = (pick: (p: PositionOnDate) => Decimal): Decimal =>
    positions.reduce((acc, p) => acc.plus(pick(p)), ZERO);
  return pooledReturns({
    count: positions.length,
    contributions: sum((p) => p.totals.contributions),
    distributions: sum((p) => p.totals.distributions),
    // One held position with no Locked mark leaves the NAV of the pool unknown: never a partial sum.
    nav: positions.some((p) => p.nav === null) ? null : sum((p) => p.nav ?? ZERO),
    flows: positions.flatMap((p) => returnFlows(p.signed, p.reported)),
  });
}

/** The mark behind a value as it travels (docs/08 section 1). */
export interface ReportedFacts {
  amount: string;
  date: IsoDate;
  countedFrom: IsoDate;
  paidInSince: string;
  receivedSince: string;
  usedUp: boolean;
}

export function reportedAsItTravels(reported: ReportedValue | null): ReportedFacts | null {
  if (reported === null) return null;
  return {
    amount: travels(reported.amount),
    date: reported.date,
    countedFrom: reported.countedFrom,
    paidInSince: travels(reported.paidInSince),
    receivedSince: travels(reported.receivedSince),
    usedUp: reported.usedUp,
  };
}
