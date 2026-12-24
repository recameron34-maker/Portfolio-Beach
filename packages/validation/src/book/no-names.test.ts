import type { BookChoices } from '@pb/contracts';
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
 * What becomes of a list, a column and a row whose names are none (decision 0041, D51). The cash
 * plan of a vehicle went in as payments with the companies "Opening cash" and "Calls expected", a
 * bank account as a vehicle called "Operating", and a total as one more holding.
 */

const read = (
  name: string,
  lines: string,
  choices: BookChoices['sheets'] = [],
  file = 'Book.xlsx',
): BookFileReading => readSheets([drawnSheet(name, lines)], choices, file);
const namesOn = (reading: BookFileReading, key: string): (string | null)[] =>
  reading.rows.map(({ values }) => String(values[key] ?? '') || null);

const CASH_PLAN = `
  Liquidity planning, first quarter 2027 ($m)
  |
  | 2027-01-08 | 2027-01-22 | 2027-02-05
  Trial Harbour Co-Invest III
  Opening cash | 14.2 | 11.2 | 11.2
  Calls expected | (3.0) | | (4.5)
  Draw from clients | | | 3.0
  Closing cash | 11.2 | 11.2 | 6.7
`;
/** The facts of a company beside its quarters: the labels under "Company" are no companies. */
const PAGE = `
  Sample Indigo Software
  Company | Sample Indigo Software | | Quarter to | LTM revenue ($m) | LTM EBITDA ($m)
  Vehicle | Trial Harbour Co-Invest III | | 2026-03-31 | 58.1 | 15.2
  Sponsor | Demo Quay Partners | | 2026-06-30 | 60.4 | 16.1
  Cost ($m) | 25.0 | | 2026-09-30 | 62.9 | 17.1
`;

describe('a list whose rows go by names that are none', () => {
  it('is left out whole, with the words that are no names', () => {
    const reading = read('Liquidity', CASH_PLAN);
    expect(reading.rows).toEqual([]);
    expect(sheetOf(reading)).toMatchObject({ use: false, kind: 'cash_flow', needs: [] });
    expect(saidLines(sheetOf(reading))).toEqual([
      'warning A3: Column A would say of whom each row is, and says "Opening cash", "Calls expected", "Closing cash" and 1 more, which name nobody. So its rows are no cash flows, and nothing on it is read. If they are a record all the same, say what they are.',
    ]);
  });

  it('is left out where labels stand under the name of a company', () => {
    const reading = read('Indigo', PAGE);
    expect(reading.rows).toEqual([]);
    expect(sheetOf(reading).use).toBe(false);
    expect(saidLines(sheetOf(reading))[0]).toContain(
      'says "Vehicle", "Sponsor" and "Cost ($m)", which name nobody',
    );
  });

  it('is left out where days or periods stand in the column of the names', () => {
    const reading = read(
      'Marks',
      `
      Sponsor | Fair value
      2026-06-30 | 20.1
      2026-09-30 | 21.4
      `,
    );
    expect(reading.rows).toEqual([]);
  });

  it('is left out where shares stand in the column of the names of the deals', () => {
    const reading = read(
      'Allocation',
      `
      Vehicle | Dry powder ($m) | Max ticket ($m) | % of deal | Comment
      Sample Harbour Co-Invest III | 96.6 | 30.0 | 70.0% | Lead
      Trial Teachers SMA | 31.0 | 18.0 | 30.0% |
      `,
    );
    expect(namesOn(reading, 'name').filter((name) => name !== null)).toEqual([]);
  });

  it('is what a person says it is', () => {
    const [sheet] = readSheets([drawnSheet('Indigo', PAGE)]).sheets;
    const choice = { sheet: sheet?.name ?? '', use: true, kind: 'quarter' as const };
    expect(read('Indigo', PAGE, [choice]).sheets[0]?.use).toBe(true);
  });
});

