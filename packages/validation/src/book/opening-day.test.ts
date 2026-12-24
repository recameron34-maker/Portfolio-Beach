import { describe, expect, it } from 'vitest';
import { withoutFirstDay } from './opening-day.js';
import { readList } from './payment-fixtures.js';

describe('the first day of a period behind the opening balance', () => {
  it.each([
    ['Opening balance 1 Jul', 'Opening balance'],
    ['Opening NAV 1 July', 'Opening NAV'],
    ['Opening balance (1 Jul)', 'Opening balance'],
    ['Opening balance at July 1', 'Opening balance'],
    ['Beginning capital 1/1', 'Beginning capital'],
    ['Balance brought forward 1 April', 'Balance brought forward'],
  ])('is taken out of "%s"', (text, left) => {
    expect(withoutFirstDay(text)).toBe(left);
  });

  it.each([
    'Call 1 Jul',
    'Opening balance',
    'NAV 1 Jul',
    'Opening balance 15 Jul',
    'Balance 30 Sep',
  ])('is left in "%s"', (text) => {
    expect(withoutFirstDay(text)).toBeNull();
  });

  it('gives the opening balance of a page of labels', () => {
    const read = readList(
      `Fund | Example Growth Partners IV
      Investor | Sample Beach Fund of Funds II
      Period end | 2026-09-30
      Opening balance 1 Jul | 14980000
      Contributions | 1250000
      Distributions | 0
      Fees and expenses | -87000
      Net gain | 622000
      Closing balance 30 Sep | 16765000`,
      'Growth IV',
    );
    expect(read.rows).toEqual([
      'asOf 2026-09-30 opening 14980000.00 contributionsInPeriod 1250000.00 distributionsInPeriod 0.00 feesInPeriod -87000.00 gainInPeriod 622000.00 value 16765000.00',
    ]);
  });
});
