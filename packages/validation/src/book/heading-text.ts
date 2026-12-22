import { foldAccents } from '../linking.js';
import { currencyNamed, isDollar } from './currencies.js';
import { FILLER, headingKey, keyOf, wordsOf } from './heading-key.js';
import type { HeadingFlag } from './heading-words.js';
import { dateParts, unitNamed } from './values.js';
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
  flags: ReadonlySet<HeadingFlag>;
  /** Of a heading two rows deep: what it is without the words above it, tried when the whole is not known. */
  or?: readonly string[];
}

interface Beside {
  unit?: Unit;
  currency?: string;
  percent?: true;
  multiple?: true;
}

const THOUSANDS = /^'?(?:1,?)?000'?s?$/;
const LONG_UNITS =
  /^(?:k|m|mm|mn|mln|mio|bn|bln|mrd|tsd|thousands?|millions?|billions?|lakhs?|lacs?|crores?)\.?$/i;
/** Crores, beside rupees. Anywhere else "Cr" is a credit. */
const CRORES = /^crs?\.?$/i;

/** The unit a word states when it is run together with a currency: "$000s", "USDm", "T\u20ac". */
const attachedUnit = (word: string): Unit | null =>
  THOUSANDS.test(word) ? '1000' : /^t$/i.test(word) ? '1000' : unitNamed(word);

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
const WHOLE = new Set('whole actual full units ones'.split(' '));

/** The words of a line as written, with whether each stands in brackets. */
export function piecesOf(source: string): { word: string; inside: boolean }[] {
  const pieces: { word: string; inside: boolean }[] = [];
  const line = source.replace(MONEY_IN_WORDS, (words) => currencyNamed(words) ?? words);
  let depth = 0;
  let word = '';
  const end = (): void => {
    if (word !== '') pieces.push({ word, inside: depth > 0 });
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
  ['change', /\b(?:change|delta|variance|difference|qoq|yoy|movement)\b|[\u0394\u03b4\u2206]/g],
  ['entry', /\b(?:at (?:entry|acquisition|close|closing|investment)|entry)\b/g],
  ['forecast', /\b(?:forecast|budget|budgeted|projected|projection|plan|planned)\b/g],
  ['estimate', /\b(?:est|estimate|estimated)\b/g],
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

/** The dates and periods among some words, left to right, each as long as it runs. */
export function datesAmong(words: readonly string[]): DateAmong[] {
  const found: DateAmong[] = [];
  for (let at = 0; at < words.length; at += 1) {
    for (let length = Math.min(LONGEST_PERIOD, words.length - at); length > 0; length -= 1) {
      const text = words.slice(at, at + length).join(' ');
      if (!/\d/.test(text)) break;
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

/** The date or period a heading names, and its words without it. */
export function periodIn(
  words: readonly string[],
): { period: string; spans: boolean; forecast: boolean; rest: string[] } | null {
  // The fullest one counts: "2021 NAV at 30 September 2026" is of 2026.
  const dates = datesAmong(words).sort((a, b) => b.length - a.length);
  for (const { at, length, text, parts, forecast } of dates) {
    const period = oneDay(parts);
    if (period === null) continue;
    const rest = [...words.slice(0, at), ...words.slice(at + length)];
    // "Vintage 2021" is a vintage, not the year 2021.
    if (/^\d{4}$/.test(text) && rest.some((word) => /^vintage$/i.test(word))) continue;
    return { period, spans: parts.period !== null, forecast, rest };
  }
  return null;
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
    if (LEADS_UP.has(lower) && (nearUnit || (inside && said.some((s, j) => s !== null && j > i)))) {
      ledUp.push(lower);
      return;
    }
    if (WHOLE.has(lower) && (inside || nearUnit)) {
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
  let period: string | null = null;
  const found = periodIn(left);
  const spans = found?.spans === true;
  if (found !== null) {
    period = found.period;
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
  if (period !== null && core.length > 1) core = core.filter((word) => word !== 'asof');
  return {
    text,
    key: headingKey(text),
    core: keyOf(core),
    unit: beside.unit ?? null,
    currency: beside.currency ?? null,
    percent: beside.percent === true,
    multiple: beside.multiple === true,
    period,
    ...(spans ? { spans } : {}),
    flags,
  };
}

/** The words of a heading as written, without its date, its unit and what stands in brackets. */
export function wordsBeside({ text, period }: Heading): string {
  const words = piecesOf(text).flatMap(({ word, inside }) =>
    inside || besideHeading(word) !== null ? [] : [word],
  );
  if (period !== null) {
    const [date] = datesAmong(words).sort((a, b) => b.length - a.length);
    if (date !== undefined) words.splice(date.at, date.length);
  }
  return words.filter((word) => /[\p{L}\p{Nd}]/u.test(word)).join(' ');
}
