import { describe, expect, it } from 'vitest';
import { drawnSheet, readSheets, sheetOf, skippedLines } from './fixtures.js';
import type { BookFileReading } from './reading.js';

/*
 * What clients committed, with the clients across the top (decision 0041, D51): a line for each
 * vehicle, or for each closing of one. The vehicles went on record and what was committed did not,
 * and a client was called "60.0". Every name is made up.
 */

const read = (tab: string, lines: string, file = 'Book Q3 2026.xlsx'): BookFileReading =>
  readSheets([drawnSheet(tab, lines)], [], file, '2026-12-23');
const signed = ({ rows }: BookFileReading): string[] =>
  rows.map(({ kind, values }) => {
    const { vehicle, client, committed, closingNumber, commitmentDate } = values;
    return [
      ...(kind === 'client_commitment' ? [] : [kind]),
      vehicle,
      client,
      committed,
      closingNumber === undefined || closingNumber === null ? null : `closing ${closingNumber}`,
      commitmentDate,
    ]
      .filter((one) => one !== undefined && one !== null)
      .join(' | ');
  });
const said = (reading: BookFileReading, tab: string): string =>
  sheetOf(reading, tab)
    .findings.map(({ message }) => message)
    .join('\n');
const asked = (reading: BookFileReading, tab: string): string[] =>
  sheetOf(reading, tab).needs.map(({ field }) => field);

const TWO_BY_TWO = [
  'Sample Beach Co-Invest II | Demo Teachers Pension | 60000000.00',
  'Sample Beach Co-Invest III | Demo Teachers Pension | 100000000.00',
  'Sample Beach Co-Invest II | Mock Insurance Group | 50000000.00',
  'Sample Beach Co-Invest III | Mock Insurance Group | 60000000.00',
];

describe('a line for each vehicle and a column for each client', () => {
  it('gives one commitment for each amount, and asks for the day once', () => {
    const reading = read(
      'Commitments',
      `
      Client commitments by vehicle, USD m

      Vehicle | Demo Teachers Pension | Mock Insurance Group | Example University Endowment | Total
      Sample Beach Co-Invest II | 60.0 | 50.0 | 20.0 | 130.0
      Sample Beach Co-Invest III | 100.0 | 60.0 | - | 160.0
      Total | 160.0 | 110.0 | 20.0 | 290.0
      `,
    );
    expect(sheetOf(reading, 'Commitments')).toMatchObject({
      use: true,
      kind: 'client_commitment',
    });
    expect(signed(reading)).toEqual([
      ...TWO_BY_TWO,
      'Sample Beach Co-Invest II | Example University Endowment | 20000000.00',
    ]);
    expect(asked(reading, 'Commitments')).toEqual(['commitmentDate']);
    expect(said(reading, 'Commitments')).toContain(
      'Column E, "Total", is not read: it adds up the columns of the clients.',
    );
  });

  it.each([
    ['a word over them all', 'Commitments', '| Client | |', 'Vehicle'],
    ['another word', 'Commitments', '| INVESTORS | |', 'Fund'],
    ['the title', 'LP commitments, USD m', '', 'Vehicle'],
    ['their own form, with nothing over them', 'Commitments, USD m', '', 'Vehicle'],
    ['their own form, beside a corner with no word', 'Commitments', '', ''],
  ])('knows whose the names are by %s', (_, title, over, corner) => {
    const reading = read(
      'Commitments',
      `
      ${title}
      ${over}
      ${corner} | Demo Teachers Pension | Mock Insurance Group
      Sample Beach Co-Invest II | 60,000,000 | 50,000,000
      Sample Beach Co-Invest III | 100,000,000 | 60,000,000
      `,
    );
    expect(signed(reading)).toEqual(TWO_BY_TWO);
  });

  it.each([
    [
      'under a total',
      '      Total | | 160,000,000 | 110,000,000 | 270,000,000\n',
      'It stands under the total.',
    ],
    ['without one', '', 'It gives percentages, where the other rows give amounts.'],
  ])('leaves out the block that gives the same in percent, %s', (_, total, reason) => {
    const reading = read(
      'Matrix',
      `
      Client commitments by vehicle, USD

      Vehicle | Final close | Demo Teachers Pension | Mock Insurance Group | Total
      Sample Beach Co-Invest II | 2021-12-17 | 60,000,000 | 50,000,000 | 110,000,000
      Sample Beach Co-Invest III | 2025-03-31 | 100,000,000 | 60,000,000 | 160,000,000
${total}
      In % of the vehicle
      Sample Beach Co-Invest II | | 54.5% | 45.5% | 100%
      Sample Beach Co-Invest III | | 62.5% | 37.5% | 100%
      `,
    );
    expect(signed(reading)).toEqual(TWO_BY_TWO);
    expect(asked(reading, 'Matrix')).toEqual(['commitmentDate']);
    expect(skippedLines(sheetOf(reading, 'Matrix')).join('\n')).toContain(reason);
  });

  it('says that a column of several clients together names none', () => {
    const reading = read(
      'Commitments',
      `
      Client commitments, USD
      Vehicle | Demo Teachers Pension | Mock Insurance Group | Other clients | Total
      Sample Beach Co-Invest II | 60,000,000 | 50,000,000 | 5,000,000 | 115,000,000
      Sample Beach Co-Invest III | 100,000,000 | 60,000,000 | 10,000,000 | 170,000,000
      `,
    );
    expect(signed(reading)).toEqual(TWO_BY_TWO);
    expect(said(reading, 'Commitments')).toContain(
      'Column D, "Other clients", is not read: it names no client. It holds 2 cells.',
    );
  });
});

