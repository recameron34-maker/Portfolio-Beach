import { describe, expect, it } from 'vitest';
import { drawnSheet, readSheets, rowLines, saidLines, sheetOf } from './fixtures.js';
import type { BookFileReading, BookGrid, BookReadRow } from './reading.js';

/* What funds are worth, with who runs them beside it (decision 0041, D51). Every name is made up. */

const kindOf = (reading: BookFileReading, name: string): unknown => {
  const { kind, use } = sheetOf(reading, name);
  return use ? kind : null;
};
const rowsOf = (reading: BookFileReading, name: string): BookReadRow[] =>
  reading.rows.filter(({ sheet }) => sheet === name);
const COVER = drawnSheet(
  'Cover',
  `
Sample Harbour Primaries III
Values of the third quarter
`,
);
/** A sheet of values beside a cover that names the vehicle. */
const marks = (title: string, lines: string): BookGrid[] => [
  COVER,
  drawnSheet('Marks', `\n${title}${lines}`),
];

describe('a list of funds with what they are worth', () => {
  it('is one of values, whoever runs the funds', () => {
    const reading = readSheets(
      marks(
        'Values at 30-Sep-26, $m',
        `
Fund | Sponsor | FMV
Example Granite Growth IV | Example Granite Partners | 61.2
Sample Meridian Buyout Fund VI | Sample Meridian Capital | 38.4
`,
      ),
    );
    expect(kindOf(reading, 'Marks')).toBe('mark');
    expect(rowsOf(reading, 'Marks').map(({ values }) => values)).toEqual([
      {
        fund: 'Example Granite Growth IV',
        value: '61200000.00',
        asOf: '2026-09-30',
        vehicle: 'Sample Harbour Primaries III',
        currency: 'USD',
      },
      {
        fund: 'Sample Meridian Buyout Fund VI',
        value: '38400000.00',
        asOf: '2026-09-30',
        vehicle: 'Sample Harbour Primaries III',
        currency: 'USD',
      },
    ]);
  });

  it('is one of values with the year they began, or with nothing but the names', () => {
    for (const lines of [
      `
Fund | Vintage | NAV
Example Granite Growth IV | 2020 | 61.2
Sample Meridian Buyout Fund VI | 2021 | 38.4
`,
      `
Fund | Fair value
Example Granite Growth IV | 61.2
Sample Meridian Buyout Fund VI | 38.4
`,
    ]) {
      const reading = readSheets(marks('Values at 30-Sep-26, $m', lines));
      expect(kindOf(reading, 'Marks')).toBe('mark');
      expect(rowsOf(reading, 'Marks').map(({ values }) => values.value)).toEqual([
        '61200000.00',
        '38400000.00',
      ]);
    }
  });

  it('is of no vehicle where its title speaks of several and the cover names one', () => {
    const reading = readSheets(
      marks(
        'Funds held by our other vehicles, 30 September 2026, $m',
        `
Fund | NAV
Mock Summit Fund II | 12.4
Demo Lakeshore Fund IV | 9.9
`,
      ),
    );
    expect(kindOf(reading, 'Marks')).toBe('mark');
    const rows = rowsOf(reading, 'Marks');
    expect(rows.map(({ values }) => values.vehicle)).toEqual([undefined, undefined]);
    expect(rows.map(({ values }) => values.fund)).toEqual([
      'Mock Summit Fund II',
      'Demo Lakeshore Fund IV',
    ]);
  });
});

