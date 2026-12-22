import type { CashFlow, TypedCashFlow } from './cashflows.js';
import { summarizeFlows, toSignedFlows } from './cashflows.js';
import type { IsoDate } from './dates.js';
import { daysBetween } from './dates.js';
import type { Decimal, DecimalInput } from './decimal.js';
import { D, ZERO, travels } from './decimal.js';
import type {
  AddedAfter,
  DayOfEach,
  HeldByValue,
  MoreTold,
  Moved,
  PaymentRecord,
  PaymentsBasis,
  PaymentsOnDate,
  StatedTotals,
  StatementInForce,
} from './payments.js';
import {
  heldByTotals,
  heldByValueOf,
  later,
  leastKnown,
  moreLeftAtCost,
  movedSince,
  moreToldNext,
  onRecordBetween,
  paymentsOnDate,
  totalsHeldOn,
} from './payments.js';
import type { MarkRow } from './periods.js';
import type { PooledFigures, PooledReturns } from './pooled.js';
import { pooledFigures, pooledReturns, sumOfAll } from './pooled.js';

/*
 * A position's value and its cash on one date (docs/08 section 2, "Value on a date", decision
 * 0042). A sponsor reports a value once a quarter and cash moves in between, so the last mark is
 * brought to the date by what was paid in and received since, and an IRR ends in the mark on its
 * own date. What was paid in and received is the sum of the payments on record, or, where a source
 * states totals the record does not hold, those totals and the payments since (section 18,
 * payments.ts). Every view that shows a value, a multiple or an IRR of ours takes it from here: a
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
  /** The date an IRR ends in the mark on: its own, or that of a payment after it which it holds. */
  countedFrom: IsoDate;
  /** What was paid in that the mark does not hold, on or before the date asked for. */
  paidInSince: Decimal;
  /** What was received likewise: distributions, interest, principal and recallable ones. */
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
/** And how many times the smaller of the two the larger one may be. */
const FIRST_PAYMENT_RATIO = 2;

/**
 * The day of the first payment a mark above zero was given for, or its own date. That payment
 * followed it: a deal valued at its closing and paid days later, a statement that counts a call
 * due just after the quarter. The two are of one size then, and nothing came back before the mark.
 * Money that did, a first payment on record that comes later or one far smaller or larger than the
 * mark says instead that the payments the mark rests on are not on record.
 */
function givenFor(
  { periodEnd, fairValue }: Pick<ValuedMark, 'periodEnd' | 'fairValue'>,
  { flows, asOf }: PaymentRecord,
): IsoDate {
  const amount = D(fairValue);
  const known = flows.filter((f) => f.date <= asOf);
  const first = summarizeFlows(known).firstContributionDate;
  if (first === null || first <= periodEnd) return periodEnd;
  if (daysBetween(periodEnd, first) > FIRST_PAYMENT_DAYS) return periodEnd;
  if (!summarizeFlows(known.filter((f) => f.date <= periodEnd)).distributions.isZero())
    return periodEnd;
  const paid = summarizeFlows(known.filter((f) => f.date === first)).contributions;
  const ofOneSize =
    amount.lte(paid.times(FIRST_PAYMENT_RATIO)) && paid.lte(amount.times(FIRST_PAYMENT_RATIO));
  return ofOneSize ? first : periodEnd;
}

/**
 * The days up to which a mark holds what was paid in and what was received. Both are its own date,
 * which for a mark of zero says that nothing was held yet, but for two marks above zero: one given
 * for a first payment that followed it, while the payments are dated; and one of the same date as a
 * statement that counted a payment made days after it. The value on that statement counts the
 * payment as its totals do, also once a later statement is in force.
 */
