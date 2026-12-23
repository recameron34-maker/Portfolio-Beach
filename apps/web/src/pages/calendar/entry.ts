import type {
  Person,
  ScheduleEntryBody,
  ScheduleEntryKind,
  ScheduleEntryRepeat,
  ScheduleEntryRow,
} from '@pb/contracts';
import { calendarWindow, scheduleFaults, scheduleTimes } from '@pb/workflows';
import type { AwayThen, ScheduleFacts, ScheduleField } from '@pb/workflows';
import { formatDate, joinList, lowerFirst } from '../../lib/format.js';

/*
 * What the team writes on its schedule itself (decision 0041 D50), as its form holds it and as the
 * page says it. What is wrong with an entry and who is away are the rule's (controls-schedule.ts,
 * which the API runs too): here are the words around it. Pure.
 */

/** What an entry can be, in the words of the form. */
export const KIND_CHOICES: readonly (readonly [ScheduleEntryKind, string])[] = [
  ['meeting', 'Meeting'],
  ['annual_meeting', 'Annual meeting of a manager'],
  ['travel', 'Travel'],
  ['away', 'Time away'],
  ['other', 'Something else'],
];
export const kindChoice = (kind: ScheduleEntryKind): string =>
  KIND_CHOICES.find(([one]) => one === kind)?.[1] ?? kind;

export const REPEAT_CHOICES: readonly (readonly [ScheduleEntryRepeat, string])[] = [
  ['never', 'Does not repeat'],
  ['weekly', 'Every week'],
  ['two_weekly', 'Every two weeks'],
  ['monthly', 'Every month'],
];
export const repeatChoice = (repeats: ScheduleEntryRepeat): string =>
  REPEAT_CHOICES.find(([one]) => one === repeats)?.[1] ?? repeats;

/** An entry as its form holds it: every field a text, and an empty one says nothing. */
export interface EntryDraft {
  kind: ScheduleEntryKind;
  title: string;
  firstDay: string;
  lastDay: string;
  startsAt: string;
  endsAt: string;
  place: string;
  note: string;
  /** The whole team, or the people named: at least one. */
  whom: 'team' | readonly string[];
  repeats: ScheduleEntryRepeat;
  repeatsUntil: string;
}

/** A new entry begins as something of the reader's own, on the day it is written. */
export const newDraft = (me: string | null, day: string): EntryDraft => ({
  kind: 'meeting',
  title: '',
  firstDay: day,
  lastDay: day,
  startsAt: '',
  endsAt: '',
  place: '',
  note: '',
  whom: me === null ? 'team' : [me],
  repeats: 'never',
  repeatsUntil: '',
});

export const draftOf = (entry: ScheduleEntryRow): EntryDraft => ({
  kind: entry.kind,
  title: entry.title ?? '',
  firstDay: entry.firstDay,
  lastDay: entry.lastDay,
  startsAt: entry.startsAt ?? '',
  endsAt: entry.endsAt ?? '',
  place: entry.place ?? '',
  note: entry.note ?? '',
  whom: entry.people.length === 0 ? 'team' : entry.people.map(({ id }) => id),
  repeats: entry.repeats,
  repeatsUntil: entry.repeatsUntil ?? '',
});

/** A draft with something changed: what cannot be there any more goes with it. */
export function drafted(draft: EntryDraft, change: Partial<EntryDraft>): EntryDraft {
  const next = { ...draft, ...change };
  // The last day follows the first while the two are one, and when it would be before it.
  if (
    change.firstDay !== undefined &&
    (draft.lastDay === draft.firstDay || next.lastDay < next.firstDay)
  )
    next.lastDay = next.firstDay;
  return {
    ...next,
    // An hour is of something on one day, and the form shows none otherwise.
    ...(next.lastDay === next.firstDay ? {} : { startsAt: '', endsAt: '' }),
    ...(next.repeats === 'never' ? { repeatsUntil: '' } : {}),
  };
}

const said = (text: string): string | null => (text.trim() === '' ? null : text.trim());

/** What is sent of a draft; the record it is about is sent with a new one alone. */
export const bodyOf = (draft: EntryDraft): Omit<ScheduleEntryBody, 'about'> => ({
  kind: draft.kind,
  title: said(draft.title),
  firstDay: draft.firstDay,
  lastDay: draft.lastDay,
  startsAt: said(draft.startsAt),
  endsAt: said(draft.endsAt),
  place: said(draft.place),
  note: said(draft.note),
  people: draft.whom === 'team' ? [] : [...draft.whom],
  repeats: draft.repeats,
  repeatsUntil: said(draft.repeatsUntil),
});

/** The draft as the rule asks for it: of the record it is about, only whether there is one. */
export const factsOf = (
  draft: EntryDraft,
  about: object | null,
  leftOut: readonly string[] = [],
): ScheduleFacts & { people: string[] } => {
  const { note: _note, place: _place, ...facts } = bodyOf(draft);
  return { ...facts, about: about !== null, leftOut };
};

/** What is wrong with a draft, by the field it is said under. */
export function draftFaults(
  draft: EntryDraft,
  about: object | null,
  leftOut?: readonly string[],
): EntryProblems {
  const problems: EntryProblems = {};
  for (const { field, says } of scheduleFaults(factsOf(draft, about, leftOut)))
    problems[field] ??= says;
  if (draft.whom !== 'team' && draft.whom.length === 0) problems.people = 'Say whom it is for.';
  return problems;
}

