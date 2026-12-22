import { editDistance } from '../linking.js';
import { wordsOf } from './heading-key.js';
import { readHeading } from './heading-text.js';
import type { Heading } from './heading-text.js';
import { NARROWED_ANYWAY, NARROWED_BY } from './heading-words.js';
import type { HeadingMatch } from './headings.js';

/*
 * Headings of more words than the lists have (decision 0041, D7). "GP FMV (unaudited)" is a fair
 * value, "Cost incl. fees" is a cost, and "Fund / Partnership" is one thing said twice. Without
 * the words that only say which reading of a figure it is, how it was checked or what is counted
 * in, the rest must be a word of the lists. Any other heading stays one that nobody knows, and is
 * said to be: "NAV per share" is no value because "NAV" is in it.
 */

/** What the lists have for some words, or undefined when they have none for them. */
export type Look = (core: string) => readonly HeadingMatch[] | undefined;

/* ---- A heading without some of its words ---- */

/** Words of how a figure was checked, rounded or accounted for, whichever figure it is. */
const QUIET = new Set(
  'unaudited audited omitted rounded our gaap ifrs approx approximate approximately'.split(' '),
);
/** Some words in their shared form without the quiet ones. */
const withoutQuiet = (core: string): string =>
  core
    .split(' ')
    .filter((word) => !QUIET.has(word))
    .join(' ');

/** "(1)", "[a]", "*" and small raised figures: they lead to a note under the table. */
const FOOTNOTE =
  /[([](?:\d{1,2}|[a-z]|[*\u2020\u2021]{1,3})[)\]]|[*\u2020\u2021\u00b9\u00b2\u00b3\u2070-\u2079]/gi;
/** A figure on its own behind the words: a footnote whose mark was lost. */
const TRAILING = /[a-z)]\s?\d$/i;
/** What is counted in or left out: "incl. fees", "(net of offsets)", "excluding recallable". */
const ASIDE =
  /\b(?:incl(?:uding|uded)?|excl(?:uding|uded)?|inc|ex|net of|gross of|before|after)\b[^)\]]*/i;
const APART = /[/|()[\]:;]|\s[-\u2013\u2014]\s|\sor\s/i;

/** The other forms a heading is looked up in, each in the shared form. */
interface Forms {
  /** Without its footnotes and quiet words. */
  plain: readonly string[];
  /** The parts it is written in, when there are two or more. */
  parts: readonly string[];
  /** Without what it says is counted in or left out. */
  aside: string;
  /** Without the figure behind it. */
  unnumbered: string;
}
const known = new WeakMap<Heading, Forms>();

function formsOf(heading: Heading): Forms {
  const before = known.get(heading);
  if (before !== undefined) return before;
  const coreOf = (text: string): string => withoutQuiet(readHeading(text).core);
  const text = heading.text.replace(FOOTNOTE, ' ').trim();
  const own = [heading.core, ...(heading.or ?? [])].map(withoutQuiet);
  // A part that is a unit, a currency or a date says nothing of what the column is.
  const parts = APART.test(text) ? text.split(APART).map(coreOf) : [];
  const forms = {
    plain: [...(text === heading.text ? [] : [coreOf(text)]), ...own].filter((core) => core !== ''),
    parts: parts.filter((core) => core !== ''),
    aside: ASIDE.test(text) ? coreOf(text.replace(ASIDE, ' ')) : '',
    unnumbered: TRAILING.test(text) ? coreOf(text.slice(0, -1)) : '',
  };
  known.set(heading, forms);
  return forms;
}

/* ---- One thing said twice ---- */

const RANK: Readonly<Record<HeadingMatch['strength'], number>> = { strong: 0, weak: 1, near: 2 };

/** What each of some parts means, as sure as the loosest of them; empty when they mean two things. */
function saidTwice(parts: readonly string[], look: Look): readonly HeadingMatch[] {
  if (parts.length < 2) return [];
  const [first = [], ...others] = parts.map((core) => look(core) ?? []);
  return first.flatMap((match) => {
    let { strength } = match;
    for (const matches of others) {
      const same = matches.find(({ field }) => field === match.field);
      if (same === undefined) return [];
      if (RANK[same.strength] > RANK[strength]) strength = same.strength;
    }
    return [{ ...match, strength }];
  });
}

/* ---- One reading of a figure ---- */

interface Narrowing {
  field: string | null;
  sure: ReadonlySet<string>;
  check: ReadonlySet<string>;
}
/** Some written words, each in its shared form. */
const wordsIn = (words: string): string[] =>
  words.split(' ').flatMap((word) => (word === '' ? [] : wordsOf(word)));

interface Narrowings {
  of: ReadonlyMap<string, Narrowing>;
  /** For figures that are known and left out, however they are narrowed. */
  anyway: Narrowing;
  /** Every word of all of them: a heading with none is not narrowed. */
  words: ReadonlySet<string>;
}
let narrowings: Narrowings | undefined;
function allNarrowings(): Narrowings {
  if (narrowings !== undefined) return narrowings;
  const of = new Map<string, Narrowing>();
  const words = new Set(wordsIn(NARROWED_ANYWAY));
  const anyway = { field: null, sure: new Set(words), check: new Set<string>() };
  for (const [field, [first, second = '']] of Object.entries(NARROWED_BY)) {
    const [sure, check] = [wordsIn(first), wordsIn(second)];
    of.set(field, { field, sure: new Set(sure), check: new Set(check) });
    for (const word of [...sure, ...check]) words.add(word);
  }
  narrowings = { of, anyway, words };
  return narrowings;
}

