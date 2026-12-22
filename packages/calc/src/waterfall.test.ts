import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import {
  D,
  ZERO,
  allocateWaterfall,
  claimTotal,
  impliedCompanyValue,
  payoffCurve,
  toCents,
} from './index.js';
import type { Decimal, PayoffPoint, WaterfallAllocation, WaterfallClass } from './index.js';

/*
 * The waterfall at one company value (docs/08 rule 15.7, decision 0035). The worked examples and
 * every reason a stack gives no waterfall are the golden file (fixture 41); here are the ten
 * properties the rule lists, over generated stacks, and the tie a ratio held to 34 digits makes.
 * After them, the properties of the payoff curve (rule 15.8, fixture 42) and of the company value
 * a mark implies (rule 15.9, fixture 43), over the same stacks.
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

const unitsOf = (classes: readonly WaterfallClass[], classId: string): Decimal => {
  const cls = classes.find((each) => each.classId === classId);
  if (cls === undefined) throw new Error(`no class ${classId}`);
  return D(cls.units);
};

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

  it('(10) a claim total is its units times its claim a unit, and a claim that has not converted is paid it whole once every claim can be', () => {
    fc.assert(
      fc.property(stack, fc.nat(2000), (classes, more) => {
        // All the claims can come to: each class at its claim or, converted, at what it keeps.
        const most = classes.reduce((sum, cls) => {
          const owed = D(cls.claim ?? '0');
          const kept = D(cls.kept ?? '0');
          return sum.plus(D(cls.units).times(owed.gt(kept) ? owed : kept));
        }, ZERO);
        const value = most
          .times(1000 + more)
          .div(1000)
          .toFixed();
        const answer = allocateWaterfall({ value, classes });
        for (const cls of classes) {
          const total = claimTotal(cls);
          if (cls.role !== 'claim') {
            // A class that is no claim has no total.
            expect(total).toBeNull();
            continue;
          }
          expect(total?.eq(D(cls.units).times(cls.claim ?? '0'))).toBe(true);
          const row = answer.classes.find((each) => each.classId === cls.classId);
          if (row?.converted === false) expect(row.claimPaid.eq(total ?? ZERO)).toBe(true);
        }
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

// ---- The payoff curve (rule 15.8) ----

const REACH = fc.constantFrom('0.5', '0.1', '1', '2.5');
/** The breakpoints of a curve without its end point, and the end point when it has one. */
const parted = (
  points: readonly PayoffPoint[],
): { knots: PayoffPoint[]; end: PayoffPoint | null } => {
  const end = points.at(-1);
  return end?.changes.some((each) => each.code === 'end') === true
    ? { knots: points.slice(0, -1), end }
    : { knots: [...points], end: null };
};
const classPaid = (point: PayoffPoint, classId: string): Decimal => {
  const row = point.classes.find((each) => each.classId === classId);
  if (row === undefined) throw new Error(`no payout for ${classId}`);
  return row.payout;
};
/** Each pair of points that follow each other. */
const segments = (points: readonly PayoffPoint[]): [PayoffPoint, PayoffPoint][] =>
  points.flatMap((to, n) => {
    const from = points[n - 1];
    return from === undefined ? [] : [[from, to] as [PayoffPoint, PayoffPoint]];
  });
/** A figure between two, a part of the way along. */
const between = (from: Decimal, to: Decimal, quarters: number): Decimal =>
  from.plus(to.minus(from).times(quarters).div(4));

