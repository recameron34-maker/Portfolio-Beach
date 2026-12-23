import { describe, expect, it } from 'vitest';
import { drawnSheet, readSheets, rowLines, saidLines, sheetOf } from './fixtures.js';
import { dayOfFinancialYear, yearEndIn } from './year-ends.js';

/* A financial year that a sheet states. Every name and number is made up. */

const read = (lines: string, fileName = 'Figures.xlsx') =>
  readSheets([drawnSheet('Figures', `${lines}\n`)], [], fileName);
const daysIn = (lines: string, fileName?: string): string[] =>
  rowLines(read(lines, fileName)).map((line) => /periodEnd (\S+)/.exec(line)?.[1] ?? 'none');

describe('the words that state it', () => {
  it.each([
    ['USD millions, financial year ends 30 June', 6],
    ['Trial Cedar Holdings, financial years to 30 June', 6],
    ['Fiscal year end: March 31', 3],
    ['FYE June 30, 2026', 6],
    ['FYE 6/30', 6],
    ['Trial Cedar Holdings (June year-end)', 6],
    ['30 September FYE', 9],
    ['Years ended 30 June ($m)', 6],
    ['The fiscal year ending in September', 9],
    ['Year end 31 December', 12],
    ['Company figures at 30 September 2026', null],
    ['Results for the year', null],
    ['Financial year 2026', null],
    ['Three years of figures, March 2026', null],
    ['Year to date, September 2026', null],
  ])('"%s"', (text, month) => {
    expect(yearEndIn(text)).toBe(month);
  });

  it('move a year and its parts, and leave those of the calendar', () => {
    const days = ['FY26', 'Q1 FY26', 'FY26 Q4', '1Q FY27', 'H1 FY26', 'FY2026A', '2026'];
    expect(days.map((text) => dayOfFinancialYear(text, 6))).toEqual([
      '2026-06-30',
      '2025-09-30',
      '2026-06-30',
      '2026-09-30',
      '2025-12-31',
      '2026-06-30',
      '2026-06-30',
    ]);
    expect(dayOfFinancialYear('FY27', 2)).toBe('2027-02-28');
    for (const text of ['Q1 2026', 'CY26', '26', 'Sep-26', '30 Jun 2026', 'H3 FY26'])
      expect(dayOfFinancialYear(text, 6)).toBeNull();
  });
});

describe('the figures of a company with a year of its own', () => {
  it('are of the quarters of its year', () => {
    const lines = `
Trial Cedar Holdings
USD millions, financial year ends 30 June
 | Q1 FY26 | Q2 FY26 | Q3 FY26 | Q4 FY26 | Q1 FY27
LTM revenue | 50.9 | 50.1 | 48.8 | 47.7 | 46.1
Net debt | 4.4 | 4.0 | 3.6 | 3.1 | 2.4`;
    expect(daysIn(lines)).toEqual([
      '2025-09-30',
      '2025-12-31',
      '2026-03-31',
      '2026-06-30',
      '2026-09-30',
    ]);
    expect(saidLines(sheetOf(read(lines)))).toContain(
      'note B3: Its years are financial years, as the title in A2 says: "Q1 FY26" ends on Sep 30, 2025.',
    );
  });

  it('are of the end of its year', () => {
    expect(
      daysIn(`
Trial Cedar Holdings
Financial years to 30 June
$m | FY24 | FY25 | FY26 | LTM Sep-26
Revenue | 54.8 | 52.3 | 47.7 | 46.1
EBITDA | 6.1 | 4.4 | 2.2 | 1.3`),
    ).toEqual(['2024-06-30', '2025-06-30', '2026-06-30', '2026-09-30']);
    expect(
      daysIn(`
Trial Cedar Holdings
Years ended 30 June, $m
 | 2025 | 2026
Revenue | 52.3 | 47.7
EBITDA | 4.4 | 2.2`),
    ).toEqual(['2025-06-30', '2026-06-30']);
  });

  it('can stand in rows, and have the year in a label or a note', () => {
    expect(
      daysIn(`
Trial Cedar Holdings ($m)
Financial year end | 30 June
Period | LTM revenue | LTM EBITDA
Q3 FY26 | 48.8 | 2.9
Q4 FY26 | 47.7 | 2.2
Q1 FY27 | 46.1 | 1.3`),
    ).toEqual(['2026-03-31', '2026-06-30', '2026-09-30']);
    expect(
      daysIn(`
Trial Cedar Holdings ($m)
 | FY25 | FY26
Revenue | 52.3 | 47.7
EBITDA | 4.4 | 2.2

Financial years end on 30 June.`),
    ).toEqual(['2025-06-30', '2026-06-30']);
  });

  it('are looked at again where a quarter names no financial year', () => {
    const reading = read(`
Trial Cedar Holdings
Financial year ends 30 June, $m
 | LTM Q1 2026 | LTM Q2 2026
Revenue | 48.8 | 47.7
EBITDA | 2.9 | 2.2`);
    expect(rowLines(reading)[0]).toContain('periodEnd 2026-03-31');
    expect(saidLines(sheetOf(reading))).toContain(
      'warning B3: The title in A2 states a financial year of its own, and "LTM Q1 2026" is read as a quarter of the calendar year, to Mar 31, 2026. Check that this is right.',
    );
  });
});

describe('what stays as it is', () => {
  it.each([
    [
      'years of the calendar',
      'Trial Cedar Holdings ($m)',
      'FY25 | FY26',
      ['2025-12-31', '2026-12-31'],
    ],
    [
      'a year to December',
      'Trial Cedar Holdings, financial year ends 31 December ($m)',
      'FY25 | FY26',
      ['2025-12-31', '2026-12-31'],
    ],
    [
      'days',
      'Trial Cedar Holdings, financial year ends 30 June ($m)',
      'LTM 30 Jun 2026 | LTM 30 Sep 2026',
      ['2026-06-30', '2026-09-30'],
    ],
    [
      'months',
      'Trial Cedar Holdings, financial year ends 30 June ($m)',
      'LTM Jun-26 | LTM Sep-26',
      ['2026-06-30', '2026-09-30'],
    ],
  ])('%s', (_, title, headings, days) => {
    expect(
      daysIn(`
${title}
 | ${headings}
Revenue | 52.3 | 47.7
EBITDA | 4.4 | 2.2`),
    ).toEqual(days);
  });
});
