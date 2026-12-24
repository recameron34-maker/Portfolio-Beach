import type { FlowSummary, TypedCashFlow } from './cashflows.js';
import { summarizeFlows } from './cashflows.js';
import type { IsoDate } from './dates.js';
import { addDays, earlierOf, laterOf } from './dates.js';
import type { DecimalInput } from './decimal.js';
import { D, Decimal, ZERO, travels } from './decimal.js';

/*
 * What a position has paid in and received by a date when a source states totals and not the dates
 * of the payments (docs/08 section 18, decision 0041). The approved dated payments are the record
 * whenever they hold what the source states. Where they fall short of it, some of them are not on
 * record: the stated totals then hold up to the statement's date, the payments dated after it are
 * added to them, and nothing that needs the date of a payment is worked out. A position, a
 * commitment, a pool and a client package read it through value.ts, never on their own.
 */

/** The kinds of source that state totals, the one that counts first on one date first. */
export const STATEMENT_SOURCES = ['capital_account', 'schedule'] as const;
export type StatementSource = (typeof STATEMENT_SOURCES)[number];

/** What a statement or a schedule gives up to its date; null for what it does not state. */
export interface StatedTotals {
  asOf: IsoDate;
  source: StatementSource;
  /** Everything paid in since the start. */
  paidIn: DecimalInput | null;
  /** What is still invested on that date, at cost. */
  cost: DecimalInput | null;
  /** Everything received since the start, what may be called again included. */
  distributions: DecimalInput | null;
  /** The part of that which may be called again. */
  recallable: DecimalInput | null;
  /** What may still be called. */
  unfunded: DecimalInput | null;
  /** The first day of the period it reports on; left out, as the next two, where it gives none. */
  periodStart?: IsoDate | null;
  /** What of `paidIn` was paid in during that period. */
  contributionsInPeriod?: DecimalInput | null;
  /** What of `distributions` was received during it. */
  distributionsInPeriod?: DecimalInput | null;
}

/**
 * How the payments behind a position's figures are known: `dated`, every one on record with its
 * day; `stated`, as totals up to a date, with the payments dated since; `missing`, some are neither
 * on record nor stated: a value was given or money received with no payment before it, or a
 * statement that does not count says that more was paid in or received than is known.
 */
export const PAYMENTS_BASES = ['dated', 'stated', 'missing'] as const;
export type PaymentsBasis = (typeof PAYMENTS_BASES)[number];

/** How the payments of a set of positions are known: as the least known of them. */
export function leastKnown(bases: readonly PaymentsBasis[]): PaymentsBasis {
  if (bases.includes('missing')) return 'missing';
  return bases.includes('stated') ? 'stated' : 'dated';
}

/** The statement whose totals count on a date. */
export interface StatementInForce {
  asOf: IsoDate;
  source: StatementSource;
  /** What it says was paid in. */
  paidIn: Decimal;
  /** What it says was received; null when it does not say. */
  distributions: Decimal | null;
  recallable: Decimal | null;
  unfunded: Decimal | null;
}

/** What the payments of a position are worked out from. */
export interface PaymentRecord {
  /** The approved flows; one dated after `asOf` is left out of every sum. */
  flows: readonly TypedCashFlow[];
  /**
   * The approved statements; one dated after `asOf` states nothing yet, and only shows whether what
   * is known before it is whole, read with the flows after `asOf`.
   */
  statements: readonly StatedTotals[];
  asOf: IsoDate;
  /** The day the position was sold; left out, as with null, while it is held. */
  soldOn?: IsoDate | null;
}

/** What was paid in and received by a date, from the payments on record and what is stated. */
export interface PaymentsOnDate {
  basis: 'dated' | 'stated';
  paidIn: Decimal;
  /** Null when the totals are stated and what was received is not among them. */
  received: Decimal | null;
  recallable: Decimal | null;
  /** The statement in force, whether or not the record holds its totals; null with none. */
  statement: StatementInForce | null;
  /**
   * The day up to which that statement holds what was paid in, and what was received: its own, or
   * that of a payment it had counted ahead, also of one made after the as-of date; null with none.
   */
  heldUpTo: AddedAfter | null;
  /** The same on stated totals: the payments on record after it are added to each; null on dated ones. */
  addedAfter: AddedAfter | null;
  /**
   * The day of a statement that says that more was received than that; null when none does. The one
   * in force may be silent on what was received, or older. What was received is not known then, and
   * nothing else of this changes: the value moves by what is known.
   */
  moreReceived: IsoDate | null;
}

/** The day after which payments on record are added: to what was paid in, and to what was received. */
export interface AddedAfter {
  paidIn: IsoDate;
  received: IsoDate;
}

/** One of the two sums a position's payments come to. */
export type Side = keyof AddedAfter;

/** How much of a stated total the payments on record may fall short of and still hold it. */
const SHORT_OF_STATED = '0.02';
/** How near to it the last payment that the statement counted brings them. */
const COMES_TO_STATED = '0.001';
/** A statement may count a payment that is made within this many days after its date. */
export const COUNTED_AHEAD_DAYS = 30;
/**
 * How many days apart a day and the statement that says the totals of it may be: a close a few
 * days off the quarter end, as for a mark (section 5). What moved in any longer time is not told.
 */
const STATES_A_DAY_WITHIN = 7;

/**
 * What a statement says was paid in. What still stands invested at cost is all of it while nothing
 * came back, and only when the statement says so: after a return, cost is what is left.
 */
