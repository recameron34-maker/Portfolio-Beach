import { describe, expect, it } from 'vitest';
import { codesOf, drawnSheet, readSheets, rowLines, saidLines, sheetOf } from './fixtures.js';
import { whichFigures } from './which-figures.js';

/*
 * Words over the columns or before the rows that say which figures of one investment they are
 * (decision 0041, D51): "Actual | Budget | Variance | Prior year", "Downside | Base | Upside",
 * "QTD | YTD | Since inception", "Common | Series A Preferred". Each was taken for the name of an
 * investment: the results of one company went on record as four companies, and a page of cases was
 * refused with the advice to turn it, which made companies of the cases.
 */

const TITLE = 'Trial Cedar Labs - Q3 2026 results, $m, last twelve months to 30 September 2026';
const READ =
  'revenueLtm 96400000.00 {0}, ebitdaLtm 11300000.00 {1}, netDebt -14800000.00 {2}, cash 22300000.00 {3}, periodEnd 2026-09-30, company Trial Cedar Labs, currency USD';
const at = (...cells: readonly string[]): string =>
  cells.reduce((text, cell, i) => text.replace(`{${String(i)}}`, cell), READ);

describe('which figures some words say they are', () => {
  it.each([
    ['Actual', 'actual'],
    ['Variance', 'difference'],
    ['Var. vs budget (%)', 'difference'],
    ['vs last year', 'difference'],
    ['Prior year', 'earlier'],
    ['PY', 'earlier'],
    ['Last quarter', 'earlier'],
    ['This year', 'now'],
    ['Current', 'now'],
    ['Current quarter', 'now'],
    ['Budget', 'case'],
    ['Base', 'case'],
    ['Upside', 'case'],
    ['Management case', 'case'],
    ['QTD', 'period'],
    ['Since inception', 'period'],
    ['Common', 'class'],
    ['Series A Preferred', 'class'],
    ['Class B', 'class'],
  ])('is known of "%s": %s', (text, which) => {
    expect(whichFigures(text)).toBe(which);
  });

  it.each([
    'Trial Cedar Holdings',
    'Common Ground Software',
    'Preferred Dental',
    'Upside Foods',
    'Baseline',
    'Example Growth',
    'Growth',
    'Alpha',
    'A',
    'Series',
    'Last',
    'Trial Series A Holdings',
    'Base Camp Outdoor',
    'Total',
    'Sample Beach Co-Invest I',
    '',
  ])('is not known of "%s", which can be a name', (text) => {
    expect(whichFigures(text)).toBeNull();
  });
});

describe('the results of one company', () => {
  it('are one row where its cases stand before the rows', () => {
    const reading = readSheets([
      drawnSheet(
        'Board pack',
        `
        ${TITLE}

                   | Revenue | EBITDA | Net debt | Cash  | Headcount
        Actual     | 96.4    | 11.3   | (14.8)   | 22.3  | 412
        Budget     | 101.0   | 13.5   | (17.0)   | 24.5  | 425
        Variance   | (4.6)   | (2.2)  | 2.2      | (2.2) | (13)
        Prior year | 78.2    | 6.1    | (31.5)   | 39.0  | 355
        `,
      ),
    ]);
    expect(rowLines(reading)).toEqual([`4 quarter: ${at('B4', 'C4', 'D4', 'E4')}`]);
    const why = new Map(sheetOf(reading).skipped.map(({ row, reason }) => [row, reason]));
    expect(why.get(5)).toBe(
      'Column A says "Budget", and what is planned or expected is not on record.',
    );
    expect(why.get(6)).toBe('It is worked out from other rows.');
    expect(why.get(7)).toBe(
      'Column A says "Prior year", and nothing says which day its figures are of.',
    );
  });

  it('are one row where its cases stand over the columns', () => {
    const reading = readSheets([
      drawnSheet(
        'Board pack',
        `
        ${TITLE}

                 | Actual | Budget | Variance | Prior year
        Revenue  | 96.4   | 101.0  | (4.6)    | 78.2
        EBITDA   | 11.3   | 13.5   | (2.2)    | 6.1
        Net debt | (14.8) | (17.0) | 2.2      | (31.5)
        Cash     | 22.3   | 24.5   | (2.2)    | 39.0
        `,
      ),
    ]);
    expect(rowLines(reading)).toEqual([`4 quarter: ${at('B4', 'B5', 'B6', 'B7')}`]);
    const said = saidLines(sheetOf(reading)).join('\n');
    expect(said).toContain('Column C, "Budget", is not read: it is a forecast');
    expect(said).toContain('Column D, "Variance", is not read: it is a change');
    expect(said).toContain('Column E, "Prior year", is not read: it is of an earlier date.');
  });

  it.each([
    ['Last year | This year | Change', '78.2 | 96.4 | 18.2', 'C3'],
    ['Plan | Actual | Difference', '101.0 | 96.4 | (4.6)', 'C3'],
    ['Actual | vs budget | vs last year', '96.4 | (4.6) | 18.2', 'B3'],
    ['Actual | PY | Var %', '96.4 | 78.2 | 23.3%', 'B3'],
    ['Current | Prior | Growth %', '96.4 | 78.2 | 23.3%', 'B3'],
  ])('are those of the day under "%s"', (headings, revenue, cell) => {
    const reading = readSheets([
      drawnSheet(
        'Results',
        `
        Trial Cedar Labs, twelve months to 30 September 2026, $m
                 | ${headings}
        Revenue  | ${revenue}
        Net debt | 14.0 | 14.0 | 14.0
        `,
      ),
    ]);
    expect(rowLines(reading)).toEqual([
      expect.stringContaining(`3 quarter: revenueLtm 96400000.00 ${cell}, netDebt 14000000.00`),
    ]);
    expect(rowLines(reading)[0]).toContain('company Trial Cedar Labs, currency USD');
  });

  it.each(['Year', 'Period shown', 'Scenario', ''])(
    'are not doubled by a row of last year in a list of companies, under "%s"',
    (heading) => {
      const reading = readSheets([
        drawnSheet(
          'Results',
          `
          Results, twelve months to 30 September 2026, $m
          Company            | ${heading} | Revenue | EBITDA
          Trial Cedar Labs   | This year  | 96.4    | 11.3
          Trial Cedar Labs   | Last year  | 78.2    | 6.1
          Trial Birch Dental | This year  | 50.0    | 8.0
          Trial Birch Dental | Last year  | 44.0    | 7.1
          `,
        ),
      ]);
      expect(rowLines(reading)).toEqual([
        expect.stringContaining('company Trial Cedar Labs A3, revenueLtm 96400000.00'),
        expect.stringContaining('company Trial Birch Dental A5, revenueLtm 50000000.00'),
      ]);
    },
  );
});

