import type { CashFlow, TypedCashFlow } from './cashflows.js';
import { summarizeFlows, toSignedFlows } from './cashflows.js';
import type { IsoDate } from './dates.js';
import { addDays, daysBetween, earlierOf, laterOf } from './dates.js';
import type { DecimalInput } from './decimal.js';
import { D, Decimal, ZERO, travels } from './decimal.js';
import type {
  AddedAfter,
  DayOfEach,
  HeldByValue,
  MoreTold,
  MovedBetween,
  MovedSince,
  PaymentRecord,
  PaymentsBasis,
  PaymentsOnDate,
  Side,
  StatedTotals,
  StatementInForce,
} from './payments.js';
import {
  COUNTED_AHEAD_DAYS,
  heldByTotals,
  heldByValueOf,
  holdsLastTotal,
  isToldToHaveMoved,
  isWholeOnRecord,
  lastToldBy,
  leastKnown,
  moreLeftAtCost,
  movedSince,
  moreToldNext,
  onRecordBetween,
  onRecordBy,
  paymentsOnDate,
  toldBySources,
  totalsHeldOn,
} from './payments.js';
import type { MarkRow } from './periods.js';
import type {
  PooledFigures,
  PooledMultipleFigures,
  PooledMultiples,
  PooledReturns,
  PoolTotals,
} from './pooled.js';
import {
  pooledFigures,
  pooledMultipleFigures,
  pooledMultiples,
  pooledReturns,
  sumOfAll,
} from './pooled.js';
import type { Conversion, RatesMissing } from './rates.js';
import { ratesMissing } from './rates.js';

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
  const first = onRecordBy(flows, asOf).firstContributionDate;
  if (first === null || first <= periodEnd) return periodEnd;
  if (daysBetween(periodEnd, first) > FIRST_PAYMENT_DAYS) return periodEnd;
  if (!onRecordBy(flows, periodEnd).distributions.isZero()) return periodEnd;
  const paid = summarizeFlows(flows.filter((f) => f.date === first)).contributions;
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
    paidIn: laterOf(paidIn, first),
    received: laterOf(received, first),
  });
  return { ...from(held), within: from(held.within) };
}

/**
 * The day an IRR over dated payments can end in a mark on, by the as-of date: one by which all that
 * the mark holds had moved and nothing else had. That is the later of the two days it holds them up
 * to, or the earlier. With a payment before the one that it does not hold, and one after the other
 * that it does (money received before a call it counts already), there is no such day. Where only a
 * small payment stands in the way there is one within the 2% all the same.
 */
function endsAnIrrOn(held: HeldByValue, { flows, asOf }: PaymentRecord): IsoDate | null {
  for (const upTo of [held, held.within]) {
    const isAllItHolds = (day: IsoDate): boolean =>
      (['paidIn', 'received'] as const).every((side) => {
        const [from, to] = [earlierOf(day, upTo[side]), laterOf(day, upTo[side])];
        return onRecordBetween(flows, from, to)[side].isZero();
      });
    const days = [laterOf(upTo.paidIn, upTo.received), earlierOf(upTo.paidIn, upTo.received)];
    const day = days.find((d) => d <= asOf && isAllItHolds(d));
    if (day !== undefined) return day;
  }
  return null;
}

/** What a position is worth on a date, and what stands behind it. */
export interface PositionValue {
  /** Null with no mark to go by. */
  nav: Decimal | null;
  /** The mark behind the value; null with none, and once nothing is owed after a sale. */
  reported: ReportedValue | null;
  /** Whether an IRR can end in that mark; true with none, the cash being the whole of it then. */
  endsAnIrr: boolean;
  /**
   * For each of the two totals, the day of that mark where it holds a payment made after the date
   * that the totals do not; null where it holds none.
   */
  ahead: DayOfEach;
  /**
   * The days up to which the value holds what was paid in and what was received: the date, or the
   * later day of a payment that the mark, or the totals it was brought to the date by, had counted.
   */
  holds: AddedAfter;
  /** It was sold, was never paid as far as the record goes, and nobody says what is still owed. */
  proceedsMissing: boolean;
}

/** No payment that is still to be made is in a value that rests on no mark. */
const NOTHING_AHEAD: DayOfEach = { paidIn: null, received: null };

