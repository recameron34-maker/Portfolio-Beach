import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import {
  CalcError,
  D,
  Decimal,
  PACKAGE_COLUMNS,
  clientShareTotal,
  packageTotals,
  sinceInception,
  sinceInceptionTotal,
} from './index.js';
import type { PackageColumnTotals, PackageTotalLine, SinceInceptionLine } from './index.js';

/*
 * Report package totals and since-inception figures (docs/08 section 17, decision 0031 S16). The
 * worked examples are the golden file (fixtures/52_package_totals.json); here are the properties
 * and what the rules refuse.
 */

const cents = (min: number, max: number): fc.Arbitrary<string> =>
  fc.integer({ min, max }).map((n) => D(String(n)).div(100).toFixed(2));

/** A line that rolls forward (docs/08 section 7): its gain is whatever makes it. */
const rolling = (ref: string): fc.Arbitrary<PackageTotalLine> =>
  fc
    .record({
      vehicleRef: fc.constantFrom('V-1', 'V-2', 'V-3'),
      enteredInPeriod: fc.boolean(),
      begin: cents(0, 5_000_000_000),
      contributions: cents(0, 900_000_000),
      distributions: cents(0, 900_000_000),
      end: cents(0, 5_000_000_000),
    })
    .map((r) => {
      const begin = r.enteredInPeriod ? D('0') : D(r.begin);
      return {
        ref,
        vehicleRef: r.vehicleRef,
        enteredInPeriod: r.enteredInPeriod,
        beginNav: r.enteredInPeriod ? null : r.begin,
        contributions: r.contributions,
        distributions: r.distributions,
        gainLoss: D(r.end).minus(begin).minus(r.contributions).plus(r.distributions).toFixed(2),
        endNav: r.end,
      };
    });

const lines = (max: number): fc.Arbitrary<PackageTotalLine[]> =>
  fc
    .integer({ min: 0, max })
    .chain((n) => fc.tuple(...Array.from({ length: n }, (_, i) => rolling(`INV-${i}`))));

/** Some lines with a figure taken away here and there. */
const gappy: fc.Arbitrary<PackageTotalLine[]> = lines(6).chain((ls) =>
  fc
    .array(fc.tuple(fc.nat(), fc.constantFrom(...PACKAGE_COLUMNS)), { maxLength: 4 })
    .map((holes) => {
      const out = ls.map((l) => ({ ...l }));
      for (const [i, column] of holes) if (out.length > 0) out[i % out.length]![column] = null;
      return out;
    }),
);

const shuffled = <T>(items: readonly T[]): fc.Arbitrary<T[]> =>
  fc.array(fc.nat(), { minLength: items.length, maxLength: items.length }).map((keys) =>
    items
      .map((item, i) => ({ item, key: keys[i]! }))
      .sort((a, b) => a.key - b.key)
      .map((x) => x.item),
  );

const sum = (values: readonly (string | null)[]): string | null =>
  values.some((v) => v === null)
    ? null
    : values.reduce((acc, v) => acc.plus(v!), D('0')).toFixed(2);

