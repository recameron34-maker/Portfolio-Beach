import { describe, expect, it } from 'vitest';
import { readList } from './payment-fixtures.js';

/*
 * What moved between two balances of a sheet is of the time between them, whatever it is called.
 * The sheets under "stays" look alike and must be read as they always were.
 */

describe('a value, what moved since, and the value after it', () => {
  it('takes what was invested and received for that of the quarter', () => {
    const read = readList(
      `Changes in value, third quarter 2026 ($m)
      Company | Vehicle | Value 30-Jun-26 | Invested | Proceeds | Revaluation | Value 30-Sep-26
      Trial Foundry Group | Sample Beach Co-Invest II | 31.0 | 0.4 | 0.0 | 2.4 | 33.8
      Example Rail Parts | Sample Beach Co-Invest II | 58.2 | 0.0 | 2.5 | 5.7 | 61.4
      Total | | 89.2 | 0.4 | 2.5 | 8.1 | 95.2`,
      'Changes',
    );
    expect(read.as).toBe('statement');
    expect(read.rows).toEqual([
      'opening 31000000.00 contributionsInPeriod 400000.00 distributionsInPeriod 0.00 gainInPeriod 2400000.00 value 33800000.00 asOf 2026-09-30',
      'opening 58200000.00 contributionsInPeriod 0.00 distributionsInPeriod 2500000.00 gainInPeriod 5700000.00 value 61400000.00 asOf 2026-09-30',
    ]);
  });

  it('reads the later of the two, whichever stands first', () => {
    const read = readList(
      `Company | Vehicle | NAV Q3 2026 | Contributions | Distributions | Gain | NAV Q2 2026
      Trial Foundry Group | Sample Beach Co-Invest II | 33800000 | 400000 | 0 | 2400000 | 31000000
      Example Rail Parts | Sample Beach Co-Invest II | 61400000 | 0 | 2500000 | 5700000 | 58200000`,
    );
    expect(read.rows[0]).toBe(
      'value 33800000.00 contributionsInPeriod 400000.00 distributionsInPeriod 0.00 gainInPeriod 2400000.00 opening 31000000.00 asOf 2026-09-30',
    );
  });

  it('knows a balance by a day in its heading, and needs no gain', () => {
    const read = readList(
      `Fund | NAV 30/06/2026 | Contributions | Distributions | NAV 30/09/2026
      Example Growth Partners IV | 22460000 | 1540000 | 0 | 24000000
      Trial Summit Buyout V | 13000000 | 1200000 | 200000 | 14000000`,
    );
    expect(read.rows).toEqual([
      'opening 22460000.00 contributionsInPeriod 1540000.00 distributionsInPeriod 0.00 value 24000000.00 asOf 2026-09-30',
      'opening 13000000.00 contributionsInPeriod 1200000.00 distributionsInPeriod 200000.00 value 14000000.00 asOf 2026-09-30',
    ]);
  });

  it('reads purchases and sales, which a roll-forward calls them', () => {
    const read = readList(
      `Sample Beach Co-Invest II, quarter ended 30 September 2026, USD
      Investment | Opening fair value | Purchases | Sales | Realized gain | Unrealized gain (loss) | Closing fair value
      Trial Foundry Group | 31000000 | 400000 | - | - | 2400000 | 33800000
      Example Rail Parts | 12600000 | - | (150000) | 50000 | (600000) | 11900000`,
      'Rollforward',
    );
    expect(read.as).toBe('statement');
    expect(read.rows).toEqual([
      'opening 31000000.00 contributionsInPeriod 400000.00 gainInPeriod 2400000.00 value 33800000.00 asOf 2026-09-30',
      'opening 12600000.00 distributionsInPeriod -150000.00 gainInPeriod -550000.00 value 11900000.00 asOf 2026-09-30',
    ]);
  });

  it('takes "Closing" for the value the account came to', () => {
    const read = readList(
      `Sample Beach Co-Invest II at 30 September 2026
      Company | Opening | Invested | Change in value | Closing
      Trial Foundry Group | 31000000 | 400000 | 2400000 | 33800000`,
    );
    expect(read.rows).toEqual([
      'opening 31000000.00 contributionsInPeriod 400000.00 gainInPeriod 2400000.00 value 33800000.00 asOf 2026-09-30',
    ]);
  });
});

