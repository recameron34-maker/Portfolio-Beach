import { describe, expect, it } from 'vitest';
import { drawnSheet, readSheets, sheetOf } from './fixtures.js';

/* "Value date" of a payment and of a value. Every name is made up. */

const read = (lines: string): string[] => {
  const reading = readSheets([drawnSheet('Sheet1', `\n${lines.trim()}\n`)]);
  return reading.rows.map(({ kind, values }) =>
    [kind, values.asOf ?? values.date ?? 'no day', values.value ?? 'no value'].join(' '),
  );
};

describe('"Value date" beside a value', () => {
  it('is the day the value is of', () => {
    expect(
      read(`
Marks received
Company | Vehicle | Value date | Value (USD m) | Received
Sample Alder Software | Sample Beach Co-Invest II | 2026-09-30 | 37.3 | 2026-11-10
Mock Larch Aerospace | Sample Beach Co-Invest II | 2026-06-30 | 61.4 | 2026-11-13`),
    ).toEqual(['holding 2026-09-30 37300000.00', 'holding 2026-06-30 61400000.00']);
  });
});

describe('"Value date" of a payment stays the day it counts', () => {
  it.each([
    [
      'with a type',
      `
Payments, USD
Value date | Fund | Type | Amount
2026-09-30 | Example Growth Partners III | Capital call | -400000
2026-10-05 | Trial Harbor Partners V | Distribution | 250000`,
    ],
    [
      'with a type and the word value over the amount',
      `
Payments, USD
Value date | Fund | Type | Value
2026-09-30 | Example Growth Partners III | Capital call | -400000
2026-10-05 | Trial Harbor Partners V | Distribution | 250000`,
    ],
  ])('%s', (_, lines) => {
    expect(read(lines)).toEqual(['cash_flow 2026-09-30 no value', 'cash_flow 2026-10-05 no value']);
  });

  it('and a pipeline has no use for one', () => {
    const reading = readSheets([
      drawnSheet(
        'Pipeline',
        `
Deal | Sponsor | Status | Date received | Value date
Trial Birch Holdings | Example Growth Partners | Screening | 2026-09-30 | 2026-10-01
Sample Clinic Software | Mock Ridge Capital | Diligence | 2026-09-21 | 2026-10-01
`,
      ),
    ]);
    expect(sheetOf(reading).kind).toBe('deal');
    expect(reading.rows.map(({ values }) => values.receivedDate)).toEqual([
      '2026-09-30',
      '2026-09-21',
    ]);
  });
});
