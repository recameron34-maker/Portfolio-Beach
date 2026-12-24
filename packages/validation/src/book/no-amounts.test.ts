import { describe, expect, it } from 'vitest';
import { drawnSheet, readSheets, saidLines, sheetOf } from './fixtures.js';

/* Percentages and days under a heading that is of amounts. Every name is made up. */

const read = (headings: string, cells: string): { row: string; said: string[]; stops: number } => {
  const reading = readSheets([
    drawnSheet(
      'Commitments',
      `\nSample Harbor Fund of Funds I, 30-Sep-26, US$ millions\nFund | Commitment | ${headings} | NAV\nExample Growth Partners III | 20.0 | ${cells} | 16.2\nTrial Harbor Partners V | 15.0 | ${cells} | 8.1\n`,
    ),
  ]);
  const { paidIn, distributions, value } = reading.rows[0]?.values ?? {};
  return {
    row: [paidIn, distributions, value].map((one) => one ?? 'none').join(' '),
    said: saidLines(sheetOf(reading)).filter((line) => line.includes('the record keeps')),
    stops: reading.rows.flatMap(({ findings }) =>
      findings.filter(({ severity }) => severity === 'error'),
    ).length,
  };
};

describe('cells that cannot be amounts', () => {
  it.each(['Called', 'Paid in', 'Drawn', 'Drawn down', 'Funded', 'Contributed'])(
    'are left out where "%s" is over percentages',
    (heading) => {
      expect(read(heading, '95.5%')).toEqual({
        row: 'none none 16200000.00',
        said: [
          `note C2: Column C, "${heading}", is not read: it gives percentages, and the record keeps amounts.`,
        ],
        stops: 0,
      });
    },
  );

  it('are left out one by one, beside the column that has the amounts', () => {
    expect(read('Paid in | Drawn | Distributed', '19.1 | 95.5% | 87.0%')).toEqual({
      row: '19100000.00 none 16200000.00',
      said: [
        'note D2: Column D, "Drawn", is not read: it gives percentages, and the record keeps amounts.',
        'note E2: Column E, "Distributed", is not read: it gives percentages, and the record keeps amounts.',
      ],
      stops: 0,
    });
  });

  it('are left out where the heading is over days', () => {
    expect(read('Called | Distributed', '19.1 | 2026-03-31')).toEqual({
      row: '19100000.00 none 16200000.00',
      said: [
        'note D2: Column D, "Distributed", is not read: it gives days, and the record keeps an amount here.',
      ],
      stops: 0,
    });
  });
});

describe('amounts stay amounts', () => {
  it.each([
    ['Called | Distributed', '19.1 | 17.4', '19100000.00 17400000.00 16200000.00'],
    ['Called | Distributed', '$19.1m | $17.4m', '19100000.00 17400000.00 16200000.00'],
    ['Called | Distributed', '19.1 | -', '19100000.00 none 16200000.00'],
    ['Called | Distributed', '0.955 | 0.87', '955000.00 870000.00 16200000.00'],
    ['Called | % called', '19.1 | 95.5%', '19100000.00 none 16200000.00'],
    ['Called | Called %', '19.1 | 95.5%', '19100000.00 none 16200000.00'],
    ['Called | Distributed', '2019 | 2018', '2019.00 2018.00 16.20'],
    ['Called | Vintage', '19.1 | 2018', '19100000.00 none 16200000.00'],
    ['Called | Distributed', '19.1 | 0', '19100000.00 0.00 16200000.00'],
    ['Called | Net IRR', '19.1 | 14.2%', '19100000.00 none 16200000.00'],
  ])('"%s" over %s', (headings, cells, row) => {
    const reading = read(headings, cells);
    expect(reading.row).toBe(row);
    expect(reading.said).toEqual([]);
  });
});
