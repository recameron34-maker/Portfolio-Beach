import { describe, expect, it } from 'vitest';
import type { GoesBack } from './stack.js';
import { boundSince } from './together.js';
import type { Standing } from './together.js';

const back: GoesBack = { what: 'back', from: '"2"', to: '"1"' };
const given = (since: number): GoesBack => ({ what: 'keeps', since, gave: '"2"', until: since });
const columns = (of: Record<string, GoesBack>): ReadonlyMap<string, GoesBack> =>
  new Map(Object.entries(of));
/** When each column was given the value it has: by the file at 10, unless it says another time. */
const at =
  (times: Record<string, number | null> = {}): Standing =>
  (column) =>
    column in times ? (times[column] ?? null) : 10;

describe('values that say something only together', () => {
  it.each([
    ['core.sponsor_fund', 'invested_as_of', 'invested_share'],
    ['core.portfolio_company', 'hq_country', 'hq_city'],
    ['core.client', 'country', 'city'],
  ] as const)('hold a record of %s as it is: %s without %s', (table, goes, stays) => {
    expect(boundSince(table, columns({ [goes]: back, [stays]: given(20) }), at())).toBe(20);
    expect(boundSince(table, columns({ [stays]: back, [goes]: given(20) }), at())).toBe(20);
    expect(boundSince(table, columns({ [goes]: back, [stays]: back }), at())).toBeNull();
  });

  it('hold a deal by its answer, and by what was put right of the answer', () => {
    const of = (values: Record<string, GoesBack>, times?: Record<string, number | null>) =>
      boundSince('deal.opportunity', columns(values), at(times));
    // Taken goes back to passed from under an amount that somebody corrected.
    expect(of({ outcome: back, stage: back, received_amount: given(20) })).toBe(20);
    // The file gave the day, and somebody decided the deal again since.
    expect(of({ decided_on: back, outcome: given(30), stage: given(20) })).toBe(30);
    // An amount and a note of one answer are put right each by itself.
    expect(of({ received_amount: back, pass_note: given(20) })).toBeNull();
  });

  it('ask about a value the file did not give, when it was given after those of the file', () => {
    const goes = columns({ outcome: back, stage: back });
    expect(boundSince('deal.opportunity', goes, at({ asked_amount: 20 }))).toBe(20);
    expect(boundSince('deal.opportunity', goes, at({ asked_amount: 5 }))).toBeNull();
    // The first value it ever had was there before the file.
    expect(boundSince('deal.opportunity', goes, at({ asked_amount: null }))).toBeNull();
  });

  it('are none where nothing goes back, and where each value speaks for itself', () => {
    expect(
      boundSince('core.sponsor_fund', columns({ invested_share: given(20) }), at()),
    ).toBeNull();
    const terms = columns({ management_fee: back, carried_interest: given(20) });
    expect(boundSince('core.sponsor_fund', terms, at())).toBeNull();
    // An amount goes with its currency, which has a rule of its own (said.ts).
    const amounts = columns({ currency: back, target_commitment: given(20) });
    expect(boundSince('deal.opportunity', amounts, at())).toBeNull();
  });
});
