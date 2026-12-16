import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import { D, ZERO, allocateWaterfall } from './index.js';
import type { Decimal, WaterfallAllocation, WaterfallClass } from './index.js';

/*
 * The waterfall at one company value (docs/08 rule 15.7, decision 0035). The worked examples and
 * every reason a stack gives no waterfall are the golden file (fixture 41); here are the nine
 * properties the rule lists, over generated stacks, and the tie a ratio held to 34 digits makes.
 */

const NONE = 'participation.none';
const FULL = 'participation.full';
const CAPPED = 'participation.capped';
const ON_TOTAL = 'cap_basis.total';
const ON_PARTICIPATION = 'cap_basis.participation_only';

const blank = {
  securityType: null,
  rank: null,
  claim: null,
  participation: null,
  capBasis: null,
  cap: null,
  ratio: null,
  convertible: false,
  kept: null,
  strike: null,
} as const;

const common = (units: string, ours = '0'): WaterfallClass => ({
  ...blank,
  classId: 'common',
  role: 'residual',
  units,
  ours,
});
const option = (classId: string, units: string, strike: string, ours = '0'): WaterfallClass => ({
  ...blank,
  classId,
  role: 'threshold',
  units,
  ours,
  strike,
});
const claim = (classId: string, units: string, more: Partial<WaterfallClass>): WaterfallClass => ({
  ...blank,
  classId,
  role: 'claim',
  units,
  ours: '0',
  rank: 1,
  claim: '0',
  participation: NONE,
  ...more,
});

/** An amount with two places, up to a most. */
const cents = (most: number): fc.Arbitrary<string> =>
  fc.integer({ min: 0, max: most * 100 }).map((n) => D(String(n)).div(100).toFixed());
const whole = (least: number, most: number): fc.Arbitrary<string> =>
  fc.integer({ min: least, max: most }).map(String);
/** Our units of a class: a part of its units, in thousandths. */
const part = (units: string, thousandths: number): string =>
  D(units).times(thousandths).div(1000).toFixed();

const claimClass = (n: number): fc.Arbitrary<WaterfallClass> =>
  fc
    .record({
      units: whole(1, 800_000),
      rank: fc.integer({ min: 1, max: 3 }),
      owed: cents(40),
      participation: fc.constantFrom(NONE, FULL, CAPPED),
      capBasis: fc.constantFrom(ON_TOTAL, ON_PARTICIPATION),
      cap: cents(90),
      ratio: fc.constantFrom('1', '1', '2', '0.5', '1.5', '0.25', '3', '1.3333333333'),
      convertible: fc.boolean(),
      // Most classes keep nothing when they convert; some keep more than their whole claim.
      kept: fc.oneof({ weight: 2, arbitrary: fc.constant('0') }, cents(60)),
      ours: fc.nat(1000),
    })
    .map(({ units, rank, owed, participation, capBasis, cap, ratio, convertible, kept, ours }) =>
      claim(`p${String(n)}`, units, {
        ours: part(units, ours),
        rank,
        claim: owed,
        participation,
        capBasis: participation === CAPPED ? capBasis : null,
        cap: participation === CAPPED ? cap : null,
        ratio: convertible || participation !== NONE ? ratio : null,
        convertible,
        kept: convertible ? kept : null,
      }),
    );

/** A stack: common shares, up to five claims and up to two classes over a threshold. */
const stack: fc.Arbitrary<WaterfallClass[]> = fc
  .record({
    shares: whole(1, 3_000_000),
    ours: fc.nat(1000),
    claims: fc
      .integer({ min: 0, max: 5 })
      .chain((count) => fc.tuple(...Array.from({ length: count }, (_, n) => claimClass(n)))),
    options: fc.array(fc.tuple(whole(1, 400_000), cents(50), fc.nat(1000)), { maxLength: 2 }),
  })
  .map(({ shares, ours, claims, options }) => [
    ...claims,
    common(shares, part(shares, ours)),
    ...options.map(([units, strike, mine], n) =>
      option(`o${String(n)}`, units, strike, part(units, mine)),
    ),
  ]);

