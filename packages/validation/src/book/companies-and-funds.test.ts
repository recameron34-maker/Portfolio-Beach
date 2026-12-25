import type { BookChoices } from '@pb/contracts';
import { describe, expect, it } from 'vitest';
import { drawnSheet, readSheets, saidLines, sheetOf, skippedLines } from './fixtures.js';
import type { BookFileReading } from './reading.js';

/*
 * One list with companies and with funds of sponsors (decision 0041, D51). Every row got the same
 * kind, so "Example Granite Growth IV" went on record as a company we hold. Every name and every
 * figure here is made up.
 */

const read = (
  name: string,
  lines: string,
  choices: BookChoices['sheets'] = [],
  others: readonly [string, string][] = [],
): BookFileReading =>
  readSheets(
    [drawnSheet(name, lines), ...others.map(([tab, rows]) => drawnSheet(tab, rows))],
    choices,
    'Book 30 June 2026.xlsx',
  );
/** Each record with its entry, its kind and whom it is of. */
const records = ({ rows }: BookFileReading): string[] =>
  rows.map(
    ({ sheet, row, kind, values }) =>
      `${sheet} ${row}: ${kind}, ${(values.company ?? null) === null ? 'fund' : 'company'} ${values.company ?? values.fund}`,
  );

const ALL = `
  All investments at 30 September 2026
  USD millions
  Investment | Type | Manager | Vehicle | Commitment | Paid in | Distributed | NAV
  Sample Alder Software | Co-investment | Example Ridge Partners | Sample Beach Co-Invest II | 25.0 | 22.0 | 0.0 | 37.3
  Mock Larch Aerospace | Continuation vehicle | Mock Lantern Capital | Sample Beach Co-Invest II | 28.0 | 28.0 | 9.5 | 61.4
  Example Ridge Partners Fund VI | Fund | Example Ridge Partners | Sample Beach Primaries III | 30.0 | 26.4 | 14.1 | 31.2
  Trial Northgate | Fund | Example Northgate Equity | Sample Beach Primaries III | 15.0 | 6.1 | 0.0 | 5.8
  Total | | | | 98.0 | 82.5 | 23.6 | 135.7
`;

