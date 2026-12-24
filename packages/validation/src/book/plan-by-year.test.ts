import { describe, expect, it } from 'vitest';
import { drawnSheet, readSheets, saidLines, sheetOf, skippedLines } from './fixtures.js';
import { saysBoth, saysOfYear } from './plan-by-year.js';
import type { BookFileReading } from './reading.js';

/* A plan of commitments with a column for each year. Every name is made up. */

const TODAY = '2026-12-23';
const read = (lines: string, tab = 'Plan', file = 'Book.xlsx'): BookFileReading =>
  readSheets([drawnSheet(tab, `\n${lines.trim()}\n`)], undefined, file, TODAY);
/** "2027 90000000.00 Sample Ridge Fund of Funds IV", for each record. */
const plansOf = (reading: BookFileReading): string[] =>
  reading.rows.map(({ kind, values }) =>
    kind === 'commitment_plan'
      ? [values.year, values.planned, values.vehicle ?? 'no vehicle'].join(' ')
      : kind,
  );
const saidOf = (reading: BookFileReading): string => saidLines(sheetOf(reading)).join('\n');
const OURS = 'Sample Ridge Fund of Funds IV, L.P.';

describe('the words over a year of a plan', () => {
  it.each([
    'Actual',
    'Actuals',
    '2024A',
    '2024 A',
    '2024 (A)',
    '2024 actual',
    'Signed',
    'Committed',
    'Done',
    '2025 to date',
    'Made',
  ])('"%s" says that it is done', (text) => {
    expect(saysOfYear(text)).toBe('done');
  });

  it.each([
    'Plan',
    'Planned',
    'Approved',
    '2026B',
    '2027P',
    '2027E',
    '2027 (F)',
    'Budget',
    'Forecast',
    'Target',
    'Not signed yet',
    'Still to commit',
  ])('"%s" says that it is planned', (text) => {
    expect(saysOfYear(text)).toBe('planned');
  });

  it.each(['2027', 'FY27', 'Vintage 2027', 'Commitments 2027', 'Actual and plan', 'Buyout', 'Q4'])(
    '"%s" says neither',
    (text) => {
      expect(saysOfYear(text)).toBeNull();
    },
  );

  it.each([
    ['Commitments by vintage year, actual and planned', true],
    ['Commitment plan and actuals', true],
    ['Commitment plan', false],
    ['Actual commitments', false],
    ['Commitment plan, not actual', false],
  ])('a title "%s" says both: %s', (text, both) => {
    expect(saysBoth(text)).toBe(both);
  });
});

