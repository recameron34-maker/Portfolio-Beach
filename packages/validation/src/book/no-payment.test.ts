import { describe, expect, it } from 'vitest';
import { isValueNow } from './ledger-lines.js';
import { isBroughtForward } from './no-payment.js';
import { readList } from './payment-fixtures.js';

/*
 * Lines of a ledger that are no payment (decision 0041, D51). The working of an IRR ends with
 * what the investment is worth today. Recorded as money received, 29.8 million would close an
 * investment that is still held, and be counted a second time as its value. It is a value of that
 * day, and an entry of its own behind the payments.
 */

const VALUE = 'It gives a value at a date, which is no cash flow.';
const AT_THE_END =
  'It is the last amount of a list with a return worked out under it, on the last day of a quarter, so it is what the investment is worth and no money received. If it was received, write "Distribution" beside it in the file.';
const BEFORE =
  'It is what was brought forward from before the list begins, and no payment of that day.';
const READ = '"Sheet1, our value" reads it.';

describe('the value of today at the end of a list of payments', () => {
  it('is no payment by what the line says of itself', () => {
    const { rows, left } = readList(`
Date | Company | Vehicle | Amount | Remark
2022-04-14 | Sample Harbor Foods | Sample Beach Co-Invest II | (18500000) | first closing
2023-06-30 | Sample Harbor Foods | Sample Beach Co-Invest II | 925000 | dividend
2026-09-30 | Sample Harbor Foods | Sample Beach Co-Invest II | 29800000 | mark at 30 Sep
2022-11-03 | Example Rail Parts | Sample Beach Co-Invest II | (12000000) | closing
2026-09-30 | Example Rail Parts | Sample Beach Co-Invest II | 21450000 | NAV (est.)`);
    expect(rows).toEqual([
      '2022-04-14 amount -18500000.00',
      '2023-06-30 amount 925000.00',
      '2022-11-03 amount -12000000.00',
      'asOf 2026-09-30 value 29800000.00',
      'asOf 2026-09-30 value 21450000.00',
    ]);
    expect(left).toEqual([`4: ${VALUE} ${READ}`, `6: ${VALUE} ${READ}`]);
  });

  it('is no payment where a return is worked out under a list that says nothing', () => {
    const lines = `
Sample Harbor Foods (USD) |
 |
Date | Amount
2022-04-14 | -18500000
2023-06-30 | 925000
2025-03-28 | 3400000
2026-09-30 | 29800000`;
    const { rows, left } = readList(`${lines}\n |\nXIRR | 15.7%`);
    expect(rows).toEqual([
      '2022-04-14 amount -18500000.00',
      '2023-06-30 amount 925000.00',
      '2025-03-28 amount 3400000.00',
      'asOf 2026-09-30 value 29800000.00',
    ]);
    expect(left[0]).toBe(`7: ${AT_THE_END} ${READ}`);
    // A sale can be on the last day of a quarter, and no return says otherwise here.
    expect(readList(lines).rows.at(-1)).toBe('2026-09-30 amount 29800000.00');
    expect(readList(lines, 'IRR').rows.at(-1)).toBe('asOf 2026-09-30 value 29800000.00');
  });

  it('is money received where the line says that it was sold', () => {
    const { rows } = readList(`
Sample Harbor Foods (USD) | |
Date | Amount | Comment
2022-04-14 | -18500000 | First closing
2023-06-30 | 925000 | Dividend
2026-09-30 | 29800000 | Exit
IRR | 15.7% |`);
    expect(rows).toContain('2026-09-30 amount 29800000.00');
    const typed = readList(`
Date | Company | Vehicle | Type | Amount | Remark
2022-04-14 | Sample Harbor Foods | Sample Beach Co-Invest II | Contribution | 18500000 | first closing
2026-06-30 | Sample Harbor Foods | Sample Beach Co-Invest II | Distribution | 29800000 | sale at NAV`);
    expect(typed.rows).toEqual([
      '2022-04-14 flowType contribution amount 18500000.00',
      '2026-06-30 flowType distribution amount 29800000.00',
    ]);
  });

  it('is no payment under a heading of its own, and a net that has it in it is none', () => {
    const { rows, left, said } = readList(`
Sample Harbor Foods (USD) | | | |
Date | Invested | Received | Value | Net
2022-04-14 | 18500000 | | | (18500000)
2023-06-30 | | 925000 | | 925000
2026-09-30 | | | 29800000 | 29800000`);
    expect(rows).toEqual([
      '2022-04-14 contribution 18500000.00',
      '2023-06-30 distribution 925000.00',
      'asOf 2026-09-30 value 29800000.00',
    ]);
    expect(left).toEqual([`5: ${VALUE} ${READ}`]);
    expect(said).toContain('"Value", gives what the investment is worth, and no money that moved');
  });
});

