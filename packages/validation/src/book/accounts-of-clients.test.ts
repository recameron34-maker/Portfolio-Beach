import type { BookKind } from '@pb/contracts';
import { describe, expect, it } from 'vitest';
import { drawnSheet, readSheets, rowLines, saidLines, sheetOf } from './fixtures.js';
import type { BookFileReading } from './reading.js';

/*
 * The figures of a client in one of our vehicles are no figures of an investment. Read as those,
 * "Sample Teachers Pension Plan" was a company with a value, and "Flows between SBCI II and its
 * clients" one that had paid us.
 */

type Drawn = readonly [is: string, tab: string, lines: string, file?: string];
const read = ([, tab, lines, file]: Drawn): BookFileReading =>
  readSheets(drawnSheet(tab, `\n${lines.trim()}\n`), [], file ?? 'Sample file.xlsx');

const OF_CLIENTS: readonly Drawn[] = [
  [
    'the account of one client, as its administrator sends it',
    'Capital account',
    `Sample Harbor Fund of Funds V | |
Capital account of Sample Teachers Pension Plan, 30 September 2026 (USD) | |
 | |
 | Quarter | Since inception
Opening balance | 31,200,000 |
Contributions | 2,000,000 | 33,500,000
Distributions | (900,000) | (4,100,000)
Net gain | 1,150,000 | 4,050,000
Closing balance | 33,450,000 | 33,450,000`,
    'Sample Teachers capital account Q3 2026.xlsx',
  ],
  [
    'the values of each client at each quarter end',
    'NAV by client',
    `Sample Harbor Fund of Funds IV: NAV by client (US$ millions) | | |
 | | |
Client | 31-Dec-25 | 31-Mar-26 | 30-Jun-26
Sample Teachers Pension Plan | 67.4 | 66.9 | 66.5
Trial County Retirement System | 50.5 | 50.2 | 49.9
Mock Bishop Insurance | 67.3 | 66.8 | 66.6`,
  ],
  [
    'the capital accounts of a vehicle, as they are exported',
    'Capital export',
    `Vehicle | Investor | Beginning capital | Contributions | Distributions | Mgmt fee | P&L | Ending capital | Period end
Sample Beach Co-Invest II, L.P. | Sample Teachers Retirement Plan | 48,650,000 | 1,650,000 | (1,026,316) | (142,500) | 1,063,500 | 50,194,684 | 2026-09-30
Sample Beach Co-Invest II, L.P. | Mock County Pension Fund | 19,460,000 | 660,000 | (410,526) | (57,000) | 425,400 | 20,077,874 | 2026-09-30`,
    'Capital export.csv',
  ],
  [
    'the same page of the accounts, with nothing over the names',
    'Q3 2026',
    `Sample Beach Co-Invest II, L.P. | | | | |
Changes in partners' capital by partner, quarter ended 30 September 2026 | | | | |
 | | | | |
 | Beginning capital | Contributions | Distributions | Net income (loss) | Ending capital
Sample Teachers Retirement Plan | 48,650,000 | 1,650,000 | (1,026,316) | 921,000 | 50,194,684
Mock County Pension Fund | 19,460,000 | 660,000 | (410,526) | 368,400 | 20,077,874`,
  ],
  [
    'what came in from clients for a call of our own',
    'Receipts',
    `Date | Client | Amount | Wire ref
2026-10-19 | Sample Teachers Retirement Plan | 4,934,210.53 | 26-1019A
2026-10-19 | Mock County Pension Fund | 1,973,684.21 | 26-1019C`,
    'Call 7 receipts.xlsx',
  ],
  [
    'payments both ways between a vehicle and its clients',
    'Flows',
    `Flows between SBCI II and its clients (USD) | | |
 | | |
Date | Client | Type | Amount
2022-04-01 | Sample Teachers Retirement Plan | Contribution | 7,500,000
2025-04-15 | Sample Teachers Retirement Plan | Distribution | 1,280,000`,
  ],
  [
    'the payments behind the net return of a vehicle',
    'Net IRR',
    `Sample Beach Co-Invest II, L.P. - net IRR to clients | | | |
 | | | |
Date | Client contributions | Client distributions | NAV after carry | Net flow
2022-04-14 | (19,000,000) | | | (19,000,000)
2023-07-14 | | 900,000 | | 900,000
2026-09-30 | | | 118,400,000 | 118,400,000`,
  ],
  [
    'payments both ways that only the title gives to clients',
    'Payments',
    `Flows between SBCI II and its clients (USD) | |
 | |
Date | Type | Amount
2022-04-01 | Contribution | 7,500,000
2025-04-15 | Distribution | 1,280,000`,
  ],
  [
    'the payments of one client, whose name only the file has',
    'Flows',
    `Calls and distributions of the last twelve months (US$) | | | |
 | | | |
Date | Vehicle | Type | Amount | Notice
2025-12-10 | Sample Harbor Fund of Funds V | Capital call | 7,500,000 | No. 2
2026-03-18 | Sample Harbor Co-Invest II | Distribution | 1,900,000 | No. 5`,
    'Sample Teachers Q3 2026 pack.xlsx',
  ],
  [
    'the totals of one client',
    'Summary',
    `Total commitment | $150.0m
Contributed | $92.0m
Distributed | $40.3m
Net asset value | $94.9m
Net TVPI | 1.47x
Net IRR | 14.6%`,
    'Sample Teachers Q3 2026 pack.xlsx',
  ],
  [
    'the values of clients whose names have no form',
    'NAV',
    `Client | Vehicle | NAV | As of
Trial Harbor | Sample Beach Co-Invest II | 12,500,000 | 2026-09-30
Mock Lantern | Sample Beach Co-Invest II | 8,100,000 | 2026-09-30`,
  ],
];