function statedPaidIn(said: StatedTotals): Decimal | null {
  if (said.paidIn !== null) return D(said.paidIn);
  const nothingBack = said.distributions !== null && D(said.distributions).isZero();
  return said.cost !== null && nothingBack ? D(said.cost) : null;
}

const saysPaidIn = (said: StatedTotals): boolean => statedPaidIn(said) !== null;
const saysReceived = (said: StatedTotals): boolean => said.distributions !== null;

/** True when `a` counts before `b`: the later one, and on one date the source listed first. */
const countsBefore = (a: StatedTotals, b: StatedTotals): boolean =>
  a.asOf === b.asOf
    ? STATEMENT_SOURCES.indexOf(a.source) < STATEMENT_SOURCES.indexOf(b.source)
    : a.asOf > b.asOf;

/** The statement that counts on a date among those that pass: the latest one dated on or before it. */
export function latestStatement<S extends StatedTotals>(
  statements: readonly S[],
  asOf: IsoDate,
  passes: (said: S) => boolean,
): S | null {
  let best: S | null = null;
  for (const said of statements) {
    if (said.asOf > asOf || !passes(said)) continue;
    if (best === null || countsBefore(said, best)) best = said;
  }
  return best;
}

/** The first statement after a date that gives something. */
function firstAfter(
  { statements, asOf }: Pick<PaymentRecord, 'statements' | 'asOf'>,
  gives: (said: StatedTotals) => boolean,
): StatedTotals | null {
  const [next] = statements
    .filter((said) => said.asOf > asOf && gives(said))
    .map((said) => said.asOf)
    .sort();
  return next === undefined ? null : latestStatement(statements, next, gives);
}

/**
 * The statement that speaks for something on a date: the latest by then that gives it, or with none
 * the first one after it, which shows what the record before it may be short of.
 */
const speaksFor = (
  record: Pick<PaymentRecord, 'statements' | 'asOf'>,
  gives: (said: StatedTotals) => boolean,
): StatedTotals | null =>
  latestStatement(record.statements, record.asOf, gives) ?? firstAfter(record, gives);

/** What a statement says of the two sums; null for one it does not say. */
interface Said {
  asOf: IsoDate;
  paidIn: Decimal | null;
  distributions: Decimal | null;
  /** What was paid in is read from what is left at cost, off which some of what came back came. */
  isAtCost?: boolean;
}

const read = (value: DecimalInput | null): Decimal | null => (value === null ? null : D(value));
const inAmounts = (said: StatedTotals): Said => ({
  asOf: said.asOf,
  paidIn: statedPaidIn(said),
  distributions: read(said.distributions),
});

/** The statement in force on a date as it was handed in: the latest that says what was paid in. */
export const saidInForce = <S extends StatedTotals>(
  statements: readonly S[],
  asOf: IsoDate,
): S | null => latestStatement(statements, asOf, saysPaidIn);

/** The same as the rules read it. */
export function statementInForce(
  statements: readonly StatedTotals[],
  asOf: IsoDate,
): StatementInForce | null {
  const said = saidInForce(statements, asOf);
  const paidIn = said === null ? null : statedPaidIn(said);
  if (said === null || paidIn === null) return null;
  return {
    asOf: said.asOf,
    source: said.source,
    paidIn,
    distributions: read(said.distributions),
    recallable: read(said.recallable),
    unfunded: read(said.unfunded),
  };
}

/** True when a sum of payments does not fall short of a stated total by more than the share. */
const holds = (total: Decimal, sum: Decimal): boolean =>
  sum.gte(total.minus(total.times(SHORT_OF_STATED)));
/** True when it does not pass it by more than that either: the total is that sum. */
const isThat = (total: Decimal, sum: Decimal, off: Decimal): boolean =>
  holds(total, sum) && sum.minus(off).lte(total.plus(total.times(SHORT_OF_STATED)));

/** One stated total, and what is on record of it by a day. */
interface StatedSide {
  /** Null when the statement does not say it: nothing on record falls short of it then. */
  total: Decimal | null;
  /** The sum on record and, where there is another way to count it, that sum as well. */
  sums: (day: IsoDate) => readonly [Decimal, ...Decimal[]];
  /** For what is left at cost: what came back by a day, of which some or all came off it. */
  off?: (day: IsoDate) => Decimal;
}

const heldAt = ({ total, sums }: StatedSide, day: IsoDate): boolean =>
  total === null || sums(day).some((sum) => holds(total, sum));
const reachedAt = ({ total, sums, off }: StatedSide, day: IsoDate): boolean =>
  total === null || sums(day).some((sum) => isThat(total, sum, off?.(day) ?? ZERO));

/** True when a sum is the total itself. */
const comesTo = ({ total, sums }: StatedSide, day: IsoDate): boolean =>
  total !== null &&
  sums(day).some((sum) => sum.minus(total).abs().lte(total.times(COMES_TO_STATED)));

const summedBy = new WeakMap<readonly TypedCashFlow[], Map<IsoDate, FlowSummary>>();

/**
 * The sums of the payments on record by a day. The rules ask for the same few days again and again,
 * on every date a position is worked out for, so a list that can no longer change (a frozen one) is
 * added up once for each.
 */
export function onRecordBy(flows: readonly TypedCashFlow[], day: IsoDate): FlowSummary {
  const sums = summedBy.get(flows)?.get(day) ?? summarizeFlows(flows.filter((f) => f.date <= day));
  if (Object.isFrozen(flows)) {
    const days = summedBy.get(flows) ?? new Map<IsoDate, FlowSummary>();
    summedBy.set(flows, days.set(day, sums));
  }
  return sums;
}

