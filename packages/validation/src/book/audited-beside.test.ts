import { describe, expect, it } from 'vitest';
import { drawnSheet, readSheets, saidLines, sheetOf } from './fixtures.js';

/* Two values of one day, one of them put right. Every name is made up. */

const read = (headings: string, rows: string): { values: string[]; said: string[] } => {
  const reading = readSheets([
    drawnSheet(
      'NAV',
      `
Sample Beach Fund of Funds I: year-end NAV 31 December 2025 (USD)
Fund | ${headings}
${rows.trim()}
`,
    ),
  ]);
  return {
    values: reading.rows.map(({ values }) => values.value ?? 'none'),
    said: saidLines(sheetOf(reading)).filter((line) => line.endsWith('figure.')),
  };
};
const TWO = `
Example Growth Partners III | 16,900,000 | 16,850,000
Trial Harbor Partners V | 8,240,000 | 8,240,000`;

describe('the figure that was put right', () => {
  it.each([
    ['Unaudited NAV | Audited NAV', 'audited'],
    ['Preliminary value | Final value', 'final'],
    ['Estimated NAV | Final NAV', 'final'],
    ['Proposed value | Approved value', 'final'],
    ['Draft NAV | Confirmed NAV', 'final'],
  ])('is read from "%s"', (headings, word) => {
    const [first = '', last = ''] = headings.split(' | ');
    expect(read(headings, TWO)).toEqual({
      values: ['16850000.00', '8240000.00'],
      said: [
        `note B2: Column B, "${first}", is not read: column C ("${last}") gives the ${word} figure.`,
      ],
    });
  });

  it('also where it stands first', () => {
    expect(
      read(
        'Audited NAV | Unaudited NAV',
        `
Example Growth Partners III | 16,850,000 | 16,900,000
Trial Harbor Partners V | 8,240,000 | 8,240,000`,
      ).values,
    ).toEqual(['16850000.00', '8240000.00']);
  });
});

describe('one value alone stays', () => {
  it.each(['Unaudited NAV', 'NAV', 'Estimated NAV'])('under "%s"', (heading) => {
    expect(
      read(
        `${heading} | Currency`,
        `
Example Growth Partners III | 16,900,000 | USD
Trial Harbor Partners V | 8,240,000 | USD`,
      ),
    ).toEqual({ values: ['16900000.00', '8240000.00'], said: [] });
  });
});
