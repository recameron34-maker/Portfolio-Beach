import { describe, expect, it } from 'vitest';
import { drawnSheet, readSheets, saidLines, sheetOf } from './fixtures.js';
import { bookField } from './kinds.js';

/*
 * What can still be called of a commitment is below zero once more was called than was committed,
 * as with capital that came back and was called again (decision 0041, D8 and D48). Some exports
 * write every such amount with a minus and mean none, so the minus of a whole column is left out,
 * unless the amounts beside it say that more was paid in than was committed.
 */

const HEAD = 'Fund | Vehicle | Commitment | As of | Paid in | Distributions | Unfunded | NAV';
const fund = (name: string, committed: string, paidIn: string, unfunded: string): string =>
  `Example ${name} Fund II | Sample Beach Partners I | ${committed} | 2026-09-30 | ${paidIn} | 4,000,000 | ${unfunded} | 9,000,000`;

const read = (...lines: readonly string[]): ReturnType<typeof readSheets> =>
  readSheets(drawnSheet('Commitments', ['', ...lines, ''].join('\n')));
const unfundedOf = (...lines: readonly string[]): (string | null | undefined)[] =>
  read(...lines).rows.map(({ values }) => values.unfunded);

describe('what is left of a commitment that was called beyond its amount', () => {
  it('is read below zero among others that are not', () => {
    const reading = read(
      HEAD,
      fund('Buyout', '10,000,000', '11,200,000', '(1,200,000)'),
      fund('Growth', '15,000,000', '9,000,000', '6,000,000'),
      fund('Credit', '8,000,000', '7,500,000', '500,000'),
    );
    expect(reading.rows.map(({ values }) => values.unfunded)).toEqual([
      '-1200000.00',
      '6000000.00',
      '500000.00',
    ]);
    expect(reading.rows.flatMap(({ findings }) => findings)).toEqual([]);
  });

  it('is read below zero where it is the only one, by the amounts beside it', () => {
    const reading = read(HEAD, fund('Buyout', '10,000,000', '11,200,000', '(1,200,000)'));
    expect(reading.rows[0]?.values.unfunded).toBe('-1200000.00');
    expect(saidLines(sheetOf(reading)).join(' ')).not.toContain('written with a minus');
  });

  it('is an amount like any other where a whole column has a minus and nothing was called beyond', () => {
    const reading = read(
      HEAD,
      fund('Buyout', '10,000,000', '8,800,000', '-1,200,000'),
      fund('Growth', '15,000,000', '9,000,000', '-6,000,000'),
    );
    expect(reading.rows.map(({ values }) => values.unfunded)).toEqual(['1200000.00', '6000000.00']);
    expect(saidLines(sheetOf(reading)).join(' ')).toContain('is written with a minus');
    expect(
      unfundedOf(
        'Fund | Vehicle | Commitment | As of | Unfunded | NAV',
        'Example Buyout Fund II | Sample Beach Partners I | 10,000,000 | 2026-09-30 | (1,200,000) | 9,000,000',
      ),
    ).toEqual(['1200000.00']);
  });

  it('can be typed below zero, on a commitment, a holding and a statement', () => {
    for (const kind of ['commitment', 'holding', 'statement'] as const)
      expect(bookField(kind, 'unfunded')).toMatchObject({
        type: 'signed',
        help: 'Below zero once more was called than was committed.',
      });
  });
});
