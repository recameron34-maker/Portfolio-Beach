import { describe, expect, it } from 'vitest';
import { FixedClock, SystemClock, inUtc } from './clock.js';

/* Whoever works in the evening is still in their own day (decision 0041, D47). */
describe('a clock', () => {
  it('counts its days in UTC unless it is given a zone', () => {
    const clock = new FixedClock('2026-12-24T01:00:00.000Z');
    expect(clock.zone).toBe('UTC');
    expect(clock.today()).toBe('2026-12-24');
    expect(clock.dayOf('2026-12-23T23:59:59.999Z')).toBe('2026-12-23');
  });

  it('counts today, and the day of any moment, in its zone', () => {
    const at = (moment: string, zone: string) => new FixedClock(moment, zone);
    expect(at('2026-12-24T01:00:00.000Z', 'America/Chicago').today()).toBe('2026-12-23');
    expect(at('2026-12-23T23:00:00.000Z', 'Asia/Tokyo').today()).toBe('2026-12-24');
    expect(at('2026-12-23T23:00:00.000Z', 'Pacific/Auckland').today()).toBe('2026-12-24');
    const chicago = at('2027-01-01T01:30:00.000Z', 'America/Chicago');
    expect(chicago.today()).toBe('2026-12-31');
    expect(chicago.dayOf('2026-07-01T04:30:00.000Z')).toBe('2026-06-30');
    expect(chicago.dayOf(new Date('2026-07-01T05:00:00.000Z'))).toBe('2026-07-01');
  });

  it('gives the same moments whatever its zone', () => {
    const clock = new FixedClock('2026-12-24T01:00:00.000Z', 'America/Chicago');
    expect(clock.now()).toBe('2026-12-24T01:00:00.000Z');
    expect(clock.nowMs()).toBe(Date.parse('2026-12-24T01:00:00.000Z'));
    clock.advance(6 * 60 * 60_000);
    expect(clock.now()).toBe('2026-12-24T07:00:00.000Z');
    expect(clock.today()).toBe('2026-12-24');
  });

  it('of the system is right about the day in every zone', () => {
    for (const zone of ['UTC', 'America/Chicago', 'Pacific/Auckland', 'Etc/GMT+12']) {
      const clock = new SystemClock(zone);
      const before = clock.dayOf(new Date());
      const today = clock.today();
      expect([before, clock.dayOf(new Date())]).toContain(today);
      expect(clock.zone).toBe(zone);
    }
  });

  it('refuses a zone nobody knows', () => {
    expect(() => new SystemClock('Mars/Base')).toThrow('Mars/Base');
    expect(() => new FixedClock('2026-12-24T01:00:00.000Z', '+05:30')).toThrow('+05:30');
  });

  it('can be read in UTC, and moves on with the one it was made of', () => {
    const chicago = new FixedClock('2026-12-24T01:00:00.000Z', 'America/Chicago');
    const utc = inUtc(chicago);
    expect(utc.zone).toBe('UTC');
    expect(utc.today()).toBe('2026-12-24');
    expect(utc.dayOf('2026-12-24T01:00:00.000Z')).toBe('2026-12-24');
    chicago.advance(24 * 60 * 60_000);
    expect(utc.now()).toBe('2026-12-25T01:00:00.000Z');
    expect(utc.nowMs()).toBe(chicago.nowMs());
    expect(utc.today()).toBe('2026-12-25');
  });
});
