import { describe, expect, it } from 'vitest';
import { block, drawnSheet, readSheets, saidLines, sheetOf, skippedLines } from './fixtures.js';
import type { BookFileReading, BookGrid } from './reading.js';

/*
 * A name over two rows is one name with its parts: "Trial Bluewater" over "Co-Invest II" (decision
 * 0041, D51). Every name and every figure here is made up.
 */

const drawn = (lines: string, merged: string[] = []): BookGrid => {
  const sheet = drawnSheet('Values', lines);
  return merged.length === 0 ? sheet : { ...sheet, merged };
};
const read = (lines: string, merged: string[] = []): BookFileReading =>
  readSheets(drawn(lines, merged));
const records = (reading: BookFileReading, ...fields: string[]): string[] =>
  reading.rows.map(({ values }) => fields.map((field) => values[field] ?? '-').join(' | '));
const said = (reading: BookFileReading): string => saidLines(sheetOf(reading)).join('\n');

const WHOLE = block(`
  Sample Orchard Dental | Trial Bluewater Co-Invest II | 26100000.00
  Mock Ferry Logistics | Trial Bluewater Co-Invest II | 23600000.00
  Mock Ferry Logistics | Trial Bluewater Co-Invest III | 7900000.00
`);

describe('a house over the names of its vehicles', () => {
  it('is put before each of them where it is typed over each', () => {
    const reading = read(`
      Fair value by vehicle, 30 June 2026 ($m)

        |  | Trial Bluewater | Trial Bluewater |
      Company | Sector | Co-Invest II | Co-Invest III | Total
      Sample Orchard Dental | Healthcare | 26.1 |  | 26.1
      Mock Ferry Logistics | Industrials | 23.6 | 7.9 | 31.5
      Total |  | 49.7 | 7.9 | 57.6
      `);
    expect(records(reading, 'company', 'vehicle', 'value')).toEqual(WHOLE);
    expect(skippedLines(sheetOf(reading))).toContain(
      '3: It is the first half of the names under it.',
    );
  });

  it('is put before all of them where it stands once, merged over them or at the first', () => {
    const lines = `
      Fair value by vehicle, 30 June 2026 ($m)

        | Trial Bluewater |  |
      Company | Co-Invest II | Co-Invest III | Total
      Sample Orchard Dental | 26.1 |  | 26.1
      Mock Ferry Logistics | 23.6 | 7.9 | 31.5
      `;
    expect(records(read(lines, ['B3:C3']), 'company', 'vehicle', 'value')).toEqual(WHOLE);
    expect(records(read(lines), 'company', 'vehicle', 'value')).toEqual(WHOLE);
  });

  it('tells the vehicles of two houses with one number apart', () => {
    const reading = read(`
      Value by vehicle at 30 September 2026, $m
        | Trial Bluewater |  | Sample Beach |
      Company | Co-Invest II | Co-Invest III | Co-Invest II | Co-Invest III
      Sample Orchard Dental | 27.9 |  | 3.0 |
      Mock Ferry Logistics | 24.8 | 8.3 |  | 4.0
      `);
    expect(records(reading, 'company', 'vehicle', 'value')).toEqual(
      block(`
        Sample Orchard Dental | Trial Bluewater Co-Invest II | 27900000.00
        Mock Ferry Logistics | Trial Bluewater Co-Invest II | 24800000.00
        Mock Ferry Logistics | Trial Bluewater Co-Invest III | 8300000.00
        Sample Orchard Dental | Sample Beach Co-Invest II | 3000000.00
        Mock Ferry Logistics | Sample Beach Co-Invest III | 4000000.00
      `),
    );
  });

  it('is whole over the cost and the value of each vehicle too', () => {
    const reading = read(
      `
      Holdings by vehicle at 30 September 2026, $m
        | Trial Bluewater |  |  |
        | Co-Invest II |  | Co-Invest III |
      Company | Cost | Value | Cost | Value
      Sample Orchard Dental | 20.0 | 27.9 |  |
      Mock Ferry Logistics | 21.0 | 24.8 | 7.0 | 8.3
      `,
      ['B2:E2', 'B3:C3', 'D3:E3'],
    );
    expect(records(reading, 'company', 'vehicle', 'cost', 'value')).toEqual(
      block(`
        Sample Orchard Dental | Trial Bluewater Co-Invest II | 20000000.00 | 27900000.00
        Mock Ferry Logistics | Trial Bluewater Co-Invest II | 21000000.00 | 24800000.00
        Mock Ferry Logistics | Trial Bluewater Co-Invest III | 7000000.00 | 8300000.00
      `),
    );
  });

  it('is the manager over the funds of the manager', () => {
    const reading = read(`
      Commitments to funds, $m
        | Example Northgate |  | Mock Alder |  |
      Programme | Buyout VII | Growth III | Fund V | Fund VI | Total
      Sample Lagoon Programme I | 10.0 | 12.0 | 5.0 | 6.0 | 33.0
      Sample Lagoon Programme II | 15.0 | 10.0 | 7.0 | 8.0 | 40.0
      `);
    expect(records(reading, 'vehicle', 'fund', 'committed').slice(0, 4)).toEqual(
      block(`
        Sample Lagoon Programme I | Example Northgate Buyout VII | 10000000.00
        Sample Lagoon Programme II | Example Northgate Buyout VII | 15000000.00
        Sample Lagoon Programme I | Example Northgate Growth III | 12000000.00
        Sample Lagoon Programme II | Example Northgate Growth III | 10000000.00
      `),
    );
    expect(reading.rows).toHaveLength(8);
  });
});

