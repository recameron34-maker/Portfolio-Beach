import { describe, expect, it } from 'vitest';
import { dayHere, today } from './day.js';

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
