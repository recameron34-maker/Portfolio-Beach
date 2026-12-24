import { currencyNamed, isSameCurrency } from './currencies.js';

/*
 * Which way round a column of exchange rates is (decision 0041, D26). "USD per unit" and "Units per
 * USD" are the same words, and the shared form of a heading keeps no order (`heading-key.ts`), so
 * over rates the heading is read once more as it is written.
 */

/** "Units per USD", "EUR per US dollar", "Currency for one dollar", "1 USD =". */
const PER_DOLLAR = [
  /\bper (?:1 |one |each |a )?(?:usd|(?:us ?)?\$|(?:u\.?s\.? ?)?dollars?)(?![a-z])/i,
  /\b(?:for|to) (?:1|one|each|every) (?:usd|(?:us ?)?\$|(?:u\.?s\.? ?)?dollars?)(?![a-z])/i,
  /^(?:1|one) (?:usd|us ?\$|(?:u\.?s\.? ?)?dollars?) ?(?:=|in\b|buys\b|is\b|equals\b)/i,
  /\bindirect\b/i,
];
/** What the next three are looked for in: "Amount in EUR" is no rate at all. */
const OF_RATES = /\b(?:rates?|fx|exchange)\b/i;
/** "Exchange rate from USD", "FX rate, USD to local". */
const FROM_DOLLARS =
  /\bfrom (?:usd|(?:us ?)?\$|(?:u\.?s\.? ?)?dollars?)(?![a-z])|\b(?:to|into) (?:the )?(?:local|foreign)(?![a-z])/i;
/** Some central banks quote a small unit by the hundred or the thousand: "USD per 100". */
const FOR_MANY = /(?:\b(?:per|for)|\/) ?1(?:00|0{0,2}[ ,]?000|[ ,]?000[ ,]?000)(?!\d|[.,]\d)/i;
/** What a rate is given in stands behind these: "to EUR", "in GBP", "against the euro". */
const GIVEN_IN_WHAT =
  /\b(?:to|in|into|vs\.?|versus|against) (?:the )?([^\s()/,;:]+)(?: ([^\s()/,;:]+))?/gi;
/** "USD per unit", "US dollars for one unit", "US$ per 1 EUR", "USD equivalent". */
const IN_DOLLARS =
  /(?:^|[^a-z])(?:usd|(?:us ?)?\$|(?:u\.?s\.? ?)?dollars?)(?: value| price)? ?(?:(?:per|for|to|\/) ?(?:1|one|each|a|units?|local|foreign|currency)(?![a-z])|equivalent)/i;
/** The dollar and nothing else: only where the rates stand is it known what they are. */
const DOLLARS_ALONE =
  /^(?:in |to |value in |price in )?(?:usd|us ?\$|(?:u\.?s\.? ?)?dollars?)(?: value| price)?$/i;
/** The currency a rate is given in, beside the one it is of. */
const GIVEN_IN =
  /^(?:to|into|quoted?|counter|target|second|price|against|versus|vs\.?)(?: (?:currency|ccy|curr|cur)(?: code)?)?$/i;
const AVERAGE = /\b(?:average|avg|mean)\b/i;

const KEPT = 'the record keeps what one unit was worth in US dollars';
const PER_DOLLAR_REASON = `it is how much of the currency one US dollar bought, and ${KEPT}`;
const FOR_MANY_REASON = `it is for more than one unit, and ${KEPT}`;
const IN_ANOTHER_REASON = `it is in another currency than the US dollar, and ${KEPT}`;
export const GIVEN_IN_REASON = 'it only says what currency the rates are in';
const AVERAGE_REASON = 'it is an average over days, and a rate here is of one day';

/** What is said of a sheet that gives only rates the record does not keep, by why it does not. */
const ADD = 'Add a column headed "US dollars for one unit"';
const SAID_OF_THE_SHEET: Readonly<Record<string, string>> = {
  [PER_DOLLAR_REASON]: `It gives how much of each currency one US dollar bought, and ${KEPT}. ${ADD} with 1 divided by each rate to have this sheet read.`,
  [FOR_MANY_REASON]: `It gives rates for more than one unit, and ${KEPT}. ${ADD} with each rate divided by that many to have this sheet read.`,
  [IN_ANOTHER_REASON]: `It gives rates in another currency than the US dollar, and ${KEPT}. ${ADD} to have this sheet read.`,
};
/** The words for a list of exchange rates that gives none in dollars for one unit; undefined for any other table. */
export const otherRates = (
  columns: readonly { field: string | null; reason: string | null }[],
): string | undefined =>
  columns.some(({ field }) => field === 'currency')
    ? columns
        .map(({ reason }) => SAID_OF_THE_SHEET[reason ?? ''])
        .find((words) => words !== undefined)
    : undefined;

export type RateHeading = { is: 'left out'; reason: string } | { is: 'rate'; isSure: boolean };

const isOther = (named: string | null): named is string =>
  named !== null && !isSameCurrency(named, 'USD');
const isInAnother = (heading: string): boolean =>
  [...heading.matchAll(GIVEN_IN_WHAT)].some(([, first = '', second = '']) =>
    [`${first} ${second}`, first].some((words) => isOther(currencyNamed(words))),
  );

/** The one currency a heading over rates names beside no dollar: "Closing rate (EUR)" is of euros, or in euros. */
export function currencyOverRates(heading: string): string | null {
  const named = new Set(
    heading.split(/[\s()[\]/,;:-]+/).flatMap((word) => currencyNamed(word) ?? []),
  );
  const [only = null] = named;
  return named.size === 1 && isOther(only) ? only : null;
}

/** What a heading says of the rates under it as it is written; null when its words are enough. */
export function rateHeading(text: string): RateHeading | null {
  const plain = text.trim().replace(/\s+/g, ' ');
  if (GIVEN_IN.test(plain)) return { is: 'left out', reason: GIVEN_IN_REASON };
  const isInDollars = IN_DOLLARS.test(plain);
  const isOfRates = isInDollars || OF_RATES.test(plain);
  if (PER_DOLLAR.some((words) => words.test(plain)) || (isOfRates && FROM_DOLLARS.test(plain)))
    return { is: 'left out', reason: PER_DOLLAR_REASON };
  if (isOfRates && FOR_MANY.test(plain)) return { is: 'left out', reason: FOR_MANY_REASON };
  if (isOfRates && isInAnother(plain)) return { is: 'left out', reason: IN_ANOTHER_REASON };
  if (AVERAGE.test(plain)) return { is: 'left out', reason: AVERAGE_REASON };
  if (isInDollars) return { is: 'rate', isSure: true };
  return DOLLARS_ALONE.test(plain) ? { is: 'rate', isSure: false } : null;
}
