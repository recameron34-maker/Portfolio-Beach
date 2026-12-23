import { describe, expect, it } from 'vitest';
import { readList } from './payment-fixtures.js';

/*
 * A gain beside what was paid in and what came back makes no quarter of them: where they make the
 * whole value, or the multiple is theirs, they are totals to date.
 */

const AT = 'Sample Beach Co-Invest II at 30 September 2026';
const FUND = 'Sample Beach Fund II at 30 September 2026';

describe('totals since the start, with the gain beside them', () => {
  it.each([
    [
      'what was invested, what came back and the gain make the value',
      `${AT}
      Company | Invested | Distributions | Unrealised gain | Value
      Trial Foundry Group | 20400000 | 0 | 13400000 | 33800000
      Example Rail Parts | 28000000 | 2500000 | 35900000 | 61400000`,
      'holding',
      'paidIn 28000000.00 distributions 2500000.00 value 61400000.00 asOf 2026-09-30',
    ],
    [
      'the same in millions, each rounded',
      `${AT} ($m)
      Company | Paid in | Distributions | Gain | Value
      Trial Foundry Group | 20.4 | 0.0 | 13.5 | 33.8
      Example Rail Parts | 28.0 | 2.5 | 35.9 | 61.4`,
      'holding',
      'paidIn 28000000.00 distributions 2500000.00 value 61400000.00 asOf 2026-09-30',
    ],
    [
      'the cost of what is left and its gain, as a schedule of investments has it',
      `${AT}
      Company | Cost | Distributions | Unrealised gain | Fair value
      Trial Foundry Group | 20400000 | 0 | 13400000 | 33800000
      Example Rail Parts | 26500000 | 2500000 | 34900000 | 61400000`,
      'holding',
      'cost 26500000.00 distributions 2500000.00 value 61400000.00 asOf 2026-09-30',
    ],
    [
      'a multiple of what was invested, where one was sold in part',
      `${AT}
      Company | Invested | Distributions | Unrealised gain | Value | MOIC
      Trial Foundry Group | 20400000 | 1000000 | 12400000 | 33800000 | 1.71x
      Example Rail Parts | 28000000 | 2500000 | 34900000 | 61400000 | 2.28x`,
      'holding',
      'paidIn 28000000.00 distributions 2500000.00 value 61400000.00 statedMultiple 2.28 asOf 2026-09-30',
    ],
    [
      'the commitments of a fund of funds',
      `${FUND}
      Fund | Commitment | Contributions | Distributions | Gain | NAV
      Example Growth Partners IV | 25000000 | 21350000 | 4000000 | 6650000 | 24000000
      Trial Summit Buyout V | 20000000 | 12200000 | 500000 | 2300000 | 14000000`,
      'commitment',
      'committed 20000000.00 paidIn 12200000.00 distributions 500000.00 value 14000000.00 asOf 2026-09-30',
    ],
    [
      'funds without their commitment, and a multiple',
      `${FUND}
      Fund | Contributions | Distributions | Net gain | NAV | TVPI
      Example Growth Partners IV | 21350000 | 4000000 | 6550000 | 24000000 | 1.31x
      Trial Summit Buyout V | 12200000 | 0 | 1700000 | 14000000 | 1.15x`,
      'statement',
      'paidIn 12200000.00 distributions 0.00 value 14000000.00 statedMultiple 1.15 asOf 2026-09-30',
    ],
    [
      'one investment, to the dollar',
      `${AT}
      Company | Paid in | Distributions | Gain | Value
      Trial Foundry Group | 20413250 | 150000 | 13536750 | 33800000`,
      'holding',
      'paidIn 20413250.00 distributions 150000.00 value 33800000.00 asOf 2026-09-30',
    ],
  ])('%s', (_, lines, kind, last) => {
    const read = readList(lines);
    expect(read.as).toBe(kind);
    expect(read.rows.at(-1)).toBe(last);
    expect(read.asked).toEqual([]);
  });

  it('says why the fees since the start are not read', () => {
    const read = readList(
      `${FUND}, inception to date
      Fund | Contributions | Distributions | Management fees | Net gain | NAV
      Example Growth Partners IV | 21350000 | 4000000 | 1200000 | 7850000 | 24000000
      Trial Summit Buyout V | 12200000 | 0 | 800000 | 2600000 | 14000000`,
    );
    expect(read.rows[0]).toBe(
      'paidIn 21350000.00 distributions 4000000.00 value 24000000.00 asOf 2026-09-30',
    );
    expect(read.said).toContain(
      'Column D, "Management fees", is not read: it gives the fees since the start, and a statement keeps the ones of its period.',
    );
  });
});

describe('a statement of a period stays one', () => {
  it.each([
    [
      'without its opening balance',
      `Fund | As of | Contributions | Distributions | Net gain | NAV
      Example Growth Partners IV | 2026-09-30 | 1540000 | 0 | 90000 | 24000000
      Trial Summit Buyout V | 2026-09-30 | 1000000 | 0 | 80000 | 14000000`,
    ],
    [
      'with a multiple since the start beside it',
      `Fund | As of | Contributions | Distributions | Net gain | NAV | TVPI
      Example Growth Partners IV | 2026-09-30 | 1540000 | 0 | 90000 | 24000000 | 1.31x
      Trial Summit Buyout V | 2026-09-30 | 1000000 | 0 | 80000 | 14000000 | 1.15x`,
    ],
    [
      'with an account that is new among the others',
      `Fund | As of | Contributions | Distributions | Net gain | NAV
      Example Growth Partners IV | 2026-09-30 | 1540000 | 0 | 90000 | 24000000
      Trial Summit Buyout V | 2026-09-30 | 1000000 | 0 | 80000 | 14000000
      Trial Harbour Growth I | 2026-09-30 | 3000000 | 0 | -50000 | 2950000`,
    ],
    [
      'with an opening balance of nought',
      `Fund | As of | Opening balance | Contributions | Distributions | Net gain | Closing balance
      Trial Harbour Growth I | 2026-09-30 | 0 | 1540000 | 0 | -50000 | 1490000`,
    ],
  ])('%s', (_, lines) => {
    const read = readList(lines);
    expect(read.as).toBe('statement');
    expect(read.rows[0]).toContain('contributionsInPeriod 1540000.00 distributionsInPeriod 0.00');
    expect(read.rows[0]).toContain('gainInPeriod');
  });
});
