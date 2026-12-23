import { describe, expect, it } from 'vitest';
import { drawnSheet, readSheets, sheetOf, skippedLines } from './fixtures.js';

/* An estimate and the final value of one day. Every name is made up. */

const read = (
  rows: string,
  heading = 'Status',
): { values: string[]; left: string[]; said: string[] } => {
  const reading = readSheets([
    drawnSheet(
      'Tracker',
      `\nCompany | Vehicle | As of | Value (USD m) | ${heading}\n${rows.trim()}\n`,
    ),
  ]);
  return {
    values: reading.rows.map(({ row, values }) => `${row}: ${values.value ?? 'none'}`),
    left: skippedLines(sheetOf(reading)),
    said: reading.rows.flatMap(({ findings }) =>
      findings.flatMap(({ code, message }) => (code === 'not_final' ? [message] : [])),
    ),
  };
};

describe('an estimate beside the final value', () => {
  it('is left out, and says which row has the final one', () => {
    expect(
      read(`
Sample Alder Software | Sample Beach Co-Invest II | 2026-09-30 | 36.8 | Estimate
Sample Alder Software | Sample Beach Co-Invest II | 2026-09-30 | 37.3 | Final
Mock Larch Aerospace | Sample Beach Co-Invest II | 2026-09-30 | 61.4 | Final`),
    ).toEqual({
      values: ['3: 37300000.00', '4: 61400000.00'],
      left: ['2: Column E, "Status", says "Estimate", and row 3 gives the final value.'],
      said: [],
    });
  });

  it('also where it stands under it', () => {
    const { values } = read(`
Sample Alder Software | Sample Beach Co-Invest II | 2026-09-30 | 37.3 | Audited
Sample Alder Software | Sample Beach Co-Invest II | 2026-09-30 | 36.8 | Preliminary`);
    expect(values).toEqual(['2: 37300000.00']);
  });

  it('is kept with a word where it is all there is', () => {
    expect(
      read(`
Sample Alder Software | Sample Beach Co-Invest II | 2026-09-30 | 36.8 | Estimate
Mock Larch Aerospace | Sample Beach Co-Invest II | 2026-09-30 | 61.4 | Final`),
    ).toEqual({
      values: ['2: 36800000.00', '3: 61400000.00'],
      left: [],
      said: [
        'Column E, "Status", says "Estimate": the value is not final. Load the final one when it comes.',
      ],
    });
  });

  it('of another day is not put right by it', () => {
    expect(
      read(`
Sample Alder Software | Sample Beach Co-Invest II | 2026-06-30 | 36.8 | Final
Sample Alder Software | Sample Beach Co-Invest II | 2026-09-30 | 37.3 | Estimate`).values,
    ).toEqual(['2: 36800000.00', '3: 37300000.00']);
  });
});

describe('a status that says nothing of the kind stays as it is', () => {
  it.each([
    ['Active', 'Watchlist'],
    ['On plan', 'Below plan'],
    ['Held', 'Exited in part'],
    ['Received', 'Received'],
    ['Final', 'Final'],
  ])('"%s" and "%s"', (one, other) => {
    const { values, said } = read(`
Sample Alder Software | Sample Beach Co-Invest II | 2026-09-30 | 36.8 | ${one}
Mock Larch Aerospace | Sample Beach Co-Invest II | 2026-09-30 | 61.4 | ${other}`);
    expect(values).toEqual(['2: 36800000.00', '3: 61400000.00']);
    expect(said).toEqual([]);
  });
});
