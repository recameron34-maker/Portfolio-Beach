import { describe, expect, it } from 'vitest';
import { drawnSheet, readSheets, saidLines, sheetOf } from './fixtures.js';

/* What is left to call, rolled forward over a quarter. Every name is made up. */

const read = (lines: string): { rows: string[]; left: string[] } => {
  const reading = readSheets([drawnSheet('Unfunded', `\n${lines.trim()}\n`)]);
  return {
    rows: reading.rows.map(({ values }) =>
      ['committed', 'paidIn', 'unfunded'].map((key) => values[key] ?? '-').join(' '),
    ),
    left: saidLines(sheetOf(reading)).filter((line) => line.includes('called in the period')),
  };
};

describe('what was called in the quarter', () => {
  it('is not what was called to date', () => {
    expect(
      read(`
Sample Beach Fund of Funds III, L.P. - unfunded commitments
Quarter ended 30 September 2026, USD
Fund | Commitment | Unfunded at start | Called | Unfunded at end
Example Growth Partners IV | 25,000,000 | 5,190,000 | 1,540,000 | 3,650,000
Trial Harbor Partners V | 20,000,000 | 8,800,000 | 1,000,000 | 7,800,000
Placeholder Meridian Secondaries II | 5,000,000 | 2,000,000 | 0 | 2,000,000`),
    ).toEqual({
      rows: ['25000000.00 - 3650000.00', '20000000.00 - 7800000.00', '5000000.00 - 2000000.00'],
      left: [
        'note D3: Column D, "Called", is not read: it is what was called in the period, as column C ("Unfunded at start") less it gives column E, and the record keeps what was called to date.',
      ],
    });
  });
});

describe('what was called to date stays', () => {
  it.each([
    [
      'where it ties to the commitment',
      `
Sample Beach Fund of Funds III, L.P., USD, 30 September 2026
Fund | Commitment | Called | Unfunded
Example Growth Partners IV | 25,000,000 | 21,350,000 | 3,650,000
Trial Harbor Partners V | 20,000,000 | 12,200,000 | 7,800,000`,
      ['25000000.00 21350000.00 3650000.00', '20000000.00 12200000.00 7800000.00'],
    ],
    [
      'where a fund has called some of it again',
      `
Sample Beach Fund of Funds III, L.P., USD, 30 September 2026
Fund | Commitment | Called | Recallable | Unfunded
Example Growth Partners IV | 25,000,000 | 21,350,000 | 1,000,000 | 4,650,000
Trial Harbor Partners V | 20,000,000 | 12,200,000 | 0 | 7,800,000`,
      ['25000000.00 21350000.00 4650000.00', '20000000.00 12200000.00 7800000.00'],
    ],
  ])('%s', (_, lines, rows) => {
    expect(read(lines)).toEqual({ rows, left: [] });
  });
});
