import { describe, expect, it } from 'vitest';
import type { BookSheet, BookSheetChoice } from '@pb/contracts';
import { LISTS, gridOf } from './fixtures.js';
import { readBookFile } from './read-file.js';
import type { BookCell, BookFileReading, BookGrid } from './reading.js';

/*
 * Sheets with a column for each quarter or year (decision 0041, D7): one figure for many
 * companies, or many figures of one. Every name and figure is invented.
 */

const day = (text: string): BookCell => ({ text, kind: 'date', percent: false });

const read = (grid: BookGrid | BookGrid[], choices: BookSheetChoice[] = []): BookFileReading =>
  readBookFile({
    fileName: 'Book.xlsx',
    grids: Array.isArray(grid) ? grid : [grid],
    choices: { sheets: choices },
    lists: LISTS,
    bookCurrency: 'USD',
    limits: { maxRows: 5000 },
  });
const sheetOf = (reading: BookFileReading): BookSheet => {
  const [sheet] = reading.sheets;
  if (sheet === undefined) throw new Error('no sheet');
  return sheet;
};
/** Each row on a line: its number, its values and the cells they came from. */
const lines = (reading: BookFileReading): string[] =>
  reading.rows.map(({ row, kind, values, cells }) => {
    const words = Object.entries(values).map(
      ([key, value]) =>
        `${key} ${value ?? 'none'}${cells[key] === undefined ? '' : ` ${cells[key]}`}`,
    );
    return `${row} ${kind}: ${words.join(', ')}`;
  });
const columns = (sheet: BookSheet): string[] =>
  sheet.columns.map(({ letter, heading, field }) => `${letter} ${heading}: ${field ?? 'none'}`);
const codes = (reading: BookFileReading): string[] => [
  ...reading.sheets.flatMap(({ findings }) => findings.map(({ code }) => code)),
  ...reading.rows.flatMap(({ row, findings }) => findings.map(({ code }) => `${row} ${code}`)),
];

