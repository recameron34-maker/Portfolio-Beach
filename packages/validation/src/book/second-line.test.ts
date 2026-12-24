import { describe, expect, it } from 'vitest';
import {
  block,
  drawnSheet,
  readSheets,
  rowLines,
  saidLines,
  sheetOf,
  skippedLines,
} from './fixtures.js';
import type { BookFileReading } from './reading.js';

/*
 * A line of words under the names across a table, or over them: the currency, the sponsor, the
 * sector or the vintage of each (decision 0041, D51). It says something of every name and is no
 * row of headings. Every name and every figure here is made up.
 */

const read = (lines: string, name = 'Data'): BookFileReading => readSheets(drawnSheet(name, lines));
/** What each record is of: its kind, some of its fields, and nothing of the cells. */
const records = (reading: BookFileReading, ...fields: string[]): string[] =>
  reading.rows.map(({ kind, values }) =>
    [kind, ...fields.map((field) => values[field] ?? '-')].join(' | '),
  );
const said = (reading: BookFileReading): string => saidLines(sheetOf(reading)).join('\n');

describe('a line under the names of companies', () => {
  it('gives the currency of each, over the last twelve months of every quarter', () => {
    const reading = read(`
      LTM EBITDA by company (local currency, m)

      Quarter end | Sample Orchard Dental | Mock Ferry Logistics | Demo Quartz Coatings
      Currency | USD | EUR | GBP
      2026-03-31 | 26.3 | 34.6 | 17.1
      2026-06-30 | 27.5 | 34.4 | 18.3
      `);
    expect(records(reading, 'company', 'periodEnd', 'ebitdaLtm', 'currency')).toEqual(
      block(`
        quarter | Sample Orchard Dental | 2026-03-31 | 26300000.00 | USD
        quarter | Sample Orchard Dental | 2026-06-30 | 27500000.00 | USD
        quarter | Mock Ferry Logistics | 2026-03-31 | 34600000.00 | EUR
        quarter | Mock Ferry Logistics | 2026-06-30 | 34400000.00 | EUR
        quarter | Demo Quartz Coatings | 2026-03-31 | 17100000.00 | GBP
        quarter | Demo Quartz Coatings | 2026-06-30 | 18300000.00 | GBP
      `),
    );
    expect(sheetOf(reading).needs).toEqual([]);
    expect(skippedLines(sheetOf(reading))).toContain('4: It gives the currency of each name.');
  });

  it('gives the sponsor of each, who is not the one the figures are of', () => {
    const reading = read(`
      LTM EBITDA by company ($m)

      Quarter end | Sample Orchard Dental | Mock Ferry Logistics
      Sponsor | Example Northgate Capital | Mock Alder Partners
      2026-06-30 | 27.5 | 34.4
      2026-09-30 | 28.4 | 34.2
      `);
    expect(records(reading, 'company', 'periodEnd', 'ebitdaLtm')).toEqual(
      block(`
        quarter | Sample Orchard Dental | 2026-06-30 | 27500000.00
        quarter | Sample Orchard Dental | 2026-09-30 | 28400000.00
        quarter | Mock Ferry Logistics | 2026-06-30 | 34400000.00
        quarter | Mock Ferry Logistics | 2026-09-30 | 34200000.00
      `),
    );
    expect(sheetOf(reading).headerRow).toBe(3);
  });

  it('says it of values by day as well, and no day is a sponsor', () => {
    const reading = read(`
      Fair value by company, Trial Bluewater Co-Invest II, $m

      As of | Sample Orchard Dental | Mock Ferry Logistics
      Sponsor | Example Northgate Capital | Mock Alder Partners
      2026-06-30 | 26.1 | 23.6
      2026-09-30 | 27.9 | 24.8
      `);
    expect(records(reading, 'company', 'asOf', 'value', 'sponsor')).toEqual(
      block(`
        holding | Sample Orchard Dental | 2026-06-30 | 26100000.00 | Example Northgate Capital
        holding | Sample Orchard Dental | 2026-09-30 | 27900000.00 | Example Northgate Capital
        holding | Mock Ferry Logistics | 2026-06-30 | 23600000.00 | Mock Alder Partners
        holding | Mock Ferry Logistics | 2026-09-30 | 24800000.00 | Mock Alder Partners
      `),
    );
  });

  it('says it beside vehicles on the rows, and no vehicle is a sponsor', () => {
    const reading = read(`
      Cost by vehicle at 30 September 2026, $m

      Vehicle | Demo Quartz Coatings | Sample Harbour Vet
      Sponsor | Trial Meridian Partners | Sample Quay Capital
      Trial Bluewater Co-Invest III | 12.0 | 20.0
      Sample Lagoon Programme II |  | 5.0
      `);
    expect(records(reading, 'vehicle', 'company', 'sponsor', 'cost', 'asOf')).toEqual(
      block(`
        holding | Trial Bluewater Co-Invest III | Demo Quartz Coatings | Trial Meridian Partners | 12000000.00 | 2026-09-30
        holding | Trial Bluewater Co-Invest III | Sample Harbour Vet | Sample Quay Capital | 20000000.00 | 2026-09-30
        holding | Sample Lagoon Programme II | Sample Harbour Vet | Sample Quay Capital | 5000000.00 | 2026-09-30
      `),
    );
  });

  it('can be one of several: the vehicle, the sector and the status of each', () => {
    const reading = read(`
      Fair value by company, $m

      As of | Sample Orchard Dental | Mock Ferry Logistics
      Vehicle | Trial Bluewater Co-Invest II | Trial Bluewater Co-Invest III
      Sector | Healthcare | Industrials
      2026-06-30 | 26.1 | 23.6
      2026-09-30 | 27.9 | 24.8
      `);
    expect(records(reading, 'company', 'vehicle', 'sector', 'asOf', 'value')).toEqual(
      block(`
        holding | Sample Orchard Dental | Trial Bluewater Co-Invest II | sector.healthcare | 2026-06-30 | 26100000.00
        holding | Sample Orchard Dental | Trial Bluewater Co-Invest II | sector.healthcare | 2026-09-30 | 27900000.00
        holding | Mock Ferry Logistics | Trial Bluewater Co-Invest III | sector.industrials | 2026-06-30 | 23600000.00
        holding | Mock Ferry Logistics | Trial Bluewater Co-Invest III | sector.industrials | 2026-09-30 | 24800000.00
      `),
    );
  });
});

