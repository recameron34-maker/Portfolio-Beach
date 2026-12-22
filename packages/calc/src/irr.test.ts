import { afterEach, describe, expect, it, vi } from 'vitest';
import fc from 'fast-check';
import type { CashFlow } from './cashflows.js';
import { addDays, daysBetween } from './dates.js';
import { D, Decimal, wide } from './decimal.js';
import type { IrrOptions } from './irr.js';
import { npv, xirr } from './irr.js';
import type { Side } from './irr-search.js';
import { crossings } from './irr-search.js';
import { xirrBefore } from './test-kit/irr-before.js';

/** Made-up flows, dated by the days since the first of them can fall. */
const on = (day: number): string => addDays('2010-01-04', day);
const flow = (day: number, amount: string): CashFlow => ({ date: on(day), amount });

/** An amount with its cents, drawn by its power of ten, so small ones come up as often as large. */
const money = (from: number, to: number): fc.Arbitrary<string> =>
  fc
    .tuple(fc.integer({ min: from, max: to }), fc.integer({ min: 10_000, max: 99_999 }))
    .map(([power, digits]) => D(`${digits}e${power - 4}`).toFixed(2));

type Range = readonly [from: number, to: number];
const paid = (sign: '-' | '', days: Range, size: Range): fc.Arbitrary<CashFlow> =>
  fc
    .tuple(fc.integer({ min: days[0], max: days[1] }), money(size[0], size[1]))
    .map(([day, amount]) => flow(day, `${sign}${amount}`));
const either = (days: Range, size: Range): fc.Arbitrary<CashFlow> =>
  fc.oneof(paid('-', days, size), paid('', days, size));
const several = (one: fc.Arbitrary<CashFlow>, min: number, max: number): fc.Arbitrary<CashFlow[]> =>
  fc.array(one, { minLength: min, maxLength: max });

/** A growth of a year, from half to four times the money: the roots flows are made up from. */
const growth = fc.integer({ min: 500_000, max: 4_000_000 }).map((millionths) => millionths / 1e6);
/** Yearly flows in cents from the shares of one size, turned about for every other set. */
const yearly = (size: number, turned: boolean, shares: readonly number[]): CashFlow[] =>
  shares.map((share, year) => flow(year * 365, ((turned ? -share : share) * size).toFixed(2)));

interface Shape {
  sets: number;
  flows: fc.Arbitrary<CashFlow[]>;
  options?: IrrOptions;
}

