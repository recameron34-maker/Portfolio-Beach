import { describe, expect, it } from 'vitest';
import {
  dateCell,
  gridOf,
  readSheets,
  rowLines,
  saidLines,
  sheetOf,
  skippedLines,
} from './fixtures.js';
import { csvGrids } from './grids.js';
import type { BookCell, BookFileReading } from './reading.js';

/*
 * What stands under the flows of a ledger: what was called and what was distributed, the net of
 * the two, what is still held. Every name and figure here is invented.
 */

type Line = readonly (string | BookCell)[];
const HEAD: Line = ['Date', 'Investment', 'Type', 'Amount'];
const FLOWS: readonly Line[] = [
  [dateCell('2021-03-15'), 'Trial Cedar', 'Capital call', '12500000'],
  [dateCell('2022-07-01'), 'Trial Oak', 'Capital call', '10000000'],
  [dateCell('2023-12-29'), 'Trial Cedar', 'Dividend', '1250000'],
  [dateCell('2024-06-28'), 'Trial Oak', 'Legal fees', '35000'],
  [dateCell('2025-02-14'), 'Trial Oak', 'Recallable distribution', '500000'],
];
/** The same flows with a minus on the money paid in. */
const SIGNED = FLOWS.map((line): Line =>
  line.map((cell, i) =>
    i === 3 && (line[2] === 'Capital call' || line[2] === 'Legal fees') && typeof cell === 'string'
      ? `-${cell}`
      : cell,
  ),
);

const read = (...rows: Line[]): BookFileReading => readSheets(gridOf('Cash flows', [...rows]));
const totals = (reading: BookFileReading): string[] =>
  sheetOf(reading).totals.map(
    ({ row, stated, added, agrees }) => `${row}: ${stated} ${agrees ? '=' : 'not'} ${added}`,
  );
const TOTAL = 'It is a total of other rows.';
const NET = 'It is worked out from other rows.';
const BALANCE = 'It gives a value at a date, which is no cash flow.';
/** It names no investment, so it says how to add it. */
const VALUE = `${BALANCE} Add it on a sheet of its own, with the investment, the date and the value.`;

