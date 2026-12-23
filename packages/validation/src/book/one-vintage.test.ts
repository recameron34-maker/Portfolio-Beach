import { describe, expect, it } from 'vitest';
import { drawnSheet, readSheets, saidLines, sheetOf } from './fixtures.js';

/* The years of a plan, which are no vintages. Every name is made up. */

const read = (lines: string, tab = 'Sheet1'): string[] =>
  readSheets([drawnSheet(tab, `\n${lines.trim()}\n`)]).rows.map(({ kind, values }) =>
    [kind, values.vehicle ?? values.fund, values.year ?? values.vintage ?? 'none'].join(' '),
  );

const PLAN = `
Vehicle | Year | Plan
Sample Beach Fund of Funds III | 2026 | 120000000
Sample Beach Fund of Funds III | 2027 | 100000000
Sample Beach Fund of Funds IV | 2026 | 40000000`;

describe('a year for each line of a plan', () => {
  it.each(['Commitment plan', 'Pacing'])('makes a plan of it on the tab "%s"', (tab) => {
    expect(read(PLAN, tab)).toEqual([
      'commitment_plan Sample Beach Fund of Funds III 2026',
      'commitment_plan Sample Beach Fund of Funds III 2027',
      'commitment_plan Sample Beach Fund of Funds IV 2026',
    ]);
  });

  it('is said to be no vintage where nothing says what is planned', () => {
    const reading = readSheets([drawnSheet('Sheet1', `${PLAN}\n`)]);
    expect(reading.rows.map(({ values }) => values.vintage ?? 'none')).toEqual([
      'none',
      'none',
      'none',
    ]);
    expect(saidLines(sheetOf(reading))).toContain(
      'note B1: Column B, "Year", is not read: it gives one name more than one year, and a vintage is one.',
    );
  });
});

describe('one year for each name stays a vintage', () => {
  it.each([
    [
      `
Vehicle | Vintage | Size
Sample Beach Fund of Funds III | 2021 | 500000000
Sample Beach Fund of Funds IV | 2024 | 400000000`,
      ['vehicle Sample Beach Fund of Funds III 2021', 'vehicle Sample Beach Fund of Funds IV 2024'],
    ],
    [
      `
Fund | Sponsor | Year | Size
Example Growth Partners III | Example Growth Partners | 2021 | 500000000
Trial Harbor Partners V | Trial Harbor Partners | 2021 | 400000000`,
      ['fund Example Growth Partners III 2021', 'fund Trial Harbor Partners V 2021'],
    ],
  ])('%s', (lines, rows) => {
    expect(read(lines)).toEqual(rows);
  });
});
