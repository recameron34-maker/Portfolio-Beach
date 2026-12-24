import { describe, expect, it } from 'vitest';
import {
  columnLines,
  drawnSheet,
  linesOf,
  readSheets,
  rowLines,
  saidLines,
  sheetOf,
} from './fixtures.js';

/*
 * The day of a value that was brought forward from an older statement, and of the values that only
 * look like one. Every name and number is made up.
 */

const read = (lines: string, fileName = 'NAVs.xlsx') =>
  readSheets([drawnSheet('Sheet1', `${lines}\n`)], [], fileName);
/** The value of each row with its day. */
const valuesOf = (lines: string, fileName?: string): string[] => {
  const reading = read(lines, fileName);
  const [sheet] = reading.sheets;
  return reading.rows.map(
    ({ row, values }) =>
      `${String(row)}: ${values.value ?? 'none'} at ${values.asOf ?? sheet?.needs.find(({ field }) => field === 'asOf')?.reason ?? 'no day'}`,
  );
};

describe('a value whose heading names a later day than the statement beside it', () => {
  const late = `
Vehicle | Fund | Statement date | NAV per statement | Calls less distributions since | NAV 30-Sep-26
Sample Beach Fund of Funds IV | Example Growth Partners VI | 2026-06-30 | 17,020,000 | -820,000 | 16,200,000
Sample Beach Fund of Funds IV | Mock Harbor Growth II | 2026-06-30 | 12,000,000 | 200,000 | 12,200,000
Sample Beach Fund of Funds V | Mock Harbor Growth III | 2026-09-30 | 9,900,000 | 0 | 9,900,000`;

  it('is of the day in its heading', () => {
    expect(valuesOf(late)).toEqual([
      '2: 16200000.00 at 2026-09-30',
      '3: 12200000.00 at 2026-09-30',
      '4: 9900000.00 at 2026-09-30',
    ]);
    expect(saidLines(sheetOf(read(late), 'Sheet1'))).toEqual(
      expect.arrayContaining([
        'note C1: Column C, "Statement date", is not read: it is the day of the last statement, and column F ("NAV 30-Sep-26") is of Sep 30, 2026.',
        'note D1: Column D, "NAV per statement", is not read: it is what the last statement gave, and column F ("NAV 30-Sep-26") is of Sep 30, 2026.',
      ]),
    );
  });

  it('is so in any order of the columns, with other words and without the older value', () => {
    expect(
      valuesOf(`
Fund | NAV at Sep-26 | Last statement | Last reported NAV
Example Growth Partners VI | 16,200,000 | 2026-06-30 | 17,020,000
Mock Harbor Growth II | 12,200,000 | 2026-03-31 | 12,000,000`),
    ).toEqual(['2: 16200000.00 at 2026-09-30', '3: 12200000.00 at 2026-09-30']);
    expect(
      valuesOf(`
Fund | Date of last statement | NAV Q3 26
Example Growth Partners VI | 2026-06-30 | 16,200,000
Mock Harbor Growth II | 2026-09-30 | 12,200,000`),
    ).toEqual(['2: 16200000.00 at 2026-09-30', '3: 12200000.00 at 2026-09-30']);
  });

  it('is so for a list of holdings', () => {
    const lines = rowLines(
      read(`
Company | Vehicle | Last valued | Cost ($) | FV 30-Sep-26 ($)
Trial Cedar Holdings | Sample Beach Co-Invest I | 2026-06-30 | 15,000,000 | 28,900,000
Sample Clinic Software | Sample Beach Co-Invest I | 2026-06-30 | 12,000,000 | 22,400,000`),
    );
    expect(lines.filter((line) => line.includes('asOf 2026-09-30'))).toHaveLength(2);
    expect(lines.join()).not.toContain('2026-06-30');
  });
});