describe('a plan in parts', () => {
  const PARTS = `
 | 2027 | 2028 | 2029
Buyout | 60 | 60 | 40
Growth | 20 | 15 | 10
Secondaries | 10 | 15 | 10
Total | 90 | 90 | 60`;

  it('is the line that adds them up, of the vehicle in the title', () => {
    const reading = read(`${OURS}: commitment plan ($m)\n | |\n${PARTS.trim()}`);
    expect(plansOf(reading)).toEqual([
      '2027 90000000.00 Sample Ridge Fund of Funds IV, L.P.',
      '2028 90000000.00 Sample Ridge Fund of Funds IV, L.P.',
      '2029 60000000.00 Sample Ridge Fund of Funds IV, L.P.',
    ]);
    const said = skippedLines(sheetOf(reading)).slice(-3);
    expect(said).toEqual([
      '4: It is a part of the plan, and row 7 gives the whole.',
      '5: It is a part of the plan, and row 7 gives the whole.',
      '6: It is a part of the plan, and row 7 gives the whole.',
    ]);
    expect(saidOf(reading)).toContain('Row 7, "Total", is read as the plan for each year.');
    expect(sheetOf(reading).needs).toEqual([]);
  });

  it.each([
    ['a title of two lines', 'Sample Harbor Fund of Funds V\nCommitment plan by strategy (US$m)'],
    ['a legal form', 'Sample Harbor Fund of Funds V, L.P.: pacing ($m)'],
    ['the other order', 'Commitment plan: Sample Harbor Fund of Funds V ($m)'],
  ])('takes the vehicle from %s', (_, title) => {
    const reading = read(`${title}\n | |\n${PARTS.trim()}`);
    expect(reading.rows).toHaveLength(3);
    for (const { values } of reading.rows) expect(values.vehicle).toMatch(/^Sample Harbor/);
  });

  it('asks whose it is where no title says it', () => {
    const reading = read(`Commitment plan ($m)\n | |\n${PARTS.trim()}`);
    expect(plansOf(reading)).toEqual([
      '2027 90000000.00 no vehicle',
      '2028 90000000.00 no vehicle',
      '2029 60000000.00 no vehicle',
    ]);
    expect(sheetOf(reading).needs.map(({ field }) => field)).toEqual(['vehicle']);
  });

  it.each([
    ['regions', 'Region | 2027 | 2028\nNorth America | 60 | 60\nEurope | 20 | 15\nTotal | 80 | 75'],
    [
      'managers',
      'Manager | 2027 | 2028\nExample Quarry Partners | 60 | 60\nDemo Summit Equity | 20 | 15\nTotal | 80 | 75',
    ],
    [
      'funds',
      'Fund | 2027 | 2028\nExample Quarry Buyout VI | 60 | 60\nDemo Summit Growth IV | 20 | 15\nTotal | 80 | 75',
    ],
    [
      'anything under the name of the vehicle',
      ' | 2027 | 2028\nCore managers | 60 | 60\nNew managers | 20 | 15\nTotal | 80 | 75',
    ],
  ])('can be parted by %s', (_, lines) => {
    expect(plansOf(read(`${OURS}: commitment plan ($m)\n | |\n${lines}`))).toEqual([
      '2027 80000000.00 Sample Ridge Fund of Funds IV, L.P.',
      '2028 75000000.00 Sample Ridge Fund of Funds IV, L.P.',
    ]);
  });

  it('is not read where the total is not what the parts add up to', () => {
    const reading = read(`
${OURS}: commitment plan ($m)
 | |
 | 2027 | 2028
Buyout | 60 | 60
Growth | 20 | 15
Total | 80 | 85`);
    expect(reading.rows).toEqual([]);
    expect(saidOf(reading)).toBe(
      'warning: It plans commitments for each year in parts, and the total in row 6 is not what they add up to for 2028: it states 85, and they come to 75. A commitment plan has one figure for each vehicle and year, so nothing on it is read until the two agree.',
    );
  });

  it('is not read where no line adds them up', () => {
    const reading = read(`
${OURS}: commitment plan ($m)
 | |
 | 2027 | 2028
Buyout | 60 | 60
Growth | 20 | 15`);
    expect(reading.rows).toEqual([]);
    expect(saidOf(reading)).toBe(
      'warning: It plans commitments for each year in parts (row 4 "Buyout" and row 5 "Growth"), and no line adds them up. A commitment plan has one figure for each vehicle and year: add a line "Total" under them and load the file again.',
    );
  });

  it('is not one where the lines are its cases', () => {
    const reading = read(`
${OURS}: commitment plan ($m)
 | |
 | 2027 | 2028
Low | 70 | 75
Base | 80 | 85
High | 90 | 95`);
    expect(reading.rows).toEqual([]);
    expect(saidOf(reading)).toContain('It gives more than one plan for each year (row 4 "Low"');
  });

  it('is not one where nothing says what the rows are', () => {
    const reading = read(`
Commitment plan ($m)
 | |
Core | 2027 | 2028
Aspen | 60 | 60
Birch | 20 | 15
Total | 80 | 75`);
    expect(reading.rows).toEqual([]);
    expect(saidOf(reading)).toContain('names no vehicle');
  });
});

