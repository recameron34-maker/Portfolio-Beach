import { describe, expect, it } from 'vitest';
import { drawnSheet, readSheets, rowLines, saidLines, sheetOf } from './fixtures.js';

/*
 * Figures beside a label over a table are of all its rows together. "Net IRR 14.2%" over a list
 * of holdings was written on each of them as its own return.
 */

const HOLDINGS = `
Company | Vehicle | Cost | Fair value
Trial Cedar Holdings | Sample Beach Co-Invest I | 25,000,000 | 41,500,000
Trial Harbor, Inc. | Sample Beach Co-Invest I | 10,000,000 | 9,000,000`;
const ACCOUNTS = `
USD | 2026-03-31 | 2026-06-30 | 2026-09-30
LTM revenue | 180,000,000 | 188,000,000 | 201,000,000
LTM EBITDA | 31,000,000 | 33,000,000 | 36,500,000`;

const said = (lines: string): string[] =>
  saidLines(sheetOf(readSheets(drawnSheet('Sheet1', lines)))).filter((line) =>
    line.includes('over the table'),
  );

describe('figures over a list', () => {
  it('are on no row of it', () => {
    const reading = readSheets(
      drawnSheet(
        'Sheet1',
        `
As of | 2026-09-30 | |
Net IRR | 14.2% | |
Net MOIC | 1.6x | |
${HOLDINGS}
`,
      ),
    );
    expect(rowLines(reading)).toEqual([
      '6 holding: company Trial Cedar Holdings A6, vehicle Sample Beach Co-Invest I B6, cost 25000000.00 C6, value 41500000.00 D6, asOf 2026-09-30, currency USD',
      '7 holding: company Trial Harbor, Inc. A7, vehicle Sample Beach Co-Invest I B7, cost 10000000.00 C7, value 9000000.00 D7, asOf 2026-09-30, currency USD',
    ]);
  });

  it('are said to be of all its rows together', () => {
    expect(
      said(`
As of | 2026-09-30 | |
Net IRR | 14.2% | |
${HOLDINGS}
`),
    ).toEqual([
      'note B2: "Net IRR" over the table is not read: it is a figure of all its rows together.',
    ]);
    expect(
      said(`
Portfolio summary, September 30, 2026 | | |
Invested capital | 250,000,000 | |
Fair value | 310,000,000 | |
Net IRR | 14.2% | |
${HOLDINGS}
`),
    ).toEqual([
      'note B2: "Invested capital", "Fair value" and 1 more over the table are not read: they are figures of all its rows together.',
    ]);
  });
});

describe('figures over the accounts of a company', () => {
  it('are said to need a name when they are too few for a page', () => {
    expect(
      said(`
Trial Cedar Holdings | | |
Fair value | 41,500,000 | |
${ACCOUNTS}
`),
    ).toEqual([
      'warning B2: "Fair value" over the table is not read: these rows are the accounts of a company, which keep no cost and no value. Put it on a sheet with the name of the company, the day and what was paid.',
    ]);
  });

  it('are an investment in it when the accounts have their name from the same title', () => {
    const reading = readSheets(
      drawnSheet(
        'Sheet1',
        `
Trial Cedar | | |
Vehicle | Sample Beach Co-Invest I | |
Invested capital | 25,000,000 | |
Fair value | 41,500,000 | |
As of | 2026-09-30 | |
${ACCOUNTS}
`,
      ),
    );
    expect(rowLines(reading).slice(0, 1)).toEqual([
      '2 holding: vehicle Sample Beach Co-Invest I B2, paidIn 25000000.00 B3, value 41500000.00 B4, asOf 2026-09-30 B5, company Trial Cedar, currency USD',
    ]);
    expect(reading.rows.slice(1).map(({ values }) => values.company)).toEqual([
      'Trial Cedar',
      'Trial Cedar',
      'Trial Cedar',
    ]);
    expect(reading.sheets.flatMap((sheet) => saidLines(sheet)).join('\n')).not.toContain(
      'over the table',
    );
  });
});
