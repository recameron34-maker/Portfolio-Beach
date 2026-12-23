import { addDays, addMonths, daysBetween, isCalendarDate, parseIso } from '@pb/calc';

/*
 * The team's own entries on its schedule (docs/18 section 26, decision 0041 D50): a meeting, a
 * manager's annual meeting, travel, time away or something else, from a day to a day, once or
 * again and again. The record keeps the first time and how often it comes again; the days it falls
 * on are worked out when they are asked for, so changing it changes all of them at once.
 *
 * The API and the preview read the rule alike, and so does the form before anything is sent. Plain
 * data in, plain data out: no database and no clock.
 */

/** What an entry can be, in the order a form offers them. */
export const SCHEDULE_KINDS = ['meeting', 'annual_meeting', 'travel', 'away', 'other'] as const;
export type ScheduleKind = (typeof SCHEDULE_KINDS)[number];

/** How often it comes again. */
export const SCHEDULE_REPEATS = ['never', 'weekly', 'two_weekly', 'monthly'] as const;
export type ScheduleRepeat = (typeof SCHEDULE_REPEATS)[number];

/** The most days something takes: a year, a leap year too. */
export const LONGEST_ENTRY_DAYS = 366;

/** The days between one time and the next, at the least: February is the shortest month. */
const APART: Readonly<Record<Exclude<ScheduleRepeat, 'never'>, number>> = {
  weekly: 7,
  two_weekly: 14,
  monthly: 28,
};

/** When an entry is, as it is kept. */
export interface ScheduleDays {
  firstDay: string;
  lastDay: string;
  repeats: ScheduleRepeat;
  /** The last day it may begin again on; null when it goes on without an end. */
  repeatsUntil: string | null;
  /** Days it would have begun on and does not. */
  leftOut: readonly string[];
}

/** One of the times an entry falls on: its first day and its last, which can be the same. */
export interface ScheduleTime {
  on: string;
  until: string;
}

export interface ScheduleWindow {
  from: string;
  to: string;
}

/** The first day of the nth time after the first. A month without a 31st has it on its last day. */
function beginsOn({ firstDay, repeats }: ScheduleDays, nth: number): string {
  if (repeats === 'never' || nth === 0) return firstDay;
  return repeats === 'monthly' ? addMonths(firstDay, nth) : addDays(firstDay, nth * APART[repeats]);
}

/** A number of the times before `day` that are surely over: where to begin looking. */
function timesBefore({ firstDay, repeats }: ScheduleDays, day: string): number {
  if (repeats === 'never' || day <= firstDay) return 0;
  if (repeats !== 'monthly') return Math.floor(daysBetween(firstDay, day) / APART[repeats]);
  const [then, now] = [parseIso(firstDay), parseIso(day)];
  return Math.max(0, (now.year - then.year) * 12 + now.month - then.month - 1);
}

/** The times an entry falls on that have a day in the window, the first first. */
export function scheduleTimes(entry: ScheduleDays, { from, to }: ScheduleWindow): ScheduleTime[] {
  const more = daysBetween(entry.firstDay, entry.lastDay);
  const leftOut = new Set(entry.leftOut);
  const times: ScheduleTime[] = [];
  // One that began before the window can still last into it.
  for (let nth = timesBefore(entry, addDays(from, -more)); ; nth += 1) {
    const on = beginsOn(entry, nth);
    if (on > to || (nth > 0 && entry.repeatsUntil !== null && on > entry.repeatsUntil)) break;
    const until = addDays(on, more);
    if (until >= from && !leftOut.has(on)) times.push({ on, until });
    if (entry.repeats === 'never') break;
  }
  return times;
}

/** Whether one of its times begins on the day, left out or not. */
export const beginsThen = (entry: ScheduleDays, day: string): boolean =>
  scheduleTimes({ ...entry, leftOut: [] }, { from: day, to: day }).some(({ on }) => on === day);

/** The days left out that still are days of it, once it was moved or comes again at other times. */
export const stillLeftOut = (entry: ScheduleDays): string[] =>
  entry.repeats === 'never'
    ? []
    : [...new Set(entry.leftOut)].filter((day) => beginsThen(entry, day)).sort();

/** Whether anything is left of it: one that ends can have every one of its days left out. */
const hasTimes = (entry: ScheduleDays): boolean =>
  entry.repeats !== 'never' && entry.repeatsUntil === null
    ? true
    : scheduleTimes(entry, { from: entry.firstDay, to: entry.repeatsUntil ?? entry.lastDay })
        .length > 0;

/* ---- What is wrong with an entry ---- */

/** What an entry says, as far as it can be wrong. A text that was left empty is null. */
export interface ScheduleFacts extends ScheduleDays {
  kind: ScheduleKind;
  title: string | null;
  /** `HH:MM`, by the clock of the portal's own place. */
  startsAt: string | null;
  endsAt: string | null;
  /** Whether it is about a record. */
  about: boolean;
}

/** The field of the form a sentence belongs under. */
export type ScheduleField =
  | 'title'
  | 'firstDay'
  | 'lastDay'
  | 'startsAt'
  | 'endsAt'
  | 'about'
  | 'repeats'
  | 'repeatsUntil'
  | 'leftOut';

export interface ScheduleFault {
  field: ScheduleField;
  says: string;
}

/**
 * What is wrong with a day by itself. A year typed as "0026" is a slip of the hand, and nobody
 * would ever see an entry of that year again.
 */
function dayFault(day: string, which: string): string | null {
  if (day === '') return `Give the ${which}.`;
  return isCalendarDate(day) && day >= '2000-01-01' && day <= '2099-12-31'
    ? null
    : 'This is no day of the years 2000 to 2099.';
}

