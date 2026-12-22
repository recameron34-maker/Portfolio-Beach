import { describe, expect, it } from 'vitest';
import {
  columnLines,
  drawnSheet,
  readSheets,
  rowLines,
  saidLines,
  sheetOf,
  skippedLines,
} from './fixtures.js';
import type { BookFileReading } from './reading.js';

/*
 * What a sponsor's fund holds, at a date (decision 0041, D22): the figures of a look-through are
 * the whole fund's, and a list of names stays a list of names.
 */

const read = (name: string, ...lines: string[]): BookFileReading =>
  readSheets(drawnSheet(name, ['', ...lines, ''].join('\n')));
const askedOf = (reading: BookFileReading): string[] =>
  sheetOf(reading).needs.map(({ field }) => field);

describe('a look through a fund', () => {
  it('gives what the whole fund has in each company, at the date of its row', () => {
    const reading = read(
      'Look-through',
      'Fund                       | Portfolio company | Industry | Report date | Invested capital | FMV     | % owned',
      'Example Growth Partners III | Trial Oak Group   | Software | 2026-06-30  | 1,000,000        | 2500000 | 62%',
      'Example Growth Partners III | Trial Elm Foods   | Consumer | 2026-06-30  | 3,000,000        | (50000) |',
    );
    expect(sheetOf(reading)).toMatchObject({ use: true, kind: 'fund_holding', needs: [] });
    expect(columnLines(sheetOf(reading)).slice(3)).toEqual([
      'D Report date: asOf',
      'E Invested capital: cost',
      'F FMV: value',
      'G % owned: ownership',
    ]);
    expect(rowLines(reading)).toEqual([
      expect.stringContaining(
        'asOf 2026-06-30 D2, cost 1000000.00 E2, value 2500000.00 F2, ownership 0.62 G2',
      ),
      expect.stringContaining('cost 3000000.00 E3, value -50000.00 F3, ownership none'),
    ]);
  });

  it('takes the day and the fund from the title, and checks its total', () => {
    const reading = read(
      'Look-through',
      'Example Growth Partners III: portfolio companies as of 30 June 2026',
      '',
      'Company         | Cost    | Fair value',
      'Trial Oak Group | 1000000 | 2500000',
      'Trial Elm Foods | 3000000 | 2000000',
      'Total           | 4000000 | 4500000',
    );
    expect(sheetOf(reading)).toMatchObject({
      kind: 'fund_holding',
      needs: [],
      totals: [
        { stated: '4000000.00', agrees: true },
        { stated: '4500000.00', agrees: true },
      ],
    });
    expect(reading.rows.map(({ values }) => [values.fund, values.company, values.asOf])).toEqual([
      ['Example Growth Partners III', 'Trial Oak Group', '2026-06-30'],
      ['Example Growth Partners III', 'Trial Elm Foods', '2026-06-30'],
    ]);
  });

  it('asks for the day only when there is a figure to date', () => {
    const lines = [
      'Fund                        | Company         | Sector',
      'Example Growth Partners III | Trial Oak Group | Software',
      'Example Growth Partners III | Trial Elm Foods | Consumer',
    ];
    const names = read('Look-through', ...lines);
    expect(sheetOf(names)).toMatchObject({ kind: 'fund_holding', needs: [], rowCount: 2 });
    // Names have no currency and no unit to speak of.
    expect(saidLines(sheetOf(names))).toEqual([]);
    const figures = read(
      'Look-through',
      ...lines.map((line, i) => `${line} | ${i === 0 ? 'Fair value' : '1000000'}`),
    );
    expect(sheetOf(figures).kind).toBe('fund_holding');
    expect(askedOf(figures)).toEqual(['asOf']);
  });

  it('leaves out our own part of it, which is worked out and not kept', () => {
    const reading = read(
      'Look-through',
      'Fund                        | Company         | As of      | Fair value | Our share | Look-through value | Our cost | % of NAV',
      'Example Growth Partners III | Trial Oak Group | 2026-06-30 | 2500000    | 4%        | 100000             | 40000    | 12%',
      'Example Growth Partners III | Trial Elm Foods | 2026-06-30 | 2000000    | 4%        | 80000              | 60000    | 9%',
    );
    expect(columnLines(sheetOf(reading)).slice(3)).toEqual([
      'D Fair value: value',
      'E Our share: none',
      'F Look-through value: none',
      'G Our cost: none',
      'H % of NAV: none',
    ]);
    expect(saidLines(sheetOf(reading)).join('\n')).toContain(
      'it is our part of what the fund holds, and the record keeps the whole of it',
    );
  });

  it('is never what we hold ourselves, unless the sheet is called so', () => {
    const lines = [
      'Fund                        | Company         | As of      | Cost    | Fair value',
      'Sample Beach Co-Invest I    | Trial Oak Group | 2026-06-30 | 1000000 | 2500000',
      'Sample Beach Co-Invest I    | Trial Elm Foods | 2026-06-30 | 3000000 | 2000000',
    ];
    expect(sheetOf(read('Portfolio', ...lines)).kind).toBe('holding');
    expect(sheetOf(read('Tracker', ...lines)).kind).toBe('holding');
    expect(sheetOf(read('Underlying holdings', ...lines)).kind).toBe('fund_holding');
  });
});

describe('a list of the companies of funds', () => {
  it('has no totals to look for: a company may be called "Total Trial Software"', () => {
    const reading = read(
      'Fund holdings',
      'Fund                        | Company',
      'Example Growth Partners III | Trial Oak Group',
      'Example Growth Partners III | Total Trial Software',
    );
    expect(reading.rows.map(({ values }) => values.company)).toEqual([
      'Trial Oak Group',
      'Total Trial Software',
    ]);
    expect(skippedLines(sheetOf(reading))).toEqual([]);
  });
});
