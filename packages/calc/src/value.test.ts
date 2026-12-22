import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import {
  D,
  ZERO,
  addDays,
  latestLocked,
  pooledFigures,
  pooledOnDate,
  positionOnDate,
  reportedAsItTravels,
  returnFlows,
  totalGain,
  valueOnDate,
  xirr,
} from './index.js';
import type { Decimal, FlowKind, PositionOnDateInput, TypedCashFlow, ValuedMark } from './index.js';

/**
 * Property and unit tests for a position's value and its cash on one date (docs/08 section 2,
 * "Value on a date"). Golden fixture 54 pins the worked examples; these pin what holds for any
 * mark and any cash after it.
 */

const START = '2020-01-15';
const MARK = '2023-09-30';
const AS_OF = '2023-12-22';

const cents = (min: number, max: number): fc.Arbitrary<string> =>
  fc.integer({ min: min * 100, max: max * 100 }).map((c) => D(String(c)).div(100).toFixed(2));

const OUT: readonly FlowKind[] = ['contribution', 'fee', 'expense'];
const flow = (from: number, to: number): fc.Arbitrary<TypedCashFlow> =>
  fc
    .record({
      day: fc.integer({ min: from, max: to }),
      kind: fc.constantFrom<FlowKind>(
        'contribution',
        'distribution',
        'interest',
        'principal',
        'recallable',
        'fee',
        'expense',
      ),
      size: cents(1, 3_000_000),
    })
    .map(({ day, kind, size }) => ({
      date: addDays(MARK, day),
      kind,
      amount: OUT.includes(kind) ? `-${size}` : size,
    }));

const first: fc.Arbitrary<TypedCashFlow> = cents(1_000_000, 40_000_000).map((size) => ({
  date: START,
  kind: 'contribution',
  amount: `-${size}`,
}));
/** Flows from the first contribution to the day of the mark, and flows after it up to the as-of date. */
const before = fc
  .tuple(first, fc.array(flow(-1200, 0), { maxLength: 6 }))
  .map(([a, b]) => [a, ...b]);
const after = fc.array(flow(1, 83), { maxLength: 6 });
const locked = (fairValue: string, periodEnd = MARK): ValuedMark => ({
  periodEnd,
  state: 'Locked',
  fairValue,
});

const at = (
  flows: readonly TypedCashFlow[],
  marks: readonly ValuedMark[],
  extra: Partial<PositionOnDateInput> = {},
) => positionOnDate({ flows, marks, asOf: AS_OF, isActive: true, ...extra });

const irrOf = (p: ReturnType<typeof positionOnDate>) =>
  xirr(returnFlows(p.signed, p.reported)).value;
const gainOf = (p: ReturnType<typeof positionOnDate>): Decimal | null =>
  p.nav === null ? null : totalGain(p.totals.distributions!, p.nav, p.totals.contributions!);

