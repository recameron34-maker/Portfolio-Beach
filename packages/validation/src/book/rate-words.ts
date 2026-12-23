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

export const PER_DOLLAR_REASON =
  'it is how much of the currency one US dollar bought, and the record keeps what one unit was worth in US dollars';
export const GIVEN_IN_REASON = 'it only says what currency the rates are in';
export const AVERAGE_REASON = 'it is an average over days, and a rate here is of one day';

export type RateHeading = { is: 'left out'; reason: string } | { is: 'rate'; isSure: boolean };

/** What a heading says of the rates under it as it is written; null when its words are enough. */
export function rateHeading(text: string): RateHeading | null {
  const plain = text.trim().replace(/\s+/g, ' ');
  if (GIVEN_IN.test(plain)) return { is: 'left out', reason: GIVEN_IN_REASON };
  if (PER_DOLLAR.some((words) => words.test(plain)))
    return { is: 'left out', reason: PER_DOLLAR_REASON };
  if (AVERAGE.test(plain)) return { is: 'left out', reason: AVERAGE_REASON };
  if (IN_DOLLARS.test(plain)) return { is: 'rate', isSure: true };
  return DOLLARS_ALONE.test(plain) ? { is: 'rate', isSure: false } : null;
}
