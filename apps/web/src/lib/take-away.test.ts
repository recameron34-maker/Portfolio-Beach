import { describe, expect, it } from 'vitest';
import { fileNameOf } from './take-away.js';

/* That its day is the person's own is tested on a computer in Chicago: pages/another-zone.test.tsx. */

describe('the name of a file', () => {
  it('says what it is in letters any computer takes', () => {
    expect(fileNameOf('Positions: "R&D" / Sample Beach', { at: '2025-06-30T09:00:00.000Z' })).toBe(
      'positions-r-d-sample-beach-2025-06-30.xlsx',
    );
  });
});
