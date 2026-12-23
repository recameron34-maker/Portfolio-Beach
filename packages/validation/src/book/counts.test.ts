import { describe, expect, it } from 'vitest';
import { columnLines, drawnSheet, readSheets, rowLines, saidLines, sheetOf } from './fixtures.js';

/* "Number of deals" says how many there are. It was taken for the number of one of them. */

describe('how many investments there are', () => {
  it('makes no value of a line that adds up several, by vintage', () => {
    const reading = readSheets(
      drawnSheet(
        'Returns by vintage',
        `
Vintage | Number of deals | Invested | Realized proceeds | Unrealized value | Gross MOIC
2019 | 6 | 85,000,000 | 40,000,000 | 95,000,000 | 1.59x
2020 | 4 | 60,000,000 | 12,000,000 | 78,000,000 | 1.50x
2021 | 9 | 140,000,000 | 5,000,000 | 171,000,000 | 1.26x
Total | 19 | 285,000,000 | 57,000,000 | 344,000,000 | 1.41x
`,
      ),
    );
    expect(rowLines(reading)).toEqual([]);
    expect(saidLines(sheetOf(reading))).toContain(
      'note: It adds the figures up by vintage, without a line for each investment, so there is nothing to record from it.',
    );
  });

  it.each(['Number of investments', '# of deals', 'No. of portfolio companies', '# Companies'])(
    'leaves "%s" out beside each vehicle',
    (heading) => {
      const reading = readSheets(
        drawnSheet(
          'Vehicles',
          `
Vehicle | Vehicle type | Vintage | ${heading}
Sample Beach Co-Invest I | Co-invest fund | 2020 | 12
Sample Beach Fund II, L.P. | Fund of funds | 2018 | 9
`,
        ),
      );
      expect(sheetOf(reading).kind).toBe('vehicle');
      expect(columnLines(sheetOf(reading))[3]).toBe(`D ${heading}: none`);
      expect(rowLines(reading)).toHaveLength(2);
    },
  );

  it.each(['Investment number', 'Deal no.', 'Investment #'])(
    'takes "%s" for the number of each',
    (heading) => {
      const reading = readSheets(
        drawnSheet(
          'Holdings',
          `
${heading} | Company | Cost | Fair value | As of
SB-001 | Trial Cedar Holdings | 25,000,000 | 41,500,000 | 2026-09-30
SB-002 | Trial Harbor, Inc. | 10,000,000 | 9,000,000 | 2026-09-30
`,
        ),
      );
      expect(columnLines(sheetOf(reading))[0]).toBe(`A ${heading}: investmentNumber`);
    },
  );
});
