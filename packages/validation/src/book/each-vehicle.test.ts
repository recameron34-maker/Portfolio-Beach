import { describe, expect, it } from 'vitest';
import { drawnSheet, readSheets, saidLines, sheetOf } from './fixtures.js';
import type { BookFileReading } from './reading.js';

/*
 * What each of our vehicles has left to invest is worked out, and is of all its clients together
 * (decision 0041, D51). Every name and every figure here is made up.
 */

const read = (lines: string, tab = 'Capacity', fileName = 'Book.xlsx'): BookFileReading =>
  readSheets(drawnSheet(tab, lines), [], fileName);
const said = (reading: BookFileReading, tab = 'Capacity'): string =>
  saidLines(sheetOf(reading, tab)).join('\n');
const records = (reading: BookFileReading, ...fields: string[]): string[] =>
  reading.rows.map(({ values }) => fields.map((field) => values[field] ?? '-').join(' | '));

describe('the capacity of our vehicles', () => {
  const lines = `
    Investment capacity
    31 October 2026, $m

     | Commitments | Invested | Approved, not funded | Follow-on reserve | Available
    Sample Harbour Co-Invest I | 180.0 | 171.3 | 0.0 | 4.6 | 4.1
    Sample Harbour Co-Invest II | 300.0 | 162.4 | 25.5 | 9.5 | 102.6
    `;

  it('is of each vehicle as a whole, whatever the file is called', () => {
    for (const fileName of ['Capacity by vehicle.xlsx', 'Capacity.xlsx']) {
      const reading = read(lines, 'Capacity', fileName);
      expect(reading.rows).toHaveLength(0);
      expect(said(reading)).toContain('It gives figures of our own vehicles and names no client');
      expect(said(reading)).not.toContain('a column for each vehicle');
    }
  });

  it('is so under a title that says by vehicle, and with the word over the names', () => {
    const reading = read(`
      Dry powder by vehicle, 30 September 2026, $m
      Vehicle | Commitments | Called | Reserve | Available
      Sample Harbour Co-Invest I | 100.0 | 80.0 | 5.0 | 15.0
      Sample Harbour Co-Invest II | 200.0 | 120.0 | 12.0 | 68.0
      `);
    expect(reading.rows).toHaveLength(0);
    expect(said(reading)).toContain('It gives figures of our own vehicles and names no client');
  });

  it('is what one client committed where the sheet names the client', () => {
    const lines = `
      Client: Placeholder Teachers, 30 September 2026, $m
      Vehicle | Commitment | Called | Available
      Sample Harbour Co-Invest I | 10.0 | 8.0 | 2.0
      Sample Harbour Co-Invest II | 20.0 | 12.0 | 8.0
      `;
    expect(read(lines).rows.map(({ kind }) => kind)).toEqual([
      'client_commitment',
      'client_commitment',
    ]);
  });

  it('asks for the client where a list has the day of each commitment and no client', () => {
    const reading = read(`
      Vehicle | Commitment ($m) | Commitment date
      Sample Harbour Co-Invest I | 10.0 | 2023-03-31
      Sample Harbour Co-Invest II | 20.0 | 2025-06-30
      `);
    expect(reading.rows.map(({ kind }) => kind)).toEqual([
      'client_commitment',
      'client_commitment',
    ]);
  });

  it('is read as a person says', () => {
    const reading = readSheets(drawnSheet('Capacity', lines), [
      {
        sheet: 'Capacity',
        use: true,
        kind: 'client_commitment',
        fixed: { client: 'Sample Client' },
      },
    ]);
    expect(records(reading, 'client', 'committed')).toEqual([
      'Sample Client | 180000000.00',
      'Sample Client | 300000000.00',
    ]);
  });
});

describe('names across the top beside a blank corner', () => {
  it('are still the vehicles where companies stand down the side', () => {
    const reading = read(
      `
      Fair value by vehicle, 30 September 2026, $m
       | Sample Harbour Co-Invest I | Sample Harbour Co-Invest II | Total
      Sample Orchard Dental | 26.1 | 7.9 | 34.0
      Mock Ferry Logistics | 12.0 | 20.0 | 32.0
      `,
      'Values',
    );
    expect(records(reading, 'company', 'vehicle', 'value')).toHaveLength(4);
  });
});