describe('what stands side by side and is no investment', () => {
  it('is said of the cases of a deal, with where the base case goes', () => {
    const reading = readSheets([
      drawnSheet(
        'Returns',
        `
        Trial Birch Holdings - returns by case

                              | Downside   | Base       | Upside
        Exit date             | 2031-12-31 | 2030-12-31 | 2029-12-31
        EBITDA at exit ($m)   | 61.0       | 88.5       | 95.2
        Net debt at exit ($m) | 150.0      | 81.0       | 70.0
        Gross MOIC            | 1.2x       | 2.4x       | 3.1x
        `,
      ),
    ]);
    expect(rowLines(reading)).toEqual([]);
    expect(saidLines(sheetOf(reading))).toEqual([
      'warning: It has a column for each case (B "Downside", C "Base" and D "Upside") and none for an investment, so nothing on it is read. The portal keeps the base case of an investment: add it on a list with a row for each, under "Company", "Case date" and the figures.',
    ]);
  });

  it.each([
    {
      of: 'what each would get',
      rows: `
        Exit proceeds | 1,000,000 | 2,000,000          | 3,000,000
        Multiple      | 1.2x      | 1.4x               | 1.5x`,
    },
    {
      of: 'their value and their share of the whole',
      rows: `
        Fully diluted % | 40.0%     | 35.0%              | 25.0%
        Value           | 1,000,000 | 2,000,000          | 3,000,000`,
    },
  ])('is said of the classes of a company with $of, and what is kept of a class', ({ rows }) => {
    const reading = readSheets([
      drawnSheet(
        'Classes',
        `
        Trial Cedar Labs - share classes

                      | Common    | Series A Preferred | Series B Preferred${rows}
        `,
      ),
    ]);
    expect(rowLines(reading)).toEqual([]);
    expect(saidLines(sheetOf(reading))).toEqual([
      'warning: It has a column for each class (B "Common", C "Series A Preferred" and D "Series B Preferred"), and nothing on it is read. The portal keeps the type, the shares, the price and the cost of each class: add those on a list with a row for each, under "Company", "Class" and the figures.',
    ]);
  });

  it('takes the list that is asked for of the classes of a company', () => {
    const reading = readSheets([
      drawnSheet(
        'Classes',
        `
        Company          | Class              | Type      | Shares outstanding | Issue price | Our cost
        Trial Cedar Labs | Common             | Common    | 12,400,000         | n/a         | -
        Trial Cedar Labs | Series A Preferred | Preferred | 3,100,000          | $2.50       | -
        Trial Cedar Labs | Series B Preferred | Preferred | 4,250,000          | $6.40       | $7.5m
        `,
      ),
    ]);
    expect(sheetOf(reading)).toMatchObject({ kind: 'security', use: true });
    expect(rowLines(reading)).toHaveLength(3);
  });

  it('is said of the fees of a fund by period', () => {
    const reading = readSheets([
      drawnSheet(
        'Fee template',
        `
        Example Ridgeline Fund VII, L.P.
        Fees and expenses, period ending 30-Sep-26 (USD)
        Investor: Sample Beach Fund of Funds V

                                                 | QTD      | YTD      | Since inception
        Management fees, gross of offsets        | 105,000  | 315,000  | 1,470,000
        Management fee offsets                   | (12,000) | (31,000) | (118,000)
        Management fees, net                     | 93,000   | 284,000  | 1,352,000
        Accrued incentive allocation, end period | 640,000  | 640,000  | 640,000
        `,
      ),
    ]);
    expect(rowLines(reading)).toEqual([]);
    expect(codesOf(reading)).not.toContain('on_its_side');
    expect(saidLines(sheetOf(reading)).join('\n')).not.toContain('Transpose');
  });

  it('is no two sources of the same figures set against each other', () => {
    const reading = readSheets([
      drawnSheet(
        'Checks',
        `
        Check of the pack against the ledger, 30 September 2026
        Check              | Pack       | Ledger     | Difference | OK?
        NAV                | 41,300,000 | 41,300,000 | 0          | Yes
        Cost               | 25,000,000 | 25,000,000 | 0          | Yes
        Unfunded           | 9,000,000  | 9,250,000  | (250,000)  | No
        `,
      ),
    ]);
    expect(rowLines(reading)).toEqual([]);
  });
});

