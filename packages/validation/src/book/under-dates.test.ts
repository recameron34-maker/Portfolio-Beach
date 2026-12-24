import type { BookSheetChoice } from '@pb/contracts';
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

/*
 * A date over every column says when the figures are, and nothing of what they are or of whom. A
 * table that has nobody's name took the title's or the file's for all its rows, so that the value
 * of each sector was three values of a company called "Development".
 */

const DATES = 'Dec-25 | Mar-26 | Jun-26';
const drawn = (name: string, ...lines: string[]): ReturnType<typeof drawnSheet> =>
  drawnSheet(name, `\n${lines.join('\n')}\n`);
const read = (
  tab: string,
  lines: readonly string[],
  fileName = 'Development Q3 2026.xlsx',
  choices: BookSheetChoice[] = [],
): ReturnType<typeof readSheets> => readSheets(drawn(tab, ...lines), choices, fileName);

const addedUp = (by: string): string =>
  `note: It adds the figures up by ${by}, without a line for each investment, so there is nothing to record from it.`;
const OF_VEHICLES =
  'warning: It gives the figures of each vehicle as a whole, and the record has them for each investment, so nothing on it is read. If they are of one company or one fund, say what the rows are to have them read.';
const OF_CLIENTS =
  'warning: Its rows are clients. The portal records what a client committed to a vehicle, from a list with a row for each, and no other figure of a client, so nothing on it is read.';

