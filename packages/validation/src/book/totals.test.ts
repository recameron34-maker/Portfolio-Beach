import { describe, expect, it } from 'vitest';
import { D } from '@pb/calc';
import type { BookSheet } from '@pb/contracts';
import { drawnSheet, gridOf, readSheets, saidLines, sheetOf } from './fixtures.js';
import type { BookCell, BookGrid } from './reading.js';

/*
 * A total that a sheet states, against the rows it covers (decision 0041, D7 and D23). The sums
 * here are added up in whole numbers beside the reader, never by it.
 */

/** Each total with what its rows add up to, and all that is said of the sheet. */
function statedIn(grid: BookGrid): { totals: string[]; said: string[] } {
  const sheet = sheetOf(readSheets(grid));
  const line = ({ field, stated, added, agrees }: BookSheet['totals'][number]): string =>
    `${field} ${stated} ${agrees ? 'agrees' : `against ${added}`}`;
  return { totals: sheet.totals.map(line), said: saidLines(sheet) };
}

const NAMES = ['Cedar', 'Birch', 'Maple', 'Willow', 'Aspen', 'Hazel', 'Rowan', 'Alder', 'Larch'];
const ENDS = ['Holdings', 'Group', 'Partners', 'Company', 'Foods', 'Systems', 'Works'];
/** Sixty names, each once. */
const companies = Array.from(
  { length: 60 },
  (_, i) => `Example ${NAMES[i % 9] ?? ''} ${ENDS[Math.floor(i / 9)] ?? ''}`,
);
const number = (text: string): BookCell => ({ text, kind: 'number', percent: false });

/** Sixty holdings with a total under them; each figure as its cell holds it. */
const schedule = (heading: string, figures: readonly string[], total: string): BookGrid =>
  gridOf('Holdings', [
    ['Company', 'Vehicle', heading, 'As of', 'Currency'],
    ...figures.map((figure, i) => [
      companies[i] ?? '',
      'Sample Beach Co-Invest I',
      number(figure),
      '30 Sep 2026',
      'USD',
    ]),
    ['Total', '', number(total), '', ''],
  ]);

describe('a total stated in a sheet', () => {
  it('is no sum of two currencies, not even where the figures add up to it', () => {
    const grid = drawnSheet(
      'Holdings',
      `
      Company                | Vehicle                  | Paid in    | Value      | As of      | Currency
      Example Cedar Holdings | Sample Beach Co-Invest I | 12,000,000 | 15,000,000 | 2026-09-30 | USD
      Example Birch Group    | Sample Beach Co-Invest I | 8,000,000  | 9,250,000  | 2026-09-30 | EUR
      Total                  |                          | 20,000,000 | 24,000,000 |            |
      `,
    );
    expect(statedIn(grid)).toEqual({
      totals: ['paidIn 20000000.00 against 20000000.00', 'value 24000000.00 against 24250000.00'],
      said: [
        'note C4: Cell C4 states 20,000,000.00 for the paid in to date, and the 2 rows it covers add up to 20,000,000.00. They are in EUR and USD, and amounts in different currencies have no sum.',
        'note D4: Cell D4 states 24,000,000.00 for the value, and the 2 rows it covers add up to 24,250,000.00. They are in EUR and USD, and amounts in different currencies have no sum.',
      ],
    });
  });

  it('is a sum of one currency where the rows in the other have nothing in its column', () => {
    const grid = drawnSheet(
      'Holdings',
      `
      Company                | Vehicle                  | Paid in    | Value     | As of      | Currency
      Example Cedar Holdings | Sample Beach Co-Invest I | 12,000,000 | 9,000,000 | 2026-09-30 | USD
      Example Birch Group    | Sample Beach Co-Invest I | 3,000,000  | 0         | 2026-09-30 | USD
      Example Maple Partners | Sample Beach Co-Invest I |            | 4,000,000 | 2026-09-30 | EUR
      Total                  |                          | 15,000,000 | 9,000,000 |            |
      `,
    );
    expect(statedIn(grid)).toEqual({
      totals: ['paidIn 15000000.00 agrees', 'value 9000000.00 against 13000000.00'],
      said: [
        'note D5: Cell D5 states 9,000,000.00 for the value, and the 3 rows it covers add up to 13,000,000.00. They are in EUR and USD, and amounts in different currencies have no sum.',
      ],
    });
  });

  it('is not explained by rounding when that could only be if every figure were cut the same way', () => {
    // 1,000 to 1,413 in steps of 7: thirty pairs of 2,413 are 72,390.
    const figures = companies.map((_, i) => String(1000 + i * 7));
    const at = (total: string): string[] =>
      statedIn(schedule('Value (USD 000)', figures, total)).said;
    expect(at('72390')).toEqual([]);
    expect(at('72395')).toEqual([
      'note C62: Cell C62 states 72,395,000.00 for the value, and the 60 rows it covers add up to 72,390,000.00. Rounding can explain that much.',
    ]);
    // A position of 25,000 that is not in the list.
    expect(at('72415')).toEqual([
      'warning C62: Cell C62 states 72,415,000.00 for the value, and the 60 rows it covers add up to 72,390,000.00. Check that no row is missing.',
    ]);
  });

  it('is written to the cent when its rows are, though one of them is a round figure', () => {
    // 1,000.25 to 1,059.25 are 61,770 and 60 quarters, 61,785; one of them, 1,007.25, is 2,000,000.
    const figures = companies.map((_, i) => (i === 7 ? '2000000' : `${1000 + i}.25`));
    const sum = D('61785').minus('1007.25').plus('2000000').toFixed(2);
    expect(sum).toBe('2060777.75');
    expect(statedIn(schedule('Value', figures, sum)).totals).toEqual(['value 2060777.75 agrees']);
    // A payment of 12.50 that is not in the list.
    expect(statedIn(schedule('Value', figures, '2060790.25')).said).toEqual([
      'warning C62: Cell C62 states 2,060,790.25 for the value, and the 60 rows it covers add up to 2,060,777.75. Check that no row is missing.',
    ]);
  });

  it('agrees when the two are the same to the cent, whatever stands behind it', () => {
    const figures = ['1000000.123456', '2000000.234567', '5000000'];
    expect(statedIn(schedule('Value', figures, '8000000.36'))).toEqual({
      totals: ['value 8000000.36 agrees'],
      said: [],
    });
  });

  it('takes the rounding of a few figures for what it can be at the most', () => {
    // 1.4, 2.4 and 3.4 are 7.2: shown without their places they are 1, 2 and 3.
    const figures = ['1', '2', '3'];
    expect(statedIn(schedule('Value (USD m)', figures, '7')).said).toEqual([
      'note C5: Cell C5 states 7,000,000.00 for the value, and the 3 rows it covers add up to 6,000,000.00. Rounding can explain that much.',
    ]);
    expect(statedIn(schedule('Value (USD m)', figures, '9')).said).toEqual([
      'warning C5: Cell C5 states 9,000,000.00 for the value, and the 3 rows it covers add up to 6,000,000.00. Check that no row is missing.',
    ]);
  });
});
