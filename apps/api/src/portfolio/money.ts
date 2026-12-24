import { and, eq, inArray, sql } from 'drizzle-orm';
import {
  RATES_ARE_IN,
  decimalStringOf,
  exchanged,
  openIn,
  rateTable,
  ratesMissing,
} from '@pb/calc';
import type { Exchanged, OpenExchange, RateNeeded, RateTable, RateUsed } from '@pb/calc';
import type { RatesMissing, RateUsed as RateSaid } from '@pb/contracts';
import { schema } from '@pb/db';
import type { Tx } from '@pb/db';
import { fmtDate } from '../common/dates.js';
import { configError, configInteger } from '../common/definitions.js';
import { joinList, plural } from '../common/format.js';

/*
 * The currency of a figure, and the one reader of the exchange rates on record (docs/08 section
 * 19, decision 0041 D26). A record keeps the currency it was given in, and every page asks for its
 * figures in one: whoever loads positions or commitments says which, and what is loaded carries
 * what puts its amounts into it. Nobody adds up two currencies by themselves (metrics.ts).
 */

/** Settings of config/definitions.json: the book's currency and how old a rate may be. */
export interface CurrencyDefinitions {
  book?: unknown;
  fx?: unknown;
}

/** The currency figures are asked for in. */
export interface CurrencyAsked {
  /** Null for each record in its own: the page of one position. */
  currency: string | null;
  /** `fx.daysBack`: how many days before the day of an amount its rate may be. */
  daysBack: number;
  /** `fx.openDaysBack`: the same for what is still open and has no day of its own. */
  openDaysBack: number;
}

const groupOf = (value: unknown, key: string): Record<string, unknown> => {
  if (typeof value !== 'object' || value === null) throw configError(key);
  return value as Record<string, unknown>;
};

/** The currency of everything that covers more than one vehicle (`book.currency`). */
export function bookCurrencyOf(definitions: CurrencyDefinitions): string {
  const { currency } = groupOf(definitions.book, 'book');
  if (typeof currency !== 'string' || !/^[A-Z]{3}$/.test(currency))
    throw configError('book.currency');
  return currency;
}

/** Asked for in the book's currency. */
export type BookCurrency = CurrencyAsked & { currency: string };

/** Figures in the book's currency: a portfolio, a sponsor, a list of positions. */
export function inBookCurrency(definitions: CurrencyDefinitions): BookCurrency {
  const fx = groupOf(definitions.fx, 'fx');
  return {
    currency: bookCurrencyOf(definitions),
    daysBack: configInteger(fx.daysBack, 'fx.daysBack'),
    openDaysBack: configInteger(fx.openDaysBack, 'fx.openDaysBack'),
  };
}

/** The same rates for figures in another currency, such as that of one vehicle. */
export const askedIn = (asked: CurrencyAsked, currency: string): CurrencyAsked => ({
  ...asked,
  currency,
});

/**
 * Each record in the currency it is kept in: for the figures of one position, and for a question
 * that adds nothing up. A pool over records of two currencies fails then (metrics.ts).
 */
export const IN_ITS_OWN: CurrencyAsked = { currency: null, daysBack: 0, openDaysBack: 0 };

/** What puts the amounts of a currency into the one asked for. */
export type ExchangeFrom = (currency: string) => OpenExchange;
/** What puts the amounts of one currency into another. */
export type Exchanges = (from: string, to: string) => OpenExchange;

const NO_RATES: RateTable = new Map();

/**
 * The approved rates of some currencies, by currency and day. A currency's come as one list: a
 * team may keep the rate of every day for years, and a row for each takes many times as long to
 * read.
 */
async function loadRates(tx: Tx, currencies: readonly string[]): Promise<RateTable> {
  const e = schema.exchangeRate;
  const rows = await tx
    .select({
      currency: e.currency,
      days: sql<
        [date: string, dollars: string][]
      >`json_agg(json_build_array(${e.rateDate}, ${e.dollars}::text) order by ${e.rateDate})`,
    })
    .from(e)
    .where(and(eq(e.status, 'record_status.approved'), inArray(e.currency, [...currencies])))
    .groupBy(e.currency);
  return rateTable(
    rows.flatMap(({ currency, days }) =>
      days.map(([date, dollars]) => ({ date, currency, dollars })),
    ),
  );
}

