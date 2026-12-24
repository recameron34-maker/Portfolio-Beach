import { D } from '@pb/calc';

/*
 * Figures in API-written sentences (weekly report commentary, monitoring flags), the way docs/06
 * section 3 writes them: money as $M with one decimal, multiples with two, percentages with one.
 * Dates go through fmtDate (common/dates.ts). Values arrive as decimal strings, never JS numbers.
 */

/** A whole number's digits in groups of three, in one pass: "1250" is "1,250". */
function group(whole: string): string {
  let grouped = '';
  for (let i = 0; i < whole.length; i += 1) {
    if (i > 0 && (whole.length - i) % 3 === 0) grouped += ',';
    grouped += whole.charAt(i);
  }
  return grouped;
}

/** What stands before an amount: the dollar's sign, or the code of any other currency. */
const signOf = (currency: string): string => (currency === 'USD' ? '$' : `${currency} `);

/**
 * Money in millions with one decimal from a decimal string: "390009856.77" -> "$390.0M", and of
 * another currency "EUR 390.0M". The amount is printed as it is, never converted.
 */
export function fmtMoneyM(value: string, currency = 'USD'): string {
  const millions = D(value).div('1000000');
  const [whole, frac] = millions.abs().toFixed(1).split('.');
  const sign = millions.isNegative() ? '-' : '';
  return `${sign}${signOf(currency)}${group(whole ?? '0')}.${frac ?? '0'}M`;
}

/** An amount in full, for a sentence about one figure: "1250000.50" -> "1,250,000.50", whole amounts without the cents. */
export function fmtAmount(value: string): string {
  const amount = D(value);
  const [whole, cents] = amount.abs().toFixed(2).split('.');
  const sign = amount.isNegative() && !amount.isZero() ? '-' : '';
  return `${sign}${group(whole ?? '0')}${cents === '00' ? '' : `.${cents ?? ''}`}`;
}

/** The same of dollars: "1250000.50" -> "$1,250,000.50", "-400" -> "-$400". */
export function fmtDollars(value: string): string {
  const amount = fmtAmount(value);
  return amount.startsWith('-') ? `-$${amount.slice(1)}` : `$${amount}`;
}

/**
 * A sentence written of dollars, in the currency its amounts are in: the code stands where the sign
 * or the word does ("$21,633" is "EUR 21,633", "in dollars" is "in EUR"). For the sentences about
 * the figures of one record, told in one place. No figure is ever converted here.
 */
export const inItsCurrency = (text: string, currency: string): string =>
  currency === 'USD'
    ? text
    : text
        .replaceAll('$', `${currency} `)
        .replaceAll('in dollars', `in ${currency}`)
        .replaceAll('one dollar of', `1 ${currency} of`);

/** A currency as a sentence names it: "US dollars", and any other by its letters. */
export const currencyWords = (currency: string): string =>
  currency === 'USD' ? 'US dollars' : currency;

/** A number of shares as it is, for a sentence: "1250000" -> "1,250,000", "250.5000" -> "250.5". */
export function fmtQuantity(value: string): string {
  const quantity = D(value);
  const [whole, part] = quantity.abs().toFixed().split('.');
  const sign = quantity.isNegative() && !quantity.isZero() ? '-' : '';
  return `${sign}${group(whole ?? '0')}${part === undefined ? '' : `.${part}`}`;
}

/** Dollars a share: cents, and up to four places when it has more of them: "$10.00", "$0.0125". */
export function fmtPerShare(value: string): string {
  const amount = D(value).toDecimalPlaces(4);
  const [whole, part = ''] = amount.abs().toFixed().split('.');
  const sign = amount.isNegative() && !amount.isZero() ? '-' : '';
  return `${sign}$${group(whole ?? '0')}.${part.padEnd(2, '0')}`;
}

export const fmtMoic = (value: string): string => `${D(value).toFixed(2)}x`;

/** Percentage with one decimal: "0.0530" -> "5.3%". */
export const fmtPct = (value: string): string => `${D(value).mul('100').toFixed(1)}%`;

/** A share with every decimal it was given, for a sentence about one fee or one stake: "0.0175" -> "1.75%". */
export const fmtShare = (value: string): string => `${D(value).mul('100').toFixed()}%`;

/** Signed percentage with one decimal for changes: "0.1234" -> "+12.3%". */
export function fmtSignedPct(value: string): string {
  const pct = D(value).mul('100');
  return `${pct.isNegative() ? '-' : '+'}${pct.abs().toFixed(1)}%`;
}

/** How many there are, for a sentence: 1172 is "1,172". */
export const fmtCount = (n: number): string => group(String(n));

export const plural = (n: number, noun: string): string =>
  `${fmtCount(n)} ${noun}${n === 1 ? '' : 's'}`;

export const joinList = (items: string[]): string =>
  items.length <= 1
    ? (items[0] ?? '')
    : `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}`;