describe('a list that holds companies and funds of sponsors', () => {
  it('gives each row its own kind where a column says which is which', () => {
    const reading = read('All', ALL);
    expect(records(reading)).toEqual([
      'All 4: holding, company Sample Alder Software',
      'All 5: holding, company Mock Larch Aerospace',
      'All: sponsor funds 6: commitment, fund Example Ridge Partners Fund VI',
      'All: sponsor funds 7: commitment, fund Trial Northgate',
    ]);
    const [companies, funds] = [sheetOf(reading, 'All'), sheetOf(reading, 'All: sponsor funds')];
    expect(saidLines(companies)[0]).toContain(
      'The list holds companies and funds of sponsors, and each is a record of its own kind. This entry has its 2 companies, and "All: sponsor funds" has its 2 funds.',
    );
    expect(saidLines(funds)[0]).toContain(
      'This entry has its 2 funds, and "All" has its 2 companies.',
    );
    expect([companies.needs, funds.needs]).toEqual([[], []]);
    // The rows of the other entry are read, so nothing says that they are left out.
    expect(skippedLines(companies)).toEqual([
      '1: It stands over the table.',
      '2: It stands over the table.',
      '8: It is a total of companies and funds together.',
    ]);
    expect(skippedLines(funds)).toEqual([
      '1: It stands over the table.',
      '2: It stands over the table.',
    ]);
  });

  it('knows a fund by its name where nothing else says so, under "Company" too', () => {
    for (const heading of ['Investment', 'Company', 'Position']) {
      const reading = read(
        'Positions',
        `
        Our positions at 30 June 2026
        ${heading} | Vehicle | Cost (USD) | Market value (USD)
        Demo Cobalt Dental Group | Sample Harbour Co-Invest I | 21,000,000 | 38,200,000
        Sample Quartz Robotics | Sample Harbour Co-Invest I | 18,000,000 | 31,900,000
        Example Granite Growth IV | Sample Harbour Primaries III | 44,000,000 | 61,200,000
        `,
      );
      expect(records(reading)).toEqual([
        'Positions 3: holding, company Demo Cobalt Dental Group',
        'Positions 4: holding, company Sample Quartz Robotics',
        'Positions: sponsor funds 5: mark, fund Example Granite Growth IV',
      ]);
    }
  });

  it('has a name with a Roman number among the funds, where it has funds', () => {
    const held = (name: string, other: string): string[] =>
      records(
        read(
          'Positions',
          `
          Our positions at 30 June 2026
          Investment | Vehicle | Cost (USD m) | Fair value (USD m)
          Demo Heron Systems Inc. | Sample Beach Co-Invest I | 12.0 | 15.5
          ${name} | Sample Beach Co-Invest II | 8.0 | 9.1
          ${other} | Sample Beach Co-Invest II | 5.0 | 7.3
          `,
        ),
      ).filter((line) => line.includes(name));
    const fund = 'Sample Ironwood Fund VI';
    expect(held('Example Harrow Street IX', fund)[0]).toContain('fund Example Harrow Street IX');
    // A number in figures, a deal before it has a name, and a list without any fund.
    expect(held('Trial Studio 54', fund)[0]).toContain('company Trial Studio 54');
    expect(held('Project Crane II', fund)[0]).toContain('company Project Crane II');
    expect(held('Example Harrow Street IX', 'Mock Birch Group')[0]).toContain(
      'company Example Harrow Street IX',
    );
  });

  it('takes the lines over the rows for what they say, with a total under each group', () => {
    const reading = read(
      'POSITIONS',
      `
      OUR BOOK, 30 SEPTEMBER 2026, USD M
      NAME | VEHICLE | COMMITTED | CONTRIBUTED | NAV
      CO-INVESTMENTS
      SAMPLE ALDER SOFTWARE | SAMPLE BEACH CO-INVEST II | 25.0 | 22.0 | 37.3
      MOCK LARCH AEROSPACE | SAMPLE BEACH CO-INVEST II | 28.0 | 28.0 | 61.4
      TOTAL CO-INVESTMENTS | | 53.0 | 50.0 | 98.7
      PRIMARIES
      EXAMPLE NORTHGATE GROWTH III | SAMPLE BEACH PRIMARIES III | 15.0 | 6.1 | 5.8
      TRIAL NORTHGATE | SAMPLE BEACH PRIMARIES III | 10.0 | 5.0 | 5.5
      TOTAL PRIMARIES | | 25.0 | 11.1 | 11.3
      GRAND TOTAL | | 78.0 | 61.1 | 110.0
      `,
    );
    expect(records(reading)).toEqual([
      'POSITIONS 4: holding, company SAMPLE ALDER SOFTWARE',
      'POSITIONS 5: holding, company MOCK LARCH AEROSPACE',
      'POSITIONS: sponsor funds 8: commitment, fund EXAMPLE NORTHGATE GROWTH III',
      'POSITIONS: sponsor funds 9: commitment, fund TRIAL NORTHGATE',
    ]);
    const funds = sheetOf(reading, 'POSITIONS: sponsor funds');
    expect(funds.needs).toEqual([]);
    // Each group ties to its own total.
    expect(funds.totals?.every(({ agrees }) => agrees)).toBe(true);
    expect(skippedLines(funds)).toContain('7: It is the heading over the funds of the list.');
  });

  it('is so in a filing that calls our own vehicles funds', () => {
    const reading = read(
      'Five largest',
      `
      Largest positions of each fund, 30 June 2026
      Fund | Position | Market value (USD) | % of net assets
      Sample Harbour Co-Invest I | Demo Cobalt Dental Group | 38,200,000 | 39.1%
      Sample Harbour Co-Invest II | Example Indigo Software | 38,400,000 | 30.4%
      Sample Harbour Primaries III | Example Granite Growth IV | 61,200,000 | 52.3%
      Sample Harbour Primaries III | Sample Meridian Buyout Fund VI | 38,400,000 | 32.8%
      `,
    );
    expect(records(reading).map((line) => line.replace(/^.*?: /, ''))).toEqual([
      'holding, company Demo Cobalt Dental Group',
      'holding, company Example Indigo Software',
      'sponsor funds 5: mark, fund Example Granite Growth IV',
      'sponsor funds 6: mark, fund Sample Meridian Buyout Fund VI',
    ]);
    expect(reading.rows.map(({ values }) => values.vehicle)).toEqual([
      'Sample Harbour Co-Invest I',
      'Sample Harbour Co-Invest II',
      'Sample Harbour Primaries III',
      'Sample Harbour Primaries III',
    ]);
  });

  it('has no fund that is called after all of them', () => {
    const list = (rows: string, last: string): string => `
      Holdings at 30 June 2026, USD
      Company | Vehicle | Cost | Fair value | MOIC
      Sample Alder Software | Sample Beach Co-Invest I | 2,000,000 | 3,500,000 | 1.75x
      Trial Birch Holdings | Sample Beach Co-Invest I | 1,000,000 | 900,000 | 0.90x
      ${rows}
      ${last}
      `;
    const companies =
      'Mock Larch Aerospace | Sample Beach Co-Invest II | 4,000,000 | 5,000,000 | 1.25x';
    const both =
      'Example Granite Growth IV | Sample Beach Primaries III | 4,000,000 | 5,000,000 | 1.25x';
    for (const name of ['Fund level', 'Whole fund', 'Fund as a whole', 'Net fund', 'Fund II']) {
      const alone = read('List', list(companies, `${name} | | 7,000,000 | 9,400,000 | 1.34x`));
      expect(records(alone), name).toEqual([
        'List 3: holding, company Sample Alder Software',
        'List 4: holding, company Trial Birch Holdings',
        'List 5: holding, company Mock Larch Aerospace',
      ]);
      expect(skippedLines(sheetOf(alone)), name).toContain(
        '6: It adds up rows 3 to 5 in cost and value, so it is read as their total.',
      );
      const mixed = read('List', list(both, `${name} | | 7,000,000 | 9,400,000 | 1.34x`));
      expect(records(mixed), name).toEqual([
        'List 3: holding, company Sample Alder Software',
        'List 4: holding, company Trial Birch Holdings',
        'List: sponsor funds 5: mark, fund Example Granite Growth IV',
      ]);
      expect(skippedLines(sheetOf(mixed, 'List')), name).toContain(
        '6: It is a total of companies and funds together.',
      );
    }
    // A fund with a name of its own that holds the sum of the companies over it is pointed out.
    const named = read(
      'List',
      list(companies, 'Trial Meadow Growth III | | 7,000,000 | 9,400,000 |'),
    );
    expect(named.sheets).toHaveLength(1);
    expect(named.rows[3]?.findings.map(({ message }) => message)).toContain(
      '"Trial Meadow Growth III" holds exactly what rows 3 to 5 add up to, in cost and value. If it is their total, leave it out, or everything in it counts twice.',
    );
    // One that does not is a fund as before.
    const other = read(
      'List',
      list(companies, 'Trial Meadow Growth III | | 7,000,000 | 9,500,000 |'),
    );
    expect(records(other)[3]).toBe('List: sponsor funds 6: mark, fund Trial Meadow Growth III');
  });
});

