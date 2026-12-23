import { describe, expect, it } from 'vitest';
import { columnLines, drawnSheet, readSheets, rowLines, saidLines, sheetOf } from './fixtures.js';

/*
 * A cut adds the figures of the book up by sponsor, by vehicle or by year. By sponsor it was read as
 * a list of sponsors, "Other" among them, and with a count of deals beside it as deals called "2",
 * "2" and "3".
 */

const read = (tab: string, ...lines: string[]): ReturnType<typeof readSheets> =>
  readSheets(drawnSheet(tab, `\n${lines.join('\n')}\n`), [], 'Returns by cut.xlsx');
const addedUp = (by: string): string =>
  `note: It adds the figures up by ${by}, without a line for each investment, so there is nothing to record from it.`;

describe('a cut of the book', () => {
  const RIDGE = 'Example Ridge Partners | 2 | 42.4 | 71.1 | 1.68x';
  const HARBOR = 'Example Harbor Capital | 2 | 41.0 | 29.3 | 0.71x';
  const cases: (readonly [what: string, by: string, tab: string, ...lines: string[]])[] = [
    [
      'by sponsor with a count of deals',
      'sponsor',
      'By sponsor',
      'Returns by sponsor ($m)',
      'Sponsor | Deals | Invested | NAV | MOIC',
      RIDGE,
      HARBOR,
      'All | 4 | 83.4 | 100.4 | 1.20x',
    ],
    [
      'by sponsor, "# deals"',
      'sponsor',
      'Q3',
      'Sponsor | # deals | Cost | FMV | MOIC',
      RIDGE,
      HARBOR,
    ],
    ['by sponsor, "#"', 'sponsor', 'Q3', 'GP | # | Invested | NAV | MOIC', RIDGE, HARBOR],
    [
      'by vehicle, as a title says',
      'vehicle',
      'Vehicle',
      'By vehicle, 30-Sep-26, $m',
      'Vehicle | Deals | Invested | NAV | MOIC',
      'Sample Beach Co-Invest I | 4 | 66.5 | 94.5 | 1.66x',
      'Sample Beach Co-Invest II | 7 | 142.2 | 217.1 | 1.59x',
      'Total | 11 | 208.7 | 311.6 | 1.61x',
    ],
    [
      'the part each sponsor is of all of them',
      'sponsor',
      'Q3',
      'Sponsor | Cost | Fair value | % of NAV',
      'Example Ridge Partners | 42.4 | 71.1 | 70.8%',
      'Example Harbor Capital | 41.0 | 29.3 | 29.2%',
    ],
    [
      'with all the others in one row',
      'sponsor',
      'Q3',
      'Sponsor | Cost | Fair value',
      'Example Ridge Partners | 42.4 | 71.1',
      'Other | 41.0 | 29.3',
    ],
    [
      'by year',
      'year',
      'Q3',
      'Year | Deals | Invested | NAV | MOIC',
      '2018 | 1 | 19.5 | 31.0 | 2.34x',
      '2019 | 2 | 29.2 | 27.9 | 0.99x',
    ],
    [
      'by size of the ticket',
      'size',
      'Q3',
      'Size | Investments | Invested | NAV',
      'Under 15 | 2 | 25.8 | 27.7',
      '15 to 20 | 5 | 87.5 | 134.2',
    ],
    [
      'by status',
      'status',
      'Q3',
      'Status | Count | Invested | NAV',
      'Realized | 2 | 24.5 | -',
      'Unrealized | 8 | 148.0 | 203.4',
    ],
    [
      'by the person in charge',
      'person',
      'Q3',
      'Deal lead | Deals | Invested | NAV',
      'Avery Sample | 4 | 66.5 | 94.5',
      'Jordan Example | 7 | 142.2 | 217.1',
    ],
    [
      'by sector, with no heading over them',
      'sector',
      'Q3',
      ' | Deals | Cost | Fair value',
      'Software | 2 | 40.5 | 63.4',
      'Healthcare | 2 | 45.4 | 51.0',
      'Industrials | 3 | 56.9 | 106.6',
    ],
    [
      'by vehicle, with no heading over them',
      'vehicle',
      'Q3',
      ' | # | Cost | Fair value',
      'Sample Beach Co-Invest I | 4 | 66.5 | 94.5',
      'Sample Beach Co-Invest II | 7 | 142.2 | 217.1',
    ],
    [
      'by sector and region',
      'sector and region',
      'Q3',
      'Industry | Region | Cost | Fair value',
      'Software | Europe | 66.5 | 94.5',
      'Healthcare | North America | 42.2 | 47.1',
    ],
  ];
  it.each(cases)('%s', (_, by, tab, ...lines) => {
    const reading = read(tab, ...lines);
    expect(rowLines(reading)).toEqual([]);
    expect(sheetOf(reading)).toMatchObject({ use: false, kind: null, confidence: 'sure' });
    expect(saidLines(sheetOf(reading))).toEqual([addedUp(by)]);
  });

  it('is told from the list over it on the same page', () => {
    const reading = read(
      'Cuts',
      'Gross performance by cut ($m)',
      '',
      'Vintage | # deals | Invested | Unrealized',
      '2018 | 1 | 19.5 | 31.0',
      '2019 | 2 | 29.2 | 27.9',
      '',
      'Sponsor | # deals | Invested | Unrealized',
      'Example Ridge Partners | 2 | 42.4 | 71.1',
      'Other | 1 | 12.6 | 11.9',
    );
    expect(rowLines(reading)).toEqual([]);
    expect(reading.sheets.flatMap((sheet) => saidLines(sheet))).toEqual([
      addedUp('vintage'),
      addedUp('sponsor'),
    ]);
  });

  it('has a row for each currency', () => {
    const reading = read('Q3', 'Currency | Positions | Cost', 'USD | 9 | 125.8', 'EUR | 2 | 37.5');
    expect(saidLines(sheetOf(reading))).toEqual([
      'note: It has a row for each currency and none for an investment, so there is nothing to record from it.',
    ]);
  });
});

