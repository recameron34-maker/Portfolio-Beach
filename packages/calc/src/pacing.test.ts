import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import { CalcError, D, exposureAgainstRanges, pacingByVintage } from './index.js';
import type { ExposureLineInput, ExposureRange, PacingCommitment, PacingInput } from './index.js';

/*
 * Pacing and exposure targets (docs/08 section 14, decision 0033). The worked examples are the
 * golden file (fixtures/35_pacing_and_exposure.json); here are the properties and the refusals.
 */

const usd = (vintage: number | null, amount: string): PacingCommitment => ({
  vintage,
  amount,
  currency: 'USD',
});

const cents = (max: number): fc.Arbitrary<string> =>
  fc.integer({ min: 0, max }).map((n) => D(String(n)).div(100).toFixed(2));

const commitment: fc.Arbitrary<PacingCommitment> = fc.record({
  vintage: fc.option(fc.integer({ min: 2010, max: 2016 }), { nil: null }),
  amount: cents(9_000_000_000),
  currency: fc.constantFrom('USD', 'USD', 'USD', 'EUR'),
});

const plan: fc.Arbitrary<PacingInput['plan']> = fc.option(
  fc.record({
    currency: fc.constantFrom('USD', 'USD', 'EUR'),
    years: fc.dictionary(
      fc.integer({ min: 2010, max: 2018 }).map(String),
      fc.oneof(cents(9_000_000_000), fc.constant('0.00')),
    ),
  }),
  { nil: null },
);

const line: fc.Arbitrary<Pick<ExposureLineInput, 'amount' | 'unplaced'>> = fc.record({
  amount: fc.option(cents(900_000_000_000), { nil: null, freq: 8 }),
  unplaced: fc.constantFrom(false, false, false, true),
});

const lines: fc.Arbitrary<ExposureLineInput[]> = fc
  .array(line, { maxLength: 9 })
  .map((rows) => rows.map((row, i) => ({ key: `bucket.${String(i)}`, ...row })));

const share: fc.Arbitrary<string> = fc
  .integer({ min: 0, max: 10_000 })
  .map((n) => D(String(n)).div(10_000).toString());

const range: fc.Arbitrary<ExposureRange> = fc
  .tuple(share, share, fc.constantFrom('both', 'low', 'high'))
  .map(([a, b, which]) => {
    const [low, high] = D(a).lte(D(b)) ? [a, b] : [b, a];
    return { low: which === 'high' ? null : low, high: which === 'low' ? null : high };
  });

const ranges: fc.Arbitrary<Record<string, ExposureRange>> = fc.dictionary(
  fc.integer({ min: 0, max: 11 }).map((i) => `bucket.${String(i)}`),
  range,
);

/** The same rows, turned and rotated: an order the answer may not depend on. */
function reordered<T>(rows: readonly T[], by: number): T[] {
  const turned = [...rows].reverse();
  const at = turned.length === 0 ? 0 : by % turned.length;
  return [...turned.slice(at), ...turned.slice(0, at)];
}

describe('commitments by vintage against a plan (docs/08 rule 14.1)', () => {
  it('a plan of zero is not calculable, never infinity, and the difference still stands', () => {
    fc.assert(
      fc.property(fc.array(commitment, { maxLength: 8 }), (commitments) => {
        const answer = pacingByVintage({
          currency: 'USD',
          commitments,
          plan: { currency: 'USD', years: { '2012': '0', '2014': '0.00' } },
        });
        for (const year of answer.years.filter((y) => y.year === 2012 || y.year === 2014)) {
          expect(year.shareOfPlan).toBeNull();
          expect(year.reason).toBe('zero_plan');
          expect(year.planned).toBe('0');
          expect(year.difference).toBe(year.committed);
        }
        expect(answer.total.plannedYears).toBe(2);
        expect(answer.total.shareOfPlan).toBeNull();
        expect(answer.total.reason).toBe('zero_plan');
        expect(answer.total.difference).toBe(answer.total.committed);
      }),
    );
  });

  it('the order of the commitments and of the plan years does not change the answer', () => {
    fc.assert(
      fc.property(fc.array(commitment, { maxLength: 8 }), plan, fc.nat(7), (commitments, p, by) => {
        const turned =
          p === null
            ? null
            : {
                currency: p.currency,
                years: Object.fromEntries(reordered(Object.entries(p.years), by)),
              };
        expect(
          pacingByVintage({
            currency: 'USD',
            commitments: reordered(commitments, by),
            plan: turned,
          }),
        ).toEqual(pacingByVintage({ currency: 'USD', commitments, plan: p }));
      }),
    );
  });

  it('every commitment is in one year, set apart, or in another currency: nothing is lost or counted twice', () => {
    fc.assert(
      fc.property(fc.array(commitment, { maxLength: 8 }), plan, (commitments, p) => {
        const answer = pacingByVintage({ currency: 'USD', commitments, plan: p });
        const ours = commitments.filter((c) => c.currency === 'USD');
        const sum = (rows: readonly PacingCommitment[]): string =>
          rows.reduce((total, row) => total.plus(D(row.amount)), D('0')).toString();
        expect(D(answer.committedAllYears).toString()).toBe(
          sum(ours.filter((c) => c.vintage !== null)),
        );
        expect(answer.years.reduce((total, y) => total.plus(y.committed), D('0')).toString()).toBe(
          D(answer.committedAllYears).toString(),
        );
        expect(D(answer.apart.noVintage.amount).toString()).toBe(
          sum(ours.filter((c) => c.vintage === null)),
        );
        expect(answer.apart.noVintage.count).toBe(ours.filter((c) => c.vintage === null).length);
        expect(answer.apart.otherCurrency.count).toBe(commitments.length - ours.length);
        // Years ascend, each once; a year is there for a commitment or a plan figure.
        const years = answer.years.map((y) => y.year);
        expect(years).toEqual([...new Set(years)].sort((a, b) => a - b));
        for (const y of answer.years) {
          // A share and a difference are there exactly when the figures they need are.
          expect(y.difference === null).toBe(y.planned === null);
          expect(y.shareOfPlan === null).toBe(y.planned === null || D(y.planned).isZero());
          expect(y.reason === null).toBe(y.shareOfPlan !== null);
          if (y.planned !== null)
            expect(D(y.committed).minus(y.planned).toString()).toBe(D(y.difference!).toString());
        }
      }),
    );
  });

  it('refuses what the record cannot hold and a plan that is not one, whatever else it is given', () => {
    const refused = (input: PacingInput): string => {
      try {
        pacingByVintage(input);
      } catch (error) {
        if (error instanceof CalcError) return error.code;
        throw error;
      }
      return 'accepted';
    };
    const none = { currency: 'USD', commitments: [], plan: null };
    expect(refused({ ...none, commitments: [usd(2020, '-0.01')] })).toBe('invalid_pacing_input');
    expect(refused({ ...none, commitments: [usd(20201, '1')] })).toBe('invalid_pacing_input');
    expect(refused({ ...none, commitments: [usd(999, '1')] })).toBe('invalid_pacing_input');
    expect(refused({ ...none, commitments: [usd(2020.5, '1')] })).toBe('invalid_pacing_input');
    for (const key of ['20', '02020', '2020.0', ' 2020', 'next'])
      expect(refused({ ...none, plan: { currency: 'USD', years: { [key]: '1' } } }), key).toBe(
        'invalid_pacing_plan',
      );
    expect(refused({ ...none, plan: { currency: 'EUR', years: { '2020': '-1' } } })).toBe(
      'invalid_pacing_plan',
    );
    // A number is never money (docs/08 section 1).
    expect(refused({ ...none, commitments: [usd(2020, 5 as unknown as string)] })).toBe(
      'number_input',
    );
  });
});