const YEARS: Range = [0, 5475];
const SHAPES: Record<string, Shape> = {
  'one call and one receipt': {
    sets: 220,
    flows: fc
      .tuple(paid('-', [0, 0], [3, 9]), paid('', [1, 5475], [3, 9]))
      .map(([call, receipt]) => [call, receipt]),
  },
  'calls, then receipts': {
    sets: 220,
    flows: fc
      .tuple(
        several(paid('-', [0, 1800], [4, 7]), 1, 6),
        several(paid('', [1800, 5475], [4, 7]), 1, 6),
      )
      .map(([calls, receipts]) => [...receipts, ...calls]),
  },
  'calls and receipts in any order': { sets: 260, flows: several(either(YEARS, [4, 7]), 3, 10) },
  'calls and receipts on the same few days': {
    sets: 200,
    flows: fc
      .array(
        fc.tuple(
          fc.integer({ min: 0, max: 4 }),
          fc.constantFrom('-', ''),
          fc.integer({ min: 1, max: 4 }),
        ),
        {
          minLength: 4,
          maxLength: 12,
        },
      )
      .map((all) =>
        all.map(([year, sign, size]) => flow(year * 365, `${sign}${size * 50_000}.00`)),
      ),
  },
  'monthly for fifteen years': {
    sets: 6,
    flows: fc
      .tuple(
        fc.integer({ min: 6, max: 120 }),
        fc.array(money(4, 6), { minLength: 180, maxLength: 180 }),
      )
      .map(([calls, amounts]) =>
        amounts.map((amount, i) =>
          flow(Math.round(i * 30.4375), i < calls ? `-${amount}` : amount),
        ),
      ),
  },
  'a line drawn and repaid every quarter': {
    sets: 3,
    flows: fc
      .array(fc.tuple(money(5, 6), fc.integer({ min: 0, max: 60 })), {
        minLength: 40,
        maxLength: 40,
      })
      .map((draws) =>
        draws.flatMap(([amount, points], quarter) => [
          flow(quarter * 91, `-${amount}`),
          flow(
            quarter * 91 + 45,
            D(amount)
              .times(1 + points / 1000)
              .toFixed(2),
          ),
        ]),
      ),
  },
  'less than a year': {
    sets: 200,
    flows: several(either([0, 364], [4, 7]), 2, 6),
    options: { tolerance: '1e-20' },
  },
  'nearly all of it lost': {
    sets: 160,
    flows: fc
      .tuple(paid('-', [0, 0], [6, 6]), paid('', [250, 900], [1, 4]))
      .map(([call, receipt]) => [call, receipt]),
    options: { tolerance: '1e-20' },
  },
  'more than doubled within the year': {
    sets: 160,
    flows: fc
      .tuple(paid('-', [0, 0], [5, 5]), several(paid('', [60, 400], [5, 6]), 1, 3))
      .map(([call, receipts]) => [call, ...receipts]),
    options: { tolerance: '1e-20' },
  },
  'two rates at which it comes to nothing': {
    sets: 200,
    flows: fc
      .tuple(growth, growth, fc.boolean())
      .map(([a, b, turned]) => yearly(1_000_000, turned, [-1, a + b, -a * b])),
  },
  'three rates at which it comes to nothing': {
    sets: 160,
    flows: fc
      .tuple(growth, growth, growth, fc.boolean())
      // Never three together: there the value lies flat along zero, and the solver before stopped
      // where it is within the tolerance and not where the rate is (tested on its own below).
      .filter(([a, b, c]) => Math.max(a, b, c) - Math.min(a, b, c) > 0.2)
      .map(([a, b, c, turned]) =>
        yearly(1_000_000, turned, [-1, a + b + c, -(a * b + b * c + c * a), a * b * c]),
      ),
  },
  'no rate at all': {
    sets: 160,
    flows: fc
      .tuple(growth, fc.integer({ min: 5, max: 95 }), fc.boolean())
      .map(([a, percent, turned]) =>
        yearly(1_000_000, turned, [-1, (2 * a * percent) / 100, -a * a]),
      ),
  },
  'a cent to ten billion': {
    sets: 220,
    flows: several(either(YEARS, [-2, 9]), 2, 8),
    options: { tolerance: '1e-20' },
  },
  'years of 365.25 days': {
    sets: 60,
    flows: several(either(YEARS, [4, 7]), 2, 6),
    options: { dayCountBasis: 365.25 },
  },
};
const shapes = Object.entries(SHAPES);

/**
 * Whether the exact root lies within a distance of a rate: the net present value, worked out in 120
 * digits from its definition, has another sign on either side.
 */
function rootWithin(
  flows: readonly CashFlow[],
  rate: Decimal,
  distance: Decimal,
  basis = 365,
): boolean {
  const first = flows.reduce((a, f) => (f.date < a ? f.date : a), flows[0]!.date);
  const below = (r: Decimal): boolean => {
    const daily = wide('1').plus(r).pow(wide('-1').div(basis));
    return flows
      .reduce(
        (sum, f) => sum.plus(daily.pow(daysBetween(first, f.date)).times(D(f.amount))),
        wide('0'),
      )
      .isNegative();
  };
  return below(wide(rate).minus(distance)) !== below(wide(rate).plus(distance));
}

/** One unit of the last of a rate's 34 digits. */
const lastDigit = (rate: Decimal): Decimal => new Decimal(10).pow(rate.e - 33);

