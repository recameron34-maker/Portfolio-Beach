import { describe, expect, it } from 'vitest';
import { readList } from './payment-fixtures.js';

/*
 * The lines between the balances of an account, by words that say less than usual and amounts that
 * prove them. The sheets under "stays" look alike and are read as they always were.
 */

const OURS = 'Placeholder Harbour Credit II, account of Sample Beach Private Credit I, USD';

describe('the lines between two balances of an account', () => {
  it('takes marks for a gain, and the closing for the value', () => {
    const read = readList(
      `${OURS}
      Fund | Quarter | Opening | Drawn | Capital returned | Income paid out | Income earned | Fees | Marks | Closing
      Placeholder Harbour Credit II | Q4 2025 | 6120000 | 1000000 | 0 | -152000 | 171000 | -24000 | -5000 | 7110000
      Placeholder Harbour Credit II | Q1 2026 | 7110000 | 750000 | -210000 | -178000 | 199000 | -27000 | 6000 | 7650000
      Placeholder Harbour Credit II | Q2 2026 | 7650000 | 0 | -340000 | -190000 | 208000 | -28000 | -12000 | 7288000`,
    );
    expect(read.as).toBe('statement');
    expect(read.rows).toEqual([
      'asOf 2025-12-31 opening 6120000.00 contributionsInPeriod 1000000.00 distributionsInPeriod -152000.00 gainInPeriod 166000.00 feesInPeriod -24000.00 value 7110000.00',
      'asOf 2026-03-31 opening 7110000.00 contributionsInPeriod 750000.00 distributionsInPeriod -388000.00 gainInPeriod 205000.00 feesInPeriod -27000.00 value 7650000.00',
      'asOf 2026-06-30 opening 7650000.00 contributionsInPeriod 0.00 distributionsInPeriod -530000.00 gainInPeriod 196000.00 feesInPeriod -28000.00 value 7288000.00',
    ]);
    expect(read.said).toContain(
      'Columns E and F, "Capital returned" and "Income paid out", are added up as the distributions in the period: with them the opening balance comes to the closing one.',
    );
    expect(read.said).toContain(
      'Columns G and I, "Income earned" and "Marks", are added up as the net gain or loss in the period',
    );
  });

  it.each(['Closing', 'Closing NAV', 'Closing balance', 'Ending balance', 'NAV'])(
    'takes the last balance for the value where it is headed "%s", and never the marks',
    (closing) => {
      const read = readList(
        `${OURS}
        Fund | Quarter | Opening | Drawn | Income earned | Fees | Marks | ${closing}
        Placeholder Harbour Credit II | Q4 2025 | 6120000 | 1000000 | 171000 | -24000 | -5000 | 7262000
        Placeholder Harbour Credit II | Q1 2026 | 7262000 | 750000 | 199000 | -27000 | 6000 | 8190000`,
      );
      expect(read.rows).toEqual([
        'asOf 2025-12-31 opening 6120000.00 contributionsInPeriod 1000000.00 gainInPeriod 166000.00 feesInPeriod -24000.00 value 7262000.00',
        'asOf 2026-03-31 opening 7262000.00 contributionsInPeriod 750000.00 gainInPeriod 205000.00 feesInPeriod -27000.00 value 8190000.00',
      ]);
    },
  );

  it('takes a currency column between two dated values for what the currency made', () => {
    const read = readList(
      `Changes in value, Q3 2026 ($m)
      Company | Vehicle | Value 30-Jun-26 | Paid in | Paid out | FX | Revaluation | Value 30-Sep-26
      Trial Foundry Group | Sample Beach Co-Invest II | 28.8 | 0.0 | 0.0 | 0.1 | 0.5 | 29.4
      Example Rail Parts | Sample Beach Co-Invest II | 35.9 | 0.5 | 0.0 | -0.3 | 1.4 | 37.5`,
    );
    expect(read.rows).toEqual([
      'opening 28800000.00 contributionsInPeriod 0.00 distributionsInPeriod 0.00 gainInPeriod 600000.00 value 29400000.00 asOf 2026-09-30',
      'opening 35900000.00 contributionsInPeriod 500000.00 distributionsInPeriod 0.00 gainInPeriod 1100000.00 value 37500000.00 asOf 2026-09-30',
    ]);
  });

  it('knows fees and calls by short words, where the account adds up with them', () => {
    const read = readList(
      `Sample Beach Fund of Funds II, capital accounts at 30 September 2026 (USD)
      Fund | Opening | Calls | Dists | Fees & exp. | Gain | Closing | Unfunded
      Example Growth Partners IV | 14980000 | 1250000 | 0 | -87000 | 622000 | 16765000 | 8600000
      Trial Summit Buyout V | 9940000 | 0 | -2350000 | -47000 | 407000 | 7950000 | 700000`,
    );
    expect(read.rows).toEqual([
      'opening 14980000.00 contributionsInPeriod 1250000.00 distributionsInPeriod 0.00 feesInPeriod -87000.00 gainInPeriod 622000.00 value 16765000.00 unfunded 8600000.00 asOf 2026-09-30',
      'opening 9940000.00 contributionsInPeriod 0.00 distributionsInPeriod -2350000.00 feesInPeriod -47000.00 gainInPeriod 407000.00 value 7950000.00 unfunded 700000.00 asOf 2026-09-30',
    ]);
  });

  it('reads an account that brings its balance forward', () => {
    const read = readList(
      `Capital accounts at 30 September 2026 (USD)
      Fund | Balance b/f | Drawdowns | Repayments | Interest accrued | Charges | Balance c/f
      Example Growth Partners IV | 14980000 | 1250000 | 0 | 622000 | -87000 | 16765000
      Trial Summit Buyout V | 9940000 | 0 | 2350000 | 407000 | -47000 | 7950000`,
    );
    expect(read.rows).toEqual([
      'opening 14980000.00 contributionsInPeriod 1250000.00 distributionsInPeriod 0.00 gainInPeriod 622000.00 feesInPeriod -87000.00 value 16765000.00 asOf 2026-09-30',
      'opening 9940000.00 contributionsInPeriod 0.00 distributionsInPeriod 2350000.00 gainInPeriod 407000.00 feesInPeriod -47000.00 value 7950000.00 asOf 2026-09-30',
    ]);
  });
});

