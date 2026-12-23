import { afterEach, describe, expect, it, vi } from 'vitest';
import { fileNameOf } from './take-away.js';

describe('the name of a file', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('says what it is in letters any computer takes', () => {
    expect(fileNameOf('Positions: "R&D" / Sample Beach', { at: '2025-06-30T09:00:00.000Z' })).toBe(
      'positions-r-d-sample-beach-2025-06-30.xlsx',
    );
  });

  it('has the day it is for the person, not the one it already is in UTC', () => {
    vi.useFakeTimers({ now: new Date(2026, 11, 23, 19, 0) });
    expect(fileNameOf('Pipeline', { at: '2026-12-24T01:00:00.000Z' })).toBe(
      'pipeline-2026-12-23.xlsx',
    );
  });
});
