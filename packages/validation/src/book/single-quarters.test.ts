import type { BookSheetChoice } from '@pb/contracts';
import { describe, expect, it } from 'vitest';
import { drawnSheet, readSheets, saidLines, sheetOf, skippedLines } from './fixtures.js';
import type { BookFileReading } from './reading.js';

/*
 * Quarters beside the year they make up (decision 0041, D51). Every company and every figure here
 * is made up.
 */

const read = (lines: string, choice?: Omit<BookSheetChoice, 'sheet' | 'use'>): BookFileReading =>
  readSheets(
    drawnSheet('Quarterly', `\n${lines}\n`),
    choice === undefined ? [] : [{ sheet: 'Quarterly', use: true, ...choice }],
  );
const FIGURES = ['revenueLtm', 'ebitdaLtm', 'netDebt'];
const recordsOf = ({ rows }: BookFileReading): string[] =>
  rows.map(({ values }) =>
    [
      values.company,
      values.periodEnd,
      ...FIGURES.flatMap((key) =>
        typeof values[key] === 'string' ? [`${key} ${values[key]}`] : [],
      ),
    ].join(', '),
  );
const askedOf = (reading: BookFileReading): string[] =>
  sheetOf(reading, 'Quarterly').needs.map(({ field }) => field);

const P_AND_L = `
Trial Birch Holdings, P&L by quarter ($m)

        | Q4 2025 | Q1 2026 | Q2 2026 | Q3 2026 | LTM Q3 2026
Revenue | 68.9    | 66.2    | 71.5    | 73.7    | 280.3
EBITDA  | 11.9    | 11.2    | 13.3    | 13.8    | 50.2`.slice(1);

describe('quarters beside the twelve months they add up to', () => {
  it('are left out as single quarters, and the twelve months are read', () => {
    const reading = read(P_AND_L);
    expect(recordsOf(reading)).toEqual([
      'Trial Birch Holdings, 2026-09-30, revenueLtm 280300000.00, ebitdaLtm 50200000.00',
    ]);
    expect(askedOf(reading)).toEqual([]);
    expect(saidLines(sheetOf(reading, 'Quarterly'))).toContain(
      'note: Rows 4 and 5 are read where they cover twelve months only: the other figures cover one quarter, as four of them add up to column F, and the record keeps the last twelve months.',
    );
  });

  it('are known beside a year that is not the last of them', () => {
    const reading = read(
      `
Trial Birch Holdings, P&L by quarter ($m)

        | Q1 2025 | Q2 2025 | Q3 2025 | Q4 2025 | FY 2025 | Q1 2026
Revenue | 61.0    | 62.5    | 65.5    | 68.9    | 257.9   | 66.2`.slice(1),
    );
    expect(recordsOf(reading)).toEqual([
      'Trial Birch Holdings, 2025-12-31, revenueLtm 257900000.00',
    ]);
    expect(askedOf(reading)).toEqual([]);
  });

  it.each([
    ['days alone', 'Q4 2025 | Q1 2026 | Q2 2026 | Q3 2026 | LTM Q3 2026'],
    [
      'the figure in each heading',
      'Revenue Q4 2025 | Revenue Q1 2026 | Revenue Q2 2026 | Revenue Q3 2026 | Revenue LTM Q3 2026',
    ],
  ])('are known with a line for each company, under %s', (_, headings) => {
    const reading = read(
      `
Revenue by quarter ($m)

Company               | ${headings}
Trial Birch Holdings  | 68.9 | 66.2 | 71.5 | 73.7 | 280.3
Sample Alder Software | 20.0 | 21.0 | 22.0 | 23.0 | 86.0`.slice(1),
    );
    expect(recordsOf(reading)).toEqual([
      'Trial Birch Holdings, 2026-09-30, revenueLtm 280300000.00',
      'Sample Alder Software, 2026-09-30, revenueLtm 86000000.00',
    ]);
    expect(askedOf(reading)).toEqual([]);
  });

  it('are known down the side, where the debt at the end of a quarter stays', () => {
    const reading = read(
      `
Company figures by quarter ($m)

Company              | Period      | Revenue | EBITDA | Net debt
Trial Birch Holdings | Q4 2025     | 68.9    | 11.9   | 120.0
Trial Birch Holdings | Q1 2026     | 66.2    | 11.2   |
Trial Birch Holdings | Q2 2026     | 71.5    | 13.3   | 117.0
Trial Birch Holdings | Q3 2026     | 73.7    | 13.8   | 115.0
Trial Birch Holdings | LTM Q3 2026 | 280.3   | 50.2   | 115.0`.slice(1),
    );
    expect(recordsOf(reading)).toEqual([
      'Trial Birch Holdings, 2025-12-31, netDebt 120000000.00',
      'Trial Birch Holdings, 2026-06-30, netDebt 117000000.00',
      'Trial Birch Holdings, 2026-09-30, revenueLtm 280300000.00, ebitdaLtm 50200000.00, netDebt 115000000.00',
    ]);
    const why =
      'It covers one quarter, as four quarters add up to the twelve months in row 8, and the record keeps the last twelve months.';
    expect(skippedLines(sheetOf(reading, 'Quarterly'))).toEqual(
      expect.arrayContaining([`5: ${why}`, `7: ${why}`]),
    );
  });
});