describe('the payoff curve (docs/08 rule 15.8)', () => {
  it('(1) the breakpoints, each listed once, strictly increase from zero, and the end point is the reach past the last', () => {
    fc.assert(
      fc.property(stack, REACH, (classes, reach) => {
        const curve = payoffCurve({ classes, reach });
        expect(curve.reason).toBeNull();
        const { knots, end } = parted(curve.points);
        expect(knots[0]?.value.isZero()).toBe(true);
        expect(knots[0]?.changes[0]?.code).toBe('start');
        for (const [from, to] of segments(curve.points)) {
          expect(to.value.gt(from.value)).toBe(true);
          expect(to.price.gte(from.price)).toBe(true);
        }
        const last = knots.at(-1);
        if (last === undefined) throw new Error('a curve has a first point');
        // A stack whose last breakpoint is zero has that one point: no value is listed twice.
        expect(end === null).toBe(last.value.isZero());
        if (end !== null) expect(near(end.value, last.value.times(D(reach).plus(1)))).toBe(true);
        // The reach moves the end point alone.
        const other = parted(payoffCurve({ classes, reach: '3' }).points);
        expect(other.knots).toEqual(knots);
      }),
      { numRuns: 300 },
    );
  });

  it('(2) rule 15.7 at each company value of the curve gives back its price, its conversions and every payout', () => {
    fc.assert(
      fc.property(stack, REACH, (classes, reach) => {
        for (const point of payoffCurve({ classes, reach }).points) {
          const answer = allocateWaterfall({ value: point.value, classes });
          expect(near(answer.price ?? ZERO, point.price)).toBe(true);
          expect(near(answer.ourPayout ?? ZERO, point.ourPayout ?? ZERO)).toBe(true);
          expect(near(total(point.classes.map((row) => row.payout)), point.value)).toBe(true);
          expect(point.classes.map((row) => row.classId)).toEqual(
            answer.classes.map((row) => row.classId),
          );
          for (const row of answer.classes) {
            expect(near(classPaid(point, row.classId), row.payout)).toBe(true);
          }
          expect(point.classes.filter((row) => row.converted).map((row) => row.classId)).toEqual(
            answer.classes.filter((row) => row.converted).map((row) => row.classId),
          );
        }
      }),
      { numRuns: 300 },
    );
  });

  it('(3) every payout is linear between two points that follow each other: exact at three points inside every segment', () => {
    fc.assert(
      fc.property(stack, REACH, (classes, reach) => {
        for (const [from, to] of segments(payoffCurve({ classes, reach }).points)) {
          for (const quarters of [1, 2, 3]) {
            const value = between(from.value, to.value, quarters);
            const answer = allocateWaterfall({ value, classes });
            expect(near(answer.price ?? ZERO, between(from.price, to.price, quarters))).toBe(true);
            expect(
              near(
                answer.ourPayout ?? ZERO,
                between(from.ourPayout ?? ZERO, to.ourPayout ?? ZERO, quarters),
              ),
            ).toBe(true);
            for (const row of answer.classes) {
              const drawn = between(
                classPaid(from, row.classId),
                classPaid(to, row.classId),
                quarters,
              );
              expect(near(row.payout, drawn)).toBe(true);
            }
          }
        }
      }),
      { numRuns: 200 },
    );
  });

  it('(4) our curve never falls, and no class is paid less at a later point', () => {
    fc.assert(
      fc.property(stack, REACH, (classes, reach) => {
        for (const [from, to] of segments(payoffCurve({ classes, reach }).points)) {
          expect(to.ourPayout?.gte(from.ourPayout ?? ZERO)).toBe(true);
          for (const row of to.classes) {
            expect(row.payout.gte(classPaid(from, row.classId))).toBe(true);
            expect(near(row.perUnit.times(unitsOf(classes, row.classId)), row.payout)).toBe(true);
          }
        }
      }),
      { numRuns: 300 },
    );
  });

  it('gives no part of a curve without a residual holder, and no figure for ours without a share of the vehicle', () => {
    const preferred = claim('preferred', '100', { claim: '10' });
    expect(payoffCurve({ classes: [preferred], reach: '0.5' })).toEqual({
      points: [],
      oursReason: null,
      reason: 'no_residual_holder',
    });
    const curve = payoffCurve({
      classes: [common('1000', '100'), { ...preferred, ours: null }],
      reach: '0.5',
    });
    expect(curve.oursReason).toBe('no_vehicle_share');
    expect(curve.points.map((point) => point.ourPayout)).toEqual([null, null, null]);
    expect(curve.points.map((point) => point.value.toFixed())).toEqual(['0', '1000', '1500']);
  });
});

// ---- The mark (rule 15.9) ----

/** Our payout at a company value. */
const oursAt = (classes: readonly WaterfallClass[], value: Decimal): Decimal =>
  allocateWaterfall({ value, classes }).ourPayout ?? ZERO;
/**
 * A stack with a mark, recorded to the cent as a Locked mark is: any amount, our payout at a
 * company value, or our payout at one of the curve's own points, where a level stretch begins.
 */
const marked = stack.chain((classes) => {
  const points = payoffCurve({ classes, reach: '0.5' }).points;
  return fc
    .oneof(
      cents(40_000_000).map(D),
      cents(90_000_000).map((value) => oursAt(classes, D(value))),
      fc.constantFrom(...points.map((point) => point.ourPayout ?? ZERO)),
    )
    .map((mark) => ({ classes, mark: toCents(mark) }));
});
const CENT = D('0.005');

