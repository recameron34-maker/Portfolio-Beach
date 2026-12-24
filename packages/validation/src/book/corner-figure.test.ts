import { describe, expect, it } from 'vitest';
import {
  columnLines,
  drawnSheet,
  readSheets,
  saidLines,
  sheetOf,
  skippedLines,
} from './fixtures.js';
import type { BookFileReading } from './reading.js';

/*
 * A matrix whose corner says what its figures are, and the same matrix again under another title
 * (decision 0041, D51). Every name and every figure here is made up.
 */

const read = (tab: string, lines: string): BookFileReading => readSheets(drawnSheet(tab, lines));
/** Each record as its vehicle, its company and its figure. */
const figuresOf = (reading: BookFileReading): string[] =>
  reading.rows.map(({ values: { vehicle, company, fund, cost, value, committed } }) =>
    [
      vehicle,
      company ?? fund,
      ...Object.entries({ cost, value, committed }).flatMap(([key, one]) =>
        one === undefined || one === null ? [] : [`${key} ${one}`],
      ),
    ].join(' | '),
  );

describe('a corner that names the figure', () => {
  const MATRIX = `
    Co-investment matrix at 30 September 2026, $mm

    Cost | Trial Bluewater Co-Invest II | Trial Bluewater Co-Invest III | Demo Teachers Mandate | Total
    Sample Orchard Dental | 18.0 | | 6.0 | 24.0
    Mock Ferry Logistics | 22.5 | 7.5 | | 30.0
    Demo Quartz Coatings | | 20.0 | 5.0 | 25.0
    Total | 40.5 | 27.5 | 11.0 | 79.0

    Fair value | Trial Bluewater Co-Invest II | Trial Bluewater Co-Invest III | Demo Teachers Mandate | Total
    Sample Orchard Dental | 27.9 | | 9.3 | 37.2
    Mock Ferry Logistics | 24.8 | 8.3 | | 33.1
    Demo Quartz Coatings | | 23.4 | 5.9 | 29.3
    Total | 52.7 | 31.7 | 15.2 | 99.6

    MOIC | Trial Bluewater Co-Invest II | Trial Bluewater Co-Invest III | Demo Teachers Mandate | Total
    Sample Orchard Dental | 1.6x | | 1.6x | 1.6x
    Mock Ferry Logistics | 1.1x | 1.1x | | 1.1x
    Demo Quartz Coatings | | 1.2x | 1.2x | 1.2x
    Total | 1.3x | 1.2x | 1.4x | 1.3x
  `;

  it('reads each table by the word over its companies, and keeps no multiple', () => {
    const reading = read('Matrix', MATRIX);
    expect(figuresOf(reading)).toEqual([
      'Trial Bluewater Co-Invest II | Sample Orchard Dental | cost 18000000.00',
      'Trial Bluewater Co-Invest II | Mock Ferry Logistics | cost 22500000.00',
      'Trial Bluewater Co-Invest III | Mock Ferry Logistics | cost 7500000.00',
      'Trial Bluewater Co-Invest III | Demo Quartz Coatings | cost 20000000.00',
      'Demo Teachers Mandate | Sample Orchard Dental | cost 6000000.00',
      'Demo Teachers Mandate | Demo Quartz Coatings | cost 5000000.00',
      'Trial Bluewater Co-Invest II | Sample Orchard Dental | value 27900000.00',
      'Trial Bluewater Co-Invest II | Mock Ferry Logistics | value 24800000.00',
      'Trial Bluewater Co-Invest III | Mock Ferry Logistics | value 8300000.00',
      'Trial Bluewater Co-Invest III | Demo Quartz Coatings | value 23400000.00',
      'Demo Teachers Mandate | Sample Orchard Dental | value 9300000.00',
      'Demo Teachers Mandate | Demo Quartz Coatings | value 5900000.00',
    ]);
    expect(saidLines(sheetOf(reading))[0]).toContain('as the heading in A3 says');
    expect(reading.sheets.map(({ use }) => use)).toEqual([true, true, false]);
  });

  it('gives the figure to columns that say only what their amounts are in, each value once', () => {
    const reading = read(
      'Euro',
      `
      European co-investments by vehicle at 30 September 2026 (EUR/USD 1.0940)

       | Trial Bluewater Co-Invest II | | Trial Bluewater Co-Invest III | | Total |
      Fair value | EUR m | USD m | EUR m | USD m | EUR m | USD m
      Mock Ferry Logistics | 22.6 | 24.7 | 7.6 | 8.3 | 30.2 | 33.0
      Sample Fjord Pumps | 14.0 | 15.3 | | | 14.0 | 15.3
      Demo Alpine Cheese | | | 11.5 | 12.6 | 11.5 | 12.6
      Total | 36.6 | 40.0 | 19.1 | 20.9 | 55.7 | 60.9
      `,
    );
    expect(figuresOf(reading)).toEqual([
      'Trial Bluewater Co-Invest II | Mock Ferry Logistics | value 24700000.00',
      'Trial Bluewater Co-Invest II | Sample Fjord Pumps | value 15300000.00',
      'Trial Bluewater Co-Invest III | Mock Ferry Logistics | value 8300000.00',
      'Trial Bluewater Co-Invest III | Demo Alpine Cheese | value 12600000.00',
    ]);
    expect(reading.rows.every(({ values: { currency } }) => currency === 'USD')).toBe(true);
  });

  it('reads two days under each vehicle as the value at each', () => {
    const reading = read(
      'Values',
      `
      Fund values by vehicle, $m
       | Trial Bluewater SMA | | Trial Bluewater Fund of Funds II |
      NAV | 30-Jun-26 | 30-Sep-26 | 30-Jun-26 | 30-Sep-26
      Example Northgate Buyout VII | 12.0 | 13.5 | 4.0 | 4.5
      Mock Alder Growth III | 8.0 | 8.5 | 3.0 | 3.5
      `,
    );
    expect(
      reading.rows.map(({ values: { vehicle, fund, asOf, value } }) =>
        [vehicle, fund, asOf, value].join(' | '),
      ),
    ).toEqual(
      expect.arrayContaining([
        'Trial Bluewater SMA | Example Northgate Buyout VII | 2026-06-30 | 12000000.00',
        'Trial Bluewater SMA | Example Northgate Buyout VII | 2026-09-30 | 13500000.00',
        'Trial Bluewater Fund of Funds II | Mock Alder Growth III | 2026-09-30 | 3500000.00',
      ]),
    );
    expect(reading.rows).toHaveLength(8);
  });

  it('still takes the word for a heading where it is one', () => {
    const reading = read(
      'List',
      `
      Holdings at 30 September 2026, $m
      Investment | Vehicle | Cost | Fair value
      Sample Orchard Dental | Trial Bluewater Co-Invest II | 18.0 | 27.9
      Mock Ferry Logistics | Trial Bluewater Co-Invest II | 22.5 | 24.8
      `,
    );
    expect(columnLines(sheetOf(reading))).toEqual([
      'A Investment: company',
      'B Vehicle: vehicle',
      'C Cost: cost',
      'D Fair value: value',
    ]);
  });

  it('reads nothing where neither the corner nor a title names the figure', () => {
    const reading = read(
      'Matrix',
      `
      Co-investment matrix at 30 September 2026, $mm
      Company | Trial Bluewater Co-Invest II | Trial Bluewater Co-Invest III | Demo Teachers Mandate
      Sample Orchard Dental | 18.0 | | 6.0
      Mock Ferry Logistics | 22.5 | 7.5 |
      `,
    );
    expect(reading.rows).toEqual([]);
    expect(saidLines(sheetOf(reading))[0]).toContain(
      'nothing says what the figures under them are, so it is not read',
    );
  });
});