describe('exposure against target ranges (docs/08 rule 14.2)', () => {
  it('the shares of one base sum to one within the rounding of each', () => {
    fc.assert(
      fc.property(lines, ranges, (rows, bounds) => {
        const answer = exposureAgainstRanges(rows, bounds);
        const shares = answer.lines.flatMap((l) => (l.share === null ? [] : [D(l.share)]));
        const based = rows.some((r) => r.amount !== null && !D(r.amount).isZero());
        if (!based) {
          expect(shares).toEqual([]);
          return;
        }
        const sum = shares.reduce((total, s) => total.plus(s), D('0'));
        // Each share is rounded half up to ten places, so each is at most half a place out.
        const slack = D('0.00000000005').times(shares.length);
        expect(sum.minus(1).abs().lte(slack), sum.toString()).toBe(true);
      }),
    );
  });

  it('the order of the lines and of the ranges does not change the answer', () => {
    fc.assert(
      fc.property(lines, ranges, fc.nat(9), (rows, bounds, by) => {
        expect(
          exposureAgainstRanges(
            reordered(rows, by),
            Object.fromEntries(reordered(Object.entries(bounds), by)),
          ),
        ).toEqual(exposureAgainstRanges(rows, bounds));
      }),
    );
  });

  it('a status is the share against the bounds beside it, and the count is of those outside', () => {
    fc.assert(
      fc.property(lines, ranges, (rows, bounds) => {
        const answer = exposureAgainstRanges(rows, bounds);
        const free = rows
          .filter((row) => row.unplaced)
          .reduce((sum, { amount }) => sum.plus(amount ?? '0'), D('0'));
        let outside = 0;
        for (const l of answer.lines) {
          if (l.share === null || (l.low === null && l.high === null)) {
            expect(l.status).toBeNull();
            expect(l.reason).not.toBeNull();
            continue;
          }
          const against = (share: string): string => {
            if (l.low !== null && D(share).lt(l.low)) return 'below';
            return l.high !== null && D(share).gt(l.high) ? 'above' : 'within';
          };
          // What has no bucket on record may be in any other: none of it, all of it or a part.
          const own = rows.some((row) => row.key === l.key && row.unplaced);
          const most = D(l.amount!)
            .plus(own ? '0' : free)
            .div(answer.base!)
            .toDecimalPlaces(10);
          const status = against(l.share);
          const known = against(most.toString()) === status;
          expect(l.status).toBe(known ? status : null);
          expect(l.reason).toBe(known ? null : 'unplaced');
          if (known && status !== 'within') outside += 1;
        }
        expect(answer.outOfRange).toBe(outside);
        const keys = answer.lines.map((l) => l.key);
        expect(keys).toEqual([...new Set(keys)].sort());
      }),
    );
  });

  it('refuses a number where money or a bound is wanted', () => {
    expect(() => exposureAgainstRanges([{ key: 'a', amount: 1 as unknown as string }], {})).toThrow(
      CalcError,
    );
    expect(() =>
      exposureAgainstRanges([], { a: { low: 0.1 as unknown as string, high: null } }),
    ).toThrow(CalcError);
  });
});