describe('the company value a mark implies (docs/08 rule 15.9)', () => {
  it('(1) our payout at the implied value is the mark: to ten places at one value, to the cent on a level stretch', () => {
    fc.assert(
      fc.property(marked, fc.integer({ min: 1, max: 999 }), ({ classes, mark }, part) => {
        const answer = impliedCompanyValue({ classes, mark });
        if (answer.impliedValue === null) {
          // No company value pays it: not the largest one a curve reaches, nor any past it.
          expect(answer.reason).toBe('mark_above_payoff');
          expect(oursAt(classes, D('1e15')).lt(mark)).toBe(true);
          return;
        }
        expect(answer.reason).toBeNull();
        const paid = oursAt(classes, answer.impliedValue);
        if (answer.upperEnd === null && !answer.endless) {
          expect(paid.minus(mark).abs().lte('1e-10')).toBe(true);
        } else {
          // A level stretch: the level is the mark at the cent, from one end to the other.
          expect(toCents(paid).eq(mark)).toBe(true);
          expect(paid.minus(mark).abs().lte(CENT)).toBe(true);
          const far = answer.upperEnd ?? answer.impliedValue.plus('1e15');
          expect(near(oursAt(classes, far), paid)).toBe(true);
          if (answer.upperEnd !== null) expect(answer.upperEnd.gt(answer.impliedValue)).toBe(true);
        }
        // The lowest such value: any value below it pays our holding less.
        if (answer.impliedValue.gt(ZERO)) {
          const below = answer.impliedValue.times(part).div(1000);
          expect(oursAt(classes, below).lt(paid)).toBe(true);
        }
      }),
      { numRuns: 400 },
    );
  });

  it('(2) the implied value never falls as the mark rises, and a mark above all a holding can receive stays above it', () => {
    fc.assert(
      fc.property(marked, cents(5_000_000), ({ classes, mark }, more) => {
        const lower = impliedCompanyValue({ classes, mark });
        const higher = impliedCompanyValue({ classes, mark: mark.plus(more) });
        if (lower.impliedValue === null) expect(higher.impliedValue).toBeNull();
        else if (higher.impliedValue !== null) {
          expect(higher.impliedValue.gte(lower.impliedValue)).toBe(true);
        }
      }),
      { numRuns: 400 },
    );
  });

  it('(3) a mark that is the cent of a level of our curve is read on a level stretch, never above it or a hair before it', () => {
    fc.assert(
      fc.property(stack, (classes) => {
        for (const [from, to] of segments(payoffCurve({ classes, reach: '0.5' }).points)) {
          const level = from.ourPayout ?? ZERO;
          if (!to.ourPayout?.eq(level)) continue;
          // A mark of zero is read at a company value of zero (property 4), not on a level.
          if (toCents(level).isZero()) continue;
          const answer = impliedCompanyValue({ classes, mark: toCents(level) });
          expect(answer.reason).toBeNull();
          expect(answer.upperEnd !== null || answer.endless).toBe(true);
          expect(answer.impliedValue?.lte(from.value)).toBe(true);
          expect(toCents(oursAt(classes, answer.impliedValue ?? ZERO)).eq(toCents(level))).toBe(
            true,
          );
        }
      }),
      { numRuns: 300 },
    );
  });

  it('(4) a mark of zero is paid at a company value of zero, and a holding of nothing by any value', () => {
    fc.assert(
      fc.property(stack, (classes) => {
        expect(impliedCompanyValue({ classes, mark: '0' }).impliedValue?.isZero()).toBe(true);
        const none = classes.map((cls) => ({ ...cls, ours: '0' }));
        expect(impliedCompanyValue({ classes: none, mark: '0' })).toEqual({
          impliedValue: ZERO,
          upperEnd: null,
          endless: true,
          reason: null,
        });
        expect(impliedCompanyValue({ classes: none, mark: '0.01' }).reason).toBe(
          'mark_above_payoff',
        );
      }),
      { numRuns: 200 },
    );
  });

  it('reads a mark of zero at zero when our payout rises to a level that only rounds to nothing', () => {
    // Our 1/1000 of a claim of 0.005 rises to 0.000005 at 0.005 and stays there: that level's cent
    // is 0.00, but a company value of zero pays a mark of zero exactly, and it is the lowest.
    const classes = [common('1'), claim('p0', '1', { claim: '0.005', ours: '0.001' })];
    expect(impliedCompanyValue({ classes, mark: '0' })).toEqual({
      impliedValue: ZERO,
      upperEnd: null,
      endless: false,
      reason: null,
    });
    expect(impliedCompanyValue({ classes, mark: '0.00' }).impliedValue?.isZero()).toBe(true);
  });

  it('reads a mark exactly on the payout where a class sits at its threshold, on a ratio held to 34 digits', () => {
    // The stack of the tie rule above: at 19,000,000.00 the price is exactly 15 and ours 1,100,000.00.
    const classes = [
      common('1000000', '20000'),
      claim('series', '400000', {
        claim: '10',
        ratio: D('10').div('15').toFixed(),
        convertible: true,
        ours: '80000',
      }),
    ];
    const answer = impliedCompanyValue({ classes, mark: '1100000.00' });
    expect(answer.impliedValue?.toFixed(10)).toBe('19000000.0000000000');
    expect(answer.upperEnd).toBeNull();
    const at = allocateWaterfall({ value: answer.impliedValue ?? ZERO, classes });
    expect(at.converted).toEqual([]);
    expect(at.price?.toFixed(10)).toBe('15.0000000000');
  });
});

