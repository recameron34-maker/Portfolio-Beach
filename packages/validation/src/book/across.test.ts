import { describe, expect, it } from 'vitest';
import { gridOf, readSheets, rowLines, sheetOf } from './fixtures.js';

/*
 * Sheets on their side: a column for each investment and a row for each thing known of it. Every
 * name and figure is invented.
 */

const TITLES = [['Schedule of investments, September 30, 2026 (USD)'], []];
const COMPANIES = ['Trial Cedar Holdings', 'Sample Teak Industries', 'Demo Willow Software, Inc.'];
const NAMES = ['', ...COMPANIES];
const VEHICLES = [
  'Vehicle',
  'Sample Beach Co-Invest I',
  'Sample Beach Co-Invest I',
  'Sample Beach Fund II, L.P.',
];
const CLOSED = ['Investment date', '2021-03-15', '2022-06-01', '2023-01-31'];
const AS_OF = ['As of', '2026-09-30', '2026-06-30', '2026-09-30'];
const COST = ['Cost', '12,500,000', '8,000,000', '5,000,000'];
const VALUE = ['Fair value', '18,750,000', '9,600,000', '7,500,000'];
const PAID = ['Realized proceeds', '2,000,000', '0', '1,000,000'];

/** What each record says, without the cells it is from. */
const recordsOf = (rows: readonly (readonly string[])[]): string[] => {
  const reading = readSheets(gridOf('Summary', [...TITLES, ...rows]));
  return rowLines(reading).map((line) => line.replace(/^\d+ | [A-Z]\d+(?=,|$)/g, ''));
};
const [CEDAR, TEAK, WILLOW] = [
  'company Trial Cedar Holdings',
  'company Sample Teak Industries',
  'company Demo Willow Software Inc.',
];

