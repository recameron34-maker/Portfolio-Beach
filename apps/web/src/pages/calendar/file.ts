import { addDays } from '@pb/calc';
import type { CalendarEntry, CalendarPage } from '@pb/contracts';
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

const eventOf = (entry: CalendarEntry, at: Date): string[] => [
  'BEGIN:VEVENT',
  `UID:${identity(entry.key)}`,
  `DTSTAMP:${asMoment(at)}`,
  `DTSTART;VALUE=DATE:${asDate(entry.on)}`,
  `DTEND;VALUE=DATE:${asDate(addDays(entry.on, 1))}`,
  `SUMMARY:${asText(fileWords(entry))}`,
  // A day to know of, not an hour that is taken.
  'TRANSP:TRANSPARENT',
  'END:VEVENT',
];

/** The entries a file holds: what is done needs no reminding of. */
export const forFile = (entries: readonly CalendarEntry[]): CalendarEntry[] =>
  entries.filter(({ done }) => !done);

export const calendarFile = (entries: readonly CalendarEntry[], at: Date): string =>
  [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Portfolio Beach//Calendar//EN',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    ...forFile(entries).flatMap((entry) => eventOf(entry, at)),
    'END:VCALENDAR',
    '',
  ]
    .map(folded)
    .join(END);

/** calendar-2025-07.ics, or calendar-2025-07-to-2025-09.ics. */
export function calendarFileName({ from, to }: Pick<CalendarPage, 'from' | 'to'>): string {
  const [first, last] = [from.slice(0, 7), to.slice(0, 7)];
  return `calendar-${first === last ? first : `${first}-to-${last}`}.ics`;
}