/*
 * Allocations worked by hand in exact fractions, so the equilibrium check of property (4), which
 * compares the rule with its own allocator on each fixed set of conversions, does not rest on the
 * allocator alone: each figure below was computed without the library.
 */
describe('allocations worked by hand', () => {
  const at = (value: string, classes: WaterfallClass[]): WaterfallAllocation =>
    allocateWaterfall({ value, classes });
  const pref = (more: Partial<WaterfallClass> = {}): WaterfallClass =>
    claim('pref', '1000000', { claim: '5', ratio: '1', convertible: true, kept: '0', ...more });

  it('a preference worth more than converting is paid its claim, the rest to common', () => {
    // 10,000,000: kept, 5,000,000 to pref and 5,000,000 over 4,000,000 common, P = 1.25.
    // Converted it would take 1,000,000 x 10,000,000 / 5,000,000 = 2,000,000 < 5,000,000.
    const answer = at('10000000', [pref(), common('4000000')]);
    expect(answer.converted).toEqual([]);
    expect(answer.price?.eq('1.25')).toBe(true);
    expect(paidTo(answer, 'pref').eq('5000000')).toBe(true);
    expect(paidTo(answer, 'common').eq('5000000')).toBe(true);
  });

  it('a preference converts once the price per share passes its claim', () => {
    // 30,000,000: kept, P would be 25,000,000 / 4,000,000 = 6.25 > 5, so it converts:
    // 5,000,000 shares, P = 6, pref 6,000,000, common 24,000,000.
    const answer = at('30000000', [pref(), common('4000000')]);
    expect(answer.converted).toEqual(['pref']);
    expect(answer.price?.eq('6')).toBe(true);
    expect(paidTo(answer, 'pref').eq('6000000')).toBe(true);
    expect(paidTo(answer, 'common').eq('24000000')).toBe(true);
  });

  it('a fully participating class takes its claim and shares beside common', () => {
    // 10,000,000: claim 2,000,000, then 8,000,000 over 1,000,000 + 3,000,000 shares, P = 2.
    const answer = at('10000000', [
      claim('pref', '1000000', { claim: '2', ratio: '1', participation: FULL }),
      common('3000000'),
    ]);
    expect(answer.price?.eq('2')).toBe(true);
    expect(paidTo(answer, 'pref').eq('4000000')).toBe(true);
    expect(paidTo(answer, 'common').eq('6000000')).toBe(true);
  });

  it('ranks are paid in order and a short rank leaves common nothing', () => {
    // 3,000,000: rank 1 is owed 2,000,000 and paid it; rank 2 is owed 2,000,000 and paid 1,000,000.
    const answer = at('3000000', [
      claim('senior', '1000000', { claim: '2', rank: 1 }),
      claim('junior', '1000000', { claim: '2', rank: 2 }),
      common('1000000'),
    ]);
    expect(answer.price?.eq('0')).toBe(true);
    expect(paidTo(answer, 'senior').eq('2000000')).toBe(true);
    expect(paidTo(answer, 'junior').eq('1000000')).toBe(true);
    expect(paidTo(answer, 'common').eq('0')).toBe(true);
  });

  it('one rank short of its claims is paid pro rata to what each class is owed', () => {
    // 3,000,000 to one rank owed 2,000,000 (A) and 4,000,000 (B): one half each, 1,000,000 and 2,000,000.
    const answer = at('3000000', [
      claim('a', '1000000', { claim: '2', rank: 1 }),
      claim('b', '1000000', { claim: '4', rank: 1 }),
      common('1000000'),
    ]);
    expect(paidTo(answer, 'a').eq('1000000')).toBe(true);
    expect(paidTo(answer, 'b').eq('2000000')).toBe(true);
    expect(paidTo(answer, 'common').eq('0')).toBe(true);
  });

  it('options take the price above their strike, solved exactly', () => {
    // 1,000,000 P + 100,000 (P - 10) = 20,000,000, so P = 210/11; options 100,000 x 100/11.
    const answer = at('20000000', [common('1000000'), option('opts', '100000', '10')]);
    expect(near(answer.price ?? ZERO, D('210').div('11'))).toBe(true);
    expect(near(paidTo(answer, 'opts'), D('10000000').div('11'))).toBe(true);
    expect(near(paidTo(answer, 'common'), D('210000000').div('11'))).toBe(true);
  });
});
