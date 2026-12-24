import type { IsoDate } from './dates.js';
import { compareIso, daysBetween } from './dates.js';
import type { Decimal, DecimalInput } from './decimal.js';
import {
  CalcError,
  D,
  ONE,
  RESULT_PLACES,
  ZERO,
  heldAsItTravels,
  narrow,
  wide,
} from './decimal.js';

/*
 * The exchange rates on record and an amount at one of them (docs/08 section 19, decision 0041
 * D26). Every amount counts at the rate on record for its own day, and one that is missing leaves
 * the figure open and is named: never the nearest one, never one rate for all.
 */

/** The currency the rates on record are given in. One of its units is one, on every day. */
export const RATES_ARE_IN = 'USD';

/** A rate on record: what one unit of a currency was in US dollars on a day. */
export interface ExchangeRate {
  date: IsoDate;
  currency: string;
  /** US dollars for one unit, above zero. */
  dollars: DecimalInput;
}

/** One currency's rate of one day. */
export interface RateOfADay {
  date: IsoDate;
  dollars: Decimal;
}

/** The rates on record by currency, each currency's from the earliest day to the latest. */
export type RateTable = ReadonlyMap<string, readonly RateOfADay[]>;

const invalid = (message: string): CalcError => new CalcError(message, 'invalid_exchange_rate');

/** The rates on record as `rateOn` reads them: one for each currency and day, and none for the dollar. */
export function rateTable(rates: readonly ExchangeRate[]): RateTable {
  const table = new Map<string, RateOfADay[]>();
  for (const { date, currency, dollars } of rates) {
    const rate = D(dollars);
    if (currency === RATES_ARE_IN)
      throw invalid(`${currency} has no rate: the others are given in it`);
    if (!rate.gt(ZERO)) throw invalid(`the rate of ${currency} on ${date} is not above zero`);
    const list = table.get(currency);
    if (list === undefined) table.set(currency, [{ date, dollars: rate }]);
    else list.push({ date, dollars: rate });
  }
  for (const [currency, list] of table) {
    // Days are in order as their texts are; to work each one out takes most of the time of a long list.
    list.sort((a, b) => (a.date === b.date ? 0 : a.date < b.date ? -1 : 1));
    list.forEach(({ date }, i) => {
      if (list[i + 1]?.date === date) throw invalid(`${currency} has two rates on ${date}`);
    });
  }
  return table;
}

/**
 * The rate that counts for a day (rule 19.3): the last one on or before it, at most so many days
 * earlier. Null with none: further back there is none, and one of a later day is none either.
 */
export function rateOn(
  rates: RateTable,
  currency: string,
  day: IsoDate,
  daysBack: number,
): RateOfADay | null {
  if (currency === RATES_ARE_IN) return { date: day, dollars: ONE };
  const list = rates.get(currency) ?? [];
  let [from, to] = [0, list.length];
  while (from < to) {
    const middle = (from + to) >>> 1;
    if (list[middle]!.date <= day) from = middle + 1;
    else to = middle;
  }
  const last = list[from - 1];
  return last !== undefined && daysBetween(last.date, day) <= daysBack ? last : null;
}

/** What amounts are put from one currency into another with. */
export interface Exchange {
  /** The currency the amounts are in. */
  from: string;
  /** The currency asked for. */
  to: string;
  rates: RateTable;
  /**
   * How many days before a day its rate may be: `fx.daysBack`, or `fx.openDaysBack` for what is
   * still open and has no day of its own (rule 19.4).
   */
  daysBack: number;
}

/** The same where some of the amounts are still open: a commitment, and the unfunded part of one. */
export interface OpenExchange extends Exchange {
  /** `fx.openDaysBack`: how far back the rate of what has no day of its own may be (rule 19.4). */
  openDaysBack: number;
}

/** A rate that is not on record: the day it is asked for. */
export interface RateNeeded {
  currency: string;
  day: IsoDate;
}

/** A rate that counted: the day it was asked for, and the day it is of with its dollars. */
export interface RateUsed extends RateNeeded, RateOfADay {}

/** An amount in another currency; null while a rate for it is missing, and `needed` names that one. */
export interface Exchanged {
  amount: Decimal | null;
  used: readonly RateUsed[];
  needed: readonly RateNeeded[];
}

/**
 * An amount in another currency at the rates of a day: the exact result, rounded once to the ten
 * places a figure travels with, so the rows of a list add up to its total. Zero is zero in every
 * currency and needs no rate.
 */
export function exchanged(amount: DecimalInput, day: IsoDate, exchange: Exchange): Exchanged {
  const given = D(amount);
  const { from, to, rates, daysBack } = exchange;
  if (from === to || given.isZero()) return { amount: given, used: [], needed: [] };
  const paid = rateOn(rates, from, day, daysBack);
  const asked = rateOn(rates, to, day, daysBack);
  if (paid === null || asked === null) {
    const isMissing = (currency: string): boolean => (currency === from ? paid : asked) === null;
    return {
      amount: null,
      used: [],
      needed: [from, to].filter(isMissing).map((currency) => ({ currency, day })),
    };
  }
  const exact = wide(given).times(paid.dollars).div(asked.dollars);
  return {
    amount: heldAsItTravels(narrow(exact.toDecimalPlaces(RESULT_PLACES))),
    used: [
      { currency: from, day, ...paid },
      { currency: to, day, ...asked },
    ].filter(({ currency }) => currency !== RATES_ARE_IN),
    needed: [],
  };
}

/** What is still open, in another currency: at the last rate on or before the date asked for (rule 19.4). */
export const openIn = (amount: DecimalInput, asOf: IsoDate, exchange: OpenExchange): Exchanged =>
  exchanged(amount, asOf, { ...exchange, daysBack: exchange.openDaysBack });

/** What is known in a position's own currency and open in the one asked for (rules 19.5 and 19.6). */
export interface OpenInCurrency {
  value: boolean;
  paidIn: boolean;
  received: boolean;
  /** Its IRR: a payment it runs over, or the value it ends in, has no rate. */
  irr: boolean;
}

/** What it took to put the figures of a position into another currency, and what that left open. */
export interface Conversion {
  /** The currency of the position: its payments, values and statements are in it. */
  from: string;
  /** The currency of the figures. */
  to: string;
  open: OpenInCurrency;
  /** Its payments are stated as totals, which have no day to take a rate of (rule 19.5). */
  undated: boolean;
  /** The rates that are missing, each once, by day. Only one that would close a figure is named. */
  needed: readonly RateNeeded[];
  /** The rates that counted, each once, by day. */
  used: readonly RateUsed[];
  /** Those of the value; empty while it is open, and where it is zero. */
  valueAt: readonly RateUsed[];
  /**
   * The day whose rate the parts of a gain are taken at (rule 19.7): that of the mark the value
   * rests on, and of the last payment where nothing is held any more. Null while there is no gain.
   */
  partsOn: IsoDate | null;
}

/** The rates of one currency that are missing, as they travel: its days, each once, the earliest first. */
export interface RatesMissing {
  currency: string;
  days: IsoDate[];
}

/** The rates a set of figures waits for, by currency: what a page names and somebody has to add. */
export function ratesMissing(needed: readonly RateNeeded[]): RatesMissing[] {
  const days = new Map<string, Set<IsoDate>>();
  for (const { currency, day } of needed)
    days.set(currency, (days.get(currency) ?? new Set<IsoDate>()).add(day));
  return [...days]
    .map(([currency, each]) => ({ currency, days: [...each].sort(compareIso) }))
    .sort((a, b) => (a.currency < b.currency ? -1 : 1));
}
