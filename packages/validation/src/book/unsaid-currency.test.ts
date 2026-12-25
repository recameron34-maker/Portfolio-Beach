import { describe, expect, it } from 'vitest';
import { drawnSheet, readSheets } from './fixtures.js';
import type { BookFileReading } from './reading.js';

/*
 * The rows whose currency a file leaves open (docs/08 section 19, rule 19.1; decision 0041, D26).
 * They are read as before, and marked: what they are about may be on record and settle it. The
 * totals of a sheet speak for its rows, because nobody adds euros to dollars.
 */

/** Of each row what it is read in, and what is open of that. */
const open = (reading: BookFileReading): unknown[] =>
  reading.rows.map(({ row, values: { currency = null }, unsaid }) =>
    [row, currency, unsaid].filter((one) => one !== undefined),
  );
const values = (drawn: string) => readSheets(drawnSheet('Valuations', drawn));

describe('a sheet that names no currency', () => {
  it('marks its rows, and those a total adds up with its cell', () => {
    const sheet = values(`
      Company              | Vehicle                      | As of      | Value
      Trial Cedar Holdings | Sample Beach Co-Invest I     | 2026-09-30 | 12000000
      Trial Oak Holdings   | Trial Shore Co-Invest        | 2026-09-30 | 15000000
      Total                |                              |            | 27000000
    `);
    expect(open(sheet)).toEqual([
      [2, 'USD', { by: 'book', total: 'D4' }],
      [3, 'USD', { by: 'book', total: 'D4' }],
    ]);
  });

  it('goes by the widest total over a row', () => {
    const sheet = values(`
      Company                  | Vehicle                  | As of      | Value
      Trial Cedar Holdings     | Sample Beach Co-Invest I | 2026-09-30 | 12000000
      Trial Oak Holdings       | Sample Beach Co-Invest I | 2026-09-30 | 15000000
      Subtotal                 |                          |            | 27000000
      Trial Pine Holdings      | Trial Shore Co-Invest    | 2026-09-30 | 4000000
      Trial Elm Holdings       | Trial Shore Co-Invest    | 2026-09-30 | 6000000
      Subtotal                 |                          |            | 10000000
      Total                    |                          |            | 37000000
    `);
    expect(open(sheet).map((row) => (row as unknown[])[2])).toEqual(
      Array.from({ length: 4 }, () => ({ by: 'book', total: 'D8' })),
    );
  });

  it('does not go by a total that its rows do not add up to, or that is of one figure', () => {
    const apart = values(`
      Company              | Vehicle                  | As of      | Value
      Trial Cedar Holdings | Sample Beach Co-Invest I | 2026-09-30 | 12000000
      Trial Oak Holdings   | Trial Shore Co-Invest    | 2026-09-30 | 15000000
      Total                |                          |            | 99000000
    `);
    expect(open(apart)).toEqual([
      [2, 'USD', { by: 'book' }],
      [3, 'USD', { by: 'book' }],
    ]);
    const alone = values(`
      Company              | Vehicle                  | As of      | Value
      Trial Cedar Holdings | Sample Beach Co-Invest I | 2026-09-30 | 12000000
      Trial Oak Holdings   | Trial Shore Co-Invest    | 2026-09-30 | 0
      Total                |                          |            | 12000000
    `);
    expect(open(alone)).toEqual([
      [2, 'USD', { by: 'book' }],
      [3, 'USD', { by: 'book' }],
    ]);
  });

  it('marks the one record of a page with a label on each row', () => {
    const page = (...more: string[]): BookFileReading =>
      readSheets(
        drawnSheet(
          'Summary',
          [
            '',
            'Trial Cedar Holdings |',
            'Vehicle | Sample Beach Co-Invest I',
            'Invested capital | 25,000,000',
            'Fair value | 41,500,000',
            'As of | 2026-09-30',
            ...more,
            '',
          ].join('\n'),
        ),
      );
    expect(open(page())).toEqual([[2, 'USD', { by: 'book' }]]);
    expect(open(page('Currency | EUR'))).toEqual([[2, 'EUR']]);
  });

  it('marks nothing once a person has said what it is in', () => {
    const sheets = [{ sheet: 'Valuations', use: true, fixed: { currency: 'EUR' } }];
    const sheet = readSheets(
      drawnSheet(
        'Valuations',
        `
        Company              | Vehicle                  | As of      | Value
        Trial Cedar Holdings | Sample Beach Co-Invest I | 2026-09-30 | 12000000
        `,
      ),
      sheets,
    );
    expect(open(sheet)).toEqual([[2, 'EUR']]);
  });
});

describe('a cell of the currency column that is left blank', () => {
  it('is marked, unless a total adds the row to ones that name theirs', () => {
    const rows = `
      Company              | Vehicle                  | As of      | Value    | Currency
      Trial Cedar Holdings | Sample Beach Co-Invest I | 2026-09-30 | 12000000 | EUR
      Trial Oak Holdings   | Trial Shore Co-Invest    | 2026-09-30 | 15000000 |
    `;
    expect(open(values(rows))).toEqual([
      [2, 'EUR'],
      [3, 'EUR', { by: 'blank', named: 'EUR' }],
    ]);
    const added = `${rows.trimEnd()}
      Total                |                          |            | 27000000 |
    `;
    expect(open(values(added))).toEqual([
      [2, 'EUR'],
      [3, 'EUR'],
    ]);
  });
});

describe('the lines of one position', () => {
  const holdings = (first: string, second: string) =>
    readSheets(
      drawnSheet(
        'Holdings',
        `
        Company              | Vehicle                  | Security  | As of      | Cost    | Currency
        Trial Cedar Holdings | Sample Beach Co-Invest I | Preferred | 2026-09-30 | 9000000 | ${first}
        Trial Cedar Holdings | Sample Beach Co-Invest I | Common    | 2026-09-30 | 1000000 | ${second}
        Trial Oak Holdings   | Sample Beach Co-Invest I | Common    | 2026-09-30 | 3000000 | EUR
        `,
      ),
    );

  it('are in the currency that one of them names', () => {
    expect(open(holdings('EUR', ''))).toEqual([
      [2, 'EUR'],
      [4, 'EUR'],
    ]);
  });

  it('are open where none of them does', () => {
    expect(open(holdings('', ''))).toEqual([
      [2, 'EUR', { by: 'blank', named: 'EUR' }],
      [4, 'EUR'],
    ]);
  });
});

describe('an investment that another sheet says more of', () => {
  it('is asked about, with the currency that sheet gives it', () => {
    const reading = readSheets([
      drawnSheet(
        'Schedule',
        `
        Company              | Vehicle                  | As of      | Cost    | Fair value
        Trial Cedar Holdings | Sample Beach Co-Invest I | 2026-09-30 | 9000000 | 12000000
        `,
      ),
      drawnSheet(
        'Deal terms',
        `
        Company              | Vehicle                  | Deal type | Currency
        Trial Cedar Holdings | Sample Beach Co-Invest I | Co-Invest | EUR
        `,
      ),
    ]);
    expect(open(reading)).toEqual([[2, null, { by: 'asked', named: 'EUR' }]]);
  });
});
