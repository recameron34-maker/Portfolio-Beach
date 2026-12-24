import { describe, expect, it } from 'vitest';
import { drawnSheet, readSheets, sheetOf } from './fixtures.js';
import type { BookFileReading } from './reading.js';

/*
 * An amount typed in full in a column of millions or thousands (decision 0041, D51): "925,000"
 * beside "18.5" and "12.0" under "(USD m)" stays what it says. Every name is invented.
 */

const read = (lines: string): BookFileReading => readSheets(drawnSheet('Data', `\n${lines}\n`));
/** What each row says of one field, and what is said of the row. */
const amounts = ({ rows }: BookFileReading, field = 'amount'): string[] =>
  rows.map(
    ({ row, values, findings }) =>
      `${row}: ${values[field] ?? 'none'}${findings.map(({ severity, message }) => ` (${severity}: ${message})`).join('')}`,
  );

const flows = (...rows: string[]): string =>
  ['Sample Beach Co-Invest II, L.P. (USD m)', 'Date | Company | Type | Amount', ...rows].join('\n');
const FIRST = '2022-04-14 | Trial Cedar Holdings | Contribution | 18.5';
const SECOND = '2022-11-03 | Trial Larkspur Software | Contribution | 12.0';

describe('an amount typed in full in a column of millions', () => {
  it('is read as it is written, with a word that says so', () => {
    const reading = read(
      flows(
        FIRST,
        SECOND,
        '2023-06-30 | Trial Cedar Holdings | Distribution | 925,000',
        '2024-02-09 | Trial Larkspur Software | Contribution | 2.5',
      ),
    );
    expect(amounts(reading)).toEqual([
      '3: 18500000.00',
      '4: 12000000.00',
      '5: 925000.00 (warning: "925,000" is read as it is written, 925,000.00. In millions, as its column is, it would be 925,000,000,000.00, and the largest amount beside it is 18,500,000.00.)',
      '6: 2500000.00',
    ]);
    expect(sheetOf(reading).needs).toEqual([]);
  });

  it('is so however small it is, and beside one other amount once the unit is given', () => {
    const fee = '2023-06-30 | Trial Cedar Holdings | Fee | 45,000';
    expect(amounts(read(flows(FIRST, SECOND, SECOND, fee)))[3]).toMatch(/^6: 45000\.00 \(warning/);
    // One of two amounts does not show what the other is in, so the unit is asked.
    const two = flows(FIRST, fee);
    expect(sheetOf(read(two)).needs.map(({ field }) => field)).toEqual(['scale']);
    const given = readSheets(drawnSheet('Data', `\n${two}\n`), [
      { sheet: 'Data', use: true, scale: '1000000' },
    ]);
    expect(amounts(given)[1]).toMatch(/^4: 45000\.00 \(warning/);
  });

  it('is no amount in a currency of small units, which has more digits than one in dollars', () => {
    const inMillions = (...rows: string[]): BookFileReading =>
      read(
        [
          'Sample Beach Co-Invest II, L.P. (in millions)',
          'Date | Company | Type | Amount | Currency',
          ...rows,
        ].join('\n'),
      );
    const yen = '2023-06-30 | Trial Juniper Foods | Contribution | 12,000 | JPY';
    const beside = inMillions(`${FIRST} | USD`, `${SECOND} | USD`, yen);
    expect(amounts(beside)).toEqual(['3: 18500000.00', '4: 12000000.00', '5: 12000000000.00']);
    // Two and a half trillion yen is typed in full among billions of them.
    const full = '2024-02-09 | Trial Juniper Foods | Contribution | 2,500,000 | JPY';
    const three = [FIRST, SECOND, SECOND].map((row) => `${row} | USD`);
    expect(amounts(inMillions(...three, yen, full))[4]).toMatch(
      /^7: 2500000\.00 \(warning: "2,500,000" is read as it is written/,
    );
  });

  it('is so in a column of thousands and in one that has its unit in its heading', () => {
    const holdings = (unit: string, ...values: string[]): string =>
      [
        `Company | Vehicle | As of | Cost (${unit}) | FMV (${unit})`,
        ...values.map(
          (value, i) =>
            `Trial ${['Cedar', 'Oak', 'Alder'][i] ?? ''} | Sample Beach Co-Invest I | 2026-09-30 | ${value}`,
        ),
      ].join('\n');
    expect(
      amounts(
        read(holdings('USD 000', '18,500 | 22,000', '12,000,000 | 14,500', '9,000 | 9,400')),
        'cost',
      ),
    ).toEqual([
      '2: 18500000.00',
      '3: 12000000.00 (warning: "12,000,000" is read as it is written, 12,000,000.00. In thousands, as its column is, it would be 12,000,000,000.00, and the largest amount beside it is 18,500,000.00.)',
      '4: 9000000.00',
    ]);
  });
});

describe('an amount that is large and in the unit of its column', () => {
  it('stays in it', () => {
    // A large fund among small ones, and a large company.
    const funds = `
      Fund | Sponsor | Vintage | Fund size (USD m)
      Example Ridgeline Fund VI | Example Ridgeline | 2021 | 850
      Trial Northgate Buyout IV | Trial Northgate | 2022 | 1,200
      Demo Summit Mega Fund IX | Demo Summit | 2022 | 26,500
    `;
    const [, , large] = read(funds).rows;
    expect(Object.values(large?.values ?? {})).toContain('26500000000.00');
    const quarters = `
      Company | Quarter | Revenue (USD 000)
      Trial Cedar Holdings | 2026-06-30 | 18,500
      Trial Alder Foods | 2026-06-30 | 925,000
      Mock Larch Aerospace | 2026-06-30 | 41,250,000
    `;
    expect(read(quarters).rows.map(({ values }) => values.revenueLtm ?? values.revenue)).toEqual([
      '18500000.00',
      '925000000.00',
      '41250000000.00',
    ]);
  });

  it('is asked about where the whole column is written in full', () => {
    const all = read(
      flows(
        '2022-04-14 | Trial Cedar Holdings | Contribution | 18,500,000',
        '2022-11-03 | Trial Larkspur Software | Contribution | 12,000,000',
      ),
    );
    expect(sheetOf(all).needs.map(({ field }) => field)).toEqual(['scale']);
  });

  it('keeps the unit that it has in its own cell', () => {
    expect(
      amounts(
        read(flows(FIRST, SECOND, '2023-06-30 | Trial Cedar Holdings | Distribution | USD 0.9m')),
      ),
    ).toEqual(['3: 18500000.00', '4: 12000000.00', '5: 900000.00']);
  });
});

describe('amounts written with points between their thousands', () => {
  it('are as large as those written with commas, so that nothing is asked', () => {
    const list = (...written: string[]): string =>
      [
        'Date | Fund | Type | Amount',
        ...written.map(
          (one, i) => `2026-0${i + 1}-15 | Trial Northgate Buyout IV | Capital call | ${one}`,
        ),
      ].join('\n');
    const points = read(
      list('EUR 1.875.000', 'EUR 2.640.000', 'EUR 210.000', 'EUR 455.000', 'EUR 120.500'),
    );
    expect(sheetOf(points).needs).toEqual([]);
    expect(
      points.rows.map(({ values }) => `${values.currency ?? ''} ${values.amount ?? ''}`),
    ).toEqual([
      'EUR 1875000.00',
      'EUR 2640000.00',
      'EUR 210000.00',
      'EUR 455000.00',
      'EUR 120500.00',
    ]);
    // Where a point is a decimal mark, small amounts are still asked about.
    const small = read(list('EUR 18.750', 'EUR 26.400', 'EUR 2.100,5', 'EUR 4.550', 'EUR 120'));
    expect(sheetOf(small).needs.map(({ field }) => field)).toEqual(['scale']);
  });
});
