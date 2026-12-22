import { describe, expect, it } from 'vitest';
import { counted, listed, spans } from './say.js';

describe('lists in a sentence', () => {
  it('joins words', () => {
    expect(listed([])).toBe('');
    expect(listed(['A'])).toBe('A');
    expect(listed(['A', 'B'])).toBe('A and B');
    expect(listed(['A', 'B', 'C'], 'or')).toBe('A, B or C');
  });

  it('joins row numbers in runs, and cuts a long list', () => {
    expect(spans([9, 4, 5, 6])).toBe('4 to 6 and 9');
    expect(spans([4, 5, 9])).toBe('4, 5 and 9');
    expect(spans([1, 3, 5, 7, 9, 11, 13])).toBe('1, 3, 5, 7, 9 and more');
  });

  it('counts', () => {
    expect(counted(1, 'row')).toBe('1 row');
    expect(counted(2, 'entry', 'entries')).toBe('2 entries');
  });
});
