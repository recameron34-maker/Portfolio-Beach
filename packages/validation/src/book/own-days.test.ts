import { describe, expect, it } from 'vitest';
import { drawnSheet, readSheets } from './fixtures.js';
import { readList } from './payment-fixtures.js';

/*
 * "Call date, Call amount, Dist. date, Dist. amount": a line with two payments, each with a day of
 * its own. One day for both would put one of them years from where it belongs.
 */

describe('two payments on a line, each with its own day', () => {
  const FLOWS = [
    '2021-06-15 contribution 3750000.00',
    '2025-12-19 distribution 2020000.00',
    '2022-02-11 contribution 1000000.00',
    '2023-04-03 contribution 3000000.00',
    '2024-06-28 distribution 400000.00',
  ];

  it.each([
    ['Fund | Call date | Call amount | Dist. date | Dist. amount'],
    ['Fund | Contribution date | Contribution | Distribution date | Distribution'],
    ['Fund | Date called | Amount called | Date distributed | Amount distributed'],
    ['Fund | Paid on | Paid | Received on | Received'],
    ['Fund | Drawdown date | Drawn down | Date received | Received'],
    ['FUND | DATE | CALLED | DATE | DISTRIBUTED'],
  ])('%s', (headings) => {
    const { as, rows, asked, said } = readList(`
${headings}
Example Growth Partners IV | 2021-06-15 | 3750000 | 2025-12-19 | 2020000
Example Growth Partners IV | 2022-02-11 | 1000000 | |
Trial Secondaries Fund II | 2023-04-03 | 3000000 | 2024-06-28 | 400000`);
    expect(as).toBe('cash_flow');
    expect(rows).toEqual(FLOWS);
    expect(asked).toEqual([]);
    expect(said).toContain(
      'A line gives two payments, each with its own day: the amount in column C is of the day in column B, and the amount in column E is of the day in column D.',
    );
  });

  it('goes by the words where the days stand behind the amounts', () => {
    const { rows } = readList(`
Example Growth Partners IV

Call amount | Called on | Distribution amount | Distributed on | Remark
3750000 | 2021-06-15 | 2020000 | 2025-12-19 |
1000000 | 2022-02-11 | 0 | |
3000000 | 2023-04-03 | 400000 | 2024-06-28 |`);
    expect(rows).toEqual(FLOWS);
  });

  it('takes the day the money moved where the notice has a column too', () => {
    const { rows } = readList(`
Fund | Call date | Paid on | Called | Distribution date | Distributed
Example Growth Partners IV | 2021-06-01 | 2021-06-15 | 3750000 | 2025-12-19 | 2020000
Trial Secondaries Fund II | 2023-03-20 | 2023-04-03 | 3000000 | 2024-06-28 | 400000`);
    expect(rows).toEqual([FLOWS[0], FLOWS[1], FLOWS[3], FLOWS[4]]);
  });

  it('keeps one day for both where a person left the other out', () => {
    const lines = `
Fund | Call date | Call amount | Dist. date | Dist. amount
Example Growth Partners IV | 2021-06-15 | 3750000 | 2025-12-19 | 2020000`;
    const choose = (columns: Record<string, string | null>): string[] =>
      readList(lines, 'Sheet1', 'Book.xlsx', { use: true, kind: 'cash_flow', columns }).rows;
    expect(choose({ B: 'date', D: null })).toEqual([
      '2021-06-15 contribution 3750000.00 distribution 2020000.00',
    ]);
    expect(choose({ B: 'date' })).toEqual([FLOWS[0], FLOWS[1]]);
  });

  it('says so where a day has no amount beside it', () => {
    const { rows, said } = readList(`
Fund | Call date | Call amount | Dist. date | Dist. amount
Example Growth Partners IV | 2021-06-15 | 3750000 | 2027-06-30 |
Trial Secondaries Fund II | 2023-04-03 | 3000000 | 2024-06-28 | 400000`);
    expect(rows).toEqual([FLOWS[0], FLOWS[3], FLOWS[4]]);
    expect(said).toContain('1 cell holds no figure (E2), so nothing is recorded for its date.');
  });

  it('says which day is missing', () => {
    const { rows } = readSheets(
      drawnSheet(
        'Sheet1',
        `
Fund | Call date | Call amount | Dist. date | Dist. amount
Example Growth Partners IV | 2021-06-15 | 3750000 | | 2020000
Trial Secondaries Fund II | 2023-04-03 | 3000000 | 2024-06-28 | 400000
`,
      ),
    );
    expect(rows).toHaveLength(4);
    expect(rows.map(({ findings }) => findings.map(({ message }) => message))).toEqual([
      [],
      ['Date is missing. Cell D2 is empty.'],
      [],
      [],
    ]);
  });
});