describe('a line for each closing and a column for each client', () => {
  const THREE = [
    'Demo Teachers Pension | 75000000.00 | closing 1',
    'Demo Teachers Pension | 25000000.00 | closing 2',
    'Mock Insurance Group | 40000000.00 | closing 1',
    'Mock Insurance Group | 20000000.00 | closing 3',
  ].map((line) => `Sample Beach Co-Invest III | ${line}`);
  const DAYS = ['2024-03-28', '2024-09-27', '2024-03-28', '2025-03-31'];

  it('gives each amount with the number and the day of its closing', () => {
    const reading = read(
      'Closings',
      `
      Sample Beach Co-Invest III - commitments by closing
      US$ millions

      Closing | Date | Demo Teachers Pension | Mock Insurance Group | Closing total | Cumulative
      First close | 2024-03-28 | 75.0 | 40.0 | 115.0 | 115.0
      Second close | 2024-09-27 | 25.0 | | 25.0 | 140.0
      Final close | 2025-03-31 | | 20.0 | 20.0 | 160.0
      Total | | 100.0 | 60.0 | 160.0 |
      Share of vehicle | | 62.5% | 37.5% | 100% |
      The 2% of the general partner comes on top and is not shown.
      `,
      'Co-Invest III closings.xlsx',
    );
    expect(signed(reading)).toEqual(THREE.map((line, i) => `${line} | ${DAYS[i]}`));
    expect(asked(reading, 'Closings')).toEqual([]);
    expect(said(reading, 'Closings')).toContain(
      'Column E, "Closing total", is not read: it adds up the columns of the clients.',
    );
  });

  it.each([
    ['behind its name', 'Closing', '(28 March 2024)', '(27 September 2024)', '(31 March 2025)'],
    ['after a dash', '', '- 28/03/2024', '- 27/09/2024', '- 31/03/2025'],
  ])('takes the day of each closing that stands %s', (_, corner, one, two, three) => {
    const reading = read(
      'SBCI III',
      `
      Sample Beach Co-Invest III: LP commitments (USD m)
      ${corner} | Demo Teachers Pension | Mock Insurance Group | Total
      First close ${one} | 75.0 | 40.0 | 115.0
      Second close ${two} | 25.0 | - | 25.0
      Final close ${three} | - | 20.0 | 20.0
      `,
    );
    expect(signed(reading)).toEqual(THREE.map((line, i) => `${line} | ${DAYS[i]}`));
  });

  it('takes the day of a line that has nothing else', () => {
    const reading = read(
      'SBCI III',
      `
      Sample Beach Co-Invest III: LP commitments (USD m)
      Closing date | Demo Teachers Pension | Mock Insurance Group | Total
      2024-03-28 | 75.0 | 40.0 | 115.0
      2024-09-27 | 25.0 | - | 25.0
      2025-03-31 | - | 20.0 | 20.0
      `,
    );
    expect(signed(reading)).toEqual(
      THREE.map((line, i) => `${line.replace(/ \| closing \d$/, '')} | ${DAYS[i]}`),
    );
    expect(asked(reading, 'SBCI III')).toEqual([]);
  });

  it('says why one day is asked for where no closing has its own', () => {
    const reading = read(
      'SBCI III',
      `
      Sample Beach Co-Invest III: LP commitments (USD m)
      Closing | Demo Teachers Pension | Mock Insurance Group | Total
      1st closing | 75.0 | 40.0 | 115.0
      2nd closing | 25.0 | - | 25.0
      Final closing | - | 20.0 | 20.0
      `,
    );
    expect(signed(reading)).toEqual(THREE);
    expect(sheetOf(reading, 'SBCI III').needs).toMatchObject([
      {
        field: 'commitmentDate',
        reason:
          'No day stands with the closings, and a client commitment that is not on record yet needs one. Write the day of each closing in a column beside its name and add the file again, or give the day here if it is the same for them all.',
      },
    ]);
  });

  it('begins again with each vehicle', () => {
    const reading = read(
      'Closings',
      `
      Client commitments by closing (USD m)
      Vehicle | Closing | Demo Teachers Pension | Mock Insurance Group
      Sample Beach Co-Invest II | First close | 50.0 | 40.0
      Sample Beach Co-Invest II | Final close | - | 20.0
      Sample Beach Co-Invest III | First close | 75.0 | 40.0
      Sample Beach Co-Invest III | Second close | 25.0 | -
      Sample Beach Co-Invest III | Final close | - | 20.0
      `,
    );
    expect(signed(reading)).toEqual([
      'Sample Beach Co-Invest II | Demo Teachers Pension | 50000000.00 | closing 1',
      THREE[0],
      THREE[1],
      'Sample Beach Co-Invest II | Mock Insurance Group | 40000000.00 | closing 1',
      'Sample Beach Co-Invest II | Mock Insurance Group | 20000000.00 | closing 2',
      THREE[2],
      THREE[3],
    ]);
  });

  it.each([
    ['by its day', 'Final close', '2027-03-31'],
    ['by its name', 'Final close (expected)', ''],
  ])('leaves out a closing that is still to come, %s', (_, name, day) => {
    const reading = read(
      'SBCI III',
      `
      Sample Beach Co-Invest III: LP commitments (USD m)
      Closing | Date | Demo Teachers Pension | Mock Insurance Group
      First close | 2024-03-28 | 75.0 | 40.0
      Second close | 2024-09-27 | 25.0 | -
      ${name} | ${day} | - | 20.0
      `,
    );
    expect(signed(reading)).toEqual([0, 1, 2].map((i) => `${THREE[i]} | ${DAYS[i]}`));
    expect(skippedLines(sheetOf(reading, 'SBCI III')).join('\n')).toContain(
      'It is of a closing still to come, and what is expected of one is not on record.',
    );
  });

  it('reads nothing where every closing is still to come', () => {
    const reading = read(
      'SBCI IV',
      `
      Sample Beach Co-Invest IV: LP commitments (USD m)
      Closing | Demo Teachers Pension | Mock Insurance Group
      First close (target) | 75.0 | 40.0
      Second close (target) | - | 20.0
      `,
    );
    expect(sheetOf(reading, 'SBCI IV').use).toBe(false);
    expect(said(reading, 'SBCI IV')).toContain(
      'Every closing on it is still to come, and what is expected of one is not on record',
    );
  });
});