describe('a column whose cells name nobody', () => {
  const FLOWS = (account: string): string => `
    Sample Cove Co-Invest III, flows since inception (USD)
    |
    Date | Company | Flow | Amount | Account
    2021-03-15 | Sample Copperleaf Dental | Contribution | 10,000,000 | ${account}
    2021-11-04 | Mock Wren Logistics | Contribution | 8,000,000 | ${account}
    2024-06-28 | Sample Copperleaf Dental | Distribution | 4,200,000 | ${account}
  `;

  it.each(['Operating', 'Operating account', 'USD main', 'Main', 'Distribution account'])(
    'is no column of vehicles: %s',
    (account) => {
      const reading = read('Flows', FLOWS(account));
      expect(columnLines(sheetOf(reading))).toContain('E Account: none');
      expect(namesOn(reading, 'vehicle')).toEqual([
        'Sample Cove Co-Invest III',
        'Sample Cove Co-Invest III',
        'Sample Cove Co-Invest III',
      ]);
      expect(saidLines(sheetOf(reading)).join('\n')).toContain(
        `Column E, "Account", is not read: it says "${account}", which is a bank account and no vehicle.`,
      );
    },
  );

  it('is one all the same where it has the names of vehicles', () => {
    const reading = read('Flows', FLOWS('Trial Reef Co-Invest II'));
    expect(namesOn(reading, 'vehicle')).toEqual([
      'Trial Reef Co-Invest II',
      'Trial Reef Co-Invest II',
      'Trial Reef Co-Invest II',
    ]);
  });

  it('is taken as a person says', () => {
    const choice = { sheet: 'Flows', use: true, columns: { E: 'vehicle' } };
    expect(namesOn(read('Flows', FLOWS('Operating'), [choice]), 'vehicle')).toEqual([
      'Operating',
      'Operating',
      'Operating',
    ]);
  });
});

describe('a row whose name is none', () => {
  it('is left out alone, and the total counts what it gives', () => {
    const reading = read(
      'Clients',
      `
      Commitments to Sample Harbour Primaries V (USD m)
      Client | Commitment | Closing date
      Sample Teachers Pension Plan | 60.0 | 2026-03-31
      Trial County Retirement System | 40.0 | 2026-03-31
      Demo University Endowment | 15.0 | 2026-03-31
      Other investors | 25.0 | 2026-03-31
      Total | 140.0 |
      `,
    );
    expect(namesOn(reading, 'client')).toEqual([
      'Sample Teachers Pension Plan',
      'Trial County Retirement System',
      'Demo University Endowment',
    ]);
    expect(skippedLines(sheetOf(reading))).toEqual([
      '1: It stands over the table.',
      '6: "Other investors" is a word for several together and no name.',
      '7: It adds up the rows with the ones beside them that are left out.',
    ]);
    expect(saidLines(sheetOf(reading)).join('\n')).not.toContain('Check that no row is missing');
  });

  it.each([
    ['Total incl. approved, not funded', 'a total'],
    ['Total incl. cash', 'a total'],
    ['Grand total with approved', 'a total'],
  ])('is no holding: %s', (name, what) => {
    const reading = read(
      'Holdings',
      `
      Sample Harbour Co-Invest III: holdings at 30 September 2026 (USD)
      Company | Cost | Fair value
      Sample Cedar Dental | 12,500,000 | 21,250,000
      Trial Falcon Logistics | 15,000,000 | 16,500,000
      Total | 27,500,000 | 37,750,000
      ${name} | 35,000,000 | 45,000,000
      `,
    );
    expect(namesOn(reading, 'company')).toEqual(['Sample Cedar Dental', 'Trial Falcon Logistics']);
    expect(skippedLines(sheetOf(reading)).at(-1)).toBe(`6: "${name}" is ${what} and no name.`);
  });

  it.each([
    ['2026', '2150000', 'a number'],
    ['EUR/USD', '1.17', 'a currency or a unit'],
    ['Est. Q4 calls', '1500000', 'a figure'],
  ])('is no payment: %s', (name, amount, what) => {
    const reading = read(
      'Flows',
      `
      Demo Headland Fund of Funds II
      Fund | Date | Type | Amount (USD)
      Example Granite Growth IV | 2026-02-11 | Call | 1250000
      Trial Northgate Buyout II | 2026-05-20 | Distribution | 900000
      Example Granite Growth IV | 2026-08-14 | Call | 1900000
      ${name} | | | ${amount}
      `,
    );
    expect(reading.rows).toHaveLength(3);
    expect(skippedLines(sheetOf(reading)).at(-1)).toBe(`6: "${name}" is ${what} and no name.`);
  });
});

describe('one name beside others that is none', () => {
  it('stays off the record, which keeps the rest', () => {
    const reading = read(
      'Pipeline',
      `
      Project | Company | Sponsor | Sector | Stage | Received
      Wren | tbc (specialty chemicals) | Trial Meridian Partners | Industrials | Sourced | 2026-11-03
      Heron | Sample Clinic Software | Mock Ridge Capital | Software | IC | 2026-09-30
      `,
    );
    expect(rowLines(reading)).toEqual([
      '2 deal: name Wren A2, company none B2, sponsor Trial Meridian Partners C2, sector sector.industrials D2, stage deal_stage.sourced E2, receivedDate 2026-11-03 F2',
      '3 deal: name Heron A3, company Sample Clinic Software B3, sponsor Mock Ridge Capital C3, sector sector.software D3, stage deal_stage.ic E3, receivedDate 2026-09-30 F3',
    ]);
    expect(reading.rows[0]?.findings.map(({ message }) => message)).toEqual([
      '"tbc (specialty chemicals)" is no name yet, so the company is left open.',
    ]);
  });
});

