import { describe, expect, it } from 'vitest';
import { SHORT_PERIOD_DAYS } from '@pb/calc';
import definitions from '../../../../config/definitions.json';
import { limitsInWords } from './limits.js';

const words = (of: Record<string, unknown>): string[] =>
  limitsInWords(of).map(({ name, says }) => `${name}: ${says}`);

/** A rule of the library, so it is said whatever is configured. */
const SHORT_HOLDING =
  'IRR of a short holding: Shown as NM, not meaningful, while less than 365 days lie between the first payment and the last payment or value';

describe('what the figures are judged by', () => {
  it('says each configured limit in words', () => {
    expect(words(definitions)).toEqual([
      SHORT_HOLDING,
      'Same quarter a year earlier: Quarter ends up to 7 days apart count as the same quarter',
      'A value that moved: Flagged from 10.0% up or down against the approved value of the quarter before',
      'Watchlist, leverage: Net debt above 6.0x EBITDA',
      'Watchlist, EBITDA: Down 15.0% or more on the same quarter a year earlier',
      'Watchlist, markdown: A value more than 20.0% below that of the quarter before',
      'Watchlist, figures due: 75 days after a quarter ends',
      'Watchlist, value due: 75 days after a quarter ends',
      'On plan: Within 5.0% of the base case, or 2.0 points for an IRR',
      'A notice due soon: From 3 days before its due date',
      'A notice paid: By the payment of its whole amount, alone or with others of the same day, from the day of the notice to 45 days after its due date. Where another payment fits and is less than 7 days further from that date, the page of the notice asks which it is',
      'The same payment twice: Pointed out when a payment of the same type and amount of the same investment lies within 7 days',
      'An exchange rate: The one of the day of the payment or the value, or the last one up to 4 days before it. What is still to be paid counts at the last one up to 100 days before the day shown',
      'Expected documents: Due 45 days after a quarter ends, late more than 15 days after that, missing more than 75 days after it was due',
      'A deal that stands still: More than 30 days in Sourced, 30 in Screening, 45 in Prescreen, 90 in Diligence, 14 in IC, 30 in Approved and 45 in Closing',
      'A deal due soon: From 5 days before an answer is due, before its expected close and before the day it was set aside until',
      'The votes of a committee: More members for than against, once more than 50.0% of its members voted, or as many as were set for it',
      'Shares of a deal: Each share is rounded down to 1,000. What is left over is given out 1,000 at a time, first to the vehicle that lost most by the rounding, so the shares add up to the cent',
      'A fund coming back soon: Its manager is expected to raise again within 12 months',
    ]);
  });

  it('follows the configuration, without rounding a limit', () => {
    expect(
      words({
        watchlist: { netDebtToEbitdaMax: 6.25, markdownPct: 0.1275 },
      }),
    ).toEqual([
      SHORT_HOLDING,
      'Watchlist, leverage: Net debt above 6.25x EBITDA',
      'Watchlist, markdown: A value more than 12.75% below that of the quarter before',
    ]);
  });

  // The library holds the days, and the configuration says the same in years (docs/08 section 3).
  it('says of a short holding what the configuration says', () => {
    expect(definitions.irr.minHoldYearsForDisplay * 365).toBe(SHORT_PERIOD_DAYS);
  });

  // The reminders before a due date are a list, and the pages count from the first of them.
  it('takes the longest of the reminders before a due date', () => {
    expect(words({ capitalActivity: { alertDaysBeforeDue: [1, 5, 0] } })).toContain(
      'A notice due soon: From 5 days before its due date',
    );
    expect(words({ capitalActivity: { alertDaysBeforeDue: [] } })).toEqual([SHORT_HOLDING]);
  });

  it('leaves out what is not configured', () => {
    expect(words({})).toEqual([SHORT_HOLDING]);
    expect(words({ watchlist: 'none', documents: { lateAfterDays: 15 } })).toEqual([SHORT_HOLDING]);
    expect(words({ pipeline: { committee: { quorumAbove: 'half' }, split: 'none' } })).toEqual([
      SHORT_HOLDING,
    ]);
  });
});
