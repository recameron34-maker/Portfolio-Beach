import { D } from '@pb/calc';
import { describe, expect, it } from 'vitest';
import { drawnSheet, readSheets, sheetOf } from './fixtures.js';
import type { BookFileReading } from './reading.js';
import { sumsBySign } from './sign-totals.js';

/*
 * The two sums under a ledger with one column of amounts (decision 0041, D51): "Paid out" and
 * "Received". Every name and every figure is invented.
 */

const ledger = (...under: string[]): BookFileReading =>
  readSheets(
    drawnSheet(
      'Ledger',
      `
      Sample Beach Co-Invest II, L.P.
      Date       | Investment               | Type              | Amount
      2022-04-14 | Trial Cedar Holdings     | Capital call      | (18,500,000)
      2022-11-03 | Trial Larkspur Software  | Capital call      | (12,000,000)
      2023-06-30 | Trial Cedar Holdings     | Dividend          | 925,000
      2024-08-22 | Demo Foundry Group       | Return of capital | 3,050,000
      ${under.join('\n      ')}
      `,
    ),
  );
const amountsOf = (reading: BookFileReading): unknown[] =>
  reading.rows.map(({ values }) => values.amount);
const FLOWS = ['-18500000.00', '-12000000.00', '925000.00', '3050000.00'];

describe('the sums of what was paid and of what came back', () => {
  it('are no cash flows, whatever they are called and whatever sign they have', () => {
    for (const [paid, received] of [
      ['Paid out | (30,500,000)', 'Received | 3,975,000'],
      ['Out | 30,500,000', 'In | 3,975,000'],
      ['Purchases | (30,500,000)', 'Proceeds | 3,975,000'],
    ] as const) {
      const reading = ledger('', ` | | ${paid}`, ` | | ${received}`);
      expect(amountsOf(reading), paid).toEqual(FLOWS);
      expect(sheetOf(reading).needs, paid).toEqual([]);
      const said = sheetOf(reading).skipped.flatMap(({ row, reason }) =>
        row > 7 ? [`${row}: ${reason}`] : [],
      );
      expect(said, paid).toEqual([
        '8: It adds up the negative amounts over it.',
        '9: It adds up the positive amounts over it.',
      ]);
    }
  });

  it('stay a question where they do not agree, and a flow is one without its day too', () => {
    const off = ledger('', ' | | Paid out | (30,400,000)');
    expect(amountsOf(off)).toEqual([...FLOWS, '-30400000.00']);
    // It names its company, or gives its day: a movement somebody has not filled in.
    const named = ledger(' | Demo Foundry Group | Capital call | (30,500,000)');
    expect(amountsOf(named)).toEqual([...FLOWS, '-30500000.00']);
    const dated = ledger('2025-01-15 | | Capital call | (30,500,000)');
    expect(amountsOf(dated)).toEqual([...FLOWS, '-30500000.00']);
  });

  it('are looked for at the end of a ledger alone, over more than one movement', () => {
    const line = (row: number, amount: string, isBare = false) => ({
      row,
      amount: D(amount),
      isBare,
    });
    const found = (...lines: ReturnType<typeof line>[]): [number, string][] => [
      ...sumsBySign(lines),
    ];
    const flows = [line(1, '-10'), line(2, '-20'), line(3, '5'), line(4, '6')];
    expect(found(...flows, line(6, '-30', true), line(7, '11', true))).toEqual([
      [6, 'negative'],
      [7, 'positive'],
    ]);
    // One amount alone is no sum, and a line between the movements is none of these.
    expect(found(line(1, '-10'), line(2, '5'), line(3, '-10', true))).toEqual([]);
    expect(found(line(1, '-10'), line(2, '-20'), line(3, '-30', true), line(4, '5'))).toEqual([]);
    expect(found(line(1, '-10', true), line(2, '-20', true))).toEqual([]);
  });
});
