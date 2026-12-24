import { describe, expect, it } from 'vitest';
import { isUnitAlone } from './corner-units.js';
import { drawnSheet, readSheets, saidLines, sheetOf } from './fixtures.js';
import { readHeading } from './headings.js';
import type { BookFileReading } from './reading.js';

/*
 * A unit where the names have their heading (decision 0041, D51): "$m" over the companies says of
 * the figures beside them that they are in millions, and nothing of the companies. Every name is
 * invented.
 */

const valuesOf = (reading: BookFileReading, ...fields: string[]): unknown[][] =>
  reading.rows.map(({ values }) => fields.map((field) => values[field]));
const asked = (reading: BookFileReading): string[] =>
  sheetOf(reading).needs.map(({ field }) => field);
const read = (lines: string, file = 'Book.xlsx', tab = 'Values'): BookFileReading =>
  readSheets(drawnSheet(tab, lines), [], file);

describe('a unit in the corner of a table', () => {
  it('is that of the figures, and the column under it has the names', () => {
    for (const [corner, value, currency] of [
      ['$m', '31000000.00', 'USD'],
      ['US$ m', '31000000.00', 'USD'],
      ['USD millions', '31000000.00', 'USD'],
      ['(in $ millions)', '31000000.00', 'USD'],
      ['$000', '31000.00', 'USD'],
      ['EUR m', '31000000.00', 'EUR'],
      ['Mio. EUR', '31000000.00', 'EUR'],
    ] as const) {
      const reading = read(`
        Fair value by quarter, Sample Beach Co-Invest I
        ${corner}                    | Q2-26 | Q3-26
        Trial Elm Insurance Services | 30.2  | 31.0
        Trial Dogwood Foods          | 14.8  | 12.1
        `);
      expect(asked(reading), corner).not.toContain('scale');
      expect(asked(reading), corner).not.toContain('company');
      expect(valuesOf(reading, 'company', 'value', 'currency')[1], corner).toEqual([
        'Trial Elm Insurance Services',
        value,
        currency,
      ]);
    }
  });

  it('is found over names with their vehicles between them', () => {
    const reading = read(`
      Fair value by quarter
      $m                           | Q2-26 | Q3-26
      Sample Beach Co-Invest I     |       |
      Trial Elm Insurance Services | 30.2  | 31.0
      Trial Dogwood Foods          | 14.8  | 12.1
      Sub-total                    | 45.0  | 43.1
      Sample Beach Co-Invest II    |       |
      Trial Fir Components         | 28.8  | 29.4
      Sample Alder Software        | 35.9  | 37.3
      Sub-total                    | 64.7  | 66.7
      Total portfolio              | 109.7 | 109.8
      `);
    expect(asked(reading)).toEqual([]);
    expect(valuesOf(reading, 'company', 'vehicle', 'value')).toEqual([
      ['Trial Elm Insurance Services', 'Sample Beach Co-Invest I', '30200000.00'],
      ['Trial Elm Insurance Services', 'Sample Beach Co-Invest I', '31000000.00'],
      ['Trial Dogwood Foods', 'Sample Beach Co-Invest I', '14800000.00'],
      ['Trial Dogwood Foods', 'Sample Beach Co-Invest I', '12100000.00'],
      ['Trial Fir Components', 'Sample Beach Co-Invest II', '28800000.00'],
      ['Trial Fir Components', 'Sample Beach Co-Invest II', '29400000.00'],
      ['Sample Alder Software', 'Sample Beach Co-Invest II', '35900000.00'],
      ['Sample Alder Software', 'Sample Beach Co-Invest II', '37300000.00'],
    ]);
  });

  it('stands in the upper row of two as well, or in the lower one', () => {
    const upper = read(`
      Company financials by quarter
      $m                    | Q2 2026     |            | Q3 2026     |
      Company               | Revenue LTM | EBITDA LTM | Revenue LTM | EBITDA LTM
      Sample Alder Software | 195.2       | 46.5       | 201.0       | 48.2
      Sample Birch Dental   | 314.8       | 41.2       | 312.4       | 39.7
      `);
    const lower = read(`
      Trend by company
                            | LTM revenue |        | LTM EBITDA |
      $m                    | Jun-26      | Sep-26 | Jun-26     | Sep-26
      Sample Alder Software | 195.2       | 201.0  | 46.5       | 48.2
      Sample Birch Dental   | 314.8       | 312.4  | 41.2       | 39.7
      `);
    for (const reading of [upper, lower]) {
      expect(sheetOf(reading).kind).toBe('quarter');
      expect(asked(reading)).toEqual([]);
      expect(valuesOf(reading, 'company', 'periodEnd', 'revenueLtm', 'ebitdaLtm')).toEqual([
        ['Sample Alder Software', '2026-06-30', '195200000.00', '46500000.00'],
        ['Sample Alder Software', '2026-09-30', '201000000.00', '48200000.00'],
        ['Sample Birch Dental', '2026-06-30', '314800000.00', '41200000.00'],
        ['Sample Birch Dental', '2026-09-30', '312400000.00', '39700000.00'],
      ]);
    }
  });

  it('is that of a plain list too', () => {
    const reading = read(`
      Sample Beach Co-Invest I, 30-Sep-26
      $m                           | Cost | Fair value
      Trial Elm Insurance Services | 19.5 | 31.0
      Trial Dogwood Foods          | 16.0 | 12.1
      `);
    expect(sheetOf(reading).kind).toBe('holding');
    expect(asked(reading)).toEqual([]);
    expect(valuesOf(reading, 'company', 'cost', 'value')).toEqual([
      ['Trial Elm Insurance Services', '19500000.00', '31000000.00'],
      ['Trial Dogwood Foods', '16000000.00', '12100000.00'],
    ]);
  });
});