describe('totals under a ledger', () => {
  it('are compared with the flows of the types their words name', () => {
    const reading = read(
      HEAD,
      ...FLOWS,
      ['Total contributions', '', '', '22500000'],
      ['Total distributed', '', '', '1750000'],
      ['Total fees and expenses', '', '', '35000'],
      ['Total paid-in capital', '', '', '22535000'],
      ['Net cash flow', '', '', '-20785000'],
    );
    expect(sheetOf(reading)).toMatchObject({ kind: 'cash_flow', rowCount: 5, headerRow: 1 });
    expect(skippedLines(sheetOf(reading))).toEqual([
      `7: ${TOTAL}`,
      `8: ${TOTAL}`,
      `9: ${TOTAL}`,
      `10: ${TOTAL}`,
      `11: ${NET}`,
    ]);
    expect(totals(reading)).toEqual([
      '7: 22500000.00 = 22500000.00',
      '8: 1750000.00 = 1750000.00',
      '9: 35000.00 = 35000.00',
      '10: 22535000.00 = 22535000.00',
    ]);
    expect(reading.rows.flatMap(({ findings }) => findings)).toEqual([]);
    expect(saidLines(sheetOf(reading)).filter((line) => line.startsWith('warning'))).toEqual([]);
  });

  it('are found wherever their words stand: under the names, under the types, in a remark', () => {
    const lines = (at: number): Line[] =>
      [
        ['Total called', '22500000'],
        ['Total distributions', '1750000'],
        ['Net', '-20785000'],
      ].map(([words, amount]) =>
        Array.from({ length: 5 }, (_, i) =>
          i === 3 ? (amount ?? '') : i === at ? (words ?? '') : '',
        ),
      );
    for (const at of [1, 2, 4]) {
      const reading = read([...HEAD, 'Comment'], ...FLOWS, ...lines(at));
      expect(skippedLines(sheetOf(reading))).toEqual([`7: ${TOTAL}`, `8: ${TOTAL}`, `9: ${NET}`]);
      expect(totals(reading)).toEqual([
        '7: 22500000.00 = 22500000.00',
        '8: 1750000.00 = 1750000.00',
      ]);
      expect(sheetOf(reading)).toMatchObject({ rowCount: 5, needs: [] });
    }
  });

  it('may leave off the minus that the flows have', () => {
    const reading = read(
      HEAD,
      ...SIGNED,
      ['Total', '', '', '-20785000'],
      ['Total called', '', '', '22500000'],
      ['Contributions to date', '', '', '-22535000'],
    );
    expect(sheetOf(reading).rowCount).toBe(5);
    expect(totals(reading)).toEqual([
      '7: -20785000.00 = -20785000.00',
      '8: 22500000.00 = 22500000.00',
      '9: -22535000.00 = -22535000.00',
    ]);
  });

  it('are compared by the sign of the flows where no column has a type', () => {
    const reading = read(
      ['Date', 'Investment', 'Amount'],
      ...SIGNED.map(([date, name, , amount]): Line => [date ?? '', name ?? '', amount ?? '']),
      ['Total contributions', '', '22535000'],
      ['Total distributions', '', '1750000'],
      ['Net', '', '-20785000'],
    );
    expect(totals(reading)).toEqual(['7: 22535000.00 = 22535000.00', '8: 1750000.00 = 1750000.00']);
    expect(sheetOf(reading).rowCount).toBe(5);
  });

  it('are compared whichever way round the signs of a sheet are', () => {
    const reading = read(
      ['Date', 'Investment', 'Amount'],
      [dateCell('2021-03-15'), 'Trial Cedar', '12500000'],
      [dateCell('2022-07-01'), 'Trial Oak', '10000000'],
      [dateCell('2023-12-29'), 'Trial Cedar', '-1250000'],
      ['Total contributions', '', '22500000'],
      ['Total distributions', '', '1250000'],
      ['Total distributions', '', '1300000'],
    );
    expect(totals(reading)).toEqual([
      '5: 22500000.00 = 22500000.00',
      '6: 1250000.00 = 1250000.00',
      '7: 1300000.00 not 1250000.00',
    ]);
    expect(saidLines(sheetOf(reading))).toContain(
      'warning C7: Cell C7 states 1,300,000.00 for the amount, and the one row it covers says 1,250,000.00. Check that no row is missing.',
    );
  });

  it('can stand on two lines, one for each column of flows', () => {
    const reading = read(
      ['Date', 'Investment', 'Paid In', 'Distributed'],
      [dateCell('2021-03-15'), 'Trial Cedar', '12500000', ''],
      [dateCell('2023-12-29'), 'Trial Cedar', '', '1250000'],
      ['Total called', '', '12500000', ''],
      ['Total distributed', '', '', '1250000'],
      ['Net', '', '-11250000', ''],
      ['NAV', '', '', '18750000'],
    );
    expect(sheetOf(reading).rowCount).toBe(2);
    expect(skippedLines(sheetOf(reading))).toEqual([
      `4: ${TOTAL}`,
      `5: ${TOTAL}`,
      `6: ${NET}`,
      `7: ${VALUE}`,
    ]);
    expect(totals(reading)).toEqual(['4: 12500000.00 = 12500000.00', '5: 1250000.00 = 1250000.00']);
  });

  it('are found in a text file, where a figure is text as well', () => {
    const lines = [
      'Date,Investment,Type,Amount',
      '3/15/2021,Trial Cedar,Capital call,"12,500,000"',
      '7/1/2022,Trial Oak,Capital call,"10,000,000"',
      '12/29/2023,Trial Cedar,Dividend,"1,250,000"',
      '9/30/2026,NAV,,"31,250,000"',
      'Total called,,,"22,500,000"',
      ',,Total distributed,"1,250,000"',
      ',,,"(21,250,000)"',
    ];
    const reading = readSheets(csvGrids(lines.join('\n'), 'flows.csv'), [], 'flows.csv');
    expect(sheetOf(reading).rowCount).toBe(3);
    expect(skippedLines(sheetOf(reading))).toEqual([
      `5: ${VALUE}`,
      `6: ${TOTAL}`,
      `7: ${TOTAL}`,
      `8: ${NET}`,
    ]);
  });

  it('that are the net of flows without signs are worked out, and no sum', () => {
    const reading = read(HEAD, ...FLOWS, ['Total', '', '', '-20785000']);
    expect(skippedLines(sheetOf(reading))).toEqual([`7: ${NET}`]);
    expect(totals(reading)).toEqual([]);
    expect(saidLines(sheetOf(reading)).filter((line) => line.startsWith('warning'))).toEqual([]);
  });

  it('are said when they do not agree with what they name', () => {
    const reading = read(HEAD, ...FLOWS, ['Total capital calls', '', '', '22000000']);
    expect(totals(reading)).toEqual(['7: 22000000.00 not 22500000.00']);
    expect(saidLines(sheetOf(reading))).toContain(
      'warning D7: Cell D7 states 22,000,000.00 for the amount, and the 2 rows it covers add up to 22,500,000.00. Check that no row is missing.',
    );
  });

  it('are set aside and not compared when their words cannot be told', () => {
    const reading = read(HEAD, ...FLOWS, ['Total North American deals', '', '', '9000000']);
    expect(sheetOf(reading).rowCount).toBe(5);
    expect(skippedLines(sheetOf(reading))).toEqual([
      '7: It is a total of other rows, and is not compared with them here.',
    ]);
    expect(totals(reading)).toEqual([]);
  });

  it('close the flows of one investment at a time, under the vehicle it is in', () => {
    const flow = (date: string, type: string, amount: string): Line => [
      dateCell(date),
      type,
      amount,
    ];
    const reading = read(
      ['Date', 'Type', 'Amount'],
      ['Sample Beach Co-Invest I, L.P.'],
      ['Trial Cedar Holdings'],
      flow('2021-03-15', 'Capital call', '12500000'),
      flow('2023-12-29', 'Dividend', '1250000'),
      ['Total called', '', '12500000'],
      ['Total distributed', '', '1250000'],
      ['Trial Oak Holdings'],
      flow('2022-07-01', 'Capital call', '10000000'),
      ['Total called', '', '10000000'],
      ['Total distributed', '', '0'],
      ['Grand total called', '', '22500000'],
      ['Grand total distributed', '', '1250000'],
    );
    expect(rowLines(reading).map((line) => line.slice(line.indexOf('amount')))).toEqual([
      'amount 12500000.00 C4, vehicle Sample Beach Co-Invest I, L.P. A2, company Trial Cedar Holdings A3, currency USD',
      'amount 1250000.00 C5, vehicle Sample Beach Co-Invest I, L.P. A2, company Trial Cedar Holdings A3, currency USD',
      'amount 10000000.00 C9, vehicle Sample Beach Co-Invest I, L.P. A2, company Trial Oak Holdings A8, currency USD',
    ]);
    expect(totals(reading)).toEqual([
      '6: 12500000.00 = 12500000.00',
      '7: 1250000.00 = 1250000.00',
      '10: 10000000.00 = 10000000.00',
      '11: 0.00 = 0.00',
      '12: 22500000.00 = 22500000.00',
      '13: 1250000.00 = 1250000.00',
    ]);
  });

  it('are of one investment when its name stands beside them', () => {
    const reading = read(
      HEAD,
      ...FLOWS,
      ['', 'Trial Cedar', 'Total called', '12500000'],
      ['', 'Trial Oak', 'Total called', '10000000'],
      ['', 'Trial Oak', 'Net', '-9535000'],
    );
    expect(sheetOf(reading)).toMatchObject({ rowCount: 5, needs: [] });
    expect(totals(reading)).toEqual([
      '7: 12500000.00 = 12500000.00',
      '8: 10000000.00 = 10000000.00',
    ]);
  });
});

