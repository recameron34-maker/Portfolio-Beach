import { describe, expect, it } from 'vitest';
import { drawnSheet, readSheets, rowLines, saidLines, sheetOf } from './fixtures.js';

/*
 * How long the revenue and the EBITDA of a list run, where its titles, its tab or its dates say it.
 * Every name and number is made up.
 */

const read = (lines: string, tab = 'Figures', fileName = 'Figures.xlsx') =>
  readSheets([drawnSheet(tab, `${lines}\n`)], [], fileName);
const isLtm = (line: string): boolean => /revenueLtm|ebitdaLtm/.test(line);

describe('figures of part of a year', () => {
  it('are left out where a title says so, and the debt of the day is kept', () => {
    const reading = read(`
Third quarter results, three months to 30 September 2026
$ millions
Company | Revenue | EBITDA | Margin | Net debt
Trial Cedar Holdings | 52.1 | 12.9 | 24.8% | 261.3
Sample Clinic Software | 76.9 | 9.1 | 11.8% | 242.6`);
    expect(rowLines(reading).some(isLtm)).toBe(false);
    expect(rowLines(reading)[0]).toContain('netDebt 261300000.00');
    expect(saidLines(sheetOf(reading))).toEqual(
      expect.arrayContaining([
        'note B3: Column B, "Revenue", is not read: it covers three months, as the title in A1 says, and the record keeps the last twelve.',
        'note C3: Column C, "EBITDA", is not read: it covers three months, as the title in A1 says, and the record keeps the last twelve.',
      ]),
    );
  });

  it.each([
    [
      'Nine months to 30 September 2026, $ millions',
      'Figures',
      'nine months, as the title in A1 says',
    ],
    [
      'Company results for the six months ended 30 June 2026 ($m)',
      'Figures',
      'six months, as the title in A1 says',
    ],
    [
      'Company results at 30 September 2026 ($m)',
      'YTD',
      'the year to date, as the name of the sheet says',
    ],
    [
      'Company results, half year to 30 June 2026 ($m)',
      'Figures',
      'half a year, as the title in A1 says',
    ],
    [
      'Trading in the quarter to date, 30 September 2026 ($m)',
      'Figures',
      'the quarter to date, as the title in A1 says',
    ],
  ])('leave nothing to read of "%s" on "%s"', (title, tab, words) => {
    const reading = read(
      `
${title}
Company | Revenue | EBITDA
Trial Cedar Holdings | 152.0 | 36.3
Sample Clinic Software | 232.9 | 28.6`,
      tab,
    );
    expect(rowLines(reading)).toEqual([]);
    expect(saidLines(sheetOf(reading))).toContain(
      `warning: Its revenue and EBITDA cover ${words}, and the record keeps the last twelve months, so nothing is read. Add the figures for the last twelve months.`,
    );
  });
});

describe('figures of single months', () => {
  const said =
    'warning: It gives each month by itself, and the record keeps the last twelve months, so nothing is read. Add the figures for the last twelve months.';

  it('are not those of twelve', () => {
    const reading = read(`
Trial Cedar Holdings - current trading ($m)

Month | Revenue | EBITDA | Budget revenue | Budget EBITDA
2026-07-31 | 24.0 | 4.3 | 24.1 | 4.4
2026-08-31 | 23.4 | 4.1 | 23.9 | 4.3
2026-09-30 | 24.9 | 4.6 | 24.4 | 4.4
YTD | 211.2 | 37.6 | 212.0 | 37.9`);
    expect(rowLines(reading)).toEqual([]);
    expect(saidLines(sheetOf(reading))).toContain(said);
  });

  it('are known by their days under any heading, and by the months alone', () => {
    for (const heading of ['Date', 'Period end', 'As of'])
      expect(
        saidLines(
          sheetOf(
            read(`
Company | ${heading} | Revenue ($m) | EBITDA ($m)
Trial Cedar Holdings | 2026-07-31 | 24.0 | 4.3
Trial Cedar Holdings | 2026-08-31 | 23.4 | 4.1
Trial Cedar Holdings | 2026-09-30 | 24.9 | 4.6`),
          ),
        ),
      ).toContain(said);
    expect(
      saidLines(
        sheetOf(
          read(`
Trial Cedar Holdings ($m)
Month | Revenue | EBITDA
Jul-26 | 24.0 | 4.3
Aug-26 | 23.4 | 4.1
Sep-26 | 24.9 | 4.6`),
        ),
      ),
    ).toContain(said);
  });

  it('leave the debt at the end of the quarter', () => {
    const lines = rowLines(
      read(`
Trial Cedar Holdings ($m)
Month | Revenue | EBITDA | Net debt
2026-07-31 | 24.0 | 4.3 | 70.1
2026-08-31 | 23.4 | 4.1 | 69.4
2026-09-30 | 24.9 | 4.6 | 68.2`),
    );
    expect(lines.some(isLtm)).toBe(false);
    expect(lines.join()).toContain('netDebt 68200000.00');
  });
});