describe('positionOnDate (docs/08 section 2, Value on a date)', () => {
  it('cash after the mark makes no gain and no loss while the mark can hold it', () => {
    fc.assert(
      fc.property(before, after, cents(0, 60_000_000), (early, late, mark) => {
        const whole = at([...early, ...late], [locked(mark)]);
        fc.pre(!whole.reported!.usedUp);
        const onTheDay = at(early, [locked(mark)], { asOf: MARK });
        expect(gainOf(whole)!.eq(gainOf(onTheDay)!)).toBe(true);
      }),
      { numRuns: 300 },
    );
  });

  it('the IRR is the one on the day of the mark, whatever the cash and the days since', () => {
    fc.assert(
      fc.property(before, after, cents(1, 60_000_000), (early, late, mark) => {
        const whole = at([...early, ...late], [locked(mark)]);
        fc.pre(!whole.reported!.usedUp);
        const onTheDay = at(early, [locked(mark)], { asOf: MARK });
        expect(irrOf(whole)?.toString()).toBe(irrOf(onTheDay)?.toString());
        expect(
          irrOf(at([...early, ...late], [locked(mark)], { asOf: '2024-03-15' }))?.toString(),
        ).toBe(irrOf(onTheDay)?.toString());
      }),
      { numRuns: 60 },
    );
  });

  it('is the mark plus what was paid in less what was received since, and never below zero', () => {
    fc.assert(
      fc.property(before, after, cents(0, 6_000_000), (early, late, mark) => {
        const { nav, reported, signed } = at([...early, ...late], [locked(mark)]);
        const sum = (kinds: readonly FlowKind[]): Decimal =>
          late
            .filter((f) => kinds.includes(f.kind))
            .reduce((acc, f) => acc.plus(D(f.amount).abs()), ZERO);
        const paidIn = sum(['contribution']);
        const received = sum(['distribution', 'interest', 'principal', 'recallable']);
        const left = D(mark).plus(paidIn).minus(received);
        expect(reported!.paidInSince.eq(paidIn)).toBe(true);
        expect(reported!.receivedSince.eq(received)).toBe(true);
        expect(reported!.usedUp).toBe(left.lt(0));
        expect(nav!.eq(left.lt(0) ? ZERO : left)).toBe(true);
        // A used-up mark is no terminal value: the cash is the whole return.
        const upTo = early.length + 1;
        expect(returnFlows(signed, reported).length).toBe(left.lt(0) ? signed.length : upTo);
      }),
      { numRuns: 300 },
    );
  });

  it('reads neither the order of the flows nor that of marks on different dates, and no mark that is not Locked or is dated later', () => {
    fc.assert(
      fc.property(
        before,
        after,
        cents(1, 60_000_000),
        cents(1, 60_000_000),
        (early, late, mark, other) => {
          const flows = [...early, ...late];
          const marks: ValuedMark[] = [
            locked(other, '2023-06-30'),
            locked(mark),
            { periodEnd: '2023-12-20', state: 'Draft', fairValue: other },
            locked(other, '2023-12-31'),
          ];
          const one = at(flows, marks);
          const two = at([...flows].reverse(), [...marks].reverse());
          expect(two.nav!.eq(one.nav!)).toBe(true);
          expect(reportedAsItTravels(two.reported)).toEqual(reportedAsItTravels(one.reported));
          expect(one.reported!.date).toBe(MARK);
          // A flow after the as-of date is not known yet.
          const later: TypedCashFlow = { date: '2023-12-23', kind: 'distribution', amount: '5.00' };
          expect(at([...flows, later], marks).nav!.eq(one.nav!)).toBe(true);
        },
      ),
      { numRuns: 100 },
    );
  });

  it('counts a mark given before the first payment from the day of that payment, and a mark of zero from its own', () => {
    const paid: TypedCashFlow[] = [
      { date: '2023-10-05', kind: 'contribution', amount: '-600.00' },
      { date: '2023-10-05', kind: 'contribution', amount: '-400.00' },
      { date: '2023-11-20', kind: 'contribution', amount: '-50.00' },
    ];
    const given = at(paid, [locked('1000.00')]);
    expect(given.reported).toMatchObject({ date: MARK, countedFrom: '2023-10-05', usedUp: false });
    expect(given.nav!.toString()).toBe('1050');
    // A fee paid earlier is no payment into the value.
    const withFee: TypedCashFlow[] = [
      { date: '2023-09-01', kind: 'fee', amount: '-5.00' },
      ...paid,
    ];
    expect(at(withFee, [locked('1000.00')]).nav!.toString()).toBe('1050');
    const nothingYet = at(paid, [locked('0.00')]);
    expect(nothingYet.reported!.countedFrom).toBe(MARK);
    expect(nothingYet.nav!.toString()).toBe('1050');
    // Before the payment there is only the mark.
    expect(at(paid, [locked('1000.00')], { asOf: '2023-10-04' }).reported!.countedFrom).toBe(MARK);
  });

  it('adds the first payment on record to a mark it cannot have been given for', () => {
    const paidAfter = (days: number, ...earlier: TypedCashFlow[]) =>
      at(
        [...earlier, { date: addDays(MARK, days), kind: 'contribution', amount: '-900.00' }],
        [locked('1000.00')],
      );
    // Within thirty days the mark is the first payment's; later than that it is not.
    expect(paidAfter(30)).toMatchObject({ reported: { countedFrom: addDays(MARK, 30) } });
    expect(paidAfter(30).nav!.toString()).toBe('1000');
    expect(paidAfter(31)).toMatchObject({ reported: { countedFrom: MARK } });
    expect(paidAfter(31).nav!.toString()).toBe('1900');
    // Money that came back before the mark came out of a payment that is not on record.
    for (const kind of ['distribution', 'interest', 'principal', 'recallable'] as const)
      expect(paidAfter(5, { date: MARK, kind, amount: '7.00' }).nav!.toString()).toBe('1900');
  });

  it('a line of zero moves nothing: no figure changes, whatever its kind and its day', () => {
    // A first payment around the mark, where its day decides what the mark was given for.
    const paid = fc.tuple(fc.integer({ min: -60, max: 31 }), cents(1_000_000, 40_000_000));
    const zeros = fc.array(
      flow(-90, 83).map((line) => ({ ...line, amount: '0.00' })),
      { minLength: 1, maxLength: 3 },
    );
    const figures = (flows: readonly TypedCashFlow[], mark: string) => {
      const p = at(flows, [locked(mark)]);
      return {
        ...pooledFigures(pooledOnDate([p])),
        missing: p.missing,
        reported: reportedAsItTravels(p.reported),
        first: p.totals.firstContributionDate,
      };
    };
    fc.assert(
      fc.property(paid, after, cents(0, 40_000_000), zeros, ([day, size], late, mark, lines) => {
        const flows: TypedCashFlow[] = [
          { date: addDays(MARK, day), kind: 'contribution', amount: `-${size}` },
          ...late,
        ];
        expect(figures([...lines, ...flows], mark)).toEqual(figures(flows, mark));
      }),
      { numRuns: 60 },
    );
    // 10,000,000.00 paid five days after a mark of as much is worth that, not twice that, and has
    // no rate: every payment is of one day.
    const call: TypedCashFlow = {
      date: '2023-10-05',
      kind: 'contribution',
      amount: '-10000000.00',
    };
    for (const kind of ['contribution', 'distribution'] as const)
      expect(
        figures([{ date: '2023-08-15', kind, amount: '0.00' }, call], '10000000.00'),
      ).toMatchObject({ nav: '10000000', grossMoic: '1', irrFlag: 'insufficient_flows' });
  });

  it('holds nothing once realized and has no value while unmarked', () => {
    const flows: TypedCashFlow[] = [
      { date: START, kind: 'contribution', amount: '-100.00' },
      { date: '2023-11-15', kind: 'distribution', amount: '130.00' },
    ];
    const realized = at(flows, [locked('120.00')], { isActive: false });
    expect(realized.nav!.isZero()).toBe(true);
    expect(realized.reported).toBeNull();
    expect(returnFlows(realized.signed, realized.reported).map((f) => String(f.amount))).toEqual([
      '-100',
      '130',
    ]);
    const unmarked = at(flows, [{ ...locked('120.00'), state: 'Approved' }]);
    expect([unmarked.nav, unmarked.reported]).toEqual([null, null]);
    expect(reportedAsItTravels(null)).toBeNull();
  });
});

