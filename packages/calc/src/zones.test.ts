import { describe, expect, it } from 'vitest';
import { CalcError } from './decimal.js';
import { UTC, dayIn, knowsZone, zoneHere } from './zones.js';

/* A moment is the same everywhere, its day is not (decision 0041, D47). */
describe('the day of a moment', () => {
  it('is the day of the zone it is read in, on either side of midnight in UTC', () => {
    const evening = '2026-12-24T01:00:00.000Z';
    expect(dayIn(evening, UTC)).toBe('2026-12-24');
    expect(dayIn(evening, 'America/Chicago')).toBe('2026-12-23');
    expect(dayIn(evening, 'America/New_York')).toBe('2026-12-23');
    expect(dayIn(evening, 'Asia/Tokyo')).toBe('2026-12-24');
    const morning = '2026-12-23T23:00:00.000Z';
    expect(dayIn(morning, UTC)).toBe('2026-12-23');
    expect(dayIn(morning, 'America/Chicago')).toBe('2026-12-23');
    expect(dayIn(morning, 'Asia/Tokyo')).toBe('2026-12-24');
    expect(dayIn(morning, 'Pacific/Auckland')).toBe('2026-12-24');
  });

  it('turns at midnight of the zone, in winter and in summer', () => {
    const chicago = (moment: string) => dayIn(moment, 'America/Chicago');
    expect(chicago('2027-01-01T05:59:59.999Z')).toBe('2026-12-31');
    expect(chicago('2027-01-01T06:00:00.000Z')).toBe('2027-01-01');
    expect(chicago('2026-07-01T04:59:59.999Z')).toBe('2026-06-30');
    expect(chicago('2026-07-01T05:00:00.000Z')).toBe('2026-07-01');
  });

  it('reads a moment however it is written: with an offset, as a date object, in milliseconds', () => {
    const written = '2025-05-12T23:30:00-04:00';
    expect(dayIn(written, 'America/New_York')).toBe('2025-05-12');
    expect(dayIn(written, UTC)).toBe('2025-05-13');
    expect(dayIn(new Date(written), 'America/New_York')).toBe('2025-05-12');
    expect(dayIn(Date.parse(written), 'America/New_York')).toBe('2025-05-12');
    expect(dayIn('0987-03-04T12:00:00Z', UTC)).toBe('0987-03-04');
  });

  it('leaves a day as it is: a date has no hour to move it', () => {
    for (const zone of [UTC, 'America/Chicago', 'Asia/Tokyo'])
      expect(dayIn('2026-12-31', zone)).toBe('2026-12-31');
  });

  it('refuses what names no moment, and a moment that does not say its zone', () => {
    for (const bad of ['', 'soon', '2026-02-30', '2026-12-24T01:00:00', '2026-12-24T25:00:00Z'])
      expect(() => dayIn(bad, UTC), bad).toThrow(CalcError);
    expect(() => dayIn(Number.NaN, UTC)).toThrow(CalcError);
    expect(() => dayIn('2026-12-24T01:00:00Z', 'Mars/Base')).toThrow(CalcError);
  });
});

describe('a time zone', () => {
  it('is known by its name, never by an offset, whose sign a database reads the other way round', () => {
    for (const zone of [UTC, 'America/Chicago', 'Asia/Kolkata', 'Etc/GMT+12', 'EST5EDT'])
      expect(knowsZone(zone), zone).toBe(true);
    for (const none of ['', 'Mars/Base', 'Etc/Unknown', '+05:30', '-06:00', 'UTC+5'])
      expect(knowsZone(none), none).toBe(false);
  });

  it('is not known by letters alone, which mean one place here and another to a database', () => {
    for (const letters of ['IST', 'CST', 'CET', 'ACT', 'EST'])
      expect(knowsZone(letters), letters).toBe(false);
    expect(() => dayIn('2026-12-24T01:00:00Z', 'IST')).toThrow(CalcError);
  });

  it('is that of this computer, or UTC when the computer names none that can be used', () => {
    expect(knowsZone(zoneHere())).toBe(true);
    expect(zoneHere(() => 'Asia/Tokyo')).toBe('Asia/Tokyo');
    for (const named of [undefined, '', 'Etc/Unknown', '+05:30', 'CET'])
      expect(zoneHere(() => named)).toBe(UTC);
  });
});
