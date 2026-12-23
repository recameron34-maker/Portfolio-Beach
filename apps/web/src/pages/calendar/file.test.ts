import { describe, expect, it } from 'vitest';
import { calendarFile, calendarFileName } from './file.js';
import { calendarEntry } from './fixtures.js';

const AT = new Date('2025-06-30T12:34:56.789Z');
const lines = (text: string): string[] => text.split('\r\n');

describe('the calendar file', () => {
  it('is an iCalendar file with one whole day for each entry', () => {
    const text = calendarFile([calendarEntry({ on: '2025-07-31' })], AT);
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
      AT,
    );
    expect(text.match(/BEGIN:VEVENT/g)).toHaveLength(1);
    expect(text).toContain('0000000000a2@');
  });

  it('writes a name as text, whatever is in it', () => {
    const [summary] = lines(
      calendarFile([calendarEntry({ outside: 'Trial; Cedar, \\ Sons\nBEGIN:VEVENT' })], AT),
    ).filter((line) => line.startsWith('SUMMARY'));
    expect(summary).toBe('SUMMARY:Capital call due: Trial\\; Cedar\\, \\\\ Sons BEGIN:VEVENT');
  });

  it('folds a long line at 75 bytes and never inside a letter', () => {
    const name = `Société Générale d’Échantillons ${'é'.repeat(90)}`;
    const text = calendarFile([calendarEntry({ outside: name })], AT);
    const bytes = new TextEncoder();
    for (const line of lines(text)) expect(bytes.encode(line).length).toBeLessThanOrEqual(75);
    // Joined again as a reader of the file joins them, the name is whole.
    expect(text.replaceAll('\r\n ', '')).toContain(`SUMMARY:Capital call due: ${name}`);
  });

  it('is named by the months it holds', () => {
    expect(calendarFileName({ from: '2025-07-01', to: '2025-07-31' })).toBe('calendar-2025-07.ics');
    expect(calendarFileName({ from: '2025-07-01', to: '2025-09-30' })).toBe(
      'calendar-2025-07-to-2025-09.ics',
    );
  });
});
