import { describe, expect, it } from 'vitest';
import { codesOf, gridOf, readSheets, rowLines, sheetOf, skippedLines } from './fixtures.js';
import type { BookFileReading, BookGrid } from './reading.js';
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

  describe('of which one adds up or lists something else', () => {
    const HOLDINGS = [
      ['Company', 'Cost', 'Fair value'],
      ['Trial Cedar', '12500000', '18750000'],
      ['Trial Oak', '8000000', '9200000'],
      ['Trial Birch', '5250000', '4100000'],
      ['Trial Fern', '3000000', '3100000'],
      ['Total', '28750000', '35150000'],
    ];
    const TITLE = 'Sample Beach Co-Invest I at 9/30/2026 (USD)';
    /** The holdings with some rows beside them, behind a blank column or before one. */
    const beside = (
      rows: readonly (readonly string[])[],
      { from = 0, isLeft = false } = {},
    ): BookFileReading => {
      const wide = rows[0]?.length ?? 0;
      const count = Math.max(HOLDINGS.length, from + rows.length);
      const both = Array.from({ length: count }, (_, i) => {
        const own = HOLDINGS[i] ?? ['', '', ''];
        const other = rows[i - from] ?? Array.from({ length: wide }, () => '');
        return isLeft ? [...other, '', ...own] : [...own, '', ...other];
      });
      return readSheets(gridOf('Holdings', [[TITLE], ...both]));
    };
    /** What the holdings are read as: each company with its figures and all that is said of whose they are. */
    const holdings = (reading: BookFileReading): string[] =>
      reading.rows
        .filter(({ kind }) => kind === 'holding')
        .map(({ values: { company, vehicle, sector, currency, asOf, cost, value } }) =>
          [company, vehicle, sector ?? '-', currency, asOf, cost, value].join(' '),
        );
    const OWN = [
      'Trial Cedar Sample Beach Co-Invest I - USD 2026-09-30 12500000.00 18750000.00',
      'Trial Oak Sample Beach Co-Invest I - USD 2026-09-30 8000000.00 9200000.00',
      'Trial Birch Sample Beach Co-Invest I - USD 2026-09-30 5250000.00 4100000.00',
      'Trial Fern Sample Beach Co-Invest I - USD 2026-09-30 3000000.00 3100000.00',
    ];

    it.each<[string, string[][], { from?: number; isLeft?: boolean }?]>([
      [
        'sums by sector, with a total beside a company',
        [
          ['Sector', 'Fair value', '% of total'],
          ['Software', '22850000', '65%'],
          ['Industrials', '12300000', '35%'],
          ['Total', '35150000', '100%'],
        ],
      ],
      [
        'sums by sector on the left',
        [
          ['Sector', 'Fair value'],
          ['Software', '22850000'],
          ['Industrials', '12300000'],
          ['Total', '35150000'],
        ],
        { isLeft: true },
      ],
      [
        'as many sums as there are companies',
        [
          ['Sector', 'Fair value'],
          ['Software', '18750000'],
          ['Industrials', '9200000'],
          ['Healthcare', '4100000'],
          ['Consumer', '3100000'],
        ],
      ],
      [
        'values by vehicle',
        [
          ['Vehicle', 'NAV'],
          ['Sample Beach Co-Invest I', '35150000'],
          ['Sample Beach Co-Invest II', '9000000'],
          ['Total', '44150000'],
        ],
      ],
      [
        'exchange rates',
        [
          ['Currency', 'Rate to USD'],
          ['EUR', '1.10'],
          ['GBP', '1.25'],
        ],
      ],
      [
        'as many exchange rates as there are companies',
        [
          ['Currency', 'Rate to USD'],
          ['EUR', '1.10'],
          ['GBP', '1.25'],
          ['CAD', '0.72'],
          ['CHF', '1.16'],
        ],
      ],
      [
        'a calendar',
        [
          ['Date', 'Event'],
          ['2026-12-31', 'Year end'],
          ['2027-02-15', 'Reports due'],
        ],
      ],
      [
        'earlier values, more of them than there are companies',
        [
          ['Date', 'NAV'],
          ['2026-09-30', '35150000'],
          ['2026-06-30', '34000000'],
          ['2026-03-31', '33000000'],
          ['2025-12-31', '32000000'],
          ['2025-09-30', '31000000'],
          ['2025-06-30', '30000000'],
        ],
      ],
      [
        'headings of its own beside the first company',
        [
          ['By sector', ''],
          ['Sector', 'Cost'],
          ['Software', '20500000'],
          ['Industrials', '8250000'],
        ],
      ],
      [
        'two small tables under each other, the first of one sector',
        [
          ['Sector', 'Fair value'],
          ['Software', '35150000'],
          ['Total', '35150000'],
          ['', ''],
          ['Region', 'Fair value'],
          ['North America', '35150000'],
        ],
      ],
      [
        'costs by a word that is not known',
        [
          ['Bucket', 'Cost'],
          ['Large', '20500000'],
          ['Small', '8250000'],
          ['Total', '28750000'],
        ],
      ],
    ])('leaves %s out of the rows beside them', (_, rows, place) => {
      expect(holdings(beside(rows, place))).toEqual(OWN);
    });

    describe('with a wider table on the same sheet', () => {
      const SECTORS = [
        ['Sector', 'Fair value', '% of total'],
        ['Software', '22850000', '65%'],
        ['Industrials', '12300000', '35%'],
        ['Total', '35150000', '100%'],
      ];
      const both = HOLDINGS.map((row, i) => [...row, '', ...(SECTORS[i] ?? ['', '', ''])]);
      const FLOWS = [
        ['Date', 'Company', 'Type', 'Amount', 'Currency', 'Note'],
        ['2021-03-15', 'Trial Cedar', 'Capital call', '-12500000', 'USD', 'First close'],
        ['2022-06-30', 'Trial Oak', 'Capital call', '-8000000', 'USD', ''],
      ];
      const flows = (reading: BookFileReading): string[] =>
        reading.rows
          .filter(({ kind }) => kind === 'cash_flow')
          .map(({ values: { date, company, vehicle, amount } }) =>
            [date, company, vehicle, amount].join(' '),
          );
      const OF_FLOWS = [
        '2021-03-15 Trial Cedar Sample Beach Co-Invest I -12500000.00',
        '2022-06-30 Trial Oak Sample Beach Co-Invest I -8000000.00',
      ];

      it('is parted where the wider one stands under it', () => {
        const reading = readSheets(
          gridOf('Dashboard', [[TITLE], ...both, [''], ['Cash flows'], ...FLOWS]),
        );
        expect(holdings(reading)).toEqual(OWN);
        expect(flows(reading)).toEqual(OF_FLOWS);
        expect(reading.sheets.map(({ name }) => name)).toEqual([
          'Dashboard',
          'Dashboard, from column E',
          'Dashboard, from row 9',
        ]);
      });

      it('is parted where the wider one stands over it, with the title of the sheet and its own', () => {
        const reading = readSheets(
          gridOf('Dashboard', [
            ['Sample Beach Co-Invest I'],
            ...FLOWS,
            [''],
            ['Holdings at 9/30/2026 (USD)'],
            ...both,
          ]),
        );
        expect(flows(reading)).toEqual(OF_FLOWS);
        expect(holdings(reading)).toEqual(OWN);
        expect(reading.sheets.map(({ name }) => name)).toEqual([
          'Dashboard',
          'Dashboard, from row 6',
          'Dashboard, from column E, from row 6',
        ]);
        // Each row is said once, at its own place on the sheet.
        const lower = sheetOf(reading, 'Dashboard, from row 6');
        expect(lower.skipped.map(({ row }) => row)).toEqual([6, 12]);
      });
    });

    it('is told from what one table says of each company behind a blank column', () => {
      const sectors = beside([
        ['Sector', 'Ownership'],
        ['Software', '4.5%'],
        ['Industrials', '12%'],
        ['Software', '8%'],
        ['Healthcare', '20%'],
      ]);
      expect(sectors.sheets.map(({ name }) => name)).toEqual(['Holdings']);
      expect(sectors.rows.map(({ values: { sector } }) => sector)).toEqual([
        'sector.software',
        'sector.industrials',
        'sector.software',
        'sector.healthcare',
      ]);
      // Only what is sold has a day and proceeds, and those can well stand first.
      const sold = beside([
        ['Exit date', 'Proceeds'],
        ['2024-05-31', '20000000'],
        ['2025-02-28', '9000000'],
      ]);
      expect(sold.sheets.map(({ name }) => name)).toEqual(['Holdings']);
      expect(sold.rows.map(({ values: { exitDate } }) => exitDate ?? '-')).toEqual([
        '2024-05-31',
        '2025-02-28',
        '-',
        '-',
      ]);
    });
  });

  describe('that are one table with a blank column in it', () => {
    /** The rows of a sheet as they are read, each with the fields asked for. */
    const readAs = (grid: BookGrid, ...fields: string[]): { sheets: string[]; rows: string[] } => {
      const { sheets, rows } = readSheets(grid);
      return {
        sheets: sheets.map(({ name }) => name),
        rows: rows.map(({ values }) => fields.map((field) => values[field] ?? '-').join(' ')),
      };
    };

    it('keep the figures in a second currency with those in the first', () => {
      const grid = gridOf('Holdings', [
        ['Company', 'Cost (EUR)', 'Fair value (EUR)', '', 'Cost (USD)', 'Fair value (USD)'],
        ['Trial Cedar', '10000000', '15000000', '', '11000000', '16500000'],
        ['Trial Oak', '6000000', '7000000', '', '6600000', '7700000'],
        ['Total', '16000000', '22000000', '', '17600000', '24200000'],
      ]);
      const beside = readSheets({
        ...grid,
        rows: grid.rows.map((row) => row.filter((_, column) => column !== 3)),
      });
      const apart = readSheets(grid);
      expect(apart.sheets).toHaveLength(1);
      expect(apart.rows.map(({ values }) => values)).toEqual(
        beside.rows.map(({ values }) => values),
      );
    });

    it('keep a sector with its company where the last one has none', () => {
      const grid = gridOf('Holdings', [
        ['Company', 'Cost', 'Fair value', '', 'Sector', 'Ownership'],
        ['Trial Cedar', '10000000', '15000000', '', 'Software', '4.5%'],
        ['Trial Oak', '6000000', '7000000', '', 'Healthcare', '12%'],
        ['Trial Fern', '2000000', '2000000', '', '', '8%'],
      ]);
      expect(readAs(grid, 'company', 'sector', 'ownership')).toEqual({
        sheets: ['Holdings'],
        rows: [
          'Trial Cedar sector.software 0.045',
          'Trial Oak sector.healthcare 0.12',
          'Trial Fern - 0.08',
        ],
      });
    });

    it('keep a remark on the row of the total with those on the others', () => {
      const grid = gridOf('Holdings', [
        ['Company', 'Cost', 'Fair value', '', 'Comment', 'Ownership'],
        ['Trial Cedar', '10000000', '15000000', '', 'Second add-on closed', '4.5%'],
        ['Trial Oak', '6000000', '7000000', '', 'New head of sales', '12%'],
        ['Total', '16000000', '22000000', '', 'Agrees with the report', ''],
      ]);
      expect(readAs(grid, 'company', 'ownership')).toEqual({
        sheets: ['Holdings'],
        rows: ['Trial Cedar 0.045', 'Trial Oak 0.12'],
      });
    });

    it('keep the columns whose headings stand a row lower', () => {
      const grid = gridOf('Holdings', [
        ['Company', 'Cost', 'Fair value', '', 'Exit', ''],
        ['', '', '', '', 'Exit date', 'Proceeds'],
        ['Trial Cedar', '10000000', '0', '', '2024-05-31', '20000000'],
        ['Trial Oak', '6000000', '0', '', '2025-02-28', '9000000'],
      ]);
      const merged = ['A1:A2', 'B1:B2', 'C1:C2', 'E1:F1'];
      expect(readAs({ ...grid, merged }, 'company', 'exitDate')).toEqual({
        sheets: ['Holdings'],
        rows: ['Trial Cedar 2024-05-31', 'Trial Oak 2025-02-28'],
      });
    });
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
