import { describe, expect, it } from 'vitest';
import { readList } from './payment-fixtures.js';
import { namesPayments } from './payments.js';

/*
 * Whether a list is one of payments (decision 0041, D51). Taken for a list of holdings or of
 * commitments, what was paid in October becomes all that was ever paid in or promised, and every
 * return and every open commitment the portal shows is wrong.
 */

describe('a list of payments of co-investments', () => {
  it('is read by the day of each, with the fee beside it', () => {
    const { as, rows, asked, said } = readList(
      `
Contributions to co-investments (USD) | | | | |
 | | | | |
Date | Company | Vehicle | Contribution | Fees | Total
2026-03-20 | Sample Harbor Foods | Sample Beach Co-Invest II | 27500000 | 137500 | 27637500
2026-03-20 | Sample Harbor Foods | Demo Shore SMA | 11400000 | 57000 | 11457000
2026-06-15 | Example Rail Parts | Sample Beach Co-Invest I | 750000 | | 750000`,
      'Contributions',
      'Contributions.xlsx',
    );
    expect(as).toBe('cash_flow');
    expect(rows).toEqual([
      '2026-03-20 contribution 27500000.00 fee 137500.00',
      '2026-03-20 contribution 11400000.00 fee 57000.00',
      '2026-06-15 contribution 750000.00',
    ]);
    expect(asked).toEqual([]);
    expect(said).toContain('Column F, "Total", is not read: it adds up columns D and E');
  });

  it('is one of requests and of what was funded on them, and the open ones are no payments yet', () => {
    const { as, rows, left } = readList(
      `
Company | Vehicle | Requested on | Requested | Purpose | Decision | Funded on | Funded
Trial Cedar Labs | Sample Beach Co-Invest I | 2026-01-12 | 1200000 | Series C extension | Yes | 2026-03-02 | 1125000
Demo Lakeside Hotels | Sample Beach Co-Invest I | 2026-04-20 | 2000000 | Liquidity | Declined | |
Example Rail Parts | Sample Beach Co-Invest I | 2026-05-04 | 750000 | Add-on | Yes | 2026-06-15 | 750000
Sample Harbor Foods | Sample Beach Co-Invest I | 2026-06-01 | 900000 | Add-on | Yes | |`,
      'Follow-ons',
    );
    expect(as).toBe('cash_flow');
    expect(rows).toEqual([
      '2026-03-02 contribution 1125000.00',
      '2026-06-15 contribution 750000.00',
    ]);
    expect(left).toEqual([
      '3: Its decision is "Declined".',
      '5: It gives neither a day nor an amount, so nothing has been paid on it.',
    ]);
  });

  it('stays one of holdings where each investment is there once, with what it cost and is worth', () => {
    const holdings = [
      `
Company | Vehicle | Investment date | Invested | Ownership
Sample Harbor Foods | Sample Beach Co-Invest II | 2024-03-20 | 27500000 | 12.5%
Example Rail Parts | Sample Beach Co-Invest I | 2021-11-19 | 13500000 | 8%`,
      `
Company | Vehicle | Date invested | Cost | Value
Sample Harbor Foods | Sample Beach Co-Invest II | 2024-03-20 | 27500000 | 30000000
Example Rail Parts | Sample Beach Co-Invest I | 2021-11-19 | 13500000 | 21000000`,
      `
Company | Vehicle | Date funded | Paid in | Value | Status
Sample Harbor Foods | Sample Beach Co-Invest II | 2024-03-20 | 27500000 | 30000000 | Active
Example Rail Parts | Sample Beach Co-Invest I | 2021-11-19 | 13500000 | 21000000 | Active`,
      `
Company | Vehicle | Funded on | Funded amount | Ownership | Board seat
Sample Harbor Foods | Sample Beach Co-Invest II | 2024-03-20 | 27500000 | 12.5% | Yes
Example Rail Parts | Sample Beach Co-Invest I | 2021-11-19 | 13500000 | 8% | No`,
      `
Company | Vehicle | First invested | Cost | Value | MOIC
Sample Harbor Foods | Sample Beach Co-Invest II | 2024-03-20 | 27500000 | 30000000 | 1.09
Example Rail Parts | Sample Beach Co-Invest I | 2021-11-19 | 13500000 | 21000000 | 1.56`,
    ];
    for (const lines of holdings) {
      const { as, rows } = readList(lines);
      expect(as, lines).toBe('holding');
      expect(rows[0], lines).toContain('entryDate 2024-03-20');
    }
  });
});

