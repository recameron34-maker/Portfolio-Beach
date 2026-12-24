import { describe, expect, it } from 'vitest';
import { codesOf, drawnSheet, readSheets, rowLines, sheetOf } from './fixtures.js';

/*
 * What each of our vehicles has in one investment (decision 0041, D51). The allocation of a deal has
 * a line for each vehicle and what it commits, and the title says of what. Such a table looks like
 * what a client promised to our vehicles, and the company was offered for the client.
 */

const read = (lines: string, name = 'Sheet1', file = 'Book.xlsx'): ReturnType<typeof readSheets> =>
  readSheets([drawnSheet(name, lines)], [], file);
/** The rows without what they all have. */
const rowsOf = (reading: ReturnType<typeof readSheets>): string[] =>
  rowLines(reading).map((line) => line.replace(', currency USD', ''));

describe('a table with a line for each of our vehicles', () => {
  it('is what they hold of the company its title names', () => {
    const allocation = read(
      `
      Allocation of the Trial Birch co-investment
      Vehicle                    | Commitment ($) | %      | Signed
      Sample Beach Co-Invest II  | 35,000,000     | 58.3%  | Y
      Sample Beach Co-Invest III | 15,000,000     | 25.0%  | Y
      Demo Pension SMA           | 10,000,000     | 16.7%  | Y
      Total                      | 60,000,000     | 100.0% |
      `,
      'Allocation',
      'Trial Birch closing book.xlsx',
    );
    expect(sheetOf(allocation)).toMatchObject({ use: true, kind: 'holding' });
    expect(sheetOf(allocation).needs.map(({ field }) => field)).toEqual(['asOf']);
    expect(rowsOf(allocation)).toEqual([
      '3 holding: vehicle Sample Beach Co-Invest II A3, committed 35000000.00 B3, company Trial Birch',
      '4 holding: vehicle Sample Beach Co-Invest III A4, committed 15000000.00 B4, company Trial Birch',
      '5 holding: vehicle Demo Pension SMA A5, committed 10000000.00 B5, company Trial Birch',
    ]);
    const paid = read(`
      Trial Cedar Holdings
      As of 2026-09-30
      Vehicle                   | Commitment | Funded     | Unfunded
      Sample Beach Co-Invest I  | 9,250,000  | 8,250,000  | 1,000,000
      Sample Beach Co-Invest II | 3,250,000  | 3,000,000  | 250,000
    `);
    expect(codesOf(paid)).not.toContain('error');
    expect(rowsOf(paid)).toEqual([
      '4 holding: vehicle Sample Beach Co-Invest I A4, committed 9250000.00 B4, paidIn 8250000.00 C4, unfunded 1000000.00 D4, asOf 2026-09-30, company Trial Cedar Holdings',
      '5 holding: vehicle Sample Beach Co-Invest II A5, committed 3250000.00 B5, paidIn 3000000.00 C5, unfunded 250000.00 D5, asOf 2026-09-30, company Trial Cedar Holdings',
    ]);
  });

  it('is what they promised to the fund its title names', () => {
    const reading = read(`
      Example Ridgeline Fund VI: our commitments, USD
      Vehicle                        | Commitment | Commitment date
      Sample Harbor Fund of Funds IV | 9,250,000  | 2023-06-12
      Demo Lakeshore SMA             | 3,250,000  | 2023-09-04
    `);
    expect(sheetOf(reading)).toMatchObject({ use: true, kind: 'commitment', needs: [] });
    expect(rowsOf(reading)).toEqual([
      '3 commitment: vehicle Sample Harbor Fund of Funds IV A3, committed 9250000.00 B3, commitmentDate 2023-06-12 C3, fund Example Ridgeline Fund VI',
      '4 commitment: vehicle Demo Lakeshore SMA A4, committed 3250000.00 B4, commitmentDate 2023-09-04 C4, fund Example Ridgeline Fund VI',
    ]);
  });

  it.each([
    ['a client stands in the title', 'Sample Teachers Pension Plan: commitments, USD'],
    ['the title names nobody', 'Commitments of our clients by vehicle, USD'],
    ['the title names one of our own vehicles', 'Sample Beach Program II: commitments, USD'],
    ['the title names a firm', 'Example Harbor Capital: commitments by vehicle, USD'],
  ])('stays what a client promised where %s', (_, title) => {
    const reading = read(`
      ${title}
      Vehicle                        | Commitment | Commitment date
      Sample Harbor Fund of Funds IV | 9,250,000  | 2023-06-12
      Demo Lakeshore SMA             | 3,250,000  | 2023-09-04
    `);
    expect(sheetOf(reading).kind ?? 'client_commitment').toBe('client_commitment');
  });

  it('stays what a client promised where a column names the clients', () => {
    const reading = read(`
      Trial Cedar Holdings: commitments, USD
      Client                       | Vehicle                        | Commitment | Commitment date
      Sample Teachers Pension Plan | Sample Harbor Fund of Funds IV | 9,250,000  | 2023-06-12
      Demo University Endowment    | Sample Harbor Fund of Funds IV | 3,250,000  | 2023-09-04
    `);
    expect(sheetOf(reading).kind).toBe('client_commitment');
  });
});