describe('what is left of a commitment, before and after the calls of a quarter', () => {
  it('reads what is left at the end, and takes the calls for no total to date', () => {
    const read = readList(
      `Sample Beach Fund of Funds III, L.P. at 30 September 2026, USD
      Fund | Commitment | Unfunded at start | Called | Unfunded at end
      Example Growth Partners IV | 25000000 | 5190000 | 1540000 | 3650000
      Trial Summit Buyout V | 20000000 | 8800000 | 1000000 | 7800000`,
      'Unfunded',
    );
    expect(read.as).toBe('commitment');
    expect(read.rows).toEqual([
      'committed 25000000.00 unfunded 3650000.00 asOf 2026-09-30',
      'committed 20000000.00 unfunded 7800000.00 asOf 2026-09-30',
    ]);
    expect(read.said).toContain(
      'Column D, "Called", is not read: it gives what moved between columns C and E, and no total to date.',
    );
    expect(read.said).toContain(
      'Column C, "Unfunded at start", is not read: it is from before what moved, and column E gives it after that.',
    );
  });

  it('knows "b/f" and "c/f"', () => {
    const read = readList(
      `Sample Beach Fund II at 30 September 2026
      Fund | Commitment | Uncalled b/f | Called | Recallable | Uncalled c/f
      Example Growth Partners IV | 25000000 | 5190000 | 1540000 | 0 | 3650000
      Trial Summit Buyout V | 20000000 | 8800000 | 1000000 | 200000 | 8000000`,
    );
    expect(read.rows).toEqual([
      'committed 25000000.00 unfunded 3650000.00 asOf 2026-09-30',
      'committed 20000000.00 unfunded 8000000.00 asOf 2026-09-30',
    ]);
  });

  it('reads the totals to date that stand beside them', () => {
    const read = readList(
      `Sample Beach Fund II at 30 September 2026
      Fund | Commitment | Unfunded 30 Jun 2026 | Called in Q3 | Unfunded 30 Sep 2026 | Paid in to date | Distributions | NAV
      Example Growth Partners IV | 25000000 | 5190000 | 1540000 | 3650000 | 21350000 | 4000000 | 24000000
      Trial Summit Buyout V | 20000000 | 8800000 | 1000000 | 7800000 | 12200000 | 0 | 14000000`,
    );
    expect(read.rows[0]).toContain(
      'unfunded 3650000.00 paidIn 21350000.00 distributions 4000000.00',
    );
    expect(read.rows[0]).not.toContain('paidIn 1540000.00');
  });
});

it('takes nothing between the values of several dates for a figure of one of them', () => {
  const read = readList(
    `Sample Beach Co-Invest II
    Company | Value 31-Mar-26 | Paid in | Revaluation | Value 30-Jun-26 | Paid in | Revaluation | Value 30-Sep-26
    Trial Foundry Group | 30000000 | 500000 | 500000 | 31000000 | 400000 | 2400000 | 33800000
    Example Rail Parts | 57000000 | 0 | 1200000 | 58200000 | 0 | 3200000 | 61400000`,
  );
  expect(read.rows).toEqual([
    'value 30000000.00 asOf 2026-03-31',
    'value 31000000.00 asOf 2026-06-30',
    'value 33800000.00 asOf 2026-09-30',
    'value 57000000.00 asOf 2026-03-31',
    'value 58200000.00 asOf 2026-06-30',
    'value 61400000.00 asOf 2026-09-30',
  ]);
});

