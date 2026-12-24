import { describe, expect, it } from 'vitest';
import { drawnSheet, linesOf, readSheets, skippedLines, sheetOf } from './fixtures.js';

/* One company, one day and a value for each method. Every name is made up. */

const read = (lines: string): { values: string[]; left: string[]; said: string[] } => {
  const reading = readSheets([drawnSheet('Methods', `\n${lines.trim()}\n`)]);
  return {
    values: reading.rows.map(({ row, values }) => `${row}: ${values.value ?? 'none'}`),
    left: skippedLines(sheetOf(reading)),
    said: linesOf(reading).filter(
      (line) => line.includes('several_values') || line.includes('for each method'),
    ),
  };
};

const WEIGHTED = `
Values by method at 30-Sep-26
Company | Vehicle | Method | Weight | Value ($m)
Sample Alder Software | Sample Beach Co-Invest II | Market multiple | 70% | 37.2
Sample Alder Software | Sample Beach Co-Invest II | Discounted cash flow | 30% | 37.6
Sample Alder Software | Sample Beach Co-Invest II | Weighted | 100% | 37.3
Sample Cedar Logistics | Sample Beach Co-Invest I | Market multiple | 60% | 34.8
Sample Cedar Logistics | Sample Beach Co-Invest I | Discounted cash flow | 40% | 36.8
Sample Cedar Logistics | Sample Beach Co-Invest I | Weighted | 100% | 35.6`;

describe('a value weighted from several', () => {
  it('is the only one on record', () => {
    const { values, left } = read(WEIGHTED);
    expect(values).toEqual(['5: 37300000.00', '8: 35600000.00']);
    expect(left).toEqual([
      expect.stringContaining('It stands over the table'),
      expect.stringContaining('It is one of the methods the value in row 5 is weighted from.'),
      expect.stringContaining('It is one of the methods the value in row 5 is weighted from.'),
      expect.stringContaining('It is one of the methods the value in row 8 is weighted from.'),
      expect.stringContaining('It is one of the methods the value in row 8 is weighted from.'),
    ]);
  });

  it('also where the weights are written as numbers', () => {
    const lines = WEIGHTED.replaceAll('70%', '70')
      .replaceAll('30%', '30')
      .replaceAll('60%', '60')
      .replaceAll('40%', '40')
      .replaceAll('100%', '100');
    expect(read(lines).values).toEqual(['5: 37300000.00', '8: 35600000.00']);
  });

  it('is asked for where nothing says which is the value', () => {
    const { values, said } = read(`
Values by method at 30-Sep-26
Company | Vehicle | Method | Value ($m)
Sample Alder Software | Sample Beach Co-Invest II | Market multiple | 37.2
Sample Alder Software | Sample Beach Co-Invest II | Discounted cash flow | 37.6
Sample Cedar Logistics | Sample Beach Co-Invest I | Market multiple | 35.6`);
    expect(values).toHaveLength(3);
    expect(said.join('\n')).toContain(
      'The sheet gives 2 values of this investment for the same day, one for each method, and does not say which is the value. Leave out the rows that are not.',
    );
  });
});

describe('values that are no parts of another stay', () => {
  it.each([
    [
      'the weight of each investment in the book',
      `
Values at 30-Sep-26
Company | Vehicle | Method | Weight | Value ($m)
Sample Alder Software | Sample Beach Co-Invest II | Market multiple | 60% | 37.2
Sample Cedar Logistics | Sample Beach Co-Invest I | Discounted cash flow | 40% | 24.8`,
      ['3: 37200000.00', '4: 24800000.00'],
    ],
    [
      'one method for each company',
      `
Values at 30-Sep-26
Company | Vehicle | Method | Value ($m)
Sample Alder Software | Sample Beach Co-Invest II | Market multiple | 37.2
Sample Cedar Logistics | Sample Beach Co-Invest I | Market multiple | 35.6`,
      ['3: 37200000.00', '4: 35600000.00'],
    ],
    [
      'a value for each day',
      `
Values of Sample Beach Co-Invest II
Company | As of | Method | Value ($m)
Sample Alder Software | 2026-06-30 | Market multiple | 37.2
Sample Alder Software | 2026-09-30 | Discounted cash flow | 37.6`,
      ['3: 37200000.00', '4: 37600000.00'],
    ],
  ])('%s', (_, lines, values) => {
    const found = read(lines);
    expect(found.values).toEqual(values);
    expect(found.said).toEqual([]);
  });

  it('where the parts do not come to the last line', () => {
    const { values } = read(WEIGHTED.replace('| 37.3', '| 47.3'));
    expect(values).toContain('3: 37200000.00');
    expect(values).toContain('8: 35600000.00');
  });
});