describe('a word over names that is no half of them', () => {
  const NAMED = block(`
    Sample Teachers Pension Plan | Trial Bluewater Co-Invest II | 10000000.00
    Demo Insurance Mutual | Trial Bluewater Co-Invest II | 15000000.00
    Sample Teachers Pension Plan | Trial Bluewater Co-Invest III | 12000000.00
    Demo Insurance Mutual | Trial Bluewater Co-Invest III | 10000000.00
  `);

  it('is a title over names that are whole already', () => {
    const reading = read(`
      Client commitments, $m
        | Trial Bluewater |  |
      Client | Trial Bluewater Co-Invest II | Trial Bluewater Co-Invest III | Total
      Sample Teachers Pension Plan | 10.0 | 12.0 | 22.0
      Demo Insurance Mutual | 15.0 | 10.0 | 25.0
      `);
    expect(records(reading, 'client', 'vehicle', 'committed')).toEqual(NAMED);
  });

  it('sorts them, and is said to be nothing the record keeps', () => {
    const reading = read(`
      Client commitments, $m
        | Closed |  | Open |
      Client | Co-Invest II | Co-Invest III | Co-Invest IV | Co-Invest V
      Sample Teachers Pension Plan | 10.0 | 12.0 | 5.0 | 6.0
      Demo Insurance Mutual | 15.0 | 10.0 | 7.0 | 8.0
      `);
    const vehicles = new Set(reading.rows.map(({ values }) => values.vehicle));
    expect([...vehicles]).toEqual(['Co-Invest II', 'Co-Invest III', 'Co-Invest IV', 'Co-Invest V']);
    expect(said(reading)).toContain(
      'Row 2 says "Closed" and "Open" over the names, and no heading says what that is, so it is not read.',
    );
  });

  it('is what funds are for, and no house: "Buyout" over "Fund VII"', () => {
    const reading = read(`
      Commitments to funds, $m
        | Buyout |  | Growth |
      Programme | Fund VII | Fund VIII | Fund II | Fund III
      Sample Lagoon Programme I | 10.0 | 12.0 | 5.0 | 6.0
      Sample Lagoon Programme II | 15.0 | 10.0 | 7.0 | 8.0
      `);
    const funds = new Set(reading.rows.map(({ values }) => values.fund));
    expect([...funds]).toEqual(['Fund VII', 'Fund VIII', 'Fund II', 'Fund III']);
  });

  it('is a company over our vehicles where the rows are days', () => {
    const reading = read(`
      Value by company and vehicle, $m
        | Sample Orchard Dental |  | Mock Ferry Logistics |
      As of | Co-Invest II | Co-Invest III | Co-Invest II | Co-Invest III
      2026-06-30 | 26.1 | 3.0 | 23.6 | 7.9
      2026-09-30 | 27.9 | 3.1 | 24.8 | 8.3
      `);
    const names = reading.rows.map(({ values }) => values.vehicle ?? '');
    expect(names.filter((name) => /Orchard|Ferry/.test(name))).toEqual([]);
  });

  it('is the client over the vehicles it has a part of', () => {
    const reading = read(`
      Commitments by client, $m
        | Sample Teachers Pension Plan |  | Demo Insurance Mutual |
      Company | Co-Invest II | Co-Invest III | Co-Invest II | Co-Invest III
      Sample Orchard Dental | 27.9 | 1.0 | 3.0 | 2.0
      Mock Ferry Logistics | 24.8 | 8.3 | 5.0 | 4.0
      `);
    expect(reading.rows).toEqual([]);
    expect(said(reading)).not.toContain('Pension Plan Co-Invest');
  });

  it('stays the cell above it in a list with a row for each record', () => {
    const reading = read(`
      Holdings at 30 September 2026, $m
      Company | Vehicle | Fund | Cost | Value
      Sample Orchard Dental | Trial Bluewater | Example Northgate | 20.0 | 27.9
      Mock Ferry Logistics | Co-Invest III | Fund VIII | 21.0 | 24.8
      `);
    expect(records(reading, 'company', 'vehicle', 'fund')).toEqual(
      block(`
        Sample Orchard Dental | Trial Bluewater | Example Northgate
        Mock Ferry Logistics | Co-Invest III | Fund VIII
      `),
    );
  });
});
