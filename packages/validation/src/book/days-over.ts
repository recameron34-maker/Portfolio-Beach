import { dateWords } from '@pb/calc';
import type { BookFinding } from '@pb/contracts';
import { cellReference } from '@pb/xlsx';
import { coversOf } from './covers.js';
import { DATED_KINDS, isOfAYear, isOnlyDay, whyNotOnRecord } from './figures.js';
import { PART_OF_A_YEAR } from './heading-words.js';
import { onlyDay, readHeading } from './headings.js';
import type { Heading } from './headings.js';
import { fieldOfLabel } from './labels.js';
import type { LineOver } from './line-over.js';
import { say, spans } from './say.js';
import { DAY_OF } from './sections.js';
import type { Place } from './table.js';
import { dayNamed } from './times.js';
import { dayInYear } from './values.js';

/*
 * The day of rows with a figure each (decision 0041, D7), where a line over them says it: "For
 * the quarter ended September 30, 2026" right over an account, or a block of figures for each
 * date. The dates can stand over the names of several investments, or a name over its dates.
 */

/** The day some rows with a figure each are of. */
export interface DayOfRows {
  /** The day; null for one that has no year, or could be two. */
  day: string | null;
  /** The words that say it. */
  text: string;
  at: Place;
  /** It is the end of a year, or of the last twelve months. */
  ofAYear: boolean;
  /** The first day of the time that ends with it. */
  start: string | null;
}

/** A line that says a day and nothing else, with the year or the part of one it gives. */
export interface DayLine extends DayOfRows {
  isYear: boolean;
  yearless: string | null;
}

/** Whether a label is for the day of the figures: "As of", "Quarter ended", and not "Vintage". */
function isOfDay(label: string, value: string): boolean {
  const heading = readHeading(label);
  if (isOnlyDay(readHeading(`${label} ${value}`))) return true;
  return DATED_KINDS.some((kind) => fieldOfLabel(kind, heading, value)?.key === DAY_OF[kind]);
}

/** Whether a heading says when, and nothing of what: "Q3 2026", "Three months ended June 30, 2026". */
function saysOnlyWhen(heading: Heading): boolean {
  const covers = coversOf(heading);
  return isOnlyDay(heading) || (covers?.isSure === true && covers.name === '');
}

/** The day that a line alone over some rows gives them; null when it says more, or something else. */
export function dayAlone({ whole, label }: LineOver, at: Place): DayLine | null {
  if (label !== null && !isOfDay(label, whole)) return null;
  const heading = readHeading(whole);
  const why = whyNotOnRecord(heading);
  if (why !== null && why !== PART_OF_A_YEAR) return null;
  const covers = coversOf(heading);
  const said = { text: whole, at, ofAYear: isOfAYear(whole), start: covers?.start ?? null };
  const day = dayNamed(heading, covers);
  if (day !== null)
    return saysOnlyWhen(heading)
      ? { ...said, day, isYear: heading.isYear, yearless: day.slice(5) }
      : null;
  // One without a year, or with two readings: a person is asked for it like for any other.
  const only = heading.period === null ? onlyDay(whole) : null;
  return only === null ? null : { ...said, day: null, isYear: false, yearless: only.yearless };
}

/** The day that stands beside a name over some rows: "Example Growth Partners III (June 30, 2026)". */
export const dayBesideName = ({ day }: LineOver, at: Place): DayOfRows | null =>
  day === null ? null : { day: day.iso, text: day.words, at, ofAYear: false, start: null };

const wordsOf = ({ day, text }: DayOfRows): string => (day === null ? `"${text}"` : dateWords(day));

/** The day beside a name over rows whose figures each have a date of their own. */
export const dayNotRead = (day: DayOfRows): BookFinding =>
  say(
    'day_over',
    'note',
    `The heading in ${cellReference(day.at)} also says ${wordsOf(day)}. That is not read: each figure has a date of its own.`,
    null,
    cellReference(day.at),
  );

/** A row of the sheet, as far as its day goes. */
export interface RowOfDays {
  row: number;
  /** It gives a figure, names whose the ones under it are, or neither. */
  is: 'line' | 'name' | 'other';
  /** The name, the same wherever it comes again. */
  name?: string;
  day: DayLine | DayOfRows | null;
}

export interface DaysOver {
  /** The day of each row that has one. */
  days: ReadonlyMap<number, DayOfRows>;
  /** The rows that say a day and nothing else, and have a figure under them. */
  lines: ReadonlySet<number>;
  findings: readonly BookFinding[];
}

/**
 * Whether days stand over the names of the investments, and not under them: a name with none of
 * its own comes right after a day, or comes again under the next one.
 */