describe('one figure, a column for each quarter', () => {
  it('gives a value for each date, with the total of each column compared', () => {
    const reading = read(
      gridOf('NAV by Quarter', [
        ['NAV by quarter ($mm)'],
        [],
        ['Investment', 'Q2 2026', 'Q3 2026'],
        ['Trial Cedar Holdings', '11.2', '12.0'],
        ['Example Growth Partners III', '25.5', '26'],
        ['Total', '36.7', '38'],
      ]),
    );
    const sheet = sheetOf(reading);
    expect(sheet).toMatchObject({ use: true, kind: 'mark', confidence: 'sure', needs: [] });
    expect(sheet.scale).toBe('1000000');
    expect(columns(sheet)).toEqual([
      'A Investment: company',
      'B Q2 2026: value',
      'C Q3 2026: value',
    ]);
    expect(lines(reading)).toEqual([
      '4 mark: company Trial Cedar Holdings A4, value 11200000.00 B4, asOf 2026-06-30 B3, currency USD',
      '4 mark: company Trial Cedar Holdings A4, value 12000000.00 C4, asOf 2026-09-30 C3, currency USD',
      '5 mark: value 25500000.00 B5, asOf 2026-06-30 B3, fund Example Growth Partners III A5, currency USD',
      '5 mark: value 26000000.00 C5, asOf 2026-09-30 C3, fund Example Growth Partners III A5, currency USD',
    ]);
    expect(sheet.totals.map(({ row, field, agrees }) => [row, field, agrees])).toEqual([
      [6, 'value', true],
      [6, 'value', true],
    ]);
    expect(sheet.skipped.map(({ row }) => row)).toEqual([1, 2, 6]);
    expect(sheet.findings.map(({ code, severity }) => [code, severity])).toEqual([
      ['by_date', 'note'],
      ['unit_taken', 'note'],
    ]);
    expect(sheet.findings[0]?.message).toBe(
      'It has a column for each date: each row is read once for every date it has a figure at. The figure is the value, as the title in A1 says.',
    );
  });

  it('takes the figure from the name of the sheet, and says where a date has none', () => {
    const reading = read(
      gridOf('Marks', [
        ['Company', 'Vehicle', day('2026-06-30'), day('2026-09-30')],
        ['Trial Cedar Holdings', 'Sample Beach I', '11200000', '12000000'],
        ['Trial Oak Group', 'Sample Beach I', '-', '5500000'],
      ]),
    );
    expect(sheetOf(reading)).toMatchObject({ kind: 'mark', confidence: 'likely' });
    expect(lines(reading)).toEqual([
      '2 mark: company Trial Cedar Holdings A2, vehicle Sample Beach I B2, value 11200000.00 C2, asOf 2026-06-30 C1, currency USD',
      '2 mark: company Trial Cedar Holdings A2, vehicle Sample Beach I B2, value 12000000.00 D2, asOf 2026-09-30 D1, currency USD',
      '3 mark: company Trial Oak Group A3, vehicle Sample Beach I B3, value 5500000.00 D3, asOf 2026-09-30 D1, currency USD',
    ]);
    expect(sheetOf(reading).findings.find(({ code }) => code === 'no_figure')?.message).toBe(
      '1 cell holds no figure (C3), so nothing is recorded for its date.',
    );
  });

  it('reads whole years as twelve months, and asks of quarters what they cover', () => {
    const years = read(
      gridOf('EBITDA', [
        ['Company', '2024', '2025', '2026E'],
        ['Trial Cedar Holdings', '24000000', '29000000', '31000000'],
      ]),
    );
    expect(lines(years)).toEqual([
      '2 quarter: company Trial Cedar Holdings A2, ebitdaLtm 24000000.00 B2, periodEnd 2024-12-31 B1, currency USD',
      '2 quarter: company Trial Cedar Holdings A2, ebitdaLtm 29000000.00 C2, periodEnd 2025-12-31 C1, currency USD',
    ]);
    expect(sheetOf(years).findings.find(({ code }) => code === 'column_left_out')?.message).toBe(
      'Column D, "2026E", is not read: it is a forecast, not a figure on record.',
    );

    const quarters = gridOf('Revenue', [
      ['Company', 'Q2 2026', 'Q3 2026'],
      ['Trial Cedar Holdings', '38000000', '41000000'],
    ]);
    const asked = read(quarters);
    expect(sheetOf(asked).needs).toEqual([
      {
        field: 'months',
        label: 'Revenue and EBITDA cover',
        reason:
          'Column B, "Q2 2026", names a quarter, and nothing says whether its revenue is of that quarter alone or of the twelve months to its end. The record keeps twelve months.',
      },
    ]);
    expect(codes(asked).filter((code) => code.startsWith('2 '))).toEqual(['2 asked', '2 asked']);
    const answer = (months: string): BookFileReading =>
      read(quarters, [{ sheet: 'Revenue', use: true, fixed: { months } }]);
    expect(sheetOf(answer('twelve')).needs).toEqual([]);
    expect(lines(answer('The last twelve months'))).toEqual([
      '2 quarter: company Trial Cedar Holdings A2, revenueLtm 38000000.00 B2, periodEnd 2026-06-30 B1, currency USD',
      '2 quarter: company Trial Cedar Holdings A2, revenueLtm 41000000.00 C2, periodEnd 2026-09-30 C1, currency USD',
    ]);
    expect(answer('quarter').rows).toEqual([]);
    expect(sheetOf(answer('quarter'))).toMatchObject({ use: false, confidence: 'sure' });
    expect(sheetOf(answer('quarter')).findings[0]).toMatchObject({
      code: 'single_quarters',
      severity: 'warning',
    });
  });

  it('asks which figure it gives when nothing says', () => {
    const grid = gridOf('Sheet1', [
      ['Company', 'Q2 2026', 'Q3 2026'],
      ['Trial Cedar Holdings', '38000000', '41000000'],
    ]);
    const asked = read(grid);
    expect(sheetOf(asked)).toMatchObject({ use: true, kind: 'mark' });
    expect(sheetOf(asked).needs.map(({ field }) => field)).toEqual(['figure']);
    expect(codes(asked).filter((code) => code.startsWith('2 '))).toEqual(['2 asked', '2 asked']);
    const answer = (figure: string): BookFileReading =>
      read(grid, [{ sheet: 'Sheet1', use: true, fixed: { figure } }]);
    expect(lines(answer('value'))[0]).toBe(
      '2 mark: company Trial Cedar Holdings A2, value 38000000.00 B2, asOf 2026-06-30 B1, currency USD',
    );
    expect(lines(answer('Enterprise value'))[0]).toBe(
      '2 quarter: company Trial Cedar Holdings A2, ev 38000000.00 B2, periodEnd 2026-06-30 B1, currency USD',
    );
  });

  it('reads headings of two rows either way round', () => {
    const under = {
      ...gridOf('Financials', [
        ['', 'Q2 2026', '', 'Q3 2026', ''],
        ['Company', 'LTM Revenue', 'LTM EBITDA', 'LTM Revenue', 'LTM EBITDA'],
        ['Trial Cedar Holdings', '152400000', '31200000', '158900000', '33000000'],
      ]),
      merged: ['B1:C1', 'D1:E1'],
    };
    expect(lines(read(under))).toEqual([
      '3 quarter: company Trial Cedar Holdings A3, revenueLtm 152400000.00 B3, ebitdaLtm 31200000.00 C3, periodEnd 2026-06-30 B2, currency USD',
      '3 quarter: company Trial Cedar Holdings A3, revenueLtm 158900000.00 D3, ebitdaLtm 33000000.00 E3, periodEnd 2026-09-30 D2, currency USD',
    ]);
    const over = {
      ...gridOf('Financials', [
        ['', 'LTM Revenue', '', 'LTM EBITDA', ''],
        ['Company', 'Q2 2026', 'Q3 2026', 'Q2 2026', 'Q3 2026'],
        ['Trial Cedar Holdings', '152400000', '158900000', '31200000', '33000000'],
      ]),
      merged: ['B1:C1', 'D1:E1'],
    };
    expect(lines(read(over))).toEqual([
      '3 quarter: company Trial Cedar Holdings A3, revenueLtm 152400000.00 B3, ebitdaLtm 31200000.00 D3, periodEnd 2026-06-30 B2, currency USD',
      '3 quarter: company Trial Cedar Holdings A3, revenueLtm 158900000.00 C3, ebitdaLtm 33000000.00 E3, periodEnd 2026-09-30 C2, currency USD',
    ]);
  });

  it('keeps cost and value of two dates as two holdings', () => {
    const grid = {
      ...gridOf('Holdings', [
        ['', '', '30 Jun 2026', '', '30 Sep 2026', ''],
        ['Company', 'Vehicle', 'Cost', 'Fair value', 'Cost', 'Fair value'],
        ['Trial Cedar Holdings', 'Sample Beach I', '9000000', '11200000', '9500000', '12000000'],
      ]),
      merged: ['C1:D1', 'E1:F1'],
    };
    expect(lines(read(grid))).toEqual([
      '3 holding: company Trial Cedar Holdings A3, vehicle Sample Beach I B3, cost 9000000.00 C3, value 11200000.00 D3, asOf 2026-06-30 C2, currency USD',
      '3 holding: company Trial Cedar Holdings A3, vehicle Sample Beach I B3, cost 9500000.00 E3, value 12000000.00 F3, asOf 2026-09-30 E2, currency USD',
    ]);
  });

  it('leaves a schedule with one more column for the last quarter as it is', () => {
    const reading = read(
      gridOf('Holdings', [
        ['Company', 'Vehicle', 'Cost', 'FV 30 Jun 2026', 'FV 30 Sep 2026'],
        ['Trial Cedar Holdings', 'Sample Beach I', '9000000', '11200000', '12000000'],
      ]),
    );
    expect(lines(reading)).toEqual([
      '2 holding: company Trial Cedar Holdings A2, vehicle Sample Beach I B2, cost 9000000.00 C2, value 12000000.00 E2, asOf 2026-09-30, currency USD',
    ]);
  });
});

