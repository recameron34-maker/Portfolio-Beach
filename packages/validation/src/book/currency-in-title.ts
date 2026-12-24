import type { BookParty } from '@pb/contracts';
import { withoutDays } from './beside-name.js';
import { currencyNamed } from './currencies.js';
import { measureIn, measureOf } from './measures.js';
import type { Measure } from './measures.js';
import { wordsOfName } from './names.js';
import { isOfSheet } from './sheet-words.js';
import { saysWhatRowsAre } from './title-words.js';

/*
 * A currency in a title, a tab or the name of a file with no mark before it (docs/08 section 19,
 * rule 19.1; decision 0041, D26). Behind words that only say what the rows are it is what their
 * amounts are in: "Holdings EUR", "Cash EUR m". In front of them, or in the name of a vehicle, it
 * is said of the investments, whose amounts can be converted already: "EUR holdings", "Sample
 * Beach Co-Invest I EUR". Nobody knows then, and it is asked instead of read in the currency of
 * the book.
 */

/** What parts a line, but for the comma inside a number. It is kept where the line is split, to put it together again. */
const MARKS = /( - |[|;:_()[\]\u2013\u2014]|(?<!\d),|,(?!\d))/;
/** A hyphen or a stroke between a word and a currency: "Holdings-EUR", "EUR-denominated". */
const JOINED = /[-/]/;
/** What is written behind the name of a tab or a file that is one of several: "v2", "final". */
const VERSION_BEHIND =
  /(?:\s(?:v\d{1,3}(?:\.\d{1,3}){0,2}|\d{1,2}|final|draft|new|old|copy|updated?|latest)){1,3}$/i;
/** Words for a price or a rate, for what is changed into another currency, and for all but one. */
const OF_SOMETHING_ELSE =
  /\b(?:fx|rates?|exchange|convers\w*|convert\w*|translat\w*|hedg\w*|forwards?|per|ex|excl\w*|without|non)\b|=/i;
/** Words behind which a currency is not what the amounts are in, "Commitments to EUR", or needs no mark: "in EUR". */
const ENDS_OPEN = /\b(?:exposures?|in|to|from|of|for|by|and|or|vs|versus|with|into)$/i;
/** What says that investments are in a currency, beside words for the investments: "EUR sleeve". */
const IS_IN_ONE = new Set(['denominated', 'sleeve', 'bucket', 'pocket', 'only']);
/** Words for a currency that a name can begin with as well: "MAD Holdings", "Sterling Investments". */
const NAMES_TOO = /^(?:mad|try|cop|pen|ron|php|ars|sterling)$/i;
/** A code or a sign, which is a currency beside any name but where firms are called so: "Trial CAD Systems". */
const IS_CODE = /^(?!CAD)(?:[A-Z]{3}|[^\p{L}\p{N}])$/u;
/** Whose names can say it without brackets. A company's can be a word like it: "Trial SAR Systems". */
export const KEPT_IN_ONE: ReadonlySet<BookParty | undefined> = new Set([
  'vehicle',
  'fund',
] as const);
/** The words the longest name of a currency has: "Hong Kong dollars". */
const LONGEST = 3;
/** More words than a name or a title has: such a line is a remark, and says it in a sentence. */
const MOST_WORDS = 14;

/** The words of a part of a line, those joined to a currency parted from it; none for a pair of currencies. */
function wordsOf(part: string): string[] {
  const words: string[] = [];
  for (const word of part.replace(VERSION_BEHIND, '').trim().split(/\s+/)) {
    const sides = JOINED.test(word) ? word.split(JOINED) : [];
    const named = sides.filter((side) => currencyNamed(side) !== null).length;
    if (named > 1) return [];
    words.push(...(named === 1 ? sides.filter((side) => side !== '') : [word]));
  }
  return words.length > MOST_WORDS ? [] : words;
}

/** Whether some words only say what the rows are, with their day or without: "Q3 2026 holdings". */
function saysWhat(words: string): boolean {
  const own = withoutDays(words).trim();
  // A number alone says nothing: "1.10 USD per EUR" is a rate.
  if (!/\p{L}/u.test(own) || OF_SOMETHING_ELSE.test(own)) return false;
  return isOfSheet(own) || saysWhatRowsAre(own);
}

/** Whether some words are a currency and at most its unit and a day: "EUR", "EUR m", "EUR Q3 2026". */
function isOfAmounts(words: string): boolean {
  const said = measureOf(words);
  return said !== null && (said.currency !== null || said.noCurrency !== null);
}

/** A part of a line with a mark before the currency behind its words: "Holdings EUR m" as "Holdings - EUR m". */
function parted(part: string): string {
  const words = wordsOf(part);
  for (let at = 1; at < words.length; at += 1) {
    const [before, behind] = [words.slice(0, at).join(' '), words.slice(at).join(' ')];
    if (saysWhat(before) && !ENDS_OPEN.test(before) && isOfAmounts(behind))
      return `${before} - ${behind}`;
  }
  return part;
}

/** The unit and the currency that a line states, with a currency that has no mark before it. */
export function measureOfLine(text: string): Measure {
  const said = measureIn(text.split(MARKS).map(parted).join(''));
  // Words that name no one unit, or no one currency, are shown as the file has them.
  const { oddUnit, noCurrency } = measureIn(text);
  return {
    ...said,
    oddUnit: said.oddUnit === null ? null : (oddUnit ?? said.oddUnit),
    noCurrency: said.noCurrency === null ? null : (noCurrency ?? text.trim()),
  };
}

/** The same of a title in two parts, "Holdings: EUR", or in two cells; null where it says anything else. */
export const measureOfPair = (label: string, value: string): Measure | null =>
  saysWhat(label) && isOfAmounts(value) ? measureIn(value) : null;

/** Whether a word is a number that an amount is made of, and no year: "25m" of "EUR 25m facility". */
const isOfAmount = (word: string | undefined): boolean =>
  word !== undefined && /^\d/.test(word) && !/^(?:19|20)\d\d$/.test(word);

/** Whether the words around a currency are of the investments or of a vehicle, and leave their amounts open. */
function isOfRows(words: readonly string[], at: number, to: number): boolean {
  const own = words.slice(at, to).join(' ');
  const rest = [...words.slice(0, at), ...words.slice(to)].join(' ');
  if (rest === '' || OF_SOMETHING_ELSE.test(rest) || NAMES_TOO.test(own)) return false;
  const beside = [words[at - 1], words[to] === 'at' ? words[to + 1] : words[to]];
  if (beside.some(isOfAmount)) return false;
  const said = wordsOfName(rest).filter((word) => !IS_IN_ONE.has(word));
  return said.length === 0 || saysWhat(said.join(' ')) || IS_CODE.test(own);
}

/** What the type of a payment says its amount is in: "Capital call (EUR)", "EUR distribution"; null for none or two. */
export function currencyOfType(type: string): string | null {
  const [one = null, another] = currenciesOfRows(type);
  return measureOfLine(type).currency ?? (another === undefined ? one : null);
}

/** The currencies that a line, or a name, says some investments or a vehicle are in. */
export function currenciesOfRows(text: string): string[] {
  const named = new Set<string>();
  for (const part of text.split(MARKS)) {
    const words = wordsOf(withoutDays(part));
    for (let at = 0; at < words.length; at += 1)
      for (let to = Math.min(words.length, at + LONGEST); to > at; to -= 1) {
        const code = currencyNamed(words.slice(at, to).join(' '));
        if (code === null) continue;
        if (isOfRows(words, at, to)) named.add(code);
        at = to - 1;
        break;
      }
  }
  return [...named];
}
