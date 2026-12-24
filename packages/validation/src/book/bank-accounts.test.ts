import type { BookChoices } from '@pb/contracts';
import { describe, expect, it } from 'vitest';
import { accountOf, accountsAmong } from './bank-accounts.js';
import { drawnSheet, readSheets, saidLines, sheetOf } from './fixtures.js';
import type { BookFileReading } from './reading.js';

/*
 * The bank accounts of our vehicles (decision 0041, D51). A sheet called Bank in a file of cash
 * planning gave three vehicles, "Sample Harbour Primaries III, operating" the first of them. Every
 * name and every figure here is made up.
 */

const read = (
  tab: string,
  lines: string,
  fileName = 'Cash planning Q4 2026.xlsx',
  choices: BookChoices['sheets'] = [],
): BookFileReading => readSheets([drawnSheet(tab, lines)], choices, fileName);
const vehicles = ({ rows }: BookFileReading): (string | null | undefined)[] =>
  rows.map(({ values }) => values.vehicle);

describe('a name with an account behind it', () => {
  it.each([
    ['Sample Harbour Primaries III, operating', 'Sample Harbour Primaries III'],
    ['Sample Harbour Primaries III, euro', 'Sample Harbour Primaries III'],
    ['Sample Harbour Co-Invest II operating account', 'Sample Harbour Co-Invest II'],
    ['SBCI II - Main Account (USD)', 'SBCI II'],
    ['SB Growth 2019 operating', 'SB Growth 2019'],
    ['SAMPLE BEACH CO-INVEST I CAPITAL CALL ACCOUNT', 'SAMPLE BEACH CO-INVEST I'],
    ['SBCI I distributions', 'SBCI I'],
    ['Demo Teachers Mandate \u2013 escrow', 'Demo Teachers Mandate'],
    ['Operating account, Sample Beach Co-Invest II', 'Sample Beach Co-Invest II'],
    ['Escrow account of SBCI II', 'SBCI II'],
  ])('is "%s"', (name, holder) => {
    expect(accountOf(name)?.holder).toBe(holder);
  });

  it.each([
    'Sample Beach Co-Invest I',
    'Sample Beach Co-Invest I, L.P.',
    'Example Operating Partners III',
    'Sample Escrow Services',
    'Trial Collections',
    'Sample Savings Bank',
    'Demo Treasury',
    'Operating',
    'Operating account',
    'Demo Cobalt Dental Group',
    'Example Custody Holdings II',
  ])('is not "%s"', (name) => {
    expect(accountOf(name)).toBeNull();
  });

  it('needs the word of an account, or a heading that says so', () => {
    const names = ['Sample Beach Co-Invest I EUR', 'Sample Beach Co-Invest I USD'];
    expect(accountsAmong('Vehicle', names)).toBeNull();
    expect(accountsAmong('Account', names)?.size).toBe(2);
    expect(accountsAmong('Vehicle', [...names, 'SBCI II operating'])?.size).toBe(3);
    // One among many vehicles is a name that somebody gave.
    expect(accountsAmong('Account', ['SBCI I', 'SBCI II', 'SBCI II operating'])).toBeNull();
  });
});