/** What the stack claims when nothing has converted. */
const claimed = (classes: readonly WaterfallClass[]): Decimal =>
  classes.reduce((sum, cls) => sum.plus(D(cls.units).times(cls.claim ?? '0')), ZERO);

/** A stack with a company value: any amount, or a part or a multiple of what the stack claims. */
const valued = stack.chain((classes) =>
  fc
    .oneof(
      cents(90_000_000),
      fc.nat(4000).map((n) => claimed(classes).times(n).div(1000).toFixed()),
    )
    .map((value) => ({ classes, value })),
);

const SMALL = D('1e-20');
const near = (a: Decimal, b: Decimal): boolean => a.minus(b).abs().lte(SMALL);
const total = (figures: readonly Decimal[]): Decimal =>
  figures.reduce((sum, each) => sum.plus(each), ZERO);
const payouts = (answer: WaterfallAllocation): Map<string, Decimal> =>
  new Map(answer.classes.map((row) => [row.classId, row.payout]));
const paidTo = (answer: WaterfallAllocation, classId: string): Decimal => {
  const payout = payouts(answer).get(classId);
  if (payout === undefined) throw new Error(`no payout for ${classId}`);
  return payout;
};

/**
 * The stack with every conversion decided: a class in the set is the claim it keeps sharing in
 * full, which is what a converted class is to an allocation, and no class may convert.
 */
const decided = (classes: readonly WaterfallClass[], set: ReadonlySet<string>): WaterfallClass[] =>
  classes.map((cls) =>
    cls.role !== 'claim'
      ? cls
      : set.has(cls.classId)
        ? {
            ...cls,
            claim: cls.kept ?? '0',
            participation: FULL,
            capBasis: null,
            cap: null,
            convertible: false,
            kept: null,
          }
        : { ...cls, convertible: false, kept: null },
  );
const switched = (set: ReadonlySet<string>, classId: string): Set<string> => {
  const other = new Set(set);
  if (!other.delete(classId)) other.add(classId);
  return other;
};
/** Whether no class that can convert is paid more by switching alone. */
const stable = (
  classes: readonly WaterfallClass[],
  value: string,
  set: ReadonlySet<string>,
): boolean => {
  const base = allocateWaterfall({ value, classes: decided(classes, set) });
  return classes
    .filter((cls) => cls.convertible)
    .every((cls) => {
      const other = allocateWaterfall({
        value,
        classes: decided(classes, switched(set, cls.classId)),
      });
      return !paidTo(other, cls.classId).minus(paidTo(base, cls.classId)).gt(SMALL);
    });
};

