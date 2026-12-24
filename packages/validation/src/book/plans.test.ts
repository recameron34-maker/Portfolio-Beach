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

describe('a sheet with more cases than the base case', () => {
  const heads = (which: string): string =>
    `Investment | Fund | ${which} | IC date | Underwritten exit | Exit EV/EBITDA | MOIC | IRR`;
  const row = (which: string, exit: string, moic: string, irr: string): string =>
    `Trial Oak Group | Sample Beach Co-Invest I | ${which} | 2021-05-14 | 2026-05-31 | ${exit} | ${moic} | ${irr}`;
  const returns = ({ rows }: BookFileReading): string[] =>
    rows.map(
      ({ values }) => `${values.exitMultiple ?? ''}, ${values.moic ?? ''}, ${values.irr ?? ''}`,
    );

  it('gives the base case, wherever it stands, and says of each other that it is left out', () => {
    const reading = read(
      'Base cases',
      heads('Case'),
      row('Downside', '9.5x', '1.4x', '7%'),
      row('Base', '12.5x', '2.4x', '19%'),
      row('Management case', '14.0x', '3.1x', '25%'),
    );
    expect(sheetOf(reading)).toMatchObject({ use: true, kind: 'base_case', rowCount: 1 });
    expect(returns(reading)).toEqual(['12.5, 2.4, 0.19']);
    expect(skippedLines(sheetOf(reading))).toEqual([
      '2: Column C, "Case", says "Downside", and only the base case is kept.',
      '4: Column C, "Case", says "Management case", and only the base case is kept.',
    ]);
    expect(saidLines(sheetOf(reading))).toContain(
      'note C1: Column C, "Case", is not read: it says which case a row is, and only the base case is kept.',
    );
  });

  it('holds on a sheet of the entry workbook where somebody added the column', () => {
    const reading = read(
      'Base cases',
      'Investment number | Company | Vehicle | Case | Case date | Planned exit | Exit multiple | Gross multiple | Gross IRR | Currency | Note',
      ...[
        ['Downside', '9.5 | 1.4 | 0.07'],
        ['Base', '12.5 | 2.4 | 0.19'],
      ].map(
        ([which = '', figures = '']) =>
          `TR-001 | Trial Oak Group | Sample Beach Co-Invest I | ${which} | 2021-05-14 | 2026-05-31 | ${figures} | USD | IC memo`,
      ),
    );
    expect(returns(reading)).toEqual(['12.5, 2.4, 0.19']);
    expect(skippedLines(sheetOf(reading))).toEqual([
      '2: Column D, "Case", says "Downside", and only the base case is kept.',
    ]);
  });

  it('holds for its years, and for what a vehicle plans to commit', () => {
    const years = read(
      'Plan by year',
      'Company | Scenario | Case date | Year end | Revenue | EBITDA | Net debt',
      'Trial Oak Group | Downside case | 2021-05-14 | 2022-12-31 | 41,000,000 | 7,000,000 | 62,000,000',
      'Trial Oak Group | Base case | 2021-05-14 | 2022-12-31 | 45,000,000 | 9,000,000 | 60,000,000',
    );
    expect(years.rows.map(({ values }) => [values.revenueLtm, values.netDebt])).toEqual([
      ['45000000.00', '60000000.00'],
    ]);
    const plan = read(
      'Pacing',
      'Vehicle | Scenario | Vintage | Planned commitments',
      'Sample Beach Primary Program | Low | 2026 | 40,000,000',
      'Sample Beach Primary Program | Base | 2026 | 50,000,000',
      'Sample Beach Primary Program | High | 2026 | 65,000,000',
    );
    expect(plan.rows.map(({ values }) => values.planned)).toEqual(['50000000.00']);
  });

  it('takes the case of another name where none is called the base case', () => {
    const reading = read(
      'Underwriting',
      heads('Case'),
      row('Sponsor case', '12.5x', '2.4x', '19%'),
      row('Downside', '9.5x', '1.4x', '7%'),
    );
    expect(returns(reading)).toEqual(['12.5, 2.4, 0.19']);
  });

  it('is not read when it is called another case, until a person says what its rows are', () => {
    const lines = [heads('Sector'), row('Industrials', '9.5x', '1.4x', '7%')];
    const reading = read('Downside case', ...lines);
    expect(reading.rows).toEqual([]);
    expect(saidLines(sheetOf(reading))).toEqual([
      'warning: Its name is "Downside case". Only the base case of an investment is kept, so nothing on it is read. If these figures are the base case, say what its rows are and they are read.',
    ]);
    expect(returns(read('Base and downside case', ...lines))).toEqual(['9.5, 1.4, 0.07']);
    const said = readSheets(drawnSheet('Downside case', ['', ...lines, ''].join('\n')), [
      { sheet: 'Downside case', use: true, kind: 'base_case' },
    ]);
    expect(returns(said)).toEqual(['9.5, 1.4, 0.07']);
  });
});