describe('package totals (docs/08 section 17)', () => {
  it('17.1: no total depends on the order of the lines', () => {
    fc.assert(
      fc.property(
        gappy.chain((ls) => fc.tuple(fc.constant(ls), shuffled(ls))),
        ([ls, again]) => {
          expect(packageTotals(again)).toEqual(packageTotals(ls));
        },
      ),
    );
  });

  it('17.1: a line of zeros changes no total', () => {
    fc.assert(
      fc.property(gappy, fc.constantFrom('V-1', 'V-2'), (ls, vehicleRef) => {
        const zero: PackageTotalLine = {
          ref: 'ZERO',
          vehicleRef,
          enteredInPeriod: false,
          beginNav: '0.00',
          contributions: '0.00',
          distributions: '0.00',
          gainLoss: '0.00',
          endNav: '0.00',
        };
        const before = packageTotals(ls);
        const after = packageTotals([...ls, zero]);
        expect(after.overall).toEqual(before.overall);
        for (const v of before.vehicles)
          expect(after.vehicles.find((x) => x.vehicleRef === v.vehicleRef)).toEqual(v);
      }),
    );
  });

  it('17.1: a missing addend gives a missing total that names its line, never a number', () => {
    fc.assert(
      fc.property(gappy, (ls) => {
        const { overall } = packageTotals(ls);
        for (const column of PACKAGE_COLUMNS) {
          const lacking = ls
            .filter((l) => l[column] === null && !(column === 'beginNav' && l.enteredInPeriod))
            .map((l) => l.ref)
            .sort();
          expect(overall[column].missing).toEqual(lacking);
          expect(overall[column].value === null).toBe(lacking.length > 0);
        }
      }),
    );
  });

  it('17.1: the vehicle totals sum to the overall total, and it is missing exactly when one of them is', () => {
    fc.assert(
      fc.property(gappy, (ls) => {
        const { overall, vehicles } = packageTotals(ls);
        for (const column of PACKAGE_COLUMNS) {
          const added = sum(vehicles.map((v) => v.totals[column].value));
          expect(overall[column].value === null ? null : D(overall[column].value).toFixed(2)).toBe(
            added,
          );
        }
      }),
    );
  });

  it('17.2: with nothing missing the totals roll forward to the cent', () => {
    const rolls = (t: PackageColumnTotals): boolean =>
      D(t.beginNav.value!)
        .plus(t.contributions.value!)
        .minus(t.distributions.value!)
        .plus(t.gainLoss.value!)
        .eq(t.endNav.value!);
    fc.assert(
      fc.property(lines(8), (ls) => {
        const { overall, vehicles } = packageTotals(ls);
        expect(rolls(overall)).toBe(true);
        for (const v of vehicles) expect(rolls(v.totals)).toBe(true);
      }),
    );
  });

  it('17.3: the client total is the sum of the client lines, and missing when one is', () => {
    fc.assert(
      fc.property(
        fc.array(fc.option(cents(0, 900_000_000), { nil: null, freq: 6 }), { maxLength: 6 }),
        (navs) => {
          const given = navs.map((nav, i) => ({ ref: `INV-${i}`, nav }));
          const answer = clientShareTotal(given);
          expect(answer.missing).toEqual(given.filter((g) => g.nav === null).map((g) => g.ref));
          expect(answer.value === null ? null : D(answer.value).toFixed(2)).toBe(sum(navs) ?? null);
        },
      ),
    );
  });
});

const flow = (date: string, kind: 'contribution' | 'distribution', amount: string) => ({
  date,
  kind,
  amount,
});

const sinceLine = (ref: string): fc.Arbitrary<SinceInceptionLine> =>
  fc.record({
    ref: fc.constant(ref),
    endNav: fc.option(cents(0, 900_000_000), { nil: null, freq: 6 }),
    flows: fc.array(
      fc.record({
        date: fc.integer({ min: 0, max: 2500 }).map((d) => {
          const day = new Date(Date.UTC(2020, 0, 1) + d * 86_400_000);
          return day.toISOString().slice(0, 10);
        }),
        kind: fc.constantFrom('contribution' as const, 'distribution' as const, 'fee' as const),
        amount: cents(1, 500_000_000),
      }),
      { maxLength: 5 },
    ),
  });

