import { describe, expect, it } from 'vitest';
import { drawnSheet, readSheets, rowLines, saidLines, sheetOf } from './fixtures.js';

/*
 * "Called" and "Distributed" under each quarter, beside the value at its end (decision 0041, D51).
 * What was paid in until a day does not fall from one day to the next. Amounts that do are those
 * of each quarter alone.
 */

const read = (lines: string, fileName = 'Book.xlsx'): ReturnType<typeof readSheets> =>
  readSheets(drawnSheet('Roll', lines), [], fileName, '2026-12-23');
/** The rows of a sheet without their cells, the vehicle and the currency. */
const plain = (reading: ReturnType<typeof readSheets>): string[] =>
  rowLines(reading).map((line) =>
    line
      .replace(/ (?=[A-Z]+\d+\b)[A-Z]+\d+/g, '')
      .replace(/, (?:vehicle|currency) [^,]+/g, '')
      .replace(/, \w+ none/g, '')
      .replace(/\.00\b/g, ''),
  );

const QUARTERS = `
Sample Programme I, USD thousands
 | Q1 2026 | | | Q2 2026 | | | Q3 2026 | |
Fund | CALLED | PAID | NAV | CALLED | PAID | NAV | CALLED | PAID | NAV
Example Buyout Fund VII | 1,233 | - | 23,450 | 1,600 | 2,067 | 25,200 | 650 | - | 26,310
Placeholder Growth III | - | 1,500 | 29,900 | 450 | 3,200 | 28,600 | - | 900 | 28,050
Total | 1,233 | 1,500 | 53,350 | 2,050 | 5,267 | 53,800 | 650 | 900 | 54,360
`;
const headed = (called: string, paid: string): string =>
  QUARTERS.replaceAll('CALLED', called).replaceAll('PAID', paid);