describe('the same headings again', () => {
  it('begin another table under a title that names another figure', () => {
    const reading = read(
      'Matrix',
      `
      Cost by vehicle at 30 September 2026, $mm
      Company | Trial Bluewater Co-Invest II | Trial Bluewater Co-Invest III
      Sample Orchard Dental | 18.0 |
      Mock Ferry Logistics | 22.5 | 7.5

      Fair value by vehicle at 30 September 2026, $mm
      Company | Trial Bluewater Co-Invest II | Trial Bluewater Co-Invest III
      Sample Orchard Dental | 27.9 |
      Mock Ferry Logistics | 24.8 | 8.3
      `,
    );
    expect(figuresOf(reading)).toEqual([
      'Trial Bluewater Co-Invest II | Sample Orchard Dental | cost 18000000.00',
      'Trial Bluewater Co-Invest II | Mock Ferry Logistics | cost 22500000.00',
      'Trial Bluewater Co-Invest III | Mock Ferry Logistics | cost 7500000.00',
      'Trial Bluewater Co-Invest II | Sample Orchard Dental | value 27900000.00',
      'Trial Bluewater Co-Invest II | Mock Ferry Logistics | value 24800000.00',
      'Trial Bluewater Co-Invest III | Mock Ferry Logistics | value 8300000.00',
    ]);
    expect(reading.sheets.map(({ name }) => name)).toEqual(['Matrix', 'Matrix, from row 6']);
  });

  it('begin a list of payments under a list of commitments', () => {
    const reading = read(
      'List',
      `
      Sample Harbour SMA, amounts in $

      Commitments
      Fund | Vehicle | Date | Amount
      Example Northgate Buyout VII | Sample Harbour SMA | 2021-03-15 | 30,000,000
      Mock Alder Growth III | Sample Harbour SMA | 2022-03-15 | 20,000,000

      Contributions
      Fund | Vehicle | Date | Amount
      Example Northgate Buyout VII | Sample Harbour SMA | 2021-06-15 | 3,000,000
      Mock Alder Growth III | Sample Harbour SMA | 2022-06-15 | 2,000,000
      `,
    );
    expect(reading.rows.map(({ kind }) => kind)).toEqual([
      'commitment',
      'commitment',
      'cash_flow',
      'cash_flow',
    ]);
  });

  it('go on with their list under a title that names the same figure, or none', () => {
    const reading = read(
      'Holdings',
      `
      Holdings at 30 September 2026, $mm
      Company | Vehicle | Cost | Fair value
      Sample Orchard Dental | Trial Bluewater Co-Invest II | 18.0 | 27.9
      Mock Ferry Logistics | Trial Bluewater Co-Invest II | 22.5 | 24.8

      Realized investments
      Company | Vehicle | Cost | Fair value
      Demo Quartz Coatings | Trial Bluewater Co-Invest II | 5.0 | 0.0
      `,
    );
    expect(reading.sheets).toHaveLength(1);
    expect(reading.rows).toHaveLength(3);
    expect(skippedLines(sheetOf(reading))).toContain('7: It repeats the headings.');
  });
});

