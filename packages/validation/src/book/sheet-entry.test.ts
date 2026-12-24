import { describe, expect, it } from 'vitest';
import { drawnSheet, readSheets, rowLines, saidLines, sheetOf } from './fixtures.js';
import { UNSAVED_FORMULA } from './grids.js';
import type { BookGrid } from './reading.js';

/*
 * What is true of a sheet whichever way it is read: what the workbook hides, and formulas whose
 * results the file does not hold. Every name is made up.
 */

const SHEETS: readonly [layout: string, lines: string][] = [
  [
    'names across the top',
    `
Company | Sample Beach Co-Invest I | Sample Beach Co-Invest II | Total
Trial Cedar Holdings | 5000000 | 7000000 | 12000000
Demo Birch Group | 4000000 | 3000000 | 7000000
Example Ridge Inc | 6000000 | 2000000 | 8000000
`,
  ],
  [
    'two figures under each name',
    `
 | Sample Beach Co-Invest I | | Sample Beach Co-Invest II |
Company | Cost | Fair value | Cost | Fair value
Trial Cedar Holdings | 5000000 | 6000000 | 7000000 | 8000000
Demo Birch Group | 4000000 | 4500000 | 3000000 | 3300000
Example Ridge Inc | 6000000 | 6100000 | 2000000 | 2100000
`,
  ],
  [
    'a deal shared out among the clients',
    `
Vehicle | Company | Total cost | Mock Teachers Pension Plan | Placeholder Mutual Life
Sample Beach Co-Invest I | Trial Cedar Holdings | 12000000 | 5000000 | 7000000
Sample Beach Co-Invest I | Demo Birch Group | 7000000 | 4000000 | 3000000
Sample Beach Co-Invest II | Example Ridge Inc | 8000000 | 6000000 | 2000000
`,
  ],
  [
    'an investment in each column',
    `
 | Trial Cedar Holdings | Demo Birch Group | Example Ridge Inc
Vehicle | Sample Beach Co-Invest I | Sample Beach Co-Invest I | Sample Beach Co-Invest II
Cost | 5000000 | 4000000 | 6000000
Fair value | 6000000 | 4500000 | 6100000
`,
  ],
];
const titled = (lines: string): string => `\nCost at September 30, 2026 (USD)\n${lines.trim()}\n`;

describe('a sheet that is read another way than line by line', () => {
  it.each(SHEETS)('says what the workbook hides: %s', (_, lines) => {
    const grid: BookGrid = {
      ...drawnSheet('Sheet1', titled(lines)),
      hidden: { sheet: false, rows: [4], columns: ['C'] },
    };
    const reading = readSheets(grid);
    expect(rowLines(reading)).not.toEqual([]);
    const said = saidLines(sheetOf(reading)).join('\n');
    expect(said).toContain('The workbook hides column C. It is read like the others.');
    expect(said).toContain('The workbook hides row 4. It is read like the others.');
  });

  it.each(SHEETS)('says which formulas have no result: %s', (_, lines) => {
    const drawn = drawnSheet('Sheet1', titled(lines));
    const last = drawn.rows.length - 1;
    const rows = drawn.rows.map((row, at) =>
      row.map((cell, column) =>
        at === last && column === row.length - 1
          ? { text: UNSAVED_FORMULA, kind: 'error' as const, percent: false }
          : cell,
      ),
    );
    const said = saidLines(sheetOf(readSheets({ ...drawn, rows })));
    const times = said.filter((line) => line.includes('never saved'));
    expect(times.length, said.join('\n')).toBeGreaterThan(0);
  });
});
