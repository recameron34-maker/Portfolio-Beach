import { D } from '@pb/calc';

/*
 * The currencies a file can name: by their code, by a sign and in words. The list is the one a
 * private equity team meets and not every code there is: "IRR" is a currency code too, and in a
 * holdings schedule it is a return.
 */

const CODES = new Set(
  (
    'USD EUR GBP CHF CAD AUD NZD JPY CNY HKD SGD SEK NOK DKK ISK PLN CZK HUF RON BGN ILS INR ' +
    'KRW TWD THB IDR MYR PHP VND BRL MXN CLP COP PEN ARS UYU ZAR NGN KES EGP MAD TRY UAH KZT ' +
    'AED SAR QAR KWD BHD OMR'
  ).split(' '),
);

/** Which dollar a bare sign means is the book's to say. */
const DOLLAR = '$';
const DOLLAR_CURRENCIES = new Set(['USD', 'CAD', 'AUD', 'NZD', 'HKD', 'SGD']);

/** Signs and words, in capitals; the signs are those the Unicode locale data gives for English. */
const NAMES: Readonly<Record<string, string>> = {
  $: DOLLAR,
  DOLLAR,
  DOLLARS: DOLLAR,
  US$: 'USD',
  $US: 'USD',
  USD$: 'USD',
  'U.S.$': 'USD',
  'U.S. $': 'USD',
  'US DOLLAR': 'USD',
  'US DOLLARS': 'USD',
  'U.S. DOLLAR': 'USD',
  'U.S. DOLLARS': 'USD',
  'UNITED STATES DOLLAR': 'USD',
  'UNITED STATES DOLLARS': 'USD',
  CA$: 'CAD',
  C$: 'CAD',
  CAD$: 'CAD',
  'CANADIAN DOLLAR': 'CAD',
  'CANADIAN DOLLARS': 'CAD',
  A$: 'AUD',
  AU$: 'AUD',
  'AUSTRALIAN DOLLAR': 'AUD',
  'AUSTRALIAN DOLLARS': 'AUD',
  NZ$: 'NZD',
  'NEW ZEALAND DOLLAR': 'NZD',
  'NEW ZEALAND DOLLARS': 'NZD',
  HK$: 'HKD',
  'HONG KONG DOLLAR': 'HKD',
  'HONG KONG DOLLARS': 'HKD',
  S$: 'SGD',
  'SINGAPORE DOLLAR': 'SGD',
  'SINGAPORE DOLLARS': 'SGD',
  R$: 'BRL',
  MX$: 'MXN',
  NT$: 'TWD',
  '\u20ac': 'EUR',
  EURO: 'EUR',
  EUROS: 'EUR',
  '\u00a3': 'GBP',
  STERLING: 'GBP',
  'POUND STERLING': 'GBP',
  'POUNDS STERLING': 'GBP',
  'BRITISH POUND': 'GBP',
  'BRITISH POUNDS': 'GBP',
  'GB POUNDS': 'GBP',
  '\u00a5': 'JPY',
  YEN: 'JPY',
  'JAPANESE YEN': 'JPY',
  'CN\u00a5': 'CNY',
  RMB: 'CNY',
  CNH: 'CNY',
  RENMINBI: 'CNY',
  'CHINESE YUAN': 'CNY',
  'SWISS FRANC': 'CHF',
  'SWISS FRANCS': 'CHF',
  SFR: 'CHF',
  'SWEDISH KRONA': 'SEK',
  'NORWEGIAN KRONE': 'NOK',
  'DANISH KRONE': 'DKK',
  '\u20aa': 'ILS',
  '\u20b9': 'INR',
  'INDIAN RUPEE': 'INR',
  'INDIAN RUPEES': 'INR',
  '\u20a9': 'KRW',
};

/** Longer than any name in the list, with room for spaces written twice. */
const TOO_LONG = 30;

/**
 * The currency a sign, a code or a word names, or null when the text is none of them. A dollar
 * sign alone comes back as '$', for `bookCurrencyOf` to settle.
 */
export function currencyNamed(text: string): string | null {
  const bare = text.trim();
  if (bare.length > TOO_LONG) return null;
  const key = bare.replace(/\s+/g, ' ').toUpperCase();
  if (CODES.has(key)) return key;
  return Object.hasOwn(NAMES, key) ? (NAMES[key] ?? null) : null;
}

/** Whether a code is one a bare dollar sign can stand for. */
export const isDollar = (code: string): boolean => DOLLAR_CURRENCIES.has(code);

/** Whether two names can be of one currency: a dollar sign alone is any dollar. */
export const isSameCurrency = (a: string, b: string): boolean =>
  a === b || (a === DOLLAR && isDollar(b)) || (b === DOLLAR && isDollar(a));

/**
 * The currency of a cell that holds nothing else. It may say it more than once ("USD ($)",
 * "GBP - British pound"): then every part must name the same one.
 */
export function currencyOfCell(text: string): string | null {
  const whole = currencyNamed(text);
  if (whole !== null) return whole;
  let parts = text.split(/[()[\]/,;:]| - /).filter((part) => part.trim() !== '');
  if (parts.length < 2) parts = text.trim().split(/\s+/);
  const named = new Set(parts.map(currencyNamed));
  // A bare sign beside a dollar of some country is that country's.
  if ([...named].some((code) => code !== null && isDollar(code))) named.delete(DOLLAR);
  const [only = null] = named;
  return named.size === 1 ? only : null;
}

/** The code of a currency `currencyNamed` gave: "$" alone is the book's dollar, or the US one when the book has none. */
export function bookCurrencyOf(named: string, bookCurrency: string): string {
  if (named !== DOLLAR) return named;
  return isDollar(bookCurrency) ? bookCurrency : 'USD';
}

/* ---- Rates ---- */

/** The currencies whose unit has been worth more than a dollar in every year of this century but the first two of the euro. */
const OVER_A_DOLLAR = new Set(['EUR', 'GBP', 'KWD', 'BHD', 'OMR']);
/** Those that have been on both sides of a dollar, so a rate says nothing of which way round it is. */
const EITHER_SIDE = new Set(['CHF']);
/** How near a dollar the others came: the euro in 2022, the Canadian and the Australian dollar in 2011. */
const LEAST_OVER = '0.95';
const MOST_UNDER: Readonly<Record<string, string>> = { CAD: '1.12', AUD: '1.12' };
/** Until then a euro was worth less than a dollar. */
const EURO_OVER_SINCE = '2003-01-01';

/**
 * Whether a rate looks like the other way round: how much of the currency one US dollar bought, in
 * the place of what one unit was worth in dollars. It is a question to ask of a rate and nothing a
 * figure stands on. False for a currency this knows nothing of.
 */
export function isWrongWayRound(currency: string, dollars: string, day: string): boolean {
  if (!CODES.has(currency) || EITHER_SIDE.has(currency)) return false;
  const rate = D(dollars);
  if (OVER_A_DOLLAR.has(currency))
    return (currency !== 'EUR' || day >= EURO_OVER_SINCE) && rate.lt(LEAST_OVER);
  return rate.gt(MOST_UNDER[currency] ?? '1');
}

/** More dollars than a unit of any of them has been worth in this century: the dinar of Kuwait came to 3.8. */
const MORE_THAN_ANY = '5';

/** Whether a rate is more than a unit of any currency has been worth, so that its point has slipped or it is in cents. */
export const isMoreThanAny = (currency: string, dollars: string): boolean =>
  CODES.has(currency) && D(dollars).gt(MORE_THAN_ANY);
