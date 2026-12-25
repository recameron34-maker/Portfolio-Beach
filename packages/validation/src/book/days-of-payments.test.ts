import { describe, expect, it } from 'vitest';
import { drawnSheet, readSheets, saidLines, sheetOf, skippedLines } from './fixtures.js';

/*
 * Payments with a column for each day, told from what stood in an account on each of them
 * (decision 0041, D51). Every name and every figure here is made up.
 */

const kindOf = (lines: string, name = 'Data'): string | null =>
  sheetOf(readSheets(drawnSheet(name, `\n${lines}\n`))).kind;

const BOTH_WAYS = `
   | 2026-07-08 | 2026-07-31 | 2026-08-14 | 2026-09-16 | 2026-09-30 | Net for the quarter
  Sample Beach Co-Invest II | | | | | |
  Sample Orchard Dental | | 1,350,000 | | | 900,000 | 2,250,000
  Mock Ferry Logistics | (1,125,000) | | | | | (1,125,000)
  Sample Beach Co-Invest III | | | | | |
  Mock Ferry Logistics | (375,000) | | | | | (375,000)
  Demo Quartz Coatings | | | (2,000,000) | (500,000) | | (2,500,000)
  Total | (1,500,000) | 1,350,000 | (2,000,000) | (500,000) | 900,000 | (1,750,000)`;
const SIX = [
  '2026-07-08 Mock Ferry Logistics Sample Beach Co-Invest II contribution -1125000.00',
  '2026-07-08 Mock Ferry Logistics Sample Beach Co-Invest III contribution -375000.00',
  '2026-07-31 Sample Orchard Dental Sample Beach Co-Invest II distribution 1350000.00',
  '2026-08-14 Demo Quartz Coatings Sample Beach Co-Invest III contribution -2000000.00',
  '2026-09-16 Demo Quartz Coatings Sample Beach Co-Invest III contribution -500000.00',
  '2026-09-30 Sample Orchard Dental Sample Beach Co-Invest II distribution 900000.00',
];
const paid = (lines: string, name: string, file?: string): string[] =>
  readSheets(drawnSheet(name, `\n${lines}\n`), [], file)
    .rows.map(({ kind, values }) =>
      [
        kind === 'cash_flow' ? '' : kind,
        values.date,
        values.company ?? values.fund,
        values.vehicle,
        String(values.flowType ?? '').replace('flow_type.', ''),
        values.amount,
      ]
        .filter((part) => part !== '' && part !== undefined)
        .join(' '),
    )
    .sort((a, b) => (a < b ? -1 : 1));

describe('cash movements with a column for each day', () => {
  it.each([
    'Co-investment cash movements, Q3 2026 (USD)',
    'Co-investment payments, Q3 2026 (USD)',
    'Money in and out of our co-investments (USD)',
    'Our co-investments, third quarter (USD)',
  ])('are payments and no cash balance: %s', (title) => {
    const lines = `${title}
      Money out in brackets, money in without
      ${BOTH_WAYS}`;
    expect(paid(lines, 'Cash Q3', 'Co-invest cash Q3 2026.xlsx')).toEqual(SIX);
  });

  it('are no cash balance under a tab called "Cash", for some of them are below nought', () => {
    const lines = `
      Company | Vehicle | 2026-07-08 | 2026-07-31 | 2026-08-14 | 2026-09-30 | Q3 2026
      Mock Ferry Logistics | Sample Beach Co-Invest II | -1125000 | | | | -1125000
      Mock Ferry Logistics | Sample Beach Co-Invest III | -375000 | | | | -375000
      Sample Orchard Dental | Sample Beach Co-Invest II | | 1350000 | | 900000 | 2250000
      Demo Quartz Coatings | Sample Beach Co-Invest III | | | -2000000 | | -2000000
      Total | | -1500000 | 1350000 | -2000000 | 900000 | -1250000`;
    // What a sign stands for is not said here, so it is settled when the payments are planned.
    const five = SIX.filter((line) => !line.startsWith('2026-09-16'));
    expect(paid(lines, 'Cash Q3')).toEqual(
      five.map((line) => line.replace(/ (?:contribution|distribution)/, '')),
    );
    expect(saidLines(sheetOf(readSheets(drawnSheet('Cash Q3', lines)))).join('\n')).toContain(
      'some are above nought and some below',
    );
  });

  it('are left a cash balance where each day has one, whatever its sign', () => {
    const lines = `
      Company | 2026-03-31 | 2026-06-30 | 2026-09-30
      Mock Ferry Logistics | 12000000 | 9500000 | 11250000
      Sample Orchard Dental | 4000000 | -350000 | 1200000`;
    expect(kindOf(lines, 'Cash')).toBe('quarter');
  });

  it('are no values though they are said to be by value date', () => {
    const lines = `Paid (-) and received (+) by value date, USD
      Programme | Fund | 2026-07-15 | 2026-08-03 | 2026-09-28 | Total Q3
      Sample Lagoon Programme I | Example Ridge Buyout VII | | -650000 | | -650000
      Sample Lagoon Programme I | Mock Sprint Growth III | | | 900000 | 900000
      Sample Lagoon Programme I | Trial Quay Secondaries IV | -380000 | | 2240000 | 1860000
      Sample Lagoon Programme II | Example Ridge Buyout VII | | -975000 | | -975000`;
    const reading = readSheets(drawnSheet('Calls and dists', `\n${lines}\n`));
    expect(reading.rows.map(({ kind }) => kind)).toEqual(Array(5).fill('cash_flow'));
    expect(saidLines(sheetOf(reading)).join('\n')).toContain(
      'Column F, "Total Q3", is not read: it adds up',
    );
  });
});