function heldByMark(
  mark: Pick<ValuedMark, 'periodEnd' | 'fairValue'>,
  record: PaymentRecord,
  payments: PaymentsOnDate,
): HeldByValue {
  const { periodEnd } = mark;
  const own = { paidIn: periodEnd, received: periodEnd };
  if (!D(mark.fairValue).gt(ZERO)) return { ...own, within: own };
  const held = heldByValueOf(periodEnd, record, heldByTotals(payments, record.asOf));
  if (payments.basis === 'stated') return held;
  const first = givenFor(mark, record);
  const from = ({ paidIn, received }: AddedAfter): AddedAfter => ({
    paidIn: later(paidIn, first),
    received: later(received, first),
  });
  return { ...from(held), within: from(held.within) };
}

/**
 * The day an IRR over dated payments can end in a mark on, by the as-of date: the later of the two
 * the mark holds them up to. With a payment before that day which it does not hold (money received
 * before a call it counts already) no day has both the payment and the whole of the mark. Where
 * only a small payment stands in the way there is one within the 2% all the same.
 */
function endsAnIrrOn(held: HeldByValue, { flows, asOf }: PaymentRecord): IsoDate | null {
  for (const upTo of [held, held.within]) {
    const day = later(upTo.paidIn, upTo.received);
    const before = onRecordBetween(flows, upTo, day);
    if (day <= asOf && before.paidIn.isZero() && before.received.isZero()) return day;
  }
  return null;
}

/** What a mark gives on the as-of date of a record. */
interface ValueFrom {
  value: Decimal;
  reported: ReportedValue;
  /** An IRR can end in the mark, on the day it is counted from. */
  endsAnIrr: boolean;
  /** The payments made after the date that the mark holds and the totals do not. */
  ahead: Moved;
}

/**
 * The value a mark gives on the as-of date of a record, from payments already worked out on it;
 * and whether an IRR can end in the mark, which it can only while the payments are dated.
 */
function valueFrom(
  mark: Pick<ValuedMark, 'periodEnd' | 'fairValue'>,
  payments: PaymentsOnDate,
  record: PaymentRecord,
): ValueFrom {
  const amount = D(mark.fairValue);
  const { periodEnd } = mark;
  const held = heldByMark(mark, record, payments);
  const since = movedSince(periodEnd, held, payments, record);
  const left = amount.plus(since.paidIn).minus(since.received);
  const usedUp = left.lt(ZERO);
  const day = payments.basis === 'dated' ? endsAnIrrOn(held, record) : null;
  return {
    value: usedUp ? ZERO : left,
    reported: {
      amount,
      date: periodEnd,
      countedFrom: day ?? periodEnd,
      paidInSince: since.paidIn,
      receivedSince: since.received,
      usedUp,
    },
    endsAnIrr: day !== null,
    ahead: onRecordBetween(record.flows, heldByTotals(payments, record.asOf), held),
  };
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
  statements: readonly StatedTotals[] = [],
): { value: Decimal; reported: ReportedValue } {
  const record = { flows, statements, asOf };
  const { value, reported } = valueFrom(mark, paymentsOnDate(record), record);
  return { value, reported };
}

export interface PositionOnDateInput {
  /** The approved flows; one dated after `asOf` is left out of every figure. */
  flows: readonly TypedCashFlow[];
  /** The marks in any state; of two on one date list the one that counts first. */
  marks: readonly ValuedMark[];
  /**
   * The approved statements of what was paid in and received; none when left out. Hand on those
   * dated after `asOf` too, with the flows after it: they show whether the record is whole.
   */
  statements?: readonly StatedTotals[];
  asOf: IsoDate;
  /** Held on the as-of date; a position realized by then holds nothing. */
  isActive: boolean;
}

/** What was paid in and received by a date; null for what is open. */
export interface PositionTotals {
  /** Contributions paid in, as a positive sum. */
  contributions: Decimal | null;
  /** Distributions, interest, principal and recallable distributions received. */
  distributions: Decimal | null;
  /** The recallable ones alone. */
  recallable: Decimal | null;
  /** The first contribution, while every payment is on record; null when it is not known to be. */
  firstContributionDate: IsoDate | null;
}

