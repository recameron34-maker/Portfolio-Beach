import type { BookSheetChoice } from '@pb/contracts';
import { describe, expect, it } from 'vitest';
import { drawnSheet, readSheets, saidLines, sheetOf, skippedLines } from './fixtures.js';
import type { BookFileReading } from './reading.js';

/*
 * Payments with a column for each day (decision 0041, D51): the working of a return as Excel turns
 * it, or what each fund has called and when. Every name and every figure here is made up.
 */

const I = 'Sample Beach Co-Invest I';
const II = 'Sample Beach Co-Invest II';
const CEDAR = 'Trial Cedar Holdings';
const BIRCH = 'Mock Birch Foods Inc';
const RIDGE = 'Example Ridgeline Fund VI';
const TARN = 'Mock Tarn Energy Fund II';

const FIELDS = ['company', 'fund', 'vehicle', 'date', 'flowType', 'amount'];
const records = (reading: BookFileReading): string[] =>
  reading.rows
    .map(({ kind, values }) =>
      [kind, ...FIELDS.flatMap((field) => values[field] ?? [])]
        .map((text) => String(text).replace(/^flow_type\./, ''))
        .join(' | '),
    )
    .sort((a, b) => (a < b ? -1 : 1));
const said = (reading: BookFileReading): string => saidLines(sheetOf(reading)).join('\n');
const read = (lines: readonly string[], choices: BookSheetChoice[] = []): BookFileReading =>
  readSheets(drawnSheet('Data', `\n${lines.join('\n')}\n`), choices);

/** What was paid for and received from two companies on three days, minus for what was paid. */
const BOTH_WAYS = [
  'Company | 2025-03-14 | 2025-07-02 | 2026-02-19',
  `${CEDAR} | -9000000 | -1000000 | 4000000`,
  `${BIRCH} | -7500000 | | 2000000`,
];
const AS_A_LIST = [
  'Company | Date | Amount',
  `${CEDAR} | 2025-03-14 | -9000000`,
  `${CEDAR} | 2025-07-02 | -1000000`,
  `${CEDAR} | 2026-02-19 | 4000000`,
  `${BIRCH} | 2025-03-14 | -7500000`,
  `${BIRCH} | 2026-02-19 | 2000000`,
];

