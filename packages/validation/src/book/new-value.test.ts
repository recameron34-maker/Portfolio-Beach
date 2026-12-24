import { describe, expect, it } from 'vitest';
import { block, columnLines, drawnSheet, readSheets, saidLines, sheetOf } from './fixtures.js';
import type { BookFileReading } from './reading.js';

/*
 * The value a committee settled on, beside the one of the quarter before (decision 0041, D51).
 * Every name and every figure here is made up.
 */

const read = (lines: string, tab = 'Marks'): BookFileReading => readSheets(drawnSheet(tab, lines));
const values = (reading: BookFileReading): string[] =>
  reading.rows.map(({ values: { company, value, asOf } }) =>
    [company, value ?? '-', asOf ?? '-'].join(' | '),
  );
const said = (reading: BookFileReading, tab = 'Marks'): string =>
  saidLines(sheetOf(reading, tab)).join('\n');

const APPROVED = block(`
  Sample Quartz Robotics | 33300000.00 | 2026-09-30
  Trial Amber Logistics | 10900000.00 | 2026-09-30
`);

describe('the value of the last quarter with its day, and the new one beside it', () => {
  it.each([
    ['Carried at 30-Jun-26', 'Approved'],
    ['Value 30-Jun-26', 'Approved value'],
    ['FMV 30-Jun-26', 'New FMV'],
    ['Mark Q2 2026', 'Final mark'],
    ['NAV at 30-Jun-26', 'NAV'],
  ])('takes the new one: "%s" and "%s"', (before, after) => {
    const reading = read(`
      Marks at 30 September 2026, $m
      Vehicle | Company | Cost | ${before} | ${after}
      Sample Harbour Co-Invest I | Sample Quartz Robotics | 18.0 | 31.9 | 33.3
      Sample Harbour Co-Invest I | Trial Amber Logistics | 15.5 | 12.4 | 10.9
      `);
    expect(values(reading)).toEqual(APPROVED);
    expect(said(reading)).toContain(
      `"${before}", is not read: it is of Jun 30, 2026, and column E ("${after}") gives the value after it`,
    );
  });

  it('takes what was approved, and not what was proposed', () => {
    const reading = read(`
      Marks at 30 September 2026, $m
      Vehicle | Company | Cost | Carried at 30-Jun-26 | Proposed | Approved | Change on June
      Sample Harbour Co-Invest I | Sample Quartz Robotics | 18.0 | 31.9 | 33.3 | 33.3 | 1.4
      Sample Harbour Co-Invest I | Trial Amber Logistics | 15.5 | 12.4 | 12.4 | 10.9 | (1.5)
      `);
    expect(values(reading)).toEqual(APPROVED);
    expect(said(reading)).toContain('column F ("Approved") gives the final figure');
  });

  it('takes it where only what was proposed stands beside it', () => {
    const reading = read(`
      Marks at 30 September 2026, $m
      Vehicle | Company | Cost | Proposed | Approved
      Sample Harbour Co-Invest I | Sample Quartz Robotics | 18.0 | 33.3 | 33.3
      Sample Harbour Co-Invest I | Trial Amber Logistics | 15.5 | 12.4 | 10.9
      `);
    expect(values(reading)).toEqual(APPROVED);
  });

  it('reads both where each has a day of its own', () => {
    const reading = read(`
      Marks, $m
      Vehicle | Company | Carried at 30-Jun-26 | Approved 30-Sep-26
      Sample Harbour Co-Invest I | Sample Quartz Robotics | 31.9 | 33.3
      Sample Harbour Co-Invest I | Trial Amber Logistics | 12.4 | 10.9
      `);
    expect(values(reading).sort()).toEqual(
      block(`
        Sample Quartz Robotics | 31900000.00 | 2026-06-30
        Sample Quartz Robotics | 33300000.00 | 2026-09-30
        Trial Amber Logistics | 10900000.00 | 2026-09-30
        Trial Amber Logistics | 12400000.00 | 2026-06-30
      `),
    );
  });

  it('asks for the day where nothing gives the one of the new value', () => {
    const reading = read(`
      Vehicle | Company | Cost ($m) | FMV 30-Jun-26 ($m) | New FMV ($m)
      Sample Harbour Co-Invest I | Sample Quartz Robotics | 18.0 | 31.9 | 33.3
      Sample Harbour Co-Invest I | Trial Amber Logistics | 15.5 | 12.4 | 10.9
      `);
    expect(columnLines(sheetOf(reading, 'Marks'))).toContain('E New FMV ($m): value');
    expect(sheetOf(reading, 'Marks').needs.map(({ field }) => field)).toContain('asOf');
  });
});

describe('columns that are no new value', () => {
  it('leaves the amount approved for an investment alone', () => {
    const reading = read(
      `
      Company | Vehicle | Approved ($m) | Invested ($m) | Value 30-Sep-26 ($m)
      Sample Quartz Robotics | Sample Harbour Co-Invest I | 20.0 | 18.0 | 33.3
      Trial Amber Logistics | Sample Harbour Co-Invest I | 16.0 | 15.5 | 10.9
      `,
      'Holdings',
    );
    expect(values(reading)).toEqual(APPROVED);
    expect(said(reading, 'Holdings')).toContain('"Approved ($m)", is not read');
  });

  it('leaves an approved commitment alone', () => {
    const reading = read(
      `
      Commitments at 30 September 2026, $m
      Fund | Proposed | Approved | Committed | Commitment date
      Example Northgate Buyout VII | 30.0 | 25.0 | 25.0 | 2024-03-15
      Trial Meridian Growth III | 20.0 | 20.0 | 20.0 | 2023-06-30
      `,
      'Commitments',
    );
    expect(reading.rows.every((row) => row.values.value === undefined)).toBe(true);
  });

  it('keeps the value with its day where only a proposal stands beside it', () => {
    const reading = read(`
      Marks, $m
      Vehicle | Company | Cost | Value 30-Sep-26 | Proposed
      Sample Harbour Co-Invest I | Sample Quartz Robotics | 18.0 | 33.3 | 35.0
      Sample Harbour Co-Invest I | Trial Amber Logistics | 15.5 | 10.9 | 12.0
      `);
    expect(values(reading)).toEqual(APPROVED);
  });

  it('keeps the value of the day the title gives', () => {
    const reading = read(`
      Marks at 30 September 2026, $m
      Vehicle | Company | Cost | Value 30-Sep-26 | Value
      Sample Harbour Co-Invest I | Sample Quartz Robotics | 18.0 | 33.3 | 33.3
      Sample Harbour Co-Invest I | Trial Amber Logistics | 15.5 | 10.9 | 10.9
      `);
    expect(values(reading)).toEqual(APPROVED);
  });

  it('leaves a word alone that says of each row whether it was approved', () => {
    const reading = read(`
      Marks at 30 September 2026, $m
      Vehicle | Company | Cost | Value | Approved
      Sample Harbour Co-Invest I | Sample Quartz Robotics | 18.0 | 33.3 | Yes
      Sample Harbour Co-Invest I | Trial Amber Logistics | 15.5 | 10.9 | Yes
      `);
    expect(values(reading)).toEqual(APPROVED);
  });
});
