import { describe, expect, it } from 'vitest';
import type { BookFinding } from '@pb/contracts';
import { drawnSheet, readSheets } from './fixtures.js';

/*
 * One amount in another unit than the rest of its column (decision 0041, D7 and D48): "12,5" or
 * 12.5 for twelve and a half million, or a whole amount in a column of millions. The unit is of the
 * column, so the amount is read as it stands and could be a million times too small. Nothing proves
 * which is meant, so the row says what it is read as and beside what.
 */

const NAMES = ['Cedar Holdings', 'Maple Diagnostics', 'Birch Systems', 'Oak Group', 'Pine Labs'];
const holdings = (amounts: readonly (readonly [string, string])[], unit = ''): string =>
  [
    `Company | Vehicle | As of | Cost${unit} | Value${unit} | Currency`,
    ...amounts.map(
      ([cost, value], i) =>
        `Example ${NAMES[i] ?? ''} | Example Co-Invest Fund I | 2026-09-30 | ${cost} | ${value} | USD`,
    ),
  ].join('\n');
const ledger = (...amounts: readonly string[]): string =>
  [
    'Date | Company | Vehicle | Type | Amount | Currency',
    ...amounts.map(
      (amount, i) =>
        `2023-0${i + 1}-15 | Example Cedar Holdings | Example Co-Invest Fund I | Contribution | ${amount} | USD`,
    ),
  ].join('\n');

const read = (name: string, rows: string): ReturnType<typeof readSheets> =>
  readSheets(drawnSheet(name, ['', rows, ''].join('\n')));
/** What each row says of an amount that is far from the others. */
const odd = (name: string, rows: string): string[] =>
  read(name, rows).rows.flatMap(({ row, findings }) =>
    findings
      .filter(({ code }: BookFinding) => code === 'odd_amount' || code === 'typed_in_full')
      .map(({ severity, field, cell, message }) =>
        [row, severity, field ?? '', cell ?? '', message].join(' | '),
      ),
  );

describe('one amount in another unit than the rest of its column', () => {
  it('is said on its row, with what it is read as', () => {
    const rows = holdings([
      ['8,000,000', '11,500,000'],
      ['12.5', '19,000,000'],
      ['14,250,000', '21,750,000'],
      ['20,000,000', '31,000,000'],
    ]);
    expect(odd('Holdings', rows)).toEqual([
      '3 | warning | cost | D3 | "12.5" is read as 12.50, and most other amounts there are between 8,000,000.00 and 20,000,000.00. If it is written in another unit, put the whole amount in its place.',
    ]);
    expect(read('Holdings', rows).rows[1]?.values.cost).toBe('12.50');
  });

  it('is said of a decimal comma among whole amounts', () => {
    const rows = holdings([
      ['8000000', '11500000'],
      ['12,5', '19000000'],
      ['14250000', '21750000'],
      ['20000000', '31000000'],
    ]);
    expect(odd('Holdings', rows)).toEqual([
      expect.stringContaining('3 | warning | cost | D3 | "12,5" is read as 12.50, and most other'),
    ]);
  });

  it('is said of a whole amount in a column of millions, which is read as it is written', () => {
    const rows = holdings(
      [
        ['8.0', '11.5'],
        ['12,500,000', '19.0'],
        ['14.25', '21.75'],
        ['20.0', '31.0'],
      ],
      ' ($m)',
    );
    expect(odd('Holdings', rows)).toEqual([
      '3 | warning | cost | D3 | "12,500,000" is read as it is written, 12,500,000.00. In millions, as its column is, it would be 12,500,000,000,000.00, and the largest amount beside it is 20,000,000.00.',
    ]);
    expect(read('Holdings', rows).rows[1]?.values.cost).toBe('12500000.00');
    // In thousands it would be one of the largest there are, and it could be: that is only said.
    const inThousands = holdings(
      [
        ['8,000', '11,500'],
        ['3,250,000', '19,000'],
        ['14,250', '21,750'],
        ['20,000', '31,000'],
      ],
      ' ($000)',
    );
    expect(odd('Holdings', inThousands)).toEqual([
      '3 | warning | cost | D3 | "3,250,000" is read as 3,250,000,000.00, because its column is in thousands, and most other amounts there are between 8,000,000.00 and 20,000,000.00. If it is written in another unit, write it in thousands like the others.',
    ]);
  });

  it('is said of a payment as of a holding', () => {
    expect(
      odd('Cash flows', ledger('4,000,000', '2,500,000', '3.5', '6,000,000', '750,000')),
    ).toEqual([
      expect.stringContaining('4 | warning | amount | E4 | "3.5" is read as 3.50, and most other'),
    ]);
  });
});

