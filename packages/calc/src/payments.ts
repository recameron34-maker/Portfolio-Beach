import type { FlowSummary, TypedCashFlow } from './cashflows.js';
import { summarizeFlows } from './cashflows.js';
import type { IsoDate } from './dates.js';
import { addDays } from './dates.js';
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
}

/** How much of a stated total the payments on record may fall short of and still hold it. */
const SHORT_OF_STATED = '0.02';
/** A statement may count a payment that is made within this many days after its date. */
const COUNTED_AHEAD_DAYS = 30;
/**
 * How many days older than a day the totals stated for it may be: a close a few days off the
 * quarter end, as for a mark (section 5). What moved in any longer time is not in them.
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

/** The statement in force on a date: the latest that says what was paid in. */
export function statementInForce(
  statements: readonly StatedTotals[],
  asOf: IsoDate,
): StatementInForce | null {
  const said = latestStatement(statements, asOf, (s) => statedPaidIn(s) !== null);
  const paidIn = said === null ? null : statedPaidIn(said);
  if (said === null || paidIn === null) return null;
  const read = (value: DecimalInput | null): Decimal | null => (value === null ? null : D(value));
  return {
    asOf: said.asOf,
    source: said.source,
    paidIn,
    distributions: read(said.distributions),
    recallable: read(said.recallable),
    unfunded: read(said.unfunded),
  };
}

/** One total less another; null where either is not known. */
const difference = (a: Decimal | null, b: Decimal | null): Decimal | null =>
  a === null || b === null ? null : a.minus(b);

/** True when a sum of payments does not fall short of a stated total by more than the share. */
const holds = (total: Decimal, sum: Decimal): boolean =>
  sum.gte(total.minus(total.times(SHORT_OF_STATED)));
/** True when it does not pass it by more than that either: the total is that sum. */
const isThat = (total: Decimal, sum: Decimal): boolean =>
  holds(total, sum) && sum.lte(total.plus(total.times(SHORT_OF_STATED)));

/**
 * The day on which the payments on record hold what a statement says, or null when some of them
 * are not on record. A statement may count fees and expenses as paid in, so the contributions
 * count with and without them. That is the statement's own date, where more on record than stated
 * holds it too (a manager may state calls net of what was returned); or the day of a payment made
 * within 30 days after it that the statement counted ahead, where the sum has to be the total.
 */
function heldOn(said: StatementInForce, flows: readonly TypedCashFlow[]): IsoDate | null {
  const upTo = (day: IsoDate): FlowSummary => summarizeFlows(flows.filter((f) => f.date <= day));
  const own = upTo(said.asOf);
  const back = said.distributions;
  const paidHeld = holds(said.paidIn, own.contributions.plus(own.feesAndExpenses));
  const backHeld = back === null || holds(back, own.distributions);
  if (paidHeld && backHeld) return said.asOf;
  const last = addDays(said.asOf, COUNTED_AHEAD_DAYS);
  const days = flows.map((f) => f.date).filter((day) => day > said.asOf && day <= last);
  for (const day of [...new Set(days)].sort()) {
    const then = upTo(day);
    const paidThen =
      isThat(said.paidIn, then.contributions) ||
      isThat(said.paidIn, then.contributions.plus(then.feesAndExpenses)) ||
      (paidHeld && then.contributions.eq(own.contributions));
    const backThen =
      back === null ||
      isThat(back, then.distributions) ||
      (backHeld && then.distributions.eq(own.distributions));
    if (paidThen && backThen) return day;
  }
  return null;
}

/** The sums of the payments on record dated after a day and on or before the as-of date. */
export function onRecordSince(
  { flows, asOf }: Pick<PaymentRecord, 'flows' | 'asOf'>,
  day: IsoDate,
): FlowSummary {
  return summarizeFlows(flows.filter((f) => f.date > day && f.date <= asOf));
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
    };
  }
  const since = onRecordSince(record, statement.asOf);
  return {
    basis: 'stated',
    paidIn: statement.paidIn.plus(since.contributions),
    received: statement.distributions?.plus(since.distributions) ?? null,
    recallable: statement.recallable?.plus(since.recallable) ?? null,
    statement,
    heldOn: null,
  };
}

/** The first statement dated after a day that says what was paid in; null when there is none. */
function statementAfter(
  statements: readonly StatedTotals[],
  day: IsoDate,
): StatementInForce | null {
  let next: IsoDate | null = null;
  for (const said of statements) {
    if (said.asOf <= day || statedPaidIn(said) === null) continue;
    if (next === null || said.asOf < next) next = said.asOf;
  }
  return next === null ? null : statementInForce(statements, next);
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
  const next = statementAfter(statements, asOf);
  return next === null || heldOn(next, flows) !== null ? null : next;
}

