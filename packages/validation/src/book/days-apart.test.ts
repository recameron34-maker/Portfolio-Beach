import { describe, expect, it } from 'vitest';
import type { BookFileReading, BookGrid } from './reading.js';
import { drawnSheet, readSheets, saidLines, sheetOf } from './fixtures.js';

/*
 * The same amount for the same investment on two sheets, a few days apart (decision 0041, D51): the
 * day a call is due on the one, and the day the money left the bank on the other. Every name is
 * invented.
 */

const sheet = (name: string, lines: string): BookGrid => drawnSheet(name, `\n${lines.trim()}\n`);
const apartOf = (reading: BookFileReading): string[] =>
  reading.sheets.flatMap((one) =>
    saidLines(one).filter((line) => /has .* (?:where|, and) row|a few days apart/.test(line)),
  );

const CALLS = `
Company              | Due date   | Type         | Amount (USD)
Trial Cedar Holdings | 2026-07-15 | Contribution | 925,000
Sample Elm Dental    | 2026-08-03 | Contribution | 1,250,000
Trial Cedar Holdings | 2026-09-14 | Contribution | 310,500
`;

describe('the same amount for the same investment a few days apart', () => {
  it('is read on both sheets, and a person hears where to look', () => {
    const reading = readSheets([
      sheet('Calls', CALLS),
      sheet(
        'Bank',
        `
        Company              | Value date | Amount (USD) | Text
        Trial Cedar Holdings | 2026-07-14 | (925,000)    | Wire out
        Sample Elm Dental    | 2026-08-04 | (1,250,000)  | Wire out
        Trial Cedar Holdings | 2026-09-16 | (310,500)    | Wire out
        Trial Cedar Holdings | 2026-10-20 | 75,000       | Wire in
        `,
      ),
    ]);
    expect(reading.rows).toHaveLength(7);
    expect(apartOf(reading)).toEqual([
      'warning: 3 of its 4 payments have the amount and the investment of payments on "Calls" a few days apart: row 2 has Jul 14, 2026, and row 2 of "Calls" has Jul 15, 2026. All of them are read: if they are the same payments, leave them out on one of the two sheets.',
    ]);
  });

  it('is said by its row where only one of them is', () => {
    const reading = readSheets([
      sheet('All flows', CALLS),
      sheet(
        'Cedar',
        `
        Date       | Type         | Amount (USD)
        2026-07-15 | Contribution | 925,000
        2026-09-16 | Contribution | 310,500
        `,
      ),
    ]);
    expect(apartOf(reading)).toEqual([
      'warning: Row 3 has Sep 16, 2026 where row 4 of "All flows" has Sep 14, 2026, for the same amount and the same investment. Both are read: if they are one payment, leave one of the two out.',
    ]);
    expect(sheetOf(reading, 'Cedar').rowCount).toBe(1);
  });

  const HEADS = 'Date | Company | Type | Amount (USD)';
  it.each<[string, [string, string], [string, string]]>([
    [
      'of a fee that is paid each month',
      ['H1', `${HEADS}\n2026-06-01 | Trial Cedar Holdings | Monitoring fee | 300,000`],
      ['H2', `${HEADS}\n2026-07-01 | Trial Cedar Holdings | Monitoring fee | 300,000`],
    ],
    [
      'of two vehicles that share a deal in halves',
      ['Co-Invest I', `${HEADS}\n2026-07-15 | Trial Cedar Holdings | Contribution | 5,000,000`],
      ['Co-Invest II', `${HEADS}\n2026-07-17 | Trial Cedar Holdings | Contribution | 5,000,000`],
    ],
    [
      'of a call and of what came back',
      ['Paid', `${HEADS}\n2026-07-15 | Trial Cedar Holdings | Contribution | 5,000,000`],
      ['Received', `${HEADS}\n2026-07-20 | Trial Cedar Holdings | Distribution | 5,000,000`],
    ],
    [
      'of two companies',
      ['July', `${HEADS}\n2026-07-30 | Trial Cedar Holdings | Contribution | 5,000,000`],
      ['August', `${HEADS}\n2026-08-03 | Sample Elm Dental | Contribution | 5,000,000`],
    ],
    [
      'of a call and of a fee',
      ['Calls', `${HEADS}\n2026-07-15 | Trial Cedar Holdings | Contribution | 1,500,000`],
      ['Fees', `${HEADS}\n2026-07-20 | Trial Cedar Holdings | Transaction fee | 1,500,000`],
    ],
    [
      'of a second payment where the first is on both',
      [
        'All flows',
        `${HEADS}\n2026-07-15 | Trial Cedar Holdings | Contribution | 5,000,000\n2026-07-22 | Trial Cedar Holdings | Contribution | 5,000,000\n2026-08-03 | Sample Elm Dental | Contribution | 1,250,000`,
      ],
      ['Cedar', `${HEADS}\n2026-07-15 | Trial Cedar Holdings | Contribution | 5,000,000`],
    ],
  ])('is none %s', (_, one, other) => {
    expect(apartOf(readSheets([sheet(...one), sheet(...other)]))).toEqual([]);
  });
});