describe('a line under the names of funds', () => {
  it('gives the manager of each, and no figure is of a manager', () => {
    const reading = read(`
      Sample Lagoon Programme II: NAV by fund, $m

      Date | Example Northgate Buyout VII | Mock Alder Europe Fund V
      Manager | Example Northgate Capital | Mock Alder Partners
      2026-06-30 | 33.5 | 20.7
      2026-09-30 | 34.0 | 20.9
      `);
    expect(records(reading, 'fund', 'asOf', 'value')).toEqual(
      block(`
        mark | Example Northgate Buyout VII | 2026-06-30 | 33500000.00
        mark | Example Northgate Buyout VII | 2026-09-30 | 34000000.00
        mark | Mock Alder Europe Fund V | 2026-06-30 | 20700000.00
        mark | Mock Alder Europe Fund V | 2026-09-30 | 20900000.00
      `),
    );
  });

  it('gives the vintage of each, which is no year of the figures', () => {
    const reading = read(`
      NAV by fund, $m

      Date | Example Northgate Buyout VII | Mock Alder Europe Fund V
      Vintage | 2021 | 2023
      2026-06-30 | 33.5 | 20.7
      2026-09-30 | 34.0 | 20.9
      `);
    expect(records(reading, 'fund', 'asOf', 'value')).toEqual(
      block(`
        mark | Example Northgate Buyout VII | 2026-06-30 | 33500000.00
        mark | Example Northgate Buyout VII | 2026-09-30 | 34000000.00
        mark | Mock Alder Europe Fund V | 2026-06-30 | 20700000.00
        mark | Mock Alder Europe Fund V | 2026-09-30 | 20900000.00
      `),
    );
  });
});

describe('a line over the names', () => {
  it('gives the currency of each, which is not asked of them all', () => {
    const reading = read(`
      LTM EBITDA by company, millions

       | USD | EUR | GBP
      Quarter end | Sample Orchard Dental | Mock Ferry Logistics | Placeholder Vet Clinics
      2026-06-30 | 27.5 | 34.4 | 4.9
      2026-09-30 | 28.4 | 34.2 | 4.4
      `);
    expect(records(reading, 'company', 'periodEnd', 'ebitdaLtm', 'currency')).toEqual(
      block(`
        quarter | Sample Orchard Dental | 2026-06-30 | 27500000.00 | USD
        quarter | Sample Orchard Dental | 2026-09-30 | 28400000.00 | USD
        quarter | Mock Ferry Logistics | 2026-06-30 | 34400000.00 | EUR
        quarter | Mock Ferry Logistics | 2026-09-30 | 34200000.00 | EUR
        quarter | Placeholder Vet Clinics | 2026-06-30 | 4900000.00 | GBP
        quarter | Placeholder Vet Clinics | 2026-09-30 | 4400000.00 | GBP
      `),
    );
    expect(sheetOf(reading).needs).toEqual([]);
  });

  it('gives the vehicle of each', () => {
    const reading = read(`
      Fair value by company, $m
      Vehicle | Trial Bluewater Co-Invest II | Trial Bluewater Co-Invest III
      Company | Sample Orchard Dental | Mock Ferry Logistics
      2026-06-30 | 26.1 | 23.6
      2026-09-30 | 27.9 | 24.8
      `);
    expect(records(reading, 'company', 'vehicle', 'asOf', 'value')).toEqual(
      block(`
        mark | Sample Orchard Dental | Trial Bluewater Co-Invest II | 2026-06-30 | 26100000.00
        mark | Sample Orchard Dental | Trial Bluewater Co-Invest II | 2026-09-30 | 27900000.00
        mark | Mock Ferry Logistics | Trial Bluewater Co-Invest III | 2026-06-30 | 23600000.00
        mark | Mock Ferry Logistics | Trial Bluewater Co-Invest III | 2026-09-30 | 24800000.00
      `),
    );
  });
});