/**
 * The share of its last value that came back between that value and today for a sale to be paid: a
 * buyer pays in parts, and some before the day the sale is dated on. What is left is a loss then.
 */
const MOST_OF_IT_BACK = '0.5';

/** A value that rests on a mark, and what moved since that mark. */
interface ValueOfAMark {
  worth: PositionValue & { nav: Decimal; reported: ReportedValue };
  since: MovedSince;
}

/**
 * The value a mark gives on the as-of date of a record, from payments already worked out on it; and
 * whether an IRR can end in the mark, which it can only while the payments are dated.
 *
 * With `isForTheSale` the mark was given on the day of a sale for what was sold: the money of that
 * day is in it and comes off. Of money nobody can place, what comes to most of the mark is that.
 */
function valueFrom(
  mark: Pick<ValuedMark, 'periodEnd' | 'fairValue'>,
  payments: PaymentsOnDate,
  record: PaymentRecord,
  isForTheSale = false,
): ValueOfAMark {
  const amount = D(mark.fairValue);
  const { periodEnd } = mark;
  const { flows, asOf } = record;
  const heldIn = (read: PaymentRecord, known: PaymentsOnDate): HeldByValue => {
    const held = heldByMark(mark, read, known);
    if (!isForTheSale) return held;
    const received = addDays(periodEnd, -1);
    return { ...held, received, within: { ...held.within, received } };
  };
  const held = heldIn(record, payments);
  const since = movedSince(periodEnd, held, payments, record);
  const isMostOfIt = since.mostReceived.gte(amount.times(MOST_OF_IT_BACK));
  const receivedSince = isForTheSale && isMostOfIt ? since.mostReceived : since.received;
  const left = amount.plus(since.paidIn).minus(receivedSince);
  const usedUp = left.lt(ZERO);
  const day = payments.basis === 'dated' ? endsAnIrrOn(held, record) : null;

  const ahead = onRecordBetween(flows, heldByTotals(payments, asOf), held);
  const dayOf = (side: Side): IsoDate | null => (ahead[side].isZero() ? null : periodEnd);
  // A payment the mark was given for may still be to come on the date: what is dated later shows it.
  const whole = { ...record, asOf: addDays(periodEnd, COUNTED_AHEAD_DAYS) };
  const toCome = asOf >= whole.asOf ? held : heldIn(whole, paymentsOnDate(whole));
  const worth = {
    nav: usedUp ? ZERO : left,
    reported: {
      amount,
      date: periodEnd,
      countedFrom: day ?? periodEnd,
      paidInSince: since.paidIn,
      receivedSince,
      usedUp,
    },
    endsAnIrr: usedUp || day !== null,
    ahead: { paidIn: dayOf('paidIn'), received: dayOf('received') },
    holds: {
      paidIn: laterOf(since.upTo.paidIn, toCome.paidIn),
      received: laterOf(since.upTo.received, toCome.received),
    },
    proceedsMissing: false,
  };
  return { worth, since };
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
  const { nav, reported } = valueFrom(mark, paymentsOnDate(record), record).worth;
  return { value: nav, reported };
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
  /** Its value on the date: once sold what is still owed, 0 when nothing is; null with no mark to go by. */
  nav: Decimal | null;
  /** The mark behind the value; null while unmarked and once nothing is owed after a sale. */
  reported: ReportedValue | null;
  /** Its flows on or before the date, signed: fees and expenses paid out like a contribution. */
  signed: CashFlow[];
  /**
   * What it took to put these figures into another currency than the position's (section 19,
   * currency.ts); left out where they are in its own.
   */
  conversion?: Conversion;
}

/** What shows that payments into a position are missing, and its day. */
export interface MissingPayments {
  /**
   * `receipt`, money was received, `mark`, a Locked mark above zero given, or `exit`, it was sold,
   * that no payment on record came before; `statement`, one says that more was paid in or received
   * than is on record; `sale`, it was sold and what the sale brought is not on record.
   */
  shownBy: 'receipt' | 'mark' | 'statement' | 'exit' | 'sale';
  date: IsoDate;
}

/** A sale is paid out within a quarter: that long its last value stands for money on its way. */
const PAID_OUT_WITHIN_DAYS = 90;
/**
 * The share of what was left that, received from the day of the sale on, is its price, however
 * poor. Less than that is a last dividend or a refund and says nothing of the sale.
 */