describe('a value that was rolled forward to the day in the title', () => {
  it('is of that day', () => {
    expect(
      valuesOf(`
NAV roll-forward to 30 September 2026 (USD)

Fund | Statement date | Statement NAV | Calls since | Distributions since | Rolled NAV
Example Growth Partners VI | 2026-06-30 | 17,020,000 | 0 | 820,000 | 16,200,000
Mock Harbor Growth II | 2026-06-30 | 12,000,000 | 500,000 | 300,000 | 12,200,000`),
    ).toEqual(['4: 16200000.00 at 2026-09-30', '5: 12200000.00 at 2026-09-30']);
    expect(
      valuesOf(`
Quarter end NAV, 30 September 2026 (USD)

Fund | Last statement date | Reported NAV | Net flows since | Adjusted NAV
Example Growth Partners VI | 2026-06-30 | 17,020,000 | -820,000 | 16,200,000
Mock Harbor Growth II | 2026-09-30 | 12,200,000 | 0 | 12,200,000`),
    ).toEqual(['4: 16200000.00 at 2026-09-30', '5: 12200000.00 at 2026-09-30']);
  });

  it('gives way to the value of the statement where nothing says to which day', () => {
    const lines = `
Fund | Statement date | Statement NAV | Calls since | Rolled NAV
Example Growth Partners VI | 2026-06-30 | 17,020,000 | -820,000 | 16,200,000
Mock Harbor Growth II | 2026-06-30 | 12,000,000 | 200,000 | 12,200,000`;
    expect(valuesOf(lines)).toEqual([
      '2: 17020000.00 at 2026-06-30',
      '3: 12000000.00 at 2026-06-30',
    ]);
  });

  it('is asked about where the statement itself is not there', () => {
    const reading = read(`
Fund | Statement date | NAV rolled forward
Example Growth Partners VI | 2026-06-30 | 16,200,000
Mock Harbor Growth II | 2026-06-30 | 12,200,000`);
    const sheet = sheetOf(reading, 'Sheet1');
    expect(sheet.needs.map(({ field }) => field)).toContain('asOf');
    expect(columnLines(sheet)).toContain('B Statement date: none');
  });
});

describe('what stays as it is', () => {
  const both = (value: string, day: string): string[] => [
    `2: ${value} at ${day}`,
    `3: 12200000.00 at ${day}`,
  ];

  it.each([
    [
      'a value beside the date of its statement',
      `
Fund | Statement date | NAV
Example Growth Partners VI | 2026-06-30 | 16,200,000
Mock Harbor Growth II | 2026-06-30 | 12,200,000`,
      '2026-06-30',
    ],
    [
      'a heading and a column that say the same day',
      `
Fund | As of | NAV 30-Sep-26
Example Growth Partners VI | 2026-09-30 | 16,200,000
Mock Harbor Growth II | 2026-09-30 | 12,200,000`,
      '2026-09-30',
    ],
    [
      'a heading left over from an older list',
      `
Fund | As of | NAV 30-Jun-26
Example Growth Partners VI | 2026-09-30 | 16,200,000
Mock Harbor Growth II | 2026-09-30 | 12,200,000`,
      '2026-09-30',
    ],
    [
      'our own value beside that of the manager, both of the day in the column',
      `
Fund | Valuation date | Our NAV | GP NAV
Example Growth Partners VI | 2026-06-30 | 16,200,000 | 17,020,000
Mock Harbor Growth II | 2026-06-30 | 12,200,000 | 12,000,000`,
      '2026-06-30',
    ],
    [
      'a value with a year alone in its heading',
      `
Fund | Statement date | NAV 2026
Example Growth Partners VI | 2026-06-30 | 16,200,000
Mock Harbor Growth II | 2026-06-30 | 12,200,000`,
      '2026-06-30',
    ],
    [
      'the value a manager reported, before an adjustment of no known day',
      `
Fund | Statement date | Reported NAV | Adjusted NAV
Example Growth Partners VI | 2026-06-30 | 16,200,000 | 17,020,000
Mock Harbor Growth II | 2026-06-30 | 12,200,000 | 12,000,000`,
      '2026-06-30',
    ],
    [
      'an estimate for a later day beside the value on the statement',
      `
Fund | Statement date | NAV | NAV 30-Sep-26 (est.)
Example Growth Partners VI | 2026-06-30 | 16,200,000 | 17,020,000
Mock Harbor Growth II | 2026-06-30 | 12,200,000 | 12,000,000`,
      '2026-06-30',
    ],
  ])('%s', (_, lines, day) => {
    expect(valuesOf(lines)).toEqual(both('16200000.00', day));
  });

  it('a title with a day beside a list of the last statements', () => {
    expect(
      valuesOf(`
Last statements received, 30 September 2026 (USD)
Fund | Statement date | NAV
Example Growth Partners VI | 2026-06-30 | 16,200,000
Mock Harbor Growth II | 2026-03-31 | 12,200,000`),
    ).toEqual(['3: 16200000.00 at 2026-06-30', '4: 12200000.00 at 2026-03-31']);
  });

  it('several dates of one fund, each with its value', () => {
    const reading = read(`
Fund | As of | NAV | Paid in | Distributed
Example Growth Partners VI | 2026-03-31 | 15,000,000 | 20,000,000 | 4,000,000
Example Growth Partners VI | 2026-06-30 | 16,200,000 | 20,500,000 | 4,000,000`);
    expect(linesOf(reading).join('\n')).toContain('asOf 2026-06-30');
    expect(linesOf(reading).join('\n')).toContain('asOf 2026-03-31');
  });
});