describe('another case that no column names', () => {
  const PLAIN =
    'Investment number | Company | Vehicle | Case date | Planned exit | Exit multiple | Gross multiple | Gross IRR | Currency | Note';
  const plain = (number: string, figures: string, note = ''): string =>
    `TR-00${number} | Trial Group ${number} | Sample Beach Co-Invest I | 2021-05-14 | 2026-05-31 | ${figures} | USD | ${note}`;
  const FREE = 'Investment | Fund | IC date | Underwritten exit | Exit EV/EBITDA | MOIC | IRR';
  const free = (number: string, figures: string): string =>
    `Trial Group ${number} | Sample Beach Co-Invest I | 2021-05-14 | 2026-05-31 | ${figures}`;
  const kept = ({ rows }: BookFileReading): string[] =>
    rows.map(({ values }) => `${values.company ?? ''}: ${values.moic ?? ''}`);

  it('is left out under a line that names it, on the sheet of the entry workbook too', () => {
    const reading = read(
      'Base cases',
      PLAIN,
      plain('1', '12.5 | 2.4 | 0.19'),
      'Downside case',
      plain('1', '9.5 | 1.4 | 0.07'),
      plain('2', '9.0 | 1.2 | 0.04'),
      'Base case',
      plain('2', '11.0 | 2.1 | 0.17'),
    );
    expect(kept(reading)).toEqual(['Trial Group 1: 2.4', 'Trial Group 2: 2.1']);
    expect(skippedLines(sheetOf(reading))).toEqual([
      '3: It is a heading over the rows under it, and says that they are of another case than the base case.',
      '4: It is of another case, and only the base case is kept.',
      '5: It is of another case, and only the base case is kept.',
      '6: It is a heading over the rows under it, and says what they are, not whose.',
    ]);
  });

  it('is left out under such a line on a sheet of their own', () => {
    const reading = read(
      'Underwriting',
      FREE,
      'Base case',
      free('1', '12.5x | 2.4x | 19%'),
      free('2', '11.0x | 2.1x | 17%'),
      'Downside case',
      free('1', '9.5x | 1.4x | 7%'),
      free('2', '9.0x | 1.2x | 4%'),
    );
    expect(kept(reading)).toEqual(['Trial Group 1: 2.4', 'Trial Group 2: 2.1']);
    expect(sheetOf(reading).needs).toEqual([]);
  });

  it('is asked about where only the note of a row names it', () => {
    const reading = read(
      'Base cases',
      PLAIN,
      plain('1', '12.5 | 2.4 | 0.19', 'IC memo, base case; the downside case is on page 12'),
      plain('2', '9.0 | 1.2 | 0.04', 'Downside case, IC memo'),
      plain('3', '11.0 | 2.1 | 0.17', 'IC memo'),
    );
    expect(kept(reading)).toHaveLength(3);
    expect(reading.rows.map(({ findings }) => findings)).toEqual([
      [],
      [
        {
          code: 'other_case',
          severity: 'warning',
          message:
            'The note says "Downside case, IC memo". Only the base case is kept: leave this row out if its figures are of another case.',
          field: 'note',
          cell: 'J3',
        },
      ],
      [],
    ]);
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

  it.each([
    ['Commitment plan, Sample Beach Primaries III ($m)', 'Sample Beach Primaries III'],
    // Nobody but one of our vehicles has such a plan, so any name of a row of them is one.
    ['Commitment plan, Trial Harbor III ($m)', 'Trial Harbor III'],
    ['Sample Beach Partners IV: commitment pacing, $m', 'Sample Beach Partners IV'],
  ])('is of the vehicle its title names, whatever form its name has: %s', (title, vehicle) => {
    const reading = read(
      'Plan',
      title,
      'Vintage year | Planned | Committed | Still to place',
      '2026 | 30.0 | 12.0 | 18.0',
      '2027 | 35.0 | 0.0 | 35.0',
    );
    expect(sheetOf(reading)).toMatchObject({ kind: 'commitment_plan', needs: [] });
    expect(reading.rows.map(({ values }) => [values.vehicle, values.year, values.planned])).toEqual(
      [
        [vehicle, '2026', '30000000.00'],
        [vehicle, '2027', '35000000.00'],
      ],
    );
  });

  it('asks whose it is where the title names the team and no vehicle', () => {
    const reading = read(
      'Plan',
      'Commitment plan, Sample Beach ($m)',
      'Vintage year | Planned',
      '2026 | 30.0',
      '2027 | 35.0',
    );
    expect(sheetOf(reading).needs.map(({ field }) => field)).toEqual(['vehicle']);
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

describe('a sheet of what vehicles keep back', () => {
  it('gives the day, the amount and what it is for, and a zero where nothing is kept any more', () => {
    const reading = read(
      'Reserves',
      'Reserves as of June 30, 2026',
      'Vehicle                  | Amount held back | Purpose',
      'Sample Beach Co-Invest I | 5,000,000        | Follow-on for Trial Oak Group',
      'Sample Beach CV I        | 0                | Released',
      'Total                    | 5,000,000        |',
    );
    expect(sheetOf(reading)).toMatchObject({ use: true, kind: 'reserve', needs: [] });
    expect(rowLines(reading)).toEqual([
      expect.stringContaining(
        'vehicle Sample Beach Co-Invest I A3, reserve 5000000.00 B3, reason Follow-on for Trial Oak Group C3, asOf 2026-06-30',
      ),
      expect.stringContaining('vehicle Sample Beach CV I A4, reserve 0.00 B4, reason Released C4'),
    ]);
    expect(reading.rows.flatMap(({ findings }) => findings)).toEqual([]);
  });

  it('asks what one is for, which nobody can tell from its amount', () => {
    const reading = read(
      'Reserves',
      'Vehicle                  | Kept from  | Reserve',
      'Sample Beach Co-Invest I | 2026-06-30 | 5,000,000',
    );
    expect(sheetOf(reading).needs.map(({ field }) => field)).toEqual(['reason']);
  });

  it('is not what is kept for each investment, and no column beside other figures', () => {
    const each = read(
      'Reserves',
      'Investment      | Vehicle                  | As of      | Reserve   | Purpose',
      'Trial Oak Group | Sample Beach Co-Invest I | 2026-06-30 | 5,000,000 | Follow-on',
      'Trial Elm Foods | Sample Beach Co-Invest I | 2026-06-30 | 2,000,000 | Follow-on',
    );
    expect(sheetOf(each).kind).not.toBe('reserve');
    expect(each.rows).toEqual([]);
    const held = read(
      'Portfolio',
      'Investment      | Vehicle                  | As of      | Cost       | Fair value | Reserve',
      'Trial Oak Group | Sample Beach Co-Invest I | 2026-06-30 | 10,000,000 | 12,000,000 | 5,000,000',
    );
    expect(sheetOf(held).kind).toBe('holding');
    expect(columnLines(sheetOf(held))).toContain('F Reserve: none');
  });
});

describe('a sheet of the limits of vehicles and clients', () => {
  it('gives whose each is, what it is on, the share and where it is written', () => {
    const reading = read(
      'Limits',
      'Vehicle                  | Client               | Limit on | At most | Applies from | Document                      | Page | Note',
      'Sample Beach Co-Invest I |                      | Company  | 15%     | 2026-01-01   | Limited partnership agreement | 24   |',
      '                         | Example Pension Plan | GP       | 12.5%   | 2026-01-01   | Side letter                   | 3    | More with consent',
    );
    expect(sheetOf(reading)).toMatchObject({ use: true, kind: 'limit', needs: [] });
    expect(rowLines(reading)).toEqual([
      expect.stringContaining(
        'vehicle Sample Beach Co-Invest I A2, client none, measure limit_measure.company C2, limit 0.15 D2, asOf 2026-01-01 E2, document Limited partnership agreement F2, page 24 G2',
      ),
      expect.stringContaining(
        'vehicle none, client Example Pension Plan B3, measure limit_measure.sponsor C3, limit 0.125 D3, asOf 2026-01-01 E3, document Side letter F3, page 3 G3, note More with consent H3',
      ),
    ]);
    expect(reading.rows.flatMap(({ findings }) => findings)).toEqual([]);
  });

  it('is read under the headings of an agreement, and asks from when they count', () => {
    const reading = read(
      'Concentration limits',
      'Vehicle                  | Concentration        | Maximum | Section',
      'Sample Beach Co-Invest I | Any one company      | 15%     | 4.2',
      'Sample Beach Co-Invest I | Single sponsor       | 30%     | 4.3',
      'Sample Beach Co-Invest I | Industry             | 35%     | 4.4',
      'Sample Beach Co-Invest I | Any one country      | 50%     | 4.5',
    );
    const sheet = sheetOf(reading);
    expect(sheet.kind).toBe('limit');
    expect(sheet.needs.map(({ field }) => field)).toContain('asOf');
    expect(rowLines(reading).slice(0, 3)).toEqual([
      expect.stringContaining('measure limit_measure.company B2, limit 0.15 C2, page 4.2 D2'),
      expect.stringContaining('measure limit_measure.sponsor B3, limit 0.3 C3'),
      expect.stringContaining('measure limit_measure.sector B4, limit 0.35 C4'),
    ]);
    // A limit on a country is not one on a region: nobody is told that it is.
    expect(rowLines(reading)[3]).not.toContain('limit_measure');
  });

  it('is not what each investment is of its vehicle, and no column beside other figures', () => {
    const held = read(
      'Portfolio',
      'Investment      | Vehicle                  | As of      | Cost       | Fair value | Limit',
      'Trial Oak Group | Sample Beach Co-Invest I | 2026-06-30 | 10,000,000 | 12,000,000 | 15%',
    );
    expect(sheetOf(held).kind).toBe('holding');
    const each = read(
      'Limits',
      'Investment      | Vehicle                  | Type    | Share | Limit',
      'Trial Oak Group | Sample Beach Co-Invest I | Company | 12%   | 15%',
      'Trial Elm Foods | Sample Beach Co-Invest I | Company | 9%    | 15%',
    );
    expect(sheetOf(each).kind).not.toBe('limit');
    expect(each.rows).toEqual([]);
  });
});