describe('the waterfall at one company value (docs/08 rule 15.7)', () => {
  it('(1) every dollar of the value is paid out, and our payout is our part of each class', () => {
    fc.assert(
      fc.property(valued, ({ classes, value }) => {
        const answer = allocateWaterfall({ value, classes });
        expect(answer.reason).toBeNull();
        expect(near(total(answer.classes.map((row) => row.payout)), D(value))).toBe(true);
        expect(
          near(
            total(answer.classes.map((row) => row.claimPaid)).plus(answer.residual ?? ZERO),
            D(value),
          ),
        ).toBe(true);
        expect(
          near(
            answer.ourPayout ?? ZERO,
            total(answer.classes.map((row) => row.payout.times(row.ours ?? ZERO).div(row.units))),
          ),
        ).toBe(true);
        for (const row of answer.classes) {
          expect(near(row.payout, row.claimPaid.plus(row.shared))).toBe(true);
          expect(near(row.perUnit.times(row.units), row.payout)).toBe(true);
        }
      }),
      { numRuns: 300 },
    );
  });

  it('(2) no class is paid less at a higher value', () => {
    fc.assert(
      fc.property(valued, cents(50_000_000), ({ classes, value }, more) => {
        const lower = allocateWaterfall({ value, classes });
        const higher = allocateWaterfall({ value: D(value).plus(more).toFixed(), classes });
        for (const row of higher.classes) {
          expect(row.payout.minus(paidTo(lower, row.classId)).gte(SMALL.neg())).toBe(true);
        }
        expect(higher.price?.minus(lower.price ?? ZERO).gte(SMALL.neg())).toBe(true);
      }),
      { numRuns: 300 },
    );
  });

  it('(3) the conversions it finds are an allocation in which no class gains by switching alone', () => {
    fc.assert(
      fc.property(valued, ({ classes, value }) => {
        const answer = allocateWaterfall({ value, classes });
        const set = new Set(answer.converted);
        // The stack with those conversions decided pays what the rule pays.
        const fixed = allocateWaterfall({ value, classes: decided(classes, set) });
        for (const row of answer.classes) {
          expect(near(paidTo(fixed, row.classId), row.payout)).toBe(true);
          expect(row.converted).toBe(set.has(row.classId));
        }
        expect(stable(classes, value, set)).toBe(true);
      }),
      { numRuns: 300 },
    );
  });

  it('(4) every equilibrium found by trying all choices pays exactly what the rule pays', () => {
    fc.assert(
      fc.property(valued, ({ classes, value }) => {
        const answer = allocateWaterfall({ value, classes });
        const choosers = classes.filter((cls) => cls.convertible).map((cls) => cls.classId);
        expect(choosers.length).toBeLessThanOrEqual(5);
        for (let choice = 0; choice < 2 ** choosers.length; choice += 1) {
          const set = new Set(choosers.filter((_, n) => Math.floor(choice / 2 ** n) % 2 === 1));
          if (!stable(classes, value, set)) continue;
          const other = allocateWaterfall({ value, classes: decided(classes, set) });
          for (const row of answer.classes) {
            expect(near(paidTo(other, row.classId), row.payout)).toBe(true);
          }
        }
      }),
      { numRuns: 200 },
    );
  });

  it('(5) a capped class that has not converted is never paid above its cap', () => {
    fc.assert(
      fc.property(valued, ({ classes, value }) => {
        const answer = allocateWaterfall({ value, classes });
        for (const row of answer.classes) {
          const cls = classes.find((each) => each.classId === row.classId);
          if (cls?.participation !== CAPPED || row.converted) continue;
          const cap = D(cls.cap ?? '0');
          const owed = D(cls.claim ?? '0');
          if (cls.capBasis === ON_TOTAL) {
            // A cap below the claim leaves the claim: the class takes no part of the residual.
            const most = cap.gte(owed) ? cap : owed;
            expect(row.perUnit.minus(most).lte(SMALL)).toBe(true);
          } else {
            expect(row.shared.div(row.units).minus(cap).lte(SMALL)).toBe(true);
          }
        }
      }),
      { numRuns: 300 },
    );
  });

  it('(6) and (7) a rank is paid in proportion, and only once every senior rank is whole', () => {
    fc.assert(
      fc.property(valued, ({ classes, value }) => {
        const answer = allocateWaterfall({ value, classes });
        const claims = answer.classes.flatMap((row) => {
          const cls = classes.find((each) => each.classId === row.classId);
          return row.role !== 'claim' || cls === undefined
            ? []
            : [
                {
                  rank: row.rank ?? 0,
                  paid: row.claimPaid,
                  owed: row.units.times(row.converted ? (cls.kept ?? '0') : (cls.claim ?? '0')),
                },
              ];
        });
        for (const mine of claims) {
          expect(mine.paid.minus(mine.owed).lte(SMALL)).toBe(true);
          for (const other of claims) {
            if (other.rank === mine.rank) {
              // Side by side: each is paid the same part of what it claims.
              const apart = mine.paid.times(other.owed).minus(other.paid.times(mine.owed)).abs();
              expect(apart.lte(mine.owed.times(other.owed).times(SMALL))).toBe(true);
            } else if (other.rank < mine.rank && mine.paid.gt(SMALL)) {
              expect(near(other.paid, other.owed)).toBe(true);
            }
          }
        }
        // The residual is shared only once every claim is whole.
        if (answer.residual?.gt(SMALL) === true) {
          for (const mine of claims) expect(near(mine.paid, mine.owed)).toBe(true);
        }
      }),
      { numRuns: 300 },
    );
  });

  it('(8) a unit over a threshold takes the price above it, and a common share the price', () => {
    fc.assert(
      fc.property(valued, ({ classes, value }) => {
        const answer = allocateWaterfall({ value, classes });
        const price = answer.price ?? ZERO;
        for (const row of answer.classes) {
          if (row.role === 'residual') expect(near(row.perUnit, price)).toBe(true);
          if (row.role !== 'threshold') continue;
          const above = price.minus(row.strike ?? ZERO);
          expect(near(row.perUnit, above.gt(ZERO) ? above : ZERO)).toBe(true);
          expect(row.claimPaid.isZero()).toBe(true);
        }
      }),
      { numRuns: 300 },
    );
  });

  it('(9) a value of nothing pays nothing, and converts only what is converted at every value', () => {
    fc.assert(
      fc.property(stack, (classes) => {
        const answer = allocateWaterfall({ value: '0', classes });
        expect(answer.price?.isZero()).toBe(true);
        expect(answer.ourPayout?.isZero()).toBe(true);
        for (const row of answer.classes) expect(row.payout.isZero()).toBe(true);
        const always = classes
          .filter((cls) => cls.convertible && D(cls.kept ?? '0').gt(cls.claim ?? '0'))
          .map((cls) => cls.classId);
        expect([...answer.converted].sort()).toEqual(always.sort());
      }),
      { numRuns: 300 },
    );
  });
});

