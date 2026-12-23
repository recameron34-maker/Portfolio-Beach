import { describe, expect, it } from 'vitest';
import { momentIn } from './moment.js';

const at = (day: string, hour: string, zone: string): string =>
  momentIn(day, hour, zone).toISOString().slice(0, 16);

describe('an hour in a time zone as a moment', () => {
  it('is the same hour of the clock in both halves of the year', () => {
    expect(at('2026-01-15', '09:30', 'America/Chicago')).toBe('2026-01-15T15:30');
    expect(at('2026-07-15', '09:30', 'America/Chicago')).toBe('2026-07-15T14:30');
    expect(at('2026-01-15', '09:30', 'Europe/London')).toBe('2026-01-15T09:30');
    expect(at('2026-07-15', '09:30', 'Europe/London')).toBe('2026-07-15T08:30');
    expect(at('2026-07-15', '09:30', 'UTC')).toBe('2026-07-15T09:30');
  });

  it('can be on the day before or after in UTC', () => {
    expect(at('2026-01-15', '19:00', 'America/Chicago')).toBe('2026-01-16T01:00');
    expect(at('2026-01-15', '08:00', 'Asia/Tokyo')).toBe('2026-01-14T23:00');
    expect(at('2026-01-15', '09:30', 'Asia/Kolkata')).toBe('2026-01-15T04:00');
  });

  it('is right on the days the clocks change, by the hours that are there', () => {
    // By hand: Chicago goes to -5 on Mar 8, 2026 at 02:00 and back to -6 on Nov 1, 2026 at 02:00.
    expect(at('2026-03-08', '01:30', 'America/Chicago')).toBe('2026-03-08T07:30');
    expect(at('2026-03-08', '03:30', 'America/Chicago')).toBe('2026-03-08T08:30');
    expect(at('2026-03-08', '09:30', 'America/Chicago')).toBe('2026-03-08T14:30');
    expect(at('2026-03-07', '09:30', 'America/Chicago')).toBe('2026-03-07T15:30');
    expect(at('2026-11-01', '00:30', 'America/Chicago')).toBe('2026-11-01T05:30');
    expect(at('2026-11-01', '09:30', 'America/Chicago')).toBe('2026-11-01T15:30');
    expect(at('2026-10-31', '09:30', 'America/Chicago')).toBe('2026-10-31T14:30');
  });

  it('means the first of an hour that is there twice, and counts on from before one that is missing', () => {
    expect(at('2026-11-01', '01:30', 'America/Chicago')).toBe('2026-11-01T06:30');
    expect(at('2026-03-08', '02:30', 'America/Chicago')).toBe('2026-03-08T08:30');
  });

  it('is shown at that hour of that day by the clock of the zone, over two years of days', () => {
    for (const zone of [
      'America/Chicago',
      'Europe/Berlin',
      'Australia/Lord_Howe',
      'Asia/Kolkata',
    ]) {
      const clock = new Intl.DateTimeFormat('sv-SE', {
        timeZone: zone,
        dateStyle: 'short',
        timeStyle: 'short',
      });
      for (let day = Date.UTC(2025, 0, 1); day < Date.UTC(2027, 0, 1); day += 86_400_000) {
        const iso = new Date(day).toISOString().slice(0, 10);
        for (const hour of ['00:15', '09:30', '23:45'])
          expect(clock.format(momentIn(iso, hour, zone))).toBe(`${iso} ${hour}`);
      }
    }
  });
});
