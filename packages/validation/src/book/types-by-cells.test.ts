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
        ]);
        expect(left, which).toEqual(['4: It gives a value at a date, which is no cash flow.']);
        expect(asked, which).toEqual([]);
      }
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
});
