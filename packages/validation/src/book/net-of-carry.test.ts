import { describe, expect, it } from 'vitest';
import { drawnSheet, readSheets, saidLines, sheetOf } from './fixtures.js';

/* An account whose gain stands before the sponsor's share of it. Every name is made up. */

const read = (lines: string): { gains: string[]; said: string[] } => {
  const reading = readSheets([drawnSheet('Account', `\n${lines.trim()}\n`)]);
  return {
    gains: reading.rows.map(({ values }) => values.gainInPeriod ?? 'none'),
    said: saidLines(sheetOf(reading)).filter((line) =>
      /counted with the gain|share of the gains/.test(line),
    ),
  };
};

const listed = (gain: string, carry: string, closing: readonly string[]): string => `
Sample Beach Fund of Funds I, quarter ended 30 June 2026, USD
Fund | Opening balance | Contributions | Distributions | Fees | ${gain} | Carried interest | Closing balance
Example Growth Partners III | 1,000,000 | 100,000 | 50,000 | 10,000 | 200,000 | ${carry} | ${closing[0] ?? ''}
Trial Harbor Partners V | 2,000,000 | 0 | 50,000 | 10,000 | 100,000 | ${carry} | ${closing[1] ?? ''}`;

describe('the share of the sponsor', () => {
  it('is taken off the gain where the account comes to its closing only so', () => {
    const { gains, said } = read(`
Example Growth Partners III, L.P.
Capital account statement for the period ended 30-Sep-26
Investor: Sample Beach Fund of Funds I
(In US dollars)
 | QTD
Beginning net asset value | 16,950,000
Contributions | 800,000
Distributions | (250,000)
Management fees, net of offsets | (87,500)
Partnership expenses | (12,500)
Realized gain (loss) | 60,000
Change in unrealized gain (loss) | 440,000
Accrued incentive allocation | (100,000)
Ending net asset value | 17,800,000`);
    expect(gains).toEqual(['400000.00']);
    expect(said).toEqual([
      'note A13: Row 13 ("Accrued incentive allocation") is counted with the gain: the account comes to its closing balance only so.',
    ]);
  });

  it.each(['20,000', '(20,000)'])('also in a list, written %s', (carry) => {
    expect(read(listed('Gain', carry, ['1,220,000', '2,020,000'])).gains).toEqual([
      '180000.00',
      '80000.00',
    ]);
  });
});

describe('a gain that is net already stays', () => {
  it('where the closing balance is reached without the share', () => {
    const { gains, said } = read(listed('Net gain', '20,000', ['1,240,000', '2,040,000']));
    expect(gains).toEqual(['200000.00', '100000.00']);
    expect(said).toEqual([
      expect.stringContaining(
        'the sponsor\u2019s share of the gains, which the record does not keep apart',
      ),
    ]);
  });

  it('where only one of the accounts would tie with it', () => {
    expect(read(listed('Gain', '20,000', ['1,220,000', '2,040,000'])).gains).toEqual([
      '200000.00',
      '100000.00',
    ]);
  });
});