describe('a column for each date that is not all read', () => {
  const only = (reading: BookFileReading): unknown[] =>
    sheetOf(reading).findings.map(({ code, message }) => [code, message]);

  it('leaves out cash flows added up by quarter, however they are named', () => {
    const says =
      'It adds cash flows up by period, and is not read: a cash flow is recorded on the day it was paid. Add the list with a date on each line.';
    const titled = gridOf('Activity', [
      ['Contributions by quarter'],
      ['Company', 'Q2 2026', 'Q3 2026'],
      ['Trial Cedar Holdings', '1000000', '0'],
    ]);
    const headed = gridOf('Activity', [
      ['Company', 'Contributions Q3 2026', 'Distributions Q3 2026', 'Contributions Q2 2026'],
      ['Trial Cedar Holdings', '1000000', '0', '250000'],
    ]);
    for (const grid of [titled, headed]) {
      const reading = read(grid);
      expect(sheetOf(reading)).toMatchObject({
        use: false,
        kind: 'cash_flow',
        confidence: 'sure',
        rowCount: 1,
      });
      expect(only(reading)).toEqual([['flows_by_period', says]]);
    }
    const promised = read(
      gridOf('Commitments by year', [
        ['Fund', '2025', '2026'],
        ['Example Growth Partners III', '25000000', '0'],
      ]),
    );
    expect(sheetOf(promised)).toMatchObject({ use: false, kind: 'commitment' });
    expect(only(promised)).toEqual([
      [
        'flows_by_period',
        'It adds commitments up by period, and is not read: a commitment is recorded once, on the day it was made. Add the list with a date on each line.',
      ],
    ]);
  });

  it('leaves out a figure that is worked out, by its name or by its cells', () => {
    const named = read(
      gridOf('MOIC by quarter', [
        ['Company', 'Q2 2026', 'Q3 2026'],
        ['Trial Cedar Holdings', '1.4', '1.5'],
      ]),
    );
    expect(sheetOf(named)).toMatchObject({ use: false, kind: null, confidence: 'sure' });
    expect(only(named)).toEqual([
      [
        'ratios_by_date',
        'It gives a figure for each date that is not recorded: the stated multiple is worked out from the values and the cash flows.',
      ],
    ]);
    const shown = read(
      gridOf('Sheet1', [
        ['Company', 'Q2 2026', 'Q3 2026'],
        ['Trial Cedar Holdings', '1.4x', '1.5x'],
        ['Trial Oak Group', '', '12%'],
      ]),
    );
    expect(only(shown)).toEqual([
      [
        'ratios_by_date',
        'It gives a figure for each date that is not recorded: its figures are percentages or multiples, which are worked out.',
      ],
    ]);
  });

  it('says of each column that is not read why', () => {
    const reading = read(
      gridOf('EBITDA', [
        ['Company', 'Cost', 'Q4 2025', 'FY2025', 'Aug 2026', 'LTM Sep 2026', '2027 Budget'],
        ['Trial Cedar Holdings', '9000000', '8000000', '29000000', '1', '33000000', '40000000'],
      ]),
    );
    expect(lines(reading)).toEqual([
      '2 quarter: company Trial Cedar Holdings A2, ebitdaLtm 29000000.00 D2, periodEnd 2025-12-31 D1, currency USD',
      '2 quarter: company Trial Cedar Holdings A2, ebitdaLtm 33000000.00 F2, periodEnd 2026-09-30 F1, currency USD',
    ]);
    expect(
      sheetOf(reading).findings.flatMap(({ code, severity, message }) =>
        code.startsWith('column_') ? [`${severity}: ${message}`] : [],
      ),
    ).toEqual([
      'warning: Column B, "Cost", is not read: it is given once, and the rest of the sheet is given for each date. It holds 1 cell.',
      'note: Column C, "Q4 2025", is not read: it ends on the same day as a column that covers the whole year.',
      'note: Column E, "Aug 2026", is not read: it ends no quarter, and a company quarter is kept at the end of March, June, September or December.',
      'note: Column G, "2027 Budget", is not read: it is a forecast, not a figure on record.',
    ]);
  });

  it('sets aside a row that holds no figure at any date', () => {
    const reading = read(
      gridOf('NAV by quarter', [
        ['Company', 'Q2 2026', 'Q3 2026'],
        ['Trial Cedar Holdings', '11200000', '12000000'],
        ['Trial Oak Group', '-', 'n/a'],
        ['Trial Elm Company', 'see note', '5500000'],
      ]),
    );
    expect(sheetOf(reading).skipped).toEqual([
      { row: 3, reason: 'It holds no figure at any date.', text: 'Trial Oak Group | - | n/a' },
    ]);
    // A figure nobody can read is something to settle, and no gap.
    expect(codes(reading)).toContain('4 not_amount');
    expect(reading.rows).toHaveLength(4);
  });
});

