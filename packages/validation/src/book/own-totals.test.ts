import type { BookChoices } from '@pb/contracts';
import { describe, expect, it } from 'vitest';
import { drawnSheet, readSheets, rowLines, saidLines, sheetOf } from './fixtures.js';
import type { BookFileReading } from './reading.js';

/*
 * The figures of one of our vehicles, or of all we hold, by date (decision 0041, D51). They have the
 * headings of an account with a fund and no name on any row, and the reader asked which fund they
 * are of. There is none, so any answer to that question put our own total into a fund.
 */

const read = (
  name: string,
  lines: string,
  file = 'Book.xlsx',
  choices: BookChoices['sheets'] = [],
): BookFileReading => readSheets([drawnSheet(name, lines)], choices, file);
const ofVehicle = (name: string): string =>
  `warning: It gives the figures of ${name} as a whole, and the portal adds those up from its investments, so nothing on it is read. If it is an account with a fund, say so to have it read.`;
const NAMED = 'If they are of one company or one fund, say what the rows are to have them read.';

const DATES_DOWN = `
  Quarter end | Paid in | Distributed | NAV   | DPI   | TVPI  | Net IRR | Index IRR
  2026-06-30  | 151.9   | 9.5         | 213.5 | 0.06x | 1.47x | 10.0%   | 9.6%
  2026-09-30  | 151.9   | 9.5         | 217.0 | 0.06x | 1.49x | 9.9%    | 9.9%
`;
const DATES_ACROSS = `
  ($m)        | Jun-26 | Sep-26
  Paid in     | 151.9  | 151.9
  Distributed | 9.5    | 9.5
  NAV         | 213.5  | 217.0
  Net TVPI    | 1.47x  | 1.49x
`;

describe('the figures of one of our vehicles by date', () => {
  it.each([
    ['Performance', 'Sample Beach Co-Invest II: performance since inception', DATES_DOWN],
    ['Performance', 'Sample Beach Co-Invest II: performance since inception', DATES_ACROSS],
    ['SBCI II', 'Sample Beach Co-Invest II - NAV by quarter (USD)', DATES_DOWN],
    ['Summary', 'Vehicle: Sample Beach Co-Invest II', DATES_ACROSS],
    ['Key figures', 'KEY FIGURES OF SAMPLE BEACH CO-INVEST II', DATES_ACROSS],
    [
      'NAV',
      'Sample Beach Co-Invest II, NAV by quarter ($m)',
      '\nQuarter | NAV\nQ2 2026 | 213.5\nQ3 2026 | 217.0\n',
    ],
  ])('are no account with a fund: %s, %s', (tab, title, lines) => {
    const sheet = sheetOf(read(tab, `\n${title}${lines}`));
    expect(sheet.use).toBe(false);
    expect(sheet.needs).toEqual([]);
    const [said = ''] = saidLines(sheet);
    expect(said.toLowerCase()).toBe(ofVehicle('Sample Beach Co-Invest II').toLowerCase());
  });

  it('are known from the name of the tab or of the file too', () => {
    const sheet = sheetOf(read('Co-Invest II', DATES_DOWN, 'Performance Q3 2026.xlsx'));
    expect(saidLines(sheet)).toEqual([ofVehicle('Co-Invest II')]);
    const other = sheetOf(read('Performance', DATES_DOWN, 'Co-Invest II Q3 2026.xlsx'));
    expect(saidLines(other)).toEqual([
      'warning: It gives the figures of Co-Invest II as a whole, as the name of the file says, and the portal adds those up from its investments, so nothing on it is read. If it is an account with a fund, say so to have it read.',
    ]);
  });

  it('are read once a person says that they are an account', () => {
    const reading = read('Performance', `\nSample Beach Co-Invest II${DATES_DOWN}`, 'Book.xlsx', [
      { sheet: 'Performance', use: true, kind: 'statement' },
    ]);
    expect(sheetOf(reading)).toMatchObject({ use: true, kind: 'statement' });
  });
});