describe('a list of payments of funds', () => {
  const COMMITTED = `
Vehicle | Fund | Amount
Sample Beach Fund II | Example Growth Partners III | 10000000
Sample Beach Fund II | Trial Buyout Fund IV | 8000000
Demo Shore SMA | Example Growth Partners III | 12000000`;

  it('is not read as commitments where nothing gives the day, and says what shows it', () => {
    const { as, rows, said } = readList(COMMITTED, 'Wires');
    expect(as).toBeNull();
    expect(rows).toEqual([]);
    expect(said).toBe(
      'The amounts look like payments, because it is called "Wires", and not like commitments. No column gives the day each was paid, so nothing is read. Add the day on each line, or say that the rows are cash flows and give the day once for them all.',
    );
    const remarks = readList(`
Vehicle | Fund | Amount | Comment
Sample Beach Fund II | Example Growth Partners III | 1820000 | Distribution declared 28 September
Sample Beach Fund II | Trial Buyout Fund IV | 1250000 | Call due 2 October
Demo Shore SMA | Example Growth Partners III | 2250000 | Call due 15 October`);
    expect(remarks.as).toBeNull();
    expect(remarks.said).toContain('because column D says so of the lines');
  });

  it('stays one of commitments under its own name, or under none', () => {
    for (const name of ['Commitments', 'Sheet1', 'Funds', 'Primary funds']) {
      const { as, rows } = readList(COMMITTED, name);
      expect(as, name).toBe('commitment');
      expect(rows, name).toEqual([
        'committed 10000000.00',
        'committed 8000000.00',
        'committed 12000000.00',
      ]);
    }
  });

  it('stays one of commitments with the day each was made, and asks nothing where the tab says so', () => {
    const dated = `
Vehicle | Fund | Date | Amount
Sample Beach Fund II | Example Growth Partners III | 2021-03-15 | 10000000
Sample Beach Fund II | Trial Buyout Fund IV | 2022-06-30 | 8000000
Demo Shore SMA | Example Growth Partners III | 2021-03-15 | 12000000`;
    const { as, rows } = readList(dated, 'Fund commitments');
    expect(as).toBe('commitment');
    expect(rows[0]).toBe('commitmentDate 2021-03-15 committed 10000000.00');
    const closed = readList(dated.replace('| Date |', '| Closing date |'));
    expect(closed.as).toBe('commitment');
  });

  it('is one of payments and no statements where the days are ordinary ones', () => {
    const { as, rows } = readList(
      `
Fund | Due | Paid on | Contribution | Distribution
Example Growth Partners III | 2026-01-23 | 2026-01-21 | 2450000 |
Trial Buyout Fund IV | 2026-05-18 | 2026-05-18 | 1800000 |
Trial Buyout Fund IV | | 2026-04-09 | | 3310250`,
      '2026',
    );
    expect(as).toBe('cash_flow');
    expect(rows).toEqual([
      '2026-01-21 contribution 2450000.00',
      '2026-05-18 contribution 1800000.00',
      '2026-04-09 distribution 3310250.00',
    ]);
  });

  it('stays one of statements with a balance on each line', () => {
    const { as } = readList(`
Fund | Vehicle | As of | Opening NAV | Contributions | Distributions | Gain | Closing NAV
Example Growth Partners III | Sample Beach Fund II | 2026-09-30 | 12000000 | 1000000 | 500000 | 700000 | 13200000
Trial Buyout Fund IV | Sample Beach Fund II | 2026-09-30 | 4000000 | 500000 | 0 | 100000 | 4600000`);
    expect(as).toBe('statement');
  });
});

describe('the name of a list of payments', () => {
  it('says so in the words of the trade', () => {
    for (const name of [
      'Wires',
      'Capital calls 2026',
      'Q4 drawdowns',
      'Calls and distributions',
      'Contributions to co-investments (USD)',
      'FoF calls',
      'Distributions - October',
      'Payment calendar',
      'Follow-ons',
    ])
      expect(namesPayments(name), name).toBe(true);
  });
  it('says no such thing of what was paid to date, by quarter or in a plan', () => {
    for (const name of [
      'Contributions to date',
      'Commitments',
      'Holdings',
      'Capital paid in by quarter',
      'Distribution policy',
      'Drawdown forecast',
      'Cash flow summary',
      'Uncalled capital',
      'Fund commitments',
      'Investments',
    ])
      expect(namesPayments(name), name).toBe(false);
  });
});
