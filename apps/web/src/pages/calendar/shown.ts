import { addDays } from '@pb/calc';
import type { CalendarDay, CalendarEntry, CalendarKind, Person } from '@pb/contracts';
import { formatDate, joinList, lowerFirst } from '../../lib/format.js';
import { lookedBackTo } from './calendar.js';
import type { Day } from './calendar.js';
import { hoursWords } from './entry.js';
import { weekdayName } from './week.js';
import { GONE, noteOf, titleOf } from './words.js';

/*
 * What the team schedule shows of the months it was given: whose days, of which kinds, and under
 * which day each thing stands (decision 0041 D32). Pure.
 */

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

/** Of a day with more than it can show, the first so many: what is done makes room for the rest. */
export function firstOf(entries: readonly CalendarEntry[], many: number): CalendarEntry[] {
  const kept = new Set(
    [...entries.filter(({ done }) => !done), ...entries.filter(({ done }) => done)].slice(0, many),
  );
  return entries.filter((entry) => kept.has(entry));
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

/**
 * What is nearest to days with nothing on them: the next entry that is still to come, and what of
 * the weeks before is still open. A notice that was paid early is not what comes next, unless
 * everything after these days is done, as it is after days long gone.
 */
export function nearestTo(
  entries: readonly CalendarEntry[],
  { from, to }: { from: string; to: string },
): { next: CalendarEntry | null; open: CalendarEntry[] } {
  const after = entries.filter(({ on }) => on > to);
  return {
    next: after.find(({ done }) => !done) ?? after[0] ?? null,
    open: entries.filter(
      (entry) => !entry.done && lastDay(entry) < from && lastDay(entry) >= lookedBackTo(from),
    ),
  };
}

/* ---- Words ---- */

/** "Saturday, Jul 5, 2025". */
export const longDay = (day: string): string => `${weekdayName(day)}, ${formatDate(day)}`;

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
/** What the team wrote says which of its kinds it is. */
const OF_THE_TEAM: Partial<Record<CalendarDay, string>> = {
  meeting: 'Meeting',
  annual_meeting: 'Annual meeting',
  travel: 'Travel',
  away: 'Time away',
};
export const kindWord = ({ kind, what }: Pick<CalendarEntry, 'kind' | 'what'>): string =>
  OF_THE_TEAM[what] ?? KIND[kind];

/** The small print of an entry: when and where, the record it is about, how long, and how it stands. */
export function smallOf(entry: CalendarEntry, day: string): string {
  const { about, on, until, place } = entry;
  return [
    hoursWords(entry),
    place,
    about === null ? null : about.name,
    until !== null && on < day ? `Since ${formatDate(on)}` : null,
    until !== null && until > day ? `Until ${formatDate(until)}` : null,
    noteOf(entry),
  ]
    .filter((part) => part !== null)
    .join('. ');
}

/** Whom an entry is for, by name; null where nobody is named. */
export function forWords(
  { people, wholeTeam }: Pick<CalendarEntry, 'people' | 'wholeTeam'>,
  team: readonly Person[],
  me: string | null,
): string | null {
  if (wholeTeam) return 'The whole team';
  if (people.length === 0) return null;
  const names = people.map((id) => {
    const name = team.find((person) => person.id === id)?.name ?? lowerFirst(GONE);
    return id === me ? `${name} (you)` : name;
  });
  const words = joinList(names);
  return words.charAt(0).toUpperCase() + words.slice(1);
}

/** An entry on a day that is not on screen: what it is, of which record or whose, and when. */
export const nextWords = (
  entry: CalendarEntry,
  team: readonly Person[],
  me: string | null,
): string =>
  [
    titleOf(entry),
    entry.what === 'away' ? forWords(entry, team, me) : (entry.about?.name ?? null),
    longDay(entry.on),
  ]
    .filter((part) => part !== null)
    .join(', ');

/** What is said of a day that has passed with something still to do; null for everything else. */
export function lateWords(entry: CalendarEntry, today: string): string | null {
  if (entry.done || lastDay(entry) >= today) return null;
  return entry.what === 'planned_exit' || entry.what === 'loan_matures'
    ? 'Still held'
    : 'Still open';
}
