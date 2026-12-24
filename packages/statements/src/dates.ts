import { MONTH_NAMES } from '@pb/ai';
import {
  addDays,
  addMonths,
  dateWords,
  daysInMonth,
  formatIso,
  isCalendarDate,
  parseIso,
} from '@pb/calc';
import type { IsoDate } from '@pb/calc';
import { withPlainQuotes } from './words.js';

/*
 * Printed dates and periods. A paper writes "June 30, 2026", "30-Jun-26", "6/30/2026", "Q2 2026"
 * or "for the three months ended June 30, 2026"; each is found with where it stands, so it can be
 * taken out of a label and quoted. "07/10/2026" is two dates until the paper shows which way round
 * it writes them: both are kept and neither is guessed.
 */

export interface FoundDate {
  iso: IsoDate;
  from: number;
  end: number;
  /** A day was printed. A month, a quarter or a year alone stands for its last day. */
  exact: boolean;
  /** The other date the same print can mean, when nothing on the paper settles it. */
  other: IsoDate | null;
  /** The first day of what was named, when it names a stretch of time ("Q2 2026"). */
  start: IsoDate | null;
}

export type DayOrder = 'month_first' | 'day_first';

export interface FoundPeriod {
  start: IsoDate | null;
  end: IsoDate;
  /** Its last day was printed, or its first month and its last one were. */
  exact: boolean;
  other: IsoDate | null;
  /** Where the words of it stand in the text. */
  from: number;
  to: number;
  /** Where its first day stands, when that is printed. */
  first: Place | null;
}
interface Place {
  from: number;
  end: number;
}

/** The number of the month a word names, or null: "June", "Jun", "Sept". */
function monthOf(word: string): number | null {
  const small = word.toLowerCase();
  if (small.length < 3) return null;
  const at = MONTH_NAMES.findIndex((name) => {
    const full = name.toLowerCase();
    return (
      full === small || full.slice(0, 3) === small || (small === 'sept' && full === 'september')
    );
  });
  return at === -1 ? null : at + 1;
}

export const isMonthName = (word: string): boolean => monthOf(word) !== null;

/** The first month a text names, with a day or without one: "ends June 30", "30 June", "6/30". */
export function monthIn(text: string): number | null {
  for (const [word, first, second] of text.matchAll(
    /\b[A-Z][A-Za-z]{2,8}\b|\b(\d{1,2})\/(\d{1,2})\b/g,
  )) {
    const month = first === undefined ? monthOf(word) : Number(Number(first) > 12 ? second : first);
    if (month !== null) return month;
  }
  return null;
}

/** "26" is 2026 and "98" is 1998: no paper read here is older than the eighties. */
function yearOf(text: string): number {
  const year = Number(text);
  if (text.length > 2) return year;
  return year < 80 ? 2000 + year : 1900 + year;
}