describe('what stands there and is no unit of the table', () => {
  it('is told from a unit by its other words, its day or its sign', () => {
    for (const text of ['$m', 'US$ m', '(EUR 000)', 'USD', 'USD millions'])
      expect(isUnitAlone(readHeading(text)), text).toBe(true);
    for (const text of ['', '%', 'x', 'Company', 'Company ($m)', 'Sep-26, $m', 'Total $m', 'LTM'])
      expect(isUnitAlone(readHeading(text)), text).toBe(false);
  });

  it('stands over days as it does over names', () => {
    const flows = read(`
      Sample Beach Co-Invest I in Trial Elm Insurance Services
      $          | Contributions | Distributions
      2021-03-15 | 5,000,000     |
      2022-03-15 |               | 1,000,000
      `);
    expect(sheetOf(flows).kind).toBe('cash_flow');
    expect(valuesOf(flows, 'date', 'contribution', 'distribution')).toEqual([
      ['2021-03-15', '5000000.00', null],
      ['2022-03-15', null, '1000000.00'],
    ]);
  });

  it('is the heading of what the figures are called, and stays it', () => {
    const page = read(`
      Trial Cedar Holdings
      $m          | FY2025 | LTM Q3 2026
      Net revenue | 153.0  | 158.9
      Adj. EBITDA | 31.2   | 33.0
      Net debt    | 160.0  | 151.5
      Capex       | 4.0    | 4.2
      `);
    expect(sheetOf(page).columns[0]?.heading).toBe('$m');
    expect(valuesOf(page, 'company', 'revenueLtm')).toContainEqual([
      'Trial Cedar Holdings',
      '158900000.00',
    ]);
  });

  it('makes no list of vehicles or clients of figures that are kept nowhere', () => {
    const reading = read(`
      Expected proceeds, base case
      $m                           | Prob. | Next quarter | Later | Total
      Trial Elm Insurance Services | 75%   | 33.0         |       | 33.0
      Sample Cedar Logistics       | 60%   |              | 38.5  | 38.5
      `);
    expect(sheetOf(reading).use).toBe(false);
    expect(saidLines(sheetOf(reading)).join(' ')).not.toMatch(/vehicles or clients/);
  });

  it('makes no capital accounts of companies with an opening and a closing value', () => {
    const bridge = read(`
      $m                           | Opening | Additions | Closing
      Trial Elm Insurance Services | 30.2    | 0.0       | 31.0
      Trial Dogwood Foods          | 14.8    | 0.0       | 12.1
      `);
    expect(bridge.rows).toEqual([]);
    const funds = read(`
      Sample Beach Primary Program II
      $m                          | Commitment | Called | NAV
      Example Growth Partners III | 25.0       | 20.0   | 26.1
      Trial Harbor Partners V     | 15.0       | 5.0    | 4.8
      `);
    expect(sheetOf(funds).kind).toBe('commitment');
    expect(valuesOf(funds, 'fund', 'committed', 'value')).toEqual([
      ['Example Growth Partners III', '25000000.00', '26100000.00'],
      ['Trial Harbor Partners V', '15000000.00', '4800000.00'],
    ]);
  });

  it('has no currencies under it for the names of companies', () => {
    for (const corner of ['USD', '', 'Per USD'])
      for (const [one, two] of [
        ['EUR', 'GBP'],
        ['EUR/USD', 'GBP/USD'],
      ] as const) {
        const reading = read(
          `
          ${corner} | 2026-06-30 | 2026-09-30
          ${one}    | 1.08       | 1.10
          ${two}    | 1.27       | 1.30
          `,
          'Rates.xlsx',
          'Rates',
        );
        const named = reading.rows.flatMap(({ values }) => values.company ?? []);
        expect(named, `${corner}, ${one}`).toEqual([]);
      }
  });

  it('is left to its own column where that holds figures', () => {
    const reading = read(`
      Company                      | USD  | EUR
      Trial Elm Insurance Services | 19.5 | 18.0
      `);
    expect(saidLines(sheetOf(reading)).join('\n')).not.toMatch(/read in millions/);
  });

  it('leaves whole amounts whole, and a heading of the names in place', () => {
    const reading = read(`
      Sample Beach Co-Invest I, 30-Sep-26
      Company                      | Cost       | Fair value
      Trial Elm Insurance Services | 19,500,000 | 31,000,000
      Trial Dogwood Foods          | 16,000,000 | 12,100,000
      `);
    expect(asked(reading)).toEqual([]);
    expect(valuesOf(reading, 'company', 'cost')).toEqual([
      ['Trial Elm Insurance Services', '19500000.00'],
      ['Trial Dogwood Foods', '16000000.00'],
    ]);
  });
});
