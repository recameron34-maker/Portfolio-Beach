import { describe, expect, it } from 'vitest';
import { readList } from './payment-fixtures.js';

/* Days under the year they are of (decision 0041, D51). Every name and figure is made up. */

describe('a year that stands over its days', () => {
  const PAID = [
    '2024-03-14 contribution 2500000.00',
    '2024-09-09 contribution 1800000.00',
    '2025-02-20 contribution 2450000.00',
    '2025-07-11 distribution 2000000.00',
    '2026-05-29 distribution 900000.00',
  ];

  it.each([
    ['14 Mar', '9 Sep', '20 Feb', '11 Jul', '29 May'],
    ['March 14', 'September 9', 'February 20', 'July 11', 'May 29'],
    ['14-Mar', '09-Sep', '20-Feb', '11-Jul', '29-May'],
    ['Mar 14th', 'Sept 9th', 'Feb 20th', 'Jul 11th', 'May 29th'],
  ])('is the year of %s and the days under it', (a, b, c, d, e) => {
    for (const heading of ['', 'Date', 'When']) {
      const { rows, said, asked } = readList(`
Trial Marram Buyout Fund VI, our history (Demo Headland Fund of Funds II, USD)
${heading} | Called | Paid back | Called in all
2024 | | |
${a} | 2500000 | | 2500000
${b} | 1800000 | | 4300000
2025 | | |
${c} | 2450000 | | 6750000
${d} | | 2000000 | 6750000
2026 | | |
${e} | | 900000 | 6750000`);
      expect(rows, heading).toEqual(PAID);
      expect(asked, heading).toEqual([]);
      expect(said).toContain('each is read as one of the year that stands over it, in A3, A6 and');
    }
  });

  it('is not taken where a day stands over the first year, or no year does', () => {
    const over = readList(`
Fund | When | Called | Paid back
Trial Marram Buyout Fund VI | 14 Mar | 2500000 |
2025 | | |
Trial Marram Buyout Fund VI | 20 Feb | 2450000 |
Trial Marram Buyout Fund VI | 11 Jul | | 2000000`);
    expect(over.said).not.toContain('the year that stands over it');
    const none = readList(`
Fund | Date | Called | Paid back
Trial Marram Buyout Fund VI | 14 Mar | 2500000 |
Trial Marram Buyout Fund VI | 20 Feb | 2450000 |
Trial Marram Buyout Fund VI | 11 Jul | | 2000000`);
    expect(none.rows.every((row) => !row.startsWith('20'))).toBe(true);
  });

  it('changes no day that has its year', () => {
    const { rows, said } = readList(`
Fund | Date | Called | Paid back
2025 | | |
Trial Marram Buyout Fund VI | 2025-02-20 | 2450000 |
Trial Marram Buyout Fund VI | 2025-07-11 | | 2000000
2026 | | |
Trial Marram Buyout Fund VI | 2026-05-29 | | 900000`);
    expect(rows).toEqual(PAID.slice(2));
    expect(said).not.toContain('the year that stands over it');
  });
});