describe('a heading that says when the flows under it were', () => {
  it('is a year, a quarter or a month over flows with days of their own', () => {
    const [a, b, c] = [FLOWS[0] ?? [], FLOWS[2] ?? [], FLOWS[3] ?? []];
    const when = 'It is a heading over the rows under it, and says when they are of.';
    for (const [one, two] of [
      ['2021', '2023'],
      ['FY2021', 'FY 2023'],
      ['Q1 2021', 'Q4 2023'],
      ['Mar 2021', 'December 2023'],
    ]) {
      const reading = read(HEAD, [one ?? ''], a, ['Total', '', '', '12500000'], [two ?? ''], b, c);
      expect(sheetOf(reading)).toMatchObject({ rowCount: 3, needs: [] });
      expect(skippedLines(sheetOf(reading))).toEqual([`2: ${when}`, `4: ${TOTAL}`, `5: ${when}`]);
      expect(reading.rows.flatMap(({ findings }) => findings)).toEqual([]);
    }
  });

  it('is the day of the flows under it that have none', () => {
    const reading = read(
      HEAD,
      [dateCell('2021-03-15')],
      ['', 'Trial Cedar', 'Capital call', '12500000'],
      ['', 'Trial Oak', 'Capital call', '10000000'],
      [dateCell('2023-12-29')],
      ['', 'Trial Cedar', 'Dividend', '1250000'],
    );
    expect(rowLines(reading).map((line) => line.slice(0, line.indexOf(', flowType')))).toEqual([
      '3 cash_flow: date 2021-03-15 A2, company Trial Cedar B3',
      '4 cash_flow: date 2021-03-15 A2, company Trial Oak B4',
      '6 cash_flow: date 2023-12-29 A5, company Trial Cedar B6',
    ]);
    expect(skippedLines(sheetOf(reading))).toEqual([
      '2: It is the heading of the rows under it, and gives their date.',
      '5: It is the heading of the rows under it, and gives their date.',
    ]);
  });
});

