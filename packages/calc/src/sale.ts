import type { TypedCashFlow } from './cashflows.js';
import { summarizeFlows } from './cashflows.js';
import type { IsoDate } from './dates.js';
import { addDays } from './dates.js';
import type { DecimalInput } from './decimal.js';
import { CalcError, D, Decimal, ONE, ZERO, toCents, travels, wide } from './decimal.js';
import { sumOfAll } from './pooled.js';
import type { PositionOnDateInput, ValuedMark } from './value.js';
import { latestLocked, positionOnDate } from './value.js';

/*
 * A sale recorded by a person, of the whole or of a part (docs/08 section 27, rules 27.1 and 27.2,
 * decision 0041 D27). What a sold position is worth is one rule and stands in value.ts: here is
 * what has to be on record beside the exit date and the money for that rule to say what the person
 * knows, and what a part sold cost and made. Every answer is given as it travels.
 */

const refusal =
  (code: string) =>
  (message: string): CalcError =>
    new CalcError(message, code);
const invalidSale = refusal('invalid_sale');

/** An amount of a sale, which is never below zero. */
function amountOf(raw: DecimalInput, what: string): Decimal {
  const amount = D(raw);
  if (amount.lt(ZERO)) throw invalidSale(`${what} cannot be below zero`);
  return amount;
}

/* ---- 27.1: the value of the day of a sale ---- */

/** A position about to be recorded as sold: its record, and what the person says of the sale. */
export interface SaleOfAll extends Pick<PositionOnDateInput, 'flows' | 'marks' | 'statements'> {
  soldOn: IsoDate;
  /** What the sale brought that is not among the flows; null when it is, or nothing came. */
  received: { date: IsoDate; amount: DecimalInput } | null;
  /** What is still to come; zero when nothing is. */
  toCome: DecimalInput;
}

/** A Locked value of a day after the sale, which counts from that day on as what is still owed. */
export interface SaidLater {
  date: IsoDate;
  value: string;
  /** What is still owed on that day by what the person says. */
  owed: string;
}

export interface SaleOfAllAnswer {
  /** What is still owed once the money of the day of the sale is in. */
  owed: string;
  /** The value to keep for the day of the sale; null while the record says all of it without one. */
  value: string | null;
  /** The last value on record of a later day, where it says another amount; null otherwise. */
  saidLater: SaidLater | null;
}

/**
 * Rule 27.1. From the day of the sale on the position is worth what is still owed, which is what
 * the person says is still to come and the money that came after the day. The record says so by
 * itself while nothing is to come and the money that came pays the sale. Otherwise a value of the
 * day says it: what is owed after it and the money of the day, which comes off that value again
 * (section 2, "After a sale"). What is still to come is always kept that way, because the last
 * value before a sale stands for 90 days and no longer.
 */
export function saleOfAll(input: SaleOfAll): SaleOfAllAnswer {
  const { soldOn, marks, received, statements = [] } = input;
  const toCome = amountOf(input.toCome, 'what is still to come');
  const given: TypedCashFlow[] =
    received === null
      ? []
      : [
          {
            date: received.date,
            amount: amountOf(received.amount, 'what was received'),
            kind: 'distribution',
          },
        ];
  const flows = [...input.flows, ...given];
  /** What came in less what was paid, over the flows of those days. */
  const cameOn = (is: (day: IsoDate) => boolean): Decimal => {
    const { contributions, distributions } = summarizeFlows(flows.filter((f) => is(f.date)));
    return distributions.minus(contributions);
  };
  const owedOn = (day: IsoDate): Decimal =>
    Decimal.max(ZERO, toCome.plus(cameOn((date) => date > day)));

  // What is owed changes on the days money comes: the record is asked on each, and on the eve of it.
  const daysOfMoney = flows
    .filter((f) => f.date > soldOn && !summarizeFlows([f]).distributions.isZero())
    .flatMap((f) => [addDays(f.date, -1), f.date]);
  const isSaid =
    toCome.isZero() &&
    [...new Set([soldOn, ...daysOfMoney])].every((asOf) => {
      const { nav } = positionOnDate({ flows, marks, statements, asOf, exitDate: soldOn });
      return nav?.eq(owedOn(asOf)) === true;
    });
  const { distributions: ofTheDay } = summarizeFlows(flows.filter((f) => f.date === soldOn));
  const value = Decimal.max(ZERO, toCome.plus(cameOn((date) => date > soldOn)).plus(ofTheDay));

  const last = latestLocked<ValuedMark>(
    marks.filter((mark) => mark.periodEnd > soldOn),
    '9999-12-31',
  );
  const owedThen = last === null ? null : owedOn(last.periodEnd);
  const isOther = last !== null && owedThen !== null && !D(last.fairValue).eq(owedThen);
  return {
    owed: travels(owedOn(soldOn)),
    value: isSaid ? null : travels(value),
    saidLater: isOther
      ? { date: last.periodEnd, value: travels(D(last.fairValue)), owed: travels(owedThen) }
      : null,
  };
}

/* ---- 27.2: a part sold ---- */

