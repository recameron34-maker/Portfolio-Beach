import type { CashFlow, TypedCashFlow } from './cashflows.js';
import { summarizeFlows, toSignedFlows } from './cashflows.js';
import type { IsoDate } from './dates.js';
import { addDays, daysBetween } from './dates.js';
import type { Decimal, DecimalInput } from './decimal.js';
import { D, ZERO, travels } from './decimal.js';
import type {
  MovedBetween,
  PaymentRecord,
  PaymentsBasis,
  PaymentsOnDate,
  StatedTotals,
  StatementInForce,
} from './payments.js';
import {
  leastKnown,
  mostReceivedSince,
  movedInRecord,
  movedSince,
  nextStatementNotHeld,
  onRecordSince,
  paymentsOnDate,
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
 * payments.ts). A position that was sold is worth what is still owed for it ("After a sale").
 * Every view that shows a value, a multiple or an IRR of ours takes it from here: a position, a
 * commitment, every pool of positions and a client package.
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
  /** What was paid in after that and on or before the date asked for. */
  paidInSince: Decimal;
  /** What was received in the same span: distributions, interest, principal and recallable ones. */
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
 * The date a mark holds the flows up to. That is its own, but for two marks above zero:
 *
 * - One given for a first payment that followed it: a deal valued at its closing and paid days
 *   later, a statement that counts a call due just after the quarter. The two are of one size
 *   then, and nothing came back before the mark. Money that did, a first payment on record that
 *   comes later or one far smaller or larger than the mark says instead that the payments the mark
 *   rests on are not on record.
 * - One of the same date as a statement that counted a payment made days after it: the value on
 *   that statement counts the payment as its totals do.
 *
 * A mark of zero says that nothing was held yet.
 */