describe('the accounts of clients', () => {
  it.each(OF_CLIENTS.map((one) => [one[0], one] as const))('are left out: %s', (_is, one) => {
    const reading = read(one);
    expect(rowLines(reading)).toEqual([]);
    expect(sheetOf(reading)).toMatchObject({ use: false, kind: null });
    expect(saidLines(sheetOf(reading))).toEqual([
      expect.stringMatching(
        // Under dates, under-dates.ts says it: "Its rows are clients. The portal records what ...".
        /^(?:note.*: .*clients.*\. The book keeps what a client has committed to a vehicle, and neither the value nor the payments of one|warning: Its rows are clients\. .*), so nothing on it is read\./,
      ),
    ]);
  });

  it('are known by the column or by the title, which is said', () => {
    const ofValue = OF_CLIENTS.find(([, tab]) => tab === 'NAV');
    expect(saidLines(sheetOf(read(ofValue!)))[0]).toMatch(
      /^note A1: Column A, "Client", names clients, such as "Trial Harbor"\. /,
    );
    const ofNetReturn = OF_CLIENTS.find(([, tab]) => tab === 'Net IRR');
    expect(saidLines(sheetOf(read(ofNetReturn!)))[0]).toMatch(
      /^note: The title .* says "net IRR to clients", so these are the figures of clients\. /,
    );
  });

  it('are read as what a person says they are', () => {
    const [, tab, lines] = OF_CLIENTS[4]!;
    const reading = readSheets(drawnSheet(tab, `\n${lines}\n`), [
      { sheet: tab, use: true, kind: 'cash_flow' },
    ]);
    expect(rowLines(reading)).toHaveLength(2);
    // The tab is still no company, and neither is a client.
    expect(JSON.stringify(reading.rows)).not.toContain('"company":"Sample Teachers');
  });

  it('are left alone once a person has said what a column holds', () => {
    const [, tab, lines] = OF_CLIENTS[1]!;
    const reading = readSheets(drawnSheet(tab, `\n${lines}\n`), [
      { sheet: tab, use: true, columns: { A: 'company' } },
    ]);
    expect(saidLines(sheetOf(reading)).join('\n')).not.toContain('names clients');
    expect(rowLines(reading).length).toBeGreaterThan(0);
  });
});

