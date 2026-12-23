import { addDays } from '@pb/calc';
import type { CalendarEntry, Person } from '@pb/contracts';
import { areMonths } from './calendar.js';
import type { Period } from './calendar.js';
import { momentIn } from './moment.js';
import { fileWords } from './words.js';

/*
 * The calendar file (iCalendar, RFC 5545) of what is shown and still open, made in the page and
 * added to a calendar by hand. It is a copy of the day it was made: nothing that changes in the
 * portal changes it. An entry keeps its identity, so a calendar that is given a newer file moves
 * the day it has in place of adding it again.
 */

export const CALENDAR_MEDIA_TYPE = 'text/calendar;charset=utf-8';

const END = '\r\n';
/** The most bytes a line may hold, its end not counted. */
const LINE_BYTES = 75;

const encoder = new TextEncoder();

/** A long line goes on in the next one, which begins with a space; a letter is never cut in two. */
function folded(line: string): string {
  const parts: string[] = [];
  let part = '';
  let size = 0;
  for (const letter of line) {
    const bytes = encoder.encode(letter).length;
    if (size + bytes > LINE_BYTES) {
      parts.push(part);
      part = ' ';
      size = 1;
    }
    part += letter;
    size += bytes;
  }
  return [...parts, part].join(END);
}

/** Text as a value: its own marks are written so that they are read as text, on one line. */
const asText = (text: string): string =>
  text
    .replaceAll(/\s+/g, ' ')
    .trim()
    .replaceAll(/[\\;,]/g, '\\$&');

const asDate = (iso: string): string => iso.replaceAll('-', '');
/** 20250630T123456Z: the moment the file was made. */
const asMoment = (at: Date): string => `${at.toISOString().slice(0, 19).replaceAll(/[-:]/g, '')}Z`;

/** What an entry is known by in a calendar; the ids in it say nothing outside the portal. */
const identity = (key: string): string => `${key.replaceAll(/[^\w.-]/g, '-')}@portfolio-beach`;

/** What the file is made with, beside its entries. */
export interface FileOf {
  /** The moment it is made. */
  at: Date;
  /** The zone the hours of its entries are of. */
  zone: string;
  team: readonly Person[];
}

/** The zone of a portal that nobody told where it is: it counts its days in UTC. */
const NOWHERE = 'UTC';

/**
 * When it is: whole days, the last one named by the day after it; or from an hour, as the moment
 * it is anywhere, so that a calendar in another place shows the hour it is there. A portal that
 * counts in UTC does not know which moment half past nine is: there the hour stands as it was typed,
 * without a zone, and is half past nine in the calendar it is added to (RFC 5545, section 3.3.5).
 * One that says no end has none.
 */
function whenOf({ on, until, startsAt, endsAt }: CalendarEntry, zone: string): string[] {
  if (startsAt === null)
    return [
      `DTSTART;VALUE=DATE:${asDate(on)}`,
      `DTEND;VALUE=DATE:${asDate(addDays(until ?? on, 1))}`,
    ];
  const time = (hour: string): string =>
    zone === NOWHERE
      ? `${asDate(on)}T${hour.replace(':', '')}00`
      : asMoment(momentIn(on, hour, zone));
  return [`DTSTART:${time(startsAt)}`, ...(endsAt === null ? [] : [`DTEND:${time(endsAt)}`])];
}

const eventOf = (entry: CalendarEntry, { at, zone, team }: FileOf): string[] => [
  'BEGIN:VEVENT',
  `UID:${identity(entry.key)}`,
  `DTSTAMP:${asMoment(at)}`,
  ...whenOf(entry, zone),
  `SUMMARY:${asText(fileWords(entry, team))}`,
  ...(entry.place === null ? [] : [`LOCATION:${asText(entry.place)}`]),
  // To know of, not an hour that is taken: most of it is somebody else's.
  'TRANSP:TRANSPARENT',
  'END:VEVENT',
];

/** The entries a file holds: what is done needs no reminding of. */
export const forFile = (entries: readonly CalendarEntry[]): CalendarEntry[] =>
  entries.filter(({ done }) => !done);

export const calendarFile = (entries: readonly CalendarEntry[], of: FileOf): string =>
  [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Portfolio Beach//Calendar//EN',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    ...forFile(entries).flatMap((entry) => eventOf(entry, of)),
    'END:VCALENDAR',
    '',
  ]
    .map(folded)
    .join(END);

/** calendar-2025-07.ics, calendar-2025-07-to-2025-09.ics, or by its days for a week. */
export function calendarFileName({ from, to }: Pick<Period, 'from' | 'to'>): string {
  const length = areMonths({ from, to }) ? 'YYYY-MM'.length : from.length;
  const [first, last] = [from.slice(0, length), to.slice(0, length)];
  return `calendar-${first === last ? first : `${first}-to-${last}`}.ics`;
}
