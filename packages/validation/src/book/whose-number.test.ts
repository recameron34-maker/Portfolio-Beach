import { describe, expect, it } from 'vitest';
import { drawnSheet, readSheets, saidLines, sheetOf } from './fixtures.js';
import type { BookFileReading } from './reading.js';
import { NUMBERS_LINES } from './whose-number.js';

/*
 * "Ref" and "No." on a list of payments number the wires and the notices (decision 0041, D51).
 * Taken for the investment's own number, one investment had two.
 */

const read = (lines: string, name = 'Activity'): BookFileReading =>
  readSheets([drawnSheet(name, lines)]);
const numbers = (reading: BookFileReading): unknown[] =>
  reading.rows.map(({ values }) => values.investmentNumber ?? null);

describe('a number on each line of a list', () => {
  it('is that of the wire where one company has two of them', () => {
    const reading = read(`
      Sample Beach Co-Invest II, L.P. - capital activity (USD)
      |
      Ref | Date | Company | Paid in | Received
      W-0822 | 2024-08-22 | Demo Foundry Group | | 3,050,000
      W-1007 | 2024-10-07 | Trial Pinecone Logistics | 8,000,000 |
      W-0328 | 2025-03-28 | Trial Cedar Holdings | | 3,400,000
      W-0217 | 2026-02-17 | Trial Pinecone Logistics | 4,000,000 |
    `);
    expect(numbers(reading)).toEqual([null, null, null, null]);
    expect(saidLines(sheetOf(reading)).join(' ')).toContain(
      `Column A, "Ref", is not read: ${NUMBERS_LINES.payments}.`,
    );
  });

  it('is that of the notice where each stands once', () => {
    const reading = read(`
      No. | Vehicle | Fund | Due | Called
      26-01 | Demo Headland Fund of Funds II | Trial Marram Buyout Fund VI | 2026-02-12 | 1,400,000
      26-02 | Example Shoal SMA | Mock Lapwing Growth III | 2026-02-12 | 700,000
    `);
    expect(numbers(reading)).toEqual([null, null]);
  });

  it('is that of the investment where it comes back with its name', () => {
    const reading = read(`
      Ref | Date | Company | Type | Amount
      IN-1041 | 2024-08-22 | Demo Foundry Group | Contribution | 3,050,000
      IN-1042 | 2024-10-07 | Trial Pinecone Logistics | Contribution | 8,000,000
      IN-1041 | 2026-02-17 | Demo Foundry Group | Distribution | 4,000,000
    `);
    expect(numbers(reading)).toEqual(['IN-1041', 'IN-1042', 'IN-1041']);
  });

  it('is that of the investment on a schedule, and with a heading that says so', () => {
    const schedule = read(
      `
      Ref | Company | Vehicle | Cost | Fair value | As of
      IN-1041 | Demo Foundry Group | Sample Beach Co-Invest I | 3,050,000 | 4,000,000 | 2026-09-30
      IN-1042 | Trial Pinecone Logistics | Sample Beach Co-Invest I | 8,000,000 | 9,000,000 | 2026-09-30
      `,
      'Holdings',
    );
    expect(numbers(schedule)).toEqual(['IN-1041', 'IN-1042']);
    const said = read(`
      Investment number | Date | Company | Type | Amount
      IN-1041 | 2024-08-22 | Demo Foundry Group | Contribution | 3,050,000
      IN-1042 | 2024-10-07 | Trial Pinecone Logistics | Contribution | 8,000,000
    `);
    expect(numbers(said)).toEqual(['IN-1041', 'IN-1042']);
  });

  it('stays the only thing that says whose the payments are where no name does', () => {
    const reading = read(`
      ID | Date | Type | Amount
      IN-1041 | 2024-08-22 | Contribution | 3,050,000
      IN-1042 | 2024-10-07 | Contribution | 8,000,000
    `);
    expect(numbers(reading)).toEqual(['IN-1041', 'IN-1042']);
  });

  it('is of a person who says so', () => {
    const lines = `
      Ref | Date | Company | Type | Amount
      W-1 | 2024-08-22 | Demo Foundry Group | Contribution | 3,050,000
      W-2 | 2024-10-07 | Trial Pinecone Logistics | Contribution | 8,000,000
    `;
    const choice = { sheet: 'Activity', use: true, columns: { A: 'investmentNumber' } };
    expect(numbers(readSheets([drawnSheet('Activity', lines)], [choice]))).toEqual(['W-1', 'W-2']);
  });
});
