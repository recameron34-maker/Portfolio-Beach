import type { BookChoices } from '@pb/contracts';
import { describe, expect, it } from 'vitest';
import { drawnSheet, readSheets, rowLines, saidLines, sheetOf } from './fixtures.js';
import type { BookFileReading } from './reading.js';

/*
 * What fees come to by quarter (decision 0041, D51). The page of a pack with the fee of each quarter
 * gave the same vehicle three times, and the commitment a fee is counted on was read as the cost of
 * a holding. Every name and every figure here is made up.
 */

const read = (
  tab: string,
  lines: string,
  file = 'Fees 2026.xlsx',
  choices: BookChoices['sheets'] = [],
): BookFileReading => readSheets([drawnSheet(tab, lines)], choices, file);

describe('a list of what fees come to', () => {
  it.each([
    [
      'with the basis and the rate of each quarter',
      'Fees',
      `
      Quarter | Vehicle | Basis | Rate | Fee
      Q1 2026 | Sample Harbor Fund of Funds IV | 50,000,000 | 0.65% | 81,250
      Q2 2026 | Sample Harbor Fund of Funds IV | 50,000,000 | 0.65% | 81,250
      Q3 2026 | Sample Harbor Co-Invest II | 30,900,000 | 0.50% | 38,625
      `,
    ],
    [
      'with a column for each quarter',
      'Fees',
      `
      Management fees charged by the funds of Demo Headland Fund of Funds II (USD)

      Fund | Rate | Basis | Q4 25 | Q1 26 | Q2 26 | Q3 26 | LTM
      Trial Marram Buyout Fund VI | 1.50% | 20000000 | 75000 | 75000 | 75000 | 75000 | 300000
      Mock Lapwing Growth III | 2.00% | 10000000 | 50000 | 50000 | 50000 | 50000 | 200000
      Total | | | 125000 | 125000 | 125000 | 125000 | 500000
      `,
    ],
    [
      'known by its headings, in another order and in capitals',
      'Q3 2026',
      `
      VEHICLE | FEE RATE | FEE BASE | FEE DUE | PERIOD
      SAMPLE BEACH CO-INVEST I | 0.75% | 38,092,105 | 71,423 | Q3 2026
      SAMPLE BEACH CO-INVEST II | 0.75% | 57,000,000 | 106,875 | Q3 2026
      `,
    ],
  ])('is left out for what it is, %s', (_, tab, lines) => {
    const reading = read(tab, lines);
    expect(reading.rows).toEqual([]);
    const sheet = sheetOf(reading, tab);
    expect(sheet.needs).toEqual([]);
    expect(saidLines(sheet).join('\n')).toMatch(/this is a list of what fees come to\. The book/);
  });

  it('is read all the same once a person says what its rows are', () => {
    const reading = read(
      'Fees',
      `
      Vehicle | Basis | Rate | Fee
      Sample Beach Co-Invest I | 30,900,000 | 0.50% | 38,625
      `,
      'Fees 2026.xlsx',
      [{ sheet: 'Fees', use: true, kind: 'vehicle' }],
    );
    expect(sheetOf(reading, 'Fees')).toMatchObject({ use: true, kind: 'vehicle' });
  });
});

describe('a list with fees on it that is a record', () => {
  it.each([
    [
      'the terms of our vehicles',
      'Fee terms',
      `
      Vehicle | Vintage | Management fee | Fee base | Carry
      Sample Beach Co-Invest I | 2019 | 0.75% | Invested capital | 10%
      Sample Beach Co-Invest II | 2022 | 0.75% | Commitments | 10%
      `,
      'vehicle',
    ],
    [
      'the terms of funds',
      'Terms',
      `
      Fund | Manager | Vintage | Size ($m) | Mgmt fee | Carry | Pref
      Example Meridian Buyout Fund VI | Example Meridian Capital | 2021 | 4,200 | 1.75% | 20% | 8%
      Trial Granite Growth IV | Trial Granite Partners | 2022 | 1,100 | 2.00% | 20% | 8%
      `,
      'fund',
    ],
    [
      'what each client committed, with its fee',
      'Fees',
      `
      Client | Commitment | Closing date | Fee rate | Fee 2026
      Sample Teachers Pension Plan | 50,000,000 | 2021-09-30 | 0.65% | 325,000
      Trial County Retirement System | 25,000,000 | 2021-12-15 | 0.75% | 187,500
      `,
      'client_commitment',
    ],
    [
      'fees that were paid, with their days',
      'Fees',
      `
      Date | Fund | Vehicle | Type | Amount
      2026-01-15 | Example Growth Partners III | Sample Beach Co-Invest I | Management fee | 81,250
      2026-04-15 | Example Growth Partners III | Sample Beach Co-Invest I | Management fee | 81,250
      `,
      'cash_flow',
    ],
    [
      'calls with the fees in them',
      'Calls',
      `
      Fund | Call no. | Notice date | Due date | Investments | Fees | Total
      Example Growth Partners III | 11 | 2026-01-09 | 2026-01-23 | 2,200,000 | 250,000 | 2,450,000
      Demo Summit Buyout V | 4 | 2026-05-04 | 2026-05-18 | 1,600,000 | 200,000 | 1,800,000
      `,
      'notice',
    ],
  ])('stays one: %s', (_, tab, lines, kind) => {
    const reading = read(tab, lines, 'Book.xlsx');
    expect(sheetOf(reading, tab)).toMatchObject({ use: true, kind });
    expect(rowLines(reading)).toHaveLength(2);
  });
});
