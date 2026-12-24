import { describe, expect, it } from 'vitest';
import { readList } from './payment-fixtures.js';

/*
 * What was paid in each quarter is no total to date, and no cash flow of a day either: such a
 * table is left out with the reason. Totals to date under the same headings are read as before.
 */

const LEFT_OUT =
  'It adds cash flows up by period, and is not read: a cash flow is recorded on the day it was paid.';

describe('sums of each period', () => {
  it.each([
    [
      'amounts that come and go',
      `Capital paid in by quarter ($m)
      Company | Q3-25 | Q4-25 | Q1-26 | Q2-26
      Trial Foundry Group | 0.0 | 0.0 | 0.0 | 0.35
      Example Rail Parts | 0.0 | 0.0 | 1.2 | 0.0`,
    ],
    [
      'one payment, where the title says by quarter',
      `Capital paid in by quarter ($m)
      Company | Q3-25 | Q4-25 | Q1-26 | Q2-26
      Trial Foundry Group | 0.0 | 0.0 | 0.0 | 0.35`,
    ],
    [
      'what came back',
      `Proceeds received by quarter ($m)
      Company | Q1-25 | Q2-25 | Q3-25 | Q4-25
      Trial Foundry Group | 14.6 | 0.0 | 0.0 | 0.0
      Example Rail Parts | 0.0 | 1.1 | 0.0 | 0.0`,
    ],
    [
      'the words in each heading, and no title',
      `Company | Paid in Q3-25 | Paid in Q4-25 | Paid in Q1-26 | Paid in Q2-26
      Trial Foundry Group | 0.0 | 2.0 | 0.0 | 0.35
      Example Rail Parts | 1.0 | 0.0 | 1.2 | 0.0`,
    ],
    [
      'years',
      `Contributions by year
      Fund | 2023 | 2024 | 2025
      Example Growth Partners III | 1000000 | 2100000 | 500000
      Trial Buyout Fund IV | 800000 | 0 | 910000`,
    ],
    [
      'a line for the calls and one for the distributions of each fund',
      `Sample Beach Fund of Funds IV: calls and distributions by quarter (US$ 000s)
      Fund | | Q1 2026 | Q2 2026 | Q3 2026 | YTD
      Example Growth Fund III | Calls | 0 | 0 | 0 | 0
       | Distributions | 900 | 1,200 | 2,100 | 4,200
      Trial Buyout Fund IV | Calls | 410 | 0 | 220 | 630
       | Distributions | 0 | 350 | 610 | 960
      Total | Calls | 410 | 0 | 220 | 630
       | Distributions | 900 | 1,550 | 2,710 | 5,160`,
    ],
    [
      'the same where no title says so',
      `Sample Beach Fund of Funds IV (US$ 000s)
      Fund | | Q1 2026 | Q2 2026 | Q3 2026
      Example Growth Fund III | Called | 400 | 0 | 150
       | Distributed | 900 | 200 | 2,100
      Trial Buyout Fund IV | Called | 410 | 0 | 220
       | Distributed | 0 | 350 | 610`,
    ],
    [
      'the same with only rises, where the year so far adds them up',
      `Sample Beach Fund of Funds IV (US$ 000s)
      Fund | | Q1 2026 | Q2 2026 | Q3 2026 | YTD
      Example Growth Fund III | Called | 100 | 150 | 200 | 450
       | Distributed | 900 | 1,200 | 2,100 | 4,200
      Trial Buyout Fund IV | Called | 410 | 420 | 430 | 1,260
       | Distributed | 0 | 350 | 610 | 960`,
    ],
    [
      'years that only rise, where a total adds them up',
      `Fund | Paid in 2023 | Paid in 2024 | Paid in 2025 | Total
      Example Growth Partners III | 1000000 | 1100000 | 1500000 | 3600000
      Trial Buyout Fund IV | 800000 | 900000 | 910000 | 2610000`,
    ],
  ])('leaves out %s', (_, lines) => {
    const read = readList(lines);
    expect(read.as).toBeNull();
    expect(read.said).toContain(LEFT_OUT);
  });

  it('reads the values that stand under them', () => {
    const read = readList(
      `Sample Beach Co-Invest II (US$ 000s)
      Company | | Q1 2026 | Q2 2026 | Q3 2026
      Trial Foundry Group | Invested | 400 | 0 | 150
       | Value | 5,000 | 5,100 | 4,900
      Example Rail Parts | Invested | 410 | 0 | 220
       | Value | 2,600 | 2,500 | 2,700`,
    );
    expect(read.rows).toHaveLength(6);
    expect(read.rows.join(' ')).not.toContain('paidIn');
    expect(read.rows).toContain('asOf 2026-09-30 value 4900000.00');
    expect(read.said).toContain(
      'Rows 3 and 5 ("Invested") are not read: each amount is of one period, and no total to date.',
    );
  });

  it('reads them as what they are in the account of one fund', () => {
    const read = readList(
      `Example Growth Partners III, L.P.
       | Q1 2026 | Q2 2026 | Q3 2026
      Contributions | 400,000 | 0 | 150,000
      Distributions | 900,000 | 200,000 | 2,100,000
      NAV | 5,000,000 | 5,100,000 | 4,900,000`,
    );
    expect(read.as).toBe('statement');
    expect(read.rows[0]).toContain(
      'contributionsInPeriod 400000.00 distributionsInPeriod 900000.00',
    );
  });
});