describe('several lines, and lines that are no longer than some of the names', () => {
  it('tells the values of funds by their days, with a manager and a vintage under each fund', () => {
    const reading = read(`
      NAV by fund, $m
      Fund | Example Northgate Buyout VII | Mock Alder Europe Fund V | Total
      Manager | Example Northgate Capital | Mock Alder Partners |
      Vintage | 2021 | 2023 |
      2026-06-30 | 33.5 | 20.7 | 54.2
      2026-09-30 | 34.0 | 20.9 | 54.9
      `);
    expect(records(reading, 'fund', 'asOf', 'value')).toEqual(
      block(`
        mark | Example Northgate Buyout VII | 2026-06-30 | 33500000.00
        mark | Example Northgate Buyout VII | 2026-09-30 | 34000000.00
        mark | Mock Alder Europe Fund V | 2026-06-30 | 20700000.00
        mark | Mock Alder Europe Fund V | 2026-09-30 | 20900000.00
      `),
    );
    expect(sheetOf(reading).needs).toEqual([]);
    expect(said(reading)).toMatch(
      'Row 4 gives the vintage of each name, and a value has no place for it.',
    );
  });

  it.each([
    ['merged over its companies', ['B2:C2', 'D2:E2']],
    ['at the first of them', undefined],
  ])('takes a vehicle for that of all its companies where it stands %s', (_, merged) => {
    // One company is held twice, and each part is in the vehicle over it.
    const sheet = drawnSheet(
      'Data',
      `
      Fair value by investment, USD m
       | Trial Bluewater Co-Invest II | | Trial Bluewater Co-Invest III | |
      As of | Sample Orchard Dental | Mock Ferry Logistics | Mock Ferry Logistics | Demo Quartz Coatings | Total
      2026-06-30 | 26.1 | 23.6 | 7.9 | 20.0 | 77.6
      2026-09-30 | 27.9 | 24.8 | 8.3 | 23.4 | 84.4
      `,
    );
    const reading = readSheets(merged === undefined ? sheet : { ...sheet, merged });
    expect(records(reading, 'vehicle', 'company', 'asOf', 'value')).toEqual(
      block(`
        mark | Trial Bluewater Co-Invest II | Sample Orchard Dental | 2026-06-30 | 26100000.00
        mark | Trial Bluewater Co-Invest II | Sample Orchard Dental | 2026-09-30 | 27900000.00
        mark | Trial Bluewater Co-Invest II | Mock Ferry Logistics | 2026-06-30 | 23600000.00
        mark | Trial Bluewater Co-Invest II | Mock Ferry Logistics | 2026-09-30 | 24800000.00
        mark | Trial Bluewater Co-Invest III | Mock Ferry Logistics | 2026-06-30 | 7900000.00
        mark | Trial Bluewater Co-Invest III | Mock Ferry Logistics | 2026-09-30 | 8300000.00
        mark | Trial Bluewater Co-Invest III | Demo Quartz Coatings | 2026-06-30 | 20000000.00
        mark | Trial Bluewater Co-Invest III | Demo Quartz Coatings | 2026-09-30 | 23400000.00
      `),
    );
  });

  it('leaves out what a line of statuses calls not made yet, with a total beside the names', () => {
    const reading = read(`
      Allocation grid at 30 September 2026 ($m)
      Vehicle | Demo Quartz Coatings | Sample Harbour Vet | Trial Signal Software | Mock Cedar Packaging | Allocated
      Sponsor | Trial Meridian Partners | Sample Quay Capital | Example Northgate Capital | Mock Alder Partners |
      Status | Closed | Closed | In diligence | Passed |
      Trial Bluewater Co-Invest III | 12.0 | 20.0 | 15.0 | | 47.0
      Demo Teachers Mandate | 8.0 | | 10.0 | | 18.0
      Total | 20.0 | 20.0 | 25.0 | | 65.0
      `);
    expect(records(reading, 'vehicle', 'company', 'sponsor', 'committed')).toEqual(
      block(`
        holding | Trial Bluewater Co-Invest III | Demo Quartz Coatings | Trial Meridian Partners | 12000000.00
        holding | Demo Teachers Mandate | Demo Quartz Coatings | Trial Meridian Partners | 8000000.00
        holding | Trial Bluewater Co-Invest III | Sample Harbour Vet | Sample Quay Capital | 20000000.00
      `),
    );
    expect(skippedLines(sheetOf(reading)).join()).toMatch('Its status in D4 is "In diligence"');
  });
});