describe('the accounts of one company', () => {
  const nine =
    'warning: Its revenue and EBITDA cover nine months, as the title in A2 says, and the record keeps the last twelve months, so nothing is read. Add the figures for the last twelve months.';

  it('are of nine months under such a title, and no year is one', () => {
    const reading = read(`
Trial Cedar Holdings
Nine months to 30 September 2026
$m | 2026 | 2025
Revenue | 152.0 | 135.3
EBITDA | 36.3 | 31.1
Net debt | 71.2 | 74.0`);
    expect(rowLines(reading)).toEqual([]);
    expect(saidLines(sheetOf(reading))).toContain(nine);
  });

  it('keep the debt of a day that is named', () => {
    const reading = read(`
Trial Cedar Holdings
Nine months to 30 September 2026
$m | 30 Sep 2026 | 30 Sep 2025
Revenue | 152.0 | 135.3
EBITDA | 36.3 | 31.1
Net debt | 71.2 | 74.0`);
    expect(rowLines(reading).some(isLtm)).toBe(false);
    expect(rowLines(reading)[0]).toContain('netDebt 71200000.00');
    expect(sheetOf(reading).needs).toEqual([]);
  });

  it('month by month are not asked about', () => {
    const reading = read(`
Trial Cedar Holdings ($m)
 | Jul-26 | Aug-26 | Sep-26
Revenue | 24.0 | 23.4 | 24.9
EBITDA | 4.3 | 4.1 | 4.6`);
    expect(rowLines(reading)).toEqual([]);
    expect(saidLines(sheetOf(reading)).join()).toContain('It gives each month by itself');
    const wide = read(`
Revenue ($m)
Company | Jul-26 | Aug-26 | Sep-26
Trial Cedar Holdings | 24.0 | 23.4 | 24.9
Sample Clinic Software | 14.0 | 13.4 | 14.9`);
    expect(rowLines(wide)).toEqual([]);
    expect(saidLines(sheetOf(wide)).join()).toContain('It gives each month by itself');
  });

  it('are those of a year where nothing says otherwise', () => {
    const years = `
Trial Cedar Holdings ($m)
 | 2025 | 2024
Revenue | 152.0 | 135.3
EBITDA | 36.3 | 31.1`;
    expect(rowLines(read(years)).filter(isLtm)).toHaveLength(2);
    // The year of a full year is one, whatever the column beside it covers.
    const mixed = `
Trial Cedar Holdings, accounts to nine months 2026 ($m)
 | FY2024 | FY2025 | LTM Sep-26
Revenue | 152.0 | 135.3 | 140.1
EBITDA | 36.3 | 31.1 | 33.0`;
    expect(rowLines(read(mixed)).filter(isLtm)).toHaveLength(3);
  });
});

describe('what stays as it is', () => {
  const two = (title: string, headings = 'Company | Revenue | EBITDA'): string => `
${title}
${headings}
Trial Cedar Holdings | 201.0 | 48.2
Sample Clinic Software | 312.4 | 39.7`;

  it.each([
    ['a day alone', two('Company figures at 30 September 2026 ($m)')],
    ['a quarter alone', two('Q3 2026 company figures ($m)')],
    [
      'the last twelve months',
      two('Company figures, last twelve months to 30 September 2026 ($m)'),
    ],
    [
      'twelve months beside three',
      two('Results for the three and twelve months to 30 September 2026 ($m)'),
    ],
    [
      'LTM beside the year to date',
      two('YTD and LTM trading, 30 September 2026 ($m)', 'Company | LTM revenue | LTM EBITDA'),
    ],
    [
      'a heading that says it itself',
      two('Nine months to 30 September 2026 ($m)', 'Company | LTM revenue | LTM EBITDA'),
    ],
    ['a year', two('Results for the year to 30 September 2026 ($m)')],
    [
      'a monthly report',
      two('Monthly report, September 2026 ($m)', 'Company | LTM revenue | LTM EBITDA'),
    ],
  ])('%s', (_, lines) => {
    const read_ = rowLines(read(lines));
    expect(read_).toHaveLength(2);
    expect(
      read_.every((line) =>
        /revenueLtm 201000000.00.*ebitdaLtm 48200000.00|revenueLtm 312400000.00.*ebitdaLtm 39700000.00/.test(
          line,
        ),
      ),
    ).toBe(true);
  });

  it('quarters, and the years of a company that closes its books in another month', () => {
    expect(
      rowLines(
        read(`
Company | Quarter end | Revenue ($m) | EBITDA ($m)
Trial Cedar Holdings | 2026-03-31 | 190.0 | 45.0
Trial Cedar Holdings | 2026-06-30 | 195.0 | 46.8
Trial Cedar Holdings | 2026-09-30 | 201.0 | 48.2`),
      ).filter(isLtm),
    ).toHaveLength(3);
  });
});
