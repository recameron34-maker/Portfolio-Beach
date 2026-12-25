import { describe, expect, it } from 'vitest';
import { drawnSheet, readSheets, sheetOf } from './fixtures.js';
import type { BookFileReading } from './reading.js';

/*
 * Lists by fund that are of no value of ours in the fund (decision 0041, D51): what we hold beside
 * each fund, added up, and what its sponsor made of it. Every name here is invented.
 */

const read = (name: string, lines: string): BookFileReading =>
  readSheets(drawnSheet(name, `\n${lines}\n`));
/** Of each record its kind, the fund and the value it gives. */
const records = ({ rows }: BookFileReading): string[] =>
  rows.map(
    ({ kind, values: { fund = null, value = null } }) =>
      `${kind} ${fund ?? 'none'} ${value ?? 'none'}`,
  );

const FUNDS = `
  Example Granite Growth IV      | Example Granite Partners | 2 | 34.4 | 48.1 | 1.40x
  Sample Meridian Buyout Fund VI | Sample Meridian Capital  | 2 | 35.1 | 36.4 | 1.04x
  Trial Juniper Mid-Market III   | Trial Juniper Equity     | 3 | 48.0 | 75.0 | 1.56x`;

describe('co-investments added up by the fund they were made beside', () => {
  it.each([
    'Co-investments made beside each fund, 30-Sep-26, $m',
    'Co-investments by fund at 30-Sep-26, $m',
    'What we hold alongside: coinvestments, 30-Sep-26, $m',
  ])('are no values of the funds: %s', (title) => {
    const reading = read('Alongside', `${title}\nFund | Sponsor | No. | Cost | FMV | MOIC${FUNDS}`);
    expect(records(reading)).toEqual([]);
    const [finding] = sheetOf(reading).findings;
    expect([finding?.code, finding?.severity]).toEqual(['added_up', 'note']);
    expect(finding?.message).toContain('without a line for each investment');
  });

  it('leaves what our funds are worth, whatever their vehicle is called', () => {
    const values = `
      Example Granite Growth IV      | 1 | 61.2
      Sample Meridian Buyout Fund VI | 2 | 38.4
      Trial Juniper Mid-Market III   | 3 | 20.5`;
    const worth = [
      'mark Example Granite Growth IV 61200000.00',
      'mark Sample Meridian Buyout Fund VI 38400000.00',
      'mark Trial Juniper Mid-Market III 20500000.00',
    ];
    for (const title of [
      'Values of our funds at 30-Sep-26, $m',
      'Sample Harbour Co-Investments II, L.P., 30-Sep-26, $m',
    ])
      expect(records(read('NAV', `${title}\nFund | No. | NAV${values}`)), title).toEqual(worth);
  });
});

describe('what a sponsor made of its funds', () => {
  it.each(['Track record', 'Fund track record at 30 June 2026'])(
    'is no value of ours: %s',
    (title) => {
      const reading = read(
        'Appendix',
        `${title}
      Fund                       | Vintage | Invested | NAV | Gross MOIC | Net IRR
      Example Ridgeline Fund IV  | 2014    | 820      | 310 | 2.4x       | 19%
      Example Ridgeline Fund V   | 2018    | 1,450    | 2,200 | 1.9x     | 21%`,
      );
      expect(reading.rows.filter(({ kind }) => kind !== 'fund')).toEqual([]);
    },
  );
});
