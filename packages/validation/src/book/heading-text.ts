import { foldAccents } from '../linking.js';
import { currencyNamed, isDollar } from './currencies.js';
import { FILLER, headingKey, keyOf, wordsOf } from './heading-key.js';
import type { HeadingFlag } from './heading-words.js';
import { dateParts, dayOfNoYear, lastTime, unitNamed } from './values.js';
import type { DateParts, Unit } from './values.js';

/*
 * What a heading says beside what it names (decision 0041, D7): its unit, its currency, a percent
 * sign, a period, and words such as "prior" or "budget" that say how to read the column.
 */

export interface Heading {
  /** The heading on one line, as the file writes it. */
  text: string;
  /** Every word of it, in the shared form. */
  key: string;
  /** Without its unit, currency, percent sign, period and flags. */
  core: string;
  /** The unit it states; null when it states none. */
  unit: Unit | null;
  /** The currency it names, as `currencyNamed` gives it. */
  currency: string | null;
  percent: boolean;
  multiple: boolean;
  /** The day, or the last day of the period, it names. */
  period: string | null;
  /** That is a quarter, a month or a year, and no day. */
  spans?: true;
  /** That is a year and no part of one. */
  isYear: boolean;
  /** The day it names where nothing yet says of which year: "09-30" for "Q3" and "Sept 30". */
  yearless: string | null;
  flags: ReadonlySet<HeadingFlag>;
  /** Of a heading two rows deep: what it is without the words above it, tried when the whole is not known. */
  or?: readonly string[];
  /** The words of the rows over it, from the top, where they group columns. */
  groups?: readonly string[];
}

interface Beside {
  unit?: Unit;
  currency?: string;
  percent?: true;
  multiple?: true;
}

const THOUSANDS = /^[x\u00d7]?'?(?:1,?)?000'?s?$/i;
const LONG_UNITS =
  /^(?:k|m|mm|mn|mln|mio|bn|bln|mrd|tsd|thousands?|millions?|billions?|lakhs?|lacs?|crores?)\.?$/i;
/** Crores, beside rupees. Anywhere else "Cr" is a credit. */
const CRORES = /^crs?\.?$/i;