describe('what a person says of one of the two', () => {
  it('does not touch the other', () => {
    const without = read('All', ALL, [{ sheet: 'All: sponsor funds', use: false }]);
    expect(records(without)).toEqual([
      'All 4: holding, company Sample Alder Software',
      'All 5: holding, company Mock Larch Aerospace',
    ]);
    const only = read('All', ALL, [{ sheet: 'All', use: false }]);
    expect(records(only)).toEqual([
      'All: sponsor funds 6: commitment, fund Example Ridge Partners Fund VI',
      'All: sponsor funds 7: commitment, fund Trial Northgate',
    ]);
    const other = read('All', ALL, [
      { sheet: 'All: sponsor funds', use: true, kind: 'statement', fixed: { asOf: '2026-06-30' } },
    ]);
    expect(other.rows.map(({ kind, values }) => `${kind} ${values.asOf}`)).toEqual([
      'holding 2026-09-30',
      'holding 2026-09-30',
      'statement 2026-06-30',
      'statement 2026-06-30',
    ]);
  });

  it('has a name of its own where the file has a sheet called like it', () => {
    const reading = read(
      'All',
      ALL,
      [],
      [['All: sponsor funds', 'Notes | Date\nNone | 2026-01-05']],
    );
    expect(reading.sheets.map(({ name }) => name)).toEqual([
      'All',
      'All: sponsor funds (2)',
      'All: sponsor funds',
    ]);
  });
});

