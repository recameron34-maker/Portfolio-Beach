import { D, ratesMissing } from '@pb/calc';
import type {
  Converted,
  ConvertedFigure,
  PoolCoverage,
  RatesMissing,
  RateUsed,
} from '@pb/contracts';
import definitions from '../../../../config/definitions.json';
import { formatDate, joinList, plural } from './format.js';

/*
 * Amounts in more than one currency, in words (docs/08 section 19, decision 0041 D26): what a row is
 * kept in, at which exchange rates its figures count, and which rate a figure that is open waits
 * for. The figures are the API's, already in the currency of the page. Where everything is kept in
 * one currency none of these words is there.
 */

/** The currency of everything that covers more than one vehicle. An answer names every other one. */
export const BOOK_CURRENCY: string = definitions.book.currency;

/** What a currency is called where a heading or a sentence names it. */
export const currencyName = (currency: string): string =>
  currency === 'USD' ? 'US dollars' : currency;

/** Beside the name of a record whose figures were put into the currency of its list. */
export const keptIn = (converted: Converted | undefined): string | null =>
  converted === undefined ? null : `Kept in ${converted.from}`;

/** Whether a row of a list is kept in another currency than the one the list is in. */
export const anyConverted = (rows: readonly { converted?: Converted | undefined }[]): boolean =>
  rows.some(({ converted }) => converted !== undefined);

/** The heading of a column whose amounts are in another currency than its table: "Entry, Jun 30, 2019, in EUR". */
export const headedIn = (heading: string, currency: string, table: string): string =>
  currency === table ? heading : `${heading}, in ${currency}`;

/**
 * "In US dollars", said once over a page whose amounts are all in the currency of the book, and
 * only where `another` says that something on it is kept in another one.
 */
export const inBookCurrency = (another: boolean): string[] =>
  another ? [`In ${currencyName(BOOK_CURRENCY)}`] : [];

/** How many days of one currency a line names before it only counts the rest. */
const DAYS_NAMED = 3;

/**
 * "EUR on Mar 15, 2021 and Jun 30, 2022": the exchange rates that figures wait for, each day once
 * however many of the figures wait for it.
 */
export const ratesWords = (missing: readonly RatesMissing[]): string =>
  joinList(
    ratesMissing(
      missing.flatMap(({ currency, days }) => days.map((day) => ({ currency, day }))),
    ).map(({ currency, days }) => {
      const named = days.slice(0, DAYS_NAMED).map((day) => formatDate(day));
      const rest = days.length - named.length;
      return `${currency} on ${joinList(rest > 0 ? [...named, plural(rest, 'other day')] : named)}`;
    }),
  );

/** Why a figure that waits for exchange rates is open. */
export const noRateWords = (missing: readonly RatesMissing[]): string =>
  `No exchange rate for ${ratesWords(missing)}`;

/**
 * Why a figure is open that is known in the currency its record is kept in: an exchange rate that
 * is not on record, or a total nobody gave a day of, which no rate fits. Undefined where the record
 * itself is what leaves it open.
 */
export function unconverted(
  converted: Converted | undefined,
  figure: ConvertedFigure,
): string | undefined {
  if (converted?.open?.includes(figure) !== true) return undefined;
  return isUndated(converted, figure)
    ? `Known in ${converted.from} only, as a total without its dates`
    : noRateWords(converted.ratesMissing ?? []);
}

/** Whether a figure is open because nobody gave the days of its total, and not for want of a rate. */
const isUndated = (
  { withoutDay, ratesMissing: missing }: Converted,
  figure: ConvertedFigure,
): boolean =>
  missing === undefined || (withoutDay === true && (figure === 'paid_in' || figure === 'received'));

/** Something records of a set lack, and how many of them do. */
export interface Lack {
  n: number;
  what: string;
}

const lacking = (
  withoutDay: number,
  withoutRate: number,
  missing: readonly RatesMissing[],
): Record<'day' | 'rate', Lack> => ({
  day: { n: withoutDay, what: 'totals in another currency without their dates' },
  rate: { n: withoutRate, what: `no exchange rate for ${ratesWords(missing)}` },
});

/**
 * What positions of a pool lack to be added up in its currency, with how many of them do: the
 * exchange rate of a day, or the days of what is known in another currency as a total alone.
 */
export const poolLacks = (coverage: PoolCoverage | null): Record<'day' | 'rate', Lack> =>
  lacking(coverage?.withoutDay ?? 0, coverage?.withoutRate ?? 0, coverage?.ratesMissing ?? []);

/** The same of the rows of a list, whichever of their figures waits. */
export const setLacks = (
  rows: readonly { converted?: Converted | undefined }[],
): Record<'day' | 'rate', Lack> =>
  lacking(
    rows.filter(({ converted }) => converted?.withoutDay === true).length,
    rows.filter(({ converted }) => converted?.ratesMissing !== undefined).length,
    rows.flatMap(({ converted }) => converted?.ratesMissing ?? []),
  );

/** The same of the rows of a list, for one of their figures. */
export function rowLacks(
  rows: readonly { converted?: Converted | undefined }[],
  figure: ConvertedFigure,
): Record<'day' | 'rate', Lack> {
  const open = rows.flatMap(({ converted }) =>
    converted?.open?.includes(figure) === true ? [converted] : [],
  );
  const waiting = open.filter((converted) => !isUndated(converted, figure));
  return lacking(
    open.length - waiting.length,
    waiting.length,
    waiting.flatMap(({ ratesMissing: missing }) => missing ?? []),
  );
}

/** "1.0850 US dollars for 1 EUR on Mar 28, 2025", with the day it stands for where that is another. */
export const rateUsedWords = ({ currency, day, date, dollars }: RateUsed): string => {
  const figure = D(dollars);
  const rate = figure.toFixed(Math.max(4, figure.decimalPlaces()));
  const on = day === date ? '' : `, the last before ${formatDate(day)}`;
  return `${rate} US dollars for 1 ${currency} on ${formatDate(date)}${on}`;
};
