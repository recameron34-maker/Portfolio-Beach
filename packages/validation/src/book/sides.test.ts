import { describe, expect, it } from 'vitest';
import { codesOf, gridOf, readSheets, rowLines, sheetOf, skippedLines } from './fixtures.js';
import { tablesOn } from './sides.js';

/* Tables standing side by side on a sheet, and the blank column that is only air inside one. */

const SIDE_BY_SIDE = [
  ['Holdings at 9/30/2026', '', '', '', 'Commitments at 6/30/2026', '', '', ''],
  ['Company', 'Vehicle', 'Cost', '', 'Fund', 'Vintage', 'Commitment', 'NAV'],
  [
    'Trial Cedar',
    'Sample Beach I',
    '12500000',
    '',
    'Example Fund III',
    '2019',
    '25000000',
    '27300000',
  ],
  [
    'Trial Oak',
    'Sample Beach I',
    '10000000',
    '',
    'Example Fund VII',
    '2021',
    '40000000',
    '26400000',
  ],
  ['Trial Birch', 'Sample Beach II', '7000000', '', '', '', '', ''],
];
const RIGHT = 'Summary, from column E';
const namesOf = (rows: readonly (readonly string[])[]): string[] =>
  tablesOn(gridOf('Summary', rows)).map(({ name }) => name);

describe('tables side by side', () => {
  it('are each read by themselves, with the title over them', () => {
    const grid = gridOf('Summary', SIDE_BY_SIDE);
    const reading = readSheets(grid);
    expect(reading.sheets.map(({ name, kind, headerRow }) => [name, kind, headerRow])).toEqual([
      ['Summary', 'holding', 2],
      [RIGHT, 'commitment', 2],
    ]);
    expect(rowLines(reading, 'Summary')).toEqual([
      '3 holding: company Trial Cedar A3, vehicle Sample Beach I B3, cost 12500000.00 C3, asOf 2026-09-30, currency USD',
      '4 holding: company Trial Oak A4, vehicle Sample Beach I B4, cost 10000000.00 C4, asOf 2026-09-30, currency USD',
      '5 holding: company Trial Birch A5, vehicle Sample Beach II B5, cost 7000000.00 C5, asOf 2026-09-30, currency USD',
    ]);
    expect(rowLines(reading, RIGHT)).toEqual([
      '3 commitment: fund Example Fund III E3, vintage 2019 F3, committed 25000000.00 G3, value 27300000.00 H3, asOf 2026-06-30, currency USD',
      '4 commitment: fund Example Fund VII E4, vintage 2021 F4, committed 40000000.00 G4, value 26400000.00 H4, asOf 2026-06-30, currency USD',
    ]);
    expect(skippedLines(sheetOf(reading, RIGHT))).toEqual(['1: It stands over the table.']);
    // Each is answered for by its own name.
    const settled = readSheets(grid, [
      { sheet: RIGHT, use: true, fixed: { vehicle: 'Sample Beach I' } },
    ]);
    expect(settled.rows.map(({ values }) => values.vehicle)).toEqual([
      'Sample Beach I',
      'Sample Beach I',
      'Sample Beach II',
      'Sample Beach I',
      'Sample Beach I',
    ]);
    expect(codesOf(settled).filter((code) => code.includes('missing'))).toEqual([]);
  });

  it('share a title that stands over both, and can start on different rows', () => {
    const reading = readSheets(
      gridOf('Summary', [
        ['Portfolio at 9/30/2026 ($ in thousands)'],
        ['Company', 'Vehicle', 'Cost', '', '', '', ''],
        ['Trial Cedar', 'Sample Beach I', '12500', '', 'Fund', 'Commitment', 'NAV'],
        ['Trial Oak', 'Sample Beach I', '10000', '', 'Example Fund III', '25000', '27300'],
      ]),
    );
    expect(rowLines(reading, 'Summary')).toEqual([
      '3 holding: company Trial Cedar A3, vehicle Sample Beach I B3, cost 12500000.00 C3, asOf 2026-09-30, currency USD',
      '4 holding: company Trial Oak A4, vehicle Sample Beach I B4, cost 10000000.00 C4, asOf 2026-09-30, currency USD',
    ]);
    expect(rowLines(reading, RIGHT)).toEqual([
      '4 commitment: fund Example Fund III E4, committed 25000000.00 F4, value 27300000.00 G4, asOf 2026-09-30, currency USD',
    ]);
  });

  it('are told by the figures they each list, one company beside the other', () => {
    const reading = readSheets(
      gridOf('KPIs', [
        ['Trial Cedar Holdings', '', '', '', 'Trial Oak Group', '', ''],
        ['$ in millions', 'Q2 2026', 'Q3 2026', '', '$ in millions', 'Q2 2026', 'Q3 2026'],
        ['LTM Revenue', '152.4', '158.9', '', 'LTM Revenue', '88.1', '90.3'],
        ['LTM EBITDA', '31.2', '33.0', '', 'LTM EBITDA', '14.6', '15.0'],
      ]),
    );
    expect(
      reading.rows.map(({ sheet, values }) => [
        sheet,
        values.company,
        values.periodEnd,
        values.revenueLtm,
        values.ebitdaLtm,
      ]),
    ).toEqual([
      ['KPIs', 'Trial Cedar Holdings', '2026-06-30', '152400000.00', '31200000.00'],
      ['KPIs', 'Trial Cedar Holdings', '2026-09-30', '158900000.00', '33000000.00'],
      ['KPIs, from column E', 'Trial Oak Group', '2026-06-30', '88100000.00', '14600000.00'],
      ['KPIs, from column E', 'Trial Oak Group', '2026-09-30', '90300000.00', '15000000.00'],
    ]);
  });

  it('are told from one table with a blank column in it', () => {
    // The amounts have no names of their own.
    expect(
      namesOf([
        ['Company', 'Vehicle', '', 'Cost', 'Fair value', '', 'Sponsor', 'Sector'],
        ['Trial Cedar', 'Sample Beach I', '', '100', '150', '', 'Example Partners', 'Software'],
        ['Trial Oak', 'Sample Beach I', '', '200', '250', '', 'Sample Capital', 'Healthcare'],
      ]),
    ).toEqual(['Summary']);
    // The names further right are of whom the rows are: they come again and again.
    expect(
      namesOf([
        ['Company', 'Commitment', '', 'Fund', 'Cost', 'Fair value'],
        ['Trial Cedar', '120', '', 'Sample Beach I', '100', '150'],
        ['Trial Oak', '220', '', 'Sample Beach I', '200', '250'],
        ['Trial Birch', '70', '', 'Sample Beach II', '70', '60'],
      ]),
    ).toEqual(['Summary']);
    // Unless the same heading stands over both, as over two ledgers.
    expect(
      namesOf([
        ['Fund', 'Date', 'Amount', '', 'Fund', 'Date', 'Amount'],
        ['Example Fund III', '2026-01-15', '100', '', 'Example Fund III', '2026-06-30', '40'],
        ['Example Fund III', '2026-02-15', '200', '', 'Example Fund III', '2026-07-31', '60'],
      ]),
    ).toEqual(['Summary', RIGHT]);
  });
});
