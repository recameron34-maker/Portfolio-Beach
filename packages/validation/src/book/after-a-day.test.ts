import { describe, expect, it } from 'vitest';
import { readList } from './payment-fixtures.js';

/* What moved after a day is no total up to one (decision 0041, D51). Made-up names and figures. */

const account = (label: string): string => `
Example Harbor Equity Partners III, capital account (USD)
As of | 2024-03-31
NAV | 4980000
Commitment | 8000000
${label} | 250000`;

describe('what a line gives since a day', () => {
  it.each([
    'Calls after 31 March',
    'Contributions since 31 March 2024',
    'Capital called after March 31',
    'Contributions since the last statement',
    'Distributions after 31 March',
    'Distributions since Q1',
  ])('is no total to date: %s', (label) => {
    const { rows, said } = readList(account(label));
    expect(rows.join(' ')).not.toMatch(/paidIn|distributions/);
    expect(said).toContain(`"${label}" in A5 is not read`);
  });

  it.each([
    ['Contributions since inception', 'paidIn 250000.00'],
    ['Contributions to date', 'paidIn 250000.00'],
    ['Distributions since inception', 'distributions 250000.00'],
    ['Total distributions', 'distributions 250000.00'],
  ])('is one since the start: %s', (label, figure) => {
    expect(readList(account(label)).rows.join(' ')).toContain(figure);
  });
});