describe('sums under dates', () => {
  it('records nothing from the tabs of a file of charts', () => {
    const reading = readSheets(
      [
        drawn(
          'By vehicle',
          'NAV by vehicle ($m)',
          'Vehicle | Q4-25 | Q1-26 | Q2-26',
          'Sample Beach Co-Invest I | 94.6 | 95.0 | 95.5',
          'Sample Beach Co-Invest II | 204.1 | 208.0 | 211.0',
        ),
        drawn(
          'By sector',
          'Fair value by sector ($m)',
          'Sector | Q4-25 | Q1-26 | Q2-26',
          'Software | 58.3 | 60.1 | 61.0',
          'Healthcare | 101.2 | 103.0 | 104.4',
          'Total | 159.5 | 163.1 | 165.4',
        ),
        drawn(
          'By sponsor',
          'Fair value by sponsor ($m)',
          'Sponsor | Q4-25 | Q1-26 | Q2-26',
          'Example Growth Partners | 58.3 | 60.1 | 61.0',
          'Example Ridge Capital | 101.2 | 103.0 | 104.4',
        ),
      ],
      [],
      'Development Q3 2026.xlsx',
    );
    expect(rowLines(reading)).toEqual([]);
    expect(reading.sheets.map(({ use, kind, confidence }) => [use, kind, confidence])).toEqual([
      [false, null, 'sure'],
      [false, null, 'sure'],
      [false, null, 'sure'],
    ]);
    expect(reading.sheets.flatMap((sheet) => saidLines(sheet))).toEqual([
      OF_VEHICLES,
      addedUp('sector at each date'),
      addedUp('sponsor at each date'),
    ]);
  });

  it.each([
    [
      'sector at each date',
      `Industry | ${DATES}`,
      'Software | 1.1 | 1.2 | 1.3',
      'Healthcare | 2.1 | 2.2 | 2.3',
    ],
    ['region', ` | ${DATES}`, 'North America | 1.1 | 1.2 | 1.3', 'Europe | 2.1 | 2.2 | 2.3'],
    [
      'region',
      ` | ${DATES}`,
      'Germany | 1.1 | 1.2 | 1.3',
      'United States | 2.1 | 2.2 | 2.3',
      'France | 3.1 | 3.2 | 3.3',
    ],
    ['asset class', `Asset class | ${DATES}`, 'Buyout | 1.1 | 1.2 | 1.3', 'Growth | 2 | 2 | 2'],
    ['vintage', `Vintage | ${DATES}`, '2019 | 1.1 | 1.2 | 1.3', '2020 | 2.1 | 2.2 | 2.3'],
    ['status', `Status | ${DATES}`, 'Active | 1.1 | 1.2 | 1.3', 'Realized | 2.1 | 2.2 | 2.3'],
    [
      'sector at each date',
      `Sector | ${DATES}`,
      'Hotels | 1.1 | 1.2 | 1.3',
      'Stores | 2.1 | 2.2 | 2.3',
    ],
    ['size', `Size band | ${DATES}`, 'Below 250m | 1.1 | 1.2 | 1.3', '250m and over | 2 | 2 | 2'],
    ['account', `Account | Bank | ${DATES}`, 'Operating | Sample National Bank | 1 | 2 | 3'],
    [
      'person',
      `Person | ${DATES}`,
      'Avery Sample | 1,100 | 1,200 | 1,300',
      'Jordan Example | 2,100 | 2,200 | 2,300',
    ],
    [
      'sponsor and sector',
      `Sponsor | Sector | ${DATES}`,
      'Example Growth Partners | Software | 1.1 | 1.2 | 1.3',
      'Example Ridge Capital | Healthcare | 2.1 | 2.2 | 2.3',
    ],
  ])('says what the figures are added up by: %s', (by, ...lines) => {
    const reading = read('Fair value', lines);
    expect(rowLines(reading)).toEqual([]);
    expect(saidLines(sheetOf(reading))).toEqual([addedUp(by)]);
  });

  it('knows our own vehicles under the heading "Fund"', () => {
    const lines = [
      `Fund | ${DATES}`,
      'Sample Beach Co-Invest I | 1.1 | 1.2 | 1.3',
      'Sample Beach Co-Invest II, L.P. | 2.1 | 2.2 | 2.3',
    ];
    const reading = read('NAV', lines);
    expect(rowLines(reading)).toEqual([]);
    expect(saidLines(sheetOf(reading))).toEqual([OF_VEHICLES]);
  });

  it.each([
    ['NAV by client', 'Sample Harbor Fund of Funds IV: NAV by client ($m)', DATES],
    [
      'Closings',
      'Sample Harbor Fund of Funds V: commitments by closing ($m)',
      'First close Mar-25 | Second close Sep-25 | Final close Jan-26',
    ],
  ])('keeps no figure of a client but what it committed: %s', (tab, title, dates) => {
    const reading = read(tab, [
      title,
      `Client | ${dates}`,
      'Sample Teachers Pension Plan | 66.6 | 66.9 | 67.4',
      'Trial County Retirement System | 50.0 | 50.2 | 50.5',
    ]);
    expect(rowLines(reading)).toEqual([]);
    expect(saidLines(sheetOf(reading))).toEqual([OF_CLIENTS]);
  });

  it('says of a company split by region that it is kept as a whole', () => {
    const reading = read('Revenue split', [
      'Sample Clinic Software - revenue by region ($m)',
      ' | FY23 | FY24 | FY25',
      'North America | 71.0 | 79.5 | 88.0',
      'Europe | 31.2 | 38.8 | 46.0',
    ]);
    expect(rowLines(reading)).toEqual([]);
    expect(saidLines(sheetOf(reading))).toEqual([
      'note: It splits the figures by region, and the record keeps them for Sample Clinic Software as a whole, so there is nothing to record from it.',
    ]);
  });

  it('takes no company from exchange rates by day', () => {
    const reading = read('Limits', [
      'Tested on cost',
      `Currency | ${DATES}`,
      'EUR | 1.081 | 1.092 | 1.103',
      'GBP | 1.281 | 1.292 | 1.303',
    ]);
    expect(rowLines(reading)).toEqual([]);
    expect(saidLines(sheetOf(reading))).toEqual([
      'note: It has a row for each currency and none for an investment, so there is nothing to record from it.',
    ]);
  });

  it('knows cash flows added up by type and year', () => {
    const reading = read('Sheet4', [
      'Name | 2022 | 2023 | 2024',
      'Trial Cedar Holdings | -18.7 | 0.9 | 3.4',
      'Capital call | -18.7 |  | ',
      'Dividend |  | 0.9 | ',
      'Return of capital |  |  | 3.4',
    ]);
    expect(rowLines(reading)).toEqual([]);
    expect(saidLines(sheetOf(reading))).toEqual([
      'warning: It adds cash flows up by period, and is not read: a cash flow is recorded on the day it was paid. Add the list with a date on each line.',
    ]);
  });
});

