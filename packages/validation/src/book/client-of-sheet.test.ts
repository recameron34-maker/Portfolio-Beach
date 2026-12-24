import { describe, expect, it } from 'vitest';
import { drawnSheet, readSheets, rowLines, saidLines, sheetOf } from './fixtures.js';
import type { BookFileReading } from './reading.js';

/*
 * What one client has with us, vehicle by vehicle (decision 0041, D51). The client stands in the
 * title, on the tab or over a block. Such a page was left out as a whole, or gave our vehicles.
 */

const read = (name: string, lines: string, fileName = 'Clients.xlsx'): BookFileReading =>
  readSheets([drawnSheet(name, lines)], undefined, fileName);
const commitments = ({ rows }: BookFileReading): unknown[] =>
  rows.map(({ kind, values }) => [
    kind,
    values.client,
    values.vehicle,
    values.committed,
    values.commitmentDate ?? null,
  ]);

describe('what one client committed to each of our vehicles', () => {
  it('is read off the page for a meeting, with the client in the title', () => {
    const reading = read(
      'Overview',
      `
      Placeholder Teachers Pension: what they have with us
      30 September 2026, $m
      |
      Vehicle | Commitment | Date | Called | Distributed | NAV
      Sample Ridge Co-Invest Fund II, L.P. | 60.0 | 2019-12-20 | 58.0 | 40.0 | 45.0
      Sample Ridge Co-Invest Fund III, L.P. | 75.0 | 2023-10-31 | 50.0 | 5.0 | 60.0
      Placeholder Teachers SMA, L.P. | 100.0 | 2022-04-01 | 60.0 | 8.7 | 70.0
      Total | 235.0 | | 168.0 | 53.7 | 175.0
      `,
    );
    const client = 'Placeholder Teachers Pension';
    expect(commitments(reading)).toEqual([
      [
        'client_commitment',
        client,
        'Sample Ridge Co-Invest Fund II, L.P.',
        '60000000.00',
        '2019-12-20',
      ],
      [
        'client_commitment',
        client,
        'Sample Ridge Co-Invest Fund III, L.P.',
        '75000000.00',
        '2023-10-31',
      ],
      ['client_commitment', client, 'Placeholder Teachers SMA, L.P.', '100000000.00', '2022-04-01'],
    ]);
    const said = saidLines(sheetOf(reading)).join(' ');
    for (const heading of ['Called', 'Distributed', 'NAV'])
      expect(said).toContain(`"${heading}", is not read: a client commitment has no place for it`);
  });

  it('is no list of vehicles for a column with their vintage', () => {
    const reading = read(
      'By vehicle',
      `
      Sample Teachers Pension Plan: accounts by vehicle as of 30-Sep-26 (US$ millions)
      |
      Vehicle | Vintage | Commitment | % of vehicle | Contributed | NAV | Net TVPI
      Sample Harbor Fund of Funds IV | 2020 | 50.0 | 20.0% | 38.0 | 42.0 | 1.5x
      Sample Harbor Fund of Funds V | 2023 | 75.0 | 30.0% | 30.0 | 31.0 | 1.0x
      Total | | 125.0 | | 68.0 | 73.0 | 1.2x
      `,
    );
    expect(commitments(reading)).toEqual([
      [
        'client_commitment',
        'Sample Teachers Pension Plan',
        'Sample Harbor Fund of Funds IV',
        '50000000.00',
        null,
      ],
      [
        'client_commitment',
        'Sample Teachers Pension Plan',
        'Sample Harbor Fund of Funds V',
        '75000000.00',
        null,
      ],
    ]);
    expect(sheetOf(reading).needs.map(({ field }) => field)).toEqual(['commitmentDate']);
  });

  it('is read under the line with the name of each client', () => {
    const reading = read(
      'Accounts',
      `
      Client capital accounts as of 30-Sep-26 (US$ millions)
      |
      Sample Teachers Pension Plan
      Vehicle | Commitment | Contributed | NAV
      Sample Harbor Fund of Funds IV | 50.0 | 38.0 | 42.0
      Sample Harbor Fund of Funds V | 75.0 | 30.0 | 31.0
      Total | 125.0 | 68.0 | 73.0
      |
      Demo Municipal Employees Retirement
      Vehicle | Commitment | Contributed | NAV
      Sample Harbor Fund of Funds IV | 35.0 | 26.0 | 29.0
      Total | 35.0 | 26.0 | 29.0
      `,
    );
    expect(commitments(reading).map((row) => (row as string[]).slice(1, 4))).toEqual([
      ['Sample Teachers Pension Plan', 'Sample Harbor Fund of Funds IV', '50000000.00'],
      ['Sample Teachers Pension Plan', 'Sample Harbor Fund of Funds V', '75000000.00'],
      ['Demo Municipal Employees Retirement', 'Sample Harbor Fund of Funds IV', '35000000.00'],
    ]);
  });

  it.each([
    [
      'on a tab with the name of the client',
      'Demo University Endowment',
      `
      Vehicle | Commitment ($m) | Called ($m) | NAV ($m)
      Sample Beach Co-Invest I | 50.0 | 41.0 | 44.0
      Sample Beach Co-Invest II | 30.0 | 11.5 | 12.0
      `,
      'Demo University Endowment',
    ],
    [
      'with the columns in another order and in capital letters',
      'Overview',
      `
      SAMPLE TEACHERS PENSION PLAN - POSITION BY VEHICLE
      As of 30 September 2026
      FUND | NAV | COMMITTED | CALLED
      Sample Beach Co-Invest I | 44,000,000 | 50,000,000 | 41,000,000
      Sample Beach Co-Invest II | 12,000,000 | 30,000,000 | 11,500,000
      TOTAL | 56,000,000 | 80,000,000 | 52,500,000
      `,
      'SAMPLE TEACHERS PENSION PLAN',
    ],
  ])('is read %s', (_, name, lines, client) => {
    const reading = read(name, lines);
    expect(reading.rows.map(({ kind, values }) => [kind, values.client])).toEqual([
      ['client_commitment', client],
      ['client_commitment', client],
    ]);
  });
});

