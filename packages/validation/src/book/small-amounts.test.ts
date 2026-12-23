import { describe, expect, it } from 'vitest';
import { drawnSheet, readSheets } from './fixtures.js';

/*
 * A list that never says its amounts are in thousands (decision 0041, D7 and D23). Its parts and
 * its totals agree with each other, so nothing but the size of the amounts gives it away: what it
 * holds would go in a thousand times too small.
 */

/** The same list in whole amounts: no number but an amount has five digits. */
const whole = (rows: string): string => rows.replace(/\b\d{5,}\b/g, '$&000');

const LISTS = {
  'Fund holdings': `
    Sponsor fund            | Company                 | As of      | Fund's cost | Fund's value | Currency
    Example Pine Partners V | Example Birch Systems   | 2026-06-30 | 120000      | 185000       | USD
    Example Pine Partners V | Example Cedar Holdings  | 2026-06-30 | 300000      | 510000       | USD
    Total                   |                         |            | 420000      | 695000       | USD`,
  'Commitment plan': `
    Vehicle                 | Year | Planned commitments | Currency
    Example Beach Program I | 2027 | 125000              | USD
    Example Beach Program I | 2028 | 150000              | USD`,
  'Fund commitments': `
    Vehicle                 | Sponsor fund            | Sponsor               | Commitment | Commitment date | Currency
    Example Beach Program I | Example Pine Partners V | Example Pine Partners | 40000      | 2020-06-30      | USD
    Example Beach Program I | Example Oak Capital IV  | Example Oak Capital   | 125000     | 2021-06-30      | USD`,
  'Client commitments': `
    Client                    | Vehicle                 | Commitment | Commitment date | Currency
    Example Pension Plan      | Example Beach Program I | 150000     | 2021-02-15      | USD
    Example Insurance Company | Example Beach Program I | 230000     | 2021-06-30      | USD`,
  Holdings: `
    Company                   | Vehicle                  | As of      | Cost   | Paid in to date | Value  | Currency
    Example Cedar Holdings    | Example Co-Invest Fund I | 2026-09-30 | 125000 | 140000          | 217500 | USD
    Example Maple Diagnostics | Example Co-Invest Fund I | 2026-09-30 | 80000  | 80000           | 191000 | USD`,
  'Sponsor funds': `
    Sponsor fund            | Sponsor               | Vintage | Target size | Final size | Currency
    Example Pine Partners V | Example Pine Partners | 2020    | 2500000     | 2850000    | USD
    Example Oak Capital IV  | Example Oak Capital   | 2022    | 12000000    |            | USD`,
  'Base case years': `
    Company                | Vehicle                  | Case date  | Period end | EBITDA, last twelve months | Net debt | Currency
    Example Cedar Holdings | Example Co-Invest Fund I | 2021-05-14 | 2022-12-31 | 109000                     | 600000   | USD
    Example Cedar Holdings | Example Co-Invest Fund I | 2021-05-14 | 2023-12-31 | 118000                     | 550000   | USD`,
  'Cash flows': `
    Date       | Company                | Vehicle                  | Type         | Amount | Currency
    2021-05-14 | Example Cedar Holdings | Example Co-Invest Fund I | Contribution | 12500  | USD
    2023-02-01 | Example Cedar Holdings | Example Co-Invest Fund I | Contribution | 14000  | USD
    2025-06-20 | Example Cedar Holdings | Example Co-Invest Fund I | Distribution | 21750  | USD`,
} as const;

/** What the page asks before it takes a list in. */
const asked = (name: string, rows: string): string[] =>
  readSheets(drawnSheet(name, rows)).sheets.flatMap(({ needs }) => needs.map(({ field }) => field));

describe('a list in thousands that does not say so', () => {
  it.each(Object.entries(LISTS))('is asked about: %s', (name, rows) => {
    expect(asked(name, rows)).toEqual(['scale']);
  });

  it.each(Object.entries(LISTS))('is not asked about in whole amounts: %s', (name, rows) => {
    expect(asked(name, whole(rows))).toEqual([]);
  });
});