describe('xirr beside the solver before it (issue 91)', () => {
  it('is held against it on more than two thousand sets of flows', () => {
    expect(shapes.reduce((sum, [, { sets }]) => sum + sets, 0)).toBeGreaterThan(2000);
  });

  it.each(shapes)(
    'gives the same answer: %s',
    // The solver before takes its time: a limit that only a test that hangs would reach.
    { timeout: 600_000 },
    (_name, { sets, flows, options }) => {
      fc.assert(
        fc.property(flows, (made) => {
          const before = xirrBefore(made, options);
          const now = xirr(made, options?.dayCountBasis ? options : {});
          expect(now.reason).toBe(before.reason);
          expect(now.shortPeriod).toBe(before.shortPeriod);
          if (now.value === null || before.value === null) return;
          expect(now.value.minus(before.value).abs().toNumber()).toBeLessThanOrEqual(1e-12);
        }),
        // A seed of its own: the same sets in every run, so the comparison never fails by its draw.
        { numRuns: sets, seed: 91 },
      );
    },
  );
});

/** Whole numbers between two others from a seed of our own, the same on every machine. */
function draws(seed: number): (from: number, to: number) => number {
  let state = seed;
  return (from, to) => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return from + Math.floor((state / 2 ** 32) * (to - from + 1));
  };
}

/** The flows of a made-up book: positions with calls, receipts and a value on one date for all. */
function pool(count: number, seed: number): CashFlow[] {
  const draw = draws(seed);
  const cents = (from: number, to: number): string =>
    `${draw(from, to)}.${String(draw(0, 99)).padStart(2, '0')}`;
  const flows: CashFlow[] = [];
  while (flows.length < count) {
    const start = draw(0, 3000);
    const size = draw(1, 40) * 25_000;
    const parts = draw(4, 60);
    for (let i = 0; i < parts && flows.length < count - 1; i++) {
      const called = i < parts / 2;
      const day = start + (called ? draw(0, 1400) : draw(900, 2400));
      flows.push(flow(day, called ? `-${cents(size / 2, size)}` : cents(size / 2, size * 2)));
    }
    flows.push(flow(5400, cents(size, size * 4)));
  }
  return flows;
}

describe('xirr of a pool', () => {
  // What the solver before gave for these books. It took it from 3 seconds to half a minute each,
  // too long to ask again here.
  it.each([
    [300, 1, '0.212892151171387899921683128923178'],
    [300, 2, '0.1533715232753345127036936901276934'],
    [1000, 3, '0.1960366360828902653423710944480266'],
    [1000, 4, '0.1997115647541175501800125857698734'],
    [2000, 5, '0.228050902274406947967122505360749'],
    [3000, 6, '0.2157211890460972089300639709108511'],
    [4000, 7, '0.2124343667713660072315917659580012'],
    [5000, 8, '0.2272074767055330982934435724018843'],
  ])('gives what the solver before gave: %i flows, book %i', (count, seed, before) => {
    const { value } = xirr(pool(count, seed));
    expect(value!.minus(before).abs().toNumber()).toBeLessThanOrEqual(1e-12);
  });

  it('answers the same whatever the order of the flows, and however a day is split', () => {
    const flows = pool(400, 9);
    const { value } = xirr(flows);
    expect(value).not.toBeNull();
    expect(xirr([...flows].reverse()).value!.eq(value!)).toBe(true);
    const halves = flows.flatMap(({ date, amount }) => {
      const half = D(amount).div(2);
      return [
        { date, amount: half },
        { date, amount: half },
      ];
    });
    expect(xirr(halves).value!.eq(value!)).toBe(true);
  });
});