/** The two totals of a statement beside the payments on record. */
function sidesOf(
  said: Said,
  flows: readonly TypedCashFlow[],
): { paidIn: StatedSide; received: StatedSide } {
  const received = (day: IsoDate): Decimal => onRecordBy(flows, day).distributions;
  const paidIn: StatedSide = {
    total: said.paidIn,
    // A statement may count fees and expenses as paid in.
    sums: (day) => {
      const { contributions, feesAndExpenses } = onRecordBy(flows, day);
      return [contributions, contributions.plus(feesAndExpenses)];
    },
  };
  // Only a cost the record is short of shows that a call was counted ahead.
  const showsACall = said.isAtCost === true && !heldAt(paidIn, said.asOf);
  return {
    paidIn: showsACall ? { ...paidIn, off: (day) => said.distributions ?? received(day) } : paidIn,
    received: { total: said.distributions, sums: (day) => [received(day)] },
  };
}

/** The days on which something is on record within the 30 after a statement, the first one first. */
function daysAhead({ asOf }: Pick<Said, 'asOf'>, flows: readonly TypedCashFlow[]): IsoDate[] {
  const last = addDays(asOf, COUNTED_AHEAD_DAYS);
  const days = flows.map((f) => f.date).filter((day) => day > asOf && day <= last);
  return [...new Set(days)].sort();
}

/** The same rule for a view that sets a stated total beside a sum of payments of its own. */
export const isStatedTotal = (total: DecimalInput, sum: DecimalInput): boolean =>
  isThat(D(total), D(sum), ZERO);

/**
 * The day on which the payments on record hold what a statement says, or null when some of them
 * are not on record. That is the statement's own date, where more on record than stated holds it
 * too (a manager may state calls net of what was returned); or the day of a payment made within 30
 * days after it that the statement counted ahead, where each sum has to be the total, or to have
 * been held and not to have moved since. Asked by a day, which is not before the statement, it
 * reads the payments made by that day.
 */
function heldOn(said: Said, flows: readonly TypedCashFlow[], by?: IsoDate): IsoDate | null {
  const { paidIn, received } = sidesOf(said, flows);
  const sides = [paidIn, received];
  const { asOf } = said;
  if (sides.every((side) => heldAt(side, asOf))) return asOf;
  const stands = (side: StatedSide, day: IsoDate): boolean =>
    reachedAt(side, day) || (heldAt(side, asOf) && side.sums(day)[0].eq(side.sums(asOf)[0]));
  const days = daysAhead(said, flows).filter((day) => by === undefined || day <= by);
  return days.find((day) => sides.every((side) => stands(side, day))) ?? null;
}

/**
 * The day on which the record holds one stated total by itself: the statement's own, or that of a
 * payment within 30 days after it that brings the record to the total; null when some of it is not
 * on record.
 */
function totalHeldOn(
  side: StatedSide,
  said: Pick<Said, 'asOf'>,
  flows: readonly TypedCashFlow[],
): IsoDate | null {
  if (heldAt(side, said.asOf)) return said.asOf;
  return daysAhead(said, flows).find((day) => reachedAt(side, day)) ?? null;
}

/** For each of the two totals, a day; null where there is none. */
export interface DayOfEach {
  paidIn: IsoDate | null;
  received: IsoDate | null;
}

/** That day for each of the two totals: one the statement does not give is held on its own date. */
export function totalsHeldOn(
  { asOf, paidIn, distributions }: Pick<StatedTotals, 'asOf' | 'paidIn' | 'distributions'>,
  flows: readonly TypedCashFlow[],
): DayOfEach {
  const said = { asOf, paidIn: read(paidIn), distributions: read(distributions) };
  const sides = sidesOf(said, flows);
  return {
    paidIn: totalHeldOn(sides.paidIn, said, flows),
    received: totalHeldOn(sides.received, said, flows),
  };
}

/**
 * The day after which the payments on record are added to each stated total: the statement's own,
 * or that of a payment within 30 days after it that brings the record to the total. The statement
 * had counted that payment, and it is not added a second time because something else is not on
 * record. Money it says came back came of a call before its date: with none on record by then a
 * first call is another one and is added; so is a first receipt with nothing at all before it.
 */
function addedAfter(said: Said, flows: readonly TypedCashFlow[]): AddedAfter {
  const { asOf } = said;
  const from = (side: StatedSide): IsoDate => totalHeldOn(side, said, flows) ?? asOf;
  const { paidIn, received } = sidesOf(said, flows);
  const nothingPaid = paidIn.sums(asOf)[0].isZero();
  const nothingBack = received.sums(asOf)[0].isZero();
  const saysMoneyCameBack = said.distributions?.isZero() === false;
  return {
    paidIn: nothingPaid && saysMoneyCameBack ? asOf : from(paidIn),
    received: nothingPaid && nothingBack ? asOf : from(received),
  };
}

/**
 * The days up to which a statement holds what was paid in and what was received, within the 2%:
 * the one on which the record holds the statement or, with none, the one each total is added to
 * from. Of what it leaves out it has counted nothing ahead, and that is its own date.
 */
function heldWithin(said: Said, flows: readonly TypedCashFlow[]): AddedAfter {
  const on = heldOn(said, flows);
  if (on === null) return addedAfter(said, flows);
  return {
    paidIn: said.paidIn === null ? said.asOf : on,
    received: said.distributions === null ? said.asOf : on,
  };
}

