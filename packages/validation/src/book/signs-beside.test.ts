import { describe, expect, it } from 'vitest';
import type { BookSheetChoice } from '@pb/contracts';
import { drawnSheet, readSheets } from './fixtures.js';

/*
 * A sign in a cell of its own beside its amount: "€ | 3,500,000" (decision 0041, D26). All names
 * and figures are invented.
 */

const read = (
  lines: string,
  merged: string[] = [],
  choices: BookSheetChoice[] = [],
): ReturnType<typeof readSheets> =>
  readSheets({ ...drawnSheet('Holdings', lines), merged }, choices);
const amounts = ({ rows }: ReturnType<typeof readSheets>): unknown[] =>
  rows.map(({ values: { currency, cost, value } }) => [currency, cost, value]);
const problems = ({ sheets, rows }: ReturnType<typeof readSheets>): string[] => [
  ...sheets.flatMap(({ needs }) => needs.map(({ field }) => field)),
  ...rows.flatMap(({ findings }) =>
    findings.filter(({ severity }) => severity === 'error').map(({ code }) => code),
  ),
];
const IN_EUROS = [
  ['EUR', '3000000.00', '3500000.00'],
  ['EUR', '4000000.00', '4500000.00'],
];

describe('a sign in a cell of its own beside its amount', () => {
  it.each(['€', 'EUR'])('is its currency, on the first line and the total too: "%s"', (sign) => {
    const reading = read(`
Holdings as of 31 December 2024
Company | Vehicle | | Cost | | Fair value
Trial Birch Works | Sample Shore Co-Invest I | ${sign} | 3,000,000 | ${sign} | 3,500,000
Trial Oak Works | Sample Shore Co-Invest I | | 4,000,000 | | 4,500,000
Total | | ${sign} | 7,000,000 | ${sign} | 8,000,000
`);
    expect([amounts(reading), problems(reading)]).toEqual([IN_EUROS, []]);
  });

  it.each([
    ['the first cell of a merged heading', ['C2:D2', 'E2:F2']],
    ['the sign alone', []],
  ])('is so where the heading stands over %s', (_, merged) => {
    const reading = read(
      `
Holdings as of 31 December 2024
Company | Vehicle | Cost | | Fair value |
Trial Birch Works | Sample Shore Co-Invest I | € | 3,000,000 | € | 3,500,000
Trial Oak Works | Sample Shore Co-Invest I | € | 4,000,000 | € | 4,500,000
`,
      merged,
    );
    expect([amounts(reading), problems(reading)]).toEqual([IN_EUROS, []]);
    expect(reading.rows[0]?.cells).toMatchObject({ cost: 'D3', value: 'F3' });
  });

  it('is so for a dollar sign on the first line and the total alone, as a ledger prints it', () => {
    const reading = read(`
Holdings as of 31 December 2024
Company | Vehicle | Cost | | Fair value |
Trial Birch Works | Sample Shore Co-Invest I | $ | 3,000,000 | $ | 3,500,000
Trial Oak Works | Sample Shore Co-Invest I | | 4,000,000 | | 4,500,000
Total | | $ | 7,000,000 | $ | 8,000,000
`);
    expect([amounts(reading), problems(reading)]).toEqual([
      IN_EUROS.map(([, ...figures]) => ['USD', ...figures]),
      [],
    ]);
  });

  it('is so behind the amount, and for each row in its own', () => {
    const reading = read(`
Company | Vehicle | Cost | | Fair value | | As of
Trial Birch Works | Sample Shore Co-Invest I | 3000000 | EUR | 3500000 | EUR | 2024-12-31
Trial Oak Works | Sample Shore Co-Invest I | 4000000 | USD | 4500000 | USD | 2024-12-31
`);
    expect([amounts(reading), problems(reading)]).toEqual([
      [IN_EUROS[0], ['USD', '4000000.00', '4500000.00']],
      [],
    ]);
  });

  it('leaves a row whose amounts are in two currencies to a person', () => {
    const reading = read(`
Holdings as of 31 December 2024
Company | Vehicle | | Cost | | Fair value
Trial Birch Works | Sample Shore Co-Invest I | £ | 3,000,000 | € | 3,500,000
`);
    expect(problems(reading)).not.toEqual([]);
  });

  it('is the only amount of a payment', () => {
    const { sheets, rows } = read(`
Date | Company | Vehicle | Type | Amount |
2024-03-31 | Trial Birch Works | Sample Shore Co-Invest I | Contribution | $ | 1,000,000
2024-06-30 | Trial Oak Works | Sample Shore Co-Invest I | Contribution | € | 2,000,000
`);
    expect(sheets[0]?.needs).toEqual([]);
    expect(rows.map(({ values: { currency, amount } }) => [currency, amount])).toEqual([
      ['USD', '1000000.00'],
      ['EUR', '2000000.00'],
    ]);
  });

  it('is none where one column of currencies stands beside several amounts', () => {
    const reading = read(`
Holdings as of 31 December 2024
Company | Vehicle | | Cost | Fair value
Trial Birch Works | Sample Shore Co-Invest I | EUR | 3,000,000 | 3,500,000
Trial Oak Works | Sample Shore Co-Invest I | USD | 4,000,000 | 4,500,000
`);
    expect(reading.sheets[0]?.needs.map(({ field }) => field)).toEqual(['amountsIn']);
  });

  it('is none in the name of a line, or beside an exchange rate', () => {
    const totals = read(`
Holdings as of 31 December 2024
 | Vehicle | Cost | Fair value
Trial Birch Works | Sample Shore Co-Invest I | €3,000,000 | €3,500,000
Trial Oak Works | Sample Shore Co-Invest I | $4,000,000 | $4,500,000
EUR | | 3,000,000 | 3,500,000
USD | | 4,000,000 | 4,500,000
`);
    expect(amounts(totals)).toEqual([IN_EUROS[0], ['USD', '4000000.00', '4500000.00']]);
    const rates = read(`
Date | | Exchange rate (USD)
2024-12-31 | EUR | 1.0353
2024-12-31 | GBP | 1.2529
`);
    expect(
      rates.rows.map(({ values: { currency, dollars } }) => [currency, dollars]),
    ).not.toContainEqual(['EUR', null]);
  });
});