describe('the digits of a rate', () => {
  it.each(shapes)('are right to the last of the 34: %s', (_name, { sets, flows, options }) => {
    const basis = options?.dayCountBasis;
    for (const made of fc.sample(flows, { numRuns: Math.min(sets, 25), seed: 34 })) {
      const { value } = xirr(made, basis ? { dayCountBasis: basis } : {});
      if (value === null) continue;
      expect(value.precision()).toBeLessThanOrEqual(34);
      expect(rootWithin(made, value, lastDigit(value), basis)).toBe(true);
    }
  });
  it('are right to the last of the 34 for a pool', () => {
    const flows = pool(1000, 11);
    const { value } = xirr(flows);
    expect(rootWithin(flows, value!, lastDigit(value!))).toBe(true);
  });
  it('are those of the rate itself when the rate has few', () => {
    for (const rate of ['0', '0.1', '0.2', '-0.5', '3', '0.1001']) {
      const { value } = xirr([
        flow(0, '-1000000'),
        flow(730, D(rate).plus(1).pow(2).times(1_000_000).toFixed()),
      ]);
      expect(value!.toString()).toBe(rate);
    }
  });
  it('are those of the rate itself when it is one of those the search looks at', () => {
    // At 20.01% these come to nothing to the last bit of a floating point number. The solver before
    // looked for the root between that rate and the next, and gave the next.
    const flows = [
      flow(0, '-10000000000'),
      flow(365, '3000000000'),
      flow(730, '-2000000000'),
      flow(1095, '15363800330.01'),
    ];
    expect(xirrBefore(flows).value!.toFixed(4)).toBe('0.2011');
    expect(xirr(flows).value!.toString()).toBe('0.2001');
  });
  it('are right to the last when the rate is nearer to one looked at than floating point tells', () => {
    // A cent on a hundred million billion: seventeen nines or zeros, and then a one.
    for (const looked of [
      '-0.8999',
      '-0.0999',
      '0.1001',
      '0.2001',
      '0.4001',
      '1.6001',
      '2.5',
      '7.75',
    ]) {
      for (const cent of ['-0.01', '0.01']) {
        const back = D(looked).plus(1).times('1e17').plus(cent);
        const { value } = xirr([flow(0, '-1e17'), flow(365, back.toFixed(2))]);
        expect(value!.toString()).toBe(D(looked).plus(D(cent).times('1e-17')).toString());
      }
    }
  });
});

/** One rate at which the value is zero three times over, so that it barely moves on either side. */
const flat = (size: number, growth: number): CashFlow[] =>
  yearly(size, false, [-1, 3 * growth, -3 * growth ** 2, growth ** 3]);

describe('what a rate costs, counted and not timed', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });
  /** How often an operation on a decimal runs: decimals of every precision share one prototype. */
  const count = (name: 'times' | 'plus' | 'div' | 'pow' | 'exp' | 'ln') => {
    const spy = vi.spyOn(Decimal.prototype, name);
    return () => spy.mock.calls.length;
  };

  it('is two passes over the days of a pool, with no exponential for a flow', () => {
    const flows = pool(3000, 6);
    const days = new Set(flows.map((f) => f.date)).size;
    const [times, exp, ln, pow] = [count('times'), count('exp'), count('ln'), count('pow')];
    const { value, iterations } = xirr(flows);
    expect(value).not.toBeNull();
    expect(iterations).toBe(2);
    // One multiplication for a day in each pass, and those of the powers that days share.
    expect(times()).toBeLessThan(2.2 * days);
    expect(exp() + ln()).toBe(0);
    expect(pow()).toBe(1);
  });
  /** Looks at the days in floating point, counted by hand: a spy would keep a million calls. */
  const looks = (flows: readonly CashFlow[]): number => {
    const days = new Set(flows.map((f) => f.date)).size;
    const exp = Math.exp;
    let calls = 0;
    Math.exp = (x) => {
      calls += 1;
      return exp(x);
    };
    try {
      expect(xirr(flows).value).not.toBeNull();
    } finally {
      Math.exp = exp;
    }
    return calls / days;
  };
  it('is a few dozen looks in floating point to find where the rate lies', () => {
    expect(looks(pool(3000, 6))).toBeLessThan(40);
  });
  it('is some hundred looks at the worst, when money goes out and comes back day after day', () => {
    const flows = Array.from({ length: 3000 }, (_, day) =>
      flow(day, day % 2 === 0 ? '-100000' : '100010'),
    );
    expect(looks(flows)).toBeGreaterThan(100);
    expect(looks(flows)).toBeLessThan(500);
  });
  it('is a dozen passes at most, and then halvings, where the value lies flat along zero', () => {
    const { value, iterations } = xirr(flat(1e10, 1.2));
    expect(value!.minus('0.2').abs().toNumber()).toBeLessThan(1e-12);
    expect(iterations).toBeGreaterThan(12);
    expect(iterations).toBeLessThan(100);
    // Here the first step would leave the bracket: the slope says nothing at such a root.
    const left = xirr(flat(1_000_000, 0.9));
    expect(left.value!.plus('0.1').abs().toNumber()).toBeLessThan(1e-12);
    expect(left.iterations).toBeLessThan(100);
  });
});