describe('payments with a line for each of our vehicles', () => {
  /** On ordinary days, on the ends of quarters, and all of them on one day. */
  const DAYS = [
    ['2026-02-13', '2026-02-13', '2026-06-15'],
    ['2023-06-30', '2023-06-30', '2024-06-28'],
    ['2026-02-13', '2026-02-13'],
  ];
  const under = (title: string, days: readonly string[]): string =>
    ['', title, 'Date | Vehicle | Amount']
      .concat(
        days.map(
          (day, i) =>
            `${day} | Sample Beach Co-Invest ${i === 0 ? 'I' : 'II'} | ${String(9 - i)}25,000`,
        ),
        '',
      )
      .join('\n');

  it.each([
    [
      'Trial Cedar Holdings: distributions by vehicle, USD',
      'company Trial Cedar Holdings, flowType flow_type.distribution',
    ],
    [
      'Trial Cedar Holdings: capital calls, USD',
      'company Trial Cedar Holdings, flowType flow_type.contribution',
    ],
    [
      'Example Ridgeline Fund VI: capital calls, USD',
      'fund Example Ridgeline Fund VI, flowType flow_type.contribution',
    ],
  ])('are those of what the title names: %s', (title, ends) => {
    for (const days of DAYS) {
      const reading = read(under(title, days));
      expect(sheetOf(reading), days.join()).toMatchObject({
        use: true,
        kind: 'cash_flow',
        needs: [],
      });
      expect(rowsOf(reading), days.join()).toEqual(
        days.map(
          (day, i) =>
            `${i + 3} cash_flow: date ${day} A${i + 3}, vehicle Sample Beach Co-Invest ${i === 0 ? 'I' : 'II'} B${i + 3}, amount ${String(9 - i)}25000.00 C${i + 3}, ${ends}`,
        ),
      );
    }
  });

  it('are asked for the company where only the file is called after it', () => {
    for (const days of DAYS) {
      const [grid, file] = [drawnSheet('Calls', under('', days)), 'Trial Cedar Holdings.xlsx'];
      const reading = readSheets([grid], [], file);
      expect(sheetOf(reading), days.join()).toMatchObject({ use: true, kind: 'cash_flow' });
      expect(
        sheetOf(reading).needs.map(({ field, reason }) => `${field}: ${reason}`),
        days.join(),
      ).toEqual([expect.stringMatching(/^company: .*"Trial Cedar Holdings": is that it\?$/)]);
      const answered = readSheets(
        [grid],
        [{ sheet: 'Calls', use: true, fixed: { company: 'Trial Cedar Holdings' } }],
        file,
      );
      expect(rowsOf(answered)[0], days.join()).toContain(
        'flowType flow_type.contribution, company Trial Cedar Holdings',
      );
    }
  });

  it('ask which way they went where only the company is named', () => {
    for (const days of DAYS) {
      const reading = read(under('Trial Cedar Holdings, USD', days));
      expect(sheetOf(reading).kind, days.join()).toBe('cash_flow');
      expect(
        sheetOf(reading).needs.map(({ field }) => field),
        days.join(),
      ).toEqual(['flowType']);
    }
  });

  it('are none where the words over them call the amounts commitments', () => {
    for (const days of DAYS.slice(1)) {
      const reading = read(under('Example Ridgeline Fund VI: commitments, USD', days));
      expect(sheetOf(reading).kind, days.join()).toBe('commitment');
    }
  });

  it('are left out where nothing names an investment', () => {
    for (const days of DAYS.slice(1)) {
      const reading = read(under('Capital calls of our vehicles, USD', days));
      expect(sheetOf(reading).use, days.join()).toBe(false);
      expect(rowsOf(reading), days.join()).toEqual([]);
    }
  });
});