describe('what stands on a line that is no payment', () => {
  it('is what was brought forward', () => {
    const { rows, left } = readList(`
Date | Company | Vehicle | Amount | Comment
2025-12-31 | Sample Harbor Foods | Sample Beach Co-Invest II | (14175000) | b/f
2025-12-31 | Example Rail Parts | Sample Beach Co-Invest II | (8000000) | Balance brought forward
2026-02-17 | Example Rail Parts | Sample Beach Co-Invest II | (4000000) | second tranche
2026-06-30 | Sample Harbor Foods | Sample Beach Co-Invest II | 925000 | dividend`);
    expect(rows).toEqual(['2026-02-17 amount -4000000.00', '2026-06-30 amount 925000.00']);
    expect(left).toEqual([`2: ${BEFORE}`, `3: ${BEFORE}`]);
  });

  it('keeps its question where only the amount or only the day is missing', () => {
    const { rows, left } = readList(`
Date | Company | Vehicle | Contribution
2022-04-14 | Sample Harbor Foods | Sample Beach Co-Invest II | 18500000
2022-11-03 | Example Rail Parts | Sample Beach Co-Invest II |
 | Example Rail Parts | Sample Beach Co-Invest II | 500000`);
    expect(left).toEqual([]);
    expect(rows).toHaveLength(3);
  });

  it('is told by whole words, and never by the name of a company', () => {
    const { rows } = readList(`
Date | Company | Vehicle | Contribution | Distribution
2022-04-14 | Mark Capital | Sample Beach Co-Invest II | 18500000 |
2023-06-30 | Mark Capital | Sample Beach Co-Invest II | | 925000
2022-11-03 | Fair Value Foods | Sample Beach Co-Invest II | 12000000 |`);
    expect(rows).toHaveLength(3);
    for (const words of [
      'NAV',
      'Q3 mark',
      'NAV (est.)',
      'Unrealised',
      'Fair value at 30 Sep 2026',
      'Value today',
      'Hypothetical exit',
      'Assumed sale at NAV',
      'NAV, not cash',
      'Q3 mark (no payment)',
      'Unrealised value, not received',
      'Value at 30 Sep 2026, no cash moved',
      'Our NAV',
      'Our share of NAV',
      'Value of our stake at 30 Sep 2026',
      'Value to us',
    ])
      expect(isValueNow(words), words).toBe(true);
    for (const words of [
      'Sale at NAV',
      'Exit',
      'By NAV',
      'Fee on NAV',
      'Per NAV statement of the admin',
      'Partial sale',
      'Capital call',
      'Market purchase',
      'Interest',
      'Shares received, no cash',
      'Not cash',
      'Dividend, not paid',
      'Paid to us',
      'Our share of the call',
      'NAV per share',
    ])
      expect(isValueNow(words), words).toBe(false);
    for (const words of [
      'b/f',
      'BF',
      'Balance b/f',
      'Opening balance',
      'Brought forward from 2025',
    ])
      expect(isBroughtForward(words), words).toBe(true);
    for (const words of ['Forward purchase', 'First closing', 'Opening of the new site'])
      expect(isBroughtForward(words), words).toBe(false);
  });
});