describe('the ends of the range, -99.99% and 10,000%', () => {
  const year = (out: string, back: string) => xirr([flow(0, `-${out}`), flow(365, back)]);
  it('belong to it', () => {
    expect(year('1', '101').value!.toString()).toBe('100');
    expect(year('1000000', '101000000').value!.toString()).toBe('100');
    expect(year('10000', '1').value!.toString()).toBe('-0.9999');
    for (const years of [1, 2, 3, 5, 8]) {
      for (const out of ['3', '7', '100', '12345.67', '1000000']) {
        for (const rate of ['100', '-0.9999']) {
          const back = D(out).times(D(rate).plus(1).pow(years)).toFixed();
          const { value } = xirr([flow(0, `-${out}`), flow(years * 365, back)]);
          expect(value?.toString()).toBe(rate);
        }
      }
    }
  });
  it('are its ends: a rate a hair inside is found, and none a hair outside', () => {
    expect(year('10000000000', '1009999999999.99').value!.toString()).toBe('99.999999999999');
    expect(year('10000000000', '1010000000000.01').reason).toBe('no_root');
    expect(year('10000000000', '1000000.01').value!.toString()).toBe('-0.999899999999');
    expect(year('10000000000', '999999.99').reason).toBe('no_root');
    expect(year('1000000000000', '99999999.99').reason).toBe('no_root');
  });
});

