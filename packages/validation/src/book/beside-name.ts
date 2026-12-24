import { datesAmong, headingKey, onlyDay, piecesOf } from './headings.js';
import type { DateAmong } from './headings.js';
import { measureOf, unmarked } from './measures.js';
import {
  isPartyLike,
  JOINS,
  saysWhatRowsAre,
  WHAT_IT_IS,
  withoutBehind,
  wordsBefore,
  wordsBehind,
} from './title-words.js';

/*
 * A name and what stands beside it on the same line (decision 0041, D7): "Sample Beach Co-Invest
 * II (EUR in thousands)", "Schedule of investments: Trial Cedar Holdings, unaudited". The unit,
 * the currency and the day are said of the figures and are no part of the name, or the same
 * vehicle would go on record twice. Letters that a name can end in stay with it.
 */

const LEADS_TO_DAY =
  /^(?:as|of|at|for|the|on|last|per|dated|to|from|through|quarter|period|year|months?|half|ended|ending|end|-|stand|zum|vom|bis|au|du)$/i;
/** How a title says when a file was made, and by whom. */
export const MADE =
  /^(?:(?:last |date )?(?:printed|prepared|created|updated|generated|exported|downloaded|extracted|refreshed|reviewed|approved|saved)|(?:report )?run)\b/i;

/* ---- Days in a line ---- */

interface Dated {
  dates: DateAmong[];
  words: string[];
}

export const wordsIn = (text: string): string[] =>
  piecesOf(text.replace(/[\u2013\u2014]/g, ' - ')).map(({ word }) => word);

/** The days a line names. A dash or an underscore between a name and a date is only then taken for a space. */
export function datesIn(text: string): Dated {
  for (const line of [text, text.replace(/[-_]+/g, ' ')]) {
    const words = wordsIn(line);
    const dates = datesAmong(words).filter(
      // A year by itself is more often a vintage or a part of a name.
      ({ text: date, forecast }) => !/^\d{4}$/.test(date) && !forecast,
    );
    if (dates.length > 0) return { dates, words };
  }
  return { dates: [], words: [] };
}

/** Some words without the days among them, for what else they say: "Wires" of "Wires 15 October 2026". */
export function withoutDays(text: string): string {
  const { dates, words } = datesIn(text);
  const own = new Set(dates.flatMap((date) => date.text.split(' ')));
  return own.size === 0 ? text : words.filter((word) => !own.has(word)).join(' ');
}

const IN_A_WORD = /[\p{L}\p{N}]/u;
/**
 * Where some words stand in a text, one right after the other: the start and the end, or -1 twice.
 * Each is found as a whole word: the "at" of "at 30 June 2026" is not the one in "Platform".
 */
export function spanOf(text: string, words: readonly string[]): [number, number] {
  const own = words.filter((word) => IN_A_WORD.test(word));
  const [first] = own;
  if (first === undefined) return [-1, -1];
  const isInWord = (at: number): boolean => IN_A_WORD.test(text.charAt(at));
  /** Where a word ends that comes next, with no more than marks before it; -1 where another does. */
  const endOf = (word: string, from: number): number => {
    let at = from;
    while (at < text.length && !text.startsWith(word, at) && !isInWord(at)) at += 1;
    const end = at + word.length;
    return text.startsWith(word, at) && !isInWord(at - 1) && !isInWord(end) ? end : -1;
  };
  for (let start = text.indexOf(first); start >= 0; start = text.indexOf(first, start + 1)) {
    const end = own.reduce((at, word) => (at < 0 ? at : endOf(word, at)), start);
    if (end >= 0) return [start, end];
  }
  return [-1, -1];
}

/** How many months lead up to a day: "for the twelve months to", "9 months ended". */
const SO_MANY_MONTHS = /^(?:three|six|nine|twelve|[369]|12)$/i;
/** A text up to a day, without the words that only lead up to it: "as of", "for the quarter ended". */
export function upToDay(text: string, start: number): string {
  const before = text.slice(0, start).split(' ');
  let isOfMonths = false;
  for (;;) {
    const last = before.at(-1);
    const word = unmarked(last ?? '', ',(') || 'of';
    const leads =
      LEADS_TO_DAY.test(word) || MADE.test(word) || (isOfMonths && SO_MANY_MONTHS.test(word));
    if (last === undefined || !leads) break;
    isOfMonths = /^months?$/i.test(word);
    before.pop();
  }
  return before.join(' ');
}