/**
 * The totals a statement's period opened with, as a statement of the day before it: what it
 * states less what it says moved in the period. Null where it gives no period or not what was
 * paid in during it, and where it says that more moved in the period than in all.
 */
function openingOf(said: StatedTotals): StatedTotals | null {
  const paidIn = statedPaidIn(said);
  const start = said.periodStart ?? null;
  const called = said.contributionsInPeriod ?? null;
  if (paidIn === null || start === null || called === null || start > said.asOf) return null;
  const back = said.distributionsInPeriod ?? null;
  const before = paidIn.minus(called);
  const received =
    said.distributions === null || back === null ? null : D(said.distributions).minus(back);
  if (before.lt(ZERO) || received?.lt(ZERO)) return null;
  return {
    asOf: addDays(start, -1),
    source: said.source,
    paidIn: before,
    cost: null,
    distributions: received,
    recallable: null,
    unfunded: null,
  };
}

/**
 * Every day one source states its totals for: its statements, then what their periods opened
 * with. Of two on one day the first listed counts, so a statement somebody gave for a day counts
 * before an opening worked out for it.
 */
function accountOf(statements: readonly StatedTotals[], source: StatementSource): StatedTotals[] {
  const own = statements.filter((said) => said.source === source);
  return [...own, ...own.map(openingOf).filter((said) => said !== null)];
}

/** What was paid in and received after a day and on or before another. */
export interface Moved {
  paidIn: Decimal;
  received: Decimal;
}

/** The same, null for what nobody can say. */
export interface MovedBetween {
  paidIn: Decimal | null;
  received: Decimal | null;
}

const UNKNOWN: MovedBetween = { paidIn: null, received: null };

/** The sums on record after a day and on or before another. */
function onRecordBetween(flows: readonly TypedCashFlow[], after: IsoDate, upTo: IsoDate): Moved {
  const { contributions, distributions } = onRecordSince({ flows, asOf: upTo }, after);
  return { paidIn: contributions, received: distributions };
}

/** True where a statement says the totals of a day: it is of that day or of the week before it. */
const states = (said: StatementInForce, day: IsoDate): boolean =>
  addDays(said.asOf, STATES_A_DAY_WITHIN) >= day;

/**
 * What moved between two days as one source tells it (docs/08 rule 18.10): its totals on the
 * second less those on the first, each with the payments on record since it was stated. A day it
 * does not state lies between two of its statements, and is known only where the payments on
 * record between them come to what its totals moved by; or after the last one, where the payments
 * on record are all there is to go by if this is the source `inForce` on the second day.
 */
function movedAsStated(
  source: StatementSource,
  from: IsoDate,
  to: IsoDate,
  { flows, statements }: Pick<PaymentRecord, 'flows' | 'statements'>,
  inForce: boolean,
): MovedBetween {
  const account = accountOf(statements, source);
  const before = statementInForce(account, from);
  const last = statementInForce(account, to);
  if (before === null || last === null) return UNKNOWN;
  const totalsOn = (day: IsoDate): MovedBetween =>
    paymentsOnDate({ flows, statements: account, asOf: day });
  /** As much of what is given as the payments on record around a day that is not stated bear out. */
  const borneOut = (said: StatementInForce, day: IsoDate, moved: MovedBetween): MovedBetween => {
    const next = statementAfter(account, day);
    if (next === null) return inForce ? moved : UNKNOWN;
    const all = onRecordSince({ flows, asOf: next.asOf }, said.asOf);
    const called = next.paidIn.minus(said.paidIn);
    const back = difference(next.distributions, said.distributions);
    const calledHeld =
      isThat(called, all.contributions) ||
      isThat(called, all.contributions.plus(all.feesAndExpenses));
    return {
      paidIn: calledHeld ? moved.paidIn : null,
      received: back !== null && isThat(back, all.distributions) ? moved.received : null,
    };
  };

  // From a day that is not stated to the next one that is, the payments on record alone.
  let start = from;
  let head: MovedBetween = { paidIn: ZERO, received: ZERO };
  if (!states(before, from)) {
    const next = statementAfter(account, from);
    start = next === null || next.asOf > to ? to : next.asOf;
    head = borneOut(before, from, onRecordBetween(flows, from, start));
    if (start === to) return head;
  }
  const begin = totalsOn(start);
  const end = states(last, to) ? totalsOn(to) : borneOut(last, to, totalsOn(to));
  const paidIn = difference(end.paidIn, begin.paidIn);
  const received = difference(end.received, begin.received);
  return {
    paidIn: head.paidIn === null || paidIn === null ? null : head.paidIn.plus(paidIn),
    received: head.received === null || received === null ? null : head.received.plus(received),
  };
}