describe('rows of headings that only look like such a line', () => {
  it('are read as before', () => {
    // The word heads the names under it, and the row over it is a title in several cells.
    const list = read(`
      Trial Bluewater Partners | Holdings | 30 September 2026
      Sponsor | Company | Cost | Fair value
      Example Northgate Capital | Sample Orchard Dental | 20000000 | 26100000
      Mock Alder Partners | Mock Ferry Logistics | 21000000 | 23600000
      `);
    expect(records(list, 'sponsor', 'company', 'cost', 'value')).toEqual(
      block(`
        holding | Example Northgate Capital | Sample Orchard Dental | 20000000.00 | 26100000.00
        holding | Mock Alder Partners | Mock Ferry Logistics | 21000000.00 | 23600000.00
      `),
    );
    // Two rows of headings: the vehicles over the figures of each.
    const under = read(`
       | Trial Bluewater Co-Invest II | | Trial Bluewater Co-Invest III |
      Company | Cost | Fair value | Cost | Fair value
      Sample Orchard Dental | 20000000 | 26100000 | 5000000 | 6000000
      Mock Ferry Logistics | 21000000 | 23600000 | 7000000 | 7900000
      `);
    expect(rowLines(under)).toHaveLength(4);
    expect(records(under, 'company', 'vehicle')).toContain(
      'holding | Mock Ferry Logistics | Trial Bluewater Co-Invest III',
    );
  });

  it('leave a list of sponsors with a column for each member of the team as it was', () => {
    const reading = read(`
       | Deal team | Deal team
      Sponsor | Lead | Second
      Example Northgate Capital | A. Sample | B. Trial
      Mock Alder Partners | C. Demo | D. Mock
      `);
    expect(records(reading, 'sponsor')).toEqual(
      block(`
        sponsor | Example Northgate Capital
        sponsor | Mock Alder Partners
      `),
    );
  });

  it('leave a sheet on its side, whose rows are the facts of each name', () => {
    const reading = read(`
      At 30 September 2026
       | Sample Orchard Dental | Mock Ferry Logistics
      Sponsor | Example Northgate Capital | Mock Alder Partners
      Vehicle | Trial Bluewater Co-Invest II | Trial Bluewater Co-Invest III
      Cost | 20000000 | 21000000
      Fair value | 26100000 | 23600000
      `);
    expect(records(reading, 'company', 'sponsor', 'vehicle', 'cost', 'value')).toEqual(
      block(`
        holding | Sample Orchard Dental | Example Northgate Capital | Trial Bluewater Co-Invest II | 20000000.00 | 26100000.00
        holding | Mock Ferry Logistics | Mock Alder Partners | Trial Bluewater Co-Invest III | 21000000.00 | 23600000.00
      `),
    );
  });

  it('are no line where two words stand under one name, which part its figures', () => {
    const reading = read(`
      Client commitments (USD)
      Client | Trial Bluewater Co-Invest II | | Trial Bluewater Co-Invest III |
       | Hard | Soft | Hard | Soft
      Demo Teachers Pension Plan | 9000000 | 640000 | 5000000 | 360000
      Sample Harbour Endowment | 2000000 | 670000 | 1000000 | 330000
      `);
    expect(rowLines(reading)).toEqual([]);
  });

  it('take no sponsors on the rows for a line, whatever stands over them', () => {
    const reading = read(`
      Commitments ($m)
       | Trial Bluewater Co-Invest II | Trial Bluewater Co-Invest III
      Client | Class A | Class B
      Demo Teachers Pension Plan | 12.0 | 20.0
      Sample Harbour Endowment | 8.0 | 5.0
      `);
    expect(said(reading)).not.toMatch(/of each name/);
    expect(records(reading, 'client').join()).not.toMatch(/Class/);
  });
});
