import { describe, expect, it } from 'vitest';
import { fmtCount, plural } from './format.js';

describe('How many, in a sentence', () => {
  it('has a comma after the thousands, as every figure of the portal does', () => {
    expect([0, 7, 999, 1172, 1_234_567].map(fmtCount)).toEqual([
      '0',
      '7',
      '999',
      '1,172',
      '1,234,567',
    ]);
    expect(plural(1, 'row')).toBe('1 row');
    expect(plural(5617, 'row')).toBe('5,617 rows');
  });
});
