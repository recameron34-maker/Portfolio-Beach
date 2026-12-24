import { describe, expect, it } from 'vitest';
import { readList } from './payment-fixtures.js';

/*
 * A log of wires is of everybody who is paid, and a signature is no payment (decision 0041, D51).
 * Every name and every figure here is made up.
 */

describe('a log of wires', () => {
  it.each([
    ['Outgoing wires, October 2026', 'Beneficiary', 'Ref'],
    ['October 2026', 'Beneficiary', 'Wire ref'],
    ['Payments September 2026', 'Payee', 'Bank ref'],
    ['Wire transfer report', 'Payee', 'Reference'],
  ])('gives what went to an investment, and no bill and no client: %s, %s', (title, whom, ref) => {
    const { rows, names, left, asked } = readList(
      `
${title}
Value date | From account | ${whom} | Amount | Ccy | Purpose | Approved 1 | ${ref}
2026-10-02 | FoF III operating | Example Growth Partners IV | 1850000 | USD | Capital call 13 | DA | W-1
2026-10-05 | CI II operating | Placeholder Audit LLP | 36000 | USD | Q3 review | DA | W-2
2026-10-08 | CI I distributions | Sample Teachers Plan | 4120000 | USD | Distribution 10 | DA | W-3`,
      'October',
    );
    expect(rows).toEqual(['2026-10-02 amount 1850000.00 flowType contribution']);
    expect(names.join()).toContain('Example Growth Partners IV');
    expect(left).toHaveLength(2);
    expect(asked).toEqual([]);
  });

  it.each([
    ['Wire transfer report', 'Description', 'Ref'],
    ['Outgoing payments', 'Details', 'Reference'],
    ['October 2026', 'Purpose', 'Bank ref'],
    ['Incoming wires', 'Narrative', 'Wire no.'],
  ])('is left out for what it is where nobody is named: %s, %s', (title, words, ref) => {
    const { as, said } = readList(
      `
${title}
Value date | From account | ${words} | Amount | Ccy | ${ref}
2026-10-05 | CI II operating | Audit Q3 | 36000 | USD | W-2
2026-10-08 | CI I distributions | Distribution 10 to clients | 4120000 | USD | W-3
2026-10-09 | CI I operating | Interest | 1200 | USD | W-4`,
      'October',
    );
    expect(as).toBeNull();
    expect(said).toContain('this is a list of what moved on a bank account');
  });

  it('is a list of cash flows where each line names its fund or its company', () => {
    for (const heading of ['Fund', 'Company']) {
      const { as, rows } = readList(
        `
Outgoing wires, October 2026
Value date | ${heading} | Vehicle | Type | Amount | Bank ref
2026-10-02 | Example Growth Partners IV | Sample Fund of Funds III | Capital call | 1850000 | W-1
2026-10-26 | Example Ridgeline Fund VI | Sample Fund of Funds III | Capital call | 1400000 | W-2`,
        'October',
      );
      expect(as).toBe('cash_flow');
      expect(rows[0]).toBe('2026-10-02 flowType contribution amount 1850000.00');
    }
  });
});

describe('a line that says something was signed or closed', () => {
  const list = (first: string, second: string): string => `
What happened after 30 September 2026
Date | What | Vehicle | Company | Amount
2026-10-30 | ${first} | Sample Co-Invest Fund III | Example Granite Foods | 20000000
2026-11-19 | ${second} | Sample Co-Invest Fund III | Trial Marble Foods | 17500000
2026-11-30 | Distribution received | Sample Co-Invest Fund II | Demo Cobalt Dental | 2600000`;

  it.each([
    ['First close of fund', 'Commitment letter signed'],
    ['Final closing of the fund', 'Side letter signed'],
    ['Commitment approved', 'Subscription agreement signed'],
  ])('is no payment: %s, %s', (first, second) => {
    const { rows, left, asked } = readList(list(first, second));
    expect(rows).toEqual(['2026-11-30 flowType distribution amount 2600000.00']);
    expect(left.join()).toContain(
      'something was signed or a fund was closed, and no money moved by that',
    );
    expect(asked).toEqual([]);
  });

  it('is one where the line says what was paid', () => {
    const { rows } = readList(list('Initial funding', 'Capital call'));
    expect(rows).toHaveLength(3);
  });
});

describe('a line that says a deal closed', () => {
  it.each(['First closing', 'Final close', 'Closing'])(
    'is a payment with its sign, where amounts go both ways: %s',
    (word) => {
      const { rows, left, asked } = readList(`
Trial Cedar Holdings
Date | Cash flow | Comment
2022-04-14 | -18500000 | ${word}
2023-06-30 | 925000 | Dividend
2025-03-28 | 3400000 | Partial sale
2026-09-30 | 29800000 | NAV`);
      expect(rows).toEqual([
        '2022-04-14 amount -18500000.00',
        '2023-06-30 amount 925000.00',
        '2025-03-28 amount 3400000.00',
        'asOf 2026-09-30 value 29800000.00',
      ]);
      expect(left.join()).toContain('It gives a value at a date, which is no cash flow.');
      expect(asked).toEqual([]);
    },
  );

  it('is asked about once where nothing but the word says what it is', () => {
    const { rows, asked } = readList(`
Trial Cedar Holdings
Date | Amount | Comment
2022-04-14 | 18500000 | First closing
2023-06-30 | 925000 | Dividend
2025-03-28 | 3400000 | Partial sale`);
    expect(rows.slice(1)).toEqual([
      '2023-06-30 amount 925000.00 flowType distribution',
      '2025-03-28 amount 3400000.00 flowType distribution',
    ]);
    expect(asked).toEqual(['flow_type:first closing']);
  });
});

describe('plain words for money that came back', () => {
  it.each([
    ['Call', 'Back to us'],
    ['Called', 'Paid back'],
    ['Invested', 'Received'],
    ['Paid in', 'Money back'],
    ['Paid to fund', 'Received from fund'],
    ['We paid', 'We received'],
  ])('are read beside what was paid: %s, %s', (out, back) => {
    const { rows, asked } = readList(`
Example Curlew Fund VII, L.P. in Demo Headland Fund of Funds II (USD)
Date | Event | ${out} | ${back}
2025-11-20 | Call 1 | 750000 |
2026-03-12 | Call 2 | 812500 |
2026-06-18 | Second close, money back | | 412500`);
    expect(rows).toEqual([
      '2025-11-20 flowType contribution contribution 750000.00',
      '2026-03-12 flowType contribution contribution 812500.00',
      '2026-06-18 flowType distribution distribution 412500.00',
    ]);
    expect(asked).toEqual([]);
  });
});