describe('the people of a client', () => {
  const PEOPLE = `Name | Role | Email | Gets
Sample Ortega | Director | ortega@example.com | Pack and notices
Sample Whitlock | Investment officer | whitlock@example.com | Pack`;

  it.each([
    ['the name of the file', 'People', PEOPLE, 'Sample Teachers Q3 2026 pack.xlsx'],
    [
      'The title',
      'People',
      `Sample Teachers Pension Plan: who gets the pack | | |\n${PEOPLE}`,
      'Pack.xlsx',
    ],
    ['the name of the sheet', 'Demo University Endowment', PEOPLE, 'Pack.xlsx'],
  ])('are not offered with the client as their sponsor: %s', (from, tab, lines, file) => {
    const reading = read(['people', tab, lines, file]);
    expect(rowLines(reading)).toEqual([]);
    expect(sheetOf(reading)).toMatchObject({ use: false, kind: null });
    const [said = ''] = saidLines(sheetOf(reading));
    expect(said.toLowerCase()).toContain(from.toLowerCase());
    expect(said).toMatch(
      /^note: .* says ".*", so these are people at a client\. The people in the book are those at sponsors, so nothing on it is read\. If /,
    );
  });

  it.each([
    ['of a sponsor that the title names', 'People at Example Growth Partners', 'People.xlsx'],
    ['of nobody the sheet names, which is asked', 'Who to call', 'People.xlsx'],
    ['of a sponsor who looks after its investors', 'Investor relations contacts', 'IR.xlsx'],
  ])('are told apart from those %s', (_is, title, file) => {
    const reading = read(['people', 'People', `${title} | | |\n${PEOPLE}`, file]);
    expect(sheetOf(reading)).toMatchObject({ use: true, kind: 'contact' });
    expect(rowLines(reading)).toHaveLength(2);
  });

  it('are read with the sponsor of each where a column gives it, whatever the file is called', () => {
    const reading = read([
      'people',
      'People',
      `Name | Sponsor | Title | Email
Sample Morgan | Example Growth Partners | Partner | morgan@example.com
Sample Casey | Trial Maple Capital | Principal | casey@example.com`,
      'Sample Teachers Q3 2026 pack.xlsx',
    ]);
    expect(rowLines(reading)).toHaveLength(2);
  });
});