describe('a fee on a line with two payments', () => {
  const read = (headings: string): { rows: string[]; said: string } =>
    readList(`
${headings}
Example Growth Partners IV | 2021-06-15 | 3750000 | 50000 | 2025-12-19 | 2020000`);

  it('is of the payment it stands beside', () => {
    const { rows } = read('Fund | Call date | Call amount | Fees | Dist. date | Dist. amount');
    expect(rows).toEqual([
      '2021-06-15 contribution 3750000.00 fee 50000.00',
      '2025-12-19 distribution 2020000.00',
    ]);
  });

  it('is left out where nothing says which of the two it is of', () => {
    const { rows, said } = readList(`
Fund | Call date | Call amount | Dist. date | Dist. amount | Fees
Example Growth Partners IV | 2021-06-15 | 3750000 | 2025-12-19 | 2020000 | 50000`);
    expect(rows).toEqual([
      '2021-06-15 contribution 3750000.00',
      '2025-12-19 distribution 2020000.00',
    ]);
    expect(said).toContain(
      'Column F, "Fees", is not read: nothing says which of the two days of its line it is of.',
    );
  });

  it('is of the money that came back where it can be called again', () => {
    const { rows } = readList(`
Fund | Call date | Call amount | Dist. date | Dist. amount | Recallable
Example Growth Partners IV | 2021-06-15 | 3750000 | 2025-12-19 | 2020000 | 50000`);
    expect(rows[1]).toBe('2025-12-19 distribution 2020000.00 recallable 50000.00');
  });
});

describe('two lists beside each other', () => {
  it('gives each payment the name in its own list', () => {
    const { as, rows, names, said } = readList(`
Date | Company | Called | Date | Company | Received
2022-04-14 | Trial Foundry Group | 18500000 | 2023-06-30 | Trial Foundry Group | 925000
2022-11-03 | Example Rail Parts | 12000000 | 2024-08-22 | Sample Harbor Foods | 3050000
2023-09-18 | Sample Harbor Foods | 15250000 | 2025-03-28 | Trial Foundry Group | 3400000`);
    expect(as).toBe('cash_flow');
    expect(rows).toEqual([
      '2022-04-14 contribution 18500000.00',
      '2023-06-30 distribution 925000.00',
      '2022-11-03 contribution 12000000.00',
      '2024-08-22 distribution 3050000.00',
      '2023-09-18 contribution 15250000.00',
      '2025-03-28 distribution 3400000.00',
    ]);
    expect(names).toEqual([
      'Trial Foundry Group',
      'Trial Foundry Group',
      'Example Rail Parts',
      'Sample Harbor Foods',
      'Sample Harbor Foods',
      'Trial Foundry Group',
    ]);
    expect(said).not.toContain('gives the company already');
  });

  it('knows them by the words over them, and leaves out the total of each', () => {
    const { rows, names, left } = readList(`
Sample Beach Fund of Funds III, L.P.

Contributions | | | | Distributions | |
Date | Fund | USD | | Date | Fund | USD
2021-06-15 | Example Growth Partners IV | 3750000 | | 2022-12-20 | Trial Harbour Partners III | 1100000
2022-03-15 | Trial Harbour Partners III | 6000000 | | 2025-12-19 | Example Growth Partners IV | 2020000
2024-05-06 | Trial Summit Buyout V | 1200000 | | | |
Total | | 10950000 | | Total | | 3120000`);
    expect(rows).toEqual([
      '2021-06-15 contribution 3750000.00',
      '2022-12-20 distribution 1100000.00',
      '2022-03-15 contribution 6000000.00',
      '2025-12-19 distribution 2020000.00',
      '2024-05-06 contribution 1200000.00',
    ]);
    const vehicle = 'Sample Beach Fund of Funds III, L.P.';
    expect(names).toEqual([
      `Example Growth Partners IV / ${vehicle}`,
      `Trial Harbour Partners III / ${vehicle}`,
      `Trial Harbour Partners III / ${vehicle}`,
      `Example Growth Partners IV / ${vehicle}`,
      `Trial Summit Buyout V / ${vehicle}`,
    ]);
    expect(left).toEqual(['8: It is a total of other rows.']);
  });

  it('takes them the other way round, with the day behind the amount', () => {
    const { rows, names } = readList(`
Company | Received | Date | Company | Paid | Date
Trial Foundry Group | 925000 | 2023-06-30 | Trial Foundry Group | 18500000 | 2022-04-14
Sample Harbor Foods | 3050000 | 2024-08-22 | Example Rail Parts | 12000000 | 2022-11-03`);
    expect(rows).toEqual([
      '2023-06-30 distribution 925000.00',
      '2022-04-14 contribution 18500000.00',
      '2024-08-22 distribution 3050000.00',
      '2022-11-03 contribution 12000000.00',
    ]);
    expect(names[3]).toBe('Example Rail Parts');
  });
});

