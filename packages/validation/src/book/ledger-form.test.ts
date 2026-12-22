import { describe, expect, it } from 'vitest';
import type { BookFileReading } from './reading.js';
import { columnLines, drawnSheet, readSheets, saidLines, sheetOf } from './fixtures.js';

/* A list of payments with more on each line than the payment (decision 0041, D7). */

const ledger = (head: string, ...lines: string[]): BookFileReading =>
  readSheets(drawnSheet('Data', ['', head, ...lines, ''].join('\n')));
/** What each line comes to: its day, its sort and its amount, however the ledger is laid out. */
const flows = ({ rows }: BookFileReading): string[] =>
  rows.flatMap(({ values }) => {
    const day = values.date ?? 'no day';
    const sorts = ['contribution', 'distribution', 'recallable', 'fee', 'expense'].flatMap(
      (sort) => ((values[sort] ?? null) === null ? [] : [`${day} ${sort} ${values[sort] ?? ''}`]),
    );
    const amount = values.amount ?? null;
    return amount === null
      ? sorts
      : [`${day} ${values.flowType?.replace('flow_type.', '') ?? 'no type'} ${amount}`, ...sorts];
  });
const kindOf = (reading: BookFileReading): string => {
  const { use, kind, confidence } = sheetOf(reading);
  return `${use ? 'read' : 'not read'} as ${kind ?? 'nothing'}, ${confidence}`;
};

const TWO = [
  '2026-03-31 | Example Growth Partners III | 1000000 |        |',
  '2026-05-14 | Trial Buyout Fund IV, L.P.  | 500000  |        |',
  '2026-08-02 | Example Growth Partners III |         | 250000 |',
];
const PAID = [
  '2026-03-31 contribution 1000000.00',
  '2026-05-14 contribution 500000.00',
  '2026-08-02 distribution 250000.00',
];

describe('a ledger with money in and money back in two columns', () => {
  it('stays one whatever else stands on its lines', () => {
    for (const more of [
      'Balance | 1000000 | 500000 | 750000',
      'Unfunded | 9000000 | 4500000 | 9000000',
      'Remaining Commitment | 9000000 | 4500000 | 9000000',
      'NAV | 1000000 | 500000 | 800000',
      'Commitment | 10000000 | 5000000 | 10000000',
      'Total Commitment | 10000000 | 5000000 | 10000000',
      'Net Amount | -1000000 | -500000 | 250000',
      'Amount (local) | 1000000 | 500000 | 250000',
      'Cumulative Contributions | 1000000 | 500000 | 1000000',
      'Project | Alder | Birch | Alder',
    ]) {
      const [head = '', ...cells] = more.split(' | ');
      const reading = ledger(
        `Date | Fund | Contributions | Distributions | ${head}`,
        ...TWO.map((line, i) => `${line} ${cells[i] ?? ''}`),
      );
      expect(kindOf(reading), head).toBe('read as cash_flow, sure');
      expect(flows(reading), head).toEqual(PAID);
      const [column] = sheetOf(reading).columns.slice(-1);
      const isSaid = sheetOf(reading).findings.some(({ cell }) => cell === 'E1');
      expect(column?.field === null ? isSaid : head === 'Project', head).toBe(true);
    }
  });

  it('is an account when the days are the ends of quarters and its balance stands beside them', () => {
    const reading = ledger(
      'Date | Fund | Contributions | Distributions | NAV',
      '2026-03-31 | Example Growth Partners III | 1000000 |        | 9000000',
      '2026-06-30 | Example Growth Partners III |         | 250000 | 8900000',
      '2026-09-30 | Example Growth Partners III | 500000  |        | 9600000',
    );
    expect(sheetOf(reading)).toMatchObject({ use: true, kind: 'statement' });
  });
});

describe('a ledger with a type on each line', () => {
  it('stays one beside what is left to call, or the balance after it', () => {
    for (const head of ['Unfunded', 'Remaining Commitment', 'NAV', 'Commitment']) {
      const reading = ledger(
        `Date | Fund | Type | Amount | ${head}`,
        '2026-03-31 | Example Growth Partners III | Capital Call | 1000000 | 9000000',
        '2026-08-02 | Example Growth Partners III | Distribution | 250000  | 9000000',
      );
      expect(kindOf(reading), head).toBe('read as cash_flow, sure');
      expect(flows(reading), head).toEqual([
        '2026-03-31 contribution 1000000.00',
        '2026-08-02 distribution 250000.00',
      ]);
    }
  });

  it('does not add what can be part of the amount beside it, and says so', () => {
    const reading = ledger(
      'Date | Fund | Type | Amount | Management Fees',
      '2026-03-31 | Example Growth Partners III | Capital Call | 1000000 | 50000',
      '2026-08-02 | Example Growth Partners III | Distribution | 250000  |',
    );
    expect(flows(reading)).toEqual([
      '2026-03-31 contribution 1000000.00',
      '2026-08-02 distribution 250000.00',
    ]);
    expect(saidLines(sheetOf(reading))).toContain(
      'warning E1: Column E, "Management Fees", is not read: column D ("Amount") gives the amount of the same lines, and this can be part of it. If it comes on top, choose what it is for the column. It holds 1 cell.',
    );
  });

  it('reads both where each has lines of its own', () => {
    const reading = ledger(
      'Date | Fund | Type | Amount | Management Fees',
      '2026-03-31 | Example Growth Partners III | Capital Call   | 1000000 |',
      '2026-06-30 | Example Growth Partners III | Management Fee |         | 50000',
      '2026-08-02 | Example Growth Partners III | Distribution   | 250000  |',
    );
    expect(flows(reading)).toEqual([
      '2026-03-31 contribution 1000000.00',
      '2026-06-30 fee 50000.00',
      '2026-08-02 distribution 250000.00',
    ]);
  });
});

describe('a ledger with two days on each line', () => {
  it('goes by the day the money moved', () => {
    for (const [head, letter] of [
      ['Date | Settlement Date', 'B'],
      ['Posting Date | Value Date', 'B'],
      ['Date | Entry Date', 'A'],
      ['Call Date | Payment Date', 'B'],
    ] as const) {
      const reading = ledger(
        `${head} | Fund | Type | Amount`,
        '2026-03-28 | 2026-03-31 | Example Growth Partners III | Capital Call | 1000000',
        '2026-07-30 | 2026-08-02 | Example Growth Partners III | Distribution | 250000',
      );
      expect(sheetOf(reading), head).toMatchObject({ use: true, kind: 'cash_flow' });
      const [column] = columnLines(sheetOf(reading)).filter((line) => line.endsWith(': date'));
      expect(column?.charAt(0), head).toBe(letter);
    }
  });

  it('is a list of notices when it has the day each is due', () => {
    for (const head of ['Notice Date | Payment Date', 'Date | Due Date']) {
      const reading = ledger(
        `${head} | Fund | Type | Amount`,
        '2026-03-17 | 2026-03-31 | Example Growth Partners III | Capital Call | 1000000',
        '2026-07-20 | 2026-08-02 | Example Growth Partners III | Distribution | 250000',
      );
      expect(sheetOf(reading), head).toMatchObject({ use: true, kind: 'notice' });
    }
  });
});