describe('what moved in each quarter, under the quarters', () => {
  it.each([
    ['Called', 'Distributed'],
    ['Contributions', 'Distributions'],
    ['Paid in', 'Distributions'],
    ['Drawn', 'Distributed'],
    ['Capital called', 'Distributions received'],
  ])('reads "%s" and "%s" that fall as those of the period', (called, paid) => {
    const reading = read(headed(called, paid));
    expect(sheetOf(reading).kind).toBe('statement');
    expect(plain(reading)).toEqual([
      '4 statement: fund Example Buyout Fund VII, contributionsInPeriod 1233000, value 23450000, asOf 2026-03-31',
      '4 statement: fund Example Buyout Fund VII, contributionsInPeriod 1600000, distributionsInPeriod 2067000, value 25200000, asOf 2026-06-30',
      '4 statement: fund Example Buyout Fund VII, contributionsInPeriod 650000, value 26310000, asOf 2026-09-30',
      '5 statement: fund Placeholder Growth III, distributionsInPeriod 1500000, value 29900000, asOf 2026-03-31',
      '5 statement: fund Placeholder Growth III, contributionsInPeriod 450000, distributionsInPeriod 3200000, value 28600000, asOf 2026-06-30',
      '5 statement: fund Placeholder Growth III, distributionsInPeriod 900000, value 28050000, asOf 2026-09-30',
    ]);
    expect(saidLines(sheetOf(reading))).toContain(
      'note B3: Columns B, C, E, F, H and I are read as what moved in each period: some amounts fall from one date to the next, and a total to date does not.',
    );
  });

  it('reads them so with the days as dates, and with only one of the two', () => {
    const reading = read(`
Fund | Called 31 Mar 2026 | NAV 31 Mar 2026 | Called 30 Jun 2026 | NAV 30 Jun 2026
Example Buyout Fund VII | 1233000 | 23450000 | 600000 | 25200000
Placeholder Growth III | 800000 | 29900000 | 0 | 28600000
`);
    expect(plain(reading)).toEqual([
      '2 statement: fund Example Buyout Fund VII, contributionsInPeriod 1233000, value 23450000, asOf 2026-03-31',
      '2 statement: fund Example Buyout Fund VII, contributionsInPeriod 600000, value 25200000, asOf 2026-06-30',
      '3 statement: fund Placeholder Growth III, contributionsInPeriod 800000, value 29900000, asOf 2026-03-31',
      '3 statement: fund Placeholder Growth III, contributionsInPeriod 0, value 28600000, asOf 2026-06-30',
    ]);
  });

  it('says it louder where a heading calls them to date', () => {
    const reading = read(headed('Paid in to date', 'Distributed to date'));
    expect(plain(reading)[2]).toContain('contributionsInPeriod 650000');
    expect(saidLines(sheetOf(reading))).toContain(
      'warning B3: Columns B, C, E, F, H and I are read as what moved in each period, and not to date as their headings say: amounts fall from one date to the next, and a total to date does not.',
    );
  });

  it('reads calls that only rise so, where every value is far more than they could have bought', () => {
    const reading = read(`
Fund | Contributions Q1 2026 | Distributions Q1 2026 | NAV Q1 2026 | Contributions Q2 2026 | Distributions Q2 2026 | NAV Q2 2026
Example Buyout Fund VII | 1233000 | 0 | 23450000 | 1600000 | 2067000 | 25200000
`);
    expect(plain(reading)).toEqual([
      '2 statement: fund Example Buyout Fund VII, contributionsInPeriod 1233000, distributionsInPeriod 0, value 23450000, asOf 2026-03-31',
      '2 statement: fund Example Buyout Fund VII, contributionsInPeriod 1600000, distributionsInPeriod 2067000, value 25200000, asOf 2026-06-30',
    ]);
    expect(saidLines(sheetOf(reading))).toContain(
      'warning B1: Columns B, C, E and F are read as what moved in each period: every fund is worth more than 10 times what was paid in, which it would not be if that were the total to date. If it is the total to date, choose that for the columns.',
    );
  });

  it('says how it takes them where nothing shows which they are', () => {
    const reading = read(`
Fund | Contributions Q1 2026 | Distributions Q1 2026 | NAV Q1 2026 | Contributions Q2 2026 | Distributions Q2 2026 | NAV Q2 2026
Example Buyout Fund VII | 9000000 | 0 | 23450000 | 12000000 | 2067000 | 25200000
`);
    expect(plain(reading)[1]).toContain('paidIn 12000000, distributions 2067000');
    expect(saidLines(sheetOf(reading))).toContain(
      'warning B1: Columns B, C, E and F are read as totals to date, because no amount falls from one date to the next. If they are what moved in each period, choose that for the columns.',
    );
  });

  it('leaves them out of a list of holdings, which keeps them since the start alone', () => {
    const reading = read(`
 | Q1 2026 | | Q2 2026 | | Q3 2026 |
Company | Invested | FMV | Invested | FMV | Invested | FMV
Trial Foundry Group | 2,000,000 | 21,000,000 | 500,000 | 22,500,000 | - | 23,000,000
Example Rail Parts | - | 11,000,000 | 1,250,000 | 12,900,000 | 300,000 | 13,000,000
`);
    expect(plain(reading)[0]).toBe(
      '3 holding: company Trial Foundry Group, value 21000000, asOf 2026-03-31',
    );
    expect(plain(reading).join()).not.toContain('paidIn');
    expect(saidLines(sheetOf(reading)).join('\n')).toContain(
      'Column B, "Q1 2026 Invested", is not read: its amounts fall from one date to the next, so it gives what moved in that period and no total to date.',
    );
  });

  it('reads the lines between the two balances of each quarter', () => {
    const reading = read(`
Sample Programme I, USD thousands
 | Q1 2026 | | | | | Q2 2026 | | | |
Fund | Opening | Called | Distributed | Gain | Closing | Opening | Called | Distributed | Gain | Closing
Example Buyout Fund VII | 22,310 | 1,233 | - | (93) | 23,450 | 23,450 | 1,600 | 2,067 | 2,217 | 25,200
Placeholder Growth III | 30,880 | - | 1,500 | 520 | 29,900 | 29,900 | 450 | 3,200 | 1,450 | 28,600
`);
    expect(plain(reading)).toEqual([
      '4 statement: fund Example Buyout Fund VII, opening 22310000, contributionsInPeriod 1233000, gainInPeriod -93000, value 23450000, asOf 2026-03-31',
      '4 statement: fund Example Buyout Fund VII, opening 23450000, contributionsInPeriod 1600000, distributionsInPeriod 2067000, gainInPeriod 2217000, value 25200000, asOf 2026-06-30',
      '5 statement: fund Placeholder Growth III, opening 30880000, distributionsInPeriod 1500000, gainInPeriod 520000, value 29900000, asOf 2026-03-31',
      '5 statement: fund Placeholder Growth III, opening 29900000, contributionsInPeriod 450000, distributionsInPeriod 3200000, gainInPeriod 1450000, value 28600000, asOf 2026-06-30',
    ]);
  });
});

