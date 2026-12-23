import { describe, expect, it } from 'vitest';
import { readList } from './payment-fixtures.js';

/*
 * Money that moves between a vehicle and its bank (decision 0041, D51). The log of a credit line
 * was read as the statements of a fund called "Subscription line", and a bank account as those of
 * a fund whose name was asked for.
 */

const NOTHING_READ = { as: null, rows: [] };

describe('money that moves at the bank', () => {
  const drawn = `
Date | Draw | Repayment | Balance | Purpose
2025-06-10 | 6000000 | | 6000000 | Bridge
2025-08-29 | | 6000000 | 0 | Repaid
2026-01-12 | 4000000 | | 4000000 | Bridge`;

  it('is not read from the log of a credit line, wherever that is said', () => {
    const { as, rows, said } = readList(
      `Subscription line, Sample Beach Co-Invest II\n\n${drawn.trim()}`,
    );
    expect({ as, rows }).toEqual(NOTHING_READ);
    expect(said).toContain(
      'By the title ("Subscription line, Sample Beach Co-Invest II") and its headings "Draw", "Repayment" and "Balance" this is a list of the loans of companies or vehicles.',
    );
    const typed = `
Date | Type | Amount
2025-06-10 | Drawdown | 6000000
2025-08-29 | Repayment | 6000000`;
    for (const [tab, file, lines] of [
      ['Sub line', 'Book.xlsx', drawn],
      ['Credit facility', 'Book.xlsx', drawn],
      ['Borrowings', 'Book.xlsx', drawn],
      ['Sheet1', 'Revolver SBCI II.xlsx', drawn],
      ['Sheet1', 'NAV facility 2026.xlsx', drawn],
      ['Sheet1', 'capital-call-line.csv', drawn],
      ['Credit facility', 'Book.xlsx', typed],
    ] as const) {
      const one = readList(lines, tab, file);
      expect(one, `${tab} of ${file}`).toMatchObject(NOTHING_READ);
      expect(one.said, `${tab} of ${file}`).toContain('this is a list of the loans of');
    }
  });

  it('is not read from a bank account, whose balance moves with each line', () => {
    const lines = (out: string, back: string): string => `
Account of Sample Beach Co-Invest II, L.P.

Date | Description | ${out} | ${back} | Balance
2026-09-01 | Opening balance | | | 1200000
2026-09-03 | Wire to escrow agent | 1000000 | | 200000
2026-09-14 | Bank fee | 45 | | 199955
2026-09-21 | Incoming wire | | 925000 | 1124955`;
    const byItsAmounts = readList(lines('Taken', 'Added'));
    expect(byItsAmounts).toMatchObject(NOTHING_READ);
    expect(byItsAmounts.said).toContain(
      'Column E moves with each line, by what columns C and D give',
    );
    const byItsWords = readList(lines('Debit', 'Credit'));
    expect(byItsWords).toMatchObject(NOTHING_READ);
    expect(byItsWords.said).toContain(
      'By its headings "Debit", "Credit" and "Balance" this is a list of what moved on a bank account.',
    );
  });

  it('is not read from what was borrowed and repaid, where no title says so', () => {
    const { as, rows, said } = readList(`
Date | Drawn | Repaid | Balance | Rate
2025-06-10 | 6000000 | | 6000000 | 6.3%
2025-08-29 | | 6000000 | 0 | 6.3%`);
    expect({ as, rows }).toEqual(NOTHING_READ);
    expect(said).toContain('this is a list of the loans of companies or vehicles.');
  });

  it('is told from what was lent to companies, and from a fund that lends', () => {
    const lent = readList(
      `
Date | Company | Drawn | Repaid
2025-06-10 | Trial Foundry Group | 6000000 |
2025-08-29 | Example Rail Parts | 2500000 |
2026-01-12 | Trial Foundry Group | | 1000000`,
      'Credit facilities',
    );
    expect(lent.as).toBe('cash_flow');
    expect(lent.rows).toHaveLength(3);
    const inFund = readList(`
Example NAV Facility Fund II, L.P.

Date | Type | Amount
2025-06-12 | Contribution | 6000000
2025-08-29 | Distribution | 1500000`);
    const toCompany = readList(`
Bridge loan of SBCI II to Trial Foundry Group (USD)

Date | Drawn | Repaid | Interest paid | Outstanding
2025-01-15 | 1500000 | | | 1500000
2025-04-15 | | | 33750 | 1500000
2025-07-15 | | 1500000 | 33750 | 0`);
    expect(toCompany.as).toBe('cash_flow');
    expect(toCompany.names).toEqual(Array(4).fill('Trial Foundry Group'));
    expect(inFund.as).toBe('cash_flow');
    expect(inFund.names).toEqual(Array(2).fill('Example NAV Facility Fund II, L.P.'));
    const fromLine = readList(`
Date | Company | Vehicle | Type | Amount | Paid from
2025-06-12 | Trial Foundry Group | Sample Beach Co-Invest II | Contribution | 6000000 | Credit line
2025-08-29 | Example Rail Parts | Sample Beach Co-Invest II | Contribution | 2500000 | Cash`);
    expect(fromLine.rows).toHaveLength(2);
  });

  it('is told from the accounts of a fund, whose balances are at the ends of quarters', () => {
    for (const [first, second] of [
      ['Contributions', 'Distributions'],
      ['Added', 'Taken out'],
    ] as const) {
      const { as, rows } = readList(`
Example Growth Partners III, L.P.

Period end | ${first} | ${second} | Closing balance
2025-12-31 | 6000000 | 0 | 6000000
2026-03-31 | 1500000 | 0 | 7500000
2026-06-30 | 0 | 500000 | 7000000`);
      expect(as, first).not.toBeNull();
      expect(rows, first).toHaveLength(3);
    }
  });

  it('is read as cash flows where the person says so', () => {
    const chosen = {
      use: true,
      kind: 'cash_flow' as const,
      fixed: { company: 'Trial Foundry Group' },
    };
    const { as, rows } = readList(drawn, 'Credit facility', 'Book.xlsx', chosen);
    expect(as).toBe('cash_flow');
    expect(rows).toEqual([
      '2025-06-10 contribution 6000000.00',
      '2025-08-29 distribution 6000000.00',
      '2026-01-12 contribution 4000000.00',
    ]);
  });
});