function dayOf(year: number, month: number, day: number): IsoDate | null {
  if (month < 1 || month > 12 || day < 1 || day > 31 || year < 1900 || year > 2200) return null;
  const iso = `${String(year)}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
  return isCalendarDate(iso) ? iso : null;
}

/** The last day of a month, or null for a month or a year that is none here. */
export const lastDayOf = (year: number, month: number): IsoDate | null =>
  dayOf(year, month, 1) === null ? null : endOfMonth(year, month);
const endOfMonth = (year: number, month: number): IsoDate =>
  formatIso({ year, month, day: daysInMonth(year, month) });

export const isMonthEnd = (iso: IsoDate): boolean => parseIso(addDays(iso, 1)).day === 1;

/** A stretch of months ending with the one given: its last day, and its first. */
function stretch(year: number, month: number, months: number): Pick<FoundDate, 'iso' | 'start'> {
  const iso = endOfMonth(year, month);
  return { iso, start: startOf(iso, months) };
}

/** The first day of a stretch of whole months that ends on a day. */
export function startOf(end: IsoDate, months: number): IsoDate {
  const { year, month } = parseIso(end);
  return addMonths(formatIso({ year, month, day: 1 }), 1 - months);
}

type Read = Pick<FoundDate, 'iso' | 'exact' | 'other' | 'start'>;
const day = (iso: IsoDate | null, other: IsoDate | null = null): Read | null =>
  iso === null ? null : { iso, exact: true, other: other === iso ? null : other, start: null };
const about = (read: Pick<FoundDate, 'iso' | 'start'>): Read => ({
  ...read,
  exact: false,
  other: null,
});

const QUARTER_WORDS = ['first', 'second', 'third', 'fourth'];

/** Every way a date is written, the fullest first: what one pattern has taken, the next leaves alone. */
const WAYS: readonly {
  pattern: RegExp;
  read: (part: (index: number) => string, order: DayOrder | null) => Read | null;
}[] = [
  {
    pattern: /(?<![\d./-])(\d{4})([-/.])(\d{1,2})\2(\d{1,2})(?![\d./-]*\d)/g,
    read: (part) => day(dayOf(yearOf(part(1)), Number(part(3)), Number(part(4)))),
  },
  {
    pattern: /\b([A-Za-z]{3,9})\.?\s{0,2}(\d{1,2})(?:st|nd|rd|th)?,?\s{0,2}(\d{4})\b/g,
    read: (part) => day(dayOf(yearOf(part(3)), monthOf(part(1)) ?? 0, Number(part(2)))),
  },
  {
    pattern: /\b([A-Za-z]{3,9})[-/](\d{1,2})[-/](\d{4}|\d{2})\b/g,
    read: (part) => day(dayOf(yearOf(part(3)), monthOf(part(1)) ?? 0, Number(part(2)))),
  },
  {
    pattern:
      /\b(\d{1,2})(?:st|nd|rd|th)?[-\s./]{1,2}([A-Za-z]{3,9})\.?,?[-\s./]{1,2}(\d{4}|\d{2})\b/g,
    read: (part) => day(dayOf(yearOf(part(3)), monthOf(part(2)) ?? 0, Number(part(1)))),
  },
  {
    pattern: /(?<![\d./-])(\d{1,2})([./-])(\d{1,2})\2(\d{4}|\d{2})(?![\d./-]*\d)/g,
    read: (part, order) => {
      const [first, second] = [Number(part(1)), Number(part(3))];
      const year = yearOf(part(4));
      const monthFirst = dayOf(year, first, second);
      const dayFirst = dayOf(year, second, first);
      if (part(2) === '.' || order === 'day_first') return day(dayFirst ?? monthFirst);
      if (order === 'month_first') return day(monthFirst ?? dayFirst);
      return monthFirst === null ? day(dayFirst) : day(monthFirst, dayFirst);
    },
  },
  {
    pattern: /\b(?:Q|quarter )([1-4])(?:,? (?=\d{4}\b)|[\s'/-]{0,3})(?:FY|CY)?\s?(\d{4}|\d{2})\b/gi,
    read: (part) => about(stretch(yearOf(part(2)), Number(part(1)) * 3, 3)),
  },
  {
    pattern: /\b([1-4])Q[\s'/-]{0,3}(?:FY|CY)?\s?(\d{4}|\d{2})\b/gi,
    read: (part) => about(stretch(yearOf(part(2)), Number(part(1)) * 3, 3)),
  },
  {
    pattern: /\b(\d{4})[\s/-]{0,3}Q([1-4])\b/gi,
    read: (part) => about(stretch(yearOf(part(1)), Number(part(2)) * 3, 3)),
  },
  {
    pattern: /\b(first|second|third|fourth|1st|2nd|3rd|4th) quarter,?(?: of)? (\d{4})\b/gi,
    read: (part) => {
      const word = part(1).toLowerCase();
      const quarter = /^\d/.test(word) ? Number(word[0]) : QUARTER_WORDS.indexOf(word) + 1;
      return about(stretch(yearOf(part(2)), quarter * 3, 3));
    },
  },
  {
    pattern: /\b(?:HY?([12])|([12])H)[\s'/-]{0,3}(?:FY|CY)?\s?(\d{4}|\d{2})\b/gi,
    read: (part) => about(stretch(yearOf(part(3)), Number(part(1) || part(2)) * 6, 6)),
  },
  {
    pattern: /\b(?:(first|1st)|second|2nd) half,?(?: of)? (\d{4})\b/gi,
    read: (part) => about(stretch(yearOf(part(2)), part(1) === '' ? 12 : 6, 6)),
  },
  {
    // "9M 2026": the months since the year began. "$9M" is money.
    pattern: /(?<![$\u20ac\u00a3\d.,])\b([369]|12)M[\s'/-]{0,3}(?:FY|CY)?\s?(\d{4}|\d{2})\b/g,
    read: (part) => about(stretch(yearOf(part(2)), Number(part(1)), Number(part(1)))),
  },
  {
    pattern: /\bFY[\s']{0,2}(\d{4}|\d{2})\b/gi,
    read: (part) => about(stretch(yearOf(part(1)), 12, 12)),
  },
  {
    pattern: /\b([A-Za-z]{3,9})\.?,? (\d{4})\b/g,
    read: (part) => {
      const month = monthOf(part(1));
      return month === null ? null : about(stretch(yearOf(part(2)), month, 1));
    },
  },
  {
    pattern: /\b([A-Za-z]{3,9})\.?(?: ?'|-)(\d{4}|\d{2})\b/g,
    read: (part) => {
      const month = monthOf(part(1));
      return month === null ? null : about(stretch(yearOf(part(2)), month, 1));
    },
  },
];

/** Every date in a text, in the order they stand. */
export function datesIn(printed: string, order: DayOrder | null): FoundDate[] {
  if (!/\d/.test(printed)) return [];
  const text = withPlainQuotes(printed);
  const found: FoundDate[] = [];
  // A day no calendar has ("31 February 2026") is taken too, so no looser reading picks its rest up.
  const taken: { from: number; end: number }[] = [];
  for (const { pattern, read } of WAYS) {
    for (const match of text.matchAll(pattern)) {
      const from = match.index;
      const end = from + match[0].length;
      if (taken.some((other) => from < other.end && end > other.from)) continue;
      const date = read((index) => match[index] ?? '', order);
      if (date !== null) found.push({ ...date, from, end });
      if (date !== null || match.some((part) => part !== match[0] && monthOf(part ?? '') !== null))
        taken.push({ from, end });
    }
  }
  return found.sort((a, b) => a.from - b.from);
}

/** Which way round a paper writes 6/30/2026, when one of its dates can be read only one way. */
export function dayOrderOf(texts: readonly string[]): DayOrder | null {
  let monthFirst = false;
  let dayFirst = false;
  for (const text of texts) {
    for (const match of text.matchAll(
      /(?<![\d./-])(\d{1,2})([/-])(\d{1,2})\2(?:\d{4}|\d{2})(?!\d)/g,
    )) {
      const [first, second] = [Number(match[1]), Number(match[3])];
      if (first > 12 && second <= 12) dayFirst = true;
      if (second > 12 && first <= 12) monthFirst = true;
    }
  }
  if (monthFirst === dayFirst) return null;
  return monthFirst ? 'month_first' : 'day_first';
}

const COUNTS: Readonly<Record<string, number>> = {
  one: 1,
  three: 3,
  six: 6,
  nine: 9,
  twelve: 12,
};
const STRETCH =
  /\b(?:(quarter|year|half[- ]year|month)|(one|three|six|nine|twelve|1|3|6|9|12)[- ]months?)[- ](?:period )?(?:ended|ending|to(?![- ]date))\b/i;
/** Before "Sep-26" and "Q3 2026", where they are the end of a time and not the whole of it: "YTD", "As of", "Inception to". */
const ONLY_ITS_END =
  /\b(?:as (?:of|at)|(?:to|through|thru|until|till)(?:[- ]date)?|[yqmi]td|[lt]tm|months|since inception)[\s:(-]*$/i;
/** "QE June 30, 2026", "Q/E 06/30/2026". */
const QUARTER_END = /\bq\/?e[\s:]*$/i;
const JOINED = /^[\s)]*(?:to|through|thru|until|till|[-\u2010-\u2014])[\s(]*$/i;
const MONTH_DAY =
  /\b((?:([A-Za-z]{3,9})\.? (\d{1,2})|(\d{1,2}) ([A-Za-z]{3,9}))(?:st|nd|rd|th)?),? ?(?:to|through|thru|until|[-\u2010-\u2014]) ?$/i;

/** "July - " before "September 2026". */
const MONTH_TO = /\b([A-Za-z]{3,9})\.? ?(?:to|through|thru|until|[-\u2010-\u2014]) ?$/i;

/** "Apr-26": one month named without a day. */
export const isMonth = ({
  exact,
  start,
  iso,
}: Pick<FoundDate, 'exact' | 'start' | 'iso'>): boolean =>
  !exact && start !== null && addMonths(start, 1) > iso;

/** The period a text names: "for the quarter ended June 30, 2026", "April 1 to June 30, 2026", "as of June 30, 2026". */
export function periodIn(text: string, order: DayOrder | null): FoundPeriod | null {
  const dates = datesIn(text, order);
  const last = dates[dates.length - 1];
  if (last === undefined) return null;
  const { iso: end, exact, other } = last;
  const before = dates[dates.length - 2];
  // "June 30, 2026 (Q2 2026)" says one time in two ways, and the day says it best.
  if (before?.iso === end && before.exact && !exact) {
    const days = periodIn(text.slice(0, last.from), order);
    if (days !== null) return { ...days, start: days.start ?? last.start };
  }
  if (before !== undefined && JOINED.test(text.slice(before.end, last.from)) && before.iso < end) {
    const start = before.start ?? before.iso;
    const whole = exact || (isMonth(before) && isMonth(last));
    const first = whole ? { from: before.from, end: before.end } : null;
    return { start, end, exact: whole, other, from: before.from, to: last.end, first };
  }
  const dayOnly = MONTH_DAY.exec(text.slice(0, last.from));
  if (dayOnly !== null) {
    const month = monthOf(dayOnly[2] ?? dayOnly[5] ?? '');
    const date = Number(dayOnly[3] ?? dayOnly[4]);
    const { year } = parseIso(end);
    const same = month === null ? null : dayOf(year, month, date);
    const start = same !== null && same > end ? addMonths(same, -12) : same;
    const from = dayOnly.index;
    const first = { from, end: from + (dayOnly[1]?.length ?? 0) };
    if (start !== null) return { start, end, exact, other, from, to: last.end, first };
  }
  const monthOnly = isMonth(last) ? MONTH_TO.exec(text.slice(0, last.from)) : null;
  const opening = monthOf(monthOnly?.[1] ?? '');
  if (monthOnly !== null && opening !== null) {
    const { year, month } = parseIso(end);
    const start = formatIso({ year: opening > month ? year - 1 : year, month: opening, day: 1 });
    const from = monthOnly.index;
    const first = { from, end: from + (monthOnly[1]?.length ?? 0) };
    return { start, end, exact: true, other, from, to: last.end, first };
  }
  const named = STRETCH.exec(text.slice(0, last.from));
  if (named !== null) {
    const word = named[1]?.toLowerCase();
    const count = named[2]?.toLowerCase() ?? '';
    const months =
      word === 'quarter'
        ? 3
        : word === 'year'
          ? 12
          : word === 'month'
            ? 1
            : word !== undefined
              ? 6
              : (COUNTS[count] ?? Number(count));
    const from = named.index;
    return { start: startOf(end, months), end, exact, other, from, to: last.end, first: null };
  }
  const lead = text.slice(0, last.from);
  const quarter = QUARTER_END.test(lead) ? startOf(end, 3) : null;
  const whole = ONLY_ITS_END.test(lead) ? null : last.start;
  const start = whole ?? (before?.iso === end ? before.start : null) ?? quarter;
  return { start, end, exact, other, from: last.from, to: last.end, first: null };
}

/** A text with its dates taken out, for the words of a label alone. */
export function withoutDates(text: string, dates: readonly Place[]): string {
  let out = '';
  let at = 0;
  for (const date of dates) {
    out += `${text.slice(at, date.from)} `;
    at = date.end;
  }
  return out + text.slice(at);
}

/** The dates of a text as places to take out: "April 1 to June 30, 2026" is one of them. */
export function placesOf(dates: readonly FoundDate[], period: FoundPeriod | null): Place[] {
  if (period?.first === null || period === null) return [...dates];
  const whole = { from: period.first.from, end: period.to };
  return [
    ...dates.filter(({ from }) => from < whole.from),
    whole,
    ...dates.filter(({ from }) => from >= whole.end),
  ];
}

/** The day before one: what an opening balance stands at when the period starts on the day given. */
export const dayBefore = (iso: IsoDate): IsoDate => addDays(iso, -1);

/** 7/6/2026 is a day in July or in June, and the paper does not settle which. */
export const readBothWays = (one: string, other: string): string =>
  `The date can be read as ${dateWords(one)} or ${dateWords(other)}.`;
