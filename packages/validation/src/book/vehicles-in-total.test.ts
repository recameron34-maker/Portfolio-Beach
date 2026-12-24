import type { BookChoices } from '@pb/contracts';
import { describe, expect, it } from 'vitest';
import { drawnSheet, readSheets, rowLines, saidLines, sheetOf } from './fixtures.js';
import type { BookFileReading } from './reading.js';

/*
 * What each of our vehicles has in all is no client's commitment (decision 0041, D51). The front
 * page of a book asked which client it is, and offered "Front".
 */

const read = (name: string, lines: string, choices: BookChoices['sheets'] = []): BookFileReading =>
  readSheets([drawnSheet(name, lines)], choices, 'Book Q3 2026.xlsx');
const END =
  'so nothing on it is read. If they are the commitments of one client, say what the rows are and name the client.';

const FRONT = `
  Co-invest book at 30 September 2026 ($m)
  Vehicle | Deals | Commitment | Cost | Fair value | MOIC
  Sample Beach Co-Invest I | 3 | 52.5 | 51.75 | 84.45 | 1.6x
  Sample Beach Co-Invest II | 2 | 55.0 | 53.0 | 53.0 | 1.0x
  Demo Pension SMA | 1 | 12.0 | 11.4 | 11.4 | 1.0x
  Total | 6 | 119.5 | 116.15 | 148.85 | 1.3x
`;

describe('what each vehicle has in all', () => {
  it('is left out in words, and asks for no client', () => {
    const reading = read('Front', FRONT);
    expect(reading.rows).toEqual([]);
    expect(sheetOf(reading)).toMatchObject({ use: false, needs: [] });
    expect(saidLines(sheetOf(reading)).join(' ')).toContain(
      `gives "Deals", "Cost" and "Fair value" beside the commitment. These are what each vehicle has in all, ${END}`,
    );
  });

  it.each([
    [
      'the allocated amount of a grid',
      'Grid',
      `
      2026 allocation grid (US$ m)
      |
      Vehicle | Demo Quartz Coatings II | Sample Harbour Vet | Mock Cedar Packaging | Allocated | Dry powder
      Trial Bluewater Co-Invest III | 12.0 | 20.0 | 15.0 | 47.0 | 38.5
      Demo Teachers Mandate | 8.0 | - | 10.0 | 18.0 | 22.0
      Sample Lagoon Programme II | - | 5.0 | - | 5.0 | 60.0
      `,
      'Column E, "Allocated", adds up the columns beside it, such as "Demo Quartz Coatings II" and "Sample Harbour Vet".',
    ],
    [
      'a sum that stands first',
      'Allocation',
      `
      Allocation by vehicle, USD m
      Vehicle | Total | Trial Juniper | Trial Willow
      Sample Beach Co-Invest I | 30.0 | 10.0 | 20.0
      Demo Beach SMA | 8.0 | 8.0 | -
      `,
      'Column B, "Total", adds up the columns beside it, such as "Trial Juniper" and "Trial Willow".',
    ],
    [
      'what is left to invest',
      'DRY POWDER',
      `
      VEHICLE | COMMITMENTS | DRY POWDER
      Sample Beach Co-Invest I | 250,000,000 | 30,000,000
      Sample Beach Co-Invest II | 300,000,000 | 120,000,000
      `,
      'gives "DRY POWDER" beside the commitment.',
    ],
  ])('is %s', (_, name, lines, said) => {
    const reading = read(name, lines);
    expect(reading.rows).toEqual([]);
    expect(sheetOf(reading).needs).toEqual([]);
    expect(saidLines(sheetOf(reading)).join(' ')).toContain(said);
  });

  it('is read all the same once a person names the client', () => {
    const choice = {
      sheet: 'Front',
      use: true,
      kind: 'client_commitment' as const,
      fixed: { client: 'Sample Alder', commitmentDate: '2024-03-31' },
    };
    expect(rowLines(read('Front', FRONT, [choice]))).toHaveLength(3);
  });
});

describe('the commitments of a client by vehicle', () => {
  const asks = (reading: BookFileReading): string[] =>
    sheetOf(reading).needs.map(({ field }) => field);
  it.each([
    [
      'with a day on each',
      'Sample Alder',
      `
      Vehicle | Commitment | Date
      Sample Lagoon Programme I | 60,000,000 | 2021-03-31
      Trial Bluewater Co-Invest II | 75,000,000 | 2022-06-30
      `,
      ['client'],
    ],
    [
      'with nothing beside them',
      'Commitments',
      `
      Vehicle | Commitment
      Sample Lagoon Programme I | 60,000,000
      Trial Bluewater Co-Invest II | 75,000,000
      `,
      ['client', 'commitmentDate'],
    ],
    [
      'with what was called, on a tab with the name of the client',
      'Sample Teachers Pension',
      `
      Vehicle | Commitment | Called | NAV
      Sample Lagoon Programme I | 60,000,000 | 40,000,000 | 50,000,000
      Trial Bluewater Co-Invest II | 75,000,000 | 10,000,000 | 9,000,000
      `,
      null,
    ],
    [
      'with the clients in a column',
      'Clients',
      `
      Client | Vehicle | Commitment | Called | NAV
      Sample Alder | Sample Lagoon Programme I | 60,000,000 | 40,000,000 | 50,000,000
      Demo Birch | Trial Bluewater Co-Invest II | 75,000,000 | 10,000,000 | 9,000,000
      `,
      ['commitmentDate'],
    ],
    [
      'with a name in the title that nobody has',
      'Overview',
      `
      Sample Alder: overview at 30 September 2026
      Vehicle | Commitment | Called
      Sample Lagoon Programme I | 60,000,000 | 40,000,000
      Trial Bluewater Co-Invest II | 75,000,000 | 10,000,000
      `,
      ['client', 'commitmentDate'],
    ],
  ])('are read as before %s', (_, name, lines, asked) => {
    const reading = read(name, lines);
    expect(reading.rows.map(({ kind }) => kind)).toEqual([
      'client_commitment',
      'client_commitment',
    ]);
    if (asked !== null) expect(asks(reading)).toEqual(asked);
  });
});