describe('valueOnDate and latestLocked', () => {
  it('brings a mark the caller chose to any date on or after it, and is that mark on its own day', () => {
    const flows: TypedCashFlow[] = [
      { date: START, kind: 'contribution', amount: '-100.00' },
      { date: '2023-10-15', kind: 'distribution', amount: '30.00' },
      { date: '2023-11-15', kind: 'contribution', amount: '-10.00' },
    ];
    const value = (asOf: string) => valueOnDate(locked('120.00'), flows, asOf).value.toString();
    expect([MARK, '2023-10-14', '2023-10-15', '2023-11-15'].map(value)).toEqual([
      '120',
      '120',
      '90',
      '100',
    ]);
  });

  it('keeps the first of two Locked marks on one date and answers null for none', () => {
    const marks = [locked('2.00'), locked('1.00'), locked('9.00', '2024-01-01')];
    expect(latestLocked(marks, AS_OF)?.fairValue).toBe('2.00');
    expect(latestLocked(marks, '2023-09-29')).toBeNull();
    expect(latestLocked([], AS_OF)).toBeNull();
  });
});

describe('pooledOnDate (docs/08 section 2, a set of positions)', () => {
  const position = fc
    .tuple(before, after, cents(0, 50_000_000), fc.constantFrom('2023-06-30', MARK), fc.boolean())
    .map(([early, late, mark, dated, isActive]) =>
      at([...early, ...late], [locked(mark, dated)], { isActive }),
    );

  it('sums what its positions sum, and a pool of one is the position', () => {
    fc.assert(
      fc.property(fc.array(position, { minLength: 1, maxLength: 4 }), (positions) => {
        const pool = pooledOnDate(positions);
        const sum = (pick: (p: (typeof positions)[number]) => Decimal): Decimal =>
          positions.reduce((acc, p) => acc.plus(pick(p)), ZERO);
        expect(pool.count).toBe(positions.length);
        expect(pool.nav!.eq(sum((p) => p.nav!))).toBe(true);
        expect(pool.invested!.eq(sum((p) => p.totals.contributions!))).toBe(true);
        expect(pool.distributions!.eq(sum((p) => p.totals.distributions!))).toBe(true);
        const alone = pooledOnDate(positions.slice(0, 1));
        const own = xirr(returnFlows(positions[0]!.signed, positions[0]!.reported));
        expect(alone.grossIrr?.toString()).toBe(own.value?.toString());
      }),
      { numRuns: 60 },
    );
  });

  it('positions that each return a rate return it together, whatever the dates of their marks', () => {
    const rates = fc.integer({ min: -30, max: 60 }).map((pct) => D(String(pct)).div(100));
    const one = fc.tuple(
      cents(1_000_000, 40_000_000),
      fc.constantFrom(730, 1095),
      cents(0, 900_000),
    );
    fc.assert(
      fc.property(rates, fc.array(one, { minLength: 2, maxLength: 4 }), (rate, rows) => {
        const positions = rows.map(([paid, days, back]) => {
          // Whole years without a leap day: 2021-03-31 on, so the mark is paid x (1 + rate)^years.
          const start = '2021-03-31';
          const dated = addDays(start, days);
          const mark = D(paid).times(
            D('1')
              .plus(rate)
              .pow(days / 365),
          );
          return positionOnDate({
            flows: [
              { date: start, kind: 'contribution', amount: `-${paid}` },
              {
                date: addDays(dated, 20),
                kind: 'distribution',
                amount: D(back).div(10).toFixed(2),
              },
            ],
            marks: [{ periodEnd: dated, state: 'Locked', fairValue: mark }],
            asOf: '2024-06-30',
            isActive: true,
          });
        });
        fc.pre(positions.every((p) => !p.reported!.usedUp));
        const irr = pooledOnDate(positions).grossIrr!;
        expect(irr.minus(rate).abs().lte('1e-9')).toBe(true);
      }),
      { numRuns: 60 },
    );
  });

  it('has no value and no return over a position with no mark, and no figure over none', () => {
    const paid: TypedCashFlow[] = [{ date: START, kind: 'contribution', amount: '-100.00' }];
    const marked = at(paid, [locked('120.00')]);
    expect(pooledOnDate([marked, at(paid, [])])).toMatchObject({
      nav: null,
      grossMoic: null,
      grossIrr: null,
      irrFlag: 'no_valuation',
    });
    expect(pooledOnDate([])).toMatchObject({ count: 0, nav: null, irrFlag: 'insufficient_flows' });
  });
});

describe('xirr with every flow on one date (docs/08 section 3)', () => {
  it('has no rate, whether the flows cancel out or not', () => {
    const on = (...amounts: string[]) => xirr(amounts.map((amount) => ({ date: MARK, amount })));
    for (const result of [on('-100', '100'), on('-100', '120'), on('-100', '-20'), on('0', '0')])
      expect(result).toMatchObject({ value: null, reason: 'insufficient_flows' });
  });
});
