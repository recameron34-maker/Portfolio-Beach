import { addDays } from '@pb/calc';
import { uuid } from '@pb/contracts';
import type { CalendarEntry, CalendarKind, Person } from '@pb/contracts';
import { weekdayOf } from '@pb/workflows';
import { formatDate, joinList } from '../../lib/format.js';
import { parseCalendarSearch } from './calendar.js';
import type { CalendarSearch, Day } from './calendar.js';
import { noteOf } from './words.js';

/*
 * What the team schedule shows of the months it was given: whose days, of which kinds, and under
 * which day each thing stands (decision 0041 D32). Pure.
 */

/** Whose days are shown: one's own, one person's by id, or everybody's when it is left out. */
export interface ScheduleSearch extends CalendarSearch {
  who?: string;
}
export const MINE = 'mine';

export function parseScheduleSearch(search: Record<string, unknown>): ScheduleSearch {
  const who = search.who === MINE ? MINE : uuid.safeParse(search.who).data;
  return { ...parseCalendarSearch(search), ...(who === undefined ? {} : { who }) };
}

/**
 * The days of one person, or everybody's: what names them, and what the whole team is at. What is
 * due with nobody named is nobody's own.
 */
export const ofPerson = (
  entries: readonly CalendarEntry[],
  person: string | null,
): CalendarEntry[] =>
  entries.filter(
    ({ people, wholeTeam }) => person === null || wholeTeam || people.includes(person),
  );

/** The kinds that were chosen, or all of them when none was. */
export const ofKinds = (
  entries: readonly CalendarEntry[],
  kinds: readonly CalendarKind[],
): CalendarEntry[] => entries.filter(({ kind }) => kinds.length === 0 || kinds.includes(kind));

const lastDay = ({ on, until }: CalendarEntry): string => until ?? on;
const laterOf = (a: string, b: string): string => (a > b ? a : b);

/** For the month: everything on each day, something over several days on every one of them. */
export function onEachDay(
  entries: readonly CalendarEntry[],
  { from, to }: { from: string; to: string },
): Map<string, CalendarEntry[]> {
  const days = new Map<string, CalendarEntry[]>();
  for (const entry of entries)
    for (
      let day = laterOf(entry.on, from);
      day <= to && day <= lastDay(entry);
      day = addDays(day, 1)
    )
      days.set(day, [...(days.get(day) ?? []), entry]);
  return days;
}

/**
 * For the list: each thing once, on its first day in sight. What began before today and goes on
 * stands under today, where somebody who opens the page looks.
 */
export function listedDays(entries: readonly CalendarEntry[], from: string, today: string): Day[] {
  const days = new Map<string, CalendarEntry[]>();
  for (const entry of entries) {
    const first = laterOf(entry.on, from);
    const on = first < today && lastDay(entry) >= today ? today : first;
    days.set(on, [...(days.get(on) ?? []), entry]);
  }
  return [...days].map(([on, of]) => ({ on, entries: of })).sort((a, b) => (a.on < b.on ? -1 : 1));
}

/* ---- Words ---- */

const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
/** "Saturday, Jul 5, 2025". */
export const longDay = (day: string): string =>
  `${WEEKDAYS[weekdayOf(day)] ?? ''}, ${formatDate(day)}`;

/** One of each kind, as its line says it. */
const KIND: Readonly<Record<CalendarKind, string>> = {
  notice: 'Capital notice',
  deal: 'Deal',
  documents: 'Documents',
  quarter: 'Quarter',
  base_case: 'Base case',
  commitment: 'Commitment',
  term: 'Term',
  task: 'Task',
  team: 'Team',
};
export const kindWord = (kind: CalendarKind): string => KIND[kind];

/** The small print of an entry: the record it is about, how long it goes on, and how it stands. */
export function smallOf(entry: CalendarEntry, day: string): string {
  const { about, on, until } = entry;
  return [
    about === null ? null : about.name,
    until !== null && on < day ? `Since ${formatDate(on)}` : null,
    until !== null && until > day ? `Until ${formatDate(until)}` : null,
    noteOf(entry),
  ]
    .filter((part) => part !== null)
    .join('. ');
}

/** Somebody who is named and has left the team since. */
const GONE = 'somebody no longer on the team';

/** Whom an entry is for, by name; null where nobody is named. */
export function forWords(
  { people, wholeTeam }: Pick<CalendarEntry, 'people' | 'wholeTeam'>,
  team: readonly Person[],
  me: string | null,
): string | null {
  if (wholeTeam) return 'The whole team';
  if (people.length === 0) return null;
  const names = people.map((id) => {
    const name = team.find((person) => person.id === id)?.name ?? GONE;
    return id === me ? `${name} (you)` : name;
  });
  const words = joinList(names);
  return words.charAt(0).toUpperCase() + words.slice(1);
}

/** What is said of a day that has passed with something still to do; null for everything else. */
export function lateWords(entry: CalendarEntry, today: string): string | null {
  if (entry.done || lastDay(entry) >= today) return null;
  return entry.what === 'planned_exit' ? 'Still held' : 'Still open';
}