/* ---- A name taken apart ---- */

export interface NameApart {
  name: string;
  /** What was taken off, in its own words: "(EUR in thousands)", "as of September 30, 2026". */
  beside: string[];
  /** What is left names nobody either: "Schedule of investments", "USD in thousands". */
  isNobody: boolean;
}

const saysWhatItIs = (words: string): boolean => WHAT_IT_IS.has(headingKey(words));

/** Whether some words between marks are said of the amounts, the day or the sheet, and name nobody. */
function isOfAll(words: string): boolean {
  const text = unmarked(words, ' .,;:()[]');
  // One letter is as likely a part of the name: "Trial Cedar (M) Sdn Bhd".
  if (text.length < 2) return false;
  if (measureOf(text) !== null || saysWhatItIs(text)) return true;
  const day = onlyDay(text);
  return day !== null && !day.isYear;
}
/** The same where a mark parts them from a name, which also says what the rows are: " - Realized". */
const isBesideName = (words: string): boolean =>
  isOfAll(words) || saysWhatRowsAre(unmarked(words, ' .,;:()[]'));
/** The pieces of what stands in brackets. The comma before a year is the one of its date. */
const allOfAll = (inside: string): boolean =>
  isOfAll(inside) || inside.split(/[;|]| - |,(?!\s*(?:19|20)\d{2}\b)/).every(isOfAll);

/** Words that begin what is said of the amounts, where no mark stands before them. */
const OF_THE_AMOUNTS = /^(?:in|amounts?|figures|values|all|stated|expressed|shown)$/i;
const LONGEST_MEASURE = 8;
/**
 * Where a unit or a currency begins that ends a line with no mark before it: "USD in thousands",
 * "in EUR". A currency or a unit by itself can be the end of the name: "Trial Fund II EUR".
 */
function measureAtEnd(text: string): number | null {
  const words = text.split(' ');
  for (let n = Math.min(LONGEST_MEASURE, words.length - 1); n > 0; n -= 1) {
    const phrase = words.slice(-n);
    const said = measureOf(phrase.join(' '));
    if (said === null) continue;
    const isBoth =
      (said.unit ?? said.oddUnit) !== null && (said.currency ?? said.noCurrency) !== null;
    if (isBoth || (n > 1 && OF_THE_AMOUNTS.test(phrase[0] ?? '')))
      return text.length - phrase.join(' ').length;
  }
  return null;
}

/** Where the last part of a line begins, with the mark before it, when that part is of all of it. */
function partAtEnd(text: string, isWanted: (part: string) => boolean): number | null {
  const last = [...text.matchAll(/, ?| [-\u2013\u2014] |\s?[|;]\s?|: /g)].at(-1);
  if (last === undefined) return null;
  return isWanted(text.slice(last.index + last[0].length)) ? last.index : null;
}

/** A line without the unit or the currency at its end; null when it has none there. */
export function withoutMeasure(text: string): string | null {
  const isMeasure = (part: string): boolean =>
    unmarked(part, ' .').length > 1 && measureOf(part) !== null;
  const at = partAtEnd(text, isMeasure) ?? measureAtEnd(text);
  return at === null ? null : unmarked(text.slice(0, at), ' ,;:|-\u2013\u2014');
}

/** What makes a day at the end of a line one of the name's own history: "closed March 31, 2021". */
const OF_ITS_HISTORY =
  /\b(?:closed|closing|since|inception|founded|formed|launched|acquired|exited|sold|vintage)$/i;