describe('a list of accounts', () => {
  const BANK = `
    Account | Currency | 30-Nov-26 | Comment
    Sample Harbour Primaries III, operating | USD | 6,412,118.40 |
    Sample Harbour Primaries III, euro | EUR | 301,550.00 |
    Sample Harbour Co-Invest II, operating | USD | 1,024,777.12 | fee due in January
  `;

  it('gives no vehicles, whatever the tab and the file are called', () => {
    for (const [tab, file] of [
      ['Bank', 'Cash planning Q4 2026.xlsx'],
      ['Sheet3', 'Book1.xlsx'],
    ] as const) {
      const reading = read(tab, BANK, file);
      expect(reading.rows).toEqual([]);
      const [said, ...more] = saidLines(sheetOf(reading, tab));
      expect(more).toEqual([]);
      expect(said).toContain('this is a list of bank accounts');
      expect(said).toContain('The book keeps no bank accounts and not what is in them');
    }
  });

  it.each([
    [
      'with a balance alone',
      `
      Account | Balance
      SBCI II operating | 1,024,777.12
      SBCI I distributions | 301,550.00
      `,
    ],
    [
      'under "Vehicle", with the bank',
      `
      CASH AT 30 NOVEMBER 2026
      VEHICLE | HELD AT | BALANCE
      SAMPLE BEACH CO-INVEST II OPERATING ACCOUNT | PLACEHOLDER BANK | 1,024,777.12
      SAMPLE BEACH PRIMARIES III OPERATING ACCOUNT | PLACEHOLDER BANK | 6,412,118.40
      TOTAL | | 7,436,895.52
      `,
    ],
    [
      'with the account first',
      `
      Name | Amount | As of
      Operating account, Sample Beach Co-Invest II | 1,024,777.12 | 2026-11-30
      Escrow account, Sample Beach Co-Invest II | 250,000.00 | 2026-11-30
      `,
    ],
  ])('gives none %s', (_, lines) => {
    const reading = read('Sheet1', lines, 'Book1.xlsx');
    expect(reading.rows).toEqual([]);
    expect(saidLines(sheetOf(reading, 'Sheet1')).join(' ')).toContain('bank accounts');
  });
});

describe('an account beside a payment', () => {
  it('is read for the vehicle that has it, and that is said', () => {
    const reading = read(
      'October',
      `
      Value date | From account | Beneficiary | Amount | Ccy | Purpose
      2026-10-02 | SB FoF III operating | Example Growth Partners IV | 1,850,000.00 | USD | Capital call 13
      2026-10-05 | SBCI II operating | Trial Juniper Mid-Market III | 361,875.00 | USD | Capital call 2
      `,
      'Wire log October 2026.xlsx',
    );
    expect(vehicles(reading)).toEqual(['SB FoF III', 'SBCI II']);
    expect(reading.rows[0]?.findings.map(({ message }) => message).join(' ')).toContain(
      '"SB FoF III operating" is a bank account of "SB FoF III", and is read for it.',
    );
  });
});

describe('what is no list of accounts', () => {
  it.each([
    [
      'vehicles with a sleeve for each currency',
      `
      Vehicle | Type | Currency | Final close
      Sample Beach Co-Invest I USD | Co-investment | USD | 2021-12-31
      Sample Beach Co-Invest I EUR | Co-investment | EUR | 2021-12-31
      `,
      ['Sample Beach Co-Invest I USD', 'Sample Beach Co-Invest I EUR'],
    ],
    [
      'mandates under "Account"',
      `
      Account | Type | Currency | Final close
      Demo Teachers Mandate | Separate account | USD | 2021-12-31
      Sample Beach Co-Invest II | Co-investment | USD | 2022-12-31
      `,
      ['Demo Teachers Mandate', 'Sample Beach Co-Invest II'],
    ],
  ])('holds %s', (_, lines, expected) => {
    expect(vehicles(read('Vehicles', lines, 'Vehicles.xlsx'))).toEqual(expected);
  });

  it('keeps the companies called after what an account is for', () => {
    const reading = read(
      'Holdings',
      `
      Company | Vehicle | Cost | Fair value | As of
      Sample Escrow Services | Sample Beach Co-Invest I | 10,000,000 | 12,000,000 | 2026-09-30
      Trial Collections II | Sample Beach Co-Invest I | 8,000,000 | 9,000,000 | 2026-09-30
      Demo Operating Group | Sample Beach Co-Invest I | 8,000,000 | 9,000,000 | 2026-09-30
      `,
      'Holdings.xlsx',
    );
    expect(reading.rows.map(({ values }) => values.company)).toEqual([
      'Sample Escrow Services',
      'Trial Collections II',
      'Demo Operating Group',
    ]);
  });
});