describe('a list of the funds there are', () => {
  it.each([
    [
      'with what they mean to raise',
      `
Fund | Manager | Strategy | Vintage | Target size ($m)
Example Granite Growth IV | Example Granite Partners | Growth | 2020 | 610
Sample Meridian Buyout Fund VI | Sample Meridian Capital | Buyout | 2021 | 380
`,
    ],
    [
      'with their size',
      `
Fund | Manager | Fund size
Example Granite Growth IV | Example Granite Partners | $610m
Sample Meridian Buyout Fund VI | Sample Meridian Capital | $380m
`,
    ],
    [
      'with their target and what they are worth',
      `
Fund | Manager | Target | NAV
Example Granite Growth IV | Example Granite Partners | $610m | $61.2m
Sample Meridian Buyout Fund VI | Sample Meridian Capital | $380m | $38.4m
`,
    ],
    [
      'with all that is known of each',
      `
Fund | Manager | Strategy | Vintage | NAV
Example Granite Growth IV | Example Granite Partners | Growth | 2020 | 61.2
Sample Meridian Buyout Fund VI | Sample Meridian Capital | Buyout | 2021 | 38.4
`,
    ],
  ])('stays one of funds: %s', (_, lines) => {
    expect(kindOf(readSheets([drawnSheet('Funds', lines)]), 'Funds')).toBe('fund');
  });

  it('is no list of values where the funds are our own vehicles', () => {
    const reading = readSheets([
      drawnSheet(
        'Vehicles',
        `
Our vehicles, 30 September 2026 ($m)
Fund | Vintage | NAV
Sample Harbor Fund of Funds V | 2020 | 610
Sample Beach Co-Invest II, L.P. | 2021 | 380
`,
      ),
    ]);
    expect(kindOf(reading, 'Vehicles')).not.toBe('mark');
    expect(rowLines(reading, 'Vehicles').join(' ')).not.toContain('610000000');
  });
});

describe('the years of one account', () => {
  const HISTORY = `
Example Granite Growth IV: our account since the start
held by Sample Harbour Primaries III, commitment $50.0m
Year end | Called | Distributed | Net cash | NAV | TVPI
2020-12-31 | 6.2 | 0.0 | (6.2) | 5.6 | 0.90x
2021-12-31 | 19.8 | 0.0 | (19.8) | 20.3 | 1.03x
2022-12-31 | 31.5 | 1.9 | (29.6) | 34.2 | 1.15x
Called and distributed are to date; all amounts in $m.
`;
  it('are accounts at the end of each year', () => {
    const reading = readSheets([drawnSheet('History', HISTORY)]);
    expect(kindOf(reading, 'History')).toBe('statement');
    expect(
      rowsOf(reading, 'History').map(({ values: { asOf, paidIn, distributions, value } }) => [
        asOf,
        paidIn,
        distributions,
        value,
      ]),
    ).toEqual([
      ['2020-12-31', '6200000.00', '0.00', '5600000.00'],
      ['2021-12-31', '19800000.00', '0.00', '20300000.00'],
      ['2022-12-31', '31500000.00', '1900000.00', '34200000.00'],
    ]);
  });

  it('stay values of a company, and its results, where the rows are those', () => {
    const values = readSheets([
      drawnSheet(
        'History',
        `
Trial Juniper Robotics, Sample Beach Co-Invest II ($m)
Year end | Value
2020-12-31 | 6.2
2021-12-31 | 13.6
`,
      ),
    ]);
    expect(kindOf(values, 'History')).toBe('mark');
    const results = readSheets([
      drawnSheet(
        'History',
        `
Trial Juniper Robotics ($m)
Year end | Revenue | EBITDA | Net debt
2020-12-31 | 60.2 | 12.2 | 40.2
2021-12-31 | 63.6 | 13.6 | 43.6
`,
      ),
    ]);
    expect(kindOf(results, 'History')).toBe('quarter');
  });

  it('are no records of a vehicle of ours, and that is said', () => {
    const reading = readSheets([
      drawnSheet(
        'History',
        `
Sample Harbour Primaries III ($m)
Year end | Called | Distributed | NAV
2020-12-31 | 6.2 | 0.0 | 5.6
2021-12-31 | 19.8 | 0.0 | 20.3
`,
      ),
    ]);
    expect(kindOf(reading, 'History')).toBeNull();
    expect(saidLines(sheetOf(reading, 'History')).join(' ')).toContain(
      'It gives the figures of Sample Harbour Primaries III as a whole',
    );
  });
});
