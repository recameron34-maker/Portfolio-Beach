import { describe, expect, it } from 'vitest';
import { dayIn } from '@pb/calc';
import { HostClock, hostAhead } from './host-clock.js';

/** A computer's clock: the first moment it gives, then the second. */
const computer = (asked: string, answered: string): (() => number) => {
  const moments = [asked, answered].map((moment) => Date.parse(moment));
  return () => moments.shift() ?? Number.NaN;
};
const saying = (date: string | null) => (): Promise<Response> =>
  Promise.resolve(new Response(null, { status: 405, headers: date === null ? {} : { date } }));

describe("the host's clock", () => {
  it('is read from any answer of the host, in the middle of its way and of the second it names', async () => {
    const said = saying('Thu, 15 Jan 2026 12:07:00 GMT');
    // Asked at 12:00:00.000 and answered at 12:00:00.600, so the host spoke at 12:00:00.300.
    const behind = computer('2026-01-15T12:00:00.000Z', '2026-01-15T12:00:00.600Z');
    expect(await hostAhead(said, behind)).toBe(7 * 60_000 + 200);
    const early = computer('2026-01-15T13:07:00.500Z', '2026-01-15T13:07:00.500Z');
    expect(await hostAhead(said, early)).toBe(-60 * 60_000);
  });

  it("leaves the computer's own when the host says none, or does not answer", async () => {
    expect(await hostAhead(saying(null))).toBe(0);
    expect(await hostAhead(saying('soon'))).toBe(0);
    expect(await hostAhead(() => Promise.reject(new Error('no line')))).toBe(0);
  });

  it('is one clock: its moment, its milliseconds and its day are the same time', () => {
    const day = 24 * 60 * 60_000;
    const clock = new HostClock(day);
    const from = Date.now() + day;
    const moment = Date.parse(clock.now());
    expect(moment).toBeGreaterThanOrEqual(from);
    expect(clock.nowMs()).toBeGreaterThanOrEqual(moment);
    expect(clock.nowMs()).toBeLessThan(from + 60_000);
    expect(clock.today()).toBe(clock.now().slice(0, 10));
  });

  it('counts its days where the computer is', () => {
    // The two furthest apart: whatever the hour, one of them is a day ahead of the other.
    const [first, last] = ['Etc/GMT-14', 'Etc/GMT+12'].map((zone) => new HostClock(0, zone));
    expect(first!.zone).toBe('Etc/GMT-14');
    expect(first!.today() > last!.today()).toBe(true);
    expect(last!.today()).toBe(dayIn(last!.now(), 'Etc/GMT+12'));
  });

  it('stays right when the time of the worker is set to it', () => {
    const own = Date.now;
    const clock = new HostClock(60_000);
    try {
      Date.now = () => clock.nowMs();
      expect(Math.abs(Date.now() - own() - 60_000)).toBeLessThan(1_000);
    } finally {
      Date.now = own;
    }
  });
});