describe('the figures of all we hold by date', () => {
  it.each([
    [
      'Dashboard',
      `
      The quarter on one page
                      | Jun-26 | Sep-26
      NAV             | 309.4  | 311.6
      Invested        | 208.7  | 208.7
      Gross MOIC      | 1.60x  | 1.61x
      Companies held  | 11     | 11
      `,
      `warning A6: It gives the figures of several investments together, as "Companies held" in A6 says, and the record has them for each, so nothing on it is read. ${NAMED}`,
    ],
    [
      'Portfolio',
      `
      The portfolio over time ($m)
                 | Jun-26 | Sep-26
      Invested   | 208.7  | 208.7
      Fair value | 309.4  | 311.6
      `,
      `warning A1: It gives the figures of several investments together, as the title in A1 says, and the record has them for each, so nothing on it is read. ${NAMED}`,
    ],
    [
      'Key figures',
      `
      US$ millions             | 30-Sep-26 | 30-Jun-26
      Total commitments        | 250.0     | 250.0
      Contributed by investors | 226.9     | 226.9
      Net asset value          | 208.2     | 207.9
      Net IRR                  | 13.4%     | 13.5%
      `,
      `warning A3: It gives the figures of a vehicle as a whole, as "Contributed by investors" in A3 says, and the record has them for each investment, so nothing on it is read. ${NAMED}`,
    ],
    [
      'History',
      `
      As of      | # investments | Invested    | Realized   | NAV
      2026-06-30 | 11            | 208,700,000 | 25,200,000 | 309,400,000
      2026-09-30 | 12            | 214,700,000 | 25,200,000 | 311,600,000
      `,
      `warning B1: It gives the figures of several investments together, as "# investments" in B1 says, and the record has them for each, so nothing on it is read. ${NAMED}`,
    ],
    [
      'Data',
      `
      All vehicles, NAV by quarter ($m)
      Quarter | NAV
      Q2 2026 | 309.4
      Q3 2026 | 311.6
      `,
      `warning A1: It gives the figures of several investments together, as the title in A1 says, and the record has them for each, so nothing on it is read. ${NAMED}`,
    ],
  ])('are of no investment: %s', (tab, lines, said) => {
    const sheet = sheetOf(read(tab, lines, 'FoF IV Q3 2026 report backup.xlsx'));
    expect(sheet.use).toBe(false);
    expect(sheet.needs).toEqual([]);
    expect(saidLines(sheet)).toEqual([said]);
  });
});

it('takes what all investors paid for the name of no company', () => {
  const sheet = sheetOf(
    read(
      'Board',
      `
                           | 30/06/2026 | 30/09/2026
      Paid in by clients   | 208.7      | 214.7
      Paid out to clients  | 25.2       | 25.2
      Total fair value     | 309.4      | 311.6
      `,
    ),
  );
  expect(sheet.use).toBe(false);
  expect(saidLines(sheet)).toEqual([
    'note: Its rows are figures that are not recorded, such as "Paid in by clients" and "Paid out to clients", so there is nothing to record from it.',
  ]);
});

it('gives the figures of each vehicle to none of them', () => {
  const lines = `
    Quarter | Vehicle                   | NAV         | Paid in
    Q2 2026 | Sample Beach Co-Invest I  | 94,500,000  | 80,000,000
    Q2 2026 | Sample Beach Co-Invest II | 217,100,000 | 151,900,000
    Q3 2026 | Sample Beach Co-Invest I  | 95,500,000  | 80,000,000
    Q3 2026 | Sample Beach Co-Invest II | 219,100,000 | 151,900,000
  `;
  const sheet = sheetOf(read('Vehicles', lines));
  expect(sheet).toMatchObject({ use: false, needs: [] });
  expect(saidLines(sheet)).toEqual([
    `warning: It gives the figures of each vehicle as a whole, and the record has them for each investment, so nothing on it is read. ${NAMED}`,
  ]);
  // Under the name of one company each row is what a vehicle holds of it.
  const held = sheetOf(read('Trial Cedar', `\nTrial Cedar Holdings${lines}`));
  expect(held.use).toBe(true);
});

it('reads what clients committed to a vehicle beside what was called of them by date', () => {
  const sheet = sheetOf(
    read(
      'Calls to clients',
      `
      Sample Beach Co-Invest II, L.P. - contributions by client
                              |             | Call 1     | Call 2     | Total called | Remaining
      Client                  | Commitment  | 2022-04-08 | 2022-10-28 |              |
      Sample Teachers Pension | 75,000,000  | 7,500,000  | 4,875,000  | 12,375,000   | 62,625,000
      Trial Life Insurance    | 50,000,000  | 5,000,000  | 3,250,000  | 8,250,000    | 41,750,000
      Total                   | 125,000,000 | 12,500,000 | 8,125,000  | 20,625,000   | 104,375,000
      `,
    ),
  );
  expect(sheet).toMatchObject({ use: true, kind: 'client_commitment' });
  expect(sheet.needs.map(({ field }) => field)).toEqual(['commitmentDate']);
});

