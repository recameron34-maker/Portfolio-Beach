import type { FlowSummary, TypedCashFlow } from './cashflows.js';
import { summarizeFlows } from './cashflows.js';
import type { IsoDate } from './dates.js';
import { addDays } from './dates.js';
import type { Decimal, DecimalInput } from './decimal.js';
import { D, travels } from './decimal.js';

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
}

/**
 * How the payments behind a position's figures are known: `dated`, every one on record with its
 * day; `stated`, as totals up to a date, with the payments dated since; `missing`, some are neither
 * on record nor stated: a value was given or money received with no payment before it, or a later
 * statement says that more was paid than the record holds.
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
   * The approved statements; one dated after `asOf` states nothing yet, and only shows whether the
   * record before it is whole (`nextStatementNotHeld`, which reads the flows after `asOf` too).
   */
  statements: readonly StatedTotals[];
  asOf: IsoDate;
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
  /** The day the payments on record hold the stated totals: the statement's own, or up to 30 days later. */
  heldOn: IsoDate | null;
  /** On stated totals, the day after which the payments on record are added to each; null on dated ones. */
  addedAfter: AddedAfter | null;
}

/** The day after which payments on record are added: to what was paid in, and to what was received. */
export interface AddedAfter {
  paidIn: IsoDate;
  received: IsoDate;
}

/** How much of a stated total the payments on record may fall short of and still hold it. */
const SHORT_OF_STATED = '0.02';
/** A statement may count a payment that is made within this many days after its date. */
const COUNTED_AHEAD_DAYS = 30;

/**
 * What a statement says was paid in. What still stands invested at cost is all of it while nothing
 * came back, and only when the statement says so: after a return, cost is what is left.
 */
function statedPaidIn(said: StatedTotals): Decimal | null {
  if (said.paidIn !== null) return D(said.paidIn);
  const nothingBack = said.distributions !== null && D(said.distributions).isZero();
  return said.cost !== null && nothingBack ? D(said.cost) : null;
}

/** True when `a` counts before `b`: the later one, and on one date the source listed first. */
const countsBefore = (a: StatedTotals, b: StatedTotals): boolean =>
  a.asOf === b.asOf
    ? STATEMENT_SOURCES.indexOf(a.source) < STATEMENT_SOURCES.indexOf(b.source)
    : a.asOf > b.asOf;

/** The statement that counts on a date among those that pass: the latest one dated on or before it. */
export function latestStatement(
  statements: readonly StatedTotals[],
  asOf: IsoDate,
  passes: (said: StatedTotals) => boolean,
): StatedTotals | null {
  let best: StatedTotals | null = null;
  for (const said of statements) {
    if (said.asOf > asOf || !passes(said)) continue;
    if (best === null || countsBefore(said, best)) best = said;
  }
  return best;
}

/** What a statement says of the two sums; null for one it does not say. */
interface Said {
  asOf: IsoDate;
  paidIn: Decimal | null;
  distributions: Decimal | null;
}

const read = (value: DecimalInput | null): Decimal | null => (value === null ? null : D(value));
const inAmounts = (said: StatedTotals): Said => ({
  asOf: said.asOf,
  paidIn: statedPaidIn(said),
  distributions: read(said.distributions),
});

