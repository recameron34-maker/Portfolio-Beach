import type { BookChoices } from '@pb/contracts';
import { describe, expect, it } from 'vitest';
import { drawnSheet, readSheets, rowLines, saidLines, sheetOf } from './fixtures.js';
import type { BookFileReading } from './reading.js';

/*
 * What each of our vehicles takes of a deal (decision 0041, D51). A deal on three lines went in as
 * three deals, with the part of one vehicle for the size of the whole. Every name and every figure
 * here is made up.
 */

const read = (
  tab: string,
  lines: string,
  file = 'Split of deals.xlsx',
  choices: BookChoices['sheets'] = [],
): BookFileReading => readSheets([drawnSheet(tab, lines)], choices, file);
const rowsOf = (reading: BookFileReading): string[] =>
  rowLines(reading).map((line) => line.replace(', currency USD', ''));

const SPLIT = `
  How the deals of 2026 were shared out

  Deal | Sponsor | Vehicle | Share | Amount ($)
  Trial Birch Holdings | Example Growth Partners | Sample Beach Co-Invest II | 58.3% | 35,000,000
  Trial Birch Holdings | Example Growth Partners | Sample Beach Co-Invest III | 25.0% | 15,000,000
  Trial Birch Holdings | Example Growth Partners | Demo Pension SMA | 16.7% | 10,000,000
  Sample Clinic Software | Mock Ridge Capital | Sample Beach Co-Invest II | 100.0% | 25,000,000
`;

describe('a deal on several lines, one for each of our vehicles', () => {
  it('is what each of them holds, with the day asked once', () => {
    const reading = read('Split', SPLIT);
    const sheet = sheetOf(reading, 'Split');
    expect(sheet).toMatchObject({ use: true, kind: 'holding' });
    expect(sheet.needs.map(({ field }) => field)).toEqual(['asOf']);
    expect(rowsOf(reading)).toEqual([
      '4 holding: company Trial Birch Holdings A4, sponsor Example Growth Partners B4, vehicle Sample Beach Co-Invest II C4, committed 35000000.00 E4',
      '5 holding: company Trial Birch Holdings A5, sponsor Example Growth Partners B5, vehicle Sample Beach Co-Invest III C5, committed 15000000.00 E5',
      '6 holding: company Trial Birch Holdings A6, sponsor Example Growth Partners B6, vehicle Demo Pension SMA C6, committed 10000000.00 E6',
      '7 holding: company Sample Clinic Software A7, sponsor Mock Ridge Capital B7, vehicle Sample Beach Co-Invest II C7, committed 25000000.00 E7',
    ]);
    expect(saidLines(sheet).join('\n')).toContain(
      'it is the part of the deal each vehicle takes, and no share of the company',
    );
  });

  it.each([
    [
      'without the sponsor, in another order and in capitals',
      'ALLOCATIONS',
      `
      VEHICLE | COMPANY | ALLOCATED | % OF DEAL
      SAMPLE BEACH CO-INVEST II | TRIAL BIRCH HOLDINGS | 35,000,000 | 58.3%
      SAMPLE BEACH CO-INVEST III | TRIAL BIRCH HOLDINGS | 15,000,000 | 25.0%
      DEMO PENSION SMA | TRIAL BIRCH HOLDINGS | 10,000,000 | 16.7%
      TOTAL | | 60,000,000 | 100.0%
      `,
    ],
    [
      'without a share, with a total under each deal',
      'Split',
      `
      Project | Vehicle | Our part ($)
      Trial Birch Holdings | Sample Beach Co-Invest II | 35,000,000
      Trial Birch Holdings | Demo Pension SMA | 10,000,000
      Total | | 45,000,000
      `,
    ],
  ])('is never several deals: %s', (_, tab, lines) => {
    const reading = read(tab, lines);
    expect(new Set(reading.rows.map(({ kind }) => kind))).toEqual(new Set(['holding']));
    expect(reading.rows.every(({ values }) => values.committed !== undefined)).toBe(true);
  });

  it('is a commitment of each where the names are funds', () => {
    const reading = read(
      'Split',
      `
      Deal | Manager | Vehicle | Amount ($)
      Example Growth Fund III | Example Growth Partners | Sample Beach Fund of Funds IV | 35,000,000
      Example Growth Fund III | Example Growth Partners | Demo Pension SMA | 10,000,000
      Demo Buyout Fund V | Demo Summit Partners | Sample Beach Fund of Funds IV | 20,000,000
      `,
    );
    expect(sheetOf(reading, 'Split')).toMatchObject({ use: true, kind: 'commitment' });
    expect(reading.rows.map(({ values }) => values.committed)).toEqual([
      '35000000.00',
      '10000000.00',
      '20000000.00',
    ]);
  });

  it.each([
    [
      'by the title',
      'Split',
      SPLIT.replace('How the deals of 2026 were shared out', 'Proposed split of the open deals'),
    ],
    [
      'by the stage of each',
      'Split',
      `
      Deal | Stage | Sponsor | Vehicle | Amount ($)
      Trial Birch Holdings | Diligence | Example Growth Partners | Sample Beach Co-Invest II | 35,000,000
      Trial Birch Holdings | Diligence | Example Growth Partners | Demo Pension SMA | 10,000,000
      Sample Clinic Software | IC | Mock Ridge Capital | Sample Beach Co-Invest II | 25,000,000
      `,
    ],
  ])('gives nothing while it is only planned, %s', (_, tab, lines) => {
    const reading = read(tab, lines, 'Pipeline.xlsx');
    expect(reading.rows).toEqual([]);
    expect(saidLines(sheetOf(reading, tab)).join('\n')).toMatch(/not invested yet|not made yet/);
  });
});