describe('a plan that another sheet gives by vehicle', () => {
  const BY_VEHICLE = `
Commitment plan ($m)
 | |
Vehicle | 2027 | 2028
Sample Beach Primaries III | 35 | 20
Sample Beach Primaries IV | 60 | 65
Total | 95 | 85`;
  const both = (other: string): BookFileReading =>
    readSheets(
      [drawnSheet('Other', `\n${other.trim()}\n`), drawnSheet('By vehicle', `${BY_VEHICLE}\n`)],
      undefined,
      'Pacing 2027.xlsx',
      TODAY,
    );
  const SAID =
    'warning: It plans commitments for each year and names no vehicle, and "By vehicle" gives the plan of each. A commitment plan is kept by vehicle and year, so nothing on this one is read.';

  it.each([
    [
      'by strategy',
      'Commitment plan by strategy ($m)\n | |\nStrategy | 2027 | 2028\nBuyout | 60 | 60\nGrowth | 35 | 25\nTotal | 95 | 85',
    ],
    [
      'in a model with more lines',
      'Pacing model ($m)\nStrategy | | 2026E | 2027E\nBuyout | New commitments | 40 | 60\n | Calls | (31) | (38)\nGrowth | New commitments | 15 | 35\n | Calls | (9) | (14)\nTotal | New commitments | 55 | 95',
    ],
  ])('is not read a second time %s', (_, other) => {
    const reading = both(other);
    expect(new Set(reading.rows.map(({ sheet }) => sheet))).toEqual(new Set(['By vehicle']));
    expect(reading.rows).toHaveLength(4);
    expect(saidLines(sheetOf(reading, 'Other'))).toEqual([SAID]);
    expect(sheetOf(reading, 'Other').needs).toEqual([]);
  });

  it('is read where its title names a vehicle of its own', () => {
    const reading = both(
      `${OURS}: commitment plan ($m)\n | |\nStrategy | 2027 | 2028\nBuyout | 60 | 60\nGrowth | 35 | 25\nTotal | 95 | 85`,
    );
    expect(reading.rows).toHaveLength(6);
  });
});

describe('a plan on one line', () => {
  it.each([
    'Planned commitments',
    'New commitments',
    'Commitments',
    'Total commitments',
    'Planned',
    'Commitment plan',
    'Pacing',
    'Target commitments per year',
  ])('is read under "%s"', (label) => {
    const reading = read(`${OURS}: commitment plan ($m)\n | |\n | 2027 | 2028\n${label} | 80 | 75`);
    expect(plansOf(reading)).toEqual([
      '2027 80000000.00 Sample Ridge Fund of Funds IV, L.P.',
      '2028 75000000.00 Sample Ridge Fund of Funds IV, L.P.',
    ]);
  });

  it('is read beside lines that say something else', () => {
    const reading = read(`
${OURS}: commitment plan ($m)
 | |
 | 2027 | 2028
Uncommitted at the start | 240 | 160
New commitments | 80 | 75
Uncommitted at the end | 160 | 85
Number of funds | 4 | 3`);
    expect(plansOf(reading)).toEqual([
      '2027 80000000.00 Sample Ridge Fund of Funds IV, L.P.',
      '2028 75000000.00 Sample Ridge Fund of Funds IV, L.P.',
    ]);
    expect(skippedLines(sheetOf(reading))).toContain(
      '4: Only what is planned for each year is read, and row 5 gives that.',
    );
  });
});