/**
 * What puts any of some currencies into any other of them, with one read of the rates: for a page
 * whose parts are each in a currency of their own, as the vehicles are. Where there is one alone,
 * as in a book of one currency, nothing is converted and no rate is read.
 */
export async function loadExchanges(
  tx: Tx,
  { daysBack, openDaysBack }: Pick<CurrencyAsked, 'daysBack' | 'openDaysBack'>,
  currencies: Iterable<string>,
): Promise<Exchanges> {
  const each = [...new Set(currencies)];
  const wanted = each.length < 2 ? [] : each.filter((one) => one !== RATES_ARE_IN);
  const rates = wanted.length === 0 ? NO_RATES : await loadRates(tx, wanted);
  // One object for each pair, by which a figure that was converted once is found again.
  const made = new Map<string, OpenExchange>();
  return (from, to) => {
    const pair = `${from} ${to}`;
    const known = made.get(pair) ?? { from, to, rates, daysBack, openDaysBack };
    made.set(pair, known);
    return known;
  };
}

/** What puts each of the currencies held into the one asked for, or leaves each as it is. */
export async function loadExchange(
  tx: Tx,
  asked: CurrencyAsked,
  held: Iterable<string>,
): Promise<ExchangeFrom> {
  const { currency } = asked;
  const exchanges = await loadExchanges(tx, asked, currency === null ? [] : [...held, currency]);
  return (from) => exchanges(from, currency ?? from);
}

/** An exchange that leaves every amount as it is: for figures of a record in its own currency. */
export const asGiven = (currency: string): OpenExchange => ({
  from: currency,
  to: currency,
  rates: NO_RATES,
  daysBack: 0,
  openDaysBack: 0,
});

/** How many days of a currency a sentence names before it only counts the rest. */
const DAYS_NAMED = 3;

/** Missing rates in a sentence: "EUR on Jun 30, 2022 and GBP on Mar 15, 2021 and 2 other days". */
export const ratesInWords = (missing: readonly RatesMissing[]): string =>
  joinList(
    missing.map(({ currency, days }) => {
      const rest = days.length - DAYS_NAMED;
      const named = days.slice(0, DAYS_NAMED).map(fmtDate);
      return `${currency} on ${joinList(rest > 0 ? [...named, plural(rest, 'other day')] : named)}`;
    }),
  );

/** The rates that counted, as they travel. */
export const ratesSaid = (used: readonly RateUsed[]): RateSaid[] =>
  used.map(({ currency, day, date, dollars }) => ({
    currency,
    day,
    date,
    dollars: decimalStringOf(dollars),
  }));

/**
 * Amounts put into one currency one by one, with the rates that were missing on the way: for a
 * page that shows amounts of its own beside those of a position. A total over them is open while
 * one of them is.
 */
export class Converted {
  private readonly needed: RateNeeded[] = [];
  private readonly used: RateUsed[] = [];

  constructor(private readonly exchangeFrom: ExchangeFrom) {}

  private keep({ amount, used, needed }: Exchanged): Exchanged['amount'] {
    this.needed.push(...needed);
    this.used.push(...used);
    return amount;
  }

  /** An amount with a day of its own (rule 19.3); null while there is no rate for it. */
  dated(amount: string, currency: string, day: string): Exchanged['amount'] {
    return this.keep(exchanged(amount, day, this.exchangeFrom(currency)));
  }

  /** What is still open on a date (rule 19.4). */
  open(amount: string, currency: string, asOf: string): Exchanged['amount'] {
    return this.keep(openIn(amount, asOf, this.exchangeFrom(currency)));
  }

  /** The rates that are missing, by currency; undefined with none, so an answer leaves them out. */
  missing(): RatesMissing[] | undefined {
    return this.needed.length === 0 ? undefined : ratesMissing(this.needed);
  }

  /** The rates that counted, each once; undefined where nothing was converted. */
  counted(): RateSaid[] | undefined {
    const once = new Map(this.used.map((rate) => [`${rate.day} ${rate.currency}`, rate]));
    const inOrder = [...once].sort(([a], [b]) => (a < b ? -1 : 1)).map(([, rate]) => rate);
    return inOrder.length === 0 ? undefined : ratesSaid(inOrder);
  }
}