describe('days that come to nothing', () => {
  const held = [flow(3650, '-100'), flow(4381, '90')];
  const alone = xirr(held);
  it('move no rate, however long before the rest they stand', () => {
    // Discounted over eight years or more at a high rate, what follows fades under any fixed
    // tolerance: the solver before took that for a root, and gave 3,122% here for a loss.
    expect(alone.value!.toNumber()).toBeCloseTo(-0.0512, 4);
    for (const day of [0, 730, 2190]) {
      expect(xirr([flow(day, '0'), ...held]).value!.eq(alone.value!)).toBe(true);
      const settled = [flow(day, '-250000.01'), flow(day, '250000.01')];
      expect(xirr([...settled, ...held]).value!.eq(alone.value!)).toBe(true);
    }
    expect(xirr([...held, flow(5000, '0')]).value!.eq(alone.value!)).toBe(true);
  });
  it('come to nothing to the last digit, however many digits the payments have', () => {
    // Fifty digits before the point: a total rounded on the way kept 22.23 of them. The loss of 5.1%
    // a year read as one of 9.0%, and a receipt with nothing paid for it as a gain of 67.8%.
    const much = `${'7'.repeat(50)}.77`;
    const settled = [flow(0, `-${much}`), flow(0, much)];
    expect(xirr([...settled, ...held]).value!.eq(alone.value!)).toBe(true);
    expect(xirr([...settled, flow(700, '60')]).reason).toBe('no_root');
  });
  it('move no rate that only the halvings can find either', () => {
    // They set the value on the first day with money against the tolerance, not that on an earlier.
    const steep = flat(1000, 3);
    const { value } = xirr(steep);
    expect(value!.minus(2).abs().toNumber()).toBeLessThan(1e-12);
    expect(xirr([flow(-5475, '0'), ...steep]).value!.eq(value!)).toBe(true);
  });
  it('leave no root when nothing goes out on any other day, or nothing comes in', () => {
    const settled = [flow(0, '-100'), flow(0, '150')];
    expect(xirr([...settled, flow(700, '60')]).reason).toBe('no_root');
    expect(xirr([flow(0, '-100'), flow(700, '60'), flow(700, '-60')]).reason).toBe('no_root');
    const back = [flow(0, '-100'), flow(0, '100')];
    expect(xirr([...back, flow(700, '-5'), flow(700, '5')]).reason).toBe('no_root');
    // Every rate fits these. The solver before gave the one it started from, 10%.
    expect(xirr([...back, flow(700, '0')]).reason).toBe('no_root');
  });
  it('keep the reasons of a zero: neither sign, and a payment of nothing is still a payment', () => {
    expect(xirr([flow(0, '0'), flow(365, '60')]).reason).toBe('same_sign');
    // A contribution of zero travels as a negative zero (`toSignedFlows`).
    for (const day of [365, 3830]) {
      expect(xirr([flow(0, '-0'), flow(day, '60')]).reason).toBe('no_root');
    }
  });
});

describe('rates close together', () => {
  /** Flows so many days apart that come to nothing at each of the rates, and at no other. */
  const meeting = (apart: number, rates: readonly string[]): CashFlow[] => {
    // The product of (factor - factor at the rate) over the rates, multiplied out by its powers.
    const zero = wide('0');
    const amounts = rates.reduce(
      (powers, rate) => {
        const at = wide(rate).plus(1).pow(wide('-1').times(apart).div(365));
        return [...powers, zero].map((of, i) => (powers[i - 1] ?? zero).minus(of.times(at)));
      },
      [wide('1')],
    );
    return amounts.map((amount, i) => flow(i * apart, amount.times(1_000_000).toFixed(40)));
  };

  // Between these rates what comes in and what goes out differ by less than a trillionth. Read as
  // no difference, two of three rates went unseen and the third was given, and of two neither was.
  it.each([
    [1, ['-0.02', '0.0005', '0.02']],
    [7, ['-0.005', '0.0005', '0.005']],
    [30, ['-0.001', '0.0005', '0.0015']],
    [365, ['0.1000999', '0.1001001']],
    [365, ['2.4999999', '2.5000001']],
  ])('are told apart where one looked at lies between: %i days, %j', (apart, rates) => {
    const flows = meeting(apart, rates);
    expect(xirrBefore(flows).reason).toBe('multiple_irr');
    expect(xirr(flows).reason).toBe('multiple_irr');
  });
  it('leave no sign where one of them is itself looked at, whatever rounding makes of it', () => {
    // Nothing is left at -79.99%, -75.99% and so on, so the rates looked at on either side decide.
    // They have the same sign, as they have around any two rates between them: neither is seen.
    for (let looked = -7999; looked < 20_000; looked += 400) {
      for (const beside of [looked - 4, looked + 4]) {
        const two = [`${looked}e-4`, `${beside}e-4`];
        for (const apart of [1, 365]) {
          expect(xirr(meeting(apart, two)).reason).toBe('no_root');
          const { value } = xirr(meeting(apart, [...two, '-0.85']));
          expect(value!.plus('0.85').abs().toNumber()).toBeLessThan(1e-12);
        }
      }
    }
  });
  it('give one that stands alone to twelve places, however flat the value lies there', () => {
    // The other two lie between the same two rates looked at, and are not seen. The middle of a
    // tenth of a point was within the tolerance here, so 84.52% came out as 84.56%.
    const { value } = xirr(meeting(1, ['0.8452', '0.8472', '0.8473']));
    expect(value!.minus('0.8452').abs().toNumber()).toBeLessThan(1e-12);
  });
  it('are what a look at every rate would find', () => {
    // Rates to seven places around 10%, about every other one among those looked at.
    const looked = [971_000, 981_000, 991_000, 1_001_000, 1_011_000, 1_021_000];
    const near = fc.oneof(
      fc.constantFrom(...looked.slice(1, -1)),
      fc.integer({ min: 980_001, max: 1_019_999 }),
    );
    const rate = (n: number): string => `${n}e-7`;
    const seen = [0, 0, 0];
    fc.assert(
      fc.property(
        fc.constantFrom(1, 7, 30, 91, 365),
        fc.uniqueArray(near, { minLength: 1, maxLength: 4 }),
        (apart, roots) => {
          // The sign turns at each of them, and a rate looked at that is one of them has none.
          const signs = looked
            .filter((at) => !roots.includes(at))
            .map((at) => roots.filter((root) => root < at).length % 2);
          const turns = signs.filter((sign, i) => i > 0 && sign !== signs[i - 1]).length;
          seen[Math.min(turns, 2)]! += 1;
          const { value, reason } = xirr(meeting(apart, roots.map(rate)));
          expect(reason).toBe(turns === 0 ? 'no_root' : turns === 1 ? undefined : 'multiple_irr');
          if (value === null) return;
          const off = roots.map((root) => value.minus(rate(root)).abs().toNumber());
          expect(Math.min(...off)).toBeLessThan(1e-12);
        },
      ),
      { numRuns: 250, seed: 91 },
    );
    // None, one and several: the property was put to all three.
    for (const times of seen) expect(times).toBeGreaterThan(10);
  });
});

