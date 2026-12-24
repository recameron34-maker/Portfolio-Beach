import { describe, expect, it } from 'vitest';
import { drawnSheet, readSheets } from './fixtures.js';

/*
 * A total under a name that a company could have (decision 0041, D7 and D23): "Example Beach Group"
 * with its date is a row like the companies over it, and the book would hold everything twice. One
 * whose name can be no company's is left out (named-totals.test.ts).
 */

/** What is said of each row that may be a total, by its number. */
const doubted = (name: string, drawn: string): string[] =>
  readSheets(drawnSheet(name, drawn)).rows.flatMap(({ row, findings }) =>
    findings.flatMap(({ code, severity, message }) =>
      code === 'maybe_total' ? [`${row} ${severity}: ${message}`] : [],
    ),
  );
const LEAVE = 'If it is their total, leave it out, or everything in it counts twice.';

describe('a row that holds what the rows over it add up to', () => {
  it('is pointed out whatever it is called', () => {
    for (const label of [
      'Example Beach Group',
      'Sample Beach Holdings',
      'Trial Shore Company',
      'Sample Shore',
    ])
      expect(
        doubted(
          'Holdings',
          `
          Sample Beach Co-Invest I

          Company                | Paid in    | Value      | As of
          Example Cedar Holdings | 12,000,000 | 15,000,000 | 2026-09-30
          Example Birch Group    | 8,500,000  | 9,250,000  | 2026-09-30
          Example Maple Partners | 5,310,000  | 5,500,000  | 2026-09-30
          ${label}               | 25,810,000 | 29,750,000 | 2026-09-30
          `,
        ),
        label,
      ).toEqual([
        `7 warning: "${label}" holds exactly what rows 4 to 6 add up to, in paid in to date and value. ${LEAVE}`,
      ]);
  });

  it('is found for each vehicle and for all of them', () => {
    expect(
      doubted(
        'Holdings',
        `
        Vehicle                   | Company                | Paid in    | Value      | As of
        Sample Beach Co-Invest I  | Example Cedar Holdings | 12,000,000 | 15,000,000 | 2026-09-30
        Sample Beach Co-Invest I  | Example Birch Group    | 8,500,000  | 9,250,000  | 2026-09-30
        Sample Beach Co-Invest I  | Example Shore Group    | 20,500,000 | 24,250,000 | 2026-09-30
        Sample Beach Co-Invest II | Example Maple Partners | 5,310,000  | 5,500,000  | 2026-09-30
        Sample Beach Co-Invest II | Example Willow Group   | 4,000,000  | 4,100,000  | 2026-09-30
        Sample Beach Co-Invest II | Trial Dune Group       | 9,310,000  | 9,600,000  | 2026-09-30
        Both vehicles             | Sample Coast Group     | 29,810,000 | 33,850,000 | 2026-09-30
        `,
      ).map((words) => words.replace(/, in .*/, '')),
    ).toEqual([
      '4 warning: "Example Shore Group" holds exactly what rows 2 and 3 add up to',
      '7 warning: "Trial Dune Group" holds exactly what rows 5 and 6 add up to',
      '8 warning: "Sample Coast Group" holds exactly what rows 2, 3, 5 and 6 add up to',
    ]);
  });

  it('is found at the head of its rows, and in a ledger among the flows of its type', () => {
    expect(
      doubted(
        'Holdings',
        `
        Company                | Vehicle                  | Paid in    | Value      | As of
        Example Beach Holdings | Sample Beach Co-Invest I | 25,810,000 | 29,750,000 | 2026-09-30
        Example Cedar Holdings | Sample Beach Co-Invest I | 12,000,000 | 15,000,000 | 2026-09-30
        Example Birch Group    | Sample Beach Co-Invest I | 8,500,000  | 9,250,000  | 2026-09-30
        Example Maple Partners | Sample Beach Co-Invest I | 5,310,000  | 5,500,000  | 2026-09-30
        `,
      ),
    ).toEqual([
      `2 warning: "Example Beach Holdings" holds exactly what rows 3 to 5 add up to, in paid in to date and value. ${LEAVE}`,
    ]);
    expect(
      doubted(
        'Cash flows',
        `
        Company                | Vehicle                  | Date       | Type         | Amount
        Example Cedar Holdings | Sample Beach Co-Invest I | 2021-02-15 | Contribution | 12,000,000
        Example Cedar Holdings | Sample Beach Co-Invest I | 2021-08-15 | Contribution | 1,250,000
        Example Birch Group    | Sample Beach Co-Invest I | 2022-03-10 | Contribution | 8,000,000
        Example Cedar Holdings | Sample Beach Co-Invest I | 2024-06-30 | Distribution | 2,000,000
        Example Beach Holdings | Sample Beach Co-Invest I | 2024-12-31 | Contribution | 21,250,000
        `,
      ),
    ).toEqual([
      `6 warning: "Example Beach Holdings" holds exactly what rows 2 to 4 add up to, in amount. ${LEAVE}`,
    ]);
  });

  it('is found on each of its days, side by side or one under the other', () => {
    expect(
      doubted(
        'NAV by quarter',
        `
        Company                | Vehicle                  | 2026-03-31 | 2026-06-30 | 2026-09-30
        Example Cedar Holdings | Sample Beach Co-Invest I | 6,000,000  | 6,100,000  | 6,250,000
        Example Birch Group    | Sample Beach Co-Invest I | 8,000,000  | 8,300,000  | 8,100,000
        Example Maple Partners | Sample Beach Co-Invest I | 2,000,000  | 2,050,000  | 1,900,000
        Example Beach Holdings | Sample Beach Co-Invest I | 16,000,000 | 16,450,000 | 16,250,000
        `,
      ).map((words) => words.replace(/ add up to.*/, '')),
    ).toEqual(
      Array(3).fill(
        '5 warning: "Example Beach Holdings" holds exactly what rows 2 to 4',
      ) as string[],
    );
  });

  it('is found in each year of a commitment plan', () => {
    expect(
      doubted(
        'Commitment plan',
        `
        Vehicle                 | Year | Planned commitments | Currency
        Example Beach Program I | 2027 | 40,000,000          | USD
        Sample Shore Program II | 2027 | 10,000,000          | USD
        Trial Dune Program      | 2027 | 5,000,000           | USD
        All programs            | 2027 | 55,000,000          | USD
        Example Beach Program I | 2028 | 50,000,000          | USD
        Sample Shore Program II | 2028 | 12,000,000          | USD
        Trial Dune Program      | 2028 | 6,000,000           | USD
        All programs            | 2028 | 68,000,000          | USD
        `,
      ),
    ).toEqual([
      `5 warning: "All programs" holds exactly what rows 2 to 4 add up to, in planned commitments. ${LEAVE}`,
      `9 warning: "All programs" holds exactly what rows 6 to 8 add up to, in planned commitments. ${LEAVE}`,
    ]);
  });

  it('is not made of a company whose figures only happen to match', () => {
    // Two at cost under one that is as large as both: the same figure twice says it once.
    expect(
      doubted(
        'Holdings',
        `
        Company                | Vehicle                  | Paid in    | Value      | As of
        Example Cedar Holdings | Sample Beach Co-Invest I | 5,000,000  | 5,000,000  | 2026-09-30
        Example Birch Group    | Sample Beach Co-Invest I | 5,000,000  | 5,000,000  | 2026-09-30
        Example Maple Partners | Sample Beach Co-Invest I | 10,000,000 | 10,000,000 | 2026-09-30
        `,
      ),
    ).toEqual([]);
    // All that was paid in for a company, paid back in one sum; and its last call as large as the others.
    expect(
      doubted(
        'Cash flows',
        `
        Company                | Vehicle                  | Date       | Type         | Amount
        Example Cedar Holdings | Sample Beach Co-Invest I | 2021-02-15 | Contribution | 1,000,000
        Example Cedar Holdings | Sample Beach Co-Invest I | 2021-08-15 | Contribution | 2,000,000
        Example Cedar Holdings | Sample Beach Co-Invest I | 2022-03-10 | Contribution | 3,000,000
        Example Cedar Holdings | Sample Beach Co-Invest I | 2022-06-10 | Contribution | 6,000,000
        Example Cedar Holdings | Sample Beach Co-Invest I | 2024-06-30 | Distribution | 12,000,000
        `,
      ),
    ).toEqual([]);
    // One figure agrees and the other does not.
    expect(
      doubted(
        'Holdings',
        `
        Company                | Vehicle                  | Paid in    | Value      | As of
        Example Cedar Holdings | Sample Beach Co-Invest I | 5,000,000  | 6,000,000  | 2026-09-30
        Example Birch Group    | Sample Beach Co-Invest I | 7,000,000  | 8,000,000  | 2026-09-30
        Example Maple Partners | Sample Beach Co-Invest I | 1,000,000  | 2,000,000  | 2026-09-30
        Example Willow Group   | Sample Beach Co-Invest I | 13,000,000 | 16,000,001 | 2026-09-30
        `,
      ),
    ).toEqual([]);
  });

  it('is looked for in one currency and on one day', () => {
    const drawn = (currency: string, day: string): string => `
      Company                | Vehicle                  | Value      | As of      | Currency
      Example Cedar Holdings | Sample Beach Co-Invest I | 6,000,000  | 2026-09-30 | USD
      Example Birch Group    | Sample Beach Co-Invest I | 8,000,000  | 2026-09-30 | USD
      Example Maple Partners | Sample Beach Co-Invest I | 2,000,000  | 2026-09-30 | USD
      Example Cedar Holdings | Sample Beach Co-Invest I | 6,100,000  | 2026-06-30 | USD
      Example Willow Group   | Sample Beach Co-Invest I | 16,000,000 | ${day}     | ${currency}
      `;
    expect(doubted('Values', drawn('USD', '2026-09-30'))).toHaveLength(1);
    expect(doubted('Values', drawn('EUR', '2026-09-30'))).toEqual([]);
    expect(doubted('Values', drawn('USD', '2026-03-31'))).toEqual([]);
  });
});