describe('figures under dates that no record keeps', () => {
  it.each([
    ['Headcount', 'Employees at quarter end', 'the number of employees, as the title in A1 says'],
    ['Capex', 'Capital expenditure ($m)', 'the capital expenditure, as the title in A1 says'],
    ['Q2', 'ARR by company, $m', 'the recurring revenue, as the title in A1 says'],
    ['NAV', 'NAV per share', 'an amount for each share, as the title in A1 says'],
    ['Headcount', 'Our companies', 'the number of employees, as the name of the sheet says'],
  ])('says which one it is: tab "%s", title "%s"', (tab, title, what) => {
    const reading = read(tab, [
      title,
      `Company | ${DATES}`,
      'Sample Alder Software | 501 | 510 | 520',
      'Sample Birch Dental | 801 | 810 | 820',
    ]);
    expect(rowLines(reading)).toEqual([]);
    expect(sheetOf(reading)).toMatchObject({ use: false, kind: null, confidence: 'sure' });
    expect(saidLines(sheetOf(reading))).toEqual([
      `note: It gives a figure for each date that is not recorded: ${what}.`,
    ]);
  });

  it('says of ownership what is true of it', () => {
    const reading = read('Ownership', [
      `Company | ${DATES}`,
      'Sample Alder Software | 12.5% | 12.5% | 12.1%',
    ]);
    expect(saidLines(sheetOf(reading))).toEqual([
      'note: It gives a figure for each date that is not recorded: the ownership is recorded with the cost and the value of an investment, and here it stands alone.',
    ]);
  });

  it('names no company "ARR" from the key figures of one', () => {
    const reading = read(
      'KPIs',
      [
        'Sample Alder Software: operating KPIs',
        ` | ${DATES}`,
        'ARR ($m) | 58.3 | 60.1 | 61.0',
        'Net revenue retention | 1.07 | 1.08 | 1.09',
        'Monthly churn | 0.7% | 0.8% | 0.7%',
        'Customers | 1010 | 1030 | 1044',
        'Revenue, month ($m) | 5.3 | 5.1 | 5.0',
      ],
      'Alder operating KPIs.xlsx',
    );
    expect(rowLines(reading)).toEqual([]);
    expect(saidLines(sheetOf(reading))).toEqual([
      'note: Its rows are figures that are not recorded, such as "ARR ($m)", "Net revenue retention" and "Monthly churn", so there is nothing to record from it.',
    ]);
  });

  it('reads the name of a figure in a column of its own', () => {
    const reading = read('Key figures', [
      'Key operating figure by company',
      `Company | Key figure | Unit | ${DATES}`,
      'Sample Alder Software | ARR | $m | 186.9 | 191.2 | 195.0',
      'Sample Birch Dental | Practices | # | 130 | 133 | 136',
      'Mock Larch Aerospace | Order backlog | $m | 330 | 336 | 341',
    ]);
    expect(rowLines(reading)).toEqual([]);
    expect(saidLines(sheetOf(reading))).toEqual([
      'note: Its rows are figures that are not recorded, such as "ARR", "Practices" and "Order backlog", so there is nothing to record from it.',
    ]);
  });

  it('reads the one figure among them that a record keeps', () => {
    const reading = read('KPIs', [
      'Sample Clinic Software - KPIs, USD m unless stated',
      ' | Dec-25 | Mar-26',
      'ARR | 131.0 | 134.0',
      'Customers | 410 | 422',
      'Cash | 18.2 | 24.9',
    ]);
    expect(rowLines(reading)).toEqual([
      '5 quarter: periodEnd 2025-12-31 B2, cash 18200000.00 B5, company Sample Clinic Software, currency USD',
      '5 quarter: periodEnd 2026-03-31 C2, cash 24900000.00 C5, company Sample Clinic Software, currency USD',
    ]);
    expect(saidLines(sheetOf(reading))).toEqual([
      'note A2: It has a row for each figure: the figures of one company at one date are read together, as one row.',
      'warning: Row 3 ("ARR") is not read: nothing this portal keeps of a company quarter goes by that name.',
      'warning: Row 4 ("Customers") is not read: nothing this portal keeps of a company quarter goes by that name.',
      'note: Amounts are read in millions, as the title in A1 says.',
    ]);
    expect(skippedLines(sheetOf(reading))).toHaveLength(3);
  });
});