/**
 * The same to the payment. The record may hold a total within the 2% while a small payment of it
 * is still to be made: the one that brings the record to the total itself was counted too. All
 * this is read off every payment on file, or off those by a day for each (`by`): before the last
 * payment that the statement counted is made, those before it are none of its own.
 */
function heldUpTo(said: Said, flows: readonly TypedCashFlow[], by?: AddedAfter): AddedAfter {
  const within = heldWithin(said, flows);
  const sides = sidesOf(said, flows);
  const upTo = (key: keyof AddedAfter): IsoDate => {
    const side = sides[key];
    const days = [said.asOf, ...daysAhead(said, flows)].filter((d) => !by || d <= by[key]);
    const isHeld = heldAt(side, within[key]);
    return (isHeld ? days.find((day) => comesTo(side, day)) : undefined) ?? within[key];
  };
  return { paidIn: upTo('paidIn'), received: upTo('received') };
}

/** What was paid in and received after a day, or after one of its own for each, up to another. */
export interface Moved {
  paidIn: Decimal;
  received: Decimal;
  /** The part of what was received that may be called again. */
  recallable: Decimal;
}

const each = (day: IsoDate | AddedAfter): AddedAfter =>
  typeof day === 'string' ? { paidIn: day, received: day } : day;

/** The payments on record dated after a day and by another, or after and by one for each side. */
export function onRecordBetween(
  flows: readonly TypedCashFlow[],
  after: IsoDate | AddedAfter,
  by: IsoDate | AddedAfter,
): Moved {
  const [from, to] = [each(after), each(by)];
  const on = (side: keyof AddedAfter): FlowSummary =>
    summarizeFlows(flows.filter((f) => f.date > from[side] && f.date <= to[side]));
  const { distributions, recallable } = on('received');
  return { paidIn: on('paidIn').contributions, received: distributions, recallable };
}

/** The payments on record dated after a day, or after one for each side, and by the as-of date. */
export const onRecordAfter = (
  { flows, asOf }: Pick<PaymentRecord, 'flows' | 'asOf'>,
  after: IsoDate | AddedAfter,
): Moved => onRecordBetween(flows, after, asOf);

/**
 * True when a statement says more of something than is known: by its date, and on each of the 30
 * days after it on which a payment was made that it may have counted ahead. One dated after the
 * as-of date is read with the payments after that date.
 */
function isMoreThanKnown(
  side: StatedSide,
  { asOf }: Pick<Said, 'asOf'>,
  record: PaymentRecord,
): boolean {
  const { flows } = record;
  const seen = asOf > record.asOf ? flows : flows.filter((f) => f.date <= record.asOf);
  return totalHeldOn(side, { asOf }, seen) === null;
}

/** What is known of the two totals by a day; what was paid in without the fees on record and with them. */
type Known = (day: IsoDate) => { paidIn: readonly [Decimal, Decimal]; received: Decimal };

/** What is on record by a day or, on stated totals, those and the payments since. */
function knownBy(
  { statement, addedAfter: after }: Pick<PaymentsOnDate, 'statement' | 'addedAfter'>,
  flows: readonly TypedCashFlow[],
): Known {
  return (day) => {
    const { contributions, distributions, feesAndExpenses } = onRecordBy(flows, day);
    let [paidIn, received] = [contributions, distributions];
    if (statement !== null && after !== null) {
      const since = onRecordAfter({ flows, asOf: day }, after);
      paidIn = statement.paidIn.plus(since.paidIn);
      received = (statement.distributions ?? ZERO).plus(since.received);
    }
    return { paidIn: [paidIn, paidIn.plus(feesAndExpenses)], received };
  };
}

/** The day of the statement that speaks for what was received, when it says more than is known. */
function moreReceived(record: PaymentRecord, known: Known): IsoDate | null {
  const said = speaksFor(record, saysReceived);
  if (said === null) return null;
  const side: StatedSide = {
    total: read(said.distributions),
    sums: (day) => [known(day).received],
  };
  return isMoreThanKnown(side, said, record) ? said.asOf : null;
}

/**
 * What was paid in and received by a date. With no statement in force the payments on record are
 * all there is to go by.
 */
export function paymentsOnDate(record: PaymentRecord): PaymentsOnDate {
  const { flows, asOf } = record;
  const statement = statementInForce(record.statements, asOf);
  const upTo = statement === null ? null : heldUpTo(statement, flows);
  if (statement === null || upTo === null || heldOn(statement, flows, asOf) !== null) {
    const { contributions, distributions, recallable } = onRecordBy(flows, asOf);
    return {
      basis: 'dated',
      paidIn: contributions,
      received: distributions,
      recallable,
      statement,
      heldUpTo: upTo,
      addedAfter: null,
      moreReceived: moreReceived(record, knownBy({ statement, addedAfter: null }, flows)),
    };
  }
  const since = onRecordAfter(record, upTo);
  const back = statement.distributions;
  return {
    basis: 'stated',
    paidIn: statement.paidIn.plus(since.paidIn),
    received: back?.plus(since.received) ?? null,
    recallable: statement.recallable?.plus(since.recallable) ?? null,
    statement,
    heldUpTo: upTo,
    addedAfter: upTo,
    moreReceived:
      back === null ? null : moreReceived(record, knownBy({ statement, addedAfter: upTo }, flows)),
  };
}

