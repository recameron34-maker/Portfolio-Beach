import { describe, expect, it } from 'vitest';
import definitions from '../../../../config/definitions.json';
import { limitsInWords } from './limits.js';

const words = (of: Record<string, unknown>): string[] =>
  limitsInWords(of).map(({ name, says }) => `${name}: ${says}`);

describe('what the figures are judged by', () => {
  it('says each configured limit in words', () => {
    expect(words(definitions)).toEqual([
      'IRR of a short holding: Shown as NM, not meaningful, under 1 year',
      'Same quarter a year earlier: Quarter ends up to 7 days apart count as the same quarter',
      'A value that moved: Flagged from 10.0% up or down against the value before',
      'Watchlist, leverage: Net debt above 6.0x EBITDA',
      'Watchlist, EBITDA: Down 15.0% or more on the same quarter a year earlier',
      'Watchlist, markdown: A value more than 20.0% below that of the quarter before',
      'Watchlist, figures due: 75 days after a quarter ends',
      'Watchlist, value due: 75 days after a quarter ends',
      'On plan: Within 5.0% of the base case, or 2.0 points for an IRR',
      'A notice due soon: From 2 business days before its due date',
      'A notice paid: By a payment of the same amount up to 45 days after its due date',
      'The same payment twice: Pointed out when a payment of the same type and amount lies within 7 days',
      'Expected documents: Due 45 days after a quarter ends, late more than 15 days after that, missing more than 75',
      'A deal that stands still: More than 30 days in Sourced, 30 in Screening, 45 in Prescreen, 90 in Diligence, 14 in IC, 30 in Approved and 45 in Closing',
    ]);
  });

  it('follows the configuration, without rounding a limit', () => {
    expect(
      words({
        watchlist: { netDebtToEbitdaMax: 6.25, markdownPct: 0.1275 },
        irr: { minHoldYearsForDisplay: 0.5 },
      }),
    ).toEqual([
      'IRR of a short holding: Shown as NM, not meaningful, under 0.5 years',
      'Watchlist, leverage: Net debt above 6.25x EBITDA',
      'Watchlist, markdown: A value more than 12.75% below that of the quarter before',
    ]);
  });

  it('leaves out what is not configured', () => {
    expect(limitsInWords({})).toEqual([]);
    expect(limitsInWords({ watchlist: 'none', documents: { lateAfterDays: 15 } })).toEqual([]);
  });
});