describe('the end of twelve months', () => {
  it('is read where a line names it', () => {
    const reading = read(
      `
Company figures ($m)

Company               | Period             | Revenue | EBITDA
Trial Birch Holdings  | LTM Q2 2026        | 276.5   | 49.3
Trial Birch Holdings  | LTM to 30 Sep 2026 | 280.3   | 50.2
Sample Alder Software | TTM Sep 2026       | 86.0    | 12.0`.slice(1),
    );
    expect(recordsOf(reading)).toEqual([
      'Trial Birch Holdings, 2026-06-30, revenueLtm 276500000.00, ebitdaLtm 49300000.00',
      'Trial Birch Holdings, 2026-09-30, revenueLtm 280300000.00, ebitdaLtm 50200000.00',
      'Sample Alder Software, 2026-09-30, revenueLtm 86000000.00, ebitdaLtm 12000000.00',
    ]);
  });
});

describe('quarters that nothing shows to be single', () => {
  const across = (revenue: string, ebitda: string, headings?: string): BookFileReading =>
    read(
      `
Trial Birch Holdings, P&L by quarter ($m)

        | ${headings ?? 'Q4 2025 | Q1 2026 | Q2 2026 | Q3 2026 | LTM Q3 2026'}
Revenue | ${revenue}
EBITDA  | ${ebitda}`.slice(1),
    );

  it.each([
    [
      'twelve months to the end of each quarter',
      '270.1 | 272.0 | 276.5 | 280.3 | 280.3',
      '47.0 | 48.1 | 49.3 | 50.2 | 50.2',
    ],
    [
      'one figure that does not add up',
      '68.9 | 66.2 | 71.5 | 73.7 | 291.0',
      '11.9 | 11.2 | 13.3 | 13.8 | 50.2',
    ],
    ['a quarter that is missing', '68.9 | | 71.5 | 73.7 | 280.3', '11.9 | | 13.3 | 13.8 | 50.2'],
  ])('are asked about as before: %s', (_, revenue, ebitda) => {
    expect(askedOf(across(revenue, ebitda))).toEqual(['months']);
  });

  it('are asked about where no twelve months stand beside them', () => {
    const headings = 'Q4 2025 | Q1 2026 | Q2 2026 | Q3 2026';
    expect(
      askedOf(across('68.9 | 66.2 | 71.5 | 73.7', '11.9 | 11.2 | 13.3 | 13.8', headings)),
    ).toEqual(['months']);
  });

  it('are what a person says they are', () => {
    const reading = read(P_AND_L, { fixed: { months: 'twelve' } });
    expect(recordsOf(reading)).toHaveLength(4);
  });
});
