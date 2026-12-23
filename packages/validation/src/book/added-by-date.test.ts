import { describe, expect, it } from 'vitest';
import { drawnSheet, readSheets, saidLines, sheetOf } from './fixtures.js';

/* The figures of a chart, by sector and by quarter. Every name is made up. */

const read = (title: string, heading: string, names: readonly [string, string]) =>
  readSheets([
    drawnSheet(
      'Chart',
      `
${title}
${heading} | Q4-25 | Q1-26 | Q2-26
${names[0]} | 58.3 | 59.8 | 61.5
${names[1]} | 51.6 | 51.9 | 52.3
`,
    ),
  ]);

describe('a sum for each quarter', () => {
  it.each([
    ['Fair value by sector ($m)', 'Sector', ['Software', 'Healthcare'], 'sector'],
    ['Fair value by region ($m)', 'Region', ['Europe', 'North America'], 'geography'],
    [
      'Value by sponsor ($m)',
      'Sponsor',
      ['Example Ridge Partners', 'Trial Harbor Partners'],
      'sponsor',
    ],
  ] as const)('"%s" is no record of anything', (title, heading, names, by) => {
    const reading = read(title, heading, names);
    expect(reading.rows).toEqual([]);
    expect(saidLines(sheetOf(reading))).toEqual([
      `note: It adds the figures up by ${by} at each date, without a line for each investment, so there is nothing to record from it.`,
    ]);
  });
});

describe('a value for each quarter of what is on record stays', () => {
  it.each([
    [
      'Fair value by company ($m)',
      'Company',
      ['Trial Cedar Holdings', 'Sample Birch Dental'],
      'mark',
    ],
    [
      'Fair value by fund ($m)',
      'Fund',
      ['Example Ridgeline Fund VI', 'Trial Harbor Partners V'],
      'mark',
    ],
    [
      'NAV by vehicle ($m)',
      'Vehicle',
      ['Sample Beach Co-Invest I', 'Sample Beach Co-Invest II'],
      'mark',
    ],
    ['Fair value ($m)', '', ['Trial Cedar Holdings', 'Sample Birch Dental'], 'mark'],
  ] as const)('"%s"', (title, heading, names, kind) => {
    const { rows } = read(title, heading, names);
    expect(rows).toHaveLength(6);
    expect(new Set(rows.map((row) => row.kind))).toEqual(new Set([kind]));
  });

  it('with the sector beside each company', () => {
    const { rows } = readSheets([
      drawnSheet(
        'Values',
        `
Fair value ($m), Sample Beach Co-Invest I
Sector | Company | Q4-25 | Q1-26
Software | Trial Cedar Holdings | 58.3 | 59.8
Healthcare | Sample Birch Dental | 51.6 | 51.9
`,
      ),
    ]);
    expect(rows.map(({ values }) => values.company)).toEqual([
      'Trial Cedar Holdings',
      'Trial Cedar Holdings',
      'Sample Birch Dental',
      'Sample Birch Dental',
    ]);
  });
});