/** A statement dated after a day, and of which of the two totals it gives more than is known. */
export interface MoreTold {
  date: IsoDate;
  paidIn: boolean;
  received: boolean;
}

/**
 * What the first statement after a date that says what was paid in gives more of than is known by
 * its own day; null when there is none. How much of the difference came before the date nobody can
 * say, so that total is not known by then either, whatever is on record or stated by it.
 */
export function moreToldNext(record: PaymentRecord, payments: PaymentsOnDate): MoreTold | null {
  const next = firstAfter(record, saysPaidIn);
  if (next === null) return null;
  const { paidIn, distributions } = inAmounts(next);
  const known = knownBy(payments, record.flows);
  const isMore = (side: StatedSide): boolean => isMoreThanKnown(side, next, record);
  return {
    date: next.asOf,
    paidIn: isMore({ total: paidIn, sums: (day) => known(day).paidIn }),
    // Not stated by the date, it is open already, with nothing to set the next figure against.
    received:
      payments.received !== null &&
      isMore({ total: distributions, sums: (day) => [known(day).received] }),
  };
}

/**
 * The day of the last statement that is silent on what was paid in and has more left at cost than
 * is known to have been, the fees counted; null when none does. What is left was paid in, whatever
 * came back, and it falls with each return: an older one shows it too. It is asked where nobody
 * says what was paid in on its date or later, and not of a loan, whose cost may hold interest that
 * was added to it.
 */
export function moreLeftAtCost(record: PaymentRecord, payments: PaymentsOnDate): IsoDate | null {
  const { flows, asOf } = record;
  const { statement } = payments;
  const isLoan = flows.some(
    ({ kind, amount }) => (kind === 'interest' || kind === 'principal') && !D(amount).isZero(),
  );
  if (isLoan) return null;
  const next = statement === null ? firstAfter(record, saysPaidIn) : null;
  const statements = record.statements.filter((said) =>
    statement === null
      ? next === null || said.asOf < next.asOf
      : said.asOf > statement.asOf && said.asOf <= asOf,
  );
  const known = knownBy(payments, flows);
  const isShort = (said: StatedTotals): boolean => {
    const side: StatedSide = {
      total: read(said.cost),
      sums: (day) => known(day).paidIn,
      off: (day) => read(said.distributions) ?? known(day).received,
    };
    return isMoreThanKnown(side, said, record);
  };
  // With none by the date, the first one after it shows what the record may be short of.
  const said =
    latestStatement(statements, asOf, isShort) ??
    speaksFor({ statements, asOf }, ({ cost }) => cost !== null);
  return said !== null && isShort(said) ? said.asOf : null;
}

/** The days up to which a value holds what was paid in and what was received. */
export interface HeldByValue extends AddedAfter {
  /** The same within the 2%, where a small payment may count as one it does not hold, or as one it does. */
  within: AddedAfter;
}

/**
 * How far a value of a day holds what was paid in and what was received: up to the day or, where a
 * statement of that very day counted a payment made within 30 days after it, up to that payment,
 * as its totals do. The statement need not be the one in force: a later one does not change what a
 * value holds. Each sum is read from the one of the day that gives it, and while none says what
 * was paid in, from what one has left at cost. A small payment counts as held once the totals
 * beside the value hold it (`by`): before that it is too small to leave either of them open.
 */
export function heldByValueOf(
  day: IsoDate,
  { flows, statements }: Pick<PaymentRecord, 'flows' | 'statements'>,
  by: AddedAfter,
): HeldByValue {
  const ofTheDay = statements.filter((said) => said.asOf === day);
  const first = (gives: (said: StatedTotals) => boolean): StatedTotals | null =>
    latestStatement(ofTheDay, day, gives);
  const paidIn = first(saysPaidIn);
  const atCost = first((said) => said.cost !== null)?.cost ?? null;
  const said = {
    asOf: day,
    paidIn: paidIn === null ? read(atCost) : statedPaidIn(paidIn),
    distributions: read(first(saysReceived)?.distributions ?? null),
    isAtCost: paidIn === null,
  };
  return { ...heldUpTo(said, flows, by), within: heldWithin(said, flows) };
}

/**
 * The days up to which the totals hold what was paid in and what was received: the as-of date or,
 * where stated ones counted a payment made after that, the day of it.
 */
export function heldByTotals(
  { addedAfter: after }: Pick<PaymentsOnDate, 'addedAfter'>,
  asOf: IsoDate,
): AddedAfter {
  return {
    paidIn: laterOf(asOf, after?.paidIn ?? asOf),
    received: laterOf(asOf, after?.received ?? asOf),
  };
}

/** What a statement says of one of the two sums; null when it does not say. */
const statedOf = (said: StatedTotals, side: Side): Decimal | null =>
  side === 'paidIn' ? statedPaidIn(said) : read(said.distributions);

/**
 * The totals a statement's period opened with, as a statement of the day before it: what it
 * states less what it says moved in the period. Null where it gives no period or nothing of what
 * moved in it, and where it says that more moved in the period than in all.
 */
function openingOf(said: StatedTotals): StatedTotals | null {
  const start = said.periodStart ?? null;
  if (start === null || start > said.asOf) return null;
  const before = (side: Side, moved: DecimalInput | null | undefined): Decimal | null =>
    moved === null || moved === undefined ? null : (statedOf(said, side)?.minus(moved) ?? null);
  const paidIn = before('paidIn', said.contributionsInPeriod);
  const distributions = before('received', said.distributionsInPeriod);
  if (paidIn === null && distributions === null) return null;
  if (paidIn?.isNegative() || distributions?.isNegative()) return null;
  return {
    asOf: addDays(start, -1),
    source: said.source,
    paidIn,
    cost: null,
    distributions,
    recallable: null,
    unfunded: null,
  };
}