/**
 * What keeps an entry from being saved, in the words the form shows under the field and the API
 * answers with. Empty when nothing does.
 */
export function scheduleFaults(entry: ScheduleFacts): ScheduleFault[] {
  const faults: ScheduleFault[] = [];
  const say = (field: ScheduleField, says: string): void => {
    faults.push({ field, says });
  };
  const { kind, firstDay, lastDay, startsAt, endsAt, repeats, repeatsUntil } = entry;
  if (entry.title === null && kind !== 'away') say('title', 'Say what it is.');
  if (kind === 'away' && entry.about)
    say('about', 'Time away is about no record: everybody on the team can see it.');

  const [first, last] = [dayFault(firstDay, 'first day'), dayFault(lastDay, 'last day')];
  if (first !== null) say('firstDay', first);
  if (last !== null) say('lastDay', last);
  const days = first === null && last === null;
  const longer = days ? daysBetween(firstDay, lastDay) : 0;
  if (longer < 0) say('lastDay', 'The last day is before the first.');
  if (longer >= LONGEST_ENTRY_DAYS)
    say('lastDay', 'This takes more than a year. Add it in two parts.');

  if (startsAt !== null && longer > 0)
    say('startsAt', 'A time is for something on one day. Leave it out, or give one day only.');
  if (startsAt === null && endsAt !== null) say('startsAt', 'Say when it starts as well.');
  if (startsAt !== null && endsAt !== null && endsAt <= startsAt)
    say('endsAt', 'It has to end after it starts.');

  if (repeats === 'never') {
    if (repeatsUntil !== null)
      say('repeats', 'Say how often it comes again, or take out the day it does so until.');
  } else {
    if (days && longer >= 0 && longer < LONGEST_ENTRY_DAYS && longer + 1 > APART[repeats])
      say('repeats', 'It takes longer than the time until it comes again.');
    const until = repeatsUntil === null ? null : dayFault(repeatsUntil, 'day');
    if (until !== null) say('repeatsUntil', until);
    else if (repeatsUntil !== null && days && repeatsUntil < firstDay)
      say('repeatsUntil', 'This is before its first day.');
  }
  if (faults.length === 0 && !hasTimes(entry))
    say('leftOut', 'Every one of its days is left out, so nothing would be left of it.');
  return faults;
}

/** Why one time of an entry cannot be left out, in words; null when it can. */
export function leaveOutFault(entry: ScheduleDays, day: string): string | null {
  if (entry.repeats === 'never') return 'It comes only once: cancel it in place of leaving it out.';
  if (!beginsThen(entry, day)) return 'It does not begin on that day.';
  if (entry.leftOut.includes(day)) return 'That day is left out already.';
  return hasTimes({ ...entry, leftOut: [...entry.leftOut, day] })
    ? null
    : 'It comes on no other day any more: cancel it in place of leaving this one out.';
}

/** Why a day cannot be put back, in words; null when it can. */
export const putBackFault = (entry: ScheduleDays, day: string): string | null =>
  entry.leftOut.includes(day) ? null : 'That day is not left out.';

/* ---- Who is away ---- */

/** An entry as the calendar has it, as far as it says who is where. */
export interface OnSchedule {
  what: string;
  on: string;
  /** The last day of something over more than one day. */
  until: string | null;
  startsAt: string | null;
  endsAt: string | null;
  people: readonly string[];
  /** It is for everybody. */
  wholeTeam: boolean;
}

export const isFor = (
  { people, wholeTeam }: Pick<OnSchedule, 'people' | 'wholeTeam'>,
  person: string,
): boolean => wholeTeam || people.includes(person);

/** Whether two things on one day can be at the same time. Without an end nobody knows how long. */
const atOnce = (
  a: Pick<OnSchedule, 'startsAt' | 'endsAt'>,
  b: Pick<OnSchedule, 'startsAt' | 'endsAt'>,
): boolean =>
  a.startsAt === null ||
  b.startsAt === null ||
  ((b.endsAt === null || a.startsAt < b.endsAt) && (a.endsAt === null || b.startsAt < a.endsAt));

/** Somebody who is away while something names them; `person` is null when the whole team is. */
export interface AwayThen {
  person: string | null;
  /** The first day of it on which they are away. */
  on: string;
  startsAt: string | null;
  endsAt: string | null;
}

/**
 * Who of those an entry is for is away on one of its days in the window, each once, with the first
 * of those days. Nobody is asked about time away itself, and it is said before the entry is saved,
 * never in place of saving it.
 */
export function awayDuring(
  entry: ScheduleFacts & Pick<OnSchedule, 'people'>,
  schedule: readonly OnSchedule[],
  window: ScheduleWindow,
): AwayThen[] {
  if (entry.kind === 'away') return [];
  const found = new Map<string | null, AwayThen>();
  const times = scheduleTimes(entry, window);
  for (const away of schedule) {
    if (away.what !== 'away' || !atOnce(entry, away)) continue;
    const whom = away.wholeTeam
      ? [null]
      : away.people.filter((person) => entry.people.length === 0 || entry.people.includes(person));
    if (whom.length === 0) continue;
    for (const time of times) {
      const on = time.on > away.on ? time.on : away.on;
      if (on > time.until || on > (away.until ?? away.on)) continue;
      for (const person of whom) {
        const before = found.get(person);
        if (before === undefined || on < before.on)
          found.set(person, { person, on, startsAt: away.startsAt, endsAt: away.endsAt });
      }
      break;
    }
  }
  return [...found.values()].sort((a, b) => (a.on < b.on ? -1 : a.on > b.on ? 1 : 0));
}