/** The most months the calendar answers at once: a repeated entry is looked at for a year. */
export const MONTHS_ASKED = 12;

/** The months a draft has days in, for the question who is away then; null while its days are not whole. */
export function monthsOf(draft: EntryDraft): { month: string; months: number } | null {
  const facts = factsOf(draft, null);
  if (scheduleFaults({ ...facts, title: 'Any' }).length > 0) return null;
  const month = facts.firstDay.slice(0, 7);
  const window = calendarWindow(month, MONTHS_ASKED, facts.firstDay);
  const to = scheduleTimes(facts, window).at(-1)?.until ?? facts.lastDay;
  const monthOf = (day: string): number => Number(day.slice(0, 4)) * 12 + Number(day.slice(5, 7));
  return { month, months: Math.min(MONTHS_ASKED, monthOf(to) - monthOf(window.from) + 1) };
}

/** The fields of the form, by the names the API gives them. */
export const ENTRY_FIELDS = [
  'kind',
  'title',
  'firstDay',
  'lastDay',
  'startsAt',
  'endsAt',
  'people',
  'place',
  'about',
  'repeats',
  'repeatsUntil',
  'leftOut',
  'note',
] as const satisfies readonly (ScheduleField | keyof ScheduleEntryBody)[];
export type EntryField = (typeof ENTRY_FIELDS)[number];
export type EntryProblems = Partial<Record<EntryField, string>>;
export const isEntryField = (path: string): path is EntryField =>
  (ENTRY_FIELDS as readonly string[]).includes(path);

/* ---- Words ---- */

/** "9:30 AM", from the clock of 24 hours. */
export function hourWords(hour: string): string {
  const [hours = 0, minutes = 0] = hour.split(':').map(Number);
  return `${String(hours % 12 === 0 ? 12 : hours % 12)}:${String(minutes).padStart(2, '0')} ${hours < 12 ? 'AM' : 'PM'}`;
}

type Hours = Pick<ScheduleEntryRow, 'startsAt' | 'endsAt'>;

/** "9:30 to 10:30 AM", "11:00 AM to 1:00 PM", "9:30 AM", or null for something nobody gave an hour. */
export function hoursWords({ startsAt, endsAt }: Hours): string | null {
  if (startsAt === null) return null;
  const [from, to] = [hourWords(startsAt), endsAt === null ? null : hourWords(endsAt)];
  if (to === null) return from;
  // Both before noon, or both after it: that is said once.
  return `${from.slice(-2) === to.slice(-2) ? from.slice(0, -' AM'.length) : from} to ${to}`;
}

/** "Mar 10, 2026, 9:30 to 10:30 AM", or "Mar 10, 2026 to Mar 12, 2026". */
export function daysWords({
  on,
  until,
  ...hours
}: Hours & { on: string; until: string | null }): string {
  if (until !== null && until !== on) return `${formatDate(on)} to ${formatDate(until)}`;
  const at = hoursWords(hours);
  return at === null ? formatDate(on) : `${formatDate(on)}, ${at}`;
}

/** How often an entry comes again, in words; null for one that comes once. */
export const repeatWords = ({
  repeats,
  repeatsUntil,
}: Pick<ScheduleEntryRow, 'repeats' | 'repeatsUntil'>): string | null =>
  repeats === 'never'
    ? null
    : `${repeatChoice(repeats)}${repeatsUntil === null ? '' : ` until ${formatDate(repeatsUntil)}`}`;

/** Whom something is for: the names, or the whole team. */
export const whomWords = (people: readonly Person[], me: string | null): string =>
  people.length === 0
    ? 'The whole team'
    : joinList(people.map(({ id, name }) => (id === me ? `${name} (you)` : name)));

/**
 * What the form says of who is away, a sentence for each, before the entry is saved. It is saved
 * all the same: a person knows better than the portal whether that matters.
 */
export const awayWords = (
  away: readonly AwayThen[],
  name: (person: string) => string | null,
  me: string | null,
): string[] =>
  away.map(({ person, on, startsAt, endsAt }) => {
    const who =
      person === null
        ? 'The whole team is'
        : person === me
          ? 'You are'
          : `${name(person) ?? 'Somebody named here'} is`;
    const at = hoursWords({ startsAt, endsAt });
    return `${who} away on ${formatDate(on)}${at === null ? '' : `, ${endsAt === null ? 'from ' : ''}${at}`}.`;
  });

type Named = Pick<ScheduleEntryRow, 'kind' | 'title'>;
/** What an entry is called: its own words, or its kind where it has none. */
export const calledOf = ({ kind, title }: Named): string => title ?? kindChoice(kind);
/** The same in a sentence, its own words in quotes. */
export const nameOf = (entry: Named): string =>
  entry.title === null ? calledOf(entry) : `"${entry.title}"`;

/** What the page says once an entry is on record: when it is, how often and for whom. */
export function savedWords(entry: ScheduleEntryRow, what: 'added' | 'changed'): string {
  const when = daysWords({ ...entry, on: entry.firstDay, until: entry.lastDay });
  const again = repeatWords(entry);
  const whom = entry.people.length === 0 ? 'the whole team' : whomWords(entry.people, null);
  return `${nameOf(entry)} was ${what}: ${again === null ? when : `${lowerFirst(again)}, first on ${when}`}, for ${whom}.`;
}