describe('an amount that is only small', () => {
  it('is not said: a fee, nothing at all, and the one dollar of what is written off', () => {
    expect(
      odd('Cash flows', ledger('4,000,000', '2,500,000', '12,500', '6,000,000', '1,250')),
    ).toEqual([]);
    const written = [
      ['8,000,000', '1'],
      ['12,500,000', '0'],
      ['14,250,000', '21,750,000'],
      ['20,000,000', '31,000,000'],
      ['9,000,000', '1.00'],
    ] as const;
    expect(odd('Holdings', holdings(written))).toEqual([]);
  });

  it('is not said where the amount names its own unit, or where few others stand beside it', () => {
    const named = [
      ['8,000,000', '11,500,000'],
      ['$12.5m', '19,000,000'],
      ['14,250,000', '21,750,000'],
      ['20,000,000', '31,000,000'],
    ] as const;
    expect(odd('Holdings', holdings(named))).toEqual([]);
    expect(odd('Holdings', holdings(named.slice(0, 2)))).toEqual([]);
  });
});

/* ---- Shares ---- */

const owned = (...shares: readonly string[]): string =>
  [
    'Company | Vehicle | As of | Value | Ownership | Currency',
    ...shares.map(
      (share, i) =>
        `Example ${NAMES[i] ?? ''} | Example Co-Invest Fund I | 2026-09-30 | ${i + 7},000,000 | ${share} | USD`,
    ),
  ].join('\n');
const oddShares = (rows: string): string[] =>
  read('Holdings', rows).rows.flatMap(({ row, findings }) =>
    findings
      .filter(({ code }: BookFinding) => code === 'odd_share')
      .map(({ severity, field, cell, message }) =>
        [row, severity, field ?? '', cell ?? '', message].join(' | '),
      ),
  );

describe('an amount in a currency whose unit is worth little', () => {
  const inCurrencies = (
    unit: string,
    ...amounts: readonly (readonly [currency: string, cost: string])[]
  ): string =>
    [
      `Company | Vehicle | As of | Cost${unit} | Currency`,
      ...amounts.map(
        ([currency, cost], i) =>
          `Example ${NAMES[i] ?? ''} | Example Co-Invest Fund I | 2026-09-30 | ${cost} | ${currency}`,
      ),
    ].join('\n');

  it('is not compared with those in dollars and euros', () => {
    const yen = [
      ['USD', '8.0'],
      ['EUR', '12.5'],
      ['JPY', '3,500.0'],
      ['USD', '14.25'],
      ['GBP', '20.0'],
    ] as const;
    expect(odd('Holdings', inCurrencies(' (m)', ...yen))).toEqual([]);
    // The same figure in dollars is a hundred times the others.
    const dollars = yen.map(([, cost]) => ['USD', cost] as const);
    expect(odd('Holdings', inCurrencies(' (m)', ...dollars))).toEqual([
      expect.stringContaining('4 | warning | cost | D4 | "3,500.0" is read as 3,500,000,000.00'),
    ]);
  });

  it('is compared with those in its own currency, and one in dollars with none of them', () => {
    const list = inCurrencies(
      '',
      ['JPY', '1,500,000,000'],
      ['JPY', '1,900,000,000'],
      ['JPY', '2,100'],
      ['JPY', '2,400,000,000'],
      ['USD', '2,000,000'],
    );
    expect(odd('Holdings', list)).toEqual([
      expect.stringContaining('4 | warning | cost | D4 | "2,100" is read as 2,100.00'),
    ]);
  });
});

describe('a share written as a part of one among percentages', () => {
  it('is said on its row, with what it is read as and what it could be', () => {
    expect(oddShares(owned('12.5', '0.125', '18', '22.5'))).toEqual([
      '3 | warning | ownership | E3 | "0.125" is read as 0.125%, as the other percentages of its column are written. If 12.5% is meant, correct the figure.',
    ]);
    expect(oddShares(owned('0.225', '0.18', '12.5'))).toEqual([
      expect.stringContaining('2 | warning | ownership | E2 | "0.225" is read as 0.225%'),
      expect.stringContaining('3 | warning | ownership | E3 | "0.18" is read as 0.18%'),
    ]);
  });

  it('is not said of small stakes among small stakes, nor where the cell has its own sign', () => {
    expect(oddShares(owned('1.2', '0.4', '2.5', '0.75'))).toEqual([]);
    expect(oddShares(owned('12.5', '0.125%', '18', '22.5'))).toEqual([]);
    expect(oddShares(owned('0.125', '0.18', '0.225'))).toEqual([]);
  });
});
