import type { BookKind } from '@pb/contracts';
import { editDistance, foldAccents } from '../linking.js';
import { currencyNamed, isDollar } from './currencies.js';
import {
  BY_KIND,
  FLAG_REASONS,
  ID_OF,
  IGNORABLE,
  IGNORABLE_ON_STATEMENTS,
  LEFT_OUT,
  LEFT_OUT_EVERYWHERE,
  SHARED,
  SHEET_NAMES,
} from './heading-words.js';
import type { HeadingFlag, NamedParty } from './heading-words.js';
import { BOOK_KIND_SPECS, bookField } from './kinds.js';
import { dateParts, unitNamed } from './values.js';
import type { DateParts, Unit } from './values.js';

/*
 * What a heading says (decision 0041, D7). It is first taken apart: its unit, its currency, a
 * percent sign, a period and words such as "prior" say how to read the column, and what is left
 * says what the column is. That is then looked up in the written lists (`heading-words.ts`) and
 * nowhere else.
 */

/* ---- One form for one meaning ---- */

/** Phrases that mean one thing, made one word before a heading is cut into words. Order matters. */
const PHRASES: readonly (readonly [RegExp, string])[] = [
  [/\b(?:last|trailing) (?:twelve|12) months\b|\bttm\b/g, 'ltm'],
  [/\byear to date\b/g, 'ytd'],
  [/\b(?:in|for|during) (?:the )?(?:period|quarter|qtr)\b/g, 'inperiod'],
  [/\b(?:this|current) (?:period|quarter|qtr)\b|\bquarter to date\b|\bqtd\b/g, 'inperiod'],
  [/\b(?:since inception|inception to date|life to date|to date|itd)\b/g, 'todate'],
  [/\bpaid in\b/g, 'paidin'],
  [/\bcash in\b/g, 'cashin'],
  [/\bcash out\b/g, 'cashout'],
  [/\bas (?:of|at)\b/g, 'asof'],
  [/\bco ?invest(?:ments?)?\b/g, 'coinvest'],
  [/\be ?mails?\b/g, 'email'],
  [/\bhard ?caps?\b/g, 'hardcap'],
  [/\bnet asset values?\b/g, 'nav'],
  [/\bfair market values?\b/g, 'fmv'],
  [/\bgeneral partners?\b/g, 'gp'],
  [/\blimited partners?\b/g, 'lp'],
  [/\balso known as\b/g, 'aka'],
  [/\brec d\b/g, 'received'],
];

/** Short forms, and forms of one word, by the word the lists below are written with. */
const SAME_WORD: Readonly<Record<string, string>> = {
  acct: 'account',
  adj: 'adjusted',
  amt: 'amount',
  beg: 'begin',
  beginning: 'begin',
  bop: 'begin',
  ccy: 'currency',
  close: 'closing',
  closed: 'closing',
  co: 'company',
  contrib: 'contribution',
  cum: 'cumulative',
  cvs: 'cv',
  desc: 'description',
  dist: 'distribution',
  dt: 'date',
  ended: 'end',
  ending: 'end',
  eop: 'end',
  geo: 'geography',
  gps: 'gp',
  datum: 'date',
  fonds: 'fund',
  hq: 'headquarter',
  inv: 'investment',
  invt: 'investment',
  lps: 'lp',
  mgmt: 'management',
  mgr: 'manager',
  mkt: 'market',
  mult: 'multiple',
  no: 'number',
  nr: 'number',
  num: 'number',
  orig: 'original',
  pct: 'percent',
  percentage: 'percent',
  portco: 'company',
  prev: 'previous',
  qtr: 'quarter',
  rcvd: 'received',
  recd: 'received',
  rev: 'revenue',
  tran: 'transaction',
  trans: 'transaction',
  txn: 'transaction',
  val: 'value',
  yr: 'year',
};

/** Words that carry nothing between two others. One that stands alone is kept: "From", "To". */
const FILLER = new Set(
  'of the a an and to in for per by on at with or from is vs versus'.split(' '),
);

/** A word without its plural and with one spelling for -ise and -ize. */
function stem(word: string): string {
  const same = Object.hasOwn(SAME_WORD, word) ? SAME_WORD[word] : undefined;
  if (same !== undefined) return same;
  let plain = word;
  if (plain.length > 4 && plain.endsWith('ies')) plain = `${plain.slice(0, -3)}y`;
  else if (plain.length > 3 && plain.endsWith('s') && !/(?:ss|us|is)$/.test(plain))
    plain = plain.slice(0, -1);
  if (plain.length > 6) plain = plain.replace(/is(e|ed|ing|ation)$/, 'iz$1');
  return Object.hasOwn(SAME_WORD, plain) ? (SAME_WORD[plain] ?? plain) : plain;
}