describe('what had been committed in all until each closing', () => {
  const lines = (rows: readonly string[], corner = 'Closing'): string => `
      Sample Beach Co-Invest III: LP commitments (USD m)
      ${corner} | Demo Teachers Pension | Mock Insurance Group
      ${rows.join('\n      ')}
      `;
  const NAMES = ['First close | 75.0 | 40.0', 'Second close | 100.0 | 40.0'];

  it.each([
    ['closings', 'closing', [...NAMES, 'Final close | 100.0 | 60.0'], 'Closing'],
    [
      'days',
      'day',
      ['2024-03-28 | 75.0 | 40.0', '2024-09-27 | 100.0 | 40.0', '2025-03-31 | 100.0 | 60.0'],
      'Date',
    ],
    [
      'days, the last one first',
      'day',
      ['2025-03-31 | 100.0 | 60.0', '2024-09-27 | 100.0 | 40.0', '2024-03-28 | 75.0 | 40.0'],
      'Date',
    ],
  ])('is not counted again and again: %s', (_, each, rows, corner) => {
    const reading = read('SBCI III', lines(rows, corner));
    expect(reading.rows).toEqual([]);
    expect(said(reading, 'SBCI III')).toContain(
      `No amount falls from one ${each} to the next, so each can be what had been committed in all until then, and would be counted again.`,
    );
  });

  it('is what was signed at each where a line adds them up', () => {
    const rows = [...NAMES, 'Total | 175.0 | 80.0'];
    expect(signed(read('SBCI III', lines(rows)))).toHaveLength(4);
  });
});