describe('one investment that several vehicles share', () => {
  it.each([
    ['Example Granite Foods, Inc.: closing on 4 December 2026 (USD)', ['asOf']],
    ['Example Granite Foods: closing on 4 December 2026 (USD)', ['asOf']],
    ['EXAMPLE GRANITE FOODS: CLOSING 4 DECEMBER 2026 (USD)', ['asOf']],
    ['Closing of Example Granite Foods (USD)', ['asOf']],
    ['Example Granite Foods - Completion (USD)', ['asOf']],
    ['Trial Cedar Holdings, 30 September 2026, USD', []],
  ])('is what each of them holds of the company in the title: %s', (title, asked) => {
    const reading = read(
      'Closing',
      `
      ${title}

      Vehicle | Amount | %
      Sample Ridge Co-Invest Fund III, L.P. | 17,500,000 | 70.0%
      Placeholder Teachers SMA, L.P. | 7,500,000 | 30.0%
      Total | 25,000,000 | 100.0%
      `,
      'Closing book.xlsx',
    );
    const sheet = sheetOf(reading, 'Closing');
    expect(sheet).toMatchObject({ use: true, kind: 'holding' });
    expect(sheet.needs.map(({ field }) => field)).toEqual(asked);
    expect(
      reading.rows.map(({ values }) => [values.vehicle, values.committed, values.ownership]),
    ).toEqual([
      ['Sample Ridge Co-Invest Fund III, L.P.', '17500000.00', undefined],
      ['Placeholder Teachers SMA, L.P.', '7500000.00', undefined],
    ]);
  });

  it('gives nothing while its closing is still to come', () => {
    const reading = readSheets(
      [
        drawnSheet(
          'Closing',
          `
          Example Granite Foods, Inc.: closing on 29 January 2027 (USD)

          Vehicle | Amount | %
          Sample Ridge Co-Invest Fund III, L.P. | 17,500,000 | 70.0%
          Placeholder Teachers SMA, L.P. | 7,500,000 | 30.0%
          `,
        ),
      ],
      [],
      'Closing book.xlsx',
      '2026-12-23',
    );
    expect(reading.rows).toEqual([]);
    expect(saidLines(sheetOf(reading, 'Closing')).join('\n')).toContain(
      'its closing is on Jan 29, 2027, which has not come yet',
    );
  });

  it.each([
    'Sample Teachers Pension Plan: commitments (USD)',
    'Demo Cantonal: second closing (USD)',
    'Demo Cantonal: commitments at the closing on 4 December 2026 (USD)',
    'Example Granite Foods (USD)',
  ])('stays what a client promised where the title may name a client: %s', (title) => {
    const reading = read(
      'Closing',
      `
      ${title}

      Vehicle | Amount | %
      Sample Ridge Co-Invest Fund III, L.P. | 17,500,000 | 70.0%
      Placeholder Teachers SMA, L.P. | 7,500,000 | 30.0%
      `,
      'Closing book.xlsx',
    );
    expect(sheetOf(reading, 'Closing').kind).toBe('client_commitment');
  });
});