describe('one payment on a line', () => {
  it.each([
    [
      'with the day of its notice and the day it was paid',
      `
Fund | Call date | Payment date | Call amount | Dist. amount
Example Growth Partners IV | 2021-06-01 | 2021-06-15 | 3750000 |
Example Growth Partners IV | 2025-12-10 | 2025-12-19 | | 2020000`,
      ['2021-06-15 contribution 3750000.00', '2025-12-19 distribution 2020000.00'],
    ],
    [
      'with one day for what was paid and what came back',
      `
Date | Fund | Called | Distributed
2021-06-15 | Example Growth Partners IV | 3750000 | 0
2025-12-19 | Example Growth Partners IV | 0 | 2020000`,
      [
        '2021-06-15 contribution 3750000.00 distribution 0.00',
        '2025-12-19 contribution 0.00 distribution 2020000.00',
      ],
    ],
  ])('keeps one day, %s', (_, lines, rows) => {
    expect(readList(lines).rows).toEqual(rows);
  });

  it.each([
    [
      'holding',
      'investments with the days they were bought and sold',
      `
Company | Vehicle | Entry date | Cost | Exit date | Proceeds
Trial Foundry Group | Sample Beach Co-Invest II | 2019-06-15 | 3750000 | 2025-12-19 | 9020000
Example Rail Parts | Sample Beach Co-Invest II | 2020-03-15 | 6000000 | |`,
    ],
    [
      'holding',
      'investments with the day of each and the day of the value',
      `
Company | Vehicle | Date | Invested | Date | Value
Trial Foundry Group | Sample Beach Co-Invest II | 2019-06-15 | 3750000 | 2026-09-30 | 9020000
Example Rail Parts | Sample Beach Co-Invest II | 2020-03-15 | 6000000 | 2026-09-30 | 7000000`,
    ],
    [
      'statement',
      'totals with the first day of one and the last of the other',
      `
Fund | First call | Called | Last distribution | Distributed | NAV
Example Growth Partners IV | 2021-06-15 | 21350000 | 2025-12-19 | 4000000 | 24000000
Trial Summit Buyout V | 2022-03-15 | 12200000 | 2026-03-20 | 500000 | 14000000`,
    ],
    [
      'commitment',
      'commitments with the day of the last call',
      `
Fund | Commitment date | Commitment | Call date | Called
Example Growth Partners IV | 2020-06-15 | 25000000 | 2021-06-15 | 21350000
Trial Summit Buyout V | 2022-01-15 | 20000000 | 2022-03-15 | 12200000`,
    ],
    [
      'notice',
      'notices with the day of the call and the day it is due',
      `
Fund | Vehicle | Call date | Due date | Amount
Example Growth Partners IV | Sample Beach Fund II | 2021-06-01 | 2021-06-15 | 3750000
Trial Summit Buyout V | Sample Beach Fund II | 2022-03-01 | 2022-03-15 | 1200000`,
    ],
  ])('stays a %s: %s', (kind, _, lines) => {
    const { as, rows, said } = readList(lines);
    expect(as).toBe(kind);
    expect(rows).toHaveLength(2);
    expect(said).not.toContain('gives two payments');
  });

  it('is not made of what our clients paid and got', () => {
    const { as } = readList(`
Client | Vehicle | Call date | Call amount | Dist. date | Dist. amount
Sample Teachers Plan | Sample Beach Fund II | 2021-06-15 | 3750000 | 2025-12-19 | 2020000`);
    expect(as).toBeNull();
  });
});