describe('lines of a ledger that are no flow', () => {
  it('give a value, a balance or a commitment', () => {
    const reading = read(
      HEAD,
      ['Opening balance', '', '', '0'],
      ...SIGNED,
      ['Balance', '', '', '-20785000'],
      ['Paid in', '', '', '22535000'],
      ['Distributed', '', '', '1750000'],
      ['NAV as of 9/30/2026', '', '', '31250000'],
      [dateCell('2026-09-30'), 'Fair value', '', '31250000'],
      ['', '', 'Unfunded commitment', '2500000'],
      ['Total value', '', '', '33000000'],
    );
    expect(sheetOf(reading)).toMatchObject({ kind: 'cash_flow', confidence: 'sure', rowCount: 5 });
    expect(skippedLines(sheetOf(reading))).toEqual([
      `2: ${BALANCE}`,
      `8: ${BALANCE}`,
      `9: ${TOTAL}`,
      `10: ${TOTAL}`,
      `11: ${VALUE}`,
      `12: ${VALUE}`,
      '13: It gives a commitment, which is no cash flow.',
      `14: ${BALANCE}`,
    ]);
    expect(sheetOf(reading).needs).toEqual([]);
  });

  it('are told from the flows of a company with such a name', () => {
    const reading = read(
      HEAD,
      [dateCell('2021-03-15'), 'Net Capital Group', 'Capital call', '100'],
      [dateCell('2021-03-16'), 'Total Distribution Systems', 'Capital call', '200'],
      [dateCell('2021-03-17'), 'Value Retail', 'Dividend', '300'],
      [dateCell('2021-03-18'), 'Balance', 'Capital call', '400'],
      ['', 'Net Capital Group', '', '500'],
    );
    expect(rowLines(reading).map((line) => /company (.*?) B/.exec(line)?.[1])).toEqual([
      'Net Capital Group',
      'Total Distribution Systems',
      'Value Retail',
      'Balance',
      'Net Capital Group',
    ]);
  });
});