describe('a plan by vehicle', () => {
  const LINES = [
    'Sample Lagoon Programme II | 50.0 | 65.0 | 70.0 | 75.0',
    'Demo Teachers Mandate | 25.0 | 30.0 | 30.0 | 35.0',
    'Total | 75.0 | 95.0 | 100.0 | 110.0',
  ].join('\n');

  it('leaves out the years a line over them calls actual', () => {
    const reading = read(
      `Commitment pacing by vintage year\nUSD millions\n | |\n | Actual | | Approved | Plan\nProgramme | 2024 | 2025 | 2026 | 2027\n${LINES}`,
    );
    expect(plansOf(reading)).toEqual([
      '2026 70000000.00 Sample Lagoon Programme II',
      '2026 30000000.00 Demo Teachers Mandate',
      '2027 75000000.00 Sample Lagoon Programme II',
      '2027 35000000.00 Demo Teachers Mandate',
    ]);
    const said = saidOf(reading);
    expect(said).toContain(
      'Column B, "Actual 2024", is not read: "Actual" says that it is done, and only a plan is read here.',
    );
    expect(said).toContain(
      'Column D, "Approved 2026", is read as planned for 2026. Leave the column out if that is signed already.',
    );
  });

  it.each([
    ['letters', '2024A | 2025A | 2026B | 2027P'],
    ['words', '2024 actual | 2025 actual | 2026 plan | 2027 plan'],
    ['words before', 'Actual 2024 | Actual 2025 | Plan 2026 | Plan 2027'],
  ])('leaves out the years whose heading says so in %s', (_, years) => {
    const reading = read(`Commitment pacing ($m)\n | |\nVehicle | ${years}\n${LINES}`);
    expect(reading.rows.map(({ values }) => values.year)).toEqual(['2026', '2026', '2027', '2027']);
  });

  it('is told by its years where the title says commitments only', () => {
    const reading = read(
      `Commitments ($m)\n | |\nVehicle | 2024A | 2025A | 2026B | 2027P\n${LINES}`,
    );
    expect(reading.rows.map(({ kind }) => kind)).toEqual(Array(4).fill('commitment_plan'));
  });

  it('is not read where a title says both and no year says which', () => {
    const reading = read(
      `Commitments by vintage year, actual and planned ($m)\n | |\nVehicle | 2024 | 2025 | 2026 | 2027\n${LINES}`,
    );
    expect(reading.rows).toEqual([]);
    expect(saidOf(reading)).toBe(
      'warning: The title in A1 says that some of it is actual and some planned, and no year says which, so none of it is read. Write "Actual" or "Plan" over each year and load the file again.',
    );
  });

  it('says of the years that are over how they are read', () => {
    const reading = read(
      `Commitment pacing ($m)\n | |\nVehicle | 2024 | 2025 | 2026 | 2027\n${LINES}`,
    );
    expect(reading.rows).toHaveLength(8);
    expect(saidOf(reading)).toContain(
      'warning B3: Columns B (2024) and C (2025) are of years that are over, and are read as what was planned for them. Leave them out if they give what was signed.',
    );
  });

  it.each(['Vehicle', 'Programme', 'Program', 'Account', 'Portfolio', 'Our fund', 'Sleeve'])(
    'takes the names under "%s"',
    (heading) => {
      const reading = read(
        `Commitment plan ($m)\n | |\n${heading} | 2027 | 2028\nSample Lagoon Programme II | 50 | 65\nDemo Teachers Mandate | 25 | 30`,
      );
      expect(plansOf(reading)).toEqual([
        '2027 50000000.00 Sample Lagoon Programme II',
        '2027 25000000.00 Demo Teachers Mandate',
        '2028 65000000.00 Sample Lagoon Programme II',
        '2028 30000000.00 Demo Teachers Mandate',
      ]);
    },
  );
});

describe('what is no plan stays as it is', () => {
  it.each([
    ['commitments made', 'Commitments by vintage year ($m)', '2022 | 2023 | 2024'],
    ['years that are done', 'Commitments by year ($m)', '2023A | 2024A | 2025A'],
  ])('%s', (_, title, years) => {
    const lines = `${title}\n | |\nVehicle | ${years}\nSample Beach Co-Invest I | 1 | 2 | 3`;
    const reading = read(lines, 'Commitments');
    expect(reading.rows).toEqual([]);
    expect(saidOf(reading)).toContain('a commitment is recorded once, on the day it was made');
  });

  it('a plan with a row for each year', () => {
    const reading = read(
      'Commitment plan ($m)\n | |\nYear | Vehicle | Planned commitments\n2027 | Sample Beach Co-Invest I | 90',
    );
    expect(plansOf(reading)).toEqual(['2027 90000000.00 Sample Beach Co-Invest I']);
  });
});
