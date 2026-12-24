import type { BookChoices } from '@pb/contracts';
import { describe, expect, it } from 'vitest';
import { drawnSheet, readSheets, saidLines, sheetOf, skippedLines } from './fixtures.js';
import type { BookFileReading } from './reading.js';
import { isSeveralNames } from './several-names.js';

/*
 * Several names in one cell (decision 0041, D51). A slide with the companies of each sector in one
 * cell went in as five companies, the first of them with four names and the cost of all four. Every
 * name and every figure here is made up.
 */

const read = (tab: string, lines: string, choices: BookChoices['sheets'] = []): BookFileReading =>
  readSheets([drawnSheet(tab, lines)], choices, 'Deck backup.xlsx');
const BY_SECTOR =
  'note: It adds the figures up by sector, without a line for each investment, so there is nothing to record from it.';

describe('a cell with several names', () => {
  it.each([
    'Sample Quartz Robotics, Trial Amber Logistics',
    'Sample Coral Clinics; Mock Ivory Dental',
    'Sample Quartz Robotics, Mock Opal Payments and Demo Topaz Billing, Trial Pearl Data',
    'SAMPLE QUARTZ ROBOTICS, TRIAL AMBER LOGISTICS',
    'Sample Quartz Robotics\nTrial Amber Logistics',
    'Trial Cedar Holdings, Inc., Mock Slate Building Products, LLC',
    'SRCI II, SRCI III',
    'Sample Beach Co-Invest I, L.P.; Sample Beach Co-Invest II, L.P.',
  ])('is "%s"', (text) => {
    expect(isSeveralNames(text)).toBe(true);
  });

  it.each([
    'Sample Quartz Robotics',
    'Sample Beach Co-Invest II, L.P.',
    'Trial Cedar Holdings, Inc.',
    'Trial Cedar Holdings Co., Ltd.',
    'Example Growth Fund II, Series B',
    'Demo Foods, North America',
    'Trial Lettings, United Kingdom',
    'Sample, Trial & Demo LLP',
    'Sample Quartz\nRobotics',
    'Mock Health, Wellness and Care Group',
    'Sample Food and Beverage Holdings',
    'Demo Alder Software (formerly Trial Oak Systems)',
    'Demo Alder Software, formerly Trial Oak Systems',
    'Trial Avery, Managing Director',
    'Bank of Example, London Branch',
  ])('is not "%s"', (text) => {
    expect(isSeveralNames(text)).toBe(false);
  });
});

describe('a summary with the names of what each row adds up', () => {
  it.each([
    [
      'separated by commas, with a unit and a vehicle in the title',
      `
      Sample Harbour Co-Invest I, by sector, 30 September 2026 ($m)
      Sector | Companies | Cost | Value
      Software | Sample Quartz Robotics, Mock Opal Payments, Demo Topaz Billing, Trial Pearl Data | 67.1 | 85.1
      Healthcare | Sample Coral Clinics, Mock Ivory Dental | 31.0 | 40.2
      `,
    ],
    [
      'with "and" in one cell and a semicolon in another',
      `
      Sample Harbour Co-Invest I, by sector, 30 September 2026 ($m)
      Sector | Investments | Cost ($m) | FMV ($m)
      Software | Sample Quartz Robotics and Mock Opal Payments | 67.1 | 85.1
      Healthcare | Sample Coral Clinics; Mock Ivory Dental | 31.0 | 40.2
      Total | | 98.1 | 125.3
      `,
    ],
    [
      'with one name where the sector has one, and a share',
      `
      Sector | Companies | Cost | FMV | MOIC | % of FMV
      Industrials | Sample Quartz Robotics, Trial Amber Logistics, Mock Slate Building Products | 67.1 | 85.1 | 1.27x | 37.1%
      Healthcare | Demo Cobalt Dental Group, Demo Pearl Diagnostics | 48.0 | 75.0 | 1.56x | 32.7%
      Software | Example Indigo Software | 24.0 | 40.8 | 1.70x | 17.8%
       | | 139.1 | 200.9 | 1.44x | 100.0%
      `,
    ],
  ])('holds no record: %s', (_, lines) => {
    const reading = read('Slide 7', lines);
    expect(reading.rows).toEqual([]);
    expect(saidLines(sheetOf(reading, 'Slide 7'))).toEqual([BY_SECTOR]);
  });
});

describe('a line for several among lines for one', () => {
  const LIST = `
    Company | Vehicle | Cost | Fair value | As of
    Demo Cobalt Dental Group | Sample Beach Co-Invest I | 10,000,000 | 12,000,000 | 2026-09-30
    Sample Quartz Robotics, Trial Amber Logistics | Sample Beach Co-Invest I | 8,000,000 | 9,000,000 | 2026-09-30
    Trial Cedar Holdings, Inc. | Sample Beach Co-Invest I | 7,000,000 | 7,000,000 | 2026-09-30
  `;

  it('is left out alone, with the reason', () => {
    const reading = read('Holdings', LIST);
    expect(reading.rows.map(({ values }) => values.company)).toEqual([
      'Demo Cobalt Dental Group',
      'Trial Cedar Holdings, Inc.',
    ]);
    expect(skippedLines(sheetOf(reading, 'Holdings'))).toEqual([
      '3: "Sample Quartz Robotics, Trial Amber Logistics" is more than one name, and nothing says what is of each.',
    ]);
  });

  it('is read all the same once a person says what the column is', () => {
    const reading = read('Holdings', LIST, [
      { sheet: 'Holdings', use: true, columns: { A: 'company' } },
    ]);
    expect(reading.rows).toHaveLength(3);
  });

  it('leaves the vehicle open where the figures are of two', () => {
    const reading = read(
      'Holdings',
      `
      Company | Vehicle | Cost | Fair value | As of
      Demo Cobalt Dental Group | Sample Beach Co-Invest I | 10,000,000 | 12,000,000 | 2026-09-30
      Example Indigo Software | Sample Beach Co-Invest I, Sample Beach Co-Invest II | 8,000,000 | 9,000,000 | 2026-09-30
      `,
    );
    expect(reading.rows.map(({ values }) => values.vehicle ?? null)).toEqual([
      'Sample Beach Co-Invest I',
      null,
    ]);
  });
});
