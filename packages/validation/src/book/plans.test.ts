import { describe, expect, it } from 'vitest';
import {
  columnLines,
  drawnSheet,
  readSheets,
  rowLines,
  saidLines,
  sheetOf,
  skippedLines,
} from './fixtures.js';
import type { BookFileReading } from './reading.js';

/*
 * What was planned (decision 0041, D22): the sponsor's case for an investment, its years, and what
 * a vehicle means to commit. In a team's own file each goes by the words of a case or a plan, and a
 * sheet of what we hold, look at or were told for a quarter stays that.
 */

const read = (name: string, ...lines: string[]): BookFileReading =>
  readSheets(drawnSheet(name, ['', ...lines, ''].join('\n')));

describe('a sheet of base cases', () => {
  const lines = [
    'Investment      | Fund                     | IC date    | Underwritten exit | Exit EV/EBITDA | Underwritten MOIC | Underwritten IRR | Source',
    'Trial Oak Group | Sample Beach Co-Invest I | 2021-05-14 | 2026-05-31        | 12.5x          | 2.4x              | 19%              | IC memo, page 18',
    'Trial Elm Foods | Sample Beach Co-Invest I | 2022-02-28 | 2027-02-28        | 10.0x          | 2.1x              | 16.5%            |',
  ];

  it('gives the date, the exit and the returns of each case, as decimals', () => {
    const reading = read('Underwriting', ...lines);
    expect(sheetOf(reading)).toMatchObject({ use: true, kind: 'base_case', needs: [] });
    expect(columnLines(sheetOf(reading))).toEqual([
      'A Investment: company',
      'B Fund: vehicle',
      'C IC date: caseDate',
      'D Underwritten exit: plannedExit',
      'E Exit EV/EBITDA: exitMultiple',
      'F Underwritten MOIC: moic',
      'G Underwritten IRR: irr',
      'H Source: note',
    ]);
    expect(reading.rows.map(({ values }) => values)).toMatchObject([
      {
        company: 'Trial Oak Group',
        vehicle: 'Sample Beach Co-Invest I',
        caseDate: '2021-05-14',
        plannedExit: '2026-05-31',
        exitMultiple: '12.5',
        moic: '2.4',
        irr: '0.19',
        note: 'IC memo, page 18',
      },
      { exitMultiple: '10', moic: '2.1', irr: '0.165', note: null },
    ]);
    expect(reading.rows.flatMap(({ findings }) => findings)).toEqual([]);
  });

  it('is not what we hold: a schedule says beside its figures what was planned, and leaves it out', () => {
    const [heading = '', ...rows] = lines;
    const held = read(
      'Portfolio',
      `${heading} | As of      | Cost    | Fair value`,
      ...rows.map((row) => `${row} | 2026-06-30 | 1000000 | 2500000`),
    );
    expect(sheetOf(held).kind).toBe('holding');
    expect(columnLines(sheetOf(held))).toEqual(
      expect.arrayContaining(['F Underwritten MOIC: none', 'G Underwritten IRR: none']),
    );
    const looked = read(
      'Pipeline',
      'Company         | Sponsor         | Date received | Expected exit | Target IRR | Target MOIC',
      'Trial Oak Group | Example Growth  | 2026-05-14    | 2031-05-31    | 20%        | 2.5x',
    );
    expect(sheetOf(looked).kind).toBe('deal');
  });

  it('is not what came of an investment, unless the sheet itself is called a base case', () => {
    const record = [
      'Company         | Date       | Exit date  | Exit multiple | MOIC | IRR',
      'Trial Oak Group | 2016-05-14 | 2021-05-31 | 12.5x         | 2.4x | 19%',
    ];
    expect(sheetOf(read('Track record', ...record)).kind).not.toBe('base_case');
    const planned = read('Base cases', ...record);
    expect(sheetOf(planned)).toMatchObject({ use: true, kind: 'base_case', needs: [] });
    expect(planned.rows[0]?.values).toMatchObject({
      caseDate: '2016-05-14',
      plannedExit: '2021-05-31',
      moic: '2.4',
    });
  });
});

