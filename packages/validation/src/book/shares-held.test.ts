import { describe, expect, it } from 'vitest';
import { drawnSheet, readSheets, sheetOf } from './fixtures.js';
import type { BookFileReading } from './reading.js';

/* Values day by day beside payments that are called values (decision 0041, D51). Every name is made up. */

const read = (lines: string): BookFileReading => readSheets([drawnSheet('Daily', lines)]);
const kindOf = (lines: string): unknown => {
  const { kind, use } = sheetOf(read(lines), 'Daily');
  return use ? kind : null;
};

describe('listed shares with how many are held', () => {
  it('are values of each day', () => {
    const lines = `
Trial Juniper Robotics: our listed shares, Sample Beach Co-Invest II
Date | Share price ($) | Shares held | Value ($m)
2026-10-26 | 13.90 | 1250000 | 17.4
2026-10-27 | 14.05 | 1250000 | 17.6
2026-10-30 | 14.20 | 1250000 | 17.8
`;
    expect(kindOf(lines)).toBe('mark');
    const { rows } = read(lines);
    expect(rows.map(({ values: { asOf, value, company } }) => [asOf, value, company])).toEqual([
      ['2026-10-26', '17400000.00', 'Trial Juniper Robotics'],
      ['2026-10-27', '17600000.00', 'Trial Juniper Robotics'],
      ['2026-10-30', '17800000.00', 'Trial Juniper Robotics'],
    ]);
  });

  it.each([
    [
      'shares sold',
      `
Trial Juniper Robotics, shares sold by Sample Beach Co-Invest II
Date | Shares | Price ($) | Value ($)
2026-10-26 | 12500 | 13.90 | 173750
2026-10-27 | 10000 | 14.05 | 140500
2026-10-30 | 20000 | 14.20 | 284000
`,
    ],
    [
      'amounts on any day with nothing said of them',
      `
Trial Juniper Robotics, Sample Beach Co-Invest II, $m
Date | Value
2026-02-14 | 7.4
2026-05-20 | 2.6
2026-08-11 | 1.8
`,
    ],
  ])('are not taken for values where nothing says so: %s', (_, lines) => {
    expect(kindOf(lines)).toBeNull();
  });
});

describe('a value date', () => {
  it('is the day of a payment where a column says which payment each line is', () => {
    const lines = `
Trial Juniper Robotics, Sample Beach Co-Invest II
Value date | Description | Value ($)
2026-02-14 | Capital call | 173750
2026-05-20 | Distribution | 140500
2026-08-11 | Capital call | 284000
`;
    expect(kindOf(lines)).toBe('cash_flow');
    const { rows } = read(lines);
    expect(rows.map(({ values: { date, flowType, amount } }) => [date, flowType, amount])).toEqual([
      ['2026-02-14', 'flow_type.contribution', '173750.00'],
      ['2026-05-20', 'flow_type.distribution', '140500.00'],
      ['2026-08-11', 'flow_type.contribution', '284000.00'],
    ]);
  });

  it('is the day of a value beside a note, and where nothing else is said', () => {
    for (const [heading, first, second] of [
      ['Note', 'Audited', 'Marked by the manager'],
      ['Comment', '', 'Preliminary'],
    ])
      expect(
        kindOf(`
Trial Juniper Robotics, Sample Beach Co-Invest II ($m)
Value date | ${heading} | Value
2026-06-30 | ${first} | 17.6
2026-09-30 | ${second} | 17.8
`),
      ).toBe('mark');
  });
});