/**
 * What the source in force tells of the time between a day and the as-of date, where the totals
 * were stated after the day: a payment between the two may then have no date on record. Null where
 * the payments on record are all there is to go by. Two sources may not count alike (fees, what
 * was returned and called again), so they are not set against each other.
 */
function toldSince(
  day: IsoDate,
  { basis, statement }: PaymentsOnDate,
  { flows, statements, asOf }: PaymentRecord,
): MovedBetween | null {
  if (basis === 'dated' || statement === null || statement.asOf <= day) return null;
  // One dated after the as-of date states nothing yet, nor does the period it reports on.
  const given = statements.filter((said) => said.asOf <= asOf);
  return movedAsStated(statement.source, day, asOf, { flows, statements: given }, true);
}

/**
 * What moved between a day and the as-of date, to bring a value from the one to the other: what
 * the source in force tells of it, and where it tells nothing the payments on record.
 */
export function movedSince(day: IsoDate, payments: PaymentsOnDate, record: PaymentRecord): Moved {
  const onRecord = onRecordBetween(record.flows, day, record.asOf);
  const told = toldSince(day, payments, record);
  return {
    paidIn: told?.paidIn ?? onRecord.paidIn,
    received: told?.received ?? onRecord.received,
  };
}

/**
 * What was received after a day (from the start, with none) and on or before the as-of date, or,
 * where nobody tells that of a stated total, the most it can be: all of it but for what is known
 * to have been received by the day.
 */
export function mostReceivedSince(
  day: IsoDate | null,
  payments: PaymentsOnDate,
  record: PaymentRecord,
): Decimal {
  const { flows, asOf } = record;
  const upTo = (last: IsoDate): Decimal =>
    summarizeFlows(flows.filter((f) => f.date <= last)).distributions;
  const { statement, received } = payments;
  if (day === null) return received ?? upTo(asOf);
  const onRecord = onRecordSince(record, day).distributions;
  const told = toldSince(day, payments, record);
  if (told === null || statement === null || received === null) return onRecord;
  if (told.received !== null) return told.received;
  const given = accountOf(
    record.statements.filter((said) => said.asOf <= asOf),
    statement.source,
  );
  const by = paymentsOnDate({ flows, statements: given, asOf: day }).received ?? upTo(day);
  return Decimal.max(onRecord, received.minus(by));
}

/**
 * True where the source whose statement counts on a day says later that more was paid since than is
 * on record: the record holds that statement and still does not say what moved up to the day.
 */
function saysMoreLater(
  statement: StatementInForce | null,
  { flows, statements, asOf }: PaymentRecord,
): boolean {
  if (statement === null || states(statement, asOf)) return false;
  const next = statementAfter(accountOf(statements, statement.source), asOf);
  return next !== null && heldOn(next, flows) === null;
}

/**
 * What moved after a day and on or before the as-of date of a record, for a line that runs between
 * the two (docs/08 rule 18.10). `payments` are those by the as-of date, and `complete` says that
 * none before it is missing. The payments on record count while they are all there are; otherwise
 * what one source tells, the one in force first; otherwise nobody knows. Hand on what is dated
 * after the as-of date too: a later statement may show that something in between is not on record.
 */
export function movedInRecord(
  from: IsoDate,
  payments: PaymentsOnDate,
  complete: boolean,
  record: PaymentRecord,
): MovedBetween {
  const { flows, statements, asOf } = record;
  const { basis, statement } = payments;
  if (complete && basis === 'dated' && !saysMoreLater(statement, record)) {
    // A payment that the statement in force on the first day had counted ahead is in its totals.
    const said = statementInForce(statements, from);
    const known = flows.filter((f) => f.date <= asOf);
    const counted = said === null ? null : heldOn(said, known);
    return onRecordBetween(flows, counted !== null && counted > from ? counted : from, asOf);
  }
  const own = statement?.source ?? null;
  const sources = own === null ? STATEMENT_SOURCES : [own, ...STATEMENT_SOURCES];
  const told = sources.map((source) =>
    movedAsStated(source, from, asOf, { flows, statements }, source === own),
  );
  return told.find((m) => m.paidIn !== null && m.received !== null) ?? told[0] ?? UNKNOWN;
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
