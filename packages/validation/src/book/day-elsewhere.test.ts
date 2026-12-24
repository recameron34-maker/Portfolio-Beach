import { describe, expect, it } from 'vitest';
import { drawnSheet, readSheets, sheetOf } from './fixtures.js';
import type { BookFileReading, BookGrid } from './reading.js';

/*
 * What is asked of the day of a sheet, where another sheet of the file gives one (decision 0041,
 * D51). Every name and figure is invented.
 */

const sheet = (name: string, lines: string): BookGrid => drawnSheet(name, `\n${lines}\n`);
const askedOf = (reading: BookFileReading, name = 'Marks'): string[] =>
  sheetOf(reading, name).needs.map(({ field, reason }) => `${field}: ${reason}`);

const MARKS = `Company | Vehicle | Fair value
Trial Cedar Labs | Sample Beach Co-Invest I | 28,900,000
Demo Lakeside Hotels | Sample Beach Co-Invest I | 22,400,000`;
const positions = (title: string): string => `${title}
Company | Vehicle | Cost | Fair value
Trial Cedar Labs | Sample Beach Co-Invest I | 17,500,000 | 28,900,000
Demo Lakeside Hotels | Sample Beach Co-Invest I | 20,000,000 | 22,400,000`;
const FIRST = 'asOf: Nothing on this sheet says which day the figures are of.';

describe('a sheet without a day beside one that has it', () => {
  it('is asked about with the day the other one says, and takes none', () => {
    const reading = readSheets([
      sheet('Positions', positions('Positions as of 30 September 2026, USD')),
      sheet('Marks', MARKS),
    ]);
    expect(askedOf(reading)).toEqual([`${FIRST} "Positions" says Sep 30, 2026.`]);
    const marks = reading.rows.filter((row) => row.sheet === 'Marks');
    expect(marks.map(({ values }) => values.asOf ?? null)).toEqual([null, null]);
  });

  it('is told of two sheets by name, and of more together', () => {
    const others = ['Co-invest', 'Direct', 'Secondary'].map((name) =>
      sheet(name, positions('30-Sep-26, USD')),
    );
    expect(askedOf(readSheets([...others.slice(0, 2), sheet('Marks', MARKS)]))).toEqual([
      `${FIRST} "Co-invest" and "Direct" say Sep 30, 2026.`,
    ]);
    expect(askedOf(readSheets([...others, sheet('Marks', MARKS)]))).toEqual([
      `${FIRST} The other sheets that give one say Sep 30, 2026.`,
    ]);
  });

  it('is told of both days where two sheets differ', () => {
    const reading = readSheets([
      sheet('Q2', positions('30 June 2026, USD')),
      sheet('Q3', positions('30 September 2026, USD')),
      sheet('Marks', MARKS),
    ]);
    expect(askedOf(reading)).toEqual([`${FIRST} Other sheets say Jun 30, 2026 and Sep 30, 2026.`]);
  });

  it('is told of the day over a sheet that is not read', () => {
    const accounts = `Capital accounts by client, 30 September 2026 (USD)
Client | Opening balance | Contributions | Distributions | Net gain | Closing balance
Sample Teachers Retirement Plan | 47,921,053 | - | (1,026,316) | 2,467,105 | 49,361,842
Mock County Pension Fund | 19,168,421 | - | (410,526) | 986,842 | 19,744,737`;
    const reading = readSheets([sheet('Capital accounts', accounts), sheet('Marks', MARKS)]);
    expect(sheetOf(reading, 'Capital accounts').use).toBe(false);
    expect(askedOf(reading)).toEqual([`${FIRST} "Capital accounts" says Sep 30, 2026.`]);
  });
});

describe('a file that gives no day', () => {
  const NONE = 'asOf: Nothing in the file says which day the figures are of.';
  it('is said to give none', () => {
    expect(
      askedOf(readSheets([sheet('Positions', positions('USD')), sheet('Marks', MARKS)])),
    ).toEqual([NONE]);
  });
  it('is said to give none beside a budget and beside payments, whose days are their own', () => {
    const budget = `Budget 2027, USD m
Company | Revenue | EBITDA
Trial Cedar Labs | 120.0 | 24.0`;
    const flows = `Date | Company | Vehicle | Type | Amount
2026-02-17 | Trial Cedar Labs | Sample Beach Co-Invest I | Contribution | 4,000,000`;
    const reading = readSheets(
      [sheet('Budget', budget), sheet('Flows', flows), sheet('Marks', MARKS)],
      [],
      'Book.xlsx',
      '2026-12-23',
    );
    expect(askedOf(reading)).toEqual([NONE]);
  });
});
