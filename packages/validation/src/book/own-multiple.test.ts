import { describe, expect, it } from 'vitest';
import { columnLines, drawnSheet, readSheets, saidLines, sheetOf } from './fixtures.js';
import type { BookFileReading } from './reading.js';

/*
 * "Multiple" is how many times the cost came back only when it is: it heads the multiple of the
 * EBITDA as well, and in a bridge what that added to the value (decision 0041, D51). Every name
 * and every figure here is made up.
 */

const read = (lines: string, name = 'Holdings'): BookFileReading =>
  readSheets(drawnSheet(name, lines));
/** The stated multiple of each holding; the company's own figures are an entry of their own. */
const multiples = ({ rows }: BookFileReading): string[] =>
  rows
    .filter(({ kind }) => kind !== 'quarter')
    .map(({ values }) => values.statedMultiple ?? '-');
const said = (reading: BookFileReading): string => saidLines(sheetOf(reading)).join('\n');

describe('a column headed only "Multiple" that is another figure', () => {
  it('gives way to the column headed MOIC, in a bridge from cost to value', () => {
    const reading = read(
      `
      From cost to value at 30-Sep-26, $m
      Company | Vehicle | Cost | EBITDA growth | Multiple | Debt paydown | Value | MOIC
      Sample Quartz Robotics | Sample Harbour Co-Invest I | 18.0 | 9.8 | 3.1 | 2.4 | 33.3 | 1.85x
      Trial Amber Logistics | Sample Harbour Co-Invest I | 15.5 | (3.9) | (1.8) | 1.1 | 10.9 | 0.70x
      Demo Pearl Diagnostics | Sample Harbour Co-Invest II | 27.0 | 6.4 | 0.0 | 1.7 | 35.1 | 1.30x
      Total |  | 60.5 | 12.3 | 1.3 | 5.2 | 79.3 | 1.31x
      `,
      'Bridge',
    );
    expect(multiples(reading)).toEqual(['1.85', '0.7', '1.3']);
    expect(reading.rows.map(({ values }) => [values.cost, values.value])).toEqual([
      ['18000000.00', '33300000.00'],
      ['15500000.00', '10900000.00'],
      ['27000000.00', '35100000.00'],
    ]);
    expect(said(reading)).toContain(
      'Column E, "Multiple", is not read: column H ("MOIC") gives how many times the cost came back, and this is another figure.',
    );
  });

  it('gives way to it where it is the multiple of the EBITDA', () => {
    const reading = read(`
      Sample Harbour Co-Invest II, 30 September 2026, $m
      Company | Cost | FMV | Multiple | MOIC | Method
      Example Indigo Software | 24.0 | 40.8 | 15.0x | 1.70x | Comparables
      Demo Pearl Diagnostics | 27.0 | 35.1 | 11.5x | 1.30x | Comparables
      `);
    expect(multiples(reading)).toEqual(['1.7', '1.3']);
  });

  it('is left out against value over cost where no other column gives it', () => {
    const reading = read(`
      Sample Harbour Co-Invest II, 30 September 2026, $m
      Company | Cost | FMV | Multiple
      Example Indigo Software | 24.0 | 40.8 | 15.0x
      Demo Pearl Diagnostics | 27.0 | 35.1 | 11.5x
      `);
    expect(reading.rows).toHaveLength(2);
    expect(multiples(reading)).toEqual(['-', '-']);
    expect(said(reading)).toContain(
      'Column D, "Multiple", is not read: it is not the value over the cost of its row, so it is the multiple of something else, or what that added to the value.',
    );
  });

  it('is left out where it is what a higher multiple added, in millions', () => {
    const reading = read(
      `
      Where the gain came from, since entry to 30 September 2026, $m
      Company | Vehicle | Cost | EBITDA | Multiple | Debt | Value
      Example Indigo Software | Sample Harbour Co-Invest II | 24.0 | 12.6 | 2.7 | 1.5 | 40.8
      Demo Pearl Diagnostics | Sample Harbour Co-Invest II | 27.0 | 6.4 | 0.0 | 1.7 | 35.1
      `,
      'Attribution',
    );
    expect(multiples(reading)).toEqual(['-', '-']);
  });

  it('is left out where some of it is below zero, whatever stands beside it', () => {
    const reading = read(`
      Holdings at 30 September 2026, $m
      Company | Vehicle | Cost | Multiple
      Example Indigo Software | Sample Harbour Co-Invest II | 24.0 | 2.7
      Demo Pearl Diagnostics | Sample Harbour Co-Invest II | 27.0 | (1.1)
      `);
    expect(multiples(reading)).toEqual(['-', '-']);
    expect(said(reading)).toContain('some of its figures are below zero');
  });

  it('is the enterprise value over the EBITDA where both stand beside it', () => {
    const reading = read(`
      Holdings at 30 September 2026, $m
      Company | Vehicle | Cost | FMV | EV | LTM EBITDA | Multiple
      Example Indigo Software | Sample Harbour Co-Invest II | 24.0 | 40.8 | 150.0 | 12.0 | 12.5x
      Demo Pearl Diagnostics | Sample Harbour Co-Invest II | 27.0 | 35.1 | 99.0 | 9.0 | 11.0x
      `);
    expect(multiples(reading)).toEqual(['-', '-']);
    expect(said(reading)).toContain('it is the enterprise value over the EBITDA');
  });
});