/** What a position has paid in, received and is worth on a date. */
export interface PositionOnDate {
  /** How the payments behind the totals are known (section 18). */
  payments: PaymentsBasis;
  /** What shows that payments are missing; null unless `payments` says so. */
  missing: MissingPayments | null;
  /**
   * Of each of the two totals, the day of a statement that gives more of it than is on record; null
   * where none does. With payments `stated` and neither short, every payment is on record and the
   * return waits for a value it can end in, or for totals that one day holds (rules 18.2 and 18.5).
   */
  shortOf: DayOfEach;
  totals: PositionTotals;
  /** The statement in force, whether the totals rest on it or the record holds it; null with none. */
  stated: StatementInForce | null;
  /** On stated totals, the day after which the payments on record were added to each; null otherwise. */
  addedAfter: AddedAfter | null;
  /** Its value on the date: 0 once realized, null while held with no Locked mark. */
  nav: Decimal | null;
  /** The mark behind the value; null once realized and while unmarked. */
  reported: ReportedValue | null;
  /** Its flows on or before the date, signed: fees and expenses paid out like a contribution. */
  signed: CashFlow[];
}

/** What shows that payments into a position are missing, and its day. */
export interface MissingPayments {
  /**
   * `receipt`, money was received, or `mark`, a Locked mark above zero given, that no payment on
   * record came before; `statement`, one says that more was paid in or received than is on record.
   */
  shownBy: 'receipt' | 'mark' | 'statement';
  date: IsoDate;
}

/**
 * What shows that some payment into a position is neither on record nor stated by the as-of date;
 * null when nothing does. The first receipt and the first mark above zero decide it: what was paid
 * before them is missing whatever is paid, marked or sold later, and a multiple of the payments
 * that are on record alone is no multiple of ours. So does the first statement there is, when it
 * comes later and says that more was paid, and one that is silent on what was paid in and has more
 * received, or more left at cost, than is known. While a statement is in force only more paid in, or
 * more left at cost, can show it: more received leaves that figure open then, and no other. That is
 * while it says that something was paid in, which is there for whatever comes after it. One that
 * says that nothing was answers up to its own day alone: the first receipt and the first mark after
 * it decide as with no statement. `next` is what the next statement tells, where it is asked, and
 * `left` the day of the one that has more left at cost.
 */
function missingPayments(
  { flows: all, marks, statements = [], asOf }: PositionOnDateInput,
  payments: PaymentsOnDate,
  next: MoreTold | null,
  left: IsoDate | null,
): MissingPayments | null {
  const record = { flows: all, statements, asOf };
  const byStatement = (date: IsoDate | null): MissingPayments | null =>
    date === null ? null : { shownBy: 'statement', date };
  const moreLeft = byStatement(left);
  const { statement, moreReceived } = payments;
  if (next !== null && (next.paidIn || (next.received && statement === null)))
    return byStatement(next.date);
  if (statement !== null && !statement.paidIn.isZero()) return moreLeft;
  const isAsked = (day: IsoDate): boolean =>
    day <= asOf && (statement === null || day > statement.asOf);
  const flows = all.filter((f) => f.date <= asOf);
  const nothingPaidBy = (day: IsoDate): boolean =>
    summarizeFlows(flows.filter((f) => f.date <= day)).contributions.isZero();
  let received: IsoDate | null = null;
  for (const flow of flows) {
    if (!isAsked(flow.date) || !summarizeFlows([flow]).distributions.gt(ZERO)) continue;
    if (received === null || flow.date < received) received = flow.date;
  }
  if (received !== null && nothingPaidBy(received)) return { shownBy: 'receipt', date: received };
  let first: ValuedMark | null = null;
  for (const mark of marks) {
    if (mark.state !== 'Locked' || !isAsked(mark.periodEnd) || !D(mark.fairValue).gt(ZERO))
      continue;
    if (first === null || mark.periodEnd < first.periodEnd) first = mark;
  }
  if (first !== null && nothingPaidBy(heldByMark(first, record, payments).paidIn))
    return { shownBy: 'mark', date: first.periodEnd };
  // Beside one in force, what another statement says was received is asked as a receipt is.
  const isTold =
    moreReceived !== null &&
    (statement === null || (moreReceived > statement.asOf && nothingPaidBy(moreReceived)));
  return isTold ? byStatement(moreReceived) : moreLeft;
}