describe('spans of a lifetime', () => {
  it('are searched as any other: no number runs out of its range', () => {
    // A hundred years at -99.99% is a factor of 10 to the 400th.
    const century = [flow(0, '100'), flow(29_220, '-50'), flow(34_700, '10'), flow(36_525, '-900')];
    const { value } = xirr(century);
    expect(rootWithin(century, value!, lastDigit(value!))).toBe(true);
    const two = xirr([flow(0, '-10'), flow(18_250, '900'), flow(36_500, '-500')]);
    expect(two.reason).toBe('multiple_irr');
  });
});

describe('the options of xirr', () => {
  const flows = [flow(0, '-100'), flow(800, '30'), flow(1500, '110')];
  const plain = xirr(flows).value!;
  it('start inside the bracket from a rate given, and take no notice of one that is not', () => {
    for (const initialGuess of ['0.09', '0.0001', '99', '-1', '-7', '100000', 'NaN']) {
      expect(xirr(flows, { initialGuess }).value!.eq(plain)).toBe(true);
    }
    expect(() => xirr(flows, { initialGuess: 'ten percent' })).toThrow();
  });
  it('take a rate given that is the root itself, even where nothing says which way to go', () => {
    const { value, iterations } = xirr(flat(1000, 1), { initialGuess: '0' });
    expect(value!.toString()).toBe('0');
    expect(iterations).toBe(1);
  });
  it('give up after the steps allowed, with the reason', () => {
    for (const maxIterations of [0, 1]) {
      const stopped = xirr(flows, { maxIterations });
      expect(stopped).toMatchObject({ value: null, reason: 'no_convergence', shortPeriod: false });
    }
  });
  it('end at a tolerance nothing can meet: the steps grow too short to tell apart', () => {
    expect(xirr(flows, { tolerance: '0' }).value!.eq(plain)).toBe(true);
    const { value } = xirr(flat(1000, 1.2), { tolerance: '0' });
    expect(value!.minus('0.2').abs().toNumber()).toBeLessThan(1e-12);
  });
});