/**
 * Statements, and what their periods opened with. Of two of one source on one day the first listed
 * counts, so a statement somebody gave for a day counts before an opening worked out for it.
 */
const withOpenings = (statements: readonly StatedTotals[]): StatedTotals[] => [
  ...statements,
  ...statements.map(openingOf).filter((said) => said !== null),
];

/** A sum by a day as somebody tells it, and the statement it rests on. */
interface Told {
  sum: Decimal;
  said: StatedTotals;
}

/**
 * A stated total brought to a day: with the payments on record between those it holds and the day,
 * or less those it holds that were made after it.
 */
const broughtTo = (
  day: IsoDate,
  said: StatedTotals,
  side: Side,
  flows: readonly TypedCashFlow[],
): Told => {
  const holds = heldUpTo(inAmounts(said), flows)[side];
  const since = onRecordAfter({ flows, asOf: day }, holds)[side];
  const ahead = onRecordAfter({ flows, asOf: holds }, day)[side];
  return { sum: (statedOf(said, side) ?? ZERO).plus(since).minus(ahead), said };
};

/**
 * One of the two sums as the last total of it by a day has it, brought to the day up to which a
 * value of that day holds payments (`upTo`); null where nobody gave one.
 */
export function lastToldBy(
  side: Side,
  day: IsoDate,
  upTo: IsoDate,
  { flows, statements }: Pick<PaymentRecord, 'flows' | 'statements'>,
): Decimal | null {
  const gives = (said: StatedTotals): boolean => statedOf(said, side) !== null;
  const said = latestStatement(withOpenings(statements), day, gives);
  return said === null ? null : broughtTo(upTo, said, side, flows).sum;
}

/** The fees and expenses on record, which a source may count as paid in and another apart. */
const feesOf = (
  side: Side,
  flows: readonly TypedCashFlow[],
  after: IsoDate | null,
  by: IsoDate,
): Decimal =>
  side === 'received'
    ? ZERO
    : summarizeFlows(flows.filter((f) => (after === null || f.date > after) && f.date <= by))
        .feesAndExpenses;

/**
 * One of the two sums by a day, as one source tells it: the last total it stated by then, with the
 * payments on record since. Null where nobody can say that nothing else moved in between. Nothing
 * is taken to have within a week of the statement and up to a payment it counted ahead; where the
 * payments on record come to what its next total has more; and after the statement in force, unless
 * the other source says that there was more. A total stated in the week after the day tells it as
 * well, less the payments on record in between, but for the money of a sale, which comes in just
 * those days.
 */
function toldBy(
  source: StatementSource,
  side: Side,
  day: IsoDate,
  { flows, statements, soldOn = null }: PaymentRecord,
  inForce: StatementInForce | null,
): Told | null {
  const gives = (said: StatedTotals): boolean => statedOf(said, side) !== null;
  const totalOf = (said: StatedTotals): Decimal => statedOf(said, side) ?? ZERO;
  const upTo = (said: StatedTotals): IsoDate => heldUpTo(inAmounts(said), flows)[side];

  const own = withOpenings(statements.filter((said) => said.source === source));
  const last = latestStatement(own, day, gives);
  const next = firstAfter({ statements: own, asOf: day }, gives);
  if (last !== null) {
    const brought = broughtTo(day, last, side, flows);
    const others = statements.filter((said) => said.source !== source && said.asOf > last.asOf);
    const saysMore = (said: StatedTotals | null): boolean => {
      if (said === null) return false;
      const sums = (by: IsoDate): [Decimal, Decimal] => {
        const { sum } = broughtTo(by, last, side, flows);
        return [sum, sum.plus(feesOf(side, flows, null, by))];
      };
      return totalHeldOn({ total: statedOf(said, side), sums }, said, flows) === null;
    };
    if (!saysMore(latestStatement(others, day, gives))) {
      if (day <= laterOf(addDays(last.asOf, STATES_A_DAY_WITHIN), upTo(last))) return brought;
      const isLastWord = source === inForce?.source && last.asOf === inForce.asOf;
      if (next === null)
        return isLastWord && !saysMore(firstAfter({ statements: others, asOf: day }, gives))
          ? brought
          : null;
    }
    if (next !== null) {
      const [moved, after, by] = [totalOf(next).minus(totalOf(last)), upTo(last), upTo(next)];
      const sum = onRecordAfter({ flows, asOf: by }, after)[side];
      const withFees = sum.plus(feesOf(side, flows, after, by));
      if ([sum, withFees].some((s) => isThat(moved, s, ZERO))) return brought;
    }
  }
  if (next === null || next.asOf > addDays(day, STATES_A_DAY_WITHIN)) return null;
  const isAtASale = side === 'received' && soldOn !== null && soldOn >= day && soldOn <= next.asOf;
  return isAtASale ? null : broughtTo(day, next, side, flows);
}

/** True when two sums by a day are one: within 2% of either, or but for the fees on record by it. */
const isOne = (a: Decimal, b: Decimal, fees: Decimal): boolean =>
  [ZERO, fees].some((f) => isThat(a, b.plus(f), ZERO) || isThat(b, a.plus(f), ZERO));

