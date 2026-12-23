import { describe, expect, it } from 'vitest';
import { drawnSheet, readSheets, sheetOf } from './fixtures.js';
import type { BookFileReading } from './reading.js';

/* What a row that is left out says, so that the sums of its sheet are said with it and without. */

const leftOut = (reading: BookFileReading, name?: string): string[] =>
  sheetOf(reading, name).skipped.flatMap(({ row, says }) =>
    (says ?? []).map(
      (values) =>
        `${row}: ${Object.entries(values)
          .map(([key, value]) => `${key} ${value ?? 'none'}`)
          .join(', ')}`,
    ),
  );

const HOLDINGS = `
  Company                 | Vehicle                | Investment date | Cost       | Paid in | Value      | As of      | Currency
  Example Cedar Holdings  | Sample Beach Co-Invest I | 2021-03-15    | 12,000,000 | 12.5m   | 15,000,000 | 2026-09-30 | USD
  Example Birch Group     | Sample Beach Co-Invest I | 2022-06-30    | 8,000,000  | 8.1m    | 9,250,000  | 2026-09-30 | EUR
  Example Maple Partners  | Sample Beach Co-Invest I | 2023-01-31    | 5,000,000  | 5m      | 5,500,000  | 2026-09-30 | USD
`;

describe('a row that is left out', () => {
  it('keeps its amounts, whose they are, its currency, its day and its vehicle', () => {
    const reading = readSheets(drawnSheet('Holdings', HOLDINGS), [
      { sheet: 'Holdings', use: true, leaveOut: [3] },
    ]);
    expect(leftOut(reading)).toEqual([
      '3: company Example Birch Group, vehicle Sample Beach Co-Invest I, cost 8000000.00, paidIn 8100000.00, value 9250000.00, asOf 2026-09-30, currency EUR',
    ]);
    expect(reading.rows.map(({ row }) => row)).toEqual([2, 4]);
  });

  it('says nothing more of a row that is a total, a title, a note or a heading', () => {
    const reading = readSheets(
      drawnSheet(
        'Holdings',
        `
        Sample portfolio
        Company                | Vehicle                  | Cost       | Value      | As of      | Currency
        Example Cedar Holdings | Sample Beach Co-Invest I | 12,000,000 | 15,000,000 | 2026-09-30 | USD
        Example Birch Group    | Sample Beach Co-Invest I | 8,000,000  | 9,250,000  | 2026-09-30 | USD
        Total                  |                          | 20,000,000 | 24,250,000 |            |
        Note: all figures as given by the sponsors
        `,
      ),
      [{ sheet: 'Holdings', use: true, leaveOut: [5] }],
    );
    expect(sheetOf(reading).skipped.map(({ row }) => row)).toEqual([1, 5, 6]);
    expect(leftOut(reading)).toEqual([]);
  });

  it('is a record when its status or what it lists keeps it out', () => {
    const reading = readSheets(
      drawnSheet(
        'Holdings',
        `
        Company                | Vehicle                  | Cost       | Value      | As of      | Currency | Status
        Example Cedar Holdings | Sample Beach Co-Invest I | 12,000,000 | 15,000,000 | 2026-09-30 | USD      | Final
        Example Birch Group    | Sample Beach Co-Invest I | 8,000,000  | 9,250,000  | 2026-09-30 | USD      | Superseded
        Cash                   | Sample Beach Co-Invest I | 700,000    | 700,000    | 2026-09-30 | USD      | Final
        `,
      ),
    );
    expect(leftOut(reading)).toEqual([
      '3: company Example Birch Group, vehicle Sample Beach Co-Invest I, cost 8000000.00, value 9250000.00, asOf 2026-09-30, currency USD',
      '4: company Cash, vehicle Sample Beach Co-Invest I, cost 700000.00, value 700000.00, asOf 2026-09-30, currency USD',
    ]);
  });

  it('takes the vehicle over its group and the currency and the day of the sheet', () => {
    const reading = readSheets(
      drawnSheet(
        'Holdings',
        `
        Schedule of investments as of 30 September 2026, EUR in thousands
        Company                | Cost   | Fair value
        Sample Beach Co-Invest I
        Example Cedar Holdings | 12,000 | 15,000
        Example Birch Group    | 8,000  | 9,250
        Sample Beach Co-Invest II
        Example Maple Partners | 5,000  | 5,500
        Example Willow Group   | 1,000  | 1,100
        `,
      ),
      [{ sheet: 'Holdings', use: true, leaveOut: [5, 8] }],
    );
    expect(leftOut(reading)).toEqual([
      '5: company Example Birch Group, cost 8000000.00, value 9250000.00, vehicle Sample Beach Co-Invest I, asOf 2026-09-30, currency EUR',
      '8: company Example Willow Group, cost 1000000.00, value 1100000.00, vehicle Sample Beach Co-Invest II, asOf 2026-09-30, currency EUR',
    ]);
  });

  it('gives one line for each date of a sheet over time', () => {
    const reading = readSheets(
      drawnSheet(
        'NAV',
        `
        NAV in USD             | 2026-03-31 | 2026-06-30 | 2026-09-30
        Example Cedar Holdings | 14,000,000 | 14,500,000 | 15,000,000
        Example Birch Group    | 9,000,000  |            | 9,250,000
        `,
      ),
      [{ sheet: 'NAV', use: true, leaveOut: [3] }],
    );
    expect(leftOut(reading)).toEqual([
      '3: company Example Birch Group, value 9000000.00, asOf 2026-03-31, currency USD',
      '3: company Example Birch Group, value 9250000.00, asOf 2026-09-30, currency USD',
    ]);
  });

  it('asks and says nothing for it', () => {
    const lines = `
      Company                | Vehicle                  | Deal type  | Cost       | Value      | As of      | Currency
      Example Cedar Holdings | Sample Beach Co-Invest I |            | 12,000,000 | 15,000,000 | 2026-09-30 | USD
      Example Birch Group    | Sample Beach Co-Invest I | Odd sort   | about 8    | 9,250,000  | 3/4/2026   | USD
    `;
    const without = readSheets(
      drawnSheet('Holdings', lines.split('\n').toSpliced(3, 1).join('\n')),
    );
    const reading = readSheets(drawnSheet('Holdings', lines), [
      { sheet: 'Holdings', use: true, leaveOut: [3] },
    ]);
    expect(sheetOf(reading).needs).toEqual(sheetOf(without).needs);
    expect(sheetOf(reading).findings).toEqual(sheetOf(without).findings);
    expect(leftOut(reading)).toHaveLength(1);
  });

  it('still names what stands under it, and takes the name over it', () => {
    const lines = `
      Vehicle                   | Company                | Cost       | Value      | As of      | Currency
      Sample Beach Co-Invest I  | Example Cedar Holdings | 12,000,000 | 15,000,000 | 2026-09-30 | USD
                                | Example Birch Group    | 8,000,000  | 9,250,000  | 2026-09-30 | USD
      Sample Beach Co-Invest II | Example Maple Partners | 5,000,000  | 5,500,000  | 2026-09-30 | USD
                                | Example Willow Group   | 1,000,000  | 1,100,000  | 2026-09-30 | USD
                                | Cash                   | 300,000    | 300,000    | 2026-09-30 | USD
    `;
    const reading = readSheets(drawnSheet('Holdings', lines), [
      { sheet: 'Holdings', use: true, leaveOut: [3, 4] },
    ]);
    expect(reading.rows.map(({ row, values }) => `${row} ${values.vehicle ?? 'none'}`)).toEqual([
      '2 Sample Beach Co-Invest I',
      '5 Sample Beach Co-Invest II',
    ]);
    expect(leftOut(reading).map((line) => line.split(',')[0])).toEqual([
      '3: vehicle Sample Beach Co-Invest I',
      '4: vehicle Sample Beach Co-Invest II',
      '6: vehicle Sample Beach Co-Invest II',
    ]);
  });

  it.each([
    ['Cash', []],
    ['Example Willow Group', [5]],
  ])('ends the sector over it where it names the next vehicle: %s', (company, leaveOut) => {
    const lines = `
      Vehicle                   | Sector     | Company                | Cost       | Value      | As of      | Currency
      Sample Beach Co-Invest I  | Healthcare | Example Cedar Holdings | 12,000,000 | 15,000,000 | 2026-09-30 | USD
                                |            | Example Birch Group    | 8,000,000  | 9,250,000  | 2026-09-30 | USD
                                | Software   | Example Maple Partners | 5,000,000  | 5,500,000  | 2026-09-30 | USD
      Sample Beach Co-Invest II |            | ${company}             | 1,000,000  | 1,100,000  | 2026-09-30 | USD
                                |            | Example Aspen Group    | 2,000,000  | 2,200,000  | 2026-09-30 | USD
                                | Healthcare | Example Linden Group   | 3,000,000  | 3,300,000  | 2026-09-30 | USD
    `;
    const reading = readSheets(drawnSheet('Holdings', lines), [
      { sheet: 'Holdings', use: true, leaveOut },
    ]);
    expect(
      reading.rows.map(({ row, values }) =>
        [String(row), values.vehicle ?? 'none', values.sector ?? 'none'].join(' | '),
      ),
    ).toEqual([
      '2 | Sample Beach Co-Invest I | sector.healthcare',
      '3 | Sample Beach Co-Invest I | sector.healthcare',
      '4 | Sample Beach Co-Invest I | sector.software',
      '6 | Sample Beach Co-Invest II | none',
      '7 | Sample Beach Co-Invest II | sector.healthcare',
    ]);
  });

  it('is a cash flow with its type, and the value at the end of a ledger is left out with its amount', () => {
    const reading = readSheets(
      drawnSheet(
        'Cash flows',
        `
        Company                | Vehicle                  | Date       | Type         | Amount     | Currency
        Example Cedar Holdings | Sample Beach Co-Invest I | 2021-03-15 | Contribution | 12,000,000 | USD
        Example Cedar Holdings | Sample Beach Co-Invest I | 2024-05-02 | Distribution | 3,000,000  | USD
        Example Cedar Holdings | Sample Beach Co-Invest I | 2026-09-30 | NAV          | 15,000,000 | USD
        `,
      ),
      [{ sheet: 'Cash flows', use: true, leaveOut: [3] }],
    );
    expect(leftOut(reading)).toEqual([
      '3: company Example Cedar Holdings, vehicle Sample Beach Co-Invest I, date 2024-05-02, flowType flow_type.distribution, amount 3000000.00, currency USD',
      '4: company Example Cedar Holdings, vehicle Sample Beach Co-Invest I, date 2026-09-30, amount 15000000.00, currency USD',
    ]);
  });
});