describe('totals to date under the quarters stay', () => {
  it.each([
    [
      'amounts that rise or stay',
      `
 | Q1 2026 | | | Q2 2026 | |
Fund | Paid in | Distributions | NAV | Paid in | Distributions | NAV
Example Buyout Fund VII | 21,233,000 | 4,000,000 | 23,450,000 | 22,833,000 | 6,067,000 | 25,200,000
Placeholder Growth III | 30,000,000 | 1,500,000 | 29,900,000 | 30,000,000 | 4,700,000 | 28,600,000
`,
      'paidIn 22833000, distributions 6067000, value 25200000, asOf 2026-06-30',
    ],
    [
      'one put right by a little',
      `
 | Q1 2026 | | | Q2 2026 | |
Fund | Paid in | Distributions | NAV | Paid in | Distributions | NAV
Example Buyout Fund VII | 21,233,000 | 4,000,000 | 23,450,000 | 21,103,000 | 6,067,000 | 25,200,000
Placeholder Growth III | 30,000,000 | 1,500,000 | 29,900,000 | 30,000,000 | 4,700,000 | 28,600,000
`,
      'paidIn 21103000, distributions 6067000, value 25200000, asOf 2026-06-30',
    ],
    [
      'one wrong amount among many that rise',
      `
 | Q1 2026 | | Q2 2026 | | Q3 2026 |
Fund | Paid in | NAV | Paid in | NAV | Paid in | NAV
Example Buyout Fund VII | 21,233,000 | 23,450,000 | 22,833,000 | 25,200,000 | 23,100,000 | 26,000,000
Placeholder Growth III | 30,000,000 | 29,900,000 | 31,000,000 | 28,600,000 | 32,000,000 | 28,900,000
Sample Secondaries IV | 12,000,000 | 14,900,000 | 1,300,000 | 15,600,000 | 13,500,000 | 15,900,000
`,
      'paidIn 22833000, value 25200000, asOf 2026-06-30',
    ],
  ])('%s', (_, lines, row) => {
    const reading = read(lines);
    expect(plain(reading)[1]).toContain(row);
    expect(saidLines(sheetOf(reading)).join('\n')).not.toMatch(/moved in|to date/);
  });

  it('keeps what a company cost us that is sold in the last quarter', () => {
    const reading = read(`
 | Q2 2026 | | Q3 2026 |
Company | Invested | FMV | Invested | FMV
Trial Foundry Group | 20,000,000 | 21,000,000 | 20,000,000 | 22,500,000
Example Rail Parts | 12,000,000 | 11,000,000 | - | -
`);
    expect(plain(reading)[1]).toContain('paidIn 20000000, value 22500000, asOf 2026-09-30');
  });

  it('keeps what a person chose', () => {
    const reading = readSheets(
      drawnSheet('Roll', headed('Called', 'Distributed')),
      [
        {
          sheet: 'Roll',
          use: true,
          columns: { B: 'paidIn', E: 'paidIn', H: 'paidIn' },
        },
      ],
      'Book.xlsx',
    );
    expect(plain(reading)[0]).toContain('paidIn 1233000');
  });
});