describe('a column headed "Multiple" that is what it says', () => {
  it('is value over cost, with one decimal as well', () => {
    const reading = read(`
      Sample Harbour Co-Invest II, 30 September 2026, $m
      Company | Cost | FMV | Multiple
      Example Indigo Software | 24.0 | 40.8 | 1.7x
      Demo Pearl Diagnostics | 27.0 | 35.1 | 1.3x
      `);
    expect(multiples(reading)).toEqual(['1.7', '1.3']);
    expect(said(reading)).not.toContain('Multiple"');
  });

  it('counts what came back already, beside it or not', () => {
    const beside = read(`
      Sample Harbour Co-Invest II, 30 September 2026, $m
      Company | Cost | Realized proceeds | FMV | Multiple
      Example Indigo Software | 24.0 | 12.0 | 30.0 | 1.75x
      Demo Pearl Diagnostics | 27.0 | 10.8 | 27.0 | 1.40x
      `);
    expect(multiples(beside)).toEqual(['1.75', '1.4']);
    const apart = read(`
      Sample Harbour Co-Invest II, 30 September 2026, $m
      Company | Cost | FMV | Multiple
      Example Indigo Software | 24.0 | 30.0 | 1.75x
      Demo Pearl Diagnostics | 27.0 | 27.0 | 1.40x
      Mock Opal Payments | 20.0 | 22.0 | 1.10x
      `);
    expect(multiples(apart)).toEqual(['1.75', '1.4', '1.1']);
  });

  it('is kept, and said to be another figure, where no row bears it out', () => {
    const reading = read(`
      Sample Harbour Co-Invest II, 30 September 2026, $m
      Company | Cost | FMV | Multiple
      Example Indigo Software | 24.0 | 30.0 | 1.75x
      Demo Pearl Diagnostics | 27.0 | 27.0 | 1.40x
      `);
    expect(multiples(reading)).toEqual(['1.75', '1.4']);
    expect(said(reading)).toContain(
      'Column D ("Multiple") is more than the value over the cost on every row. It is read as the stated multiple, which counts what came back already. If it is another figure, leave the column out.',
    );
  });

  it('is of a fund with what it has paid out, which the list need not give', () => {
    const reading = read(
      `
      Fund commitments at 30 September 2026, $m
      Fund | Manager | Commitment | Called | NAV | Multiple
      Example Northgate Buyout VII | Example Northgate Capital | 20.0 | 15.0 | 16.0 | 1.52x
      Mock Alder Europe Fund V | Mock Alder Partners | 10.0 | 8.0 | 7.0 | 1.31x
      `,
      'Funds',
    );
    expect(multiples(reading)).toEqual(['1.52', '1.31']);
    expect(said(reading)).not.toContain('"Multiple"');
  });

  it('stays where one row of several has a slip', () => {
    const reading = read(`
      Sample Harbour Co-Invest II, 30 September 2026, $m
      Company | Cost | FMV | Multiple
      Example Indigo Software | 24.0 | 40.8 | 1.70x
      Demo Pearl Diagnostics | 27.0 | 35.1 | 13.0x
      Mock Opal Payments | 20.0 | 22.0 | 1.10x
      `);
    expect(multiples(reading)).toEqual(['1.7', '13', '1.1']);
  });

  it('is not held against amounts in other units', () => {
    const reading = read(`
      Sample Harbour Co-Invest II, 30 September 2026
      Company | Cost ($) | FMV ($m) | Multiple
      Example Indigo Software | 24,000,000 | 40.8 | 1.70x
      Demo Pearl Diagnostics | 27,000,000 | 35.1 | 1.30x
      `);
    expect(multiples(reading)).toEqual(['1.7', '1.3']);
  });

  it('is read as before beside a column that says the same, and where a person chose it', () => {
    const lines = `
      Sample Harbour Co-Invest II, 30 September 2026, $m
      Company | Cost | FMV | Multiple | MOIC
      Example Indigo Software | 24.0 | 40.8 | 1.70x | 1.70x
      Demo Pearl Diagnostics | 27.0 | 35.1 | 1.30x | 1.30x
      `;
    expect(columnLines(sheetOf(read(lines)))).toContain('D Multiple: statedMultiple');
    const other = drawnSheet(
      'Holdings',
      `
      Company | Vehicle | Cost | FMV | Multiple | As of
      Example Indigo Software | Sample Harbour Co-Invest II | 24.0 | 40.8 | 15.0x | 2026-09-30
      `,
    );
    const given = readSheets(other, [
      { sheet: 'Holdings', use: true, columns: { E: 'statedMultiple' } },
    ]);
    expect(given.rows.map(({ values }) => values.statedMultiple)).toEqual(['15']);
  });

  it('is left alone in a list that gives no value', () => {
    const reading = read(
      `
      Realized co-investments
      Company | Vehicle | As of | Cost | Multiple | IRR
      Example Indigo Software | Sample Harbour Co-Invest II | 2026-09-30 | 24.0 | 2.7x | 21.0%
      Demo Pearl Diagnostics | Sample Harbour Co-Invest II | 2026-09-30 | 27.0 | 1.1x | 4.0%
      `,
    );
    expect(columnLines(sheetOf(reading))).toContain('E Multiple: statedMultiple');
    expect(said(reading)).not.toContain('another figure');
  });
});