/** The day of a value that holds a payment made after the as-of date, for each of the two totals. */
function heldAhead(held: ValueFrom | null): DayOfEach {
  const dayOf = (total: keyof DayOfEach): IsoDate | null =>
    held === null || held.ahead[total].isZero() ? null : held.reported.date;
  return { paidIn: dayOf('paidIn'), received: dayOf('received') };
}

/**
 * Whose word it is that more of a total was paid than is on record: first one that leaves the
 * figure open, and then the statement in force, whose totals stand in the place of the record's.
 */
function shortOf(
  { statement, moreReceived }: PaymentsOnDate,
  flows: readonly TypedCashFlow[],
  next: MoreTold | null,
  left: IsoDate | null,
  ahead: DayOfEach,
): DayOfEach {
  const held = statement === null ? null : totalsHeldOn(statement, flows);
  const inForce = (total: keyof DayOfEach): IsoDate | null =>
    held?.[total] === null ? (statement?.asOf ?? null) : null;
  return {
    paidIn: next?.paidIn === true ? next.date : (left ?? ahead.paidIn ?? inForce('paidIn')),
    received:
      next?.received === true ? next.date : (moreReceived ?? ahead.received ?? inForce('received')),
  };
}

export function positionOnDate(input: PositionOnDateInput): PositionOnDate {
  const { asOf } = input;
  const flows = input.flows.filter((f) => f.date <= asOf);
  const record = { flows: input.flows, statements: input.statements ?? [], asOf };
  const payments = paymentsOnDate(record);
  const mark = input.isActive ? latestLocked(input.marks, asOf) : null;
  const held = mark === null ? null : valueFrom(mark, payments, record);
  const reported = held?.reported ?? null;
  const { statement } = payments;
  // A statement answers for what was paid up to its own day, and so for a mark of that day or
  // before. A later mark may hold what only the next statement knows of.
  const isAnswered = statement !== null && (mark === null || mark.periodEnd <= statement.asOf);
  const next = isAnswered ? null : moreToldNext(record, payments);
  const left = moreLeftAtCost(record, payments);
  const ahead = heldAhead(held);
  // A value that holds a call made after the date is no value of the payments by then.
  const missing =
    missingPayments(input, payments, next, left) ??
    (ahead.paidIn === null ? null : { shownBy: 'statement', date: ahead.paidIn });
  const known = missing === null ? payments : null;
  // While somebody says that more came back than is known, what was received is open, and with it
  // the part of it that may be called again. So it is beside a value that is net of more.
  const isOpen =
    payments.moreReceived !== null || next?.received === true || ahead.received !== null;
  const noIrr = isOpen || (held !== null && !held.reported.usedUp && !held.endsAnIrr);
  const basis = known !== null && noIrr ? 'stated' : (known?.basis ?? 'missing');
  return {
    payments: basis,
    missing,
    shortOf: shortOf(payments, flows, next, left, ahead),
    totals: {
      contributions: known?.paidIn ?? null,
      distributions: isOpen ? null : (known?.received ?? null),
      recallable: isOpen ? null : (known?.recallable ?? null),
      firstContributionDate: basis === 'dated' ? summarizeFlows(flows).firstContributionDate : null,
    },
    stated: statement,
    addedAfter: known?.addedAfter ?? null,
    nav: input.isActive ? (held?.value ?? null) : ZERO,
    reported,
    signed: toSignedFlows(flows),
  };
}

