import { describe, expect, it } from 'vitest';
import { readList } from './payment-fixtures.js';

const FUNDS = `
  2026-01-22 | Example Growth Partners IV | 2450000
  2026-04-09 | Mock Harbor Equity Partners III | -3310250
  2026-05-18 | Demo Summit Buyout V | 1800000
  2026-09-03 | Placeholder Meridian Secondaries II | -512400`;
const PAID_ABOVE = [
  '2026-01-22 amount 2450000.00 flowType contribution',
  '2026-04-09 amount -3310250.00 flowType distribution',
  '2026-05-18 amount 1800000.00 flowType contribution',
  '2026-09-03 amount -512400.00 flowType distribution',
];
const BACK_ABOVE = [
  '2026-01-22 amount 2450000.00 flowType distribution',
  '2026-04-09 amount -3310250.00 flowType contribution',
  '2026-05-18 amount 1800000.00 flowType distribution',
  '2026-09-03 amount -512400.00 flowType contribution',
];

describe('a column whose heading says what its signs mean', () => {
  it.each([
    'Contributions / (distributions)',
    'Calls / (dists)',
    'Paid / (received)',
    'Purchases / (sales)',
    'Net to pay / (receive)',
    'Calls (+) / distributions (-)',
    'Amount (distributions negative)',
  ])('%s: what stands above nought was paid', (heading) => {
    const read = readList(`
      Sample Beach Fund of Funds III, L.P.

      Date | Fund | ${heading}${FUNDS}
    `);
    expect(read.as).toBe('cash_flow');
    expect(read.rows).toEqual(PAID_ABOVE);
    expect(read.asked).toEqual([]);
    expect(read.said).toContain('says which way the money went: amounts above zero are read as');
  });

  it.each(['(Out) / in', 'In / (out)', 'Received / (paid)', 'Paid (-) and received (+)'])(
    '%s: what stands above nought came back',
    (heading) => {
      const read = readList(`
        Date | Fund | ${heading}${FUNDS}
      `);
      expect(read.rows).toEqual(BACK_ABOVE);
    },
  );
});

describe('a list with a line that says what its signs mean', () => {
  it.each([
    'Distributions in brackets',
    'Contributions are positive',
    'Contributions / (distributions), 2026',
  ])('over it: %s', (title) => {
    const read = readList(`
        ${title}
        Date | Fund | Amount${FUNDS}
      `);
    expect(read.rows).toEqual(PAID_ABOVE);
  });

  it('under it', () => {
    const read = readList(`
      Date | Fund | Amount${FUNDS}

      Brackets mean money back to us.
    `);
    expect(read.rows).toEqual(PAID_ABOVE);
    expect(read.said).toContain(
      'The note in A7 says "Brackets mean money back to us.", so amounts above zero are read as contributions',
    );
  });
});

describe('what stays as it is', () => {
  it('a plain column of amounts, which the book reads by its own rule', () => {
    const read = readList(`
      Date | Fund | Amount${FUNDS}
    `);
    expect(read.rows).toEqual([
      '2026-01-22 amount 2450000.00',
      '2026-04-09 amount -3310250.00',
      '2026-05-18 amount 1800000.00',
      '2026-09-03 amount -512400.00',
    ]);
  });

  it('a column with the type of each amount beside it', () => {
    const read = readList(`
      Distributions in brackets
      Date | Fund | Type | Amount
      2026-01-22 | Example Growth Partners IV | Capital call | -2450000
      2026-04-09 | Mock Harbor Equity Partners III | Distribution | 3310250
    `);
    expect(read.rows).toEqual([
      '2026-01-22 flowType contribution amount -2450000.00',
      '2026-04-09 flowType distribution amount 3310250.00',
    ]);
  });

  it('a gain or a loss, which moves no money', () => {
    const read = readList(`
      Date | Fund | Gain / (loss)${FUNDS}
    `);
    expect(read.as).not.toBe('cash_flow');
  });
});