/** The unit a word states when it is run together with a currency: "$000s", "USDm", "\u00a3'm", "T\u20ac". */
const attachedUnit = (word: string): Unit | null =>
  THOUSANDS.test(word) || /^t$/i.test(word) ? '1000' : unitNamed(word.replace(/^'/, ''));

/** What one word of a heading says of the figures under it, or null when it is a word of the heading. */
function besideHeading(word: string): Beside | null {
  if (word === '%' || /^(?:percent|pct)\.?$/i.test(word)) return { percent: true };
  if (/^x$/i.test(word)) return { multiple: true };
  if (THOUSANDS.test(word)) return { unit: '1000' };
  if (LONG_UNITS.test(word)) return { unit: unitNamed(word) ?? '1' };
  const currency = currencyNamed(word);
  if (currency !== null) return { currency };
  for (let cut = 1; cut < word.length; cut += 1) {
    const [left, right] = [word.slice(0, cut), word.slice(cut)];
    const [before, after] = [currencyNamed(left), currencyNamed(right)];
    const unit = before === null ? attachedUnit(left) : attachedUnit(right);
    const named = before ?? after;
    if (named !== null && unit !== null) return { currency: named, unit };
  }
  return null;
}

/** Currencies of more than one word: "US dollars", "pounds sterling". */
const MONEY_IN_WORDS =
  /\b(?:us|u\.s\.|united states|canadian|australian) dollars?\b|\bpounds? sterling\b|\bbritish pounds\b|\bswiss francs?\b|\bjapanese yen\b/gi;

/** Words that only lead up to a unit: "in thousands", "amounts in USD", "whole dollars". */
const LEADS_UP = new Set('in of amount amounts figures all stated shown expressed'.split(' '));
/** "Paid in" is one word for what was called, so the "in" behind it is not the unit's: "Paid in ($m)". */
const PAID_IN = /^(?:(?:total|cumulative|amounts?|capital|cash|equity) )*paid$/i;
const WHOLE = new Set('whole actual full units ones'.split(' '));

const DASH = /[-\u2013\u2014]/;
const DAY_AND_MONTH = /^\d{1,2}[/.]\d{1,2}(?:[/.]\d{2,4})?$/;
/** Whether some words are a day, a month or a quarter, with their year or without it. */
const isSomeDay = (text: string): boolean =>
  dateParts(text) !== null || (/[a-z]/i.test(text) && dayOfNoYear(text) !== null);

/** Two days that one word names: "7/1/2026-9/30/2026", "Jan-Sep". Null for any other word. */
function twoDays(word: string): string[] | null {
  const [first = '', last = '', more] = DASH.test(word) ? word.split(DASH) : [];
  if (last === '' || more !== undefined || !isSomeDay(last)) return null;
  return isSomeDay(first) || (DAY_AND_MONTH.test(first) && DAY_AND_MONTH.test(last))
    ? [first, '-', last]
    : null;
}

/** The words of a line as written, with whether each stands in brackets. */
export function piecesOf(source: string): { word: string; inside: boolean }[] {
  const pieces: { word: string; inside: boolean }[] = [];
  const line = source.replace(MONEY_IN_WORDS, (words) => currencyNamed(words) ?? words);
  let depth = 0;
  let word = '';
  const end = (): void => {
    const inside = depth > 0;
    if (word !== '') for (const one of twoDays(word) ?? [word]) pieces.push({ word: one, inside });
    word = '';
  };
  for (let i = 0; i < line.length; i += 1) {
    const c = line[i] ?? '';
    const between = /\d/.test(line[i - 1] ?? '') && /\d/.test(line[i + 1] ?? '');
    if (c === '(' || c === '[') {
      end();
      depth += 1;
    } else if (c === ')' || c === ']') {
      end();
      depth = Math.max(0, depth - 1);
    } else if (/[\s;:|]/.test(c) || (/[,/]/.test(c) && !between)) end();
    else word += c;
  }
  end();
  return pieces;
}

const FLAG_WORDS: readonly (readonly [HeadingFlag, RegExp])[] = [
  ['earlier', /\b(?:prior|previous|prev|last) (?:quarter|qtr|period|year|month)(?: end)?\b/g],
  ['earlier', /\b(?:prior|previous|prev|py|pq)\b/g],
  ['change', /\b(?:change|delta|variance|var|difference|qoq|yoy|movement)\b|[\u0394\u03b4\u2206]/g],
  ['entry', /\b(?:at (?:entry|acquisition|close|closing|investment)|entry)\b/g],
  // The plan of a pension scheme is who it is: "Sample Teachers Retirement Plan".
  [
    'forecast',
    /\b(?:(?:re)?forecast(?:s|ed)?|fcst|budget(?:s|ed)?|projected|projections?|(?<!\b(?:pension|retirement|superannuation|provident|benefits?|welfare|savings) )plan|planned)\b/g,
  ],
  ['estimate', /\b(?:est|estimate|estimated)\b/g],
  // A number given before the statement is in. "Trial Flash Foods" is a name.
  [
    'estimate',
    /^\s*flash\s*$|\bflash(?=\s+(?:numbers?|figures?|values?|valuation|results?|report|navs?|fmv|marks?)\b)|(?<=\b(?:numbers?|figures?|values?|valuation|results?|navs?|fmv|marks?|revenue|ebitda)\s+)flash\b/g,
  ],
  ['part year', /\b(?:year to date|ytd|quarterly|monthly|annualized|annualised|run rate)\b/g],
  [
    'local',
    /\b(?:local|fund|deal|foreign|original|native|own|respective|various|multiple|mixed) (?:currency|currencies|ccy|curr)\b|\b(?:local|lc|native)\b/g,
  ],
  // "Cost base" is what the British call a cost basis.
  [
    'base',
    /\b(?:base|reporting|functional|presentation) (?:currency|ccy|curr)\b|(?<!^cost )\bbase\b(?! case)/g,
  ],
];

/** The most words a date or a period in a heading runs to: "quarter ended 30 September 2026". */
const LONGEST_PERIOD = 5;

/** A date or a period found among words: where it stands and how it can be read. */
export interface DateAmong {
  at: number;
  length: number;
  text: string;
  parts: DateParts;
  /** 2026E and 2026B are what someone expects; 2025A is what happened. */
  forecast: boolean;
}

const isMark = (word: string): boolean => !/[\p{L}\d]/u.test(word);

/** The dates and periods among some words, left to right, each as long as it runs. */
export function datesAmong(words: readonly string[]): DateAmong[] {
  const found: DateAmong[] = [];
  for (let at = 0; at < words.length; at += 1) {
    // The dash before a date is no part of it.
    if (isMark(words[at] ?? '')) continue;
    for (let length = Math.min(LONGEST_PERIOD, words.length - at); length > 0; length -= 1) {
      const own = words.slice(at, at + length);
      const text = own.join(' ');
      if (!/\d/.test(text)) break;
      // "2019 - 2026" is two years, and "3 - September 30" is no day of 2030.
      if (own.some(isMark)) continue;
      const marked = /^(.*\d)(a|e|b|f|p)$/i.exec(text);
      const parts = dateParts(marked?.[1] ?? text);
      if (parts === null) continue;
      const forecast = marked !== null && !/^a$/i.test(marked[2] ?? '');
      found.push({ at, length, text, parts, forecast });
      at += length - 1;
      break;
    }
  }
  return found;
}

/** The one day a date names, or the last of its period; null when it could be either of two days. */
export function oneDay({ dayFirst, monthFirst, period }: DateParts): string | null {
  if (period !== null) return period;
  if (dayFirst === null || monthFirst === null) return dayFirst ?? monthFirst;
  return dayFirst === monthFirst ? dayFirst : null;
}

/* ---- A time between two dates ---- */

/** Some time among words, from one date to another: "7/1/2026 to 9/30/2026". */
export interface TimeAmong {
  /** Where its words stand, from the first date to the end of the second. */
  at: number;
  length: number;
  /** Its first day; null when it could be either of two. */
  start: string | null;
  /** The date it runs to. */
  last: DateAmong;
  /** The words without both dates and what stands between them. */
  rest: string[];
}

const UP_TO = /^(?:to|through|thru|until|till|bis|[-\u2013\u2014])$/i;
/** What the first day is called right behind it: "May 1, 2019 (inception) to September 30, 2026". */
const FIRST_DAY = /^(?:inception|commencement|formation)$/i;
const FROM = /^(?:from|between|von)$/i;
const A_YEAR_ALONE = /^\d{4}$/;

/** The date that some words end with, where another one follows that has the year of both. */
function dateBefore(
  words: readonly string[],
  last: DateAmong,
): { at: number; parts: DateParts } | null {
  const year = (oneDay(last.parts) ?? last.parts.monthFirst ?? '').slice(0, 4);
  for (let length = Math.min(LONGEST_PERIOD, words.length); length > 0; length -= 1) {
    const at = words.length - length;
    const own = words.slice(at);
    const text = own.join(' ');
    if (own.some(isMark)) continue;
    // "Co-Invest 2021 - September 30, 2026" is a name and a day.
    if (A_YEAR_ALONE.test(text) && !A_YEAR_ALONE.test(last.text)) return null;
    const parts =
      dateParts(text) ??
      (/^\d{1,2}[/.]\d{1,2}$/.test(text)
        ? dateParts(`${text}/${year}`)
        : /[a-z]/i.test(text)
          ? dateParts(`${text} ${year}`)
          : null);
    if (parts !== null) return { at, parts };
  }
  return null;
}

/** The first day a date can be that another one ends. */
function firstDay({ dayFirst, monthFirst, period }: DateParts, last: DateParts): string | null {
  if (period !== null) return `${period.slice(0, 8)}01`;
  if (dayFirst === null || monthFirst === null || dayFirst === monthFirst)
    return dayFirst ?? monthFirst;
  // "7/1/2026 to 9/30/2026": the second date says how both are written.
  if ((last.dayFirst === null) === (last.monthFirst === null)) return null;
  return last.monthFirst === null ? dayFirst : monthFirst;
}

/** The time some words name by its first and its last day; null when they name no such two. */
export function timeAmong(words: readonly string[]): TimeAmong | null {
  for (const last of datesAmong(words)) {
    let to = last.at;
    while (to > 0 && [UP_TO, FIRST_DAY, /^and$/i].some((is) => is.test(words[to - 1] ?? '')))
      to -= 1;
    const between = words.slice(to, last.at);
    const first = between.length === 0 ? null : dateBefore(words.slice(0, to), last);
    if (first === null) continue;
    const isLedTo = FROM.test(words[first.at - 1] ?? '');
    // "At June 30, 2026 and September 30, 2026" are two days.
    if (!between.some((word) => UP_TO.test(word) || (isLedTo && /^and$/i.test(word)))) continue;
    const start = firstDay(first.parts, last.parts);
    const end = oneDay(last.parts);
    if (start !== null && end !== null && start >= end) continue;
    const at = isLedTo ? first.at - 1 : first.at;
    const called = between.filter((word) => FIRST_DAY.test(word));
    return {
      at,
      length: last.at + last.length - at,
      start,
      last,
      rest: [...words.slice(0, at), ...called, ...words.slice(last.at + last.length)],
    };
  }
  return null;
}

/** What some words say of a day, and the words without it. */
export interface DayNamed {
  /** The day, or the last one of its period; null when no year goes with it. */
  period: string | null;
  /** The day of a year that is not named. */
  yearless: string | null;
  /** It is a quarter, a month or a year, and no day. */
  spans: boolean;
  /** It is a year and no part of one. */
  isYear: boolean;
  /** It is the name of a month and nothing more, which can be a word of a name too. */
  isMonth: boolean;
  forecast: boolean;
  rest: string[];
}

const ONLY_YEAR = /^(?:(?:fy|cy)? ?'?(?:\d{4}|\d{2})|year \d{4})[abefp]?$/i;

/** The date or period with its year among some words. */
function periodAmong(words: readonly string[]): DayNamed | null {
  // Amounts of some time are of the day it ends on.
  const time = timeAmong(words);
  const end = time === null ? null : oneDay(time.last.parts);
  if (time !== null && end !== null) {
    const { text, parts, forecast } = time.last;
    return {
      period: end,
      yearless: null,
      spans: parts.period !== null,
      isYear: ONLY_YEAR.test(text),
      isMonth: false,
      forecast,
      rest: time.rest,
    };
  }
  // The fullest one counts: "2021 NAV at 30 September 2026" is of 2026.
  const dates = datesAmong(words).sort((a, b) => b.length - a.length);
  for (const { at, length, text, parts, forecast } of dates) {
    const period = oneDay(parts);
    if (period === null) continue;
    const rest = [...words.slice(0, at), ...words.slice(at + length)];
    // "Vintage 2021" is a vintage, not the year 2021.
    if (/^\d{4}$/.test(text) && rest.some((word) => /^vintage$/i.test(word))) continue;
    const isYear = ONLY_YEAR.test(text);
    const spans = parts.period !== null;
    return { period, yearless: null, spans, isYear, isMonth: false, forecast, rest };
  }
  return null;
}

/** Names of months that are words of their own too, and say nothing without a day beside them. */
const ALSO_A_WORD = /^(?:mars|marco|mayo|mei|set|out|ago|gen|mag|dic|ott|lug|giu)$/i;
/** How a quarter or a half is written, apart from the end of a month. */
const NAMES_A_PART = /[qh]\W?\d|\d\W?[qh]|quarter|qtr|half/i;
/** Only a quarter, a half or the end of a month is of figures: "Call 15 Sep" is not. */
const ENDS_A_MONTH = /-(?:28|29|30|31)$/;

/** The day without its year among some words, and whether it is a quarter or a month and no day. */
function yearlessAmong(words: readonly string[]): DayNamed | null {
  for (let length = Math.min(LONGEST_PERIOD, words.length); length > 0; length -= 1)
    for (let at = 0; at + length <= words.length; at += 1) {
      const text = words.slice(at, at + length).join(' ');
      const isMonth = !/\d/.test(text) && !NAMES_A_PART.test(text);
      // "Set of accounts" and "15 Sep" name no month of figures.
      const beside = [words[at - 1], words[at + 1]].some((word) => /^\d{1,2}$/.test(word ?? ''));
      if (isMonth && (length > 1 || beside || ALSO_A_WORD.test(text))) continue;
      // "Q4E" is what someone expects of the fourth quarter.
      const marked = /^(.*\d)(a|e|b|f|p)$/i.exec(text);
      const yearless = dayOfNoYear(marked?.[1] ?? text);
      if (yearless === null || !ENDS_A_MONTH.test(yearless)) continue;
      return {
        period: null,
        yearless,
        spans: isMonth || NAMES_A_PART.test(text),
        isYear: false,
        isMonth,
        forecast: marked !== null && !/^a$/i.test(marked[2] ?? ''),
        rest: [...words.slice(0, at), ...words.slice(at + length)],
      };
    }
  return null;
}

/** The day some words name, as far as they name it, and the words without it. */
export function dayIn(words: readonly string[]): DayNamed | null {
  const dated = periodAmong(words);
  if (dated !== null && !dated.isYear) return dated;
  // A year can stand apart from its quarter: "Q3 NAV 2026", "2025A Q3".
  const part = yearlessAmong(dated?.rest ?? words);
  const [year, day] = [dated?.period ?? null, part?.yearless ?? null];
  if (part === null || day === null || year === null) return dated ?? part;
  return {
    ...part,
    period: lastTime(day, year),
    yearless: null,
    forecast: part.forecast || dated?.forecast === true,
  };
}

/** A text that names a day, or a time that ends on one, and nothing else. */
export interface OnlyDay {
  /** Null when it names no year, or could be either of two days. */
  day: string | null;
  /** The day without its year; null when it could be either of two. */
  yearless: string | null;
  isYear: boolean;
  /** It is a quarter, a month or a year, and no day. */
  spans: boolean;
}

/** The day a text names that says nothing else: "Q2 2026", "As of June 30", "2025". */
export function onlyDay(text: string): OnlyDay | null {
  const parts = dateParts(text);
  if (parts !== null) {
    const day = oneDay(parts);
    const spans = parts.period !== null;
    return { day, yearless: day?.slice(5) ?? null, isYear: ONLY_YEAR.test(text.trim()), spans };
  }
  const yearless = dayOfNoYear(text);
  if (yearless === null || ALSO_A_WORD.test(text.trim())) return null;
  const spans = !/\d/.test(text) || NAMES_A_PART.test(text);
  return { day: null, yearless, isYear: false, spans };
}

/** Whether some words name two currencies. A bare dollar sign is the dollar beside it. */
export function namesTwo(named: Iterable<string>): boolean {
  const all = new Set(named);
  if ([...all].some(isDollar)) all.delete('$');
  return all.size > 1;
}

/** Takes a heading apart. */
export function readHeading(source: string): Heading {
  const text = source.trim().replace(/\s+/g, ' ');
  const pieces = piecesOf(text.replace(/[\u2018\u2019]/g, "'"));
  const beside: Beside = {};
  let left: string[] = [];
  const ledUp: string[] = [];
  const flags = new Set<HeadingFlag>();
  const own = pieces.map(({ word }) => besideHeading(word));
  const inRupees = own.some((says) => says?.currency === 'INR');
  const said = own.map((says, i): Beside | null =>
    inRupees && CRORES.test(pieces[i]?.word ?? '') ? { unit: '10000000' } : says,
  );
  const bare = (word: string): string => word.toLowerCase().replace(/\.$/, '');
  pieces.forEach(({ word, inside }, i) => {
    const says = said[i] ?? null;
    if (says !== null) {
      Object.assign(beside, says);
      return;
    }
    const lower = bare(word);
    const nearUnit = said[i + 1] !== null && said[i + 1] !== undefined;
    if (lower === 'in' && PAID_IN.test(left.join(' '))) {
      left.push(word);
      return;
    }
    if (LEADS_UP.has(lower) && (nearUnit || (inside && said.some((s, j) => s !== null && j > i)))) {
      ledUp.push(lower);
      return;
    }
    // "Revenue (actual)" is no budget, and "Revenue (actual $)" is in whole dollars.
    const isOfMoney = pieces.some(
      (piece, j) => piece.inside && (said[j] !== null || bare(piece.word) === 'in'),
    );
    if (WHOLE.has(lower) && (nearUnit || (inside && (lower !== 'actual' || isOfMoney)))) {
      beside.unit = '1';
      return;
    }
    // "Cost base" is a cost basis, and "Cost (base)" and "Value (book)" are in the report's currency.
    if (inside && /^(?:base|book)$/.test(lower) && pieces[i + 1]?.inside !== true) {
      flags.add('base');
      return;
    }
    left.push(word);
  });
  // "Amount (USD)" is an amount; only beside another word does it lead up to the unit.
  if (left.length === 0) left = ledUp.filter((word) => /^(?:amount|figure)/.test(word));
  // "USD / EUR" names no one currency, so it says as much as "local currency".
  if (namesTwo(said.flatMap((says) => says?.currency ?? []))) {
    delete beside.currency;
    flags.add('local');
  }
  const found = dayIn(left);
  if (found !== null) {
    left = found.rest;
    if (found.forecast) flags.add('forecast');
  }
  let rest = foldAccents(left.join(' ')).replace(/[-_]+/g, ' ');
  for (const [flag, words] of FLAG_WORDS) {
    const without = rest.replace(words, ' ');
    if (without === rest) continue;
    flags.add(flag);
    rest = without;
  }
  let core = rest.trim() === '' ? [] : wordsOf(rest);
  if (flags.size > 0 && core.every((word) => FILLER.has(word))) core = [];
  // "Fair value as of" once its date is taken out.
  if (found !== null && core.length > 1) core = core.filter((word) => word !== 'asof');
  return {
    text,
    key: headingKey(text),
    core: keyOf(core),
    unit: beside.unit ?? null,
    currency: beside.currency ?? null,
    percent: beside.percent === true,
    multiple: beside.multiple === true,
    period: found?.period ?? null,
    ...(found?.spans === true ? { spans: true } : {}),
    isYear: found?.isYear === true,
    yearless: found?.yearless ?? null,
    flags,
  };
}

/** The words of a heading as written, without its date, its unit and what stands in brackets. */
export function wordsBeside({ text, period, yearless }: Heading): string {
  const words = piecesOf(text).flatMap(({ word, inside }) =>
    inside || besideHeading(word) !== null ? [] : [word],
  );
  const day = period === null && yearless === null ? null : dayIn(words);
  const names = day === null || day.isMonth ? words : day.rest;
  return names.filter((word) => /[\p{L}\p{Nd}]/u.test(word)).join(' ');
}
/** The name a heading is, without the unit and the currency it says its amounts are in. */
export const nameIn = (heading: Heading): string =>
  heading.unit === null && heading.currency === null ? heading.text : wordsBeside(heading);