/** What one source tells moved of a sum between two days, and the whole of it by the second. */
interface ToldBetween {
  moved: Decimal;
  byThen: Decimal;
  said: StatedTotals;
}

/**
 * What each source tells moved of a sum between two days (docs/08 rule 18.10), and all of it by
 * the second with no first: its total by the one less that by the other. The source in force on
 * the last day asked about comes first. Two sources may not count alike (fees, what was returned
 * and called again), so each is set against itself.
 *
 * On either day it has to agree with the source in force on that day. Two accounts that differ on
 * a day, one of which had counted a payment ahead, would tell that payment before it and after it.
 */
export function toldBySources(
  side: Side,
  from: IsoDate | null,
  to: IsoDate,
  record: PaymentRecord,
  inForce: StatementInForce | null,
): ToldBetween[] {
  const { flows, statements } = record;
  const by = (source: StatementSource, day: IsoDate): Told | null => {
    const told = toldBy(source, side, day, record, inForce);
    const first = statementInForce(statements, day)?.source ?? source;
    if (told === null || first === source) return told;
    const counts = toldBy(first, side, day, record, inForce);
    const fees = feesOf(side, flows, null, day);
    return counts === null || isOne(counts.sum, told.sum, fees) ? told : null;
  };
  const isFirst = (source: StatementSource): number => (source === inForce?.source ? 0 : 1);
  const sources = [...STATEMENT_SOURCES].sort((a, b) => isFirst(a) - isFirst(b));
  return sources.flatMap((source) => {
    const end = by(source, to);
    const start = from === null ? ZERO : by(source, from)?.sum;
    if (end === null || start === undefined) return [];
    return [{ moved: end.sum.minus(start), byThen: end.sum, said: end.said }];
  });
}

/** A day, and the days up to which the value of it holds what was paid in and what was received. */
export interface ValueDay {
  day: IsoDate;
  holds: AddedAfter;
}

/**
 * Whether somebody says that a sum is another one by the second of two days than by the first, where
 * nobody can say how much of it moved between them: the last word on it by each day, one of the week
 * after counted as in `toldBy`, with the payments that the value of the day holds. With none by the
 * first day the second is set against what was known then (`known`); null where that was open, and
 * nothing is said to have moved.
 */
export function isToldToHaveMoved(
  side: Side,
  from: ValueDay,
  to: ValueDay,
  { flows, statements }: PaymentRecord,
  known: Decimal | null,
): boolean {
  const words = withOpenings(statements).filter((said) => statedOf(said, side) !== null);
  const lastBy = ({ day }: ValueDay): StatedTotals | null =>
    latestStatement(words, addDays(day, STATES_A_DAY_WITHIN), () => true);
  const [then, now] = [lastBy(from), lastBy(to)];
  if (now === null) return false;
  const { sum } = broughtTo(to.holds[side], now, side, flows);
  const fees = feesOf(side, flows, null, to.holds[side]);
  if (then === null) return known !== null && !isOne(sum, known, fees);
  // Two sources may count apart, and round: one is set against itself where both spoke that day.
  const isTheSame = (said: StatedTotals): boolean => {
    const before = broughtTo(from.holds[side], said, side, flows).sum;
    return said.source === now.source ? before.eq(sum) : isOne(sum, before, fees);
  };
  return !words.filter((said) => said.asOf === then.asOf).some(isTheSame);
}

/** What moved since a value was given, to bring the value to the as-of date. */
export interface MovedSince {
  paidIn: Decimal;
  received: Decimal;
  /**
   * The most that can have been received: more than `received` where a stated total holds money and
   * nobody says whether it came before the value or after it, and where the last total of what was
   * received has more than the totals that count, which may be silent on it.
   */
  mostReceived: Decimal;
  /** The days the two are counted up to: the as-of date, or a later payment a total had counted. */
  upTo: AddedAfter;
}

/**
 * What moved between what a value holds (`after`) and what the totals hold on the as-of date. That
 * is the sum of the payments on record, unless the totals were stated after the day of the value: a
 * payment between the two may then have no date on record. What moved is then what one source
 * tells of it, the one of the totals first. Where none tells it, it is the difference between the
 * total and the last word on it by the day, however old, brought to the day by the payments on
 * record; or, with none by then, the first word after it, and what is on record up to that. On one
 * date the source of the totals is read first. A total is set against what was stated and never
 * against the record, which may count fees apart. The other source may as well, or round: where its
 * word and the payments on record since come to the total only they moved, and nothing did where it
 * said more.
 */
