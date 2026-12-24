import { describe, expect, it } from 'vitest';
import { codesIn } from './legend.js';
import { readList } from './payment-fixtures.js';

/*
 * Letters on the lines of a list, with what they stand for said once (decision 0041, D51). Every
 * name and every figure here is made up.
 */

const LINES = `
  Sample Copperleaf Dental | 2021-03-15 | C | 10000000 | CC1
  Sample Copperleaf Dental | 2024-06-28 | D | -4200000 | D1
  Sample Copperleaf Dental | 2026-09-30 | V | -21400000 | Q3 mark
  Trial Tansy Foods | 2024-03-15 | C | 9000000 | CC1
  Trial Tansy Foods | 2026-07-31 | D | -900000 | D1
  Trial Tansy Foods | 2026-09-30 | V | -10900000 | Q3 mark`;
const PAID = [
  '2021-03-15 flowType contribution amount 10000000.00',
  '2024-06-28 flowType distribution amount -4200000.00',
  '2024-03-15 flowType contribution amount 9000000.00',
  '2026-07-31 flowType distribution amount -900000.00',
];
/** What the lines with a V give is what the investments are worth, and no payment. */
const WORTH = ['asOf 2026-09-30 value 21400000.00', 'asOf 2026-09-30 value 10900000.00'];
const bare = (rows: readonly string[]): string[] =>
  rows.map((row) => row.replace(/ (?:investmentNumber|note) \S+/g, ''));

describe('a line that says what some letters stand for', () => {
  it.each([
    'C = capital called, D = distributed, V = value at the quarter end. Calls are plus and money back is minus, as the sponsor books it.',
    'C: capital call; D: distribution; V: valuation',
    '(C) - contribution, (D) - distribution, (V) - NAV',
    'C means call, D means distribution and V means value',
  ])('gives them their words: %s', (legend) => {
    for (const heading of ['Type', 'C/D/V', 'Kind'])
      for (const amount of ['Amount', 'USD']) {
        const read = readList(
          `Deal | Date | ${heading} | ${amount} | Ref${LINES}
          ${legend}`,
          'CF',
        );
        expect(bare(read.rows), `${heading}, ${amount}`).toEqual([...PAID, ...WORTH]);
        expect(read.asked, `${heading}, ${amount}`).toEqual([]);
        expect(read.said).toContain('says of it: "C" as "');
      }
  });

  it('stands over the table as well', () => {
    const read = readList(
      `C = capital called, D = distributed, V = value
      Deal | Date | Type | Amount | Ref${LINES}`,
      'CF',
    );
    expect(bare(read.rows)).toEqual([...PAID, ...WORTH]);
  });

  it('is asked for where the sheet does not have it', () => {
    const read = readList(`Deal | Date | Type | Amount | Ref${LINES}`, 'CF');
    expect(read.asked).toEqual(['flow_type:c', 'flow_type:d', 'flow_type:v']);
  });
});

describe('what a line says of codes', () => {
  it.each([
    'Net = called less distributed, brackets mean we receive.',
    'Note: amounts in USD',
    'USD: whole dollars',
    'Source: administrator, September 2026',
    'Trial Cedar Holdings - follow-on, closed',
    'C = capital called, C = commitment',
    'FX = 1.08',
  ])('is nothing in "%s"', (text) => {
    expect(codesIn(text).size).toBe(0);
  });

  it('changes no list that has other words in the column', () => {
    const read = readList(
      `Deal | Date | Type | Amount
      Trial Tansy Foods | 2024-03-15 | Capital call | 9000000
      Trial Tansy Foods | 2026-07-31 | Distribution | 900000
      C = capital called, D = distributed`,
      'CF',
    );
    expect(read.said).not.toContain('says of it');
    expect(read.rows).toEqual([
      '2024-03-15 flowType contribution amount 9000000.00',
      '2026-07-31 flowType distribution amount 900000.00',
    ]);
  });
});