describe('a bridge from one value to the next', () => {
  it('takes what moved with the multiple for no multiple, and what moved with the debt for no debt', () => {
    const read = readList(
      `Value bridge ($m)
      Company | Vehicle | Value Jun-26 | EBITDA | Multiple | Net debt | Value Sep-26
      Trial Foundry Group | Sample Beach Co-Invest II | 35.9 | 0.6 | 0.4 | 0.4 | 37.3
      Example Rail Parts | Sample Beach Co-Invest II | 21.3 | -1.9 | -2.2 | 0.0 | 17.2`,
      'Bridge',
    );
    expect(read.rows).toEqual([
      'value 37300000.00 asOf 2026-09-30',
      'value 17200000.00 asOf 2026-09-30',
    ]);
    expect(read.said).toContain(
      'Column E, "Multiple", is not read: it gives what moved between columns C and G.',
    );
  });

  it.each([
    ['What moved the values in Q3 2026 ($m)', 'Bridge', 'What moved a value is no record of the'],
    ['Third quarter 2026 ($m)', 'Sheet1', 'The headings do not say what the rows are'],
  ])(
    'is left out where its ends are only called an opening and a closing: %s',
    (title, tab, why) => {
      const read = readList(
        `${title}
      Company | Opening | EBITDA | Multiple | Net debt | FX | Closing
      Trial Foundry Group | 35.9 | 0.6 | 0.4 | 0.4 | 0.0 | 37.3
      Example Rail Parts | 21.3 | -1.9 | -2.2 | 0.0 | 0.0 | 17.2`,
        tab,
      );
      expect(read.as).toBeNull();
      expect(read.said).toContain(why);
    },
  );

  it('is an account where all that stands between its ends is what the value moved by', () => {
    const read = readList(
      `Sample Beach Co-Invest II, quarter ended 30 September 2026, USD
      Investment | Opening | Revaluation | Closing
      Trial Foundry Group | 31000000 | 2400000 | 33400000
      Example Rail Parts | 12600000 | (600000) | 12000000`,
    );
    expect(read.as).toBe('statement');
    expect(read.rows).toEqual([
      'opening 31000000.00 gainInPeriod 2400000.00 value 33400000.00 asOf 2026-09-30',
      'opening 12600000.00 gainInPeriod -600000.00 value 12000000.00 asOf 2026-09-30',
    ]);
  });
});

it('lets a person say that a column is the total to date', () => {
  const read = readList(
    `Company | Vehicle | Value 31 March 2026 | Paid in | Value 30 June 2026
    Trial Foundry Group | Sample Beach Co-Invest II | 30000000 | 500000 | 30500000
    Example Rail Parts | Sample Beach Co-Invest II | 57000000 | 1000000 | 58000000`,
    'Values',
    'Book.xlsx',
    { use: true, kind: 'holding', columns: { D: 'paidIn' } },
  );
  expect(read.rows[0]).toContain('paidIn 500000.00');
});

it('reads payments with what was left before and after each as payments', () => {
  const read = readList(
    `Date | Fund | Vehicle | Unfunded before | Called | Unfunded after
    2026-02-10 | Example Growth Partners IV | Sample Beach Fund II | 5190000 | 1540000 | 3650000
    2026-03-17 | Trial Summit Buyout V | Sample Beach Fund II | 8800000 | 1000000 | 7800000
    2026-07-22 | Example Growth Partners IV | Sample Beach Fund II | 3650000 | 650000 | 3000000`,
  );
  expect(read.as).toBe('cash_flow');
  expect(read.rows).toEqual([
    '2026-02-10 contribution 1540000.00',
    '2026-03-17 contribution 1000000.00',
    '2026-07-22 contribution 650000.00',
  ]);
});

