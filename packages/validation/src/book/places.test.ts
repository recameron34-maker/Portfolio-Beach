import { describe, expect, it } from 'vitest';
import { pageOfPlace, pageOfRow, samePlace } from './places.js';

describe('a place in a file', () => {
  it('is a page of a paper, or a cell of a sheet', () => {
    expect(pageOfPlace('page 12')).toBe(12);
    expect(pageOfPlace('F12')).toBeNull();
    expect(pageOfPlace('page')).toBeNull();
  });

  it('leads to the page most figures of the row stand on, and past its names and dates', () => {
    const pages = [
      ['company', 1],
      ['periodEnd', 1],
      ['sponsor', 1],
      ['revenueLtm', 3],
      ['ebitdaLtm', 3],
      ['netDebt', 4],
      ['note', null],
    ] as const;
    expect(pageOfRow('quarter', pages)).toBe(3);
    expect(pageOfRow('quarter', pages.slice(0, 3))).toBe(1);
    expect(pageOfRow('quarter', [['netDebt', null]])).toBeNull();
  });

  it('leads to the line of the list for a company a report only names', () => {
    const pages = [
      ['fund', 1],
      ['sponsor', 1],
      ['company', 6],
    ] as const;
    expect(pageOfRow('fund_holding', pages)).toBe(6);
  });
});

describe('two places on a page', () => {
  const amount = { left: 480, right: 540, up: 632, size: 10 };

  it('are the same on one line, where the one lies within the other', () => {
    expect(samePlace(amount, { ...amount, left: 486, up: 632.4 })).toBe(true);
    expect(samePlace(amount, { ...amount, up: 617 })).toBe(false);
    expect(samePlace(amount, { ...amount, left: 300, right: 360 })).toBe(false);
  });
});
