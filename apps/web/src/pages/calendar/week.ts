import { addDays, daysBetween } from '@pb/calc';
import type { CalendarEntry, Person } from '@pb/contracts';
import { weekdayOf } from '@pb/workflows';
import { formatDate } from '../../lib/format.js';
import { GONE } from './words.js';

/*
 * The week of the team (decision 0041 D50): a row for each person and a column for each day. What
 * is for the whole team, and what is due with nobody named, stands in a row of its own above them.
 * Something over several days, and time away, is a bar across its days; bars that meet lie under
 * each other. Pure.
 */

export const DAYS_IN_WEEK = 7;

/** The Monday of the week a day is in. */
export const mondayOf = (day: string): string => addDays(day, -((weekdayOf(day) + 6) % 7));

export const daysFrom = (monday: string): string[] =>
  Array.from({ length: DAYS_IN_WEEK }, (_, day) => addDays(monday, day));

/** "Mar 9 to Mar 15, 2026", or with both years when the week has a day of each. */
export function weekWords(monday: string): string {
  const [from, to] = [monday, addDays(monday, DAYS_IN_WEEK - 1)];
  const first = formatDate(from);
  return `${from.slice(0, 4) === to.slice(0, 4) ? first.replace(/, \d{4}$/, '') : first} to ${formatDate(to)}`;
}

const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
export const weekdayName = (day: string): string => WEEKDAYS[weekdayOf(day)] ?? '';

/** Something over several days, as far as it is in the week. */
export interface Bar {
  entry: CalendarEntry;
  /** The column it begins in, 0 for Monday, and how many it takes. */
  from: number;
  span: number;
  /** It began before this week, or goes on after it. */
  before: boolean;
  after: boolean;
}

export interface WeekRow {
  /** Null for the row of the whole team and of what is due with nobody named. */
  person: Person | null;
  /** The bars, line under line; no two of a line meet, and each line is in the order of its days. */
  lanes: Bar[][];
  /** What is on one day, by its column. */
  days: CalendarEntry[][];
}

/** Whether an entry is a bar: it takes more than a day, or somebody is away for all of one. */
const isBar = ({ what, until, startsAt }: CalendarEntry): boolean =>
  until !== null || (what === 'away' && startsAt === null);

function rowOf(person: Person | null, entries: readonly CalendarEntry[], monday: string): WeekRow {
  const bars: Bar[] = [];
  const days: CalendarEntry[][] = Array.from({ length: DAYS_IN_WEEK }, () => []);
  for (const entry of entries) {
    const from = daysBetween(monday, entry.on);
    const to = daysBetween(monday, entry.until ?? entry.on);
    if (to < 0 || from >= DAYS_IN_WEEK) continue;
    if (!isBar(entry)) {
      days[from]?.push(entry);
      continue;
    }
    const [first, last] = [Math.max(0, from), Math.min(DAYS_IN_WEEK - 1, to)];
    bars.push({
      entry,
      from: first,
      span: last - first + 1,
      before: from < 0,
      after: to >= DAYS_IN_WEEK,
    });
  }
  const lanes: Bar[][] = [];
  for (const bar of bars.sort((a, b) => a.from - b.from || b.span - a.span)) {
    const lane = lanes.find((line) => {
      const last = line.at(-1);
      return last !== undefined && last.from + last.span <= bar.from;
    });
    if (lane === undefined) lanes.push([bar]);
    else lane.push(bar);
  }
  return { person, lanes, days };
}

/**
 * The rows of a week: the team's own first, then the reader, then everybody else in the order they
 * come. An entry stands in the row of each person it is for. Of one person there is that row alone.
 */
export function weekRows(
  entries: readonly CalendarEntry[],
  monday: string,
  team: readonly Person[],
  me: string | null,
  only: string | null = null,
): WeekRow[] {
  const known = new Set(team.map(({ id }) => id));
  const inWeek = entries.filter(
    ({ on, until }) => on <= addDays(monday, DAYS_IN_WEEK - 1) && (until ?? on) >= monday,
  );
  const gone = [...new Set(inWeek.flatMap((entry) => entry.people))]
    .filter((id) => !known.has(id))
    .map((id) => ({ id, name: GONE }));
  const mine = team.filter(({ id }) => id === me);
  const others = team.filter(({ id }) => id !== me);
  const people = [...mine, ...others, ...gone].filter(({ id }) => only === null || id === only);
  return [
    rowOf(
      null,
      inWeek.filter((entry) => entry.people.length === 0),
      monday,
    ),
    ...people.map((person) =>
      rowOf(
        person,
        inWeek.filter((entry) => entry.people.includes(person.id)),
        monday,
      ),
    ),
  ];
}
