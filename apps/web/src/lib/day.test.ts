import { afterEach, describe, expect, it, vi } from 'vitest';
import { computerIn } from '../test/zone.js';
import { dayHere, dayOf, today } from './day.js';

describe('the day a moment fell on', () => {
  // Eight in the evening of June 30 in Chicago.
  const evening = '2025-07-01T01:00:00.000Z';

  it('is counted in a zone', () => {
    expect(dayOf(evening, 'UTC')).toBe('2025-07-01');
    expect(dayOf(evening, 'America/Chicago')).toBe('2025-06-30');
    expect(dayOf('2025-06-30T23:00:00Z', 'Asia/Tokyo')).toBe('2025-07-01');
  });

  it('leaves a date as it is, wherever it is read', () => {
    for (const zone of ['UTC', 'America/Chicago', 'Pacific/Auckland'])
      expect(dayOf('2025-07-01', zone)).toBe('2025-07-01');
  });

  it('of what names no moment is what it begins with, never an error', () => {
    expect(dayOf('not a date at all', 'America/Chicago')).toBe('not a date');
    // No zone is said, so there is nothing to count from: the date that stands there.
    expect(dayOf('2025-07-01T01:00:00', 'America/Chicago')).toBe('2025-07-01');
    expect(dayOf('', 'America/Chicago')).toBe('');
  });

  describe('on this computer', () => {
    let back = (): void => undefined;
    afterEach(() => {
      back();
      vi.resetModules();
    });

    it("is counted in the computer's own zone", async () => {
      back = computerIn('America/Chicago');
      vi.resetModules();
      const here = await import('./day.js');
      expect(here.dayOf(evening)).toBe('2025-06-30');
      expect(here.dayOf('2025-07-01T06:00:00.000Z')).toBe('2025-07-01');
      expect(here.today()).toBe(dayOf(new Date().toISOString(), 'America/Chicago'));
    });
  });
});

describe('the day a person means by today', () => {
  it('is an ISO date', () => {
    expect(today()).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });

  it("is that of their machine, a day to either side of the API's at most", () => {
    expect(dayHere('2026-12-22', '2026-12-22')).toBe('2026-12-22');
    // An evening west of UTC, and a morning east of it.
    expect(dayHere('2026-12-23', '2026-12-22')).toBe('2026-12-22');
    expect(dayHere('2026-12-31', '2027-01-01')).toBe('2027-01-01');
  });

  it("is the API's when the machine's clock is wrong", () => {
    expect(dayHere('2026-12-22', '2026-12-24')).toBe('2026-12-22');
    expect(dayHere('2026-12-22', '1970-01-01')).toBe('2026-12-22');
  });
});
