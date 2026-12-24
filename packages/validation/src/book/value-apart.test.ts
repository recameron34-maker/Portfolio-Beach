import { describe, expect, it } from 'vitest';
import { readList } from './payment-fixtures.js';

/*
 * A column of values beside one of payments: the same money once more, or what the investment is
 * worth on lines of its own (decision 0041, D51). Every name and every figure here is made up.
 */

const PAID = [
  '2023-06-30 flowType contribution amount 7500000.00',
  '2025-11-14 flowType distribution amount 6100000.00',
];
const list = (amount: string, value: string, lines = '2026-09-30 | NAV | | 5600000'): string => `
  Flows of Demo Quill Software

  Date | Type | ${amount} | ${value}
  2023-06-30 | Contribution | 7500000 |
  2025-11-14 | Distribution | 6100000 |
  ${lines}`;

describe('a column of values with its currency, beside the payments', () => {
  it.each([
    ['Amount', 'Value (USD)'],
    ['Payment', 'Value ($)'],
    ['Flow', 'Valuation (USD)'],
    ['Amount', 'Fair value (USD)'],
    ['Cash flow', 'Our value'],
    ['Amount', 'Our share of NAV'],
  ])('is what the investment is worth, on a line of its own: %s, %s', (amount, value) => {
    for (const type of ['NAV', '']) {
      const read = readList(list(amount, value, `2026-09-30 | ${type} | | 5600000`));
      expect(read.rows).toEqual([...PAID, 'asOf 2026-09-30 value 5600000.00']);
      expect(read.asked).toEqual([]);
      expect(read.warned).toBe('');
    }
  });

  it('is the amount where it gives the same money in the currency of the book', () => {
    const read = readList(`
      Flows of Demo Quill Software

      Date | Type | Amount | Currency | Value (USD)
      2023-06-30 | Contribution | 7500000 | EUR | 8150000
      2025-11-14 | Distribution | 6100000 | EUR | 7100000`);
    expect(read.rows).toEqual([
      '2023-06-30 flowType contribution amount 8150000.00',
      '2025-11-14 flowType distribution amount 7100000.00',
    ]);
  });

  it('is the amount where no other column has one', () => {
    const read = readList(`
      Trades of Demo Quill Software

      Date | Type | Shares | Value (USD)
      2023-06-30 | Purchase | 100000 | 7500000
      2025-11-14 | Sale | 40000 | 6100000`);
    expect(read.rows).toEqual(PAID);
  });

  it.each(['Distribution in kind', 'In-kind distribution', 'Stock distribution'])(
    'gives no value of what is held on a line that says "%s"',
    (type) => {
      const lines = `2026-03-31 | ${type} | | 1200000
        2026-09-30 | NAV | | 5600000`;
      const read = readList(list('Cash amount', 'Value (USD)', lines));
      expect(read.rows).toContain('asOf 2026-09-30 value 5600000.00');
      expect(read.rows.join()).not.toContain('1200000');
      expect(read.asked).toEqual([`flow_type:${type.toLowerCase().replace('-', ' ')}`]);
    },
  );

  it('is not read where it is in another unit or in another currency than the payments', () => {
    for (const value of ['Value ($m)', 'Value (EUR)']) {
      const read = readList(list('Amount (USD)', value));
      expect(read.rows, value).toEqual(PAID);
      expect(read.left.join(), value).toContain('Add it on a sheet of its own');
    }
  });

  it.each(['Post-money valuation', 'NAV per share', 'Share price', 'Fair value change'])(
    'is no value of ours under "%s"',
    (heading) => {
      const read = readList(list('Amount (USD)', heading, '2026-09-30 | | | 5600000'));
      expect(read.rows.join()).not.toContain('value 5600000');
    },
  );
});