describe('a class exactly at its threshold (docs/08 rule 15.7, the tie rule)', () => {
  // 400,000 shares owed 10.00 each, converting at 15.00: two thirds of a common share each, a
  // ratio the record holds to 34 digits. The threshold is 15, and at 19,000,000.00 the price is
  // exactly 15.
  const classes = [
    common('1000000', '20000'),
    claim('series', '400000', {
      claim: '10',
      ratio: D('10').div('15').toFixed(),
      convertible: true,
      ours: '80000',
    }),
  ];

  it('does not convert on a ratio held to 34 digits, and converts a cent above', () => {
    const at = allocateWaterfall({ value: '19000000', classes });
    expect(at.converted).toEqual([]);
    expect(at.price?.toFixed()).toBe('15');
    expect(at.ourPayout?.toFixed()).toBe('1100000');
    const above = allocateWaterfall({ value: '19000000.01', classes });
    expect(above.converted).toEqual(['series']);
    // Converting at the threshold changes nobody's payout: a cent more is shared by everyone.
    expect(paidTo(above, 'series').minus('4000000').lt('0.01')).toBe(true);
    expect(paidTo(above, 'series').gt('4000000')).toBe(true);
  });

  it('puts two classes with one threshold in order of seniority, then of their ids', () => {
    const twins = [
      common('1000000'),
      claim('b', '100000', {
        rank: 2,
        claim: '10',
        ratio: D('10').div('15').toFixed(),
        convertible: true,
      }),
      claim('a', '100000', { rank: 2, claim: '15', ratio: '1', convertible: true }),
      claim('c', '100000', { rank: 1, claim: '30', ratio: '2', convertible: true }),
    ];
    const answer = allocateWaterfall({ value: '90000000', classes: twins });
    expect(answer.converted).toEqual(['c', 'a', 'b']);
    expect(
      answer.classes.map((row) => row.convertsAbove?.toDecimalPlaces(20).toFixed() ?? null),
    ).toEqual([null, '15', '15', '15']);
  });
});
