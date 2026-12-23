import type { GainByDriver } from './bridge.js';
import type { TypedCashFlow } from './cashflows.js';
import { summarizeFlows, toSignedFlows } from './cashflows.js';
import type { IsoDate } from './dates.js';
import type { Decimal, DecimalInput } from './decimal.js';
import { D, ONE } from './decimal.js';
import type { MovedBetween, Side } from './payments.js';
import { exchanged } from './rates.js';
import type { Exchange, Exchanged, RateNeeded, RateUsed } from './rates.js';
import type { PositionOnDate, PositionOnDateInput, ReportedValue } from './value.js';
import { movedBetween, positionValue, returnFlows } from './value.js';

/*
 * The figures of a position in another currency than its own (docs/08 section 19, decision 0041
 * D26). A record keeps the currency it was given in, and a figure is in one currency. A position's
 * figures are worked out in its own first (value.ts) and put into another one here, since whether
 * all of its payments are on record can be told in no other. No rule of sections 2 and 18 is said
 * a second time.
 */

const ofADay = ({ currency, day }: RateNeeded): string => `${day} ${currency}`;

/** Each rate once, by day and then by currency. */
export function ratesOnce<T extends RateNeeded>(rates: readonly T[]): T[] {
  const byName = new Map(rates.map((rate) => [ofADay(rate), rate]));
  return [...byName].sort(([a], [b]) => (a < b ? -1 : 1)).map(([, rate]) => rate);
}

/**
 * The mark behind a value and what moved since, at the rate of the day of the mark; null while one
 * of them has no rate.
 */
function reportedIn(reported: ReportedValue | null, exchange: Exchange): ReportedValue | null {
  if (reported === null) return null;
  const [amount, paidInSince, receivedSince] = [
    reported.amount,
    reported.paidInSince,
    reported.receivedSince,
  ].map((sum) => exchanged(sum, reported.date, exchange).amount);
  if (!amount || !paidInSince || !receivedSince) return null;
  return { ...reported, amount, paidInSince, receivedSince };
}

/**
 * What a position came to on a date, in another currency (rules 19.3, 19.5 and 19.6): each payment
 * at the rate of its day, and the value with what moved since its mark at the rate of the day of
 * that mark. `flows` are the approved flows `positionOnDate` was given: its signed ones do not say
 * what a payment was for.
 *
 * How the payments are known, what shows that some are missing and the statement in force are
 * facts of the position and stay as they are, `stated` in its own currency, as somebody wrote it.
 * A figure that is open in the position's own currency is open here for the same reason, and no
 * rate is asked for that would not close one.
 */
export function inCurrency(
  position: PositionOnDate,
  flows: readonly TypedCashFlow[],
  asOf: IsoDate,
  exchange: Exchange,
): PositionOnDate {
  if (exchange.from === exchange.to) return position;
  const { totals, payments, reported } = position;
  const answers: Exchanged[] = [];
  const at = (amount: DecimalInput, day: IsoDate): Exchanged => {
    const answer = exchanged(amount, day, exchange);
    answers.push(answer);
    return answer;
  };

  // A mark that the money used up ends no IRR, and the value is zero then.
  const mark = reported === null || reported.usedUp ? null : reported;
  // The payments that stand behind a figure: those of a total that is known, and what was paid
  // beside the value up to the day the IRR ends on. A total that somebody stated has no days
  // (rule 19.5).
  const undated = position.addedAfter !== null;
  const irrEndsOn = mark === null ? asOf : mark.countedFrom;
  const isKnown = {
    paidIn: totals.contributions !== null && !undated,
    received: totals.distributions !== null && !undated,
  };
  const moved: TypedCashFlow[] = [];
  const without: TypedCashFlow[] = [];
  let lastMoved: IsoDate | null = null;
  for (const flow of flows) {
    if (flow.date > asOf) continue;
    const { contributions, distributions } = summarizeFlows([flow]);
    const isOfATotal = !contributions.plus(distributions).isZero();
    const isAsked = isOfATotal
      ? isKnown[contributions.isZero() ? 'received' : 'paidIn']
      : payments === 'dated' && flow.date <= irrEndsOn;
    if (!isAsked) continue;
    const { amount } = at(flow.amount, flow.date);
    if (amount === null) without.push(flow);
    else moved.push({ ...flow, amount });
    if (isOfATotal && (lastMoved === null || flow.date > lastMoved)) lastMoved = flow.date;
  }
  const sums = summarizeFlows(moved);
  const lacking = summarizeFlows(without);
  const contributions =
    isKnown.paidIn && lacking.contributions.isZero() ? sums.contributions : null;
  const distributions =
    isKnown.received && lacking.distributions.isZero() ? sums.distributions : null;

  const valueDay = mark === null ? asOf : mark.date;
  const value = position.nav === null ? null : at(position.nav, valueDay);
  const nav = value === null ? null : value.amount;
  const lacksEnd =
    mark !== null && payments === 'dated' && at(mark.amount, mark.date).amount === null;
  // Of the payments without a rate, those the IRR runs over; the mark is the last of them.
  const lacksFlows = returnFlows(toSignedFlows(without), mark).length > (mark === null ? 0 : 1);
  const hasGain = contributions !== null && distributions !== null && nav !== null;
  return {
    ...position,
    totals: {
      contributions,
      distributions,
      recallable: distributions === null ? null : sums.recallable,
      firstContributionDate: totals.firstContributionDate,
    },
    nav,
    reported: reportedIn(reported, exchange),
    // Those behind a figure, and no fee that came after the mark: no figure has that in it.
    signed: toSignedFlows(moved),
    conversion: {
      from: exchange.from,
      to: exchange.to,
      open: {
        value: position.nav !== null && nav === null,
        paidIn: totals.contributions !== null && contributions === null,
        received: totals.distributions !== null && distributions === null,
        irr: payments === 'dated' && (lacksEnd || lacksFlows),
      },
      undated,
      needed: ratesOnce(answers.flatMap(({ needed }) => needed)),
      used: ratesOnce(answers.flatMap(({ used }) => used)),
      valueAt: value === null ? [] : value.used,
      partsOn: hasGain ? (nav.isZero() ? lastMoved : valueDay) : null,
    },
  };
}

