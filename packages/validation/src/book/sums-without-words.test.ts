import { describe, expect, it } from 'vitest';
import { readList } from './payment-fixtures.js';

/* A sum under each block of a list that says nothing of itself (decision 0041, D51). Made-up names. */

describe('a line under a block that holds nothing but its sums', () => {
  const PAID = [
    '2023-06-30 contribution 7500000.00',
    '2025-11-14 distribution 6100000.00',
    '2021-11-04 contribution 8000000.00',
    '2025-12-19 distribution 19600000.00',
    '2026-04-07 distribution 750000.00',
  ];
  const OF = [
    'Demo Quill Software / Sample Cove Co-Invest III',
    'Demo Quill Software / Sample Cove Co-Invest III',
    'Mock Wren Logistics / Sample Cove Co-Invest III',
    'Mock Wren Logistics / Sample Cove Co-Invest III',
    'Mock Wren Logistics / Sample Cove Co-Invest III',
  ];

  it.each([
    ['Money out | Money in', ' '],
    ['Contribution | Distribution', ' '],
    ['Invested | Received', 'Total'],
    ['Called | Paid back', ' '],
  ])('is no payment, and the name over the block holds: %s', (headings, word) => {
    const { rows, names, asked, left } = readList(
      `
Sample Cove Co-Invest III
Company | Date | ${headings} | Net to date
Demo Quill Software | 2023-06-30 | 7500000 | | -7500000
 | 2025-11-14 | | 6100000 | -1400000
${word} | | 7500000 | 6100000 | -1400000
Mock Wren Logistics | 2021-11-04 | 8000000 | | -8000000
 | 2025-12-19 | | 19600000 | 11600000
 | 2026-04-07 | | 750000 | 12350000
${word} | | 8000000 | 20350000 | 12350000
All companies | | 15500000 | 26450000 | 10950000`,
      'Log',
      'Co-invest cash log.xlsx',
    );
    expect(rows).toEqual(PAID);
    expect(names).toEqual(OF);
    expect(asked).toEqual([]);
    expect(left).toHaveLength(3);
  });

  it('is only one where every sum is right', () => {
    // A payment nobody wrote the name and the day of is no sum, and is not taken for one.
    const { left, rows } = readList(`
Company | Vehicle | Date | Contribution | Distribution
Demo Quill Software | Sample Cove Co-Invest III | 2023-06-30 | 7500000 |
 | | 2025-11-14 | | 6100000
 | | | 7400000 | 6100000
Mock Wren Logistics | Sample Cove Co-Invest III | 2021-11-04 | 8000000 |`);
    expect(left).toEqual([]);
    expect(rows).toHaveLength(4);
  });
});
