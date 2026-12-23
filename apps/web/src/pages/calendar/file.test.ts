import { describe, expect, it } from 'vitest';
import { PERSON } from '../../test/fixtures-valuations.js';
import { calendarFile, calendarFileName } from './file.js';
import { calendarEntry } from './fixtures.js';

const AT = new Date('2025-06-30T12:34:56.789Z');
const OF = { at: AT, zone: 'UTC', team: [PERSON.deal] };
const lines = (text: string): string[] => text.split('\r\n');

describe('the calendar file', () => {
  it('is an iCalendar file with one whole day for each entry', () => {
    const text = calendarFile([calendarEntry({ on: '2025-07-31' })], OF);
    expect(lines(text)).toEqual([
      'BEGIN:VCALENDAR',
      'VERSION:2.0',
      'PRODID:-//Portfolio Beach//Calendar//EN',
      'CALSCALE:GREGORIAN',
      'METHOD:PUBLISH',
      'BEGIN:VEVENT',
      'UID:notice_due-0197a000-0000-7000-8000-0000000000a1@portfolio-beach',
      'DTSTAMP:20250630T123456Z',
      'DTSTART;VALUE=DATE:20250731',
      // The day after, which the event does not take in: across the end of a month.
      'DTEND;VALUE=DATE:20250801',
      'SUMMARY:Capital call due: Trial Cedar Holdings',
      'TRANSP:TRANSPARENT',
      'END:VEVENT',
      'END:VCALENDAR',
      '',
    ]);
  });

  it('leaves out what is done: there is nothing left to be reminded of', () => {
    const text = calendarFile(
      [
        calendarEntry({ done: true }),
        calendarEntry({ id: '0197a000-0000-7000-8000-0000000000a2' }),
      ],
      OF,
    );
    expect(text.match(/BEGIN:VEVENT/g)).toHaveLength(1);
    expect(text).toContain('0000000000a2@');
  });

  it('writes a name as text, whatever is in it', () => {
    const [summary] = lines(
      calendarFile([calendarEntry({ outside: 'Trial; Cedar, \\ Sons\nBEGIN:VEVENT' })], OF),
    ).filter((line) => line.startsWith('SUMMARY'));
    expect(summary).toBe('SUMMARY:Capital call due: Trial\\; Cedar\\, \\\\ Sons BEGIN:VEVENT');
  });

  it('folds a long line at 75 bytes and never inside a letter', () => {
    const name = `Société Générale d’Échantillons ${'é'.repeat(90)}`;
    const text = calendarFile([calendarEntry({ outside: name })], OF);
    const bytes = new TextEncoder();
    for (const line of lines(text)) expect(bytes.encode(line).length).toBeLessThanOrEqual(75);
    // Joined again as a reader of the file joins them, the name is whole.
    expect(text.replaceAll('\r\n ', '')).toContain(`SUMMARY:Capital call due: ${name}`);
  });

  /** The lines of an event that say when and where it is. */
  const event = (entry: Parameters<typeof calendarEntry>[0], zone = 'UTC'): string[] =>
    lines(
      calendarFile([calendarEntry({ kind: 'team', what: 'meeting', ...entry })], { ...OF, zone }),
    ).filter((line) => /^(DTSTART|DTEND|SUMMARY|LOCATION)/.test(line));

  it('has a trip or days away as whole days, from the first to the last', () => {
    expect(
      event({
        what: 'travel',
        on: '2025-07-01',
        until: '2025-07-03',
        place: 'Lisbon, by train',
        outside: null,
        people: [PERSON.deal.id],
        facts: { text: 'Visit' },
      }),
    ).toEqual([
      'DTSTART;VALUE=DATE:20250701',
      'DTEND;VALUE=DATE:20250704',
      'SUMMARY:Visit (Blake Okafor)',
      'LOCATION:Lisbon\\, by train',
    ]);
  });

  it('has an hour as the moment it is anywhere, in summer and in winter', () => {
    const call = { startsAt: '09:30', endsAt: '10:15', outside: null, facts: { text: 'Call' } };
    const at = (on: string, zone: string) => event({ ...call, on }, zone).slice(0, 2);
    expect(at('2025-07-01', 'America/New_York')).toEqual([
      'DTSTART:20250701T133000Z',
      'DTEND:20250701T141500Z',
    ]);
    expect(at('2025-12-02', 'America/New_York')).toEqual([
      'DTSTART:20251202T143000Z',
      'DTEND:20251202T151500Z',
    ]);
    // In the evening of New York the day is over in UTC.
    expect(
      event({ ...call, on: '2025-12-31', startsAt: '20:00', endsAt: null }, 'America/New_York'),
    ).toEqual(['DTSTART:20260101T010000Z', 'SUMMARY:Call']);
  });

  it("has it as it was typed from a portal that counts in UTC, which is nobody's clock on the wall", () => {
    const call = { on: '2025-07-01', startsAt: '09:30', endsAt: '10:15', outside: null };
    // Without a zone it is half past nine in the calendar that it is added to, wherever that is.
    expect(event({ ...call, facts: { text: 'Call' } }, 'UTC')).toEqual([
      'DTSTART:20250701T093000',
      'DTEND:20250701T101500',
      'SUMMARY:Call',
    ]);
  });

  it('is named by the months it holds, and by its days for a week', () => {
    expect(calendarFileName({ from: '2025-07-01', to: '2025-07-31' })).toBe('calendar-2025-07.ics');
    expect(calendarFileName({ from: '2025-07-01', to: '2025-09-30' })).toBe(
      'calendar-2025-07-to-2025-09.ics',
    );
    expect(calendarFileName({ from: '2025-06-30', to: '2025-07-06' })).toBe(
      'calendar-2025-06-30-to-2025-07-06.ics',
    );
    // A week can begin with a month and is one all the same.
    expect(calendarFileName({ from: '2025-09-01', to: '2025-09-07' })).toBe(
      'calendar-2025-09-01-to-2025-09-07.ics',
    );
  });
});