describe('what was called and distributed with a column for each day', () => {
  const CALLED = `
    Fund | Type | 15-Jan-26 | 27-Feb-26 | 31-Mar-26 | 12-May-26 | 30-Jun-26 | H1 2026
    Example Ridge Buyout VII | Called | 1,850 | | | 2,400 | | 4,250
     | Distributed | | | 3,100 | | | 3,100
    Trial Meridian Growth Fund II | Called | | 1,200 | | | 975 | 2,175
     | Distributed | | | | | | -
    Trial Quay Secondaries IV | Called | 640 | | | | | 640
     | Distributed | | 2,050 | | | 1,780 | 3,830
    Total called | | 2,490 | 1,200 | - | 2,400 | 975 | 7,065
    Total distributed | | - | 2,050 | 3,100 | - | 1,780 | 6,930`;
  const EIGHT = [
    '2026-01-15 Example Ridge Buyout VII Sample Lagoon Programme II contribution 1850000.00',
    '2026-01-15 Trial Quay Secondaries IV Sample Lagoon Programme II contribution 640000.00',
    '2026-02-27 Trial Meridian Growth Fund II Sample Lagoon Programme II contribution 1200000.00',
    '2026-02-27 Trial Quay Secondaries IV Sample Lagoon Programme II distribution 2050000.00',
    '2026-03-31 Example Ridge Buyout VII Sample Lagoon Programme II distribution 3100000.00',
    '2026-05-12 Example Ridge Buyout VII Sample Lagoon Programme II contribution 2400000.00',
    '2026-06-30 Trial Meridian Growth Fund II Sample Lagoon Programme II contribution 975000.00',
    '2026-06-30 Trial Quay Secondaries IV Sample Lagoon Programme II distribution 1780000.00',
  ];
  const TITLE = 'Sample Lagoon Programme II - paid and received, first half 2026, USD 000';

  it.each(['H1 2026', 'Total', 'YTD', 'Total H1', '2026'])(
    'is a payment on each day, and "%s" adds them up',
    (sum) => {
      expect(paid(`${TITLE}\n${CALLED.replace('H1 2026', sum)}`, 'H1 2026')).toEqual(EIGHT);
    },
  );

  it('is asked nothing, for a line without a payment is no heading', () => {
    const sheet = sheetOf(readSheets(drawnSheet('H1 2026', `\n${TITLE}\n${CALLED}\n`)));
    expect(sheet.needs).toEqual([]);
    expect(saidLines(sheet).filter((line) => line.startsWith('warning'))).toEqual([]);
    expect(skippedLines(sheet)).toContain('7: It has no figure under any name.');
  });

  it('is so without a column that adds them up', () => {
    const lines = CALLED.split('\n')
      .map((line) => line.replace(/ \|[^|]*$/, ''))
      .join('\n');
    expect(paid(`${TITLE}\n${lines}`, 'H1 2026')).toEqual(EIGHT);
  });
});

describe('an account at each of several days', () => {
  it('is no payment at the ends of quarters', () => {
    const reading = readSheets(
      drawnSheet(
        'Called',
        `
        Called by fund, first half 2026, USD
        Fund | 31-Mar-26 | 30-Jun-26 | 30-Sep-26
        Example Ridge Buyout VII | 1,850,000 | | 2,400,000
        Trial Quay Secondaries IV | | 640,000 |
        `,
      ),
    );
    expect(reading.rows).toEqual([]);
  });

  it('is a value though the last day is today', () => {
    expect(
      kindOf(`NAV by fund, USD
        Fund | 30-Jun-26 | 30-Sep-26 | 15-Dec-26
        Example Ridge Buyout VII | 18,500,000 | 19,250,000 | 19,400,000
        Trial Quay Secondaries IV | 6,400,000 | | `),
    ).toBe('mark');
  });

  it('is a value on ordinary days too, where most lines have one on each', () => {
    expect(
      kindOf(`NAV by fund, USD
        Fund | 15-Jan-26 | 12-May-26 | 14-Aug-26
        Example Ridge Buyout VII | 18,500,000 | 19,250,000 | 19,400,000
        Trial Meridian Growth Fund II | 5,100,000 | 5,300,000 | 5,250,000
        Trial Quay Secondaries IV | 6,400,000 | | `),
    ).toBe('mark');
  });
});
