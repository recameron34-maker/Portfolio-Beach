import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import { D, ZERO, partThroughFund } from './index.js';
import type { HeldThroughFund } from './index.js';

/*
 * Our part of what a fund holds (docs/08 section 27, rule 27.3, decision 0041 D27). The worked
 * example is in the golden file (fixtures/70_sales_and_capital.json); here is what holds for any
 * fund and any company of it.
 */

const REPORT = '2025-12-31';

const cents = (min: number, max: number): fc.Arbitrary<string> =>
  fc.integer({ min: min * 100, max: max * 100 }).map((c) => D(String(c)).div(100).toFixed(2));

/** A fund our pools are in, whose size holds all they committed. */
const fund: fc.Arbitrary<Omit<HeldThroughFund, 'stated'>> = fc
  .record({
    ours: fc.array(cents(1, 60_000_000), { minLength: 1, maxLength: 4 }),
    others: cents(0, 3_000_000_000),
  })
  .map(({ ours, others }) => ({
    commitments: ours.map((amount) => ({ amount, currency: 'USD' })),
    finalSize: ours.reduce((sum, amount) => sum.plus(amount), D(others)).toFixed(2),
    currency: 'USD',
    fundStatedOn: REPORT,
  }));

const holding = fc.record({ value: cents(0, 900_000_000), cost: cents(0, 900_000_000) });
const stated = ({ value, cost }: { value: string; cost: string }): HeldThroughFund['stated'] => ({
  asOf: REPORT,
  value,
  cost,
});

describe('our part of what a fund holds (docs/08 rule 27.3)', () => {
  it('is never more than the fund has, and all of it for the only investor', () => {
    fc.assert(
      fc.property(fund, holding, (held, of) => {
        const part = partThroughFund({ ...held, stated: stated(of) });
        expect(part.reason).toBeNull();
        expect(D(part.share!).gte(ZERO) && D(part.share!).lte(1)).toBe(true);
        expect(D(part.value!).lte(of.value)).toBe(true);
        const alone = held.commitments.reduce((sum, { amount }) => sum.plus(amount), ZERO);
        const only = partThroughFund({
          ...held,
          finalSize: alone.toFixed(2),
          stated: stated(of),
        });
        expect(only.share).toBe('1');
        expect(D(only.value!).eq(of.value) && D(only.cost!).eq(of.cost)).toBe(true);
      }),
    );
  });

  it('adds up: over the companies of the fund, and over the pools that are in it', () => {
    fc.assert(
      fc.property(fund, fc.array(holding, { minLength: 1, maxLength: 6 }), (held, companies) => {
        const valueOf = (value: string, commitments = held.commitments): string =>
          partThroughFund({ ...held, commitments, stated: { asOf: REPORT, value, cost: null } })
            .value!;
        const together = companies.reduce((sum, { value }) => sum.plus(value), ZERO).toFixed(2);
        const byCompany = companies.reduce((sum, { value }) => sum.plus(valueOf(value)), ZERO);
        // Each part is rounded once, in the tenth place.
        const loose = '0.000000001';
        expect(byCompany.minus(valueOf(together)).abs().lte(loose)).toBe(true);
        const byPool = held.commitments.reduce(
          (sum, commitment) => sum.plus(valueOf(together, [commitment])),
          ZERO,
        );
        expect(byPool.minus(valueOf(together)).abs().lte(loose)).toBe(true);
      }),
    );
  });

  it('has no figure where it has a reason, and the first thing that is missing is the reason', () => {
    fc.assert(
      fc.property(
        fund,
        holding,
        fc.record({
          committed: fc.boolean(),
          sized: fc.boolean(),
          oneCurrency: fc.boolean(),
          fits: fc.boolean(),
          said: fc.constantFrom('last report', 'an older one', 'never'),
        }),
        (held, of, { committed, sized, oneCurrency, fits, said }) => {
          const part = partThroughFund({
            ...held,
            commitments: committed
              ? held.commitments.map((c, at) =>
                  at === 0 && !oneCurrency ? { ...c, currency: 'EUR' } : c,
                )
              : [],
            finalSize: sized ? (fits ? held.finalSize : '0.01') : null,
            stated:
              said === 'never'
                ? null
                : { ...stated(of)!, asOf: said === 'last report' ? REPORT : '2025-09-30' },
          });
          const first = [
            committed ? null : 'no_commitment',
            sized ? null : 'no_final_size',
            oneCurrency ? null : 'other_currency',
            fits ? null : 'above_final_size',
            said === 'never' ? 'not_stated' : null,
            said === 'an older one' ? 'no_longer_stated' : null,
          ].find((reason) => reason !== null);
          expect(part.reason).toBe(first ?? null);
          expect(part.value === null).toBe(part.reason !== null);
        },
      ),
    );
  });
});