describe('totals to date', () => {
  it.each([
    [
      'that mostly stay the same',
      `Paid-in capital ($m)
      Fund | Q3-25 | Q4-25 | Q1-26 | Q2-26
      Example Growth Partners III | 10.0 | 10.0 | 10.0 | 10.35
      Trial Buyout Fund IV | 8.0 | 8.0 | 9.2 | 9.2`,
      'paidIn 10350000.00',
    ],
    [
      'that only rise, under a title that says by quarter',
      `Paid-in capital by quarter ($m)
      Fund | Q3-25 | Q4-25 | Q1-26 | Q2-26
      Example Growth Partners III | 10.0 | 11.1 | 12.4 | 13.0
      Trial Buyout Fund IV | 8.0 | 8.6 | 9.2 | 10.1`,
      'paidIn 13000000.00',
    ],
    [
      'that were put right by a little',
      `Paid-in capital ($m)
      Fund | Q3-25 | Q4-25 | Q1-26 | Q2-26
      Example Growth Partners III | 10.0 | 11.1 | 10.9 | 13.0
      Trial Buyout Fund IV | 8.0 | 8.6 | 9.2 | 10.1`,
      'paidIn 10900000.00',
    ],
    [
      'of which one was put right by a lot',
      `Paid-in capital ($m)
      Fund | Jun-26 | Sep-26
      Example Growth Partners III | 10.0 | 10.0
      Trial Buyout Fund IV | 86.0 | 8.6
      Trial Summit Buyout V | 12.2 | 12.2
      Example Growth Partners IV | 21.4 | 21.4
      Trial Harbour Growth I | 3.0 | 3.5`,
      'paidIn 8600000.00',
    ],
    [
      'with the value under them',
      `Sample Beach Fund of Funds IV (US$ 000s)
      Fund | | Q1 2026 | Q2 2026 | Q3 2026
      Example Growth Fund III | Paid in | 4,000 | 4,000 | 4,150
       | Distributed | 900 | 1,200 | 2,100
       | NAV | 5,000 | 5,100 | 4,900
      Trial Buyout Fund IV | Paid in | 2,410 | 2,410 | 2,630
       | Distributed | 0 | 350 | 960
       | NAV | 2,600 | 2,500 | 2,700`,
      'paidIn 4150000.00 distributions 2100000.00 value 4900000.00',
    ],
    [
      'with the last one of them again beside them',
      `Fund | Paid in Mar-26 | Paid in Jun-26 | Paid in Sep-26 | Latest
      Example Growth Partners III | 1000000 | 1100000 | 1500000 | 1500000
      Trial Buyout Fund IV | 800000 | 900000 | 910000 | 910000`,
      'paidIn 1500000.00',
    ],
    [
      'with what they rose by beside them',
      `Sample Beach Fund of Funds IV (US$ 000s)
      Fund | | Q1 2026 | Q2 2026 | Q3 2026 | Change
      Example Growth Fund III | Paid in | 4,000 | 4,100 | 4,150 | 150
       | Distributed | 900 | 1,200 | 2,100 | 1,200
      Trial Buyout Fund IV | Paid in | 2,410 | 2,410 | 2,630 | 220
       | Distributed | 0 | 350 | 960 | 960`,
      'paidIn 4150000.00 distributions 2100000.00',
    ],
  ])('stay, %s', (_, lines, figure) => {
    const read = readList(lines);
    expect(read.said).not.toContain(LEFT_OUT);
    expect(read.rows.join('\n')).toContain(figure);
  });

  it.each([
    [
      'values, which fall as often as they rise',
      `NAV by quarter ($m)
      Company | Q3-25 | Q4-25 | Q1-26 | Q2-26
      Trial Foundry Group | 10.0 | 4.0 | 12.0 | 3.0
      Example Rail Parts | 8.0 | 2.0 | 9.2 | 1.0`,
      'value 12000000.00',
    ],
    [
      'a cost, which falls with a sale',
      `Cost by quarter ($m)
      Company | Q3-25 | Q4-25 | Q1-26 | Q2-26
      Trial Foundry Group | 10.0 | 10.0 | 4.0 | 4.0
      Example Rail Parts | 8.0 | 8.0 | 8.0 | 2.0`,
      'cost 4000000.00',
    ],
  ])('are not asked of %s', (_, lines, figure) => {
    expect(readList(lines).rows.join('\n')).toContain(figure);
  });

  it('are what moved in each period of a statement, where a person says that it is one', () => {
    const lines = `Paid-in capital ($m)
      Fund | Q3-25 | Q4-25 | Q1-26
      Example Growth Partners III | 10.0 | 2.0 | 10.0
      Trial Buyout Fund IV | 8.0 | 8.6 | 1.2`;
    expect(readList(lines).as).toBeNull();
    const chosen = { use: true, kind: 'statement' } as const;
    expect(readList(lines, 'Sheet1', 'Book.xlsx', chosen).rows).toContain(
      'contributionsInPeriod 2000000.00 asOf 2025-12-31',
    );
  });
});
