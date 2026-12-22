import { CURRENCY_CODES, currencyAt } from './amounts.js';
import type { Scale } from './amounts.js';
import { datesIn, withoutDates } from './dates.js';

/*
 * How a paper says what its amounts are in: "(in thousands)", "US$ millions", "$000s", "Amounts
 * are stated in US dollars". Such a note stands over a column, in a label, under a title or below
 * a table, and the same words inside a sentence ("saves millions of dollars") are not one, so a
 * note has to be declared: in brackets, after "in", or alone where it stands.
 */

export interface MoneyNote {
  /** Null when the note names a currency and no scale. */
  scale: Scale | null;
  /** An ISO code, '$' for a dollar the note does not name, or null when it names none. */
  currency: string | null;
  /** Where the words of the note stand in the text, brackets included. */
  from: number;
  end: number;
}

interface Mention {
  from: number;
  end: number;
}
type CurrencyMention = Mention & { code: string };
type ScaleMention = Mention & { scale: Scale; sure: boolean };

const CURRENCY_WORDS: readonly (readonly [RegExp, string])[] = [
  [/\b(?:u\.? ?s\.? |united states |american )dollars?\b/gi, 'USD'],
  [/\bcanadian dollars?\b/gi, 'CAD'],
  [/\baustralian dollars?\b/gi, 'AUD'],
  [/\bhong kong dollars?\b/gi, 'HKD'],
  [/\bsingapore dollars?\b/gi, 'SGD'],
  [/\bnew zealand dollars?\b/gi, 'NZD'],
  [/\bdollars?\b/gi, '$'],
  [/\beuros?\b/gi, 'EUR'],
  [/\b(?:pounds? sterling|sterling|british pounds?)\b/gi, 'GBP'],
  [/\bswiss francs?\b/gi, 'CHF'],
  [/\b(?:japanese )?yen\b/gi, 'JPY'],
];

const overlaps = (a: Mention, b: Mention): boolean => a.from < b.end && a.end > b.from;

