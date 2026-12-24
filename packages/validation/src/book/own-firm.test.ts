import type { BookChoices } from '@pb/contracts';
import { describe, expect, it } from 'vitest';
import { drawnSheet, readSheets, sheetOf, skippedLines } from './fixtures.js';
import type { BookFileReading } from './reading.js';

/*
 * The firms that run our vehicles, on a list of them (decision 0041, D51). The general partner and
 * the management company were offered as vehicles, with their type to choose from the types of
 * funds. Every name here is made up.
 */

const read = (lines: string, choices: BookChoices['sheets'] = []): BookFileReading =>
  readSheets([drawnSheet('Entities', lines)], choices, 'Entity list.xlsx');
const vehicles = (reading: BookFileReading): unknown[] =>
  reading.rows.map(({ values }) => values.vehicle);

describe('a list of our legal entities', () => {
  it('gives the vehicles and leaves out the firms that run them, by their type', () => {
    const reading = read(`
      Entity | Type | Formed in | Final close | Base ccy
      Sample Beach Co-Invest I, L.P. | Co-investment fund | Delaware | 2019-12-13 | USD
      Sample Beach CV I, L.P. | Continuation vehicle | Delaware | 2023-10-16 | USD
      Sample Beach Fund of Funds III, L.P. | Fund of funds | Delaware | 2022-02-28 | USD
      Sample Beach GP, LLC | General partner | Delaware | n/a | USD
      Sample Beach Capital LLC | Management company | Delaware | n/a | USD
    `);
    const sheet = sheetOf(reading, 'Entities');
    expect(sheet).toMatchObject({ use: true, kind: 'vehicle', needs: [] });
    expect(vehicles(reading)).toEqual([
      'Sample Beach Co-Invest I, L.P.',
      'Sample Beach CV I, L.P.',
      'Sample Beach Fund of Funds III, L.P.',
    ]);
    expect(skippedLines(sheet)).toEqual([
      '5: "Sample Beach GP, LLC" is "General partner", by column B ("Type"). It runs our vehicles and is none that invests.',
      '6: "Sample Beach Capital LLC" is "Management company", by column B ("Type"). It runs our vehicles and is none that invests.',
    ]);
  });

  it.each([
    ['Sample Beach GP III, Ltd.', 'SAMPLE BEACH GP III, LTD.'],
    ['Sample Beach General Partner S.\u00e0 r.l.', 'Sample Beach Carry Partners, L.P.'],
  ])('knows them by the end of their names without a type: %s', (one, other) => {
    const reading = read(`
      Vehicle | Vintage | Base ccy
      Sample Beach Co-Invest I, L.P. | 2019 | USD
      Sample Beach Co-Invest II, L.P. | 2022 | USD
      Sample Beach Fund of Funds III, L.P. | 2021 | USD
      ${one} | 2019 | USD
      ${other} | 2019 | USD
    `);
    expect(vehicles(reading)).toEqual([
      'Sample Beach Co-Invest I, L.P.',
      'Sample Beach Co-Invest II, L.P.',
      'Sample Beach Fund of Funds III, L.P.',
    ]);
  });

  it.each([
    'Sample Beach GP-Led I, L.P.',
    'Sample Beach GP Stakes Fund II',
    'Demo Pension SMA',
    'Sample Capital Co-Invest I',
  ])('keeps a vehicle whose name only has such a word: %s', (name) => {
    const reading = read(`
      Vehicle | Vintage | Base ccy
      Sample Beach Co-Invest I, L.P. | 2019 | USD
      Sample Beach Fund of Funds III, L.P. | 2021 | USD
      ${name} | 2023 | USD
    `);
    expect(vehicles(reading)).toContain(name);
  });

  it('believes a type before the name', () => {
    const reading = read(`
      Entity | Type | Base ccy
      Sample Beach Co-Invest I, L.P. | Co-investment fund | USD
      Sample Beach Carry, L.P. | Co-investment fund | USD
    `);
    expect(vehicles(reading)).toHaveLength(2);
  });

  it('is of no concern to a list of sponsors', () => {
    const reading = readSheets(
      [
        drawnSheet(
          'Managers',
          `
          Sponsor | Country | Website
          Example Growth Partners | United States | growth.example
          Demo Summit GP | United Kingdom | summit.example
          `,
        ),
      ],
      [],
      'Managers.xlsx',
    );
    expect(reading.rows).toHaveLength(2);
  });
});
