import { describe, expect, it } from 'vitest';
import { readList } from './payment-fixtures.js';

/*
 * A ledger with a column for each way the money goes (decision 0041, D51). "Equity invested" and
 * "Proceeds received" over the lines of a ledger were read as holdings, with every payment of a
 * company added up; beside "Invested" a column called "Returned" was left out, and with it all
 * that ever came back.
 */

const ledger = (paid: string, back: string): string => `
Date | Company | Vehicle | ${paid} | ${back}
2022-04-14 | Trial Cedar Holdings | Sample Beach Co-Invest II | 18500000 |
2022-11-03 | Example Rail Parts | Sample Beach Co-Invest II | 12000000 |
2023-06-30 | Trial Cedar Holdings | Sample Beach Co-Invest II | | 925000
2024-02-09 | Example Rail Parts | Sample Beach Co-Invest II | 2500000 |`;
const FLOWS = [
  '2022-04-14 contribution 18500000.00',
  '2022-11-03 contribution 12000000.00',
  '2023-06-30 distribution 925000.00',
  '2024-02-09 contribution 2500000.00',
];

describe('a ledger with a column for each way the money goes', () => {
  it('reads each line as what was paid or what came back', () => {
    for (const [paid, back] of [
      ['Equity invested', 'Proceeds received'],
      ['Invested', 'Returned'],
      ['INVESTED', 'RETURNED'],
      ['Contr.', 'Dist.'],
      ['Bought', 'Sold'],
      ['Purchases', 'Sales'],
      ['Payments (USD)', 'Receipts (USD)'],
      ['Capital called', 'Capital returned'],
      ['Drawn', 'Repaid'],
      ['Amount paid', 'Amount received'],
      ['Outflow', 'Inflow'],
      ['Contributions', 'Realisations'],
    ] as const) {
      const which = `${paid} and ${back}`;
      const { as, rows, asked } = readList(ledger(paid, back));
      expect(as, which).toBe('cash_flow');
      expect(rows, which).toEqual(FLOWS);
      expect(asked, which).toEqual([]);
    }
  });

  it('reads the two sides of an account where the investments begin with what was paid', () => {
    for (const [paid, back] of [
      ['Debit', 'Credit'],
      ['DR', 'CR'],
      ['Money out', 'Money in'],
      ['Out', 'In'],
      ['Withdrawals', 'Deposits'],
      ['Paid in', 'Paid out'],
    ] as const) {
      const which = `${paid} and ${back}`;
      const { as, rows, said } = readList(ledger(paid, back));
      expect(as, which).toBe('cash_flow');
      expect(rows, which).toEqual(FLOWS);
      expect(said, which).toContain(`"${back}", is read as the distribution. Check that`);
    }
  });

  it('asks which side is which where they do not', () => {
    for (const [first, second] of [
      ['Credit', 'Debit'],
      ['Money in', 'Money out'],
      ['Paid out', 'Paid in'],
    ] as const) {
      const which = `${first} and ${second}`;
      const { as, rows, said } = readList(ledger(first, second));
      expect(as, which).toBeNull();
      expect(rows, which).toEqual([]);
      expect(said, which).toContain(
        `Columns D and E, "${first}" and "${second}", are money paid and money received, and nothing on the sheet settles which is which`,
      );
    }
  });

  it('takes the second from what a person said of the first', () => {
    const lines = ledger('Credit', 'Debit');
    for (const columns of [{ D: 'contribution' }, { E: 'distribution' }]) {
      const chosen = { use: true, columns };
      const { as, rows } = readList(lines, 'Sheet1', 'Book.xlsx', chosen);
      expect(as).toBe('cash_flow');
      expect(rows).toEqual(FLOWS);
    }
  });

  it('gives what a loan pays beside what is repaid a cash flow of its own', () => {
    const { as, rows } = readList(`
Bridge loan to Trial Foundry Group (USD)

Date | Drawn | Repaid | Interest paid | Outstanding
2024-01-15 | 1500000 | | | 1500000
2024-04-15 | | | 33750 | 1500000
2024-07-15 | | 1500000 | 33750 | 0`);
    expect(as).toBe('cash_flow');
    expect(rows).toEqual([
      '2024-01-15 contribution 1500000.00',
      '2024-04-15 distribution 33750.00',
      '2024-07-15 distribution 1500000.00',
      '2024-07-15 distribution 33750.00',
    ]);
  });

  it('leaves a list of holdings one, also where only one of them has given something back', () => {
    for (const value of ['', ' | 29800000']) {
      const { as, rows } = readList(`
Company | Vehicle | Invested on | Invested | Returned${value === '' ? '' : ' | Value'}
Trial Cedar Holdings | Sample Beach Co-Invest II | 2022-04-14 | 18500000 | 4325000${value}
Example Rail Parts | Sample Beach Co-Invest II | 2022-11-03 | 14500000 |${value === '' ? '' : ' | 21450000'}`);
      expect(as).toBe('holding');
      expect(rows[0]).toContain('entryDate 2022-04-14 paidIn 18500000.00 distributions 4325000.00');
    }
  });

  it('takes no journal for payments, and no trial balance', () => {
    const journal = readList(`
Date | Company | Account | Debit | Credit
2022-04-14 | Trial Cedar Holdings | Investments at cost | 18500000 |
2022-04-14 | Trial Cedar Holdings | Bank | | 18500000
2023-06-30 | Trial Cedar Holdings | Bank | 925000 |
2023-06-30 | Trial Cedar Holdings | Dividend income | | 925000`);
    expect(journal.as).not.toBe('cash_flow');
    const balance = readList(`
Account | Debit | Credit
Investments at cost | 130000000 |
Bank | 1200000 |
Capital | | 131200000`);
    expect(balance.as).not.toBe('cash_flow');
  });
});