/** The currencies a text names that are not written against a figure. */
function currenciesIn(text: string): CurrencyMention[] {
  const found: CurrencyMention[] = [];
  for (const [pattern, code] of CURRENCY_WORDS) {
    for (const match of text.matchAll(pattern)) {
      const mention = { from: match.index, end: match.index + match[0].length, code };
      if (!found.some((other) => overlaps(other, mention))) found.push(mention);
    }
  }
  for (const match of text.matchAll(/\b([A-Z]{3})(?=(?:k|m|mm|mn|bn)\b)/g)) {
    const code = match[1] ?? '';
    if (CURRENCY_CODES.has(code)) found.push({ from: match.index, end: match.index + 3, code });
  }
  for (const match of text.matchAll(/\b[TKMkm]([A-Z]{3})\b/g)) {
    const [code = '', from] = [match[1], match.index + 1];
    if (CURRENCY_CODES.has(code)) found.push({ from, end: from + 3, code });
  }
  for (let at = 0; at < text.length; at += 1) {
    const sign = currencyAt(text, at);
    if (sign === null) continue;
    const mention = { from: at, end: sign.end, code: sign.code };
    const figure =
      /^[ ]?[(\-\u2010-\u2014\u2212]?\d/.test(text.slice(sign.end)) && !thousandsAt(text, sign.end);
    const behind = /\d[ ]?$/.test(text.slice(0, at));
    if (!figure && !behind && !found.some((other) => overlaps(other, mention))) found.push(mention);
    at = sign.end - 1;
  }
  return found.sort((a, b) => a.from - b.from);
}

/** "000", "'000", "000s", "(000's)" at a place, where no figure stands before or goes on: "000 123 456". */
function thousandsAt(text: string, at: number): number | null {
  const match = /^[ ]?\(?['\u2019]?000(?:['\u2019]?s)?(?![\d.,]*\d)(?! \d)(?![A-Za-z])/.exec(
    text.slice(at, at + 10),
  );
  return match === null ? null : at + match[0].length;
}

const LETTERS: Readonly<Record<string, Scale>> = {
  k: 'thousands',
  m: 'millions',
  mm: 'millions',
  mn: 'millions',
  mio: 'millions',
  bn: 'billions',
  b: 'billions',
};

function scalesIn(text: string, currencies: readonly CurrencyMention[]): ScaleMention[] {
  const found: ScaleMention[] = [];
  for (const match of text.matchAll(/\b(thousand|million|billion)s?\b/gi)) {
    if (/\d[ ]?$/.test(text.slice(0, match.index))) continue;
    const word = `${(match[1] ?? '').toLowerCase()}s` as Scale;
    const mention = { from: match.index, end: match.index + match[0].length };
    found.push({ ...mention, scale: word, sure: false });
  }
  for (const { end } of currencies) {
    const thousands = thousandsAt(text, end);
    if (thousands !== null)
      found.push({ from: end, end: thousands, scale: 'thousands', sure: true });
    const letters = /^[ ]?(k|m|mm|mn|mio|bn|b)\b/i.exec(text.slice(end, end + 5));
    const scale = LETTERS[letters?.[1]?.toLowerCase() ?? ''];
    if (letters !== null && scale !== undefined)
      found.push({ from: end, end: end + letters[0].length, scale, sure: false });
  }
  for (const match of text.matchAll(/(?:^|\(|\bin )(?=['\u2019]?000)/gi)) {
    const from = match.index + match[0].length;
    const end = thousandsAt(text, from);
    if (end !== null) found.push({ from, end, scale: 'thousands', sure: true });
  }
  for (const { from, end } of currencies) {
    // "TEUR", "kUSD" and "M\u20ac": thousands and millions as a letter before the currency.
    const letter = /(?:^|[^A-Za-z])([TKM])$/i.exec(text.slice(Math.max(0, from - 2), from))?.[1];
    if (letter === undefined) continue;
    const scale = letter.toLowerCase() === 'm' ? 'millions' : 'thousands';
    found.push({ from: from - 1, end, scale, sure: true });
  }
  for (const match of text.matchAll(/\bin (mm|bn)\b/gi)) {
    const scale = LETTERS[(match[1] ?? '').toLowerCase()];
    if (scale !== undefined)
      found.push({ from: match.index + 3, end: match.index + match[0].length, scale, sure: true });
  }
  return found.sort((a, b) => a.from - b.from);
}

/** Words a note is made of besides its currency and its scale. */
const FILLER =
  /\b(?:all|amounts?|figures?|values?|are|is|in|of|to|the|stated|expressed|reported|presented|shown|rounded|nearest|whole|denominated|reporting|base|fund|currency|ccy|curr|units?|scale|omitted|unless|otherwise|noted)\b|[(){}[\]:;,.*|-]/gi;
/** Words of the time a note may stand beside: "As of 30 June 2026, EUR in millions". */
const TIME =
  /\b(?:as|at|for|quarter|year|months?|period|ended|ending|three|six|nine|twelve|unaudited|audited)\b|\|/gi;
/** Words that declare what follows as the unit of the figures. */
const DECLARES =
  /(?:\bin(?: the| whole)?|\bcurrency(?: is| of)?|\bccy|\bcurr\.?|\bdenominated)[ :(]*$/i;

/** The note a text makes of what its amounts are in, or null when it makes none. */
export function moneyNote(text: string): MoneyNote | null {
  if (text.length > 400 || !/[$\u20ac\u00a3\u00a5]|[A-Za-z]{3}|000/.test(text)) return null;
  const currencies = currenciesIn(text);
  const scales = scalesIn(text, currencies);
  for (const scale of scales) {
    const near = currencies
      .map((currency) => ({ currency, away: distance(currency, scale) }))
      .filter(({ currency, away }) => away <= 12 && !brokenBetween(text, currency, scale))
      .sort((a, b) => a.away - b.away)[0]?.currency;
    const from = Math.min(scale.from, near?.from ?? scale.from);
    const end = Math.max(scale.end, near?.end ?? scale.end);
    if (scale.sure || declared(text, from, end))
      return { scale: scale.scale, currency: near?.code ?? null, ...bracketed(text, from, end) };
  }
  for (const { code, from, end } of currencies)
    if (declared(text, from, end))
      return { scale: null, currency: code, ...bracketed(text, from, end) };
  return null;
}

/** How far apart two mentions stand, in characters: "millions of US dollars" is four. */
const distance = (a: Mention, b: Mention): number =>
  Math.max(0, a.from > b.from ? a.from - b.end : b.from - a.end);

/** Whether the words between two mentions belong to something else. */
function brokenBetween(text: string, a: Mention, b: Mention): boolean {
  const [first, second] = a.from <= b.from ? [a, b] : [b, a];
  return text.slice(first.end, second.from).replace(FILLER, '').trim() !== '';
}

/** What a note leaves out: "Dollar amounts in millions, except per unit data". */
const EXCEPT = /^[ ,;]*(?:except|excluding|other than)\b/i;

function declared(text: string, from: number, end: number): boolean {
  const before = text.slice(0, from);
  const after = text.slice(end);
  if (insideBrackets(before, after) || DECLARES.test(before)) return true;
  const rest = EXCEPT.test(after) ? before : `${before} ${after}`;
  const words = withoutDates(rest, datesIn(rest, null)).replace(TIME, '');
  return words.replace(FILLER, '').trim() === '';
}

/** Whether a bracket opened before a place closes after it. */
function insideBrackets(before: string, after: string): boolean {
  const opened = Math.max(before.lastIndexOf('('), before.lastIndexOf('['));
  const closed = Math.max(before.lastIndexOf(')'), before.lastIndexOf(']'));
  return opened > closed && /^[^([]{0,40}[)\]]/.test(after);
}

/** The note with the brackets around it and the "in" before it. */
function bracketed(text: string, from: number, end: number): Mention {
  const lead = /(?:\(|\[)?[^()[\]]{0,30}$/.exec(text.slice(0, from))?.[0] ?? '';
  const opens = lead.startsWith('(') || lead.startsWith('[');
  const tail = /^[^()[\]]{0,30}[)\]]/.exec(text.slice(end))?.[0];
  if (opens && tail !== undefined) return { from: from - lead.length, end: end + tail.length };
  const word = /\bin(?: the)? $/i.exec(text.slice(0, from))?.[0] ?? '';
  return { from: from - word.length, end };
}

/** Which dollar a bare "$" is: the US dollar, unless the paper names another one and never that. */
export function dollarOf(texts: readonly string[]): string {
  const named = new Set(
    texts.flatMap((text) => {
      const codes = currenciesIn(text).map((mention) => mention.code);
      const signs = [
        ...text.matchAll(/\b(?:US|A|AU|C|CA|HK|S|NZ)\$|\b(?:USD|AUD|CAD|HKD|SGD|NZD)\b/g),
      ];
      return [...codes, ...signs.map((match) => currencyAt(text, match.index)?.code ?? '')];
    }),
  );
  if (named.has('USD')) return 'USD';
  const others = ['CAD', 'AUD', 'HKD', 'SGD', 'NZD'].filter((code) => named.has(code));
  return others.length === 1 ? (others[0] ?? 'USD') : 'USD';
}