describe('the closing balance of each vehicle', () => {
  it('is no closing of a deal, and no holding', () => {
    const reading = read(
      'Balances',
      `
      Example Granite Foods: closing balances (USD)

      Vehicle | Amount | %
      Sample Ridge Co-Invest Fund III, L.P. | 17,500,000 | 70.0%
      Placeholder Teachers SMA, L.P. | 7,500,000 | 30.0%
      `,
      'Book.xlsx',
    );
    expect(sheetOf(reading, 'Balances').kind).not.toBe('holding');
  });
});

describe('a list of deals', () => {
  it.each([
    [
      'with one line for each and the vehicle it is for',
      `
      Deal | Sponsor | Vehicle | Amount ($) | Stage
      Trial Birch Holdings | Example Growth Partners | Sample Beach Co-Invest II | 35,000,000 | Diligence
      Sample Clinic Software | Mock Ridge Capital | Sample Beach Co-Invest II | 25,000,000 | IC
      Sample Harbor Foods | Demo Summit Partners | Demo Pension SMA | 12,000,000 | Screening
      `,
    ],
    [
      'with a name twice beside the same vehicle',
      `
      Deal | Sponsor | Vehicle | Amount ($) | Stage
      Trial Birch Holdings | Example Growth Partners | Sample Beach Co-Invest II | 35,000,000 | Passed
      Trial Birch Holdings | Example Growth Partners | Sample Beach Co-Invest II | 25,000,000 | IC
      `,
    ],
    [
      'with no vehicle',
      `
      Deal | Sponsor | Lead | Size ($m) | Stage
      Trial Birch Holdings | Example Growth Partners | Demo Casey | 35.0 | Diligence
      Trial Birch Holdings | Example Growth Partners | Mock Taylor | 25.0 | IC
      `,
    ],
  ])('stays one: %s', (_, lines) => {
    const reading = read('Pipeline', lines, 'Pipeline.xlsx');
    expect(sheetOf(reading, 'Pipeline')).toMatchObject({ kind: 'deal' });
  });

  it('stays what a person says it is', () => {
    const reading = read('Split', SPLIT, 'Split of deals.xlsx', [
      { sheet: 'Split', use: true, kind: 'deal' },
    ]);
    expect(sheetOf(reading, 'Split')).toMatchObject({ use: true, kind: 'deal' });
  });
});

describe('payments of several vehicles to one company', () => {
  it('stay payments', () => {
    const reading = read(
      'Flows',
      `
      Date | Company | Vehicle | Type | Amount
      2026-03-20 | Sample Harbor Foods | Sample Beach Co-Invest II | Contribution | 27,500,000
      2026-03-20 | Sample Harbor Foods | Demo Pension SMA | Contribution | 11,000,000
      `,
      'Book.xlsx',
    );
    expect(sheetOf(reading, 'Flows')).toMatchObject({ use: true, kind: 'cash_flow' });
  });
});
