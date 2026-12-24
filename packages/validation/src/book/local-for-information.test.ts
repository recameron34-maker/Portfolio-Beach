import { describe, expect, it } from 'vitest';
import { drawnSheet, readSheets } from './fixtures.js';

/* What a company earns in beside amounts in one currency. Every name is made up. */

const currenciesOf = (lines: string): string[] =>
  readSheets([drawnSheet('Monitor', `\n${lines.trim()}\n`)]).rows.map(
    ({ values }) =>
      `${values.company ?? 'none'}: ${values.currency ?? 'none'} ${values.value ?? 'none'}`,
  );

describe('a column of local currencies', () => {
  it('does not turn dollars into euros', () => {
    expect(
      currenciesOf(`
Co-invest monitor | | | | |
As at 30-Sep-26 | | | $m | $m | $m
Company | Vehicle | Local ccy | Commitment | Invested | FMV
Trial Elm Insurance Services | Sample Beach Co-Invest I | USD | 20.0 | 19.5 | 31.0
Demo Ivy Packaging | Sample Beach Co-Invest I | EUR | 15.0 | 13.2 | 15.8`),
    ).toEqual([
      'Trial Elm Insurance Services: USD 31000000.00',
      'Demo Ivy Packaging: USD 15800000.00',
    ]);
  });
});

describe('a column of currencies that is the one of the amounts stays', () => {
  it.each([
    [
      'without a currency over the amounts',
      `
Holdings at 30 September 2026, in millions
Company | Vehicle | Currency | Cost | Value
Trial Elm Insurance Services | Sample Beach Co-Invest I | USD | 19.5 | 31.0
Demo Ivy Packaging | Sample Beach Co-Invest I | EUR | 13.2 | 15.8`,
    ],
    [
      'called local, where nothing else is said of the amounts',
      `
Holdings at 30 September 2026, in millions
Company | Vehicle | Local currency | Cost | Value
Trial Elm Insurance Services | Sample Beach Co-Invest I | USD | 19.5 | 31.0
Demo Ivy Packaging | Sample Beach Co-Invest I | EUR | 13.2 | 15.8`,
    ],
  ])('%s', (_, lines) => {
    expect(currenciesOf(lines)).toEqual([
      'Trial Elm Insurance Services: USD 31000000.00',
      'Demo Ivy Packaging: EUR 15800000.00',
    ]);
  });
});