/** Every way to take some of a list. */
function* some(from: readonly string[], count: number): Generator<string[]> {
  if (count === 0) yield [];
  for (const [at, first] of from.entries())
    if (count > 0 && at + count <= from.length)
      for (const more of some(from.slice(at + 1), count - 1)) yield [first, ...more];
}

/** A heading of more words is a sentence, and is not taken apart. */
const MOST_WORDS = 8;

/**
 * What a heading means without the words that only say which reading of a figure it is, taking
 * out as few of them as it needs: "Ending FMV" is a value, "Net total value" is worked out.
 */
function narrowed(core: string, fields: readonly string[], look: Look): readonly HeadingMatch[] {
  const { of, anyway, words: any } = allNarrowings();
  const words = core.split(' ');
  if (words.length < 2 || words.length > MOST_WORDS) return [];
  if (!words.some((word) => any.has(word))) return [];
  const ways = [...fields.flatMap((field) => of.get(field) ?? []), anyway].flatMap((way) => {
    const beside = words.filter((word) => way.sure.has(word) || way.check.has(word));
    return beside.length === 0 ? [] : [{ ...way, beside }];
  });
  for (let count = 1; count < words.length; count += 1) {
    const found: HeadingMatch[] = [];
    for (const { field, sure, beside } of ways)
      for (const out of some(beside, count)) {
        const rest = words.filter((word) => !out.includes(word)).join(' ');
        const match = look(rest)?.find((one) => one.field === field);
        const isSure = out.every((word) => sure.has(word));
        // "Deal multiple" is what was paid for the company, in turns of its EBITDA.
        if (match === undefined || (!isSure && rest === 'multiple')) continue;
        found.push({ ...match, strength: isSure ? match.strength : 'weak', pieced: true });
        break;
      }
    const read = found.filter(({ field }) => field !== null);
    if (found.length > 0) return read.length > 0 ? read : found;
  }
  return [];
}

/* ---- All of it ---- */

/** The same meanings as ones to check. What is left out stays left out. */
export const loosely = (matches: readonly HeadingMatch[]): readonly HeadingMatch[] =>
  matches.map((match) =>
    match.field === null ? match : { ...match, strength: 'weak', pieced: true },
  );

/** What a heading means by its parts, among some fields; empty when it means nothing known. */
export function byParts(
  heading: Heading,
  look: Look,
  fields: readonly string[],
): readonly HeadingMatch[] {
  const { plain, parts, aside } = formsOf(heading);
  const direct = plain.map(look).find((matches) => matches !== undefined);
  if (direct !== undefined) return direct;
  const twice = saidTwice(parts, look);
  if (twice.length > 0) return twice;
  for (const core of plain) {
    const found = narrowed(core, fields, look);
    if (found.length > 0) return found;
  }
  return aside === '' ? [] : loosely(look(aside) ?? narrowed(aside, fields, look));
}

/** What a heading means without the figure behind it: "Fair value 1". */
export function byNumber(heading: Heading, look: Look): readonly HeadingMatch[] {
  const { unnumbered } = formsOf(heading);
  return unnumbered === '' ? [] : loosely(look(unnumbered) ?? []);
}

/* ---- A slip of the pen ---- */

/** Whether one word is another with two letters beside each other swapped. */
function isSwap(word: string, other: string): boolean {
  const at = [...word].findIndex((letter, i) => letter !== other.charAt(i));
  return (
    word.length === other.length &&
    word.charAt(at) === other.charAt(at + 1) &&
    word.charAt(at + 1) === other.charAt(at) &&
    word.slice(at + 2) === other.slice(at + 2)
  );
}
/** Whether one word is another with a letter or two wrong. In a short word that makes another word. */
function isSlipOf(word: string, other: string | undefined): boolean {
  // "Realized" is no slip in "unrealized": the first letter is seldom the wrong one.
  if (other?.startsWith(word.charAt(0)) !== true) return false;
  const length = Math.min(word.length, other.length);
  const most = length >= 10 ? 2 : length >= 4 ? 1 : 0;
  return isSwap(word, other) || editDistance(word, other, most) <= most;
}
/** Whether a heading is one of the lists with a slip in it. Both in their shared form. */
export function isSlip(core: string, listed: string): boolean {
  const [words, others] = [core.split(' '), listed.split(' ')];
  // Two words run together, "Fairvalue", are one word fewer.
  if (words.length !== others.length) return editDistance(core, listed, 1) <= 1;
  const own = words.filter((word) => !others.includes(word));
  const left = others.filter((word) => !words.includes(word));
  return own.length === left.length && own.every((word, i) => isSlipOf(word, left[i]));
}