describe('the accounts of clients, with their names across', () => {
  const FLOWS = `
      2025-03-14 | -9000000 | -7500000 | -200000
      2025-07-02 | -1000000 | | -100000
      2026-02-19 | 4000000 | 2000000 | 100000
      `;

  it.each([
    [
      'payments, by the form of most names',
      'Payments, USD',
      'Date | Demo Teachers Pension | Example University Endowment | Mock Insurance Group',
      FLOWS,
    ],
    [
      'payments, by one name and the title',
      'Capital account flows, USD',
      'Date | Demo Teachers Pension | Mock Insurance Group | Sample Family Holding',
      FLOWS,
    ],
    [
      'a line for each figure of an account',
      'Sample Beach Co-Invest III - capital accounts, USD',
      '| Demo Teachers Pension | Mock Insurance Group | Total',
      `
      Contributed | 60,000,000 | 50,000,000 | 110,000,000
      Distributed | 10,000,000 | 5,000,000 | 15,000,000
      NAV | 70,000,000 | 61,000,000 | 131,000,000
      `,
    ],
  ])('are no companies and are left out in words: %s', (_, title, across, rows) => {
    const reading = read('Data', `\n      ${title}\n      ${across}${rows}`);
    expect(reading.rows).toEqual([]);
    expect(said(reading, 'Data')).toContain(
      'names clients, such as "Demo Teachers Pension". The book keeps what a client has committed to a vehicle, and neither the value nor the payments of one',
    );
  });

  it('are not those of our companies, one of them an insurer', () => {
    const across = 'Date | Trial Cedar Holdings | Mock Birch Foods | Demo Life Insurance Company';
    const reading = read('Data', `\n      Cash flows, USD\n      ${across}${FLOWS}`);
    expect(
      new Set(reading.rows.map(({ kind, values: { company } }) => `${kind} ${company}`)),
    ).toEqual(
      new Set([
        'cash_flow Trial Cedar Holdings',
        'cash_flow Mock Birch Foods',
        'cash_flow Demo Life Insurance Company',
      ]),
    );
  });

  it('are not our own accounts with the funds of sponsors', () => {
    const reading = read(
      'Sheet1',
      `
      Capital accounts at 30 September 2026
      Fund | Contributed | Distributed | NAV
      Example Growth Partners IV | 60,000,000 | 50,000,000 | 110,000,000
      Demo Teachers Growth Fund | 10,000,000 | 5,000,000 | 15,000,000
      Trial Buyout Fund VI | 10,000,000 | 5,000,000 | 15,000,000
      `,
    );
    expect(reading.rows.map(({ kind, values: { fund } }) => `${kind} ${fund}`)).toEqual([
      'statement Example Growth Partners IV',
      'statement Demo Teachers Growth Fund',
      'statement Trial Buyout Fund VI',
    ]);
  });
});

describe('what stands beside clients and closings and is neither', () => {
  it('leaves out what each closing came to, with the number of clients beside it', () => {
    for (const clients of ['Clients', 'Investors']) {
      const reading = read(
        'Closings',
        `
        Closings of Sample Beach Co-Invest III
        Closing | Date | Amount ($m) | ${clients}
        First close | 2024-03-28 | 115.0 | 3
        Second close | 2024-09-27 | 55.0 | 2
        Final close | 2025-03-31 | 20.0 | 1
        `,
      );
      expect(reading.rows).toEqual([]);
      expect(said(reading, 'Closings')).toContain(
        'Column A, "Closing", gives the closings of a vehicle, such as "First close", and each amount is of all clients together.',
      );
    }
  });

  it('does not take the funds that share a deal for clients of ours', () => {
    const reading = read(
      'Syndicate',
      `
      Investor commitments, Trial Cedar Holdings, USD m
      Tranche | Example Growth Partners IV | Trial Capital | Demo Ventures Fund II | Total
      Common | 10.0 | 15.0 | 5.0 | 30.0
      Preferred | 20.0 | 25.0 | 10.0 | 55.0
      `,
    );
    expect(reading.rows).toEqual([]);
  });

  it('keeps a client that is called a fund', () => {
    const reading = read(
      'Commitments',
      `
      Investor commitments by vehicle, USD m
      Vehicle | Placeholder Pension | Sample Sovereign Fund | Trial Family Office | Total
      Sample Beach Co-Invest I | 10.0 | 15.0 | 5.0 | 30.0
      Sample Beach Co-Invest II | 20.0 | 25.0 | 10.0 | 55.0
      `,
    );
    expect(new Set(reading.rows.map(({ values: { client } }) => client))).toEqual(
      new Set(['Placeholder Pension', 'Sample Sovereign Fund', 'Trial Family Office']),
    );
  });
});