describe('a heading over some payments', () => {
  const typesOf = (reading: BookFileReading): string[] =>
    reading.rows.map(({ values: { date, flowType } }) => `${date} ${flowType}`);

  it('gives them their type, and the title gives it to the ones before it', () => {
    const lines = `
      Contributions
      Date | Company | Vehicle | Amount
      2024-03-15 | Sample Orchard Dental | Trial Bluewater Co-Invest II | 5,000,000
      2024-06-28 | Mock Ferry Logistics | Trial Bluewater Co-Invest II | 6,000,000

      Distributions
      Date | Company | Vehicle | Amount
      2025-03-15 | Sample Orchard Dental | Trial Bluewater Co-Invest II | 1,000,000
      2025-06-28 | Mock Ferry Logistics | Trial Bluewater Co-Invest II | 2,000,000
    `;
    expect(typesOf(read('Flows', lines))).toEqual([
      '2024-03-15 flow_type.contribution',
      '2024-06-28 flow_type.contribution',
      '2025-03-15 flow_type.distribution',
      '2025-06-28 flow_type.distribution',
    ]);
  });

  it('gives each group its own type', () => {
    const reading = read(
      'Ledger',
      `
      Date | Company | Vehicle | Amount
      Capital calls
      2024-03-15 | Sample Orchard Dental | Sample Harbour Co-Invest I | 5,000,000
      Fees
      2025-06-28 | Mock Ferry Logistics | Sample Harbour Co-Invest I | 20,000
      Dividends
      2026-03-15 | Sample Orchard Dental | Sample Harbour Co-Invest I | 1,000,000
      `,
    );
    expect(typesOf(reading)).toEqual([
      '2024-03-15 flow_type.contribution',
      '2025-06-28 flow_type.fee',
      '2026-03-15 flow_type.distribution',
    ]);
  });

  it('gives way to a column with the type of each', () => {
    const reading = read(
      'Ledger',
      `
      Date | Company | Vehicle | Type | Amount
      Contributions
      2024-03-15 | Sample Orchard Dental | Sample Harbour Co-Invest I | Management fee | 5,000
      2024-03-15 | Sample Orchard Dental | Sample Harbour Co-Invest I | Contribution | 5,000,000
      `,
    );
    expect(typesOf(reading)).toEqual([
      '2024-03-15 flow_type.fee',
      '2024-03-15 flow_type.contribution',
    ]);
  });

  it('says what the list is about under "Investments", and no type of what is under it', () => {
    const reading = read(
      'Ledger',
      `
      Date | Company | Vehicle | Amount
      Investments
      2024-03-15 | Sample Orchard Dental | Sample Harbour Co-Invest I | -5,000,000
      2026-03-15 | Sample Orchard Dental | Sample Harbour Co-Invest I | 1,000,000
      `,
    );
    expect(typesOf(reading)).toEqual(['2024-03-15 undefined', '2026-03-15 undefined']);
  });
});
