import { describe, expect, it } from 'vitest';
import { drawnSheet, readSheets, saidLines, sheetOf } from './fixtures.js';
import { fieldsOfHeading, readHeading } from './headings.js';
import type { BookFileReading } from './reading.js';

/*
 * The results of a company for a month, a quarter or the year to date (decision 0041, D51). Every
 * company and every figure here is made up.
 */

const read = (lines: string): BookFileReading => readSheets(drawnSheet('P&L', lines));
const recordsOf = ({ rows }: BookFileReading): string[] =>
  rows.map(({ values }) =>
    [values.company, values.periodEnd, values.revenueLtm, values.ebitdaLtm, values.netDebt]
      .map((value) => value ?? '-')
      .join(' | '),
  );
const lastSaid = (reading: BookFileReading): string[] => saidLines(sheetOf(reading, 'P&L'));

describe('a profit and loss by month', () => {
  it.each([
    [
      'in two rows of headings',
      `
        | Month  |        |     | Year to date |        |
        | Actual | Budget | Var | Actual       | Budget | Var`,
      'B "Month Actual", C "Month Budget", D "Month Var" and 3 more',
    ],
    [
      'with the day in each heading',
      `
        | 30 Sep 2026 Month actual | 30 Sep 2025 Month prior year | 30 Sep 2026 YTD actual | 30 Sep 2025 YTD prior year`,
      'B "30 Sep 2026 Month actual", C "30 Sep 2025 Month prior year", D "30 Sep 2026 YTD actual" and E "30 Sep 2025 YTD prior year"',
    ],
    [
      'under words alone',
      `
        | This month | Last month | YTD | PY YTD`,
      'B "This month", C "Last month", D "YTD" and E "PY YTD"',
    ],
    [
      'with the month by its name',
      `
        | Sep-26 | Sep-25 | YTD Sep-26 | YTD Sep-25`,
      'D "YTD Sep-26" and E "YTD Sep-25"',
    ],
    [
      'with the quarter and the year so far',
      `
        | Q3 2026 | Q3 2025 | YTD 2026 | YTD 2025`,
      'D "YTD 2026" and E "YTD 2025"',
    ],
    [
      'for half a year',
      `
        | H1 2026 | H1 2025`,
      'B "H1 2026" and C "H1 2025"',
    ],
  ])('is left out as part of a year, %s', (_, headings, which) => {
    const reading = read(`
Trial Birch Holdings, management accounts for September 2026 ($k)
.${headings}
Revenue | 5,420 | 5,300 | 5,010 | 46,800 | 45,000 | 40,900
EBITDA  | 1,500 | 1,450 | 1,270 | 12,850 | 12,400 | 10,200
`);
    expect(reading.rows).toEqual([]);
    expect(sheetOf(reading, 'P&L')).toMatchObject({ use: false, needs: [] });
    expect(lastSaid(reading)[0]).toBe(
      `warning: It gives the results of a company for part of a year (${which}), and the record keeps the last twelve months only, so nothing on it is read. Add the figures for the last twelve months.`,
    );
  });

  it('is read where it has the last twelve months as well', () => {
    const reading = read(`
Trial Birch Holdings, management accounts ($k)
.
         | Month  | YTD    | Full year budget | LTM
Revenue  | 5,420  | 46,800 | 63,000           | 62,300
EBITDA   | 1,500  | 12,850 | 17,300           | 17,100
.
As of 30 September 2026
`);
    expect(recordsOf(reading).map((one) => one.split(' | ').slice(2, 4))).toEqual([
      ['62300000.00', '17100000.00'],
    ]);
  });

  it('gives the debt at the end of half a year, and the revenue of the whole year alone', () => {
    const reading = read(`
Trial Birch Holdings ($k)
.
         | H1 2026 | H1 2025 | FY 2025
Revenue  | 30,420  | 28,010  | 56,400
EBITDA   | 8,500   | 7,270   | 14,450
Net debt | 61,600  | 63,000  | 62,000
`);
    expect(recordsOf(reading)).toEqual([
      'Trial Birch Holdings | 2026-06-30 | - | - | 61600000.00',
      'Trial Birch Holdings | 2025-06-30 | - | - | 63000000.00',
      'Trial Birch Holdings | 2025-12-31 | 56400000.00 | 14450000.00 | 62000000.00',
    ]);
    expect(sheetOf(reading, 'P&L').needs).toEqual([]);
  });

  it('is asked about where a day over the column says no more', () => {
    const [need] = sheetOf(
      read(`
Trial Birch Holdings ($k)
.
        | 30 Sep 2026 | 30 Sep 2025
Revenue | 46,800      | 40,900
EBITDA  | 12,850      | 10,200
`),
      'P&L',
    ).needs;
    expect(need?.reason).toBe(
      'Column B, "30 Sep 2026", names a date, and nothing says whether its revenue covers the twelve months to it or less, such as the month, the quarter or the year to date. The record keeps twelve months.',
    );
  });
});