describe('a list of names that looks like a cut', () => {
  const cases: (readonly [what: string, kind: string, tab: string, ...lines: string[]])[] = [
    [
      'our vehicles, with their type and vintage',
      'vehicle',
      'Vehicles',
      'Vehicle | Vehicle type | Vintage | Deals | Committed | NAV',
      'Sample Beach Co-Invest I | Co-invest fund | 2020 | 4 | 66.5 | 94.5',
      'Sample Beach Fund II, L.P. | Fund of funds | 2018 | 9 | 142.2 | 217.1',
    ],
    [
      'our vehicles and nothing else',
      'vehicle',
      'Vehicles',
      'Vehicle',
      'Sample Beach Co-Invest I',
      'Sample Beach Co-Invest II',
    ],
    [
      'our vehicles with no heading over them',
      'vehicle',
      'Vehicles',
      ' | Vehicle type | Vintage',
      'Sample Beach Co-Invest I | Co-invest fund | 2020',
      'Sample Beach Co-Invest II | Co-invest fund | 2023',
    ],
    [
      'sponsors with a count of the deals we did with each',
      'sponsor',
      'Sponsors',
      'Sponsor | HQ | Tier | # deals with us',
      'Example Ridge Partners | London | 1 | 2',
      'Example Harbor Capital | New York | 2 | 3',
    ],
    [
      'sponsors with their website and "Deals"',
      'sponsor',
      'Sponsors',
      'Sponsor | Website | Deals',
      'Example Ridge Partners | example.com | 2',
      'Example Harbor Capital | example.org | 3',
    ],
    [
      'holdings that a title calls by sponsor',
      'holding',
      'Holdings by sponsor',
      'Sponsor | Company | Cost | Fair value',
      'Example Ridge Partners | Trial Cedar Holdings | 25,000,000 | 41,500,000',
      'Example Harbor Capital | Trial Birch Dental | 10,000,000 | 9,000,000',
    ],
    [
      'companies with a sector in their names',
      'holding',
      'Holdings',
      ' | Cost | Fair value',
      'Sample Clinic Software | 25,000,000 | 41,500,000',
      'Trial Healthcare | 10,000,000 | 9,000,000',
    ],
    [
      'investments known by a number',
      'holding',
      'Holdings',
      'Sponsor | Investment no. | Cost | Fair value',
      'Example Ridge Partners | 101 | 25,000,000 | 41,500,000',
      'Example Harbor Capital | 102 | 10,000,000 | 9,000,000',
    ],
    [
      'funds with how many companies each holds',
      'commitment',
      'Funds',
      'Fund | # companies | Commitment | Called | NAV | As of',
      'Example Growth Partners III | 12 | 25,000,000 | 20,000,000 | 30,000,000 | 2026-09-30',
      'Example Ridge Fund IV | 9 | 15,000,000 | 9,000,000 | 16,000,000 | 2026-09-30',
    ],
    [
      'what clients committed, with the part each is',
      'client_commitment',
      'Commitments by client',
      'Sample Harbor Fund of Funds IV: commitments by client ($m)',
      'Client | Committed | % of total',
      'Sample Teachers Pension Plan | 100 | 66.7%',
      'Trial County Retirement System | 50 | 33.3%',
    ],
    [
      'deals under "Deals"',
      'deal',
      'Pipeline',
      'Deals | Sponsor | Stage',
      'Project Alder | Example Ridge Partners | Screening',
      'Project Birch | Example Harbor Capital | Diligence',
    ],
    [
      'deals that are called by a number',
      'deal',
      'Pipeline',
      'Deal | Sponsor | Received | Deal type',
      '1041 | Example Ridge Partners | 2026-10-02 | Co-investment',
      '1042 | Example Harbor Capital | 2026-11-12 | Co-investment',
    ],
  ];
  it.each(cases)('%s', (_, kind, tab, ...lines) => {
    const reading = read(tab, ...lines);
    expect(sheetOf(reading)).toMatchObject({ use: true, kind });
    expect(rowLines(reading)).toHaveLength(2);
  });

  it('leaves the last word to a person', () => {
    const lines = ['Sponsor | Deals | Invested', 'Example Ridge Partners | 2 | 42.4'];
    const reading = readSheets(drawnSheet('Q3', `\n${lines.join('\n')}\n`), [
      { sheet: 'Q3', use: true, kind: 'sponsor' },
    ]);
    expect(columnLines(sheetOf(reading))).toEqual([
      'A Sponsor: sponsor',
      'B Deals: none',
      'C Invested: none',
    ]);
    expect(rowLines(reading)).toEqual(['2 sponsor: sponsor Example Ridge Partners A2']);
  });
});