describe('what xirr refuses', () => {
  it('is a date or an amount that is none, once there are two flows to set against each other', () => {
    const bad: CashFlow = { date: '2020-02-30', amount: '5' };
    expect(xirr([bad]).reason).toBe('insufficient_flows');
    expect(() => xirr([flow(0, '-5'), bad])).toThrow(/invalid calendar date/);
    expect(() => xirr([flow(0, 'five')])).toThrow();
    expect(() => xirr([flow(0, '-5'), { date: on(9), amount: 6 as unknown as string }])).toThrow(
      /JS numbers/,
    );
  });
});

describe('the search for where a rate lies', () => {
  /** The rates looked at (docs/08 section 3), all of them. */
  const rates = [
    ...Array.from({ length: 3001 }, (_, i) => -0.9999 + i * 0.001),
    ...Array.from({ length: 392 }, (_, i) => 2.25 + i * 0.25),
  ];
  const sideOf = (flows: readonly (readonly [day: number, amount: number])[]): Side => {
    const days = [...flows].sort(([a], [b]) => b - a).map(([day, size]) => ({ day, size }));
    return { first: days[days.length - 1]!.day, last: days[0]!.day, days };
  };
  /** Between which of the rates the sign changes, with a look at every one of them. */
  const atEveryRate = (inflows: Side, outflows: Side): number[] => {
    const worth = (side: Side, rate: number): number =>
      side.days.reduce((sum, { day, size }) => sum + size * (1 + rate) ** ((2000 - day) / 365), 0);
    const above = rates.map((rate) => worth(inflows, rate) > worth(outflows, rate));
    return above.flatMap((now, i) => (i > 0 && now !== above[i - 1] ? [rates[i]!] : []));
  };

  it('finds a rate that is itself looked at: nothing left there is no sign, and the next look has one', () => {
    // Four times the money in a year is 300%, which is one of the rates.
    const found = crossings(sideOf([[365, 4]]), sideOf([[0, 1]]), 365, () => 0);
    expect(found).toHaveLength(1);
    expect(Math.expm1(found[0]!.from * 365)).toBeLessThan(2.999);
    expect(Math.expm1(found[0]!.to * 365)).toBeCloseTo(3.25, 10);
  });
  it('passes over no change of sign that a look at every rate would see', () => {
    const day = fc.integer({ min: 0, max: 4000 });
    const side = fc
      .uniqueArray(day, { minLength: 1, maxLength: 8 })
      .chain((days) =>
        fc.tuple(
          ...days.map((d) => fc.tuple(fc.constant(d), fc.integer({ min: 1, max: 1_000_000 }))),
        ),
      );
    const seen = [0, 0, 0];
    fc.assert(
      fc.property(side, side, (coming, going) => {
        const [inflows, outflows] = [sideOf(coming), sideOf(going)];
        const found = crossings(inflows, outflows, 365, () => expect.unreachable('so near zero'));
        const expected = atEveryRate(inflows, outflows);
        expect(found.map(({ to }) => Math.expm1(to * 365).toFixed(6))).toEqual(
          expected.map((rate) => rate.toFixed(6)),
        );
        for (const { from, to } of found) expect(from).toBeLessThan(to);
        seen[Math.min(found.length, 2)]! += 1;
      }),
      { numRuns: 400, seed: 91 },
    );
    // None, one and several: the property was put to all three.
    for (const times of seen) expect(times).toBeGreaterThan(10);
  });
});

describe('npv', () => {
  it('is zero at the rate xirr gives and has the sign of the flows at a rate of zero', () => {
    const flows = pool(60, 3);
    expect(npv(flows, xirr(flows).value!).abs().toNumber()).toBeLessThan(1e-20);
    const sum = flows.reduce((total, f) => total.plus(D(f.amount)), D('0'));
    expect(npv(flows, D('0')).eq(sum)).toBe(true);
  });
});
