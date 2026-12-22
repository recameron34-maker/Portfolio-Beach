import { describe, expect, it } from 'vitest';
import { columnLines, drawnSheet, readSheets, saidLines, sheetOf } from './fixtures.js';

/* What the cells and the columns beside it make of a heading (decision 0041, D7). */

const read = (lines: string, name = 'Holdings'): ReturnType<typeof readSheets> =>
  readSheets(drawnSheet(name, lines));

describe('a heading that can mean two things', () => {
  it('is the one its cells can be', () => {
    const overDays = read(`
      Company               | Initial Investment | Cost    | Fair Value | As of
      Trial Cedar Holdings  | 2023-03-14         | 4700000 | 5900000    | 2026-09-30
      Trial Oak Group       | 2024-06-02         | 2500000 | 2400000    | 2026-09-30
    `);
    expect(columnLines(sheetOf(overDays))).toContain('B Initial Investment: entryDate');
    const overAmounts = read(`
      Company               | Initial Investment | Cost    | Fair Value | As of
      Trial Cedar Holdings  | 5000000            | 4700000 | 5900000    | 2026-09-30
      Trial Oak Group       | 2500000            | 2500000 | 2400000    | 2026-09-30
    `);
    expect(columnLines(sheetOf(overAmounts))).toContain('B Initial Investment: paidIn');
  });

  it('keeps the sure one when the other is there already, so that what is wrong is said', () => {
    const reading = read(
      `
      Fund                        | Vehicle              | Commitment | Commitment Date
      Example Growth Partners III | Sample Beach Fund II | see letter | 2024-02-01
      Example Growth Partners IV  | Sample Beach Fund II | see letter | 2025-02-01
    `,
      'Commitments',
    );
    expect(columnLines(sheetOf(reading))).toContain('C Commitment: committed');
    expect(reading.rows.map(({ findings }) => findings[0]?.field)).toEqual([
      'committed',
      'committed',
    ]);
  });

  it('says what the column it gives way to has, and nothing of its other meanings', () => {
    const reading = read(
      `
      Fund                        | Commitment (local) | Currency | Commitment (USD) | Commitment Date
      Example Growth Partners III | 20000000           | EUR      | 22000000         | 2024-02-01
      Example Growth Partners IV  | 10000000           | GBP      | 13000000         | 2025-02-01
    `,
      'Commitments',
    );
    expect(saidLines(sheetOf(reading))).toContain(
      'note B1: Column B, "Commitment (local)", is not read: column D ("Commitment (USD)") gives the commitment already.',
    );
  });
});

describe('the fees and the gain of a statement in several columns', () => {
  const HEAD = 'Fund | As of | Beginning NAV | Ending NAV';
  const statement = (columns: string, figures: string): string[] => {
    const reading = read(
      `
      ${HEAD} | ${columns}
      Example Growth Partners III | 2026-09-30 | 1000000 | 1100000 | ${figures}
    `,
      'Capital accounts',
    );
    const [row] = reading.rows;
    return [
      `fees ${row?.values.feesInPeriod ?? 'none'}`,
      `gain ${row?.values.gainInPeriod ?? 'none'}`,
      ...saidLines(sheetOf(reading)).filter((line) => line.includes('not read')),
    ];
  };

  it('are added up when each is a part', () => {
    expect(
      statement(
        'Management Fees | Partnership Expenses | Realized Gain | Change in Unrealized Appreciation',
        '12000 | 3000 | 40000 | 75000',
      ),
    ).toEqual(['fees 15000.00', 'gain 115000.00']);
  });

  it('are read from the column that gives them all, with the parts left out', () => {
    expect(
      statement(
        'Management Fees | Partnership Expenses | Total Fees and Expenses | Realized Gain | Unrealized Gain | Net Gain/(Loss)',
        '12000 | 3000 | 15000 | 40000 | 75000 | 115000',
      ),
    ).toEqual([
      'fees 15000.00',
      'gain 115000.00',
      'note E1: Column E, "Management Fees", is not read: it is part of column G ("Total Fees and Expenses"), which has it already.',
      'note F1: Column F, "Partnership Expenses", is not read: it is part of column G ("Total Fees and Expenses"), which has it already.',
      'note H1: Column H, "Realized Gain", is not read: it is part of column J ("Net Gain/(Loss)"), which has it already.',
      'note I1: Column I, "Unrealized Gain", is not read: it is part of column J ("Net Gain/(Loss)"), which has it already.',
    ]);
  });

  it('are the totals of the fees and of the expenses, and not their parts again', () => {
    expect(
      statement(
        'Management Fees | Other Fees | Total Fees | Fund Expenses | Total Expenses',
        '12000 | 1000 | 13000 | 3000 | 3000',
      ),
    ).toEqual([
      'fees 16000.00',
      'gain none',
      'note E1: Column E, "Management Fees", is not read: it is part of column G ("Total Fees"), which has it already.',
      'note F1: Column F, "Other Fees", is not read: it is part of column G ("Total Fees"), which has it already.',
      'note H1: Column H, "Fund Expenses", is not read: it is part of column I ("Total Expenses"), which has it already.',
    ]);
  });
});

describe('remarks in two columns', () => {
  it('are one note, each as it was written', () => {
    const reading = read(`
      Company              | Cost    | Fair Value | As of      | Comments             | Status Update
      Trial Cedar Holdings | 4700000 | 5900000    | 2026-09-30 | Ahead of plan        | Second site open
      Trial Oak Group      | 2500000 | 2400000    | 2026-09-30 | Slow start.          | New finance chief
      Trial Elm Partners   | 1500000 | 1400000    | 2026-09-30 |                      | Sale expected in 2027
    `);
    expect(reading.rows.map(({ values }) => values.note)).toEqual([
      'Ahead of plan; Second site open',
      'Slow start. New finance chief',
      'Sale expected in 2027',
    ]);
  });
});

describe('a ledger with a type on each line and one column of money', () => {
  it('goes by the types, whatever the column is called', () => {
    const reading = read(
      `
      Date       | Fund                        | Type         | Amount Funded
      2026-01-15 | Example Growth Partners III | Capital Call | 250000
      2026-03-31 | Example Growth Partners III | Distribution | 90000
    `,
      'Cash flows',
    );
    expect(reading.rows.map(({ values }) => [values.flowType, values.amount])).toEqual([
      ['flow_type.contribution', '250000.00'],
      ['flow_type.distribution', '90000.00'],
    ]);
  });
});