describe('a list that stays one', () => {
  it.each([
    [
      'payments, where each row says whose it is',
      `
      Date | Investment | Vehicle | Type | Amount
      2026-03-31 | Example Northgate Growth III | Sample Beach Primaries III | Capital call | 5,000,000
      2026-04-30 | Demo Cobalt Dental Group | Sample Beach Co-Invest I | Investment | 21,000,000
      `,
      [
        'cash_flow, fund Example Northgate Growth III',
        'cash_flow, company Demo Cobalt Dental Group',
      ],
    ],
    [
      'values, which are kept of both',
      `
      Latest valuations
      Investment | Vehicle | Fair value | As of
      Example Northgate Growth III | Sample Beach Primaries III | 5,800,000 | 2026-09-30
      Demo Cobalt Dental Group | Sample Beach Co-Invest I | 38,200,000 | 2026-09-30
      `,
      ['mark, fund Example Northgate Growth III', 'mark, company Demo Cobalt Dental Group'],
    ],
    [
      'companies with a number behind the name',
      `
      Company | Vehicle | Cost | Fair value | As of
      Demo Quartz Coatings | Sample Beach Co-Invest I | 10,000,000 | 12,000,000 | 2026-09-30
      Demo Quartz Coatings II | Sample Beach Co-Invest II | 8,000,000 | 9,000,000 | 2026-09-30
      Trial Pharma III | Sample Beach Co-Invest II | 7,000,000 | 7,000,000 | 2026-09-30
      `,
      [
        'holding, company Demo Quartz Coatings',
        'holding, company Demo Quartz Coatings II',
        'holding, company Trial Pharma III',
      ],
    ],
    [
      'companies of several types',
      `
      Company | Type | Vehicle | Cost | Fair value | As of
      Demo Quartz Coatings | Co-investment | Sample Beach Co-Invest I | 10,000,000 | 12,000,000 | 2026-09-30
      Trial Pharma | Continuation vehicle | Sample Beach Co-Invest II | 7,000,000 | 7,000,000 | 2026-09-30
      `,
      ['holding, company Demo Quartz Coatings', 'holding, company Trial Pharma'],
    ],
    [
      'funds, one of them with the word of a company',
      `
      Fund | Vehicle | Commitment | Called | NAV | As of
      Example Northgate Growth III | Sample Beach Primaries III | 15,000,000 | 6,100,000 | 5,800,000 | 2026-09-30
      Demo Cedar Holdings | Sample Beach Primaries III | 5,000,000 | 5,000,000 | 6,000,000 | 2026-09-30
      `,
      ['commitment, fund Example Northgate Growth III', 'commitment, fund Demo Cedar Holdings'],
    ],
    [
      'funds under "Investment", with their type',
      `
      Investment | Type | Vehicle | Commitment | Called | NAV | As of
      Example Northgate Growth III | Primary | Sample Beach Primaries III | 15,000,000 | 6,100,000 | 5,800,000 | 2026-09-30
      Trial Meridian Buyout VI | Secondary | Sample Beach Primaries III | 5,000,000 | 5,000,000 | 6,000,000 | 2026-09-30
      `,
      [
        'commitment, fund Example Northgate Growth III',
        'commitment, fund Trial Meridian Buyout VI',
      ],
    ],
    [
      'what the funds hold, with each fund beside the company',
      `
      Fund | Company | Fund's cost | Fund's value | As of
      Example Northgate Growth III | Sample Alder Software | 15,000,000 | 26,100,000 | 2026-09-30
      Example Northgate Growth III | Demo Cobalt Dental Group | 5,000,000 | 5,000,000 | 2026-09-30
      `,
      null,
    ],
    [
      'our own vehicles of two types',
      `
      Vehicle | Type | Vintage | Final close
      Sample Beach Co-Invest I | Co-investment | 2021 | 2021-12-31
      Sample Beach Primaries III | Primary | 2022 | 2022-06-30
      `,
      null,
    ],
    [
      'deals that are looked at',
      `
      Deal | Type | Sponsor | Stage | Size ($m)
      Demo Cobalt | Co-investment | Example Ridge Partners | Diligence | 25
      Example Northgate Growth III | Primary | Example Northgate Equity | IC | 30
      `,
      null,
    ],
  ])('holds %s', (_, lines, expected) => {
    const reading = read('List', lines);
    expect(reading.sheets.map(({ name }) => name)).toEqual(['List']);
    if (expected !== null)
      expect(records(reading).map((line) => line.replace(/^List \d+: /, ''))).toEqual(expected);
  });
});
