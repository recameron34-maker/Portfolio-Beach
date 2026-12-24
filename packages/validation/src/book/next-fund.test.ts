import { describe, expect, it } from 'vitest';
import { drawnSheet, readSheets, saidLines, sheetOf } from './fixtures.js';

/* The next fund of a sponsor beside the present one. Every name is made up. */

const read = (headings: string, row: string): { row: string; said: string[] } => {
  const reading = readSheets([drawnSheet('Re-ups', `\n${headings}\n${row}\n`)]);
  const { values = {} } = reading.rows[0] ?? {};
  return {
    row: ['fund', 'sizeFinal', 'sizeTarget', 'sizeHardCap']
      .map((key) => values[key] ?? '-')
      .join(' | '),
    said: saidLines(sheetOf(reading)).filter((line) => line.includes('it is of the fund in')),
  };
};

describe('what stands behind the next fund', () => {
  it.each(['Next fund', 'Successor fund', 'Successor', 'Fund in market', 'Next vehicle'])(
    'is of "%s"',
    (next) => {
      const { row, said } = read(
        `Fund | GP | Final size (USD) | ${next} | Target | Hard cap | First close`,
        'Example Ridgeline Fund VII | Example Ridge Partners | 2,800,000,000 | Example Ridgeline Fund VIII | 3,500,000,000 | 4,000,000,000 | 2027-03-31',
      );
      expect(row).toBe('Example Ridgeline Fund VII | 2800000000.00 | - | -');
      expect(said).toEqual([
        `note E1: Column E, "Target", is not read: it is of the fund in column D ("${next}"), and the rows are read as the funds in column A.`,
        `note F1: Column F, "Hard cap", is not read: it is of the fund in column D ("${next}"), and the rows are read as the funds in column A.`,
      ]);
    },
  );
});

describe('what stands before it, or without it, is of the fund itself', () => {
  it.each([
    [
      'Fund | GP | Target (USD) | Hard cap | Final size | Next fund',
      'Example Ridgeline Fund VII | Example Ridge Partners | 2,500,000,000 | 3,000,000,000 | 2,800,000,000 | Example Ridgeline Fund VIII',
    ],
    [
      'Fund | GP | Target (USD) | Hard cap | Final size',
      'Example Ridgeline Fund VII | Example Ridge Partners | 2,500,000,000 | 3,000,000,000 | 2,800,000,000',
    ],
    [
      'Fund | GP | Final size (USD) | Target | Hard cap | Next fund expected',
      'Example Ridgeline Fund VII | Example Ridge Partners | 2,800,000,000 | 2,500,000,000 | 3,000,000,000 | 2027-03-31',
    ],
  ])('%s', (headings, row) => {
    expect(read(headings, row)).toEqual({
      row: 'Example Ridgeline Fund VII | 2800000000.00 | 2500000000.00 | 3000000000.00',
      said: [],
    });
  });
});