function countedFrom(
  mark: Pick<ValuedMark, 'periodEnd' | 'fairValue'>,
  known: readonly TypedCashFlow[],
  payments: PaymentsOnDate,
): IsoDate {
  const { periodEnd } = mark;
  const amount = D(mark.fairValue);
  if (!amount.gt(ZERO) || payments.basis === 'stated') return periodEnd;
  const { heldOn, statement } = payments;
  if (heldOn !== null && heldOn > periodEnd && statement?.asOf === periodEnd) return heldOn;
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
 * The value a mark gives on the as-of date of a record, from payments already worked out on it.
 * `from` is the date the mark holds the flows up to, for a caller that knows it to be another.
 */
function valueFrom(
  mark: Pick<ValuedMark, 'periodEnd' | 'fairValue'>,
  payments: PaymentsOnDate,
  record: PaymentRecord,
  from: IsoDate = countedFrom(
    mark,
    record.flows.filter((f) => f.date <= record.asOf),
    payments,
  ),
): { value: Decimal; reported: ReportedValue } {
  const amount = D(mark.fairValue);
  const since = movedSince(from, payments, record);
  const left = amount.plus(since.paidIn).minus(since.received);
  const usedUp = left.lt(ZERO);
  return {
    value: usedUp ? ZERO : left,
    reported: {
      amount,
      date: mark.periodEnd,
      countedFrom: from,
      paidInSince: since.paidIn,
      receivedSince: since.received,
      usedUp,
    },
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
  return valueFrom(mark, paymentsOnDate(record), record);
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
  /** The day it was sold; null while it is held. From that day it is worth what is still owed. */
  exitDate: IsoDate | null;
}

/** What was paid in and received by a date; null for what neither the record nor a source gives. */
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
  totals: PositionTotals;
  /** The statement in force, whether the totals rest on it or the record holds it; null with none. */
  stated: StatementInForce | null;
  /** Its value on the date: once sold what is still owed, 0 when nothing is; null with no mark to go by. */
  nav: Decimal | null;
  /** The mark behind the value; null while unmarked and once nothing is owed after a sale. */
  reported: ReportedValue | null;
  /** Its flows on or before the date, signed: fees and expenses paid out like a contribution. */
  signed: CashFlow[];
}

/** What shows that payments into a position are missing, and its day. */
export interface MissingPayments {
  /**
   * `receipt`, money was received, or `mark`, a Locked mark above zero given, that no payment on
   * record came before; `statement`, a later statement says that more was paid than is on record;
   * `sale`, it was sold and what the sale brought is not on record.
   */
  shownBy: 'receipt' | 'mark' | 'statement' | 'sale';
  date: IsoDate;
}

/** A sale is paid out within a quarter: that long its last value stands for money on its way. */
const PAID_OUT_WITHIN_DAYS = 90;
/**
 * The share of its last value that came back between that value and today for a sale to be paid: a
 * buyer pays in parts, and some before the day the sale is dated on. What is left is a loss then.
 */
const MOST_OF_IT_BACK = '0.5';
/**
 * The share of what was left that, received from the day of the sale on, is its price, however
 * poor. Less than that is a last dividend or a refund and says nothing of the sale.
 */
const PRICE_OF_A_SALE = '0.1';
/** How many times a mark given on the day of the sale the money of that day may be, to be in it. */
const SAME_DAY_RATIO = 2;

/** What was received on one day. */
const receivedOn = (day: IsoDate, flows: readonly TypedCashFlow[]): Decimal =>
  summarizeFlows(flows.filter((f) => f.date === day)).distributions;

/**
 * Whether a mark states the investment itself, and not what is still owed for it: any mark while
 * it is held, and once it was sold one dated before that day, or on it for what was sold. When the
 * money of that day is more than twice the mark, the mark is what was left after it; a later mark
 * says what is owed, and zero that nothing is.
 */
export function statesInvestment(
  mark: Pick<ValuedMark, 'periodEnd' | 'fairValue'>,
  exitDate: IsoDate | null,
  flows: readonly TypedCashFlow[],
): boolean {
  if (exitDate === null || mark.periodEnd < exitDate) return true;
  const amount = D(mark.fairValue);
  return (
    mark.periodEnd === exitDate &&
    amount.gt(ZERO) &&
    receivedOn(exitDate, flows).lte(amount.times(SAME_DAY_RATIO))
  );
}

/** What a position is worth on a date, and whether the money of its sale is missing. */
export interface PositionValue {
  nav: Decimal | null;
  /** The mark behind the value; null with none, and once nothing is owed after a sale. */
  reported: ReportedValue | null;
  /** It was sold, was never paid as far as the record goes, and nobody says what is still owed. */
  proceedsMissing: boolean;
}

/**
 * What is still owed for a position sold on a day, on a date on or after it (docs/08 section 2,
 * "After a sale"). An exit date alone never makes a gain or a loss: it is a value, a payment or
 * a statement that does.
 *
 * 1. A Locked mark dated on or after the sale says what is owed, and zero that nothing is. One
 *    dated on the very day may state the investment as it was sold: when the money of that day
 *    is no more than twice the mark, it is in it, and it is taken off.
 * 2. Without one the last value before the sale stands until the sale is paid, for 90 days at the
 *    most. With no value either, what was paid in stands in for it, to tell whether it was paid.
 * 3. After those 90 days nothing is owed, and unless a statement dated later than that says what
 *    was received, the money of the sale is missing.
 */
function valueAfterSale(
  sold: IsoDate,
  marks: readonly ValuedMark[],
  payments: PaymentsOnDate,
  record: PaymentRecord,
): PositionValue {
  const { flows, asOf } = record;
  const nothing: PositionValue = { nav: ZERO, reported: null, proceedsMissing: false };
  const worth = ({
    value,
    reported,
  }: {
    value: Decimal;
    reported: ReportedValue;
  }): PositionValue =>
    value.isZero() ? nothing : { nav: value, reported, proceedsMissing: false };

  const owed = latestLocked(
    marks.filter((m) => m.periodEnd >= sold),
    asOf,
  );
  if (owed !== null) {
    const inIt = statesInvestment(owed, sold, flows) && receivedOn(sold, flows).gt(ZERO);
    return worth(valueFrom(owed, payments, record, inIt ? addDays(sold, -1) : undefined));
  }

  const last = latestLocked(
    marks.filter((m) => m.periodEnd < sold),
    asOf,
  );
  const held = last === null ? null : valueFrom(last, payments, record);
  const atStake =
    held === null ? payments.paidIn : held.reported.amount.plus(held.reported.paidInSince);
  const back = mostReceivedSince(held?.reported.countedFrom ?? null, payments, record);
  const fromSale = onRecordSince(record, addDays(sold, -1)).distributions;
  const left = atStake.minus(back.minus(fromSale));
  if (back.gte(atStake.times(MOST_OF_IT_BACK)) || fromSale.gte(left.times(PRICE_OF_A_SALE)))
    return nothing;
  if (daysBetween(sold, asOf) <= PAID_OUT_WITHIN_DAYS)
    return {
      nav: held?.value ?? null,
      reported: held?.reported ?? null,
      proceedsMissing: false,
    };
  const { statement } = payments;
  const settled =
    statement !== null &&
    statement.distributions !== null &&
    daysBetween(sold, statement.asOf) > PAID_OUT_WITHIN_DAYS;
  return { ...nothing, proceedsMissing: !settled };
}

/** What a position is worth on the as-of date of a record, held or sold by then. */
function valueIn(
  { marks, exitDate, asOf }: Pick<PositionOnDateInput, 'marks' | 'exitDate' | 'asOf'>,
  payments: PaymentsOnDate,
  record: PaymentRecord,
): PositionValue {
  if (exitDate !== null && exitDate <= asOf)
    return valueAfterSale(exitDate, marks, payments, record);
  const mark = latestLocked(marks, asOf);
  const held = mark === null ? null : valueFrom(mark, payments, record);
  return { nav: held?.value ?? null, reported: held?.reported ?? null, proceedsMissing: false };
}

/**
 * What a position is worth on a date by the marks handed on: for a caller that chooses them, as
 * the one that goes by the quarter a mark reports for. `positionOnDate` is the same and all else.
 */
export function positionValue(input: PositionOnDateInput): PositionValue {
  const { flows, statements = [], asOf } = input;
  const record = { flows: flows.filter((f) => f.date <= asOf), statements, asOf };
  return valueIn(input, paymentsOnDate(record), record);
}

/**
 * What shows that some payment into a position is neither on record nor stated by the as-of date;
 * null when nothing does. The first receipt and the first mark above zero decide it: what was paid
 * before them is missing whatever is paid, marked or sold later, and a multiple of the payments
 * that are on record alone is no multiple of ours. So does the first statement there is, when it
 * comes later and says that more was paid.
 */
function missingPayments(
  { flows: all, marks, statements = [], asOf }: PositionOnDateInput,
  payments: PaymentsOnDate,
): MissingPayments | null {
  if (payments.statement !== null) return null;
  const next = nextStatementNotHeld({ flows: all, statements, asOf });
  if (next !== null) return { shownBy: 'statement', date: next.asOf };
  const flows = all.filter((f) => f.date <= asOf);
  const nothingPaidBy = (day: IsoDate): boolean =>
    summarizeFlows(flows.filter((f) => f.date <= day)).contributions.isZero();
  let received: IsoDate | null = null;
  for (const flow of flows) {
    if (!summarizeFlows([flow]).distributions.gt(ZERO)) continue;
    if (received === null || flow.date < received) received = flow.date;
  }
  if (received !== null && nothingPaidBy(received)) return { shownBy: 'receipt', date: received };
  let first: ValuedMark | null = null;
  for (const mark of marks) {
    if (mark.state !== 'Locked' || mark.periodEnd > asOf || !D(mark.fairValue).gt(ZERO)) continue;
    if (first === null || mark.periodEnd < first.periodEnd) first = mark;
  }
  return first !== null && nothingPaidBy(countedFrom(first, flows, payments))
    ? { shownBy: 'mark', date: first.periodEnd }
    : null;
}

/** Everything the record gives on a position on a date, before it is put into figures. */
function readOn(input: PositionOnDateInput): {
  record: PaymentRecord;
  payments: PaymentsOnDate;
  worth: PositionValue;
  missing: MissingPayments | null;
} {
  const { asOf, exitDate } = input;
  const flows = input.flows.filter((f) => f.date <= asOf);
  const record = { flows, statements: input.statements ?? [], asOf };
  const payments = paymentsOnDate(record);
  const worth = valueIn(input, payments, record);
  const missing =
    missingPayments(input, payments) ??
    (worth.proceedsMissing && exitDate !== null ? { shownBy: 'sale', date: exitDate } : null);
  return { record, payments, worth, missing };
}

export function positionOnDate(input: PositionOnDateInput): PositionOnDate {
  const { record, payments, worth, missing } = readOn(input);
  // What was paid in stays known when only what the sale brought is missing.
  const paidIn = missing === null || missing.shownBy === 'sale' ? payments : null;
  const known = missing === null ? payments : null;
  return {
    payments: known?.basis ?? 'missing',
    missing,
    totals: {
      contributions: paidIn?.paidIn ?? null,
      distributions: known?.received ?? null,
      recallable: known?.recallable ?? null,
      firstContributionDate:
        paidIn?.basis === 'dated' ? summarizeFlows(record.flows).firstContributionDate : null,
    },
    stated: payments.statement,
    nav: worth.nav,
    reported: worth.reported,
    signed: toSignedFlows(record.flows),
  };
}

/**
 * What was paid into a position and received from it after a day and on or before another
 * (docs/08 rule 18.10), for a line that runs between the two. With no first day it is everything
 * up to the second. Null, never 0, for what neither the payments on record nor the statements of
 * one source tell; an amount that comes out below zero tells nothing either.
 */
export function movedBetween(
  position: Omit<PositionOnDateInput, 'asOf'>,
  from: IsoDate | null,
  to: IsoDate,
): MovedBetween {
  const { payments, missing } = readOn({ ...position, asOf: to });
  const complete = missing === null || missing.shownBy === 'sale';
  const { flows, statements = [] } = position;
  let moved: MovedBetween = { paidIn: null, received: null };
  if (from !== null)
    moved = movedInRecord(from, payments, complete, { flows, statements, asOf: to });
  else if (complete) moved = payments;
  const amount = (value: Decimal | null): Decimal | null =>
    value === null || value.lt(ZERO) ? null : value;
  return {
    paidIn: amount(moved.paidIn),
    received: missing?.shownBy === 'sale' ? null : amount(moved.received),
  };
}

/**
 * The flows an IRR runs over: those up to the date the mark behind the value is counted from, and
 * the mark last. With no mark behind it (nothing owed after a sale) and with one the cash used up,
 * the cash is the whole return: every flow, and no terminal value. They are the whole of it only
 * while every payment is on record (`payments`): the callers work out no IRR otherwise.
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
  /** Positions held, or sold and not paid for yet, with no Locked mark. */
  withoutValue: number;
  /** Positions some payment into or out of which is neither on record nor stated. */
  withoutPayments: number;
  /** Positions of which nobody states what was received. */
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
    withoutDistributions: count((p) => p.payments !== 'missing' && p.totals.distributions === null),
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
