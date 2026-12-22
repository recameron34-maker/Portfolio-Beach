import { describe, expect, it } from 'vitest';
import { readerDay } from './today.js';

describe('readerDay: the day it is where the reader is', () => {
  it('is the calendar day of their own clock on both sides of midnight', () => {
    expect(readerDay(new Date(2026, 11, 22, 23, 59, 59))).toBe('2026-12-22');
    expect(readerDay(new Date(2026, 11, 23, 0, 0, 0))).toBe('2026-12-23');
    expect(readerDay(new Date(2027, 0, 3, 7, 5))).toBe('2027-01-03');
  });
});