/** Where the day at the end of a line begins, with the words that lead up to it. */
function dayAtEnd(text: string): number | null {
  const day = datesIn(text).dates.at(-1);
  if (day === undefined) return null;
  const [start, end] = spanOf(text, day.text.split(' '));
  if (start < 0 || unmarked(text.slice(end), ' .,;:') !== '') return null;
  const before = upToDay(text, start);
  return OF_ITS_HISTORY.test(before.trimEnd()) ? null : before.length;
}

/**
 * Where an amount begins that ends a line, with the word for it: "Commitment 25,000,000" behind
 * the vehicle that made it. The comma inside a number parts nothing.
 */
const AMOUNT_AT_END =
  /(?:[.,;:]| [-\u2013\u2014])? (?:(?:total|our|original) )?(?:commitment|committed|fund size|size)(?: of)?:? (?:[a-z]{3} |[a-z]{0,2}[$\u20ac\u00a3] ?)?\d[\d.,]*(?: ?(?:k|m|mm|mn|bn|million|billion))?$/i;

/** Where what is no part of the name begins at the end of a line, or null. */
function besideAtEnd(text: string): number | null {
  const amount = AMOUNT_AT_END.exec(text);
  if (amount !== null) return amount.index;
  const bracket = /[([]([^()[\]]*)[)\]]$/.exec(text);
  if (bracket !== null) {
    const inside = bracket[1] ?? '';
    return allOfAll(inside) || saysWhatRowsAre(inside) ? bracket.index : null;
  }
  const day = dayAtEnd(text);
  if (day !== null) return day;
  const part = partAtEnd(text, isBesideName) ?? measureAtEnd(text);
  if (part !== null) return part;
  const words = text.split(' ');
  for (const n of wordsBehind(words, false)) {
    const rest = words.slice(0, -n).join(' ');
    // "Fund investments" is what they are; "Trial Fund II investments" are those of a fund.
    if (rest.includes(' ') && isPartyLike(rest)) return rest.length;
  }
  return null;
}

/** Where the name begins behind words that say what the sheet is: "Investments of ", "Holdings - "; or null. */
function nameAfterLead(text: string): number | null {
  const mark = /: | [-\u2013\u2014] |\s?\|\s?/.exec(text);
  if (mark !== null && isBesideName(text.slice(0, mark.index))) return mark.index + mark[0].length;
  const words = text.split(' ');
  for (const n of [5, 4, 3, 2, 1]) {
    if (!JOINS.test(words[n] ?? '') || !isBesideName(words.slice(0, n).join(' '))) continue;
    const from = words.slice(0, n + 1).join(' ').length + 1;
    if (isPartyLike(text.slice(from))) return from;
  }
  return null;
}

/** A part of a title without the words at its ends that say what the sheet is; empty when it names nobody. */
export function nameAmong(part: string): string {
  let words: readonly string[] = unmarked(part, ' ,-').split(/\s+/);
  for (;;) {
    const unmeasured = withoutMeasure(words.join(' '));
    if (unmeasured !== null && unmeasured !== '') {
      words = unmeasured.split(' ');
      continue;
    }
    const left = withoutBehind(words, false);
    const before = left.length < words.length ? 0 : wordsBefore(words);
    if (left.length === words.length && before === 0) break;
    words = left.slice(before);
  }
  return unmarked(words.join(' '), ' ,:-');
}

/** Takes a line apart into the name it holds and what stands beside that. */
export function nameApart(line: string): NameApart {
  let name = line.trim().replace(/\s+/g, ' ');
  const beside: string[] = [];
  if (isOfAll(name)) return { name, beside, isNobody: true };
  for (;;) {
    const at = besideAtEnd(name);
    const rest = at === null ? '' : unmarked(name.slice(0, at), ' ,;:|-\u2013\u2014');
    if (at === null || rest === '') break;
    beside.unshift(unmarked(name.slice(at), ' ,;:|-\u2013\u2014'));
    name = rest;
  }
  for (let at = nameAfterLead(name); at !== null; at = nameAfterLead(name)) {
    beside.push(unmarked(name.slice(0, at), ' ,;:|-\u2013\u2014'));
    name = name.slice(at);
  }
  return { name, beside, isNobody: isOfAll(name) };
}
