import { describe, expect, it } from 'vitest';
import { drawnSheet, readSheets, saidLines, sheetOf } from './fixtures.js';
import { readList } from './payment-fixtures.js';
import type { ListRead } from './payment-fixtures.js';

/*
 * The working of a return with its lines down and its days across (decision 0041, D51). Every
 * name and every figure here is made up.
 */

const TITLE = 'Returns, Sample Cove Co-Invest III ($m)';
const DAYS = 'Demo Quill Software | 30-Jun-23 | 14-Nov-25 | 30-Sep-26';

/** One investment: 7.5 paid in, 6.1 back in part, and what is left of it at the end of a quarter. */
const working = (
  [paid, back, value, sum]: readonly string[],
  { title = TITLE, days = DAYS } = {},
): ListRead =>
  readList(`
${title}

${days}
${paid ?? ''} | (7.5) | |
${back ?? ''} | | 6.1 |
${value ?? ''} | | | 5.6
${sum ?? ''} | (7.5) | 6.1 | 5.6
IRR 17.3%, MOIC 1.6x`);

const BOTH = [
  '2023-06-30 flowType contribution amount -7500000.00',
  '2025-11-14 flowType distribution amount 6100000.00',
];
/** What the investment is worth under the last day, as an entry of its own. */
const VALUE = 'asOf 2026-09-30 value 5600000.00';

describe('the lines a return is worked out from, with the exact days across', () => {
  it.each([
    [['Equity in', 'Proceeds', 'Fair value', 'Net']],
    [['Investment', 'Exit proceeds', 'NAV', 'Net cash flow']],
    [['Invested', 'Realised proceeds', 'Residual value', 'Total']],
    [['Equity invested', 'Sale proceeds', 'Carrying value', 'Net flows']],
    [['Capital in', 'Capital out', 'Remaining value', 'Net cash flows']],
    [['Contributions', 'Distributions', 'Unrealised value', 'Net cash flow']],
  ])('are the payments of the investment named over them: %j', (lines) => {
    const list = working(lines);
    expect(list.as).toBe('cash_flow');
    expect(list.rows).toEqual([...BOTH, VALUE]);
    expect(new Set(list.names)).toEqual(
      new Set(['Demo Quill Software / Sample Cove Co-Invest III']),
    );
    expect(list.asked).toEqual([]);
  });

  it('leave the value of today to an entry of its own', () => {
    const list = working(['Equity in', 'Proceeds', 'Fair value', 'Net']);
    expect(list.left).toEqual([
      '6: It gives a value at a date, which is no cash flow. "Sheet1, our value" reads it.',
      '7: It is worked out from other rows.',
      '8: It is a note, not a row.',
    ]);
    expect(list.warned).toBe('');
  });

  it('say nothing of a value where the investment is sold', () => {
    const list = readList(`
${TITLE}

Mock Wren Logistics | 04-Nov-21 | 19-Dec-25 | 07-Apr-26
Equity in | (8.0) | |
Proceeds | | 19.6 | 0.75
Fair value | | | -
Net | (8.0) | 19.6 | 0.75`);
    expect(list.rows).toHaveLength(3);
    expect(list.warned).toBe('');
  });

  it('are read for each of two blocks, and a result under one is no name', () => {
    const list = readList(`
Returns on deals with money back, Sample Cove Co-Invest III ($m)

Demo Quill Software | 30-Jun-23 | 14-Nov-25 | 30-Sep-26 | | Total
Equity in | (7.5) | | | | (7.5)
Proceeds | | 6.1 | | | 6.1
Fair value | | | 5.6 | | 5.6
Net | (7.5) | 6.1 | 5.6 | | 4.2
IRR 17.3%, MOIC 1.6x

Mock Wren Logistics | 04-Nov-21 | 19-Dec-25 | 07-Apr-26 | 30-Sep-26 | Total
Equity in | (8.0) | | | | (8.0)
Proceeds | | 19.6 | 0.75 | | 20.35
Fair value | | | | 0.0 | 0.0
Net | (8.0) | 19.6 | 0.75 | 0.0 | 12.35
IRR 25.3%, MOIC 2.5x`);
    expect(list.rows).toEqual([
      ...BOTH,
      VALUE,
      '2021-11-04 flowType contribution amount -8000000.00',
      '2025-12-19 flowType distribution amount 19600000.00',
      '2026-04-07 flowType distribution amount 750000.00',
    ]);
    expect(list.names).toEqual(
      [
        ...['Demo Quill Software', 'Demo Quill Software', 'Demo Quill Software'],
        ...['Mock Wren Logistics', 'Mock Wren Logistics', 'Mock Wren Logistics'],
      ].map((name) => `${name} / Sample Cove Co-Invest III`),
    );
  });

  it('ask for the investment where the words over them name none', () => {
    const list = working(['Equity in', 'Proceeds', 'Fair value', 'Net'], {
      days: 'Working | 30-Jun-23 | 14-Nov-25 | 30-Sep-26',
    });
    expect(list.rows).toEqual(BOTH);
    expect(list.asked).toEqual(['company']);
  });

  it('are read of a fund too, which the title names', () => {
    const list = working(['Contributions', 'Distributions', 'NAV', 'Net cash flow'], {
      title: 'Trial Marram Buyout Fund VI, our return ($m)',
      days: ' | 30-Jun-23 | 14-Nov-25 | 30-Sep-26',
    });
    expect(list.rows).toEqual(BOTH);
    expect(new Set(list.names)).toEqual(new Set(['Trial Marram Buyout Fund VI']));
  });
});

