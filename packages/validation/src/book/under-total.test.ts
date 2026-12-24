import { describe, expect, it } from 'vitest';
import { drawnSheet, readSheets, saidLines, sheetOf, skippedLines } from './fixtures.js';
import type { BookFileReading } from './reading.js';

/*
 * What stands under the total of a list (decision 0041, D51): what is left to commit, the reserve,
 * the target, what the administrator has. Every name here is invented.
 */

const read = (
  drawn: string,
  name = drawn.includes('Manager ') ? 'Commitments' : 'Sheet1',
): BookFileReading => readSheets(drawnSheet(name, drawn));
const names = ({ rows }: BookFileReading): string[] =>
  rows.map(({ values }) => values.fund ?? values.client ?? values.company ?? values.name ?? '');
/** The numbers of the rows left out for a reason that begins so. */
const leftOut = (reading: BookFileReading, reason: RegExp): string[] =>
  skippedLines(sheetOf(reading)).filter((line) => reason.test(line));
const warnings = (reading: BookFileReading): string[] =>
  saidLines(sheetOf(reading)).filter((line) => line.startsWith('warning'));

/** Four funds of one vehicle with their total, and what is said under it. */
const commitments = (...under: string[]): string => `
  Sample Harbor Fund of Funds V: fund commitments (USD)
  Fund                         | Manager                      | Commitment | Date
  Example Ridgeline Fund VII   | Example Ridgeline Partners   | 30,000,000 | 2022-03-31
  Mock Alder Growth III        | Mock Alder Equity            | 15,000,000 | 2023-06-30
  Sample Ironwood Fund VI      | Sample Ironwood Partners     | 25,000,000 | 2023-09-29
  Total                        |                              | 70,000,000 |
  ${under.join('\n  ')}
  `;
const FUNDS = ['Example Ridgeline Fund VII', 'Mock Alder Growth III', 'Sample Ironwood Fund VI'];

/** What clients have signed for the next vehicle, and what is said under it. */
const closings = (...under: string[]): string => `
  Sample Harbor Fund of Funds VI: client commitments (USD)
  Client                         | Commitment  | Closing date
  Sample Teachers Pension Plan   | 60,000,000  | 2026-09-30
  Trial County Retirement System | 40,000,000  | 2026-09-30
  Demo University Endowment      | 15,000,000  | 2026-11-30
  ${under.join('\n  ')}
  `;
const CLIENTS = [
  'Sample Teachers Pension Plan',
  'Trial County Retirement System',
  'Demo University Endowment',
];