describe('what stays as it was', () => {
  it.each([
    [
      'a commitment less what was called is what is left',
      `Sample Beach Fund II at 30 September 2026
      Fund | Commitment | Called | Unfunded | Distributed | NAV
      Example Growth Partners IV | 25000000 | 21350000 | 3650000 | 4000000 | 24000000
      Trial Summit Buyout V | 20000000 | 12200000 | 7800000 | 0 | 14000000`,
      'paidIn 21350000.00 unfunded 3650000.00 distributions 4000000.00',
    ],
    [
      'the values of two quarters beside each other, and totals after them',
      `Company | Vehicle | Value 30-Jun-26 | Value 30-Sep-26 | Paid in | Distributions
      Trial Foundry Group | Sample Beach Co-Invest II | 31000000 | 33800000 | 20400000 | 0
      Example Rail Parts | Sample Beach Co-Invest II | 58200000 | 61400000 | 28000000 | 2500000`,
      'value 33800000.00 paidIn 20400000.00 distributions 0.00',
    ],
    [
      'totals to date between two values, by their words',
      `Company | Vehicle | Value 30-Jun-26 | Paid in to date | Distributed to date | Value 30-Sep-26
      Trial Foundry Group | Sample Beach Co-Invest II | 31000000 | 20400000 | 0 | 33800000
      Example Rail Parts | Sample Beach Co-Invest II | 58200000 | 28000000 | 2500000 | 61400000`,
      'paidIn 20400000.00 distributions 0.00 value 33800000.00',
    ],
    [
      'an amount between two values that does not add up to the second',
      `Company | Vehicle | Value 30-Jun-26 | Paid in | Value 30-Sep-26 | MOIC
      Trial Foundry Group | Sample Beach Co-Invest II | 31000000 | 20400000 | 33800000 | 1.66x
      Example Rail Parts | Sample Beach Co-Invest II | 58200000 | 28000000 | 61400000 | 2.28x`,
      'paidIn 20400000.00 value 33800000.00',
    ],
    [
      'a cost, what came back of it, and what is left',
      `Sample Beach Co-Invest II at 30 September 2026
      Company | Original cost | Return of capital | Remaining cost | Value
      Trial Foundry Group | 20400000 | 400000 | 20000000 | 33800000
      Example Rail Parts | 30000000 | 2000000 | 28000000 | 61400000`,
      'paidIn 20400000.00 cost 20000000.00 value 33800000.00',
    ],
    [
      'what was called to date, where the commitment less it is what is left',
      `Sample Beach Fund of Funds III, L.P., USD, 30 September 2026
      Fund | Commitment | Called | Unfunded
      Example Growth Partners IV | 25000000 | 21350000 | 3650000
      Trial Harbor Partners V | 20000000 | 12200000 | 7800000`,
      'committed 25000000.00 paidIn 21350000.00 unfunded 3650000.00',
    ],
    [
      'what was called to date, where a fund can call some of it again',
      `Sample Beach Fund of Funds III, L.P., USD, 30 September 2026
      Fund | Commitment | Called | Recallable | Unfunded
      Example Growth Partners IV | 25000000 | 21350000 | 1000000 | 4650000
      Trial Harbor Partners V | 20000000 | 12200000 | 0 | 7800000`,
      'committed 25000000.00 paidIn 21350000.00',
    ],
    [
      'an account with its opening and closing balance',
      `Fund | As of | Opening balance | Contributions | Distributions | Fees | Net gain | Closing balance
      Example Growth Partners IV | 2026-09-30 | 22460000 | 1540000 | 0 | -90000 | 90000 | 24000000
      Trial Summit Buyout V | 2026-09-30 | 13000000 | 1000000 | 0 | -80000 | 80000 | 14000000`,
      'opening 22460000.00 contributionsInPeriod 1540000.00 distributionsInPeriod 0.00 feesInPeriod -90000.00 gainInPeriod 90000.00 value 24000000.00',
    ],
    [
      'an account with both balances on days that are no quarter ends',
      `Date | Fund | Opening balance | Contributions | Distributions | Net gain | Closing balance
      2026-05-15 | Example Growth Partners IV | 22460000 | 1540000 | 0 | 0 | 24000000
      2026-08-20 | Example Growth Partners IV | 24000000 | 1000000 | 0 | 100000 | 25100000`,
      'opening 22460000.00 contributionsInPeriod 1540000.00',
    ],
  ])('%s', (_, lines, first) => {
    expect(readList(lines).rows[0]).toContain(first);
  });

  it('the accounts of our clients are no list of clients for it', () => {
    const read = readList(
      `Capital accounts by client, quarter ended 30 September 2026 (USD)
      Client | Opening balance | Contributions | Distributions | Management fee | Net gain | Closing balance
      Sample Teachers Plan | 47921053 | - | (1026316) | (142845) | 2467105 | 49218997
      Placeholder Life Company | 31947368 | - | (684211) | (95230) | 1644737 | 32812664`,
      'Capital accounts',
    );
    expect(read.as).toBeNull();
  });
});