/** A heading's words, folded and cut, in the order they stand. */
function wordsOf(text: string): string[] {
  let plain = foldAccents(text)
    .replace(/%/g, ' percent ')
    .replace(/#/g, ' number ')
    .replace(/&/g, ' and ')
    .replace(/[^\p{L}\p{Nd}]+/gu, ' ')
    .trim();
  for (const [phrase, word] of PHRASES) plain = plain.replace(phrase, word);
  const words = plain.split(' ').filter((word) => word !== '');
  const kept = words.filter((word) => !FILLER.has(word));
  return (kept.length > 0 ? kept : words).map(stem);
}

const keyOf = (words: readonly string[]): string => [...new Set(words)].sort().join(' ');

/**
 * The form every way of writing one heading shares: no case, accents, plurals or small words, and
 * the words in one order, so "Capital called", "Called capital" and "CAPITAL-CALLED" are one.
 */
export const headingKey = (text: string): string => keyOf(wordsOf(text));

/** The first word of a name, which a sponsor shares with its funds. */
export const firstWord = (name: string): string => headingKey(name.split(/[\s,]+/)[0] ?? '');

/* ---- What a heading says beside what it names ---- */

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
  [
    'forecast',
    /\b(?:forecast|budget|budgeted|projected|projection|estimate|estimated|plan|planned)\b/g,
  ],
  ['part year', /\b(?:year to date|ytd|quarterly|monthly|annualized|annualised|run rate)\b/g],
  [
    'local',
    /\b(?:local|fund|deal|foreign|original|native|own|respective|various|multiple|mixed) (?:currency|currencies|ccy|curr)\b|\b(?:local|lc|native)\b/g,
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
function periodIn(
  words: readonly string[],
): { period: string; forecast: boolean; rest: string[] } | null {
  // The fullest one counts: "2021 NAV at 30 September 2026" is of 2026.
  const dates = datesAmong(words).sort((a, b) => b.length - a.length);
  for (const { at, length, text, parts, forecast } of dates) {
    const period = oneDay(parts);
    if (period === null) continue;
    const rest = [...words.slice(0, at), ...words.slice(at + length)];
    // "Vintage 2021" is a vintage, not the year 2021.
    if (/^\d{4}$/.test(text) && rest.some((word) => /^vintage$/i.test(word))) continue;
    return { period, forecast, rest };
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
    left.push(word);
  });
  // "Amount (USD)" is an amount; only beside another word does it lead up to the unit.
  if (left.length === 0) left = ledUp.filter((word) => /^(?:amount|figure)/.test(word));
  const flags = new Set<HeadingFlag>();
  // "USD / EUR" names no one currency, so it says as much as "local currency".
  if (namesTwo(said.flatMap((says) => says?.currency ?? []))) {
    delete beside.currency;
    flags.add('local');
  }
  let period: string | null = null;
  const found = periodIn(left);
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

/* ---- Whose IDs ---- */

const idKeys = new Map(
  (Object.entries(ID_OF) as [NamedParty, string][]).flatMap(([party, words]) =>
    words.split('|').map((word): [string, NamedParty] => [headingKey(word), party]),
  ),
);
/** Whose IDs stand under a heading such as "Vehicle ID", or null when it is over no IDs of others. */
export const idsUnder = ({ key }: Heading): NamedParty | null => idKeys.get(key) ?? null;

/* ---- What a heading means ---- */

export interface HeadingMatch {
  /** The field; null for a column that is known and left out. */
  field: string | null;
  /** strong: a word of the list. weak: a word that means it when nothing better does. near: a slip of the pen away. */
  strength: 'strong' | 'weak' | 'near';
  /** Why it is left out, to follow "is not taken in: ". */
  reason?: string;
}

type Dictionary = ReadonlyMap<string, readonly HeadingMatch[]>;
const dictionaries = new Map<BookKind, Dictionary>();
/** The words of a dictionary by their first letter and length, each with its first match and its place. */
type ByStart = ReadonlyMap<string, readonly { key: string; first: HeadingMatch; place: number }[]>;
const starts = new WeakMap<Dictionary, ByStart>();

/** The words of one kind by their shared form. Built when first asked for, and kept. */
function dictionaryOf(kind: BookKind): Dictionary {
  const known = dictionaries.get(kind);
  if (known !== undefined) return known;
  const strong = new Map<string, HeadingMatch[]>();
  const weak = new Map<string, HeadingMatch[]>();
  const add = (words: string, match: HeadingMatch, into: Map<string, HeadingMatch[]>): void => {
    for (const word of words.split('|')) {
      const key = headingKey(word);
      const here = into.get(key);
      if (here === undefined) into.set(key, [match]);
      else if (!here.some(({ field }) => field === match.field)) here.push(match);
    }
  };
  const { fields } = BOOK_KIND_SPECS[kind];
  // The label a form and the blank workbook use comes first, before any word of the lists.
  for (const { key, label } of fields) add(label, { field: key, strength: 'strong' }, strong);
  for (const { key } of fields) {
    const [certain, loose] = BY_KIND[kind][key] ?? SHARED[key] ?? [];
    if (certain !== undefined) add(certain, { field: key, strength: 'strong' }, strong);
    if (loose !== undefined) add(loose, { field: key, strength: 'weak' }, weak);
    const party = bookField(kind, key)?.party;
    if (party !== undefined && party in ID_OF)
      add(ID_OF[party as NamedParty], { field: key, strength: 'weak' }, weak);
  }
  const words = new Map<string, HeadingMatch[]>(strong);
  for (const [key, matches] of weak) {
    const here = words.get(key) ?? [];
    words.set(key, [
      ...here,
      ...matches.filter((m) => !here.some(({ field }) => field === m.field)),
    ]);
  }
  for (const [text, reason] of [...(LEFT_OUT[kind] ?? []), ...LEFT_OUT_EVERYWHERE]) {
    for (const word of text.split('|')) {
      const key = headingKey(word);
      if (!words.has(key)) words.set(key, [{ field: null, strength: 'strong', reason }]);
    }
  }
  dictionaries.set(kind, words);
  return words;
}

/** The shortest words a slip of the pen is looked for in, and those long enough for two. */
const LONG_ENOUGH = 6;
const VERY_LONG = 10;

const startOf = (word: string, length: number): string => `${word.charAt(0)}${length}`;

/** The words of a dictionary by how they begin and how long they are. A large file has many to look for. */
function byStart(words: Dictionary): ByStart {
  const known = starts.get(words);
  if (known !== undefined) return known;
  const sorted = new Map<string, { key: string; first: HeadingMatch; place: number }[]>();
  let place = 0;
  for (const [key, [first]] of words) {
    place += 1;
    if (first === undefined) continue;
    const start = startOf(key, key.length);
    const here = sorted.get(start);
    if (here === undefined) sorted.set(start, [{ key, first, place }]);
    else here.push({ key, first, place });
  }
  starts.set(words, sorted);
  return sorted;
}

/** The entry one or two letters away from a word, when all such entries mean one field. */
function nearMatch(core: string, words: Dictionary): HeadingMatch | null {
  if (core.length < LONG_ENOUGH) return null;
  const allowed = core.length >= VERY_LONG ? 2 : 1;
  let found: { first: HeadingMatch; place: number } | null = null;
  for (let length = core.length - allowed; length <= core.length + allowed; length += 1) {
    // The first letter must agree, so "realized" is never taken for a slip in "unrealized".
    for (const { key, first, place } of byStart(words).get(startOf(core, length)) ?? []) {
      if (editDistance(key, core, allowed) > allowed) continue;
      if (found !== null && found.first.field !== first.field) return null;
      if (found === null || found.place < place) found = { first, place };
    }
  }
  return found === null ? null : { ...found.first, strength: 'near' };
}

/** A heading's core without the words that only fill it out. */
const shorterCore = (core: string, ignorable: ReadonlySet<string>): string =>
  keyOf(core.split(' ').filter((word) => !ignorable.has(word)));

/** "Fund sponsor" and "Sponsor fund" are the same words, and the last one says which it is. */
function byLastWord(matches: readonly HeadingMatch[], { text }: Heading): readonly HeadingMatch[] {
  const isEither = ['fund', 'sponsor'].every((key) => matches.some(({ field }) => field === key));
  if (!isEither) return matches;
  const last = wordsOf(text).findLast((word) => word !== 'name');
  return matches.filter(({ field }) => (field === 'fund') === (last === 'fund'));
}

/** Every field a heading can mean in a kind, the likeliest first; empty when it is not known there. */
export const fieldsOfHeading = (kind: BookKind, heading: Heading): readonly HeadingMatch[] =>
  byLastWord(matchesOf(kind, heading), heading);

function matchesOf(kind: BookKind, heading: Heading): readonly HeadingMatch[] {
  const words = dictionaryOf(kind);
  const whole = heading.key === '' ? undefined : words.get(heading.key);
  if (whole !== undefined) return whole;
  const ignorable = kind === 'statement' ? IGNORABLE_ON_STATEMENTS : IGNORABLE;
  const cores = [heading.core, ...(heading.or ?? [])].filter((core) => core !== '');
  const known = cores
    .map((core) => words.get(core) ?? words.get(shorterCore(core, ignorable)))
    .filter((matches) => matches !== undefined);
  // A heading some other kind knows is no slip of the pen: "Fair value" is not "Firm value".
  const near = (): readonly HeadingMatch[] =>
    (knownHeading(heading) === null ? cores : [])
      .map((core) => nearMatch(core, words))
      .filter((match) => match !== null)
      .slice(0, 1);
  // Of a heading two rows deep, the reading that names a field for certain goes first.
  const found = known.find(([first]) => first?.strength === 'strong') ?? known[0] ?? near();
  // "Prior quarter" or "Change" alone is of the figure in the columns beside it.
  if (found.length === 0 && heading.core === '' && heading.period === null) {
    const says = (['change', 'earlier'] as const).find((flag) => heading.flags.has(flag));
    return says === undefined ? [] : [leftOut(FLAG_REASONS[says])];
  }
  for (const flag of heading.flags) {
    // A known figure of another date, or a forecast of one, is not the figure on record.
    if (flag !== 'local' && found.length > 0) return [leftOut(FLAG_REASONS[flag])];
  }
  return found;
}
const leftOut = (reason: string): HeadingMatch => ({ field: null, strength: 'strong', reason });

let everyWord: ReadonlyMap<string, 'certain' | 'loose'> | undefined;

/** Whether a heading is one any kind knows: for certain, loosely, or not at all. */
export function knownHeading(heading: Heading): 'certain' | 'loose' | null {
  if (everyWord === undefined) {
    const all = new Map<string, 'certain' | 'loose'>();
    for (const kind of Object.keys(BOOK_KIND_SPECS) as BookKind[])
      for (const [key, [first]] of dictionaryOf(kind))
        if (first?.strength === 'strong') all.set(key, 'certain');
        else if (!all.has(key)) all.set(key, 'loose');
    everyWord = all;
  }
  let best: 'loose' | null = null;
  for (const core of [heading.key, heading.core, ...(heading.or ?? [])]) {
    if (core === '') continue;
    const known = everyWord.get(core) ?? everyWord.get(shorterCore(core, IGNORABLE));
    if (known === 'certain') return known;
    best = known ?? best;
  }
  return best;
}

/** A heading two rows deep: the words of a merged group over the words of its column. */
export function headingUnder(group: string, own: string): Heading {
  if (group.trim() === '') return readHeading(own);
  if (own.trim() === '') return readHeading(group);
  const [over, under] = [readHeading(group), readHeading(own)];
  const whole = readHeading(`${over.text} ${under.text}`);
  return {
    ...whole,
    unit: under.unit ?? over.unit,
    currency: under.currency ?? over.currency,
    period: under.period ?? over.period,
    flags: new Set([...over.flags, ...under.flags]),
    or: under.core === '' ? [over.core] : [under.core],
  };
}

/** The likeliest field a heading means in a kind, or null when it is not known there. */
export const fieldOfHeading = (kind: BookKind, heading: Heading): HeadingMatch | null =>
  fieldsOfHeading(kind, heading)[0] ?? null;

/* ---- What a sheet is called ---- */

let sheetNames: ReadonlyMap<string, BookKind> | undefined;

/** Words of a sheet's name that say nothing of what it holds. */
const PASSING =
  /^(?:q[1-4]|fy|ytd|final|draft|copy|v\d+|new|old|current|latest|updated|master|data|sheet|tab|list|table|\d+)$/;

/**
 * What a sheet's name says it holds, or null. The whole name counts first, then the last words of
 * each part of it: "Trial Fund II - Holdings", "Holdings by sector", "Deal pipeline Q3".
 */
export function kindOfSheetName(name: string): BookKind | null {
  sheetNames ??= new Map(
    (Object.entries(SHEET_NAMES) as [BookKind, string][]).flatMap(([kind, words]) =>
      words.split('|').map((word): [string, BookKind] => [headingKey(word), kind]),
    ),
  );
  const names = sheetNames;
  const look = (words: readonly string[]): BookKind | null => names.get(keyOf(words)) ?? null;
  const cut = (text: string): string[] => {
    const words = piecesOf(text).map(({ word }) => word);
    return wordsOf((periodIn(words)?.rest ?? words).join(' ')).filter(
      (word) => !PASSING.test(word),
    );
  };
  const whole = look(cut(name));
  if (whole !== null) return whole;
  for (const part of name.split(/ - |[:(|_]| (?:by|for|in|of|at|as) /i)) {
    const words = cut(part);
    for (let at = 0; at < words.length; at += 1) {
      const kind = look(words.slice(at));
      if (kind !== null) return kind;
    }
  }
  return null;
}

/** Headings that name an investment of either sort: a company, or a sponsor's fund. */
export const EITHER_INVESTMENT: ReadonlySet<string> = new Set(
  'investment|investment name|name|holding|asset|position|description'.split('|').map(headingKey),
);
