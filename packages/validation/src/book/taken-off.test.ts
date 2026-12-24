import { describe, expect, it } from 'vitest';
import { drawnSheet, readSheets, saidLines, sheetOf } from './fixtures.js';

/* Net debt written as what is taken off. Every name is made up. */

const read = (lines: string): { debts: (string | null)[]; said: string[] } => {
  const reading = readSheets([drawnSheet('Figures', `\n${lines.trim()}\n`)]);
  return {
    debts: reading.rows.map(({ values }) => values.netDebt ?? null),
    said: saidLines(sheetOf(reading)).filter((line) =>
      /^(?:note|warning).*net debt (?:the way|below|written)/.test(line),
    ),
  };
};

const HEAD = 'Company figures at 30-Sep-26, $m';
const TURNED =
  'It is kept as what is owed, so each sign is turned: brackets are debt, and a figure without them is cash.';

describe('net debt that is taken off the enterprise value', () => {
  it('is what is owed where the equity beside it proves it', () => {
    const { debts, said } = read(`
${HEAD}
Company | LTM EBITDA | EV | Net debt | Equity value
Trial Cedar Holdings | 48.2 | 698.9 | (261.3) | 437.6
Sample Clinic Software | 39.7 | 377.2 | (242.6) | 134.6
Demo Lakeside Training | 1.3 | 21.6 | 2.4 | 24.0`);
    expect(debts).toEqual(['261300000.00', '242600000.00', '-2400000.00']);
    expect(said).toEqual([
      `note D3: Column D has net debt the way it is taken off the enterprise value, as the equity value beside it shows. ${TURNED}`,
    ]);
  });

  it('is so in a table with a row for each figure', () => {
    const { debts, said } = read(`
Trial Cedar Holdings: valuation at 30 September 2026
$m | Q3-26 | Q2-26
LTM EBITDA | 48.2 | 46.5
Enterprise value | 698.9 | 662.6
Net debt | (261.3) | (266.0)
Equity value | 437.6 | 396.6`);
    expect(debts).toEqual(['261300000.00', '266000000.00']);
    expect(said).toEqual([
      `note B5: Row 5 has net debt the way it is taken off the enterprise value, as the equity value beside it shows. ${TURNED}`,
    ]);
  });

  it('is so where the heading says "Less", with an equity beside it or without', () => {
    const { debts, said } = read(`
${HEAD}
Company | LTM EBITDA | Enterprise value | Less: net debt
Trial Cedar Holdings | 48.2 | 698.9 | (261.3)
Sample Clinic Software | 39.7 | 377.2 | (242.6)`);
    expect(debts).toEqual(['261300000.00', '242600000.00']);
    expect(said).toEqual([
      `note D3: Column D has net debt the way it is taken off the enterprise value, as its heading says. ${TURNED}`,
    ]);
  });

  it('is pointed out where nothing proves it and no company has any', () => {
    const { debts, said } = read(`
${HEAD}
Company | LTM EBITDA | EV | Net debt
Trial Cedar Holdings | 48.2 | 698.9 | (261.3)
Sample Clinic Software | 39.7 | 377.2 | (242.6)
Demo Lakeside Training | 21.3 | 221.6 | (22.4)`);
    expect(debts).toEqual(['-261300000.00', '-242600000.00', '-22400000.00']);
    expect(said).toEqual([
      'warning D3: Column D has net debt below nothing for every company, which means more cash than debt at each. If the brackets only say that it is taken off, give the figures without them.',
    ]);
  });

  it('is pointed out where the sheet writes it in two ways', () => {
    const { debts, said } = read(`
${HEAD}
Company | LTM EBITDA | EV | Net debt | Equity value
Trial Cedar Holdings | 48.2 | 698.9 | (261.3) | 437.6
Sample Clinic Software | 39.7 | 377.2 | 242.6 | 134.6`);
    expect(debts).toEqual(['-261300000.00', '242600000.00']);
    expect(said).toEqual([
      'warning D3: Column D has net debt written in two ways: in D3 it is added to the enterprise value to give the equity value, and in other rows it is taken from it. It is read as written, as debt that is owed. Check the signs.',
    ]);
  });
});

describe('net debt as it is owed stays as it is written', () => {
  it.each([
    [
      'debt',
      'Company | EV | Net debt | Equity value\nTrial Cedar Holdings | 698.9 | 261.3 | 437.6',
      ['261300000.00'],
    ],
    [
      'cash in a list that adds up',
      'Company | EV | Net debt | Equity value\nTrial Cedar Holdings | 698.9 | 261.3 | 437.6\nDemo Lakeside Training | 21.6 | (2.4) | 24.0',
      ['261300000.00', '-2400000.00'],
    ],
    [
      'cash alone',
      'Company | EV | Net debt | Equity value\nDemo Lakeside Training | 21.6 | (2.4) | 24.0',
      ['-2400000.00'],
    ],
    [
      'cash of one company',
      'Company | LTM EBITDA | Net debt\nDemo Lakeside Training | 1.3 | (2.4)',
      ['-2400000.00'],
    ],
    [
      'cash of one company at three dates',
      'Company | Quarter end | LTM EBITDA | Net debt\nDemo Lakeside Training | 2026-03-31 | 1.3 | (2.4)\nDemo Lakeside Training | 2026-06-30 | 1.3 | (2.5)\nDemo Lakeside Training | 2026-09-30 | 1.3 | (2.6)',
      ['-2400000.00', '-2500000.00', '-2600000.00'],
    ],
    [
      'cash with the cash beside it',
      'Company | LTM EBITDA | Net debt | Cash\nTrial Cedar Holdings | 1.3 | (2.4) | 3.0\nSample Clinic Software | 1.3 | (2.5) | 3.1\nDemo Lakeside Training | 1.3 | (2.6) | 2.6',
      ['-2400000.00', '-2500000.00', '-2600000.00'],
    ],
    [
      'cash of two of three',
      'Company | LTM EBITDA | Net debt\nTrial Cedar Holdings | 1.3 | (2.4)\nSample Clinic Software | 2.3 | (1.1)\nDemo Lakeside Training | 1.3 | 2.4',
      ['-2400000.00', '-1100000.00', '2400000.00'],
    ],
    [
      'an equity of the books',
      'Company | EV | Net debt | Total equity\nTrial Cedar Holdings | 698.9 | (261.3) | 120.4',
      ['-261300000.00'],
    ],
    [
      'no debt at all',
      'Company | EV | Net debt | Equity value\nTrial Cedar Holdings | 698.9 | 0.0 | 698.9',
      ['0.00'],
    ],
    [
      '"Less" over figures without brackets',
      'Company | EV | Less: net debt | Equity value\nTrial Cedar Holdings | 698.9 | 261.3 | 437.6\nDemo Lakeside Training | 21.6 | (2.4) | 24.0',
      ['261300000.00', '-2400000.00'],
    ],
    [
      'no equity',
      'Company | EV | Net debt\nTrial Cedar Holdings | 698.9 | 261.3',
      ['261300000.00'],
    ],
    [
      'amounts that are not settled',
      'Company | EV | Net debt | Equity value\nTrial Cedar Holdings | 698.9 | n/a | 437.6',
      [null],
    ],
  ])('%s', (_what, lines, debts) => {
    const reading = read(`${HEAD}\n${lines}`);
    expect(reading.debts).toEqual(debts);
    expect(reading.said).toEqual([]);
  });
});