describe('what a person says of a wide sheet', () => {
  const grid = gridOf('NAV by quarter', [
    ['Company', 'Q1 2026', 'Q2 2026', 'Q3 2026'],
    ['Trial Cedar', '10', '11', '12'],
    ['Trial Oak', '20', '21', '22'],
  ]);
  const given = (choice: Omit<BookSheetChoice, 'sheet' | 'use'>): BookFileReading =>
    read(grid, [{ sheet: 'NAV by quarter', use: true, ...choice }]);

  it('leaves out a date, a row, and sets the unit', () => {
    const reading = given({ scale: '1000000', leaveOut: [3], columns: { B: null } });
    expect(lines(reading)).toEqual([
      '2 mark: company Trial Cedar A2, value 11000000.00 C2, asOf 2026-06-30 C1, currency USD',
      '2 mark: company Trial Cedar A2, value 12000000.00 D2, asOf 2026-09-30 D1, currency USD',
    ]);
    expect(sheetOf(reading).skipped).toEqual([
      { row: 3, reason: 'You left it out.', text: 'Trial Oak | 20 | 21 | 22' },
    ]);
  });

  it('names the vehicle once for the sheet', () => {
    const reading = given({ scale: '1', fixed: { vehicle: 'Sample Beach I' } });
    expect(reading.rows.every(({ values }) => values.vehicle === 'Sample Beach I')).toBe(true);
    expect(reading.rows).toHaveLength(6);
  });
});