/** What is still invested in a position on a date, at cost. */
export interface HeldAtCost {
  /** Null where payments are missing: what was paid in is not known then. */
  cost: string | null;
  /** The day of the statement it starts from; null when it is what was paid in. */
  statedOn: IsoDate | null;
}

/**
 * Rule 27.2, what is left at cost: the last cost a source states on or before the date (a part
 * that was sold states one) and what was paid in since; with none, all that was paid in. What came
 * back as capital is off it: principal, and distributions that may be called again, which count
 * once more when they are. Nothing is left once the position is sold.
 */
export function costHeldOn(position: PositionOnDateInput): HeldAtCost {
  const { flows, statements = [], asOf, exitDate } = position;
  if (exitDate !== null && exitDate <= asOf) return { cost: '0', statedOn: null };
  let last: { asOf: IsoDate; cost: DecimalInput } | null = null;
  for (const { asOf: day, cost } of statements)
    if (cost !== null && day <= asOf && (last === null || day > last.asOf))
      last = { asOf: day, cost };
  const after = last?.asOf ?? null;
  const since = flows.filter((f) => f.date <= asOf && (after === null || f.date > after));
  const back = summarizeFlows(
    since.filter(({ kind }) => kind === 'principal' || kind === 'recallable'),
  ).distributions;
  const paidIn =
    last === null
      ? positionOnDate(position).totals.contributions
      : D(last.cost).plus(summarizeFlows(since).contributions);
  return {
    cost: paidIn === null ? null : travels(Decimal.max(ZERO, paidIn.minus(back))),
    statedOn: after,
  };
}

/** A part of a position that was sold, as the person gives it. */
export interface PartSold {
  /** What was at cost before the sale; null when it is not known. */
  costHeld: DecimalInput | null;
  /** The share sold of what was held, between nothing and all of it. */
  shareSold: DecimalInput;
  /** What of the cost went with it. */
  costSold: DecimalInput;
  /** What it brought so far; null when no payment is on record for it. */
  received: DecimalInput | null;
  /** What is still to come for it; zero when nothing is. */
  toCome: DecimalInput;
}

/** Why a part has no multiple: it cost nothing, or no money of it is on record. */
export type NoMultiple = 'no_cost' | 'no_proceeds';

export interface PartSoldFigures {
  /** The cost in proportion to the share, to the cent: what a form offers. */
  costOffered: string | null;
  costLeft: string | null;
  /** What was received and what is still to come. */
  proceeds: string | null;
  gain: string | null;
  multiple: string | null;
  reason: NoMultiple | null;
}

/** The exact quotient, rounded once to the ten places it travels with. */
const quotient = (part: Decimal, whole: Decimal): string => travels(wide(part).div(wide(whole)));

/** Rule 27.2: what a part that was sold cost, what it brought, and what is left at cost. */
export function partSold(input: PartSold): PartSoldFigures {
  const share = D(input.shareSold);
  if (share.lte(ZERO) || share.gte(ONE))
    throw new CalcError('a part is more than nothing and less than all', 'invalid_share_sold');
  const costSold = amountOf(input.costSold, 'the cost of the part');
  const toCome = amountOf(input.toCome, 'what is still to come');
  const received = input.received === null ? null : amountOf(input.received, 'what was received');
  const held = input.costHeld === null ? null : amountOf(input.costHeld, 'the cost held');
  if (held !== null && costSold.gt(held))
    throw new CalcError('more cost went than was held', 'cost_above_held');
  const proceeds = received === null ? null : received.plus(toCome);
  const hasMultiple = proceeds !== null && !costSold.isZero();
  return {
    costOffered: held === null ? null : travels(toCents(wide(held).times(wide(share)))),
    costLeft: held === null ? null : travels(held.minus(costSold)),
    proceeds: travels(proceeds),
    gain: proceeds === null ? null : travels(proceeds.minus(costSold)),
    multiple: hasMultiple ? quotient(proceeds, costSold) : null,
    reason: proceeds === null ? 'no_proceeds' : costSold.isZero() ? 'no_cost' : null,
  };
}

/** The parts that were sold, added up over those whose money is on record. */
export interface PartsSoldTogether {
  count: number;
  withProceeds: number;
  received: string;
  toCome: string;
  proceeds: string;
  costSold: string;
  gain: string;
  /** Null when none of it cost anything. */
  multiple: string | null;
}

export function partsSoldTogether(parts: readonly PartSold[]): PartsSoldTogether {
  const priced = parts.flatMap(({ received, toCome, costSold }) =>
    received === null ? [] : [{ received: D(received), toCome: D(toCome), costSold: D(costSold) }],
  );
  const sum = (of: (one: (typeof priced)[number]) => Decimal): Decimal =>
    sumOfAll(priced.map(of)) ?? ZERO;
  const [received, toCome, costSold] = [
    sum((one) => one.received),
    sum((one) => one.toCome),
    sum((one) => one.costSold),
  ];
  const proceeds = received.plus(toCome);
  return {
    count: parts.length,
    withProceeds: priced.length,
    received: travels(received),
    toCome: travels(toCome),
    proceeds: travels(proceeds),
    costSold: travels(costSold),
    gain: travels(proceeds.minus(costSold)),
    multiple: costSold.isZero() ? null : quotient(proceeds, costSold),
  };
}