describe('what these rules must not touch', () => {
  it('letters in place of names', () => {
    const reading = read(
      'Holdings',
      `
      Company | Cost ($m) | Fair value ($m)
      Company A | 12.5 | 21.3
      Company B | 15.0 | 16.5
      Company C | 10.0 | 18.4
      Total | 37.5 | 56.2
      `,
    );
    expect(namesOn(reading, 'company')).toEqual(['Company A', 'Company B', 'Company C']);
  });

  it('names of one word that are also words of a list', () => {
    const reading = read(
      'Holdings',
      `
      Company | Sector | Cost ($m) | Fair value ($m)
      Vertical | Software | 12.5 | 21.3
      Sample Cedar Dental | Healthcare | 15.0 | 16.5
      Mark | Consumer | 10.0 | 18.4
      Trial Falcon Logistics | Industrials | 8.0 | 9.1
      Demo Orchard Software | Software | 6.0 | 7.5
      Mock Heron Labs | Healthcare | 9.5 | 12.0
      Example Basil Health | Healthcare | 4.0 | 4.4
      Trial Tansy Foods | Consumer | 5.5 | 5.9
      Sample Larch Veterinary | Healthcare | 7.0 | 7.7
      `,
    );
    expect(namesOn(reading, 'company')).toHaveLength(9);
    expect(namesOn(reading, 'company')).toEqual(
      expect.arrayContaining(['Vertical', 'Mark']) as unknown,
    );
  });

  it('a schedule with its cash, its net assets and what stands under the total', () => {
    const reading = read(
      'Holdings',
      `
      Sample Harbour Co-Invest II: holdings at 30 September 2026 (USD)
      Company | Sector | Cost | Fair value | MOIC
      Sample Cedar Dental | Healthcare | 12,500,000 | 21,250,000 | 1.70x
      Trial Falcon Logistics | Industrials | 15,000,000 | 16,500,000 | 1.10x
      Total | | 27,500,000 | 37,750,000 | 1.37x
      Cash and other net assets | | | 1,120,000
      Net asset value | | | 38,870,000
      Per administrator | | | 38,870,000
      Difference | | | 0
      Prior quarter | | | 36,880,000
      Uncalled from clients | | | 4,200,000
      `,
    );
    expect(sheetOf(reading).use).toBe(true);
    expect(namesOn(reading, 'company')).toEqual(['Sample Cedar Dental', 'Trial Falcon Logistics']);
  });

  it('a list of clients with what is still to raise under its total', () => {
    const reading = read(
      'Closings',
      `
      Sample Harbour Fund of Funds VI: client commitments (USD)
      Client | Commitment | Closing date
      Sample Teachers Pension Plan | 60,000,000 | 2026-09-30
      Trial County Retirement System | 40,000,000 | 2026-09-30
      Total | 100,000,000 |
      Target | 350,000,000 |
      Hard cap | 400,000,000 |
      Still to raise | 250,000,000 |
      `,
    );
    expect(namesOn(reading, 'client')).toEqual([
      'Sample Teachers Pension Plan',
      'Trial County Retirement System',
    ]);
  });

  it('deals with a number in their name, and with the heading "Deal"', () => {
    const reading = read(
      'Deals',
      `
      Deal | Sponsor | Stage | Received
      Project 41 | Trial Meridian Partners | Sourced | 2026-11-03
      Demo Orchard 2 | Mock Ridge Capital | IC | 2026-09-30
      3Q Sample Foods | Demo Quay Partners | Sourced | 2026-10-14
      `,
    );
    expect(namesOn(reading, 'name')).toEqual(['Project 41', 'Demo Orchard 2', '3Q Sample Foods']);
  });

  it('people of any name', () => {
    const reading = read(
      'People',
      `
      Name | Sponsor | Title | Email
      Mark Sample | Trial Meridian Partners | Partner | mark@example.com
      Penny Demo | Mock Ridge Capital | Principal | penny@example.com
      `,
    );
    expect(namesOn(reading, 'fullName')).toEqual(['Mark Sample', 'Penny Demo']);
  });

  it('a first closing under the name of its vehicle', () => {
    const reading = read(
      'Vehicles',
      `
      Vehicle | Type | Vintage | First close
      Sample Harbour Co-Invest II | Co-invest fund | 2022 | 2022-03-31
      Trial Teachers SMA | Client separately managed account | 2023 | 2023-06-30
      `,
    );
    expect(namesOn(reading, 'vehicle')).toEqual([
      'Sample Harbour Co-Invest II',
      'Trial Teachers SMA',
    ]);
  });
});