describe('since inception (docs/08 section 17)', () => {
  const PERIOD = '2026-06-30';

  it('17.4: total value is distributions plus end NAV, and a missing end NAV leaves only the sums', () => {
    fc.assert(
      fc.property(sinceLine('L-1'), (line) => {
        const answer = sinceInception(line, PERIOD);
        if (line.endNav === null) {
          expect(answer).toMatchObject({
            totalValue: null,
            grossMoic: null,
            grossIrr: null,
            moicReason: 'no_end_nav',
            irrFlag: 'no_valuation',
            missing: ['L-1'],
          });
        } else {
          expect(D(answer.totalValue!).eq(D(answer.distributions).plus(line.endNav))).toBe(true);
          expect(answer.missing).toEqual([]);
          expect(answer.grossMoic === null).toBe(D(answer.invested).isZero());
        }
      }),
    );
  });

  it("17.5: the pooled figures of one line are that line's, and no answer depends on the order", () => {
    fc.assert(
      fc.property(fc.tuple(sinceLine('L-1'), sinceLine('L-2'), sinceLine('L-3')), ([a, b, c]) => {
        expect(sinceInceptionTotal([a], PERIOD)).toEqual(sinceInception(a, PERIOD));
        const reversed = { ...a, flows: [...a.flows].reverse() };
        expect(sinceInception(reversed, PERIOD)).toEqual(sinceInception(a, PERIOD));
        expect(sinceInceptionTotal([c, a, b], PERIOD)).toEqual(
          sinceInceptionTotal([a, b, c], PERIOD),
        );
      }),
    );
  });

  it('17.5: the sums of the lines are the sums in total', () => {
    fc.assert(
      fc.property(fc.tuple(sinceLine('L-1'), sinceLine('L-2')), ([a, b]) => {
        const [x, y, t] = [
          sinceInception(a, PERIOD),
          sinceInception(b, PERIOD),
          sinceInceptionTotal([a, b], PERIOD),
        ];
        expect(D(t.invested).eq(D(x.invested).plus(y.invested))).toBe(true);
        expect(D(t.distributions).eq(D(x.distributions).plus(y.distributions))).toBe(true);
        if (t.totalValue !== null)
          expect(D(t.totalValue).eq(D(x.totalValue!).plus(y.totalValue!))).toBe(true);
        else expect([x.totalValue, y.totalValue]).toContain(null);
      }),
    );
  });
});

describe('what section 17 refuses', () => {
  const code = (run: () => unknown): string | null => {
    try {
      run();
    } catch (error) {
      if (error instanceof CalcError) return error.code;
      throw error;
    }
    return null;
  };
  const line: PackageTotalLine = {
    ref: 'INV-1',
    vehicleRef: 'V-1',
    enteredInPeriod: false,
    beginNav: '1.00',
    contributions: '0.00',
    distributions: '0.00',
    gainLoss: '0.00',
    endNav: '1.00',
  };

  it('refuses a figure that is not a decimal, given as text or as a number object', () => {
    expect(code(() => packageTotals([{ ...line, endNav: '1,000.00' }]))).toBe(
      'invalid_package_input',
    );
    expect(code(() => packageTotals([{ ...line, gainLoss: new Decimal('NaN') }]))).toBe(
      'invalid_package_input',
    );
    // A figure given as a decimal object is read like its text; the library's own D() never makes
    // a NaN, so the raw constructor makes one here.
    expect(packageTotals([{ ...line, endNav: D('2.50') }]).overall.endNav.value).toBe('2.5');
  });

  it('refuses a flow of no known kind and a flow with no amount', () => {
    const bad = (f: unknown): SinceInceptionLine => ({
      ref: 'L-1',
      endNav: '1.00',
      flows: [f as SinceInceptionLine['flows'][number]],
    });
    expect(
      code(() =>
        sinceInception(bad({ date: '2026-01-01', kind: 'gift', amount: '1' }), '2026-06-30'),
      ),
    ).toBe('invalid_package_input');
    expect(
      code(() =>
        sinceInception(
          bad({ date: '2026-01-01', kind: 'contribution', amount: null }),
          '2026-06-30',
        ),
      ),
    ).toBe('invalid_package_input');
    // A flow of a known kind is read whatever its date, then left out after the period end.
    expect(
      sinceInception(bad(flow('2026-07-01', 'contribution', '-5.00')), '2026-06-30').invested,
    ).toBe('0');
  });
});