describe('a note to the accounts of one of our vehicles', () => {
  it.each(['Level 3 investments', 'Level III investments', 'Level three assets'])(
    'is of the vehicle, though its title says "%s"',
    (what) => {
      const reading = readSheets([
        drawnSheet(
          'Level 3',
          `
          Sample Beach Co-Invest II, L.P.
          ${what}, nine months ended 30 September 2026 (USD)

                                       | Common     | Preferred  | Total
          Balance at 1 January 2026    | 58,100,000 | 9,400,000  | 67,500,000
          Purchases                    | 4,000,000  | 0          | 4,000,000
          Change in unrealised gains   | 8,150,000  | 1,100,000  | 9,250,000
          Balance at 30 September 2026 | 70,250,000 | 10,500,000 | 80,750,000
          `,
        ),
      ]);
      expect(rowLines(reading)).toEqual([]);
      expect(saidLines(sheetOf(reading))).toEqual([
        'warning: It gives the figures of Sample Beach Co-Invest II, L.P. as a whole, and the portal adds those up from its investments, so nothing on it is read. If it is an account with a fund, say so to have it read.',
      ]);
    },
  );
});

describe('figures by date that are of an investment', () => {
  it.each([
    ['a fund in the title', 'Account', 'Example Growth Partners III', DATES_DOWN],
    [
      'a fund under the name of our vehicle',
      'Account',
      'Sample Beach Co-Invest II\n  Example Growth Partners III',
      DATES_DOWN,
    ],
    ['a fund on the tab', 'Growth III', 'Sample Beach Co-Invest II', DATES_ACROSS],
    ['a company in the title', 'Cedar', 'Trial Cedar Holdings: our position', DATES_ACROSS],
  ])('are read with the name of %s', (_, tab, title, lines) => {
    const sheet = sheetOf(read(tab, `\n${title}${lines}`));
    expect(sheet.use).toBe(true);
    expect(saidLines(sheet).join('\n')).not.toContain('as a whole');
  });

  it.each([
    ['Sample Beach Co-Invest II: capital account', 'Account'],
    ['Sample Beach Fund of Funds V, partner’s capital by quarter', 'PCAP'],
  ])('are asked about where the title says that they are an account: %s', (title, tab) => {
    const sheet = sheetOf(read(tab, `\n${title}${DATES_ACROSS}`));
    expect(sheet).toMatchObject({ use: true, kind: 'statement' });
    expect(sheet.needs.map(({ field }) => field)).toContain('fund');
  });

  it('are asked about where nothing says what they are of', () => {
    const sheet = sheetOf(read('Sheet1', DATES_DOWN));
    expect(sheet.use).toBe(true);
    expect(sheet.needs.map(({ field }) => field)).toContain('fund');
  });

  it.each([
    [
      'a name on each row',
      `
      Sample Beach Co-Invest II, 30 September 2026
      Company              | Cost       | Fair value
      Trial Cedar Holdings | 25,000,000 | 41,500,000
      Trial Birch Dental   | 10,000,000 | 9,000,000
      `,
    ],
    [
      'names over groups of dates',
      `
      Sample Beach Co-Invest II
      Quarter end          | Paid in    | NAV
      Trial Cedar Holdings |            |
      2026-06-30           | 25,000,000 | 40,500,000
      2026-09-30           | 25,000,000 | 41,500,000
      Trial Birch Dental   |            |
      2026-06-30           | 10,000,000 | 9,500,000
      2026-09-30           | 10,000,000 | 9,000,000
      `,
    ],
    [
      'names under the unit of the amounts',
      `
      Sample Beach Co-Invest I: fair value by investment
      $m                   | Jun-26     | Sep-26
      Trial Cedar Holdings | 40,500,000 | 41,500,000
      Trial Birch Dental   | 9,500,000  | 9,000,000
      `,
    ],
    [
      'names under the dates across the top',
      `
      Sample Beach Co-Invest II: fair value
                           | Jun-26     | Sep-26
      Trial Cedar Holdings | 40,500,000 | 41,500,000
      Trial Birch Dental   | 9,500,000  | 9,000,000
      `,
    ],
    [
      'a payment on each row',
      `
      Sample Beach Co-Invest II: Trial Cedar Holdings
      Date       | Type         | Amount
      2026-06-30 | Capital call | 25,000,000
      2026-09-30 | Distribution | 1,000,000
      `,
    ],
  ])('stay as they are with %s', (_, lines) => {
    const sheet = sheetOf(read('Sheet1', lines));
    expect(sheet.use).toBe(true);
    expect(saidLines(sheet).join('\n')).not.toMatch(/as a whole|together, as/);
  });
});
