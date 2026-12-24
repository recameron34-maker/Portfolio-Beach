import { describe, expect, it } from 'vitest';
import { NO_FUND_TERMS } from '@pb/contracts';
import { chargesWords, endWords, fundDays, fundEnds } from './terms.js';

describe('endWords', () => {
  const term = (end: string, asOf: string): string => endWords('Term', end, asOf);

  it('says when it ends, and how far off that is where it is near', () => {
    expect(term('2031-03-31', '2026-10-31')).toBe('Term ends Mar 31, 2031');
    expect(term('2027-03-31', '2026-10-31')).toBe('Term ends Mar 31, 2027, in 5 months');
    expect(term('2026-12-31', '2026-06-30')).toBe('Term ends Dec 31, 2026, in 6 months');
    expect(term('2027-06-30', '2026-12-31')).toBe('Term ends Jun 30, 2027, in 6 months');
    // A year off is near, a day more is not.
    expect(term('2027-10-31', '2026-10-31')).toBe('Term ends Oct 31, 2027, in 12 months');
    expect(term('2027-11-01', '2026-10-31')).toBe('Term ends Nov 1, 2027');
  });

  it('counts the days of the last month, and says when it is the day itself', () => {
    expect(term('2026-11-29', '2026-10-31')).toBe('Term ends Nov 29, 2026, in 29 days');
    expect(term('2026-11-01', '2026-10-31')).toBe('Term ends Nov 1, 2026, in 1 day');
    expect(term('2026-11-30', '2026-10-31')).toBe('Term ends Nov 30, 2026, in 1 month');
    expect(term('2026-10-31', '2026-10-31')).toBe('Term ends Oct 31, 2026, today');
  });

  it('says of one that has passed that it ended', () => {
    expect(term('2026-10-30', '2026-10-31')).toBe('Term ended Oct 30, 2026');
  });
});

describe('the terms of a fund in words', () => {
  it('gives every decimal of a share, and only what is on record', () => {
    expect(
      chargesWords({
        ...NO_FUND_TERMS,
        managementFee: '0.0175',
        carriedInterest: '0.2',
        preferredReturn: '0.08',
      }),
    ).toBe('1.75% fee, 20% carry, 8% preferred return');
    expect(chargesWords({ ...NO_FUND_TERMS, managementFee: '0' })).toBe('0% fee');
    expect(chargesWords(NO_FUND_TERMS)).toBeNull();
  });

  it('names what ends', () => {
    expect(
      fundEnds(
        { ...NO_FUND_TERMS, investmentPeriodEnd: '2025-12-31', termEnd: '2027-01-15' },
        '2026-10-31',
      ),
    ).toEqual(['Investment period ended Dec 31, 2025', 'Term ends Jan 15, 2027, in 2 months']);
    expect(fundEnds(NO_FUND_TERMS, '2026-10-31')).toEqual([]);
  });

  it('gives the days to pay a call before what ends', () => {
    const terms = { ...NO_FUND_TERMS, termEnd: '2031-03-31' };
    expect(fundDays({ ...terms, noticeDays: 10 }, '2026-10-31')).toEqual([
      '10 business days to pay a call',
      'Term ends Mar 31, 2031',
    ]);
    expect(fundDays({ ...NO_FUND_TERMS, noticeDays: 1 }, '2026-10-31')).toEqual([
      '1 business day to pay a call',
    ]);
    expect(fundDays(terms, '2026-10-31')).toEqual(['Term ends Mar 31, 2031']);
  });
});