describe('a sheet with a column for each investment', () => {
  it.each([
    ['with the day each was bought', [NAMES, VEHICLES, CLOSED, COST, VALUE], COMPANIES],
    ['with the day of the values', [NAMES, VEHICLES, AS_OF, COST, VALUE], COMPANIES],
    ['with both days', [NAMES, VEHICLES, CLOSED, AS_OF, COST, VALUE], COMPANIES],
    ['with the vehicles first', [VEHICLES, NAMES, COST, VALUE], COMPANIES],
    [
      'with their sectors between',
      [NAMES, ['Sector', 'Healthcare', 'Industrials', 'Software'], CLOSED, COST, VALUE],
      COMPANIES,
    ],
    ['with their vehicles alone', [VEHICLES, AS_OF, COST, VALUE], VEHICLES.slice(1)],
    [
      'with names of any form',
      [['', 'Cedar', 'Teak', 'Willow'], CLOSED, ['Exit date', ...CLOSED.slice(1)], COST, VALUE],
      ['Cedar', 'Teak', 'Willow'],
    ],
  ])('is not read for something else, and says how to turn it: %s', (_, rows, names) => {
    const reading = readSheets(gridOf('Summary', [...TITLES, ...rows]));
    expect(rowLines(reading)).toEqual([]);
    const { use, findings } = sheetOf(reading);
    expect(use).toBe(false);
    const [b, c, d] = names;
    const what = names.includes('Sample Beach Co-Invest I') ? 'vehicle' : 'investment';
    expect(findings.map(({ severity, message }) => `${severity}: ${message}`)).toEqual([
      `warning: It has a column for each ${what} (B "${b}", C "${c}" and D "${d}"), and is not read yet: this portal takes one row for each investment. In Excel, copy the table, paste it with Paste Special and Transpose on a new sheet, and load the file again.`,
    ]);
  });

  it.each(['', 'Company', 'Investment', 'Portfolio company'])(
    'is read where one line of names stands over the figures, with "%s" before them',
    (word) => {
      const names = [word, ...COMPANIES];
      expect(recordsOf([names, CLOSED, COST, VALUE])).toEqual([
        `holding: ${CEDAR}, entryDate 2021-03-15, cost 12500000.00, value 18750000.00, asOf 2026-09-30, currency USD`,
        `holding: ${TEAK}, entryDate 2022-06-01, cost 8000000.00, value 9600000.00, asOf 2026-09-30, currency USD`,
        `holding: ${WILLOW}, entryDate 2023-01-31, cost 5000000.00, value 7500000.00, asOf 2026-09-30, currency USD`,
      ]);
      expect(recordsOf([names, AS_OF, COST, VALUE])).toEqual([
        `holding: ${CEDAR}, asOf 2026-09-30, cost 12500000.00, value 18750000.00, currency USD`,
        `holding: ${TEAK}, asOf 2026-06-30, cost 8000000.00, value 9600000.00, currency USD`,
        `holding: ${WILLOW}, asOf 2026-09-30, cost 5000000.00, value 7500000.00, currency USD`,
      ]);
    },
  );

  it('is read with its vehicles under the figures, and without its total', () => {
    const rows = [['Company', ...COMPANIES], COST, PAID, VALUE, VEHICLES];
    const totals = ['Total', '25,500,000', '3,000,000', '35,850,000', ''];
    expect(recordsOf(rows.map((row, i) => [...row, totals[i] ?? '']))).toEqual([
      `holding: ${CEDAR}, cost 12500000.00, distributions 2000000.00, value 18750000.00, vehicle Sample Beach Co-Invest I, asOf 2026-09-30, currency USD`,
      `holding: ${TEAK}, cost 8000000.00, distributions 0.00, value 9600000.00, vehicle Sample Beach Co-Invest I, asOf 2026-09-30, currency USD`,
      `holding: ${WILLOW}, cost 5000000.00, distributions 1000000.00, value 7500000.00, vehicle Sample Beach Fund II, L.P., asOf 2026-09-30, currency USD`,
    ]);
  });

  it('gives each fund its own figures, and never its vintage for their day', () => {
    const funds = ['Example Growth Partners III, L.P.', 'Trial Maple Buyout Fund VI, L.P.'];
    const facts = [
      ['Vintage', '2019', '2021'],
      ['Commitment', '20,000,000', '15,000,000'],
      ['NAV', '24,100,000', '10,200,000'],
    ];
    for (const word of ['', 'Fund'])
      expect(recordsOf([[word, ...funds], ...facts]), word).toEqual([
        'statement: fund Example Growth Partners III L.P., committed 20000000.00, value 24100000.00, asOf 2026-09-30, currency USD',
        'statement: fund Trial Maple Buyout Fund VI L.P., committed 15000000.00, value 10200000.00, asOf 2026-09-30, currency USD',
      ]);
  });

  it('is read once it is turned', () => {
    const rows = [['Company', ...COMPANIES], VEHICLES, CLOSED, COST, VALUE];
    expect(recordsOf(NAMES.map((_, column) => rows.map((row) => row[column] ?? '')))).toEqual([
      `holding: ${CEDAR}, vehicle Sample Beach Co-Invest I, entryDate 2021-03-15, cost 12500000.00, value 18750000.00, asOf 2026-09-30, currency USD`,
      `holding: ${TEAK}, vehicle Sample Beach Co-Invest I, entryDate 2022-06-01, cost 8000000.00, value 9600000.00, asOf 2026-09-30, currency USD`,
      `holding: company Demo Willow Software, Inc., vehicle Sample Beach Fund II, L.P., entryDate 2023-01-31, cost 5000000.00, value 7500000.00, asOf 2026-09-30, currency USD`,
    ]);
  });

  it('never has the day something was bought or sold for the day of its figures', () => {
    for (const label of ['Investment date', 'Close date', 'Exit date', 'Maturity date']) {
      const rows = [...TITLES, [label, ...CLOSED.slice(1)], COST, VALUE];
      const reading = readSheets(gridOf('Summary', rows));
      expect(rowLines(reading), label).toEqual([]);
      expect(sheetOf(reading).findings.map(({ message }) => message)).toEqual([
        `The dates over its figures are those of "${label}", and not the day the figures are of. Nothing says that day, or whose they are, so nothing on it is read.`,
      ]);
    }
    const days = ['Valuation date', '2026-03-31', '2026-06-30', '2026-09-30'];
    const reading = readSheets(gridOf('Cedar', [['Trial Cedar Holdings (USD)'], days, VALUE]));
    expect(rowLines(reading)).toHaveLength(3);
  });
});