describe('tables under dates that are of something else', () => {
  it('reads no value from the marks of a timetable', () => {
    const reading = read('Timetable', [
      'Trial Birch - timetable to close',
      'Workstream | Owner | 2026-11-02 | 2026-11-09 | 2026-11-16',
      'Commercial | Demo Insight Advisers | x | x | ',
      'Financial | Mock Audit LLP |  | x | x',
      'Signing | All |  |  | 30 Nov',
    ]);
    expect(rowLines(reading)).toEqual([]);
    expect(saidLines(sheetOf(reading))).toEqual([
      expect.stringMatching(/^note A2: By .+ this is a list of tasks\. .+ nothing on it is read\./),
    ]);
  });

  it('asks for the company of rows that a word it does not know tells apart', () => {
    const reading = read('Plan', [
      'Trial Birch Holdings',
      `Workstream | Owner | ${DATES}`,
      'Commercial | TM | 3 | 2 | 1',
      'Financial | AS | 5 | 5 | 2',
    ]);
    expect(rowLines(reading)).toEqual([]);
    expect(saidLines(sheetOf(reading))).toEqual([
      'warning A2: Nothing says that what column A, "Workstream", names are investments, so nothing on this sheet is read. If they are, say what the rows are and choose "Company" for that column.',
    ]);
  });

  it('knows the customers of a company', () => {
    const reading = read('Customers', [
      'Trial Birch - top customers',
      'Customer | FY24 ($m) | FY25 ($m) | Growth',
      'Trial Retail Group | 12.1 | 13.0 | 7.4%',
      'Trial Food Stores | 8.1 | 9.0 | 11.1%',
    ]);
    expect(rowLines(reading)).toEqual([]);
    expect(saidLines(sheetOf(reading))).toEqual([
      'note: It splits the figures by customer, and the record keeps them for Trial Birch as a whole, so there is nothing to record from it.',
    ]);
  });
});