describe('a line under the total that says something of the sum', () => {
  it('is no fund, no client and no company', () => {
    const left = read(
      commitments(
        ' ',
        'Client commitments | | 310,000,000 |',
        'Reserve for fees and expenses | | 15,500,000 |',
        'Available for funds | | 294,500,000 |',
        'Left to commit | | 204,500,000 |',
      ),
    );
    expect(names(left)).toEqual(FUNDS);
    expect(leftOut(left, /under the total/)).toEqual(
      [8, 9, 10, 11].map(
        (row) => `${row}: It stands under the total on row 6 and names no sponsor fund.`,
      ),
    );
    expect(warnings(left)).toEqual([]);

    const raised = read(
      closings(
        'Total | 115,000,000 |',
        'Target | 350,000,000 |',
        'Hard cap | 400,000,000 |',
        'Still to raise | 235,000,000 |',
      ),
    );
    expect(names(raised)).toEqual(CLIENTS);
    expect(leftOut(raised, /under the total/)).toEqual(
      [7, 8, 9].map((row) => `${row}: It stands under the total on row 6 and names no client.`),
    );

    const checked = read(`
      Sample Harbor Co-Invest II: holdings at 30 September 2026 (USD)
      Company                 | Sector      | Cost       | Fair value | MOIC
      Sample Cedar Dental     | Healthcare  | 12,500,000 | 21,250,000 | 1.70x
      Trial Falcon Logistics  | Industrials | 15,000,000 | 16,500,000 | 1.10x
      Total                   |             | 27,500,000 | 37,750,000 | 1.37x
      Cash and other net assets |           |            | 1,120,000  |
      Net asset value         |             |            | 38,870,000 |
      Per administrator       |             |            | 38,870,000 |
      Difference              |             |            | 0          |
      Prior quarter           |             |            | 34,880,000 |
      Uncalled from clients   |             |            | 4,200,000  |
      `);
    expect(names(checked)).toEqual(['Sample Cedar Dental', 'Trial Falcon Logistics']);
    expect(leftOut(checked, /names no company/).map((line) => line.split(':')[0])).toEqual([
      '8',
      '10',
      '11',
    ]);
  });

  it('is told by its words however they are written', () => {
    const said = [
      'Hard Cap',
      'TARGET FUND SIZE',
      'Remaining to Commit',
      'Fund size',
      'Budget 2026',
      'Of which closed',
      'of which Example Ridgeline Fund VII',
      'Committed so far',
      'Dry powder',
      'Per Example Fund Services',
      'As per custodian',
      'Uncalled capital at 30 September 2026',
      'Change in the quarter',
      'Follow-on reserve',
      'Not yet called by the managers',
      'Kept aside for what comes next',
      'Difference to administrator',
      'Credit facility drawn',
      'Unfunded (USD m)',
    ];
    for (const label of said) {
      const reading = read(commitments(`${label} | | 12,000,000 |`));
      expect(names(reading), label).toEqual(FUNDS);
      expect(leftOut(reading, /^7: It stands under the total on row 6/), label).toHaveLength(1);
    }
  });

  it('is none either where the list has no total, or one under a name of its own', () => {
    const bare = read(closings('Target | 350,000,000 |', 'Still to raise | 235,000,000 |'));
    expect(names(bare)).toEqual(CLIENTS);
    expect(leftOut(bare, /names no client/)).toEqual([
      '6: It says something of the list over it and names no client.',
      '7: It says something of the list over it and names no client.',
    ]);
    const portfolio = read(`
      Values as at 30-Sep-26, $m
      Company               | Vehicle                   | Cost | FMV   | MOIC
      Sample Alder Software | Sample Beach Co-Invest II | 22.0 | 37.3  | 1.70x
      Sample Birch Dental   | Sample Beach Co-Invest II | 25.0 | 17.2  | 0.69x
      Portfolio             |                           | 47.0 | 54.5  | 1.16x
      Average               |                           | 23.5 | 27.25 | 1.20x
      Of which on watch     |                           | 25.0 | 17.2  | 0.69x
      `);
    expect(names(portfolio)).toEqual(['Sample Alder Software', 'Sample Birch Dental']);
    expect(sheetOf(portfolio).needs).toEqual([]);
  });

  it('is pointed out where its words leave open what it is', () => {
    const reading = read(`
      Holdings of Sample Beach Co-Invest II at 30 September 2026, USD
      Company | Cost      | Fair value
      Alder   | 2,000,000 | 3,500,000
      Birch   | 1,000,000 | 900,000
      Total   | 3,000,000 | 4,400,000
      Willow  | 500,000   | 600,000
      `);
    expect(names(reading)).toEqual(['Alder', 'Birch', 'Willow']);
    expect(warnings(reading)).toEqual([
      'warning A6: Row 6 ("Willow") stands under the total on row 5, which does not count it. Leave it out if it names no company.',
    ]);
  });
});

