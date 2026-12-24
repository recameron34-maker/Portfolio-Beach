import { currencyNamed, currencyOfCell } from './currencies.js';
import { headingKey, namesTwo, readHeading } from './headings.js';
import type { Unit } from './values.js';

/*
 * What some words outside the cells of a table say of its amounts (decision 0041, D7): the unit
 * they are in, the currency, or one that is none of those known. A title says it, a label, and
 * the name over a group of rows.
 */

/** What a unit is called in a sentence. */
export const UNIT_WORDS: Readonly<Record<Unit, string>> = {
  '1': 'whole amounts',
  '1000': 'thousands',
  '100000': 'lakhs',
  '1000000': 'millions',
  '10000000': 'crores',
  '1000000000': 'billions',
};

/** A text without some marks at its ends. */
export function unmarked(text: string, marks: string): string {
  let [from, to] = [0, text.length];
  while (from < to && marks.includes(text[from] ?? '')) from += 1;
  while (to > from && marks.includes(text[to - 1] ?? '')) to -= 1;
  return text.slice(from, to);
}

/** Words around a unit that add nothing to it. */
const AROUND_UNIT = new Set([
  ...headingKey(
    'all amounts figures values numbers are is unless otherwise noted stated indicated specified except ' +
      'per share data shown expressed presented reported reporting functional rounded nearest currency ' +
      'unaudited currencies note notes as units unit local base total totals dollar omitted multiply multiplied times ' +
      'equivalent version report',
  ).split(' '),
  ...'the to in of and or'.split(' '),
]);
/** Where a unit ends and what it does not hold for begins: "USD in thousands except per share data". */
const EXCEPTIONS = /\b(?:except|excluding|unless|other than)\b/i;
/** What lets some of the rows be in another currency: "USD 000s unless noted" (decision 0041, D51). */
const ALLOWS_ANOTHER = /\b(?:unless|except (?:where|when|as|if))\b/i;
export const allowsAnother = (text: string): boolean => ALLOWS_ANOTHER.test(text);
/** The currency of each of some funds beside a unit: "millions of each fund's currency". */
const WHOSE_CURRENCY =
  /\b(?:of|in) (?:each|every|the|its|their) (?:[\p{L}'\u2019]+ ){0,3}currenc(?:y|ies)\b/iu;
/** "Rounded to the nearest thousand" says how exact the amounts are, and not what they are written in. */
const ROUNDED = /\bnearest\b/i;
/** Units amounts are hardly ever written in, and that the reader does not apply. */
const ODD_UNIT = /\b(?:tens?|hundreds?) of (?:thousands|millions)\b|\bhundreds\b/i;
/** What says that amounts are in several currencies, or in one that it does not name. A fund can be called so. */
export const NO_ONE_CURRENCY =
  /\b(?:local|own|original|native|respective|various|different|several|multiple|mixed|foreign|transaction|investment|deal|fund|reporting|base|functional|home) (?:currency|currencies|ccy)\b(?! (?:bond|credit|debt|emerging|fund|income))|\bcurrency of (?:the|each|every)\b/i;
/** Of those words, the ones that leave each amount in the currency of what it is about, and not in the report's. */
export const EACH_IN_ITS_OWN =
  /\b(?:local|own|original|native|respective|various|different|several|multiple|mixed|transaction|investment|deal)\b|\bcurrency of (?:each|every)\b|\b(?:each|every|its|their) (?:[\p{L}'\u2019]+ ){0,3}currenc(?:y|ies)\b/iu;
/** A rate between two currencies, which is what no amount is in. */
export const OF_A_RATE =
  /\b(?:fx|exchange|conversion|translation|spot) rates?\b|\brates? of exchange\b/i;

/** Whether a cell is nothing but two currencies, with or without a rate: "EUR/USD 1.10". */
export function isPairOfCurrencies(text: string): boolean {
  if (!/[/=]/.test(text)) return false;
  const words = text.split(/[^\p{L}$\u20ac\u00a3]+/u).filter((word) => word !== '');
  return words.length === 2 && words.every((word) => currencyNamed(word) !== null);
}

export interface Measure {
  unit: Unit | null;
  currency: string | null;
  /** The words of a unit or a currency that is none of those known, or more than one. */
  oddUnit: string | null;
  noCurrency: string | null;
}
export const NO_MEASURE: Measure = { unit: null, currency: null, oddUnit: null, noCurrency: null };
/** Whether words name a currency, by its code or its sign. */
const NAMES_MONEY = /\b[A-Z]{3}\b|[$\u20ac\u00a3\u00a5]/;

/** Whether some words of a heading say no more than that a unit is named beside them. */
const isAroundUnit = (core: string): boolean =>
  core.split(' ').every((word) => word === '' || AROUND_UNIT.has(word));

/** A phrase that is a unit, a currency or both, and nothing else; null when it says anything more. */
export function measureOf(phrase: string): Measure | null {
  const text = unmarked(phrase.split(EXCEPTIONS)[0] ?? '', ' .,;:');
  const isOdd = ODD_UNIT.test(text);
  const { unit, currency, core, flags } = readHeading(
    text.replace(ODD_UNIT, ' ').replace(WHOSE_CURRENCY, ' in local currency'),
  );
  // "USD / EUR" and "local currency" are both of no one currency.
  const isOpen =
    currency === null && flags.has('local') && (/\bcurrenc/i.test(text) || NAMES_MONEY.test(text));
  if (unit === null && currency === null && !isOdd && !isOpen) return null;
  if (!isAroundUnit(core)) return null;
  return {
    unit: ROUNDED.test(text) || isOdd ? null : unit,
    currency,
    oddUnit: isOdd ? text : null,
    noCurrency: isOpen ? text : null,
  };
}

/** What a cell says that gives a currency, alone or with the unit of the amounts: "EUR", "EUR m"; null for any other. */
export function measureOfCell(text: string): Measure | null {
  const named = currencyOfCell(text);
  if (named !== null) return { ...NO_MEASURE, currency: named };
  const said = measureOf(text);
  return (said?.currency ?? null) === null ? null : said;
}

const BRACKETED = /[([]([^()[\]]*)[)\]]/g;
/** What parts a line. The comma inside a number does not: "25,000,000" says nothing of thousands. */
const BETWEEN_PARTS = / - |[|;_\u2013\u2014]|(?<!\d),|,(?!\d)/;
const BETWEEN_PARTS_INSIDE = /;|(?<!\d),|,(?!\d)/;
/** One thousand and at most its currency: the unit in "Unit: USD 1,000", and an amount in "Par value: $1,000". */
const A_THOUSAND = /^\W*(?!(?:in|x)\b)(?:[a-z]{1,3}\W*)?1,?000\W*$/i;

/** What stands on both sides of a colon, without a thousand that is the amount of what is named before it. */
function sidesOf(part: string): string[] {
  const [label = '', ...rest] = part.split(': ');
  const speaksOfUnit = isAroundUnit(readHeading(label).core);
  return [label, ...rest.filter((side) => speaksOfUnit || !A_THOUSAND.test(side))];
}

/** Where a sentence ends and another begins: "USD in thousands. Source: ledger.xlsx", and not "U.S. Dollars". */
export const SENTENCE_END = /(?<=[\p{L}\d)]{3}|\s(?:m|mm|k|bn|mn))[.!?]\s+(?=\p{Lu})/u;
/** What amounts are given at, behind the currency they are in: "in EUR at closing rates", "in USD at cost". */
export function upToValue(part: string): string {
  const [said = '', ...rest] = part.split(/\s(?:at|using)\s/i);
  return rest.length > 0 && /\b(?:in|to|into)\s/i.test(said) ? said : part;
}
/** The parts of a line, what stands in brackets first. A rate is said of no amount, with its label or without. */
function partsOf(text: string): string[] {
  const inside = [...text.matchAll(BRACKETED)].flatMap((found) =>
    (found[1] ?? '').split(BETWEEN_PARTS_INSIDE),
  );
  return [...inside, ...text.replace(BRACKETED, ' | ').split(BETWEEN_PARTS)]
    .map(upToValue)
    .filter((part) => !OF_A_RATE.test(part))
    .flatMap((part) => part.split(SENTENCE_END))
    .flatMap(sidesOf)
    .filter((part) => part.trim() !== '' && !isPairOfCurrencies(part));
}

/** What stands before the currency or the unit of some amounts: "in", "converted to", "converted from US dollars to". */
const LEADS_TO_ONE = /\b(?:in|(?:converted|translated)(?: from \S+(?: \S+)?)? (?:in)?to)\s/gi;
/** The parts of a line that could be a unit: each part, what follows an "in", and words of both in one. */
function* phrasesOf(text: string): Generator<string> {
  for (const part of partsOf(text)) {
    yield part;
    for (const { index, 0: lead } of part.matchAll(LEADS_TO_ONE))
      yield part.slice(index + lead.length);
  }
  // "$000s" and "USDm" are a currency and a unit in one word, and can be nothing else.
  for (const word of text.replace(BRACKETED, ' ').split(/\s+/)) {
    const { unit, currency } = readHeading(word);
    if (unit !== null && currency !== null && !A_THOUSAND.test(word)) yield word;
  }
}

/** The unit and the currency a line states. */
export function measureIn(text: string): Measure {
  if (isPairOfCurrencies(text)) return NO_MEASURE;
  const measure = { ...NO_MEASURE };
  const named = new Set<string>();
  let several = false;
  for (const phrase of phrasesOf(text)) {
    const said = measureOf(phrase);
    if (said === null) continue;
    measure.unit ??= said.unit;
    measure.oddUnit ??= said.oddUnit;
    measure.noCurrency ??= said.noCurrency;
    if (said.currency !== null) named.add(said.currency);
    else if (said.noCurrency !== null && NAMES_MONEY.test(said.noCurrency)) several = true;
  }
  // "USD ($)" is the one dollar it names.
  const currency = [...named].find((one) => one !== '$') ?? [...named][0] ?? null;
  // "USD, EUR and GBP" is said by the parts of a line together.
  if (namesTwo(named) || (several && currency !== null)) measure.noCurrency = text.trim();
  else measure.currency = currency;
  const open = partsOf(text).find((part) => NO_ONE_CURRENCY.test(part));
  if (measure.currency === null && open !== undefined)
    measure.noCurrency ??= unmarked(open, ' .,;:');
  return measure;
}
