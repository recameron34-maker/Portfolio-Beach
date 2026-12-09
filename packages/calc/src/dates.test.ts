import { describe, expect, it } from 'vitest';
import { CalcError } from './decimal.js';
import { dateWords, quarterWords } from './dates.js';

/* Dates and quarters in words (docs/06 section 3), as a sentence, a page and a file print them. */
describe('dateWords and quarterWords', () => {
  it('says a date as month, day and year', () => {
    expect(dateWords('2025-03-31')).toBe('Mar 31, 2025');
    expect(dateWords('2024-02-09')).toBe('Feb 9, 2024');
    expect(dateWords('1999-12-01')).toBe('Dec 1, 1999');
  });

  it('says the calendar quarter a date falls in', () => {
    expect(quarterWords('2025-06-30')).toBe('Q2 2025');
    expect(quarterWords('2025-02-10')).toBe('Q1 2025');
    expect(quarterWords('2024-12-31')).toBe('Q4 2024');
  });

  it('refuses what is not a date on the calendar, and never prints a guess', () => {
    for (const bad of ['2025-02-30', '2025-13-01', 'soon', '']) {
      expect(() => dateWords(bad), bad).toThrow(CalcError);
      expect(() => quarterWords(bad), bad).toThrow(CalcError);
    }
  });
});