export function movedSince(
  day: IsoDate,
  after: AddedAfter,
  payments: PaymentsOnDate,
  record: PaymentRecord,
): MovedSince {
  const { flows, asOf } = record;
  const { basis, statement } = payments;
  const totals = heldByTotals(payments, asOf);
  // One dated after the as-of date states nothing yet, nor does the period it reports on. A payment
  // after it that one by the date had counted is in that one's totals all the same.
  const statements = record.statements.filter((said) => said.asOf <= asOf);

  const since = (side: Side): { moved: Decimal; most: Decimal; upTo: IsoDate } => {
    const now = payments[side];
    const onRecordTo = (from: IsoDate, to: IsoDate): Decimal =>
      onRecordBetween(flows, from, to)[side];
    const byRecord = (moved: Decimal) => ({ moved, most: moved, upTo: totals[side] });
    const by = earlierOf(day, after[side]);
    const isOwn = ({ source }: StatedTotals): boolean => source === statement?.source;
    const gives = (said: StatedTotals): boolean => statedOf(said, side) !== null;
    const words = withOpenings(statements).filter(gives);
    const word =
      latestStatement(words, by, gives) ?? firstAfter({ statements: words, asOf: by }, gives);
    const then = words.find((said) => isOwn(said) && said.asOf === word?.asOf) ?? word;
    if (
      basis === 'dated' ||
      statement === null ||
      then === null ||
      now === null ||
      statement.asOf <= by
    )
      return byRecord(onRecordTo(after[side], totals[side]));
    // The value moves by the total that counts: another source has to have the same by now. Both
    // are asked up to the last payment the totals hold, which may be made after the date.
    const last = totals[side];
    const fees = feesOf(side, flows, null, last);
    const told = toldBySources(side, after[side], last, { ...record, statements }, statement).find(
      ({ moved, byThen, said }) => isOwn(said) || (!moved.isNegative() && isOne(now, byThen, fees)),
    );
    if (told !== undefined) return byRecord(told.moved);

    // Up to a first word after the day it is what is on record, and from there the difference.
    const isAfter = then.asOf > by;
    const start = isAfter ? heldUpTo(inAmounts(then), flows)[side] : after[side];
    const { sum } = broughtTo(start, then, side, flows);
    const dated = onRecordTo(start, totals[side]);
    const least = now.minus(sum);
    let rest = { moved: least, most: least, upTo: laterOf(asOf, heldUpTo(statement, flows)[side]) };
    if (!isOwn(then)) {
      if (isThat(now, sum.plus(dated), ZERO)) rest = byRecord(dated);
      else if (rest.moved.isNegative()) rest = byRecord(ZERO);
    }
    if (!isAfter) return rest;
    const moved = rest.moved.plus(onRecordTo(after[side], start));
    const { contributions, distributions } = onRecordBy(flows, by);
    const before = side === 'paidIn' ? contributions : distributions;
    return { ...rest, moved, most: Decimal.max(moved, now.minus(before)) };
  };

  const paidIn = since('paidIn');
  const received = since('received');
  /** What the last word on what was received has more than the last one by the value, if any. */
  const lastWord = (): Decimal => {
    const from = after.received;
    const before =
      lastToldBy('received', earlierOf(day, from), from, record) ??
      onRecordBy(record.flows, from).distributions;
    return lastToldBy('received', asOf, received.upTo, record)?.minus(before) ?? ZERO;
  };
  const isOpen = payments.received === null || payments.moreReceived !== null;
  return {
    paidIn: paidIn.moved,
    received: received.moved,
    mostReceived: isOpen ? Decimal.max(received.most, lastWord()) : received.most,
    upTo: { paidIn: paidIn.upTo, received: received.upTo },
  };
}

/** The day on which the record holds one total of a statement; null when some of it is not on record. */
const onRecordFrom = (
  said: StatedTotals,
  side: Side,
  flows: readonly TypedCashFlow[],
): IsoDate | null => totalHeldOn(sidesOf(inAmounts(said), flows)[side], said, flows);

/**
 * True where by a day the payments on record hold the last total of a sum stated by then, if any,
 * or will with one that the total had counted ahead: neither has that one by the day.
 */
export function holdsLastTotal(
  side: Side,
  day: IsoDate,
  { flows, statements }: Pick<PaymentRecord, 'flows' | 'statements'>,
): boolean {
  const last = latestStatement(statements, day, (said) => statedOf(said, side) !== null);
  if (last === null) return true;
  const from = onRecordFrom(last, side, flows);
  return from !== null && from <= laterOf(day, heldUpTo(inAmounts(last), flows)[side]);
}

/**
 * True while the payments on record are all there are of a sum by the as-of date, as far as anybody
 * says. By then they hold the last total stated by then, and later the next one where that is older
 * than a week: something after it may not be on record. The record is read with what is dated later.
 */
export function isWholeOnRecord(side: Side, record: PaymentRecord): boolean {
  const { flows, asOf } = record;
  if (!holdsLastTotal(side, asOf, record)) return false;
  const statements = withOpenings(record.statements);
  const gives = (said: StatedTotals): boolean => statedOf(said, side) !== null;
  const last = latestStatement(record.statements, asOf, gives);
  if (last !== null && addDays(last.asOf, STATES_A_DAY_WITHIN) >= asOf) return true;
  const isOwn = (said: StatedTotals): boolean => said.source === last?.source;
  const next =
    firstAfter({ statements, asOf }, (said) => gives(said) && isOwn(said)) ??
    firstAfter({ statements, asOf }, gives);
  return next === null || onRecordFrom(next, side, flows) !== null;
}

/** What was paid in and received between two days; null for what nobody can say. */
export interface MovedBetween {
  paidIn: Decimal | null;
  received: Decimal | null;
  /** Whether anything moved, as far as the record shows, also where nobody can say how much. */
  hasMoved: boolean;
}

/** The statement in force as it travels (docs/08 section 1). */
export interface StatedFacts {
  asOf: IsoDate;
  source: StatementSource;
  paidIn: string;
  distributions: string | null;
}

export function statedAsItTravels(statement: StatementInForce | null): StatedFacts | null {
  if (statement === null) return null;
  return {
    asOf: statement.asOf,
    source: statement.source,
    paidIn: travels(statement.paidIn),
    distributions: travels(statement.distributions),
  };
}
