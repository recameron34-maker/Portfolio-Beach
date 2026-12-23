import { describe, expect, it } from 'vitest';
import { drawnSheet, readSheets, saidLines, sheetOf, skippedLines } from './fixtures.js';
import type { BookFileReading } from './reading.js';

/*
 * Rows that add up others in another way (decision 0041, D7): "By sector" under a schedule, "Top
 * 10 investments", a summary by year under a ledger. Taken for records they would put the
 * portfolio in the book twice. Every name and figure is invented.
 */

const read = (...lines: string[]): BookFileReading =>
  readSheets(drawnSheet('Holdings', `\n${lines.join('\n')}\n`));
/** What each record holds in some of its fields. */
const records = ({ rows }: BookFileReading, ...fields: string[]): string[] =>
  rows.map(({ row, values }) =>
    [String(row), ...fields.map((field) => values[field] ?? 'none')].join(' | '),
  );
const said = (reading: BookFileReading): string[] =>
  saidLines(sheetOf(reading)).filter(
    (line) => !/It has a row for each|names no currency|holds the figures that/.test(line),
  );
const totals = (reading: BookFileReading): string[] =>
  sheetOf(reading).totals.map(
    ({ row, field, agrees }) => `${row} ${field} ${agrees ? 'agrees' : 'differs'}`,
  );

const [CEDAR, OAK, PINE] = ['Trial Cedar Holdings', 'Trial Oak Holdings', 'Trial Pine Holdings'];
const TITLE = 'Sample Beach Co-Invest I, September 30, 2026';
const HEADINGS = 'Company | Cost | FMV';
const COMPANIES = [`${CEDAR} | 10000000 | 12000000`, `${OAK} | 5000000 | 6000000`];
const BOTH = ['3 | Trial Cedar Holdings | 10000000.00', '4 | Trial Oak Holdings | 5000000.00'];
const OVER =
  'It is a heading over the rows under it, and says that they add up the others in another way.';
const SUM = 'It adds up other rows in another way, as the heading over it says.';

describe('rows under a heading that says they add up others', () => {
  it('are no records, group by group, and their totals are compared', () => {
    const reading = read(
      TITLE,
      HEADINGS,
      ...COMPANIES,
      'Total | 15000000 | 18000000',
      '',
      'By sector',
      'Healthcare | 10000000 | 12000000',
      'Software | 5000000 | 6000000',
      'Total | 15000000 | 18000000',
      '',
      'Geographic mix',
      'North America | 15000000 | 18000000',
    );
    expect(records(reading, 'company', 'cost')).toEqual(BOTH);
    expect(skippedLines(sheetOf(reading))).toEqual([
      '1: It stands over the table.',
      '5: It is a total of other rows.',
      '6: It is empty.',
      `7: ${OVER}`,
      `8: ${SUM}`,
      `9: ${SUM}`,
      '10: It is a total of other rows.',
      '11: It is empty.',
      `12: ${OVER}`,
      `13: ${SUM}`,
    ]);
    expect(totals(reading)).toEqual([
      '5 cost agrees',
      '5 value agrees',
      '10 cost agrees',
      '10 value agrees',
    ]);
    expect(sheetOf(reading).needs).toEqual([]);
    expect(said(reading)).toEqual([]);
  });

  it('have a total of their own, which is not compared where it is of some rows only', () => {
    const reading = read(
      TITLE,
      HEADINGS,
      ...COMPANIES,
      `${PINE} | 1000000 | 1000000`,
      '',
      'Top 2 investments',
      ...COMPANIES,
      'Total | 15000000 | 18000000',
    );
    expect(records(reading, 'company', 'cost')).toEqual([
      ...BOTH,
      '5 | Trial Pine Holdings | 1000000.00',
    ]);
    expect(skippedLines(sheetOf(reading)).slice(-4)).toEqual([
      `7: ${OVER}`,
      `8: ${SUM}`,
      `9: ${SUM}`,
      '10: It is a total of other rows, and is not compared with them here.',
    ]);
    expect(totals(reading)).toEqual([]);
    expect(said(reading)).toEqual([]);
  });

  it('are none of a list of commitments nor of a ledger either', () => {
    const commitments = read(
      'As of September 30, 2026',
      'Fund | Vehicle | Commitment | NAV',
      'Example Growth Partners III | Sample Beach Fund of Funds I | 10000000 | 7000000',
      'Sample Harbor Buyout V | Sample Beach Fund of Funds I | 20000000 | 10000000',
      '',
      'By vintage year',
      '2021 | | 10000000 | 7000000',
      '2023 | | 20000000 | 10000000',
    );
    expect(records(commitments, 'fund', 'committed')).toEqual([
      '3 | Example Growth Partners III | 10000000.00',
      '4 | Sample Harbor Buyout V | 20000000.00',
    ]);
    const ledger = read(
      'Date | Company | Type | Amount',
      '1/15/2024 | Trial Cedar Holdings | Contribution | 5000000',
      '3/31/2025 | Trial Cedar Holdings | Distribution | 1000000',
      '',
      'By year',
      '2024 | | Contribution | 5000000',
      '2025 | | Distribution | 1000000',
    );
    expect(records(ledger, 'date', 'amount')).toEqual([
      '2 | 2024-01-15 | 5000000.00',
      '3 | 2025-03-31 | 1000000.00',
    ]);
    for (const reading of [commitments, ledger]) expect(said(reading)).toEqual([]);
  });

  it('end with the next heading that says whose the rows are', () => {
    const reading = read(
      'Schedule of investments, September 30, 2026',
      HEADINGS,
      'Sample Beach Co-Invest I',
      ...COMPANIES,
      'By sector',
      'Healthcare | 10000000 | 12000000',
      'Software | 5000000 | 6000000',
      'Sample Beach Co-Invest II',
      `${PINE} | 7000000 | 8000000`,
    );
    expect(records(reading, 'vehicle', 'company', 'cost')).toEqual([
      '4 | Sample Beach Co-Invest I | Trial Cedar Holdings | 10000000.00',
      '5 | Sample Beach Co-Invest I | Trial Oak Holdings | 5000000.00',
      '10 | Sample Beach Co-Invest II | Trial Pine Holdings | 7000000.00',
    ]);
  });

  it('are asked about where no row stands before them, since they are then the only ones', () => {
    const reading = read(TITLE, HEADINGS, 'By size', ...COMPANIES);
    expect(records(reading, 'company')).toEqual([
      '4 | Trial Cedar Holdings',
      '5 | Trial Oak Holdings',
    ]);
    expect(sheetOf(reading).needs.map(({ field, reason }) => `${field}: ${reason}`)).toEqual([
      'sections: Row 3 ("By size") stands over a group of rows, and nothing says what a name there is of.',
    ]);
  });
});