describe('the share of the sponsor between two balances', () => {
  const account = (share: string, first: string, second: string): string => `
    Sample Beach Fund of Funds II, capital accounts at 30 September 2026 (USD)
    Fund | Opening | Calls | Dists | Fees | Marks | ${share} | Closing
    Example Growth Partners IV | 15000000 | 1000000 | 0 | -100000 | 600000 | ${first} | 16400000
    Trial Summit Buyout V | 10000000 | 0 | -2000000 | -50000 | 400000 | ${second} | 8300000`;

  it.each([
    ['Carry', '-100000', '-50000'],
    ['Carry', '100000', '50000'],
    ['Accrued carried interest', '-100000', '-50000'],
    ['Accrued carried interest', '100000', '50000'],
  ])('is taken off the marks, and is no fee: %s of %s', (share, first, second) => {
    const read = readList(account(share, first, second));
    expect(read.rows).toEqual([
      'opening 15000000.00 contributionsInPeriod 1000000.00 distributionsInPeriod 0.00 feesInPeriod -100000.00 gainInPeriod 500000.00 value 16400000.00 asOf 2026-09-30',
      'opening 10000000.00 contributionsInPeriod 0.00 distributionsInPeriod -2000000.00 feesInPeriod -50000.00 gainInPeriod 350000.00 value 8300000.00 asOf 2026-09-30',
    ]);
    expect(read.said).toContain(
      `Column G ("${share}") is counted with the gain: the account comes to its closing balance only so.`,
    );
  });

  it('takes nothing for a line of the account where the amounts do not come out', () => {
    const read = readList(account('Carry', '-90000', '-50000'));
    expect(read.said).not.toContain('is counted with the gain');
    expect(read.rows.join()).not.toContain('gainInPeriod 510000.00');
  });
});