export function areOverNames(rows: readonly RowOfDays[]): boolean {
  const before = new Map<string, DayOfRows | null>();
  let over: DayOfRows | null = null;
  let isFirst = false;
  let last: { name: string; isFirst: boolean } | null = null;
  for (const { is, day, name = '' } of rows) {
    if (is === 'other' && day !== null) {
      [over, isFirst, last] = [day, true, null];
      continue;
    }
    if (is === 'name') last = day === null ? { name, isFirst } : null;
    if (is !== 'line') continue;
    isFirst = false;
    if (last === null) continue;
    const isAgain = before.has(last.name) && before.get(last.name) !== over;
    if (over !== null && (last.isFirst || isAgain)) return true;
    before.set(last.name, over);
    last = null;
  }
  return false;
}

/** The days over some rows, "Q3" with the year that stands over it, and the rows of those years. */
function inTheirYear(all: readonly RowOfDays[]): { rows: RowOfDays[]; years: Set<number> } {
  const years = new Set<number>();
  let over: { row: number; year: number } | null = null;
  let isLast = false;
  const rows = all.map((one): RowOfDays => {
    const { day, is, row } = one;
    // A year with figures of its own is no year of the quarters behind it.
    if (is === 'line' && isLast) over = null;
    if (is === 'line') isLast = false;
    if (is !== 'other' || day === null || !('isYear' in day)) return one;
    isLast = day.isYear;
    if (day.isYear) over = { row, year: Number(day.day?.slice(0, 4)) };
    if (day.day !== null || day.yearless === null || over === null) return one;
    years.add(over.row);
    return { ...one, day: { ...day, day: dayInYear(day.yearless, over.year) } };
  });
  return { rows, years };
}

/** The last of some days; where one has no year, the one that stands last. */
const lastOf = (days: readonly DayOfRows[]): DayOfRows | undefined =>
  days.reduce<DayOfRows | undefined>((last, one) => {
    if (last === undefined || last.day === null || one.day === null) return one;
    return one.day >= last.day ? one : last;
  }, undefined);

function noDayOver(rows: readonly number[], last: DayOfRows): BookFinding {
  const [first = 0] = rows;
  const [stand, are] = rows.length === 1 ? ['stands', 'is'] : ['stand', 'are'];
  const which = `${rows.length === 1 ? 'Row' : 'Rows'} ${spans(rows.map((row) => row + 1))}`;
  return say(
    'day_over',
    'note',
    `${which} ${stand} under none of the dates over the rows, and ${are} read as of the last of them, ${wordsOf(last)}.`,
    null,
    cellReference({ row: first, column: last.at.column }),
  );
}

/**
 * Gives each row with a figure the day that stands over it. What stands under none of them is of
 * the day in a title of the sheet.
 */
export function daysOver(
  all: readonly RowOfDays[],
  { isOuter, title }: { isOuter: boolean; title: DayOfRows | null },
): DaysOver {
  const { rows, years } = inTheirYear(all);
  const groups: RowOfDays[][] = [[]];
  for (const one of rows) {
    if (one.is === 'name' && !isOuter) groups.push([]);
    groups.at(-1)?.push(one);
  }
  const found = groups.map((group) => {
    let over: DayOfRows | null = null;
    let own: DayOfRows | null = null;
    const under = group.map((one): DayOfRows | null => {
      if (one.is === 'name') own = one.day;
      else if (one.day !== null) [over, own] = [one.day, null];
      return own ?? over;
    });
    // A date with nothing under it, such as the one a page was signed on, is no day of the figures.
    const used = new Set(under.filter((day, i) => day !== null && group[i]?.is === 'line'));
    return { group, under, used, last: lastOf([...used].filter((day) => day !== null)) };
  });
  const days = new Map<number, DayOfRows>();
  const lines = new Set(years);
  const findings: BookFinding[] = [];
  // One that only a title gives is said of the whole sheet.
  if (found.every(({ last }) => last === undefined)) return { days, lines, findings };
  for (const { group, under, used, last } of found) {
    const rest = title ?? last;
    if (rest === undefined) continue;
    const bare = group.filter((one, i) => one.is === 'line' && under[i] === null);
    const isOpen = title === null && new Set([...used].map((day) => day && wordsOf(day))).size > 1;
    if (bare.length > 0 && isOpen)
      findings.push(
        noDayOver(
          bare.map(({ row }) => row),
          rest,
        ),
      );
    group.forEach(({ row, is, day }, i) => {
      const here = under[i] ?? null;
      const isUsed = here !== null && used.has(here);
      days.set(row, isUsed ? here : rest);
      if (is === 'other' && day !== null && isUsed) lines.add(row);
    });
  }
  return { days, lines, findings };
}