describe('how long a figure runs, beside its name', () => {
  const PART = 'it covers part of a year, and the record keeps the last twelve months';
  const meaning = (text: string): string => {
    const [found] = fieldsOfHeading('quarter', readHeading(text));
    return found?.field ?? found?.reason ?? 'unknown';
  };

  it.each([
    'Revenue (month)',
    'Month Revenue',
    'Revenue MTD',
    'Revenue QTD',
    'Revenue for the quarter',
    'EBITDA in the month',
    'Revenue 9M 2026',
    'Revenue (3 months)',
    'EBITDA, nine months',
    'Revenue H1 2026',
    'EBITDA 1H26',
    'Revenue half-year',
  ])('is less than a year in "%s"', (heading) => {
    expect(meaning(heading)).toBe(PART);
  });

  it.each([
    ['Revenue (12 months)', 'revenueLtm'],
    ['Revenue, twelve months to 30 Sep 2026', 'revenueLtm'],
    ['EBITDA 12M', 'ebitdaLtm'],
    ['LTM EBITDA', 'ebitdaLtm'],
    ['Revenue, last twelve months', 'revenueLtm'],
    // Which quarter it is, and not how long it runs.
    ['Revenue Q3 2026', 'revenueLtm'],
    ['Revenue this quarter', 'revenueLtm'],
  ])('is a year, or not said, in "%s"', (heading, field) => {
    expect(meaning(heading)).toBe(field);
  });

  it('keeps the revenue of a month off a list of companies, and says why', () => {
    const reading = read(`
Results of our companies, September 2026 ($k)
.
                      | Month   |        | YTD     |
Company               | Revenue | EBITDA | Revenue | EBITDA
Trial Birch Holdings  | 5,420   | 1,500  | 46,800  | 12,850
Sample Alder Software | 2,100   | 420    | 18,300  | 3,900
`);
    expect(recordsOf(reading)).toEqual([
      'Trial Birch Holdings | - | - | - | -',
      'Sample Alder Software | - | - | - | -',
    ]);
    expect(lastSaid(reading)).toContain(
      `warning B4: Column B, "Month Revenue", is not read: ${PART}. It holds 2 cells.`,
    );
  });

  it('leaves the debt of a list that gives the results of the quarter', () => {
    expect(
      recordsOf(
        read(`
Our companies ($k)
.
Company               | As of       | Revenue for the quarter | EBITDA for the quarter | Net debt
Trial Birch Holdings  | 30 Sep 2026 | 15,420                  | 4,500                  | 61,600
Sample Alder Software | 30 Sep 2026 | 6,100                   | 1,420                  | 12,000
`),
      ),
    ).toEqual([
      'Trial Birch Holdings | 2026-09-30 | - | - | 61600000.00',
      'Sample Alder Software | 2026-09-30 | - | - | 12000000.00',
    ]);
  });
});

describe('half a year over what was paid', () => {
  it.each(['H1 2026', '1H26', 'Total'])(
    'is the sum of its days, and makes no holding of a payment: %s',
    (total) => {
      const { rows } = read(`
Sample Lagoon Programme II, paid and received, first half 2026, USD 000
Fund                          | Type        | 15-Jan-26 | 27-Feb-26 | 31-Mar-26 | 12-May-26 | 30-Jun-26 | ${total}
Example Northgate Buyout VII  | Called      | 1,850     |           |           | 2,400     |           | 4,250
                              | Distributed |           |           | 3,100     |           |           | 3,100
Trial Meridian Growth Fund II | Called      |           | 1,200     |           |           | 975       | 2,175
`);
      expect(rows.filter(({ kind }) => kind !== 'cash_flow')).toEqual([]);
    },
  );
});