const PRICE_OF_A_SALE = '0.1';
/** How many times a mark given on the day of the sale the money of that day may be, to be in it. */
const SAME_DAY_RATIO = 2;

/** What was received on record after a day and by another; with null from the start, or to its end. */
const receivedOnRecord = (
  flows: readonly TypedCashFlow[],
  after: IsoDate | null,
  by: IsoDate | null,
): Decimal =>
  summarizeFlows(
    flows.filter((f) => (after === null || f.date > after) && (by === null || f.date <= by)),
  ).distributions;

/**
 * Whether a mark states the investment itself, and not what is still owed for it: any mark while
 * it is held, and once it was sold one dated before that day, or on it for what was sold. When the
 * money of that day is more than twice the mark, the mark is what was left after it; a later mark
 * says what is owed, and zero that nothing is. Money that only a total holds is of that day where
 * nobody says that it came at another time.
 */
export function statesInvestment(
  mark: Pick<ValuedMark, 'periodEnd' | 'fairValue'>,
  exitDate: IsoDate | null,
  record: PaymentRecord,
): boolean {
  const { periodEnd } = mark;
  if (exitDate === null || periodEnd < exitDate) return true;
  const amount = D(mark.fairValue);
  if (periodEnd > exitDate || !amount.gt(ZERO)) return false;
  const after = { paidIn: periodEnd, received: addDays(periodEnd, -1) };
  const sold = { ...record, soldOn: exitDate };
  const { mostReceived, upTo } = movedSince(periodEnd, after, paymentsOnDate(record), sold);
  const ofTheDay = mostReceived.minus(receivedOnRecord(record.flows, periodEnd, upTo.received));
  return ofTheDay.lte(amount.times(SAME_DAY_RATIO));
}

/**
 * Whether a sale shows that payments are missing: nobody sells what was never paid for, and no
 * contribution is on record by its day. Only a statement in force of that day or later answers for
 * it, and one that has something paid in.
 */
function isSoldUnpaidFor(
  sold: IsoDate,
  { statement }: PaymentsOnDate,
  flows: readonly TypedCashFlow[],
): boolean {
  if (statement !== null && (statement.asOf >= sold || !statement.paidIn.isZero())) return false;
  return summarizeFlows(flows.filter((f) => f.date <= sold)).contributions.isZero();
}

/**
 * What is still owed for a position sold on a day, on a date on or after it (docs/08 section 2,
 * "After a sale"). An exit date alone never makes a gain or a loss: it is a value, a payment or a
 * statement that does.
 *
 * 1. A Locked mark dated on or after the sale says what is owed, and zero that nothing is. One
 *    dated on the very day may state the investment as it was sold (`statesInvestment`): the money
 *    of that day is in it, and comes off.
 * 2. Without one the last value before the sale stands until the sale is paid. With no value
 *    either, what was paid in stands in for it, to tell whether it was paid. It stands for 90 days,
 *    and after them for as long as something later shows that it was still open: money on record
 *    that pays it, a value above zero for what was owed, or two totals given after them of which
 *    the first has not got the price and the next has. A sale paid in parts is paid by the first of
 *    them that is a price, unless most of what it left still came within those 90 days.
 * 3. After that nothing is owed. The money of the sale is missing then, unless a statement dated
 *    later than those 90 days says what was received, or a later value of zero that none was.
 */