/**
 * The flows an IRR runs over: those up to the date the mark behind the value is counted from, and
 * the mark last. With no mark behind it (a realized position) and with one the cash used up, the
 * cash is the whole return: every flow, and no terminal value. They are the whole of it only while
 * every payment is on record (`payments`): the callers work out no IRR otherwise. A line of zero
 * moved nothing and is left out: its date would start the return on a day nothing was paid.
 */
export function returnFlows(
  signed: readonly CashFlow[],
  reported: Pick<ReportedValue | ReportedFacts, 'amount' | 'countedFrom' | 'usedUp'> | null,
): readonly CashFlow[] {
  const moved = signed.filter((f) => !D(f.amount).isZero());
  if (reported === null || reported.usedUp) return moved;
  const { countedFrom, amount } = reported;
  return [...moved.filter((f) => f.date <= countedFrom), { date: countedFrom, amount }];
}

/** The pooled returns of a set of positions, each on the same date (docs/08 sections 2 and 3). */
export function pooledOnDate(positions: readonly PositionOnDate[]): PooledReturns {
  return pooledReturns({
    count: positions.length,
    contributions: sumOfAll(positions.map((p) => p.totals.contributions)),
    distributions: sumOfAll(positions.map((p) => p.totals.distributions)),
    nav: sumOfAll(positions.map((p) => p.nav)),
    flows: positions.flatMap((p) => returnFlows(p.signed, p.reported)),
    payments: leastKnown(positions.map((p) => p.payments)),
  });
}

/** What a pool leaves open, and what the rest of it comes to (docs/08 section 18). */
export interface PoolCoverage {
  /** Positions held with no Locked mark. */
  withoutValue: number;
  /** Positions some payment into which is neither on record nor stated. */
  withoutPayments: number;
  /** Positions whose receipts are open: nobody states them, or somebody says more than is known. */
  withoutDistributions: number;
  /** Positions whose payments are stated as totals, so no IRR can be worked out over them. */
  withoutDates: number;
  /** The multiples over the positions that lack none of the first three; null when none does or every one. */
  multiplesOver: Omit<PooledFigures, 'grossIrr' | 'irrFlag'> | null;
  /** The IRR over the positions with a value and dated payments; null when that is none or every one. */
  irrOver: Pick<PooledFigures, 'count' | 'grossIrr' | 'irrFlag'> | null;
}

/**
 * What a pool cannot say over all of its positions and says over the rest, as it travels, so that
 * a page can put "38 of 40 positions" beside the figure. Null when nothing is open.
 */
export function poolCoverage(positions: readonly PositionOnDate[]): PoolCoverage | null {
  const count = (open: (p: PositionOnDate) => boolean): number => positions.filter(open).length;
  const whole = positions.filter(
    (p) => p.nav !== null && p.totals.contributions !== null && p.totals.distributions !== null,
  );
  const dated = positions.filter((p) => p.nav !== null && p.payments === 'dated');
  if (whole.length === positions.length && dated.length === positions.length) return null;
  const some = (part: readonly PositionOnDate[]): PooledFigures | null =>
    part.length === 0 || part.length === positions.length
      ? null
      : pooledFigures(pooledOnDate(part));
  const over = some(whole);
  const rate = some(dated);
  let multiplesOver: PoolCoverage['multiplesOver'] = null;
  if (over !== null) {
    const { grossIrr: _irr, irrFlag: _flag, ...multiples } = over;
    multiplesOver = multiples;
  }
  return {
    withoutValue: count((p) => p.nav === null),
    withoutPayments: count((p) => p.payments === 'missing'),
    withoutDistributions: count(
      (p) => p.totals.contributions !== null && p.totals.distributions === null,
    ),
    withoutDates: count((p) => p.payments === 'stated'),
    multiplesOver,
    irrOver:
      rate === null ? null : { count: rate.count, grossIrr: rate.grossIrr, irrFlag: rate.irrFlag },
  };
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