describe('what looks like them and is something else', () => {
  it('is left out where the words say the other way round', () => {
    const list = working(['Money in', 'Money out', 'Fair value', 'Net']);
    expect(list.as).toBeNull();
    expect(list.rows).toEqual([]);
  });

  it('is left out where the sum is not the one of the lines', () => {
    const list = readList(`
${TITLE}

${DAYS}
Equity in | (7.5) | |
Proceeds | | 6.1 |
Fair value | | | 5.6
Net | (9.0) | 7.4 | 5.6`);
    expect(list.rows).toEqual([]);
  });

  it('have a value at the end of more than one quarter, with nothing on the days of payments', () => {
    const read = readList(`
      Demo Quill Software in Sample Cove Co-Invest III (USD)

      | 2023-06-30 | 2025-11-14 | 2026-06-30 | 2026-09-30
      Contribution | 7500000 | | |
      Distribution | | 6100000 | |
      NAV | | | 5400000 | 5600000`);
    expect(read.rows).toEqual([
      '2023-06-30 flowType contribution amount 7500000.00',
      '2025-11-14 flowType distribution amount 6100000.00',
      'asOf 2026-06-30 value 5400000.00',
      'asOf 2026-09-30 value 5600000.00',
    ]);
    expect(read.asked).toEqual([]);
  });

  it('are those of each deal with its name beside them', () => {
    const read = readList(`
      Flows by deal (USD)

      Deal | Type | 2023-06-30 | 2025-11-14 | 2026-06-30 | 2026-09-30
      Demo Quill Software | Contribution | 7500000 | | |
      Demo Quill Software | Distribution | | 6100000 | |
      Demo Quill Software | NAV | | | 5400000 | 5600000
      Trial Larch Foods | Contribution | | 4500000 | |
      Trial Larch Foods | NAV | | | 4400000 | 4900000`);
    expect(read.rows).toHaveLength(7);
    expect(read.names.slice(3)).toEqual([
      'Demo Quill Software',
      'Trial Larch Foods',
      'Demo Quill Software',
      'Trial Larch Foods',
    ]);
    expect(read.asked).toEqual([]);
  });

  it('is an account where the value stands under every day', () => {
    const list = readList(`
Sample Cove Co-Invest III, account of Trial Marram Buyout Fund VI ($m)

 | 31-Mar-26 | 30-Jun-26 | 30-Sep-26
Contributions | 1.5 | | 2.0
Distributions | | 0.5 |
NAV | 11.2 | 11.9 | 14.1`);
    expect(list.as).toBe('statement');
  });

  it('are the sums of the quarters where every day ends one', () => {
    const list = readList(`
Sample Cove Co-Invest III, by quarter ($m)

 | 31-Mar-26 | 30-Jun-26 | 30-Sep-26
Contributions | (1.5) | |
Distributions | | | 0.5
Net | (1.5) | | 0.5`);
    expect(list.as).toBeNull();
    expect(list.warned).toContain('It adds cash flows up by period');
  });

  it('are planned where the days run past today', () => {
    const lines = `
${TITLE}

Demo Quill Software | 30-Jun-23 | 14-Nov-25 | 30-Jun-28
Equity in | (7.5) | |
Proceeds | | 6.1 | 12.0
Net | (7.5) | 6.1 | 12.0
`;
    const reading = readSheets(drawnSheet('Returns', lines), [], 'Returns.xlsx', '2026-12-23');
    expect(reading.rows).toEqual([]);
    expect(saidLines(sheetOf(reading)).join()).toContain('Its figures run past today');
  });

  it('are a cash forecast of a company where money goes in and out on every day', () => {
    const list = readList(`
Demo Quill Software, cash forecast ($m)

 | 02-Oct-26 | 09-Oct-26 | 16-Oct-26 | 23-Oct-26
Cash in | 1.2 | 1.1 | 1.3 | 1.0
Cash out | (0.9) | (1.4) | (0.8) | (1.1)
Net | 0.3 | (0.3) | 0.5 | (0.1)`);
    expect(list.rows).toEqual([]);
  });
});
