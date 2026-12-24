import { describe, expect, it } from 'vitest';
import { drawnSheet, readSheets, sheetOf, skippedLines } from './fixtures.js';
import { isHowItDoes } from './on-plan.js';

/* The word "plan" of what is there and of what is only planned. Every name is made up. */

const holdings = (status: string): number =>
  readSheets([
    drawnSheet(
      'Sheet1',
      `
Values at 30 September 2026, USD m
Company | Vehicle | Cost | Value | Status
Trial Cedar Holdings | Sample Beach Co-Invest I | 20.1 | 37.3 | Held
Example Rail Parts | Sample Beach Co-Invest I | 18.0 | 33.15 | ${status}
`,
    ),
  ]).rows.length;

describe('how a company does against its plan', () => {
  it.each([
    'On plan',
    'Ahead of plan',
    'Below plan',
    'Broadly in line with budget',
    'Behind forecast',
    'Exit planned',
    'Sale expected 2027',
  ])('"%s" keeps the row', (status) => {
    expect(holdings(status)).toBe(2);
  });

  it.each(['Planned', 'Expected', 'Forecast'])('"%s" leaves it out as before', (status) => {
    expect(holdings(status)).toBe(1);
  });
});

describe('a payment that is only planned', () => {
  it('is left out, whatever the words are', () => {
    const reading = readSheets([
      drawnSheet(
        'Cash',
        `
Cash flows, USD
Date | Fund | Type | Amount | Status
2026-09-30 | Example Growth Partners III | Capital call | -400000 | Paid
2026-12-30 | Example Growth Partners III | Capital call | -400000 | Expected
2026-12-31 | Example Growth Partners III | Capital call | -500000 | Per plan
`,
      ),
    ]);
    expect(reading.rows.map(({ row }) => row)).toEqual([3]);
    expect(skippedLines(sheetOf(reading))).toHaveLength(3);
  });

  it('is asked of no kind that has only what is planned', () => {
    expect(isHowItDoes('cash_flow', 'Per plan')).toBe(false);
    expect(isHowItDoes('deal', 'On plan')).toBe(false);
    expect(isHowItDoes(undefined, 'On plan')).toBe(false);
    expect(isHowItDoes('holding', 'Planned')).toBe(false);
    expect(isHowItDoes('holding', 'Business plan 2026')).toBe(false);
  });
});