describe('tables under dates that are read as before', () => {
  const [ALDER, BIRCH] = [
    'Sample Alder Software | 50.1 | 51.0 | 52.0',
    'Sample Birch Dental | 80.1 | 81.0 | 82.0',
  ];
  const cases: (readonly [what: string, tab: string, kind: string, ...lines: string[]])[] = [
    ['values by company', 'Values', 'mark', `Company | ${DATES}`, ALDER, BIRCH],
    ['no heading over the names', 'NAV', 'mark', 'Fair value ($m)', ` | ${DATES}`, ALDER, BIRCH],
    ['a unit over the names', 'NAV', 'mark', `$m | ${DATES}`, ALDER, BIRCH],
    ['our vehicle over the names', 'NAV', 'mark', `Sample Beach Co-Invest I | ${DATES}`, ALDER],
    [
      'the sector beside the company',
      'NAV',
      'holding',
      `Company | Sector | ${DATES}`,
      'Sample Alder Software | Software | 50.1 | 51.0 | 52.0',
      'Sample Birch Dental | Healthcare | 80.1 | 81.0 | 82.0',
    ],
    [
      'the vehicle before the company',
      'NAV',
      'mark',
      `Vehicle | Company | ${DATES}`,
      'Sample Beach Co-Invest I | Sample Alder Software | 50.1 | 51.0 | 52.0',
      'Sample Beach Co-Invest I | Sample Birch Dental | 80.1 | 81.0 | 82.0',
    ],
    [
      'initials beside the investment',
      'Marks',
      'mark',
      `Investment | Owner | ${DATES}`,
      'Sample Alder Software | MJ | 50.1 | 51.0 | 52.0',
      'Sample Birch Dental | DA | 80.1 | 81.0 | 82.0',
    ],
    [
      'numbers for names',
      'NAV',
      'mark',
      `Vehicle | Investment number | ${DATES}`,
      'Sample Beach Co-Invest I | CI-001 | 50.1 | 51.0 | 52.0',
      'Sample Beach Co-Invest I | CI-002 | 80.1 | 81.0 | 82.0',
    ],
    [
      'funds of sponsors',
      'NAV',
      'mark',
      `Fund | ${DATES}`,
      'Example Growth Partners III | 50.1 | 51.0 | 52.0',
      'Example Ridge Fund IV | 80.1 | 81.0 | 82.0',
    ],
    [
      'a co-invest fund of a sponsor as an investment',
      'NAV',
      'mark',
      `Investment | ${DATES}`,
      'Example Growth Co-Invest III | 50.1 | 51.0 | 52.0',
      'Example Ridge CV II, L.P. | 80.1 | 81.0 | 82.0',
    ],
    [
      'one company by vehicle',
      'Cedar',
      'mark',
      'Trial Cedar Holdings, fair value by vehicle ($m)',
      `Vehicle | ${DATES}`,
      'Sample Beach Co-Invest I | 50.1 | 51.0 | 52.0',
      'Sample Beach Co-Invest II | 80.1 | 81.0 | 82.0',
    ],
    [
      'one fund by vehicle',
      'Growth III',
      'mark',
      'Example Growth Partners III, NAV by vehicle ($m)',
      `Vehicle | ${DATES}`,
      'Sample Beach Co-Invest I | 50.1 | 51.0 | 52.0',
      'Sample Beach Co-Invest II | 80.1 | 81.0 | 82.0',
    ],
    [
      'companies on lines over the vehicles',
      'NAV',
      'mark',
      `Vehicle | ${DATES}`,
      'Trial Cedar Holdings |  |  | ',
      'Sample Beach Co-Invest I | 50.1 | 51.0 | 52.0',
      'Trial Birch Dental |  |  | ',
      'Sample Beach Co-Invest I | 80.1 | 81.0 | 82.0',
    ],
    [
      'sectors on lines over the companies',
      'NAV',
      'mark',
      `Company | ${DATES}`,
      'Software |  |  | ',
      ALDER,
      'Healthcare |  |  | ',
      BIRCH,
    ],
    [
      'words where no figure is known yet',
      'NAV',
      'mark',
      `Company | ${DATES}`,
      'Sample Alder Software | n/a | not held | 52.0',
      'Sample Birch Dental | n/a | n/a | 82.0',
    ],
    [
      'investments that were not held at first',
      'NAV',
      'mark',
      'Company | Dec-24 | Mar-25 | Jun-25 | Sep-25 | Dec-25 | Mar-26 | Jun-26',
      'Sample Alder Software | not held | not held | not held | not held | not held | 50.1 | 52.0',
      'Sample Birch Dental | not held | not held | not held | not held | not held | not held | 82.0',
    ],
    ['cash of companies', 'Cash', 'quarter', `Company | ${DATES}`, ALDER, BIRCH],
    [
      'names with a word of a figure in them',
      'EBITDA',
      'quarter',
      'LTM EBITDA ($m)',
      `Company | ${DATES}`,
      'Sample Rating Services | 50.1 | 51.0 | 52.0',
      'Trial Customer Analytics | 80.1 | 81.0 | 82.0',
    ],
  ];
  it.each(cases)('%s', (_, tab, kind, ...lines) => {
    const reading = read(tab, lines, 'Book.xlsx');
    expect(sheetOf(reading)).toMatchObject({ use: true, kind });
    expect(rowLines(reading).length).toBeGreaterThan(1);
  });

  it('leaves the last word to a person', () => {
    const lines = [
      `Sector | ${DATES}`,
      'Trial Cedar Holdings | 50.1 | 51.0 | 52.0',
      'Trial Birch Dental | 80.1 | 81.0 | 82.0',
    ];
    expect(rowLines(read('NAV', lines))).toEqual([]);
    const reading = read('NAV', lines, 'Book.xlsx', [
      { sheet: 'NAV', use: true, kind: 'mark', columns: { A: 'company' }, scale: '1000000' },
    ]);
    expect(columnLines(sheetOf(reading))[0]).toBe('A Sector: company');
    expect(rowLines(reading)).toHaveLength(6);
  });
});