describe('tables that are none of these', () => {
  const kindOf = (tab: string, lines: string): string | null => sheetOf(read(tab, lines), tab).kind;

  it('keeps the commitments of our vehicles to funds of sponsors', () => {
    const reading = read(
      'Commitments',
      `
      Commitments to funds, USD m
      Vehicle | Example Growth Partners IV | Trial Buyout Fund VI | Total
      Sample Beach Fund of Funds I | 10.0 | 15.0 | 25.0
      Sample Beach Fund of Funds II | 20.0 | 25.0 | 45.0
      `,
    );
    expect(reading.rows.map(({ kind, values: { fund } }) => `${kind} ${fund}`)).toEqual([
      'commitment Example Growth Partners IV',
      'commitment Example Growth Partners IV',
      'commitment Trial Buyout Fund VI',
      'commitment Trial Buyout Fund VI',
    ]);
  });

  it('keeps the days of commitments to funds, and not the same commitment at each quarter end', () => {
    const lines = (rows: string): string => `
      Sample Beach Fund of Funds I: commitments to funds, USD m
      Date | Example Growth Partners IV | Trial Buyout Fund VI
      ${rows}
      `;
    const signedOn = read('SBFF I', lines('2024-03-28 | 10.0 | -\n      2024-09-27 | - | 25.0'));
    expect(
      signedOn.rows.map(({ values: { fund, commitmentDate } }) => [fund, commitmentDate]),
    ).toEqual([
      ['Example Growth Partners IV', '2024-03-28'],
      ['Trial Buyout Fund VI', '2024-09-27'],
    ]);
    const atEach = read(
      'SBFF I',
      lines('2024-03-31 | 10.0 | 25.0\n      2024-06-30 | 10.0 | 25.0'),
    );
    expect(atEach.rows).toEqual([]);
  });

  it.each([
    [
      'companies across, one of them an insurer',
      'Cost by vehicle, USD m, 30 September 2026',
      'Trial Cedar Holdings | Demo Life Insurance Company | Mock Quartz Software',
    ],
    [
      'the capital accounts of clients',
      'Capital accounts of our clients at 30 September 2026, USD m',
      'Demo Teachers Pension | Mock Insurance Group | Example University Endowment',
    ],
    ['names that say nothing', 'Commitments, USD m', 'Sample Vault | Trial Alder | Demo Quartz'],
    [
      'our own vehicles beside other vehicles of ours',
      'Commitments, USD m',
      'Sample Beach CV I | Sample Beach CV II | Sample Beach Credit I',
    ],
  ])('takes nothing for a commitment of a client: %s', (_, title, across) => {
    const reading = read(
      'Book',
      `
      ${title}
      Vehicle | ${across} | Total
      Sample Beach Co-Invest I | 10.0 | 15.0 | 5.0 | 30.0
      Sample Beach Co-Invest II | 20.0 | 25.0 | 10.0 | 55.0
      `,
    );
    expect(reading.rows.filter(({ kind }) => kind === 'client_commitment')).toEqual([]);
  });

  it('leaves out the part of each client in an investment', () => {
    const reading = read(
      'Look-through',
      `
      Client commitments by investment, USD m
      Company | Demo Teachers Pension | Mock Insurance Group | Total
      Trial Cedar Holdings, Inc. | 10.0 | 15.0 | 25.0
      Demo Quartz Software, LLC | 20.0 | 25.0 | 45.0
      `,
    );
    expect(reading.rows.filter(({ kind }) => kind === 'client_commitment')).toEqual([]);
  });

  it('keeps a plan of commitments by year', () => {
    expect(
      kindOf(
        'Plan',
        `
        Commitment plan, USD m
        Strategy | 2027 | 2028 | 2029
        Buyout | 40.0 | 45.0 | 50.0
        Growth | 20.0 | 20.0 | 25.0
        `,
      ),
    ).toBe('commitment_plan');
  });

  it("keeps the portal's own list of clients, with one column", () => {
    const reading = read(
      'Clients',
      `
      Client
      Placeholder Teachers Pension
      Mock City Employees Retirement System
      `,
    );
    expect(signed(reading)).toEqual([
      'client | Placeholder Teachers Pension',
      'client | Mock City Employees Retirement System',
    ]);
  });

  it('keeps the names of the companies under a stage called "Closing"', () => {
    const reading = read(
      'Pipeline',
      `
      Closing | Stage | Sector
      Trial Cedar Holdings, Inc. | Closing | Industrials
      Demo Quartz Software, LLC | Closing | Technology
      `,
    );
    expect(said(reading, 'Pipeline')).toContain('"Closing" is taken for a title of the sheet');
  });
});
