import { describe, expect, it } from 'vitest';
import { listed, pagesSaid } from './say.js';

describe('listed', () => {
  it.each([
    [[], ''],
    [['a'], 'a'],
    [['a', 'b'], 'a and b'],
    [['a', 'b', 'c'], 'a, b and c'],
    [[...'abcdefgh'], 'a, b, c, d, e, f, g and h'],
    [[...'abcdefghi'], 'a, b, c, d, e, f, g and 2 more'],
  ])('writes %j as "%s"', (parts, expected) => {
    expect(listed(parts)).toBe(expected);
  });
});

describe('pagesSaid', () => {
  it.each([
    [[], ''],
    [[4], '4'],
    [[1, 2], '1 and 2'],
    [[3, 4, 5], '3 to 5'],
    [[1, 3, 4, 5, 6, 9, 10, 12], '1, 3 to 6, 9, 10 and 12'],
    // Somebody has to turn to every one of them, so none is only counted.
    [[1, 3, 5, 7, 9, 11, 13, 15, 17, 19], '1, 3, 5, 7, 9, 11, 13, 15, 17 and 19'],
  ])('writes %j as "%s"', (pages, expected) => {
    expect(pagesSaid(pages)).toBe(expected);
  });
});