describe('the values of two days, and what moved in the quarter', () => {
  it('leaves what came in since for no total to date, where the headings give a day alone', () => {
    const read = readList(
      `Sample Beach Co-Invest III: what moved in Q3 2026
      Company | 30 Jun | New money | Proceeds | Mark up / (down) | 30 Sep | Comment
      Trial Foundry Group | 20,500 | - | - | 900 | 21,400 | Two sites ahead of plan
      Example Rail Parts | 11,200 | - | (900) | 600 | 10,900 | Dividend in July
      Mock Basil Health | 12,600 | 2,000 | - | 500 | 15,100 | Follow-on in September
      In $ thousands.`,
      'Bridge',
      'Q3 2026 value bridge.xlsx',
    );
    expect(read.as).toBe('mark');
    expect(read.rows).toEqual([
      'value 20500000.00 asOf 2026-06-30',
      'value 21400000.00 asOf 2026-09-30',
      'value 11200000.00 asOf 2026-06-30',
      'value 10900000.00 asOf 2026-09-30',
      'value 12600000.00 asOf 2026-06-30',
      'value 15100000.00 asOf 2026-09-30',
    ]);
    expect(read.said).toContain(
      'Column D, "Proceeds", is not read: it gives what moved between columns B and F, and no total to date.',
    );
  });
});

describe('what stays', () => {
  it('reads a mark as the value where no balances stand around it', () => {
    const read = readList(
      `Company | Vehicle | Date | Mark
      Trial Foundry Group | Sample Beach Co-Invest II | 2026-09-30 | 31000000
      Example Rail Parts | Sample Beach Co-Invest II | 2026-09-30 | 58200000`,
    );
    expect(read.rows).toEqual([
      'asOf 2026-09-30 value 31000000.00',
      'asOf 2026-09-30 value 58200000.00',
    ]);
  });

  it('leaves an exchange rate that is none of the lines', () => {
    const read = readList(
      `Company | Vehicle | Value 30-Jun-26 | Paid in | Paid out | Revaluation | Value 30-Sep-26 | FX
      Trial Foundry Group | Sample Beach Co-Invest II | 28800000 | 0 | 0 | 600000 | 29400000 | 1.08
      Example Rail Parts | Sample Beach Co-Invest II | 35900000 | 500000 | 0 | 1100000 | 37500000 | 1.08`,
    );
    expect(read.rows[0]).toBe(
      'opening 28800000.00 contributionsInPeriod 0.00 distributionsInPeriod 0.00 gainInPeriod 600000.00 value 29400000.00 asOf 2026-09-30',
    );
    expect(read.said).toContain('it is an exchange rate');
  });

  it('counts no part twice beside the gain that has it', () => {
    const read = readList(
      `Capital accounts at 30 September 2026 (USD)
      Fund | Opening NAV | Contributions | Distributions | Income earned | Marks | Net gain | Closing NAV
      Example Growth Partners IV | 14980000 | 1250000 | 0 | 100000 | 435000 | 535000 | 16765000
      Trial Summit Buyout V | 9940000 | 0 | -2350000 | 60000 | 300000 | 360000 | 7950000`,
    );
    expect(read.rows.map((row) => /gainInPeriod \S+/.exec(row)?.[0])).toEqual([
      'gainInPeriod 535000.00',
      'gainInPeriod 360000.00',
    ]);
  });

  it('keeps a bridge of what made a value for no account', () => {
    const read = readList(
      `What moved the values in Q3 ($m)
      Company | Opening | EBITDA | Multiple | Net debt | FX | Closing
      Trial Foundry Group | 35.9 | 0.6 | 0.4 | 0.4 | 0.0 | 37.3
      Example Rail Parts | 21.3 | -1.9 | -2.2 | 0.0 | 0.0 | 17.2`,
      'Bridge',
    );
    expect(read.rows.join()).not.toContain('gainInPeriod');
  });
});