describe('what a name in the title does not turn into commitments of a client', () => {
  it.each([
    [
      'a list of our vehicles, one of them for a client',
      'Vehicles',
      `
      Our vehicles
      Vehicle | Vintage | Commitments | Final close
      Sample Beach Co-Invest I | 2021 | 250,000,000 | 2021-12-31
      Demo Teachers SMA | 2022 | 100,000,000 | 2022-06-30
      `,
      ['vehicle', 'vehicle'],
    ],
    [
      'the funds a client holds of its own',
      'Funds',
      `
      Sample Teachers Pension Plan: funds held directly
      Fund | Commitment | Called | NAV
      Example Growth Partners IV | 50,000,000 | 40,000,000 | 44,000,000
      Trial Buyout Fund II | 30,000,000 | 20,000,000 | 21,000,000
      `,
      ['commitment', 'commitment'],
    ],
    [
      'the investments of a vehicle named after a client',
      'Demo Teachers SMA',
      `
      Demo Teachers SMA, 30 September 2026
      Company | Cost | Fair value
      Trial Cedar Labs | 10,000,000 | 12,000,000
      Sample Birch Software | 8,000,000 | 9,000,000
      `,
      ['holding', 'holding'],
    ],
  ])('stays %s', (_, name, lines, kinds) => {
    expect(read(name, lines).rows.map(({ kind }) => kind)).toEqual(kinds);
  });

  it('is what was called of a client and what it received', () => {
    const reading = read(
      'Flows',
      `
      Sample Teachers Pension Plan: cash flows
      Vehicle | Date | Called | Distributed
      Sample Beach Co-Invest I | 2026-03-31 | 5,000,000 |
      Sample Beach Co-Invest II | 2026-06-30 | | 2,000,000
      `,
    );
    expect(rowLines(reading)).toEqual([]);
  });
});