function valueAfterSale(
  sold: IsoDate,
  marks: readonly ValuedMark[],
  payments: PaymentsOnDate,
  record: PaymentRecord,
): PositionValue {
  const { flows, statements, asOf } = record;
  const holds = heldByTotals(payments, asOf);
  const nothing = {
    nav: ZERO,
    reported: null,
    endsAnIrr: true,
    ahead: NOTHING_AHEAD,
    holds,
    proceedsMissing: false,
  };
  const locked = marks.filter((m) => m.state === 'Locked');
  const owed = latestLocked(
    locked.filter((m) => m.periodEnd >= sold),
    asOf,
  );
  if (owed !== null) {
    const isForTheSale = statesInvestment(owed, sold, record);
    // The money of the sale came before any other: what is left after it is what such a mark says.
    const read = isForTheSale ? record : { ...record, soldOn: null };
    const { worth } = valueFrom(owed, payments, read, isForTheSale);
    return worth.nav.isZero() ? nothing : worth;
  }

  const last = latestLocked(
    locked.filter((m) => m.periodEnd < sold),
    asOf,
  );
  const held = last === null ? null : valueFrom(last, payments, record);
  const stands = held?.worth ?? { ...nothing, nav: null };
  const { amount, paidInSince } = stands.reported ?? { amount: payments.paidIn, paidInSince: ZERO };
  const atStake = amount.plus(paidInSince);
  // The totals that count may be silent on what was received, or older than the last word on it,
  // and may hold some of it that comes after the date.
  const known = Decimal.max(
    payments.received ?? receivedOnRecord(flows, null, holds.received),
    lastToldBy('received', asOf, holds.received, record) ?? ZERO,
  );
  const back = held?.since.mostReceived ?? known;
  const backTo = held?.since.upTo.received ?? holds.received;
  const fromSale = receivedOnRecord(flows, addDays(sold, -1), backTo);
  const left = atStake.minus(back.minus(fromSale));
  // Where nobody knows what was at stake, it takes some money to say that the price came.
  const isUnknown = last === null && isSoldUnpaidFor(sold, payments, flows);
  const isPaidWith = (more: Decimal): boolean =>
    isUnknown
      ? back.plus(more).gt(ZERO)
      : back.plus(more).gte(atStake.times(MOST_OF_IT_BACK)) ||
        fromSale.plus(more).gte(left.times(PRICE_OF_A_SALE));
  const timeIsUp = addDays(sold, PAID_OUT_WITHIN_DAYS);
  /** The totals that say what was received, and what each has more than is known on the date. */
  const totals = statements.flatMap(({ asOf: day, distributions }) =>
    distributions === null ? [] : [{ day, more: D(distributions).minus(known) }],
  );
  const toldLater = totals.filter(({ day }) => day > asOf);
  if (isPaidWith(ZERO)) {
    const rest = atStake.minus(back);
    // Money nobody can place is not off the value that stands: the two would count it twice.
    const isOffIt = held === null || held.worth.nav.eq(rest);
    const inTime = toldLater.filter(({ day }) => day <= timeIsUp).map(({ more }) => more);
    const came = Decimal.max(receivedOnRecord(flows, holds.received, timeIsUp), ...inTime);
    const isAPart = isOffIt && rest.gt(ZERO) && came.gte(rest.times(MOST_OF_IT_BACK));
    return isAPart ? stands : nothing;
  }

  // A later total that has the price does not say when it came. It was still to come on the day of
  // one before it, given once the time was up, that has not.
  const [paidBy] = toldLater
    .filter(({ more }) => isPaidWith(more))
    .map(({ day }) => day)
    .sort();
  const wasStillToCome =
    paidBy !== undefined && totals.some(({ day }) => day > timeIsUp && day < paidBy);
  const valuedLater = locked.filter((m) => m.periodEnd > asOf).map((m) => D(m.fairValue));
  const isStillOpen =
    asOf <= timeIsUp ||
    isPaidWith(receivedOnRecord(flows, holds.received, null)) ||
    wasStillToCome ||
    valuedLater.some((value) => value.gt(ZERO));
  if (isStillOpen) return stands;
  const isSettled =
    (valuedLater.length > 0 && paidBy === undefined) ||
    totals.some(({ day }) => day > timeIsUp && day <= asOf);
  return { ...nothing, proceedsMissing: !isSettled };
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
 * it decide as with no statement, and last a sale with nothing paid in before it. `next` is what
 * the next statement tells, where it is asked, and `left` the day of the one that has more left at
 * cost.
 */
function missingPayments(
  { flows: all, marks, statements = [], asOf, exitDate }: PositionOnDateInput,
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
  // Where the next one says so too, it is the one named, as in `shortOf`.
  const told = isTold ? byStatement(next?.received === true ? next.date : moreReceived) : moreLeft;
  if (told !== null || exitDate === null || exitDate > asOf) return told;
  return isSoldUnpaidFor(exitDate, payments, flows) ? { shownBy: 'exit', date: exitDate } : null;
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

/** Everything the record gives on a position on a date, before it is put into figures. */
function readOn(input: PositionOnDateInput): {
  record: PaymentRecord;
  payments: PaymentsOnDate;
  worth: PositionValue;
} {
  const { flows, marks, statements = [], asOf, exitDate } = input;
  const record = { flows, statements, asOf, soldOn: exitDate };
  const payments = paymentsOnDate(record);
  if (exitDate !== null && exitDate <= asOf)
    return { record, payments, worth: valueAfterSale(exitDate, marks, payments, record) };
  const mark = latestLocked(marks, asOf);
  if (mark !== null) return { record, payments, worth: valueFrom(mark, payments, record).worth };
  const unmarked = {
    nav: null,
    reported: null,
    endsAnIrr: true,
    ahead: NOTHING_AHEAD,
    holds: heldByTotals(payments, asOf),
    proceedsMissing: false,
  };
  return { record, payments, worth: unmarked };
}

/**
 * What a position is worth on a date by the marks handed on: for a caller that chooses them, as
 * the one that goes by the quarter a mark reports for. `positionOnDate` is the same and all else.
 */
export function positionValue(input: PositionOnDateInput): PositionValue {
  return readOn(input).worth;
}

export function positionOnDate(input: PositionOnDateInput): PositionOnDate {
  const { asOf, exitDate } = input;
  const flows = input.flows.filter((f) => f.date <= asOf);
  const { record, payments, worth } = readOn(input);
  const { statement } = payments;
  // A statement answers for what was paid up to its own day, and so for a mark of that day or
  // before. A later mark may hold what only the next statement knows of.
  const { reported, ahead } = worth;
  const isAnswered = statement !== null && (reported === null || reported.date <= statement.asOf);
  const next = isAnswered ? null : moreToldNext(record, payments);
  const left = moreLeftAtCost(record, payments);
  // A value that holds a call made after the date is no value of the payments by then.
  const missing =
    missingPayments(input, payments, next, left) ??
    (ahead.paidIn === null ? null : { shownBy: 'statement', date: ahead.paidIn }) ??
    (worth.proceedsMissing && exitDate !== null ? { shownBy: 'sale', date: exitDate } : null);
  const known = missing === null ? payments : null;
  // What was paid in stays known when only what the sale brought is missing.
  const paidIn = missing?.shownBy === 'sale' ? payments : known;
  // While somebody says that more came back than is known, what was received is open, and with it
  // the part of it that may be called again. So it is beside a value that is net of more.
  const isOpen =
    payments.moreReceived !== null || next?.received === true || ahead.received !== null;
  const basis = isOpen || !worth.endsAnIrr ? 'stated' : payments.basis;
  return {
    payments: known === null ? 'missing' : basis,
    missing,
    shortOf: shortOf(payments, flows, next, left, ahead),
    totals: {
      contributions: paidIn?.paidIn ?? null,
      distributions: isOpen ? null : (known?.received ?? null),
      recallable: isOpen ? null : (known?.recallable ?? null),
      firstContributionDate:
        paidIn !== null && basis === 'dated' ? summarizeFlows(flows).firstContributionDate : null,
    },
    stated: statement,
    addedAfter: paidIn?.addedAfter ?? null,
    nav: worth.nav,
    reported,
    signed: toSignedFlows(flows),
  };
}

/** A position as the record had it on a day, with nothing dated later. */
const asItStood = (
  position: Omit<PositionOnDateInput, 'asOf'>,
  asOf: IsoDate,
): PositionOnDateInput => ({
  ...position,
  flows: position.flows.filter((f) => f.date <= asOf),
  marks: position.marks.filter((m) => m.periodEnd <= asOf),
  statements: (position.statements ?? []).filter((said) => said.asOf <= asOf),
  asOf,
});

/**
 * What was paid into a position and received from it between its values on two days (docs/08 rule
 * 18.10): beyond what the first value holds and up to what the second does, or all of it up to the
 * second with no first. Null, never 0, for what neither the payments on record nor the totals of
 * one source tell; an amount that comes out below zero tells nothing either.
 *
 * The payments on record count while they are all there are by the second day. Where some are not
 * on record the totals count first, and after them a sum of which the record holds everything. A
 * value brought from the mark the first one stands on makes no gain of its own: unless what it was
 * brought by is what moved, nobody can say what did.
 *
 * Whether anything moved is said as well where nobody knows how much: by a payment on record in
 * between, or by a total with another sum than was known on the first day, by what was dated by
 * then. The first total of a sale whose money was missing does not say that it came since.
 */
export function movedBetween(
  position: Omit<PositionOnDateInput, 'asOf'>,
  from: IsoDate | null,
  to: IsoDate,
): MovedBetween {
  const begin = from === null ? null : positionValue({ ...position, asOf: from });
  const end = positionValue({ ...position, asOf: to });
  // The payments as they are known once each one that the second value had counted is made.
  const input = { ...position, asOf: laterOf(end.holds.paidIn, end.holds.received) };
  const { record, payments } = readOn(input);
  // With a statement in force the next one is not asked: the rule below asks each source itself.
  const next = payments.statement === null ? moreToldNext(record, payments) : null;
  const left = moreLeftAtCost(record, payments);
  const isMissing = missingPayments(input, payments, next, left) !== null;

  const onRecordOf = (side: Side): Decimal => {
    const after = begin?.holds[side] ?? null;
    const { contributions, distributions } = summarizeFlows(
      record.flows.filter((f) => (after === null || f.date > after) && f.date <= end.holds[side]),
    );
    return side === 'paidIn' ? contributions : distributions;
  };
  const movedOf = (side: Side): Decimal | null => {
    if (side === 'received' && end.proceedsMissing) return null;
    // More is left at cost than anybody says was paid in.
    if (side === 'paidIn' && isMissing && payments.statement !== null) return null;
    const [after, by] = [begin?.holds[side] ?? null, end.holds[side]];
    // While the totals count and leave this sum out, what is on record of it is not all of it. Nor
    // is it where a total of the first day has more: that much is in the line before this one.
    const isWhole =
      !isMissing &&
      payments[side] !== null &&
      isWholeOnRecord(side, { ...record, asOf: by }) &&
      (after === null || holdsLastTotal(side, after, record));
    const onRecord = isWhole ? [onRecordOf(side)] : [];
    const told = toldBySources(side, after, by, record, payments.statement).map((t) => t.moved);
    const known = (
      payments.basis === 'dated' ? [...onRecord, ...told] : [...told, ...onRecord]
    ).filter((sum) => !sum.isNegative());
    if (!begin?.reported || begin.reported.date !== end.reported?.date) return known[0] ?? null;
    const key = side === 'paidIn' ? 'paidInSince' : 'receivedSince';
    const brought = end.reported[key].minus(begin.reported[key]);
    return known.find((sum) => sum.eq(brought)) ?? null;
  };
  const moved = { paidIn: movedOf('paidIn'), received: movedOf('received') };

  const hasMovedOf = (side: Side): boolean => {
    const sum = moved[side] ?? onRecordOf(side);
    if (!sum.isZero()) return true;
    if (moved[side] !== null || from === null || begin === null) return false;
    const then = positionOnDate(asItStood(position, from));
    if (side === 'received' && then.missing?.shownBy === 'sale') return false;
    const { contributions, distributions } = then.totals;
    const known = side === 'paidIn' ? contributions : distributions;
    // While nothing at all is known to have been paid in, the record has not begun.
    return isToldToHaveMoved(
      side,
      { day: from, holds: begin.holds },
      { day: to, holds: end.holds },
      record,
      contributions?.gt(ZERO) ? known : null,
    );
  };
  return { ...moved, hasMoved: hasMovedOf('paidIn') || hasMovedOf('received') };
}

/**
 * The flows an IRR runs over: those up to the date the mark behind the value is counted from, and
 * the mark last. With no mark behind it (nothing owed after a sale) and with one the cash used up,
 * the cash is the whole return: every flow, and no terminal value. They are the whole of it only
 * while every payment is on record (`payments`): the callers work out no IRR otherwise. A line of
 * zero moved nothing and is left out: its date would start the return on a day nothing was paid.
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

const sumsOf = (
  positions: readonly PositionOnDate[],
): Pick<PoolTotals, 'count' | 'contributions' | 'distributions' | 'nav'> => ({
  count: positions.length,
  contributions: sumOfAll(positions.map((p) => p.totals.contributions)),
  distributions: sumOfAll(positions.map((p) => p.totals.distributions)),
  nav: sumOfAll(positions.map((p) => p.nav)),
});

/** Whether nobody says what a position is worth, in its own currency or in any other. */
const isUnvalued = (p: PositionOnDate): boolean =>
  p.nav === null && p.conversion?.open.value !== true;
/** Whether its value, or its IRR, waits for an exchange rate alone (docs/08 rule 19.6). */
const waitsForARate = ({ conversion }: PositionOnDate): boolean =>
  conversion !== undefined && (conversion.open.value || conversion.open.irr);

/**
 * The pooled returns of a set of positions, each on the same date and in the same currency (docs/08
 * sections 2, 3 and 19).
 */
export function pooledOnDate(positions: readonly PositionOnDate[]): PooledReturns {
  return pooledReturns({
    ...sumsOf(positions),
    flows: positions.flatMap((p) => returnFlows(p.signed, p.reported)),
    payments: leastKnown(positions.map((p) => p.payments)),
    ...(positions.some(waitsForARate)
      ? { rateMissing: { isValued: !positions.some(isUnvalued) } }
      : {}),
  });
}

/** The same without the IRR, for whoever does not show it: that one is most of the work. */
export const multiplesOnDate = (positions: readonly PositionOnDate[]): PooledMultiples =>
  pooledMultiples(sumsOf(positions));

/** What a pool leaves open, and what the rest of it comes to (docs/08 section 18). */
export interface PoolCoverage {
  /** Positions held, or sold and not paid for yet, with no Locked mark. */
  withoutValue: number;
  /** Positions something paid into which is neither on record nor stated, so all else is open. */
  withoutPayments: number;
  /**
   * Positions whose receipts alone are open: nobody states them, somebody says more than is known,
   * or what a sale brought is not on record.
   */
  withoutDistributions: number;
  /** Positions whose payments are stated as totals, so no IRR can be worked out over them. */
  withoutDates: number;
  /** The multiples over the positions that lack none of the first three; null when none does or every one. */
  multiplesOver: PooledMultipleFigures | null;
  /** The IRR over the positions with a value and dated payments; null when that is none or every one. */
  irrOver: Pick<PooledFigures, 'count' | 'grossIrr' | 'irrFlag'> | null;
  /**
   * Positions with a figure that waits for an exchange rate alone (section 19, rule 19.6). Those
   * above are of what is open in a position's own currency. Left out at none, as the next two.
   */
  withoutRate?: number;
  /** Positions of another currency whose payments are stated as totals: no day, so no rate (rule 19.5). */
  withoutDay?: number;
  /** The rates they wait for, by currency. */
  ratesMissing?: RatesMissing[];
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
  const dated = positions.filter(
    (p) => p.nav !== null && p.payments === 'dated' && !waitsForARate(p),
  );
  if (whole.length === positions.length && dated.length === positions.length) return null;
  const isSome = (part: readonly PositionOnDate[]): boolean =>
    part.length > 0 && part.length < positions.length;
  const rate = isSome(dated) ? pooledFigures(pooledOnDate(dated)) : null;
  // What the position itself does not know, and not what another currency leaves open.
  const lacks = (p: PositionOnDate, total: 'contributions' | 'distributions'): boolean =>
    p.totals[total] === null &&
    p.conversion?.open[total === 'contributions' ? 'paidIn' : 'received'] !== true;
  const waiting = count((p) => (p.conversion?.needed.length ?? 0) > 0);
  const undated = count((p) => p.conversion?.undated === true);
  return {
    withoutValue: count(isUnvalued),
    withoutPayments: count((p) => lacks(p, 'contributions')),
    withoutDistributions: count((p) => !lacks(p, 'contributions') && lacks(p, 'distributions')),
    withoutDates: count((p) => p.payments === 'stated'),
    multiplesOver: isSome(whole) ? pooledMultipleFigures(multiplesOnDate(whole)) : null,
    irrOver:
      rate === null ? null : { count: rate.count, grossIrr: rate.grossIrr, irrFlag: rate.irrFlag },
    ...(waiting === 0
      ? {}
      : {
          withoutRate: waiting,
          ratesMissing: ratesMissing(positions.flatMap((p) => p.conversion?.needed ?? [])),
        }),
    ...(undated === 0 ? {} : { withoutDay: undated }),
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