/** The statement in force on a date: the latest that says what was paid in. */
export function statementInForce(
  statements: readonly StatedTotals[],
  asOf: IsoDate,
): StatementInForce | null {
  const said = latestStatement(statements, asOf, (s) => statedPaidIn(s) !== null);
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
const isThat = (total: Decimal, sum: Decimal): boolean =>
  holds(total, sum) && sum.lte(total.plus(total.times(SHORT_OF_STATED)));

/** One stated total, and what is on record of it by a day. */
interface StatedSide {
  /** Null when the statement does not say it: nothing on record falls short of it then. */
  total: Decimal | null;
  /** The sum on record and, where there is another way to count it, that sum as well. */
  sums: (day: IsoDate) => readonly [Decimal, ...Decimal[]];
}

const heldAt = ({ total, sums }: StatedSide, day: IsoDate): boolean =>
  total === null || sums(day).some((sum) => holds(total, sum));
const reachedAt = ({ total, sums }: StatedSide, day: IsoDate): boolean =>
  total === null || sums(day).some((sum) => isThat(total, sum));

/** The two totals of a statement beside the payments on record. */
function sidesOf(
  said: Said,
  flows: readonly TypedCashFlow[],
): { paidIn: StatedSide; received: StatedSide } {
  const upTo = (day: IsoDate): FlowSummary => summarizeFlows(flows.filter((f) => f.date <= day));
  return {
    paidIn: {
      total: said.paidIn,
      // A statement may count fees and expenses as paid in.
      sums: (day) => {
        const { contributions, feesAndExpenses } = upTo(day);
        return [contributions, contributions.plus(feesAndExpenses)];
      },
    },
    received: { total: said.distributions, sums: (day) => [upTo(day).distributions] },
  };
}

/** The days on which something is on record within the 30 after a statement, the first one first. */
function daysAhead(said: Said, flows: readonly TypedCashFlow[]): IsoDate[] {
  const last = addDays(said.asOf, COUNTED_AHEAD_DAYS);
  const days = flows.map((f) => f.date).filter((day) => day > said.asOf && day <= last);
  return [...new Set(days)].sort();
}

/**
 * The day on which the payments on record hold what a statement says, or null when some of them
 * are not on record. That is the statement's own date, where more on record than stated holds it
 * too (a manager may state calls net of what was returned); or the day of a payment made within 30
 * days after it that the statement counted ahead, where each sum has to be the total, or to have
 * been held and not to have moved since.
 */
function heldOn(said: Said, flows: readonly TypedCashFlow[]): IsoDate | null {
  const { paidIn, received } = sidesOf(said, flows);
  const sides = [paidIn, received];
  const { asOf } = said;
  if (sides.every((side) => heldAt(side, asOf))) return asOf;
  const stands = (side: StatedSide, day: IsoDate): boolean =>
    reachedAt(side, day) || (heldAt(side, asOf) && side.sums(day)[0].eq(side.sums(asOf)[0]));
  return daysAhead(said, flows).find((day) => sides.every((side) => stands(side, day))) ?? null;
}

/**
 * The day after which the payments on record are added to each stated total: the statement's own,
 * or that of a payment within 30 days after it that brings the record to the total. The statement
 * had counted that payment, and it is not added a second time because something else is not on
 * record. Where nothing is on record by the statement's date, nothing shows that it had.
 */
function addedAfter(said: Said, flows: readonly TypedCashFlow[]): AddedAfter {
  const { asOf } = said;
  const days = daysAhead(said, flows);
  const from = (side: StatedSide): IsoDate =>
    heldAt(side, asOf) || side.sums(asOf)[0].isZero()
      ? asOf
      : (days.find((day) => reachedAt(side, day)) ?? asOf);
  const { paidIn, received } = sidesOf(said, flows);
  return { paidIn: from(paidIn), received: from(received) };
}

/** What was paid in and received after a day, or after one of its own for each, up to another. */
export interface Moved {
  paidIn: Decimal;
  received: Decimal;
  /** The part of what was received that may be called again. */
  recallable: Decimal;
}

/** The payments on record dated after a day, or after one for each side, and by the as-of date. */
export function onRecordAfter(
  { flows, asOf }: Pick<PaymentRecord, 'flows' | 'asOf'>,
  after: IsoDate | AddedAfter,
): Moved {
  const { paidIn, received } =
    typeof after === 'string' ? { paidIn: after, received: after } : after;
  const since = (day: IsoDate): FlowSummary =>
    summarizeFlows(flows.filter((f) => f.date > day && f.date <= asOf));
  const { distributions, recallable } = since(received);
  return { paidIn: since(paidIn).contributions, received: distributions, recallable };
}

/** What a statement says brought to a later day: its totals, and the payments on record since. */
function broughtTo(day: IsoDate, said: Said, flows: readonly TypedCashFlow[]): Said {
  const known = flows.filter((f) => f.date <= day);
  const since = onRecordAfter({ flows: known, asOf: day }, addedAfter(said, known));
  return {
    asOf: day,
    paidIn: said.paidIn?.plus(since.paidIn) ?? null,
    distributions: said.distributions?.plus(since.received) ?? null,
  };
}

/**
 * What was paid in and received by a date. With no statement in force the payments on record are
 * all there is to go by.
 */
export function paymentsOnDate(record: PaymentRecord): PaymentsOnDate {
  const known = record.flows.filter((f) => f.date <= record.asOf);
  const statement = statementInForce(record.statements, record.asOf);
  const held = statement === null ? null : heldOn(statement, known);
  if (statement === null || held !== null) {
    const { contributions, distributions, recallable } = summarizeFlows(known);
    return {
      basis: 'dated',
      paidIn: contributions,
      received: distributions,
      recallable,
      statement,
      heldOn: held,
      addedAfter: null,
    };
  }
  const after = addedAfter(statement, known);
  const since = onRecordAfter(record, after);
  return {
    basis: 'stated',
    paidIn: statement.paidIn.plus(since.paidIn),
    received: statement.distributions?.plus(since.received) ?? null,
    recallable: statement.recallable?.plus(since.recallable) ?? null,
    statement,
    heldOn: null,
    addedAfter: after,
  };
}

/**
 * The first statement dated after a date, when it says that payments up to its own are not on
 * record; null when there is none or the record holds it. How much of what is missing came before
 * the date nobody can say, so what was paid in by then is not known either, whatever is on record.
 */
export function nextStatementNotHeld({
  flows,
  statements,
  asOf,
}: PaymentRecord): StatementInForce | null {
  let next: IsoDate | null = null;
  for (const said of statements) {
    if (said.asOf <= asOf || statedPaidIn(said) === null) continue;
    if (next === null || said.asOf < next) next = said.asOf;
  }
  const statement = next === null ? null : statementInForce(statements, next);
  return statement === null || heldOn(statement, flows) !== null ? null : statement;
}

/**
 * What moved between a day and the as-of date. That is the sum of the payments on record, unless
 * the totals were stated after the day: a payment between the two may then have no date on record.
 * It is known where the same source stated the total on or before the day as well: it is what that
 * total moved by, set against what the source said itself and the payments since, never against
 * the record, which may count fees apart. Two sources may not count alike either (fees, what was
 * returned and called again), so between two of them, and with none before the day, the payments
 * on record are what is known.
 */
export function movedSince(
  day: IsoDate,
  payments: PaymentsOnDate,
  record: PaymentRecord,
): Pick<Moved, 'paidIn' | 'received'> {
  const onRecord = onRecordAfter(record, day);
  const { basis, statement } = payments;
  if (basis === 'dated' || statement === null || statement.asOf <= day) return onRecord;
  const same = record.statements.filter((said) => said.source === statement.source);
  const then = (gives: (said: StatedTotals) => boolean): Said | null => {
    const said = latestStatement(same, day, gives);
    return said === null ? null : broughtTo(day, inAmounts(said), record.flows);
  };
  const paidIn = then((said) => statedPaidIn(said) !== null)?.paidIn ?? null;
  const received = then((said) => said.distributions !== null)?.distributions ?? null;
  return {
    paidIn: paidIn === null ? onRecord.paidIn : payments.paidIn.minus(paidIn),
    received:
      received === null || payments.received === null
        ? onRecord.received
        : payments.received.minus(received),
  };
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