describe('a sheet of the years of a base case', () => {
  it('gives what was planned by each date, of the case its date names', () => {
    const reading = read(
      'Plan by year',
      'Company         | Case date  | Year end   | Revenue    | EBITDA     | Net debt',
      'Trial Oak Group | 2021-05-14 | 2022-12-31 | 61,000,000 | 12,400,000 | 70,000,000',
      'Trial Oak Group | 2021-05-14 | 2023-12-31 | 66,500,000 | (500,000)  |',
    );
    expect(sheetOf(reading)).toMatchObject({ use: true, kind: 'base_case_year', needs: [] });
    expect(rowLines(reading)).toEqual([
      expect.stringContaining(
        'caseDate 2021-05-14 B2, periodEnd 2022-12-31 C2, revenueLtm 61000000.00 D2, ebitdaLtm 12400000.00 E2, netDebt 70000000.00 F2',
      ),
      expect.stringContaining('revenueLtm 66500000.00 D3, ebitdaLtm -500000.00 E3, netDebt none'),
    ]);
  });

  it("is not a company's quarter, which has no case", () => {
    const quarter = read(
      'Company figures',
      'Company         | Quarter end | LTM revenue | LTM EBITDA | Net debt',
      'Trial Oak Group | 2022-12-31  | 61,000,000  | 12,400,000 | 70,000,000',
    );
    expect(sheetOf(quarter).kind).toBe('quarter');
  });

  it('sets aside a date nobody has given figures yet, on a sheet of the entry workbook', () => {
    const reading = readSheets(
      drawnSheet(
        'Base case years',
        `

        Company         | Vehicle                  | Case date  | Period end | Revenue, last twelve months | EBITDA, last twelve months | Net debt | Currency
        Trial Oak Group | Sample Beach Co-Invest I | 2021-05-14 | 2022-12-31 | 61000000                    |                            |          | USD
        Trial Oak Group | Sample Beach Co-Invest I |            |            |                             |                            |          | USD
        `,
      ),
    );
    expect(sheetOf(reading)).toMatchObject({ kind: 'base_case_year', rowCount: 1 });
    expect(skippedLines(sheetOf(reading)).at(-1)).toMatch(/^\d+: It is not filled in yet/);
  });
});

describe('a row that only names what is planned', () => {
  /** The rows the page of what is missing hands out: who it is of is known, and the rest is not. */
  it('is set aside until somebody fills it in, and nothing is asked for it', () => {
    const reading = readSheets([
      drawnSheet(
        'Base cases',
        `
        Investment number | Company         | Vehicle                  | Case date  | Planned exit | Exit multiple | Gross multiple | Gross IRR | Currency | Note
        TR-001            | Trial Oak Group | Sample Beach Co-Invest I | 2021-05-14 | 2026-05-31   | 12.5          | 2.4            | 0.19      | USD      |
        TR-002            | Trial Elm Foods | Sample Beach Co-Invest I |            |              |               |                |           | USD      |
        `,
      ),
      drawnSheet(
        'Commitment plan',
        `
        Vehicle                      | Year | Planned commitments | Currency
        Sample Beach Primary Program | 2026 | 50000000            | USD
        Sample Beach Primary Program |      |                     | USD
        `,
      ),
    ]);
    expect(rowLines(reading).map((line) => line.split(':')[0])).toEqual([
      expect.stringMatching(/ base_case$/),
      expect.stringMatching(/ commitment_plan$/),
    ]);
    expect(reading.rows.flatMap(({ findings }) => findings)).toEqual([]);
    for (const name of ['Base cases', 'Commitment plan']) {
      expect(sheetOf(reading, name), name).toMatchObject({ rowCount: 1, needs: [] });
      expect(skippedLines(sheetOf(reading, name)).at(-1), name).toMatch(
        /^\d+: It is not filled in yet: it gives no date and no figure\.$/,
      );
    }
  });
});

describe('a sheet of what a vehicle plans to commit', () => {
  it('gives an amount for each year, and a year with nothing planned is a zero', () => {
    const reading = read(
      'Pacing',
      'Vehicle                      | Vintage | Planned commitments',
      'Sample Beach Primary Program | 2026    | 50,000,000',
      'Sample Beach Primary Program | 2027    | 0',
    );
    expect(sheetOf(reading)).toMatchObject({ use: true, kind: 'commitment_plan', needs: [] });
    expect(reading.rows.map(({ values }) => [values.vehicle, values.year, values.planned])).toEqual(
      [
        ['Sample Beach Primary Program', '2026', '50000000.00'],
        ['Sample Beach Primary Program', '2027', '0.00'],
      ],
    );
  });

  it('takes the vehicle from the title over it', () => {
    const reading = read(
      'Pacing plan',
      'Sample Beach Primary Program: commitment plan, amounts in US$ millions',
      '',
      'Year | New commitments',
      '2026 | 50.0',
      '2027 | 45.5',
    );
    expect(sheetOf(reading)).toMatchObject({ kind: 'commitment_plan', needs: [] });
    expect(reading.rows.map(({ values }) => [values.vehicle, values.year, values.planned])).toEqual(
      [
        ['Sample Beach Primary Program', '2026', '50000000.00'],
        ['Sample Beach Primary Program', '2027', '45500000.00'],
      ],
    );
  });

  it('is not what was committed, whatever year stands beside it', () => {
    const made = read(
      'Tracker',
      'Fund                        | Vehicle                      | Vintage | Commitment',
      'Example Growth Partners III | Sample Beach Primary Program | 2024    | 40,000,000',
    );
    expect(sheetOf(made).kind).toBe('commitment');
    expect(saidLines(sheetOf(made)).join(' ')).not.toContain('plan');
  });
});