describe('one figure from two sources', () => {
  it.each([
    ['Our book', 'Administrator'],
    ['Per our books', 'Per GP statement'],
  ])('is left out with a word on what to keep: %s, %s', (ours, theirs) => {
    const reading = readSheets([
      drawnSheet(
        'Rec',
        `
        NAV reconciliation, 30 September 2026 (USD)
        Fund | ${ours} | ${theirs} | Difference
        Example Ridgeline Fund VII | 17,800,000 | 17,800,000 | 0
        Mock Alder Growth III | 9,900,000 | 9,100,000 | 800,000
        Total | 27,700,000 | 26,900,000 | 800,000
        `,
      ),
    ]);
    expect(rowLines(reading)).toEqual([]);
    expect(saidLines(sheetOf(reading))).toEqual([
      `warning: It gives one figure from two sources (B "${ours}" and C "${theirs}"), and nothing says which of them to keep, so nothing on it is read. Leave only the column to keep, under a heading that says what it is, such as "NAV", and load the file again.`,
    ]);
  });
});

describe('names that hold such words, and tables that stay as they were', () => {
  it.each([
    [['Common Ground Software', 'Preferred Dental', 'Upside Foods']],
    [['Alpha', 'Beta', 'Delta']],
    [['Base Camp Outdoor', 'Current Energy', 'Series Four Media']],
  ])('are companies: %s', (names) => {
    const reading = readSheets([
      drawnSheet(
        'Results',
        `
        Results, twelve months to 30 September 2026, $m
        Company | Revenue | EBITDA
        ${names[0] ?? ''} | 96.4 | 11.3
        ${names[1] ?? ''} | 50.0 | 8.0
        ${names[2] ?? ''} | 40.0 | 6.0
        `,
      ),
    ]);
    expect(rowLines(reading)).toEqual(
      names.map((name) => expect.stringContaining(`company ${name} A`) as string),
    );
  });

  it('are the classes of a company in the column that names them', () => {
    const reading = readSheets([
      drawnSheet(
        'Securities',
        `
        Trial Cedar Labs
        Class              | Type      | Issue price | Shares outstanding | Our cost
        Common             | Common    | 1.00        | 12,400,000         | 0
        Series A Preferred | Preferred | 2.50        | 3,100,000          | 2,000,000
        `,
      ),
    ]);
    expect(sheetOf(reading)).toMatchObject({ kind: 'security', use: true });
    expect(rowLines(reading)).toHaveLength(2);
  });

  it('are the periods of an account, read as before', () => {
    const reading = readSheets([
      drawnSheet(
        'PCAP',
        `
        Example Growth Partners III, L.P.
        Capital account of Sample Beach Fund of Funds V, 30 September 2026 (USD)
                        | QTD        | YTD        | ITD
        Opening balance | 16,900,000 | 15,000,000 | 0
        Contributions   | 800,000    | 2,000,000  | 16,000,000
        Distributions   | (250,000)  | (400,000)  | (1,400,000)
        Closing balance | 17,800,000 | 17,800,000 | 17,800,000
        `,
      ),
    ]);
    expect(rowLines(reading)).toEqual([
      expect.stringContaining('contributionsInPeriod 800000.00 B5, paidIn 16000000.00 D5'),
    ]);
  });

  it('are cases of a base case, one row for each', () => {
    const reading = readSheets([
      drawnSheet(
        'Base cases',
        `
        Company              | Case date  | Case     | Planned exit | Exit multiple | Gross MOIC | Gross IRR
        Trial Birch Holdings | 2026-05-01 | Base     | 2030-12-31   | 10.0x         | 2.4x       | 24.5%
        Trial Birch Holdings | 2026-05-01 | Downside | 2031-12-31   | 8.0x          | 1.2x       | 3.7%
        `,
      ),
    ]);
    expect(rowLines(reading)).toHaveLength(1);
    expect(sheetOf(reading).kind).toBe('base_case');
  });

  it('are two quarters over the headings of a list of companies, and this one is read', () => {
    const reading = readSheets([
      drawnSheet(
        'Figures',
        `
        Company figures, last twelve months to 30 September 2026 ($m)
                           | Last quarter |        |          | This quarter |        |
        Company            | Revenue      | EBITDA | Net debt | Revenue      | EBITDA | Net debt
        Trial Cedar Labs   | 93.0         | 10.8   | 40.0     | 96.4         | 11.3   | 38.0
        Trial Birch Dental | 48.0         | 7.7    | 20.0     | 50.0         | 8.0    | 19.5
        `,
      ),
    ]);
    expect(rowLines(reading)).toEqual([
      expect.stringContaining('company Trial Cedar Labs A4, revenueLtm 96400000.00 E4'),
      expect.stringContaining('company Trial Birch Dental A5, revenueLtm 50000000.00 E5'),
    ]);
  });

  it('are the cases of several companies, which are not called one', () => {
    const reading = readSheets([
      drawnSheet(
        'Budget',
        `
        Actual against budget, last twelve months to 30-Sep-26 ($m)
                           | Revenue |        |      | EBITDA |        |
        Company            | Actual  | Budget | Var. | Actual | Budget | Var.
        Trial Cedar Labs   | 96.4    | 101.0  | -4.6 | 11.3   | 13.5   | -2.2
        Trial Birch Dental | 50.0    | 49.0   | 1.0  | 8.0    | 7.5    | 0.5
        `,
      ),
    ]);
    expect(saidLines(sheetOf(reading)).join('\n')).not.toContain('one investment');
  });

  it.each([
    [
      'Type | Date | Fund | Actual | Forecast',
      '2026-03-31 | Example Growth Partners III |',
      '2026-06-30 | Demo Summit Buyout V |',
    ],
    ['Type | Date | Actual | Budget', '2026-03-31 |', '2026-06-30 |'],
    ['Type | Fund | Actual | Budget', 'Example Growth Partners III |', 'Demo Summit Buyout V |'],
  ])('are what a ledger was expected to come to, a line for each payment: %s', (over, one, two) => {
    const reading = readSheets(
      drawnSheet(
        'Ledger',
        `
        ${over}
        Management fee | ${one} 125,000 | 125,000
        Capital call | ${one} 2,500,000 | 2,400,000
        Distribution | ${two} 900,000 | 1,000,000
        `,
      ),
    );
    expect(sheetOf(reading).use).toBe(false);
    expect(saidLines(sheetOf(reading)).join(' ')).not.toContain('figures of one investment');
  });

  it('are two dates and their change, each date read', () => {
    const reading = readSheets([
      drawnSheet(
        'Values',
        `
        Fund                       | 30-Jun-26  | 30-Sep-26  | Change
        Example Growth Partners IV | 26,064,000 | 27,110,000 | 1,046,000
        Example Ridgeline Fund VI  | 15,480,000 | 15,796,000 | 316,000
        `,
      ),
    ]);
    expect(rowLines(reading)).toHaveLength(4);
  });

  it.each(['holding', 'statement', 'security'] as const)(
    'are no names of rows where a person says that the sheet holds a %s',
    (kind) => {
      const lines = `
        Trial Cedar Holdings, 30 September 2026

                   | Common    | Preferred
        Cost       | 5,000,000 | 20,000,000
        Fair value | 8,000,000 | 33,300,000
      `;
      const said = [{ sheet: 'Position', use: true, kind }];
      const reading = readSheets(drawnSheet('Position', lines), said);
      expect(rowLines(reading)).toEqual([]);
      expect(codesOf(reading)).toContain('on_its_side');
    },
  );

  it('are read as names when a person says that they are', () => {
    const reading = readSheets(
      [
        drawnSheet(
          'Results',
          `
          Results, twelve months to 30 September 2026, $m
          Company  | Revenue | EBITDA
          Upside   | 96.4    | 11.3
          Base     | 50.0    | 8.0
          Downside | 40.0    | 6.0
          `,
        ),
      ],
      [{ sheet: 'Results', use: true, kind: 'quarter', columns: { A: 'company' } }],
    );
    expect(rowLines(reading)).toHaveLength(3);
  });
});