/** Records that name a client, or something that sounds like one, each with what its rows are. */
const RECORDS: readonly (readonly [kind: BookKind, rows: number, ...drawn: Drawn])[] = [
  [
    'client_commitment',
    2,
    'what each client committed, with its value beside it',
    'Commitments',
    `Client | Vehicle | Commitment | Contributed | Distributed | NAV
Sample Teachers Pension Plan | Sample Beach Co-Invest II | 75,000,000 | 40,000,000 | 5,000,000 | 48,000,000
Mock County Pension Fund | Sample Beach Co-Invest II | 30,000,000 | 16,000,000 | 2,000,000 | 19,000,000`,
  ],
  [
    'commitment',
    2,
    'commitments to funds made for a client',
    'Programme',
    `Client | Vehicle | Fund | Commitment | Paid in | NAV | As of
Sample Teachers Pension Plan | Demo Pension SMA | Example Growth Partners IV | 25,000,000 | 12,000,000 | 14,100,000 | 2026-09-30
Sample Teachers Pension Plan | Demo Pension SMA | Trial Maple Fund II | 10,000,000 | 4,000,000 | 4,600,000 | 2026-09-30`,
  ],
  [
    'cash_flow',
    2,
    'payments of a client to funds',
    'Flows',
    `Date | Client | Fund | Vehicle | Type | Amount
2026-03-15 | Sample Teachers Pension Plan | Example Growth Partners IV | Demo Pension SMA | Capital call | 2,500,000
2026-06-12 | Sample Teachers Pension Plan | Trial Maple Fund II | Demo Pension SMA | Distribution | 400,000`,
  ],
  [
    'statement',
    2,
    'the accounts funds send us',
    'PCAPs',
    `Fund | Vehicle | Opening balance | Contributions | Distributions | Net gain | Closing balance | Period end
Example Growth Partners IV | Sample Harbor Fund of Funds V | 12,000,000 | 500,000 | (250,000) | 640,000 | 12,890,000 | 2026-09-30
Trial Maple Fund II | Sample Harbor Fund of Funds V | 4,000,000 | 0 | 0 | 120,000 | 4,120,000 | 2026-09-30`,
  ],
  [
    'holding',
    2,
    'what an account of one client holds',
    'Schedule',
    `Sample Teachers SMA: schedule of investments, 30 September 2026 | | |
Company | Cost | Fair value | MOIC
Trial Cedar Holdings | 25,000,000 | 31,000,000 | 1.24x
Trial Larkspur Software | 12,000,000 | 18,000,000 | 1.50x`,
    'Sample Teachers Q3 2026 pack.xlsx',
  ],
  [
    'quarter',
    1,
    'the figures of a company in the pack of a client',
    'Trial Cedar Holdings',
    `Trial Cedar Holdings, quarter ended 30 September 2026 (USD) |
LTM revenue | 310,000,000
LTM EBITDA | 42,000,000
Net debt | 228,100,000`,
    'Sample Teachers Q3 2026 pack.xlsx',
  ],
  [
    'cash_flow',
    2,
    'the payments of one company',
    'Flows',
    `Trial Cedar Holdings: cash flows | |
Date | Type | Amount
2022-04-14 | Capital call | 18,500,000
2025-03-28 | Distribution | 3,400,000`,
  ],
  [
    'cash_flow',
    2,
    'what one company paid its investors, and we are one of them',
    'Payments',
    `Trial Cedar Holdings: distributions to investors | |
Date | Type | Amount
2025-03-28 | Distribution | 3,400,000
2026-03-27 | Distribution | 1,100,000`,
  ],
  [
    'client_commitment',
    2,
    'what each client promised, beside what it has paid in',
    'Calls to clients',
    `Sample Beach Co-Invest II, L.P. - contributions by client | | | | |
 | | | | |
 | | Call 1 | Call 2 | Total called | Remaining
Client | Commitment | 2022-04-08 | 2022-10-28 | |
Sample Teachers Retirement Plan | 75,000,000 | 7,500,000 | 4,875,000 | 12,375,000 | 62,625,000
Mock County Pension Fund | 30,000,000 | 3,000,000 | 1,950,000 | 4,950,000 | 25,050,000`,
  ],
  [
    'mark',
    3,
    'values of companies whose trade is that of a client',
    'Marks',
    `Company | Fair value | As of
Trial Pension Services Ltd | 41,500,000 | 2026-09-30
Mock Insurance Brokers Group | 18,200,000 | 2026-09-30
Demo Foundation Software | 9,700,000 | 2026-09-30`,
  ],
  [
    'client',
    2,
    'the clients',
    'Clients',
    `Client | Type | Client since
Sample Teachers Pension Plan | Public pension | 2015
Demo University Endowment | Endowment | 2018`,
  ],
  [
    'client_commitment',
    2,
    'what a client committed to each vehicle',
    'By vehicle',
    `Sample Teachers Pension Plan: accounts by vehicle | |
Vehicle | Vintage | Commitment
Sample Harbor Fund of Funds IV | 2018 | 50.0
Sample Harbor Fund of Funds V | 2025 | 75.0`,
  ],
];

describe('a record that names a client', () => {
  it.each(
    RECORDS.map(([kind, rows, ...drawn]) => [`${kind}, ${drawn[0]}`, kind, rows, drawn] as const),
  )('is read as before: %s', (_is, kind, rows, drawn) => {
    const reading = read(drawn);
    expect(sheetOf(reading)).toMatchObject({ use: true, kind });
    expect(rowLines(reading)).toHaveLength(rows);
  });
});