/**
 * Why an amount that is known in a position's own currency is open in another: a rate that is not
 * on record (rule 19.6), or a total nobody gave a day of, which no rate fits (rule 19.5).
 */
export type Unconverted = 'no_rate' | 'no_day';

/** What was paid in and received between the values of two days, in another currency. */
export interface MovedInCurrency extends MovedBetween {
  /** Null for an amount that is there, and for one that is open in the position's own currency too. */
  open: Readonly<Record<Side, Unconverted | null>>;
  /** The rates that are missing and those that counted, each once, by day. */
  needed: readonly RateNeeded[];
  used: readonly RateUsed[];
}

/**
 * Rule 19.8: what moved between the values of two days (`movedBetween`, rule 18.10), in another
 * currency. What it comes to is told in the position's own first. Where the payments on record of
 * that time come to the same, each of them counts at the rate of its own day; where a total tells
 * it, it has no day, and is open.
 */
export function movedInCurrency(
  position: Omit<PositionOnDateInput, 'asOf'>,
  from: IsoDate | null,
  to: IsoDate,
  exchange: Exchange,
): MovedInCurrency {
  const told = movedBetween(position, from, to);
  if (exchange.from === exchange.to)
    return { ...told, open: { paidIn: null, received: null }, needed: [], used: [] };
  const first = from === null ? null : positionValue({ ...position, asOf: from }).holds;
  const last = positionValue({ ...position, asOf: to }).holds;
  const answers: Exchanged[] = [];
  const put = (side: Side): { amount: Decimal | null; open: Unconverted | null } => {
    const amount = told[side];
    // Nothing is nothing in every currency.
    if (amount === null || amount.isZero()) return { amount, open: null };
    const sumOf = (flows: readonly TypedCashFlow[]): Decimal => {
      const { contributions, distributions } = summarizeFlows(flows);
      return side === 'paidIn' ? contributions : distributions;
    };
    const payments = position.flows.filter(
      (f) =>
        (first === null || f.date > first[side]) && f.date <= last[side] && !sumOf([f]).isZero(),
    );
    if (!sumOf(payments).eq(amount)) return { amount: null, open: 'no_day' };
    const each = payments.map((flow) => {
      const answer = exchanged(flow.amount, flow.date, exchange);
      answers.push(answer);
      return answer.amount === null ? null : { ...flow, amount: answer.amount };
    });
    const converted = each.filter((flow) => flow !== null);
    return converted.length < each.length
      ? { amount: null, open: 'no_rate' }
      : { amount: sumOf(converted), open: null };
  };
  const [paidIn, received] = [put('paidIn'), put('received')];
  return {
    paidIn: paidIn.amount,
    received: received.amount,
    hasMoved: told.hasMoved,
    open: { paidIn: paidIn.open, received: received.open },
    needed: ratesOnce(answers.flatMap(({ needed }) => needed)),
    used: ratesOnce(answers.flatMap(({ used }) => used)),
  };
}

/** Our gain by driver in another currency: a fifth part is what the exchange rate did. */
export interface GainInCurrency extends GainByDriver {
  exchangeRate: Decimal;
}

/**
 * Rule 19.7: the parts of a gain in another currency. Each of the four is taken at the rate of one
 * day (`Conversion.partsOn`), as if the whole gain had been made on it, and what the gain in that
 * currency has beside them is what the exchange rate did to every payment since. The five add up
 * to it exactly. Null while a rate of that day is missing.
 */
export function gainInCurrency(
  parts: GainByDriver,
  gain: DecimalInput,
  day: IsoDate,
  exchange: Exchange,
): GainInCurrency | null {
  if (exchanged(ONE, day, exchange).amount === null) return null;
  const at = (part: Decimal): Decimal => exchanged(part, day, exchange).amount!;
  const ebitdaGrowth = at(parts.ebitdaGrowth);
  const multipleExpansion = at(parts.multipleExpansion);
  const debtPaydown = at(parts.debtPaydown);
  const other = at(parts.other);
  const revenueGrowth = parts.revenueGrowth === null ? null : at(parts.revenueGrowth);
  return {
    stake: parts.stake,
    ebitdaGrowth,
    multipleExpansion,
    debtPaydown,
    other,
    revenueGrowth,
    marginChange: revenueGrowth === null ? null : ebitdaGrowth.minus(revenueGrowth),
    exchangeRate: D(gain)
      .minus(ebitdaGrowth)
      .minus(multipleExpansion)
      .minus(debtPaydown)
      .minus(other),
  };
}
