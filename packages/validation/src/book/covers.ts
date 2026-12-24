import { datesAmong, headingKey, oneDay, piecesOf, timeAmong, wordsBeside } from './headings.js';
import type { Heading } from './headings.js';

/*
 * How long the amounts under a heading run (decision 0041, D7): a quarter, the year so far, a
 * year, or all since the start. The heading says it in words, "Quarter to date", or by the first
 * and the last day, "7/1/2026 to 9/30/2026".
 */

/** How long some amounts run: up to a quarter, longer but no year, a year, or all since the start. */
export type Length = 'month' | 'quarter' | 'part' | 'year' | 'start';

const SURE: readonly (readonly [Length, string])[] = [
  ['month', 'month to date|mtd|one month|one month ended|1 month|1 month ended|current month'],
  ['quarter', 'quarter to date|three months|three months ended|3 months|3 months ended|3m'],
  [
    'part',
    'year to date|fiscal year to date|fytd|six months|six months ended|6 months|6 months ended|6m|nine months|nine months ended|9 months|9 months ended|9m',
  ],
  [
    'year',
    'last twelve months|ltm ended|twelve months|twelve months ended|12 months|12 months ended|12m',
  ],
  [
    'start',
    'since inception|inception|inception to date|cumulative|cumulative to date|life to date|total to date|cumulative since inception',
  ],
];
/** Words that say it only beside a column of another length: "Quarter" can be the number of one. */
const LOOSE: readonly (readonly [Length, string])[] = [
  ['month', 'month|month ended'],
  ['quarter', 'quarter|quarter ended|current|period|period ended|reporting period'],
  ['part', 'half year|half year ended'],
  ['year', 'year|year ended|fiscal year|full year|annual'],
];
const byKey = (lists: readonly (readonly [Length, string])[]): ReadonlyMap<string, Length> =>
  new Map(
    lists.flatMap(([length, words]) =>
      words.split('|').map((one): [string, Length] => [headingKey(one), length]),
    ),
  );
const [SURELY, LOOSELY] = [byKey(SURE), byKey(LOOSE)];
/** The most words such a length runs to, beside the name of whose amounts they are. */
const LONGEST = 4;

export interface Covers {
  length: Length;
  isSure: boolean;
  /** Whose amounts they are, in the words that are left. */
  name: string;
  /** The first day, where the heading names it. */
  start: string | null;
  /** Said by nothing but the name of half a year: "H1 2026". */
  isHalf?: true;
}

/** How many months run from one day to another, whether the first is counted or the day before it. */
function monthsBetween(start: string, end: string): number {
  const [y1 = 0, m1 = 0, d1 = 0] = start.split('-').map(Number);
  const [y2 = 0, m2 = 0] = end.split('-').map(Number);
  return (y2 - y1) * 12 + m2 - m1 + (d1 === 1 ? 1 : 0);
}
const lengthOf = (months: number): Length =>
  months <= 1
    ? 'month'
    : months <= 3
      ? 'quarter'
      : months < 12
        ? 'part'
        : months === 12
          ? 'year'
          : 'start';

/** What is left of "Inception to 9/30/2026" once the date is taken out. */
const LEADS_TO_DAY = /^(?:to|through|thru|until|till)$/i;
/** What a date can have before it that says how long the amounts run: "Quarter ended June 30, 2026". */
const ENDED = /^(?:for )?(?:the )?((?:quarter|month|half|year|period) (?:ended|ending|end))\b/i;

const SMALL = /^(?:for|the|of|in|at|from|amounts?)$/i;
/** Which of the figures of one time these are: what was, what was planned, or those of a year before. */
const WHOSE =
  /\b(?:actuals?|budget|bud|plan|forecast|fcst|var(?:iance)?|(?:prior|previous|last) year|py|ly|(?:this|last|prior|previous)(?= month))\b/gi;
/** "H1 2026" and "1H26": half a year, by its name alone. */
const HALF = /^(?:h[12]|[12]h|hy[12])(?![a-z])/i;

interface Apart {
  /** The words without any date. */
  words: string[];
  /** What stands before the date as a part of it. */
  ended: string;
  /** The date names half a year. */
  isHalf: boolean;
}

/** The words of a heading outside its brackets, or inside them, without its dates. */
function apart(heading: Heading, inside: boolean): Apart {
  const own = piecesOf(heading.text).filter((piece) => piece.inside === inside);
  const words = inside
    ? own.map(({ word }) => word)
    : wordsBeside({ ...heading, period: null, yearless: null }).split(' ');
  const rest = [...(timeAmong(words)?.rest ?? words)];
  let [ended, isHalf] = ['', false];
  for (const { at, length, text } of datesAmong(rest).reverse()) {
    if (HALF.test(text)) isHalf = true;
    rest.splice(at, length);
    if (LEADS_TO_DAY.test(rest[at - 1] ?? '')) rest.splice(at - 1, 1);
    ended = ENDED.exec(text)?.[1] ?? ended;
  }
  return { words: rest.filter((word) => /[\p{L}\d]/u.test(word)), ended, isHalf };
}

/** What a heading says of how long the amounts under it run; null when it says nothing. */
export function coversOf(heading: Heading): Covers | null {
  const { words, ended, isHalf } = apart(heading, false);
  const time = timeAmong(piecesOf(heading.text).map(({ word }) => word));
  const [start, end] = [time?.start ?? null, time === null ? null : oneDay(time.last.parts)];
  const said = (length: Length, isSure: boolean, left: readonly string[] = []): Covers => {
    const name = left.every((word) => SMALL.test(word)) ? '' : left.join(' ');
    return { length, isSure, name, start };
  };
  const whole = headingKey(words.join(' '));
  const [sure, loose] = [SURELY.get(whole), LOOSELY.get(whole)];
  if (sure === 'start') return said(sure, true);
  // The days say it best: "Reporting period (1/1/2026 - 9/30/2026)" is no quarter.
  if (start !== null && end !== null && [words.length === 0, sure, loose].some((is) => is))
    return said(lengthOf(monthsBetween(start, end)), true);
  if (sure !== undefined) return said(sure, true);
  // "Sample Beach Fund of Funds I (QTD)"
  const inside = SURELY.get(headingKey(apart(heading, true).words.join(' ')));
  if (inside !== undefined) return said(inside, true, words);
  if (ended !== '') {
    // "Half year ended June 30, 2026"
    const all = LOOSELY.get(headingKey(`${words.join(' ')} ${ended}`));
    const own = all ?? LOOSELY.get(headingKey(ended));
    if (own !== undefined) return said(own, true, all === undefined ? words : []);
  }
  if (loose !== undefined) return said(loose, false);
  if (isHalf) return { ...said('part', true, words), isHalf };
  // "Month actual" beside "YTD actual": whose figures they are says nothing of how long they run.
  if (LOOSELY.get(headingKey(words.join(' ').replace(WHOSE, ' '))) === 'month')
    return said('month', true);
  for (let cut = Math.min(LONGEST, words.length - 1); cut > 0; cut -= 1)
    for (const [own, rest] of [
      [words.slice(-cut), words.slice(0, -cut)],
      [words.slice(0, cut), words.slice(cut)],
    ] as const) {
      const length = SURELY.get(headingKey(own.join(' ')));
      if (length !== undefined) return said(length, true, rest);
    }
  return null;
}
