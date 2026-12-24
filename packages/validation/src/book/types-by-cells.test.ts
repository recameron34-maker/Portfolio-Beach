import { describe, expect, it } from 'vitest';
import { readList } from './payment-fixtures.js';

/*
 * The column that says what each line of a ledger is, under any heading (decision 0041, D51). In
 * the working of an IRR it is often called "What" or "Comment". Its cells were kept as a remark,
 * so the fair value of today was recorded as money received.
 */

const ledger = (heading: string, words: readonly string[]): string => `
Date | Company | Vehicle | ${heading} | Amount
2021-03-15 | Trial Cedar Holdings | Sample Beach Co-Invest II | ${words[0] ?? ''} | -18000000
2023-07-03 | Trial Cedar Holdings | Sample Beach Co-Invest II | ${words[1] ?? ''} | 925000
2026-09-30 | Trial Cedar Holdings | Sample Beach Co-Invest II | ${words[2] ?? ''} | 37300000`;

describe('a column whose cells say what each line of a ledger is', () => {
  it('gives the type, whatever it is called, and shows the value of today', () => {
    for (const heading of ['What', 'Comment', 'Detail', 'Transaction', 'Remarks', 'Nature', ''])
      for (const words of [
        ['Contribution', 'Distribution', 'Fair value'],
        ['Capital call 1', 'Dividend', 'NAV'],
        ['CALL', 'DIST', 'Q3 mark'],
      ]) {
        const { as, rows, asked, left } = readList(ledger(heading, words));
        const which = `${heading} over ${words.join(', ')}`;
        expect(as, which).toBe('cash_flow');
        expect(rows, which).toEqual([
          '2021-03-15 flowType contribution amount -18000000.00',
          '2023-07-03 flowType distribution amount 925000.00',
          'asOf 2026-09-30 value 37300000.00',
        ]);
        expect(left, which).toEqual([
          '4: It gives a value at a date, which is no cash flow. "Sheet1, our value" reads it.',
        ]);
        expect(asked, which).toEqual([]);
      }
  });

  it('gives the type where it stands first and has no heading, and is no list of companies', () => {
    const flows = [
      'Contributions | 2025-03-14 | 9000000',
      'Contributions | 2025-07-02 | 1000000',
      'Distributions | 2026-02-19 | 4000000',
    ].join('\n');
    const { names, rows, asked } = readList(`
Trial Cedar Holdings: cash flows (USD)
 | Date | Amount
${flows}`);
    expect(names).toEqual(Array(3).fill('Trial Cedar Holdings'));
    expect(rows).toEqual([
      '2025-03-14 flowType contribution amount 9000000.00',
      '2025-07-02 flowType contribution amount 1000000.00',
      '2026-02-19 flowType distribution amount 4000000.00',
    ]);
    expect(asked).toEqual([]);
  });

  it('leaves the lines to the fund or the company over them', () => {
    for (const [over, another] of [
      ['Example Ridgeline Fund VI', 'Mock Tarn Energy Fund II'],
      ['Example Ridgeline Fund VI, L.P.', 'Trial Growth Partners III'],
      ['Trial Cedar Holdings', 'Mock Birch Group'],
    ] as const)
      for (const heading of ['Type', '']) {
        const { names, asked } = readList(`
Cash flows since inception (USD)
${heading} | Date | Amount
${over}
Contributions | 2025-03-14 | 2500000
Distributions | 2026-02-19 | 750000
${another}
Contributions | 2025-03-14 | 1500000
Distributions | 2026-02-19 | 2000000`);
        expect(names, `${heading} under ${over}`).toEqual([over, over, another, another]);
        expect(asked, `${heading} under ${over}`).toEqual([]);
      }
  });

  it('asks whose payments they are where our own vehicle stands over them', () => {
    const { names, asked } = readList(`
Cash flows since inception (USD)
Type | Date | Amount
Sample Beach Co-Invest I
Contributions | 2025-03-14 | 2500000
Distributions | 2026-02-19 | 750000`);
    expect(names).toEqual(Array(2).fill('Sample Beach Co-Invest I'));
    expect(asked).toEqual(['company']);
  });

  it('stays a remark where the lines say other things', () => {
    const { rows, left } = readList(
      ledger('Comment', ['First closing', 'After the refinancing', 'Sold to a strategic buyer']),
    );
    expect(rows).toEqual([
      '2021-03-15 amount -18000000.00',
      '2023-07-03 amount 925000.00',
      '2026-09-30 amount 37300000.00',
    ]);
    expect(left).toEqual([]);
  });

  it('stays what it is where it says how far a payment has got', () => {
    const { rows, said } = readList(`
Date | Fund | Vehicle | Status | Type | Amount
2026-01-23 | Example Growth Partners III | Sample Beach Fund II | Funded | Call | 2450000
2026-04-09 | Trial Buyout Fund IV | Sample Beach Fund II | Received | Distribution | 1900000`);
    expect(rows).toEqual([
      '2026-01-23 flowType contribution amount 2450000.00',
      '2026-04-09 flowType distribution amount 1900000.00',
    ]);
    expect(said).toContain('Column D, "Status", is not read');
  });

  it('does not take the place of a column that is called the type and gives one', () => {
    const { rows } = readList(`
Date | Company | Vehicle | Type | Amount | Comment
2021-03-15 | Trial Cedar Holdings | Sample Beach Co-Invest II | Contribution | 18000000 | Call
2023-07-03 | Trial Cedar Holdings | Sample Beach Co-Invest II | Distribution | 925000 | Dividend`);
    expect(rows).toEqual([
      '2021-03-15 flowType contribution amount 18000000.00',
      '2023-07-03 flowType distribution amount 925000.00',
    ]);
  });

  it('takes the place of a column that is called the type and says something else', () => {
    const { rows } = readList(`
Date | Company | Vehicle | Type | Amount | Comment
2021-03-15 | Trial Cedar Holdings | Sample Beach Co-Invest II | Common shares | 18000000 | Contribution
2023-07-03 | Trial Cedar Holdings | Sample Beach Co-Invest II | Common shares | 925000 | Distribution`);
    expect(rows).toEqual([
      '2021-03-15 amount 18000000.00 flowType contribution',
      '2023-07-03 amount 925000.00 flowType distribution',
    ]);
  });

  it('makes the working of an IRR a list of payments, with each call and the value of today by name', () => {
    const working = `
Example Growth Partners III

Date | Description | Amount | Cumulative
2018-05-15 | Call 1 | -4000000 | -4000000
2018-11-20 | Call 2 | -3600000 | -7600000
2021-12-15 | Dist 1 | 6200000 | -1400000
2026-09-30 | NAV | 16200000 | 14800000

IRR | 16.1%`;
    const { as, rows, left, asked } = readList(working);
    expect(as).toBe('cash_flow');
    expect(rows).toEqual([
      '2018-05-15 flowType contribution amount -4000000.00',
      '2018-11-20 flowType contribution amount -3600000.00',
      '2021-12-15 flowType distribution amount 6200000.00',
      'asOf 2026-09-30 value 16200000.00',
    ]);
    expect(left).toEqual([
      '7: It gives a value at a date, which is no cash flow. "Sheet1, our value" reads it.',
      '9: It is worked out from other rows.',
    ]);
    expect(asked).toEqual([]);
  });

  it('does so where most of the money moved on the last day of a quarter', () => {
    const { as, rows } = readList(`
Trial Buyout Fund IV

Date | Description | Amount | Cumulative
2018-05-15 | Call 1 | -2250000 | -2250000
2019-06-28 | Call 2 | -6350000 | -8600000
2020-09-30 | Call 3 | -4000000 | -12600000
2021-12-31 | Dist 1 | 5900000 | -6700000
2023-03-31 | Call 4 | -2000000 | -8700000
2026-07-15 | Dist 2 | 3500000 | -5200000
2026-09-30 | NAV | 8100000 | 2900000

IRR | 14.7%`);
    expect(as).toBe('cash_flow');
    expect(rows).toHaveLength(6);
    expect(rows.at(-1)).toBe('2026-07-15 flowType distribution amount 3500000.00');
  });

  it('makes a ledger one of payments whose types are words of an account too', () => {
    const { as, rows } = readList(`
Date | Company | Vehicle | Type | Amount | Comment
2022-04-14 | Trial Cedar Holdings | Sample Beach Co-Invest II | Capital call | (18500000) | First closing
2023-06-30 | Trial Cedar Holdings | Sample Beach Co-Invest II | Distribution | 925000 | Dividend
2024-10-07 | Example Rail Parts | Sample Beach Co-Invest II | Capital call | (8000000) |
2025-03-28 | Trial Cedar Holdings | Sample Beach Co-Invest II | Sale | 3400000 | 10% of our shares`);
    expect(as).toBe('cash_flow');
    expect(rows).toHaveLength(4);
    expect(rows.at(-1)).toBe('2025-03-28 flowType distribution amount 3400000.00');
  });

  it('leaves accounts at their quarter ends what they are, one line for each figure', () => {
    const { as, rows } = readList(`
Date | Fund | Item | Amount
2026-06-30 | Example Growth Partners III | Contributions | 2450000
2026-06-30 | Example Growth Partners III | Distributions | 500000
2026-06-30 | Example Growth Partners III | NAV | 21000000
2026-09-30 | Example Growth Partners III | Contributions | 1540000
2026-09-30 | Example Growth Partners III | Distributions | 0
2026-09-30 | Example Growth Partners III | NAV | 23000000`);
    expect(as).toBe('statement');
    expect(rows).toHaveLength(2);
  });
});
