import { describe, expect, it } from 'vitest';
import { isOurs } from './contents.js';
import { drawnSheet, readSheets, sheetOf } from './fixtures.js';
import type { BookFileReading } from './reading.js';

/*
 * An account we run for one client and call after it (decision 0041, D51): "Demo Teachers Mandate"
 * is one of our vehicles as "Demo Teachers SMA" is. Over a page its name was dropped without a word.
 * Every name here is made up.
 */

const read = (tab: string, lines: string, file: string): BookFileReading =>
  readSheets([drawnSheet(tab, lines)], [], file);

describe('the form of a mandate', () => {
  it.each([
    'Demo Teachers Mandate',
    'DEMO TEACHERS MANDATE',
    'Sample Mandate II',
    'Trial Mandate 3',
  ])('is one of ours: %s', (name) => {
    expect(isOurs(name)).toBe(true);
  });

  it.each([
    'Investment mandate',
    'Our mandate',
    'Mandate',
    'Sample Mandate Software',
    'Scope of the mandate',
  ])('is no word about one, and no company: %s', (name) => {
    expect(isOurs(name)).toBe(false);
  });
});

describe('a page of a mandate', () => {
  const LINES = `
    Capital accounts per GP statements as of 30 June 2026

    USD | Example Northgate Buyout VII | Placeholder Sprint Growth III | Total
    Commitment | 20,000,000 | 10,000,000 | 30,000,000
    Called to date | 13,400,000 | 9,250,000 | 22,650,000
    Distributed to date | 2,150,000 | 5,480,000 | 7,630,000
    Capital account | 14,875,000 | 8,020,000 | 22,895,000
  `;

  it.each(['Demo Teachers Mandate', 'Demo Teachers SMA'])(
    'has the mandate for the vehicle of each account: %s',
    (name) => {
      const reading = read('Q2 2026', `\n${name}${LINES}`, 'Capital accounts Q2 2026.xlsx');
      expect(sheetOf(reading, 'Q2 2026').use).toBe(true);
      expect(reading.rows.map(({ values }) => [values.fund, values.vehicle])).toEqual([
        ['Example Northgate Buyout VII', name],
        ['Placeholder Sprint Growth III', name],
      ]);
    },
  );

  it('is a vehicle beside others in a table of costs', () => {
    const reading = read(
      'Holdings',
      `
      As of 30 September 2026
      Company | Vehicle | Cost ($m) | Fair value ($m)
      Sample Quartz Robotics | Trial Bluewater Co-Invest II | 25.0 | 31.0
      Sample Quartz Robotics | Demo Teachers Mandate | 15.0 | 18.6
      `,
      'Book.xlsx',
    );
    expect(sheetOf(reading, 'Holdings')).toMatchObject({ use: true, kind: 'holding', needs: [] });
    expect(reading.rows.map(({ values }) => values.vehicle)).toEqual([
      'Trial Bluewater Co-Invest II',
      'Demo Teachers Mandate',
    ]);
  });
});

describe('a second block that repeats the vehicles in percent', () => {
  it('has a heading that is no vehicle, and is said to be left out only', () => {
    const reading = read(
      'Vehicles',
      `
      Vehicle | Final close | Currency | Target size
      Trial Bluewater Co-Invest II | 2021-12-17 | USD | 130,000,000
      Trial Bluewater Co-Invest III | 2025-03-31 | USD | 190,000,000
      Demo Teachers Mandate | n/a | USD | 150,000,000
      Sample Lagoon Programme I | 2020-06-30 | USD | 100,000,000

      In % of the vehicle
      `,
      'Book.xlsx',
    );
    const { findings, skipped } = sheetOf(reading, 'Vehicles');
    expect(reading.rows).toHaveLength(4);
    expect(skipped.at(-1)?.reason).toBe(
      '"In % of the vehicle" is a currency or a unit and no name.',
    );
    expect(findings.map(({ message }) => message).join('\n')).not.toContain('is read as a record');
  });
});