describe('a row under a total that is a record', () => {
  const asBefore = (drawn: string, count: number, name?: string): void => {
    const reading = read(drawn, name);
    expect(reading.rows).toHaveLength(count);
    expect(warnings(reading)).toEqual([]);
  };

  it('stays one where the next vehicle, group or block follows', () => {
    asBefore(
      `
      Holdings at 30 September 2026, USD
      Company                  | Cost      | Fair value
      Sample Beach Co-Invest I |           |
      Trial Cedar Foods        | 2,000,000 | 3,500,000
      Trial Oak Media          | 1,000,000 | 900,000
      Total                    | 3,000,000 | 4,400,000
      Sample Beach Co-Invest II |          |
      Trial Elm Works          | 4,000,000 | 4,500,000
      Trial Fir Glass          | 5,000,000 | 5,900,000
      `,
      4,
    );
    asBefore(
      `
      Holdings of Sample Beach Co-Invest II at 30 September 2026, USD
      Company           | Cost      | Fair value
      Trial Cedar Foods | 2,000,000 | 3,500,000
      Trial Oak Media   | 1,000,000 | 900,000
      Subtotal          | 3,000,000 | 4,400,000
      Trial Elm Works   | 4,000,000 | 4,500,000
      Trial Fir Glass   | 5,000,000 | 5,900,000
      Subtotal          | 9,000,000 | 10,400,000
      Total             | 12,000,000 | 14,800,000
      `,
      4,
    );
  });

  it('stays one where the total stands over its rows', () => {
    asBefore(
      `
      Holdings of Sample Beach Co-Invest II at 30 September 2026, USD
      Company           | Cost      | Fair value
      Total             | 3,000,000 | 4,400,000
      Trial Cedar Foods | 2,000,000 | 3,500,000
      Trial Oak Media   | 1,000,000 | 900,000
      `,
      2,
    );
  });

  it('stays one where it was added late and says what the others do, or has the form of a name', () => {
    asBefore(
      commitments('Demo Kestrel Capital | Demo Kestrel Partners | 5,000,000 | 2026-11-30'),
      4,
    );
    asBefore(commitments('Demo Kestrel Secondaries III | | 5,000,000 |'), 4);
    asBefore(closings('Total | 115,000,000 |', 'Sample Shore Group | 5,000,000 |'), 4);
  });

  it('stays one where such a word is part of its name', () => {
    for (const label of [
      'Target Example Holdings',
      'Reserve Sample Growth Fund II',
      'Available Trial Fund III',
      'Sample Hard Cap Partners IV',
    ])
      asBefore(commitments(`${label} | | 5,000,000 |`), 4);
    // Above the total they are among the rows, whatever they are called.
    asBefore(
      `
      Holdings of Sample Beach Co-Invest II at 30 September 2026, USD
      Company                | Sector     | Cost      | Fair value
      Target Example Stores  | Consumer   | 2,000,000 | 3,500,000
      Reserve Trial Brands   | Consumer   | 1,000,000 | 900,000
      Closed Sample Circuits | Software   | 1,000,000 | 900,000
      Total                  |            | 4,000,000 | 5,300,000
      `,
      3,
    );
  });

  it('stays one at the end of a list without a total', () => {
    for (const label of ['Target', 'Trial Harbor (bought with its managers)'])
      asBefore(
        `
        Holdings of Sample Beach Co-Invest II at 30 September 2026, USD
        Company           | Cost      | Fair value
        Trial Cedar Foods | 2,000,000 | 3,500,000
        Trial Oak Media   | 1,000,000 | 900,000
        ${label}          | 5,000,000 | 6,100,000
        `,
        3,
      );
  });

  it('stays one in a ledger, where its day and its type say what it is', () => {
    asBefore(
      `
      Company           | Vehicle                  | Date       | Type         | Amount
      Trial Cedar Foods | Sample Beach Co-Invest I | 2021-02-15 | Contribution | 1,000,000
      Trial Oak Media   | Sample Beach Co-Invest I | 2021-08-15 | Contribution | 2,000,000
      Total             |                          |            |              | 3,000,000
      Trial Cedar Foods | Sample Beach Co-Invest I | 2024-06-30 | Distribution | 1,500,000
      `,
      3,
      'Cash flows',
    );
  });
});
