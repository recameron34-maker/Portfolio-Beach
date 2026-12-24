import { describe, expect, it } from 'vitest';
import { drawnSheet, readSheets, saidLines, sheetOf } from './fixtures.js';

/* The amount of the whole fund beside our part of it. Every name is made up. */

const read = (
  lines: string,
  keys: readonly string[],
  tab = 'Sheet1',
): { rows: string[]; left: string[]; kind: string | null } => {
  const reading = readSheets([drawnSheet(tab, `\n${lines.trim()}\n`)]);
  return {
    kind: sheetOf(reading).kind,
    rows: reading.rows.map(({ values }) => keys.map((key) => values[key] ?? '-').join(' ')),
    left: saidLines(sheetOf(reading)).filter((line) => line.includes('it is of the whole fund')),
  };
};

describe('our part of what a fund asks for', () => {
  it('is the amount of the call, and not the forty times as much of the fund', () => {
    expect(
      read(
        `
Sample Beach Fund of Funds III, L.P. (USD)
Date | Fund | Total call | Our % | Our share
2026-01-23 | Example Growth Partners IV | 98,000,000 | 2.50% | 2,450,000
2026-05-18 | Trial Harbor Partners V | 90,000,000 | 2.00% | 1,800,000`,
        ['contribution'],
      ),
    ).toEqual({
      kind: 'cash_flow',
      rows: ['2450000.00', '1800000.00'],
      left: [
        'note C2: Column C, "Total call", is not read: it is of the whole fund, and the record keeps our part of it, which column E gives.',
      ],
    });
  });

  it.each(['LP share', 'Our portion', 'Our amount', 'Pro rata share', 'Amount due from us'])(
    'is the amount of the notice under "%s"',
    (own) => {
      const { rows } = read(
        `
Notices - Sample Beach Fund of Funds III, L.P. (USD)
Notice date | Due date | Fund | Type | Total amount | ${own}
2026-08-01 | 2026-08-14 | Example Growth Partners IV | Call | 61,600,000 | 1,540,000
2026-08-20 | 2026-09-03 | Placeholder Meridian Secondaries II | Distribution | 42,700,000 | 512,400`,
        ['amount'],
      );
      expect(rows).toEqual(['1540000.00', '512400.00']);
    },
  );

  it('is the commitment, with what was called of it', () => {
    expect(
      read(
        `
Sample Beach Fund of Funds III, L.P.
As of 30 September 2026, USD
Fund | Total commitment | Our share | Called | Unfunded
Example Growth Partners IV | 1,000,000,000 | 25,000,000 | 21,350,000 | 3,650,000
Trial Harbor Partners V | 1,000,000,000 | 20,000,000 | 12,200,000 | 7,800,000`,
        ['committed', 'paidIn', 'unfunded'],
      ).rows,
    ).toEqual(['25000000.00 21350000.00 3650000.00', '20000000.00 12200000.00 7800000.00']);
  });
});

describe('amounts that are ours already stay', () => {
  it('where "Our share" is a percentage', () => {
    expect(
      read(
        `
Sample Beach Fund of Funds III, L.P. (USD), 30 September 2026
Fund | Commitment | Our share | NAV
Example Growth Partners IV | 25,000,000 | 2.5% | 24,000,000
Trial Harbor Partners V | 20,000,000 | 2.0% | 12,000,000`,
        ['committed', 'value'],
        'Commitments',
      ),
    ).toMatchObject({ rows: ['25000000.00 24000000.00', '20000000.00 12000000.00'], left: [] });
  });

  it('where a call is split into what it is for', () => {
    expect(
      read(
        `
Sample Beach Fund of Funds III, L.P. (USD)
Date | Fund | Total call | Investments | Fees
2026-01-23 | Example Growth Partners IV | 2,450,000 | 2,400,000 | 50,000
2026-05-18 | Trial Harbor Partners V | 1,800,000 | 1,750,000 | 50,000`,
        ['contribution', 'fee'],
      ),
    ).toMatchObject({ rows: ['2400000.00 50000.00', '1750000.00 50000.00'], left: [] });
  });

  it('where the two say the same on every row', () => {
    expect(
      read(
        `
Sample Beach Fund of Funds III, L.P. (USD)
Date | Fund | Total call | Our share
2026-01-23 | Example Growth Partners IV | 2,450,000 | 2,450,000
2026-05-18 | Trial Harbor Partners V | 1,800,000 | 1,800,000`,
        ['contribution'],
      ),
    ).toMatchObject({ rows: ['2450000.00', '1800000.00'], left: [] });
  });

  it('where "our share" would be more than the whole', () => {
    expect(
      read(
        `
Sample Beach Fund of Funds III, L.P. (USD)
Date | Fund | Total call | Our share
2026-01-23 | Example Growth Partners IV | 2,450,000 | 98,000,000
2026-05-18 | Trial Harbor Partners V | 1,800,000 | 1,000,000`,
        ['contribution'],
      ),
    ).toMatchObject({ rows: ['2450000.00', '1800000.00'], left: [] });
  });
});