describe('payments with a column for each day', () => {
  it.each([
    'Co-investment flows (USD)',
    'Cash flows since inception (USD)',
    'IRR by investment (USD)',
    'Our co-investments (USD)',
  ])('are read as the list of them is: %s', (title) => {
    const list = read([title, ...AS_A_LIST]);
    const reading = read([title, ...BOTH_WAYS]);
    expect(list.rows).toHaveLength(5);
    expect(records(reading)).toEqual(records(list));
    expect(said(reading)).toContain(
      'It has a column for each day: each row is read once for every day it has a figure under.',
    );
    expect(reading.rows[0]?.cells).toMatchObject({ company: 'A3', date: 'B2', amount: 'B3' });
  });

  it('are what was paid in or received, as the title says', () => {
    for (const [title, corner] of [
      ['Capital calls (USD)', 'Fund'],
      ['Distributions received (USD)', 'Fund'],
      ['Contributions (USD)', 'Fund'],
    ] as const) {
      const list = read([
        title,
        `${corner} | Date | Amount`,
        `${RIDGE} | 2025-03-14 | 2500000`,
        `${RIDGE} | 2025-07-02 | 1000000`,
        `${TARN} | 2025-03-14 | 1500000`,
        `${TARN} | 2026-02-19 | 2000000`,
      ]);
      const reading = read([
        title,
        `${corner} | 2025-03-14 | 2025-07-02 | 2026-02-19`,
        `${RIDGE} | 2500000 | 1000000 | `,
        `${TARN} | 1500000 | | 2000000`,
      ]);
      expect(list.rows, title).toHaveLength(4);
      expect(records(reading), title).toEqual(records(list));
    }
  });

  it('are of the type a column gives for each row', () => {
    const reading = read([
      'Cash flows (USD)',
      'Fund | Type | 2025-03-14 | 2025-07-02 | 2026-02-19',
      `${RIDGE} | Contribution | 2500000 | 1000000 | `,
      `${RIDGE} | Distribution | | | 750000`,
    ]);
    expect(records(reading)).toEqual([
      `cash_flow | ${RIDGE} | 2025-03-14 | contribution | 2500000.00`,
      `cash_flow | ${RIDGE} | 2025-07-02 | contribution | 1000000.00`,
      `cash_flow | ${RIDGE} | 2026-02-19 | distribution | 750000.00`,
    ]);
  });

  it('are of the name over the rows where these say what each payment is', () => {
    const list = read([
      'Cash flows by fund (USD)',
      'Type | Date | Amount',
      RIDGE,
      'Contributions | 2025-03-14 | 2500000',
      'Contributions | 2025-07-02 | 1000000',
      'Distributions | 2026-02-19 | 750000',
      TARN,
      'Contributions | 2025-03-14 | 1500000',
      'Distributions | 2026-02-19 | 2000000',
    ]);
    const reading = read([
      'Cash flows by fund (USD)',
      ' | 2025-03-14 | 2025-07-02 | 2026-02-19',
      RIDGE,
      'Contributions | 2500000 | 1000000 | ',
      'Distributions | | | 750000',
      TARN,
      'Contributions | 1500000 | | ',
      'Distributions | | | 2000000',
    ]);
    expect(list.rows).toHaveLength(5);
    expect(records(reading)).toEqual(records(list));
    expect(records(reading)[0]).toBe(
      `cash_flow | ${RIDGE} | 2025-03-14 | contribution | 2500000.00`,
    );
    expect(sheetOf(reading).needs).toEqual([]);
  });

  it('are of the company the title names where the rows say only what moved', () => {
    const title = `${CEDAR}: cash flows (USD)`;
    const expected = [
      `cash_flow | ${CEDAR} | 2025-03-14 | contribution | 9000000.00`,
      `cash_flow | ${CEDAR} | 2025-07-02 | contribution | 1000000.00`,
      `cash_flow | ${CEDAR} | 2026-02-19 | distribution | 4000000.00`,
    ];
    for (const corner of ['', 'Date', 'Type', 'USD']) {
      const reading = read([
        title,
        `${corner} | 2025-03-14 | 2025-07-02 | 2026-02-19`,
        'Contributions | 9000000 | 1000000 | ',
        'Distributions | | | 4000000',
      ]);
      expect(records(reading), corner).toEqual(expected);
      expect(sheetOf(reading).needs, corner).toEqual([]);
    }
  });

  it('are the working of one return, with what the company is worth on the last day', () => {
    const list = read([
      `${CEDAR}: XIRR`,
      'Date | Amount',
      '2025-03-14 | -9000000',
      '2025-07-02 | -1000000',
      '2026-02-19 | 4000000',
      '2026-09-30 | 12000000',
      'XIRR | 24.1%',
    ]);
    expect(list.rows.map(({ kind }) => kind)).toEqual([
      ...['cash_flow', 'cash_flow', 'cash_flow'],
      'mark',
    ]);
    for (const [title, corner, label] of [
      [`${CEDAR}: XIRR`, '', 'Cash flow'],
      [`${CEDAR}: XIRR`, 'Date', 'Cash flow'],
      [`${CEDAR}: XIRR`, 'Date', 'Net cash flows'],
      [`${CEDAR}: cash flows`, '', 'Amount'],
    ] as const) {
      const which = `${title}, ${corner}, ${label}`;
      const reading = read([
        title,
        `${corner} | 2025-03-14 | 2025-07-02 | 2026-02-19 | 2026-09-30`,
        `${label} | -9000000 | -1000000 | 4000000 | 12000000`,
        'XIRR | 24.1%',
      ]);
      expect(records(reading), which).toEqual(records(list));
      expect(said(reading), which).toContain(
        'note E2: Column E, 2026-09-30, gives what each investment is worth and is no money received: it is the last day, at the end of a quarter, above zero, and a return is worked out from it. "Data, our value" reads it.',
      );
    }
  });

  it('are not read twice where one row adds another up', () => {
    for (const [one, another] of [
      ['Cash flow', 'Cumulative cash flow'],
      ['Cash flow', 'Net cash flow after fees'],
      ['Net cash flow', 'Running total'],
    ] as const) {
      const reading = read([
        `${CEDAR}: cash flows (USD)`,
        ' | 2025-03-14 | 2025-07-02 | 2026-02-19',
        `${one} | -9000000 | -1000000 | 4000000`,
        `${another} | -9000000 | -10000000 | -6000000`,
      ]);
      const read1 = records(reading).length;
      expect([0, 3], `${one}, ${another}`).toContain(read1);
    }
  });

  it('are refused as the list of them is where nothing says with whom they were', () => {
    const list = read([
      'Capital calls (USD)',
      'Vehicle | Date | Amount',
      `${I} | 2025-03-14 | 2500000`,
      `${I} | 2025-07-02 | 1000000`,
      `${II} | 2025-03-14 | 1500000`,
      `${II} | 2025-07-02 | 500000`,
    ]);
    const reading = read([
      'Capital calls (USD)',
      'Vehicle | 2025-03-14 | 2025-07-02',
      `${I} | 2500000 | 1000000`,
      `${II} | 1500000 | 500000`,
    ]);
    expect(list.rows).toEqual([]);
    expect(reading.rows).toEqual([]);
    expect(said(list)).toContain('A cash flow needs the fund or the company it was with.');
    expect(said(reading)).toContain('A cash flow needs the fund or the company it was with.');
  });

  it('are asked about as in a list where a day can be read two ways', () => {
    const list = read([
      'Capital calls (USD)',
      'Fund | Date | Amount',
      `${RIDGE} | 03/04/2025 | 2500000`,
      `${RIDGE} | 05/06/2025 | 1000000`,
      `${TARN} | 03/04/2025 | 1500000`,
    ]);
    const lines = [
      'Capital calls (USD)',
      'Fund | 03/04/2025 | 05/06/2025',
      `${RIDGE} | 2500000 | 1000000`,
      `${TARN} | 1500000 | `,
    ];
    const reading = read(lines);
    expect(sheetOf(list).needs.map(({ field }) => field)).toEqual(['dateOrder']);
    expect(sheetOf(reading).needs.map(({ field }) => field)).toEqual(['dateOrder']);
    // Another day of the same row settles it.
    const settled = read(lines.map((line) => line.replace('05/06/2025', '05/16/2025')));
    expect(sheetOf(settled).needs).toEqual([]);
    expect(new Set(settled.rows.map(({ values }) => values.date))).toEqual(
      new Set(['2025-03-04', '2025-05-16']),
    );
  });

  it('stand beside figures of the whole row, which are no payments', () => {
    const reading = read([
      'Capital calls (USD)',
      'Fund | Commitment | 14-Mar-25 | 2-Jul-25 | Total called | Unfunded',
      `${RIDGE} | 20000000 | 2500000 | 1000000 | 3500000 | 16500000`,
      `${TARN} | 10000000 | 1500000 | - | 1500000 | 8500000`,
    ]);
    expect(records(reading)).toEqual([
      `cash_flow | ${RIDGE} | 2025-03-14 | contribution | 2500000.00`,
      `cash_flow | ${RIDGE} | 2025-07-02 | contribution | 1000000.00`,
      `cash_flow | ${TARN} | 2025-03-14 | contribution | 1500000.00`,
    ]);
    expect(said(reading)).toContain(
      'Column B, "Commitment", is not read: it is of the whole row, and of none of the days. It holds 2 cells.',
    );
  });

  it('are not counted again by a total, and the total of a day is compared with it', () => {
    const lines = (total: string): string[] => [
      'Cash flows since inception (USD)',
      'Company | Vehicle | 2025-03-14 | 2025-07-02 | 2026-02-19 | Total',
      `${CEDAR} | ${I} | -9000000 | -1000000 | 4000000 | -6000000`,
      `${BIRCH} | ${II} | -7500000 | | 2000000 | -5500000`,
      `Total | | ${total} | -1000000 | 6000000 | -11500000`,
    ];
    const reading = read(lines('-16500000'));
    expect(records(reading)).toEqual([
      `cash_flow | ${BIRCH} | ${II} | 2025-03-14 | -7500000.00`,
      `cash_flow | ${BIRCH} | ${II} | 2026-02-19 | 2000000.00`,
      `cash_flow | ${CEDAR} | ${I} | 2025-03-14 | -9000000.00`,
      `cash_flow | ${CEDAR} | ${I} | 2025-07-02 | -1000000.00`,
      `cash_flow | ${CEDAR} | ${I} | 2026-02-19 | 4000000.00`,
    ]);
    expect(said(reading)).toContain(
      'Column F, "Total", is not read: it adds up the columns of the days.',
    );
    expect(sheetOf(reading).totals.map(({ agrees }) => agrees)).toEqual([true, true, true]);
    const apart = sheetOf(read(lines('-17500000'))).totals;
    expect(apart.map(({ cell, agrees }) => [cell, agrees])).toEqual([
      ['C5', false],
      ['D5', true],
      ['E5', true],
    ]);
  });

  it('are none on the day that gives what each investment is worth', () => {
    const reading = read([
      'IRR by investment (USD)',
      'Company | 2025-03-14 | 2025-07-02 | 2026-02-19 | 2026-09-30 | IRR',
      `${CEDAR} | -9000000 | -1000000 | 4000000 | 12000000 | 24.1%`,
      `${BIRCH} | -7500000 | | 2000000 | 9000000 | 19.0%`,
    ]);
    expect(records(reading)).toEqual([
      ...records(read(['IRR by investment', ...AS_A_LIST])),
      `mark | ${BIRCH}`,
      `mark | ${CEDAR}`,
    ]);
    expect(said(reading)).toContain(
      'note E2: Column E, 2026-09-30, gives what each investment is worth and is no money received: it is the last day, at the end of a quarter, above zero for them all, and a return is worked out from it. "Data, our value" reads them.',
    );
  });

  it('are none on a last day that alone has something for each of several', () => {
    const reading = read([
      'Company | 2025-03-14 | 2025-07-02 | 2026-02-19 | 2026-09-30',
      `${CEDAR} | -9000000 | -1000000 | 4000000 | 12000000`,
      `${BIRCH} | -7500000 | | 2000000 | 9000000`,
      'Demo Foundry Group | | -3000000 | | 3500000',
    ]);
    expect(sheetOf(reading).rowCount).toBe(6);
    expect(sheetOf(reading, 'Data, our value').rowCount).toBe(3);
    expect(said(reading)).toContain(
      'note E1: Column E, 2026-09-30, gives what each investment is worth and is no money received: it is the last day, at the end of a quarter, and the only one with an amount above zero for all 3. "Data, our value" reads them.',
    );
  });

  it('are read under the ends of quarters once a person says that they are payments', () => {
    const lines = [
      'Capital calls (USD)',
      'Fund | 2025-03-31 | 2025-06-30 | 2025-09-30',
      `${RIDGE} | 2500000 | 1000000 | 750000`,
    ];
    const reading = read(lines);
    expect(reading.rows).toEqual([]);
    expect(said(reading)).toContain('It adds cash flows up by period, and is not read');
    const told = read(lines, [{ sheet: 'Data', use: true, kind: 'cash_flow' }]);
    expect(
      told.rows.map(({ values: { date, amount } }) => `${date ?? ''} ${amount ?? ''}`),
    ).toEqual(['2025-03-31 2500000.00', '2025-06-30 1000000.00', '2025-09-30 750000.00']);
  });

  it('are not taken for granted where nothing says so', () => {
    const values = [
      'Company | 2025-03-14 | 2025-07-02 | 2026-02-19',
      `${CEDAR} | 9000000 | 10000000 | 14000000`,
      `${BIRCH} | 7500000 | 7500000 | 8000000`,
    ];
    expect(sheetOf(read(values)).needs.map(({ field }) => field)).toEqual(['figure']);
    const named = read(['Fair value (USD)', ...values]);
    expect(new Set(named.rows.map(({ kind }) => kind))).toEqual(new Set(['mark']));
    // Whoever says that they are values has looked at them.
    const told = read(BOTH_WAYS, [{ sheet: 'Data', use: true, kind: 'mark' }]);
    expect(sheetOf(told).kind).toBe('mark');
  });

  it('are told by what they are under names across too', () => {
    const reading = read([
      `Date | ${CEDAR} | ${BIRCH}`,
      '2025-03-14 | -9000000 | -7500000',
      '2025-07-02 | -1000000 | ',
      '2026-02-19 | 4000000 | 2000000',
    ]);
    expect(records(reading)).toEqual(records(read(AS_A_LIST)));
    expect(skippedLines(sheetOf(reading))).toEqual([]);
  });
});
