import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import {
  D,
  ZERO,
  addDays,
  latestLocked,
  movedBetween,
  poolCoverage,
  pooledFigures,
  pooledOnDate,
  positionOnDate,
  positionValue,
  reportedAsItTravels,
  returnFlows,
  statesInvestment,
  totalGain,
  valueOnDate,
  xirr,
} from './index.js';
import type {
  Decimal,
  FlowKind,
  PositionOnDateInput,
  StatedTotals,
  TypedCashFlow,
  ValuedMark,
} from './index.js';

/**
 * Property and unit tests for a position's value and its cash on one date (docs/08 section 2,
 * "Value on a date" and "After a sale"). Golden fixtures 54 and 55 pin the worked examples; these
 * pin what holds for any mark, any cash after it and any day of a sale.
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
) => positionOnDate({ flows, marks, asOf: AS_OF, exitDate: null, ...extra });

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

  it('holds nothing once sold and paid, and has no value while unmarked', () => {
    const flows: TypedCashFlow[] = [
      { date: START, kind: 'contribution', amount: '-100.00' },
      { date: '2023-11-15', kind: 'distribution', amount: '130.00' },
    ];
    const sold = at(flows, [locked('120.00')], { exitDate: '2023-11-15' });
    expect(sold.nav!.isZero()).toBe(true);
    expect(sold.reported).toBeNull();
    expect(returnFlows(sold.signed, sold.reported).map((f) => String(f.amount))).toEqual([
      '-100',
      '130',
    ]);
    const unmarked = at(flows, [{ ...locked('120.00'), state: 'Approved' }]);
    expect([unmarked.nav, unmarked.reported]).toEqual([null, null]);
    expect(reportedAsItTravels(null)).toBeNull();
  });
});

describe('a position after its sale (docs/08 section 2, After a sale)', () => {
  /** Sold sixteen days after the mark. */
  const SOLD = '2023-10-16';
  const PAID: TypedCashFlow = { date: START, kind: 'contribution', amount: '-1000000.00' };
  const backOf = (flows: readonly TypedCashFlow[]): Decimal =>
    flows
      .filter((f) => !OUT.includes(f.kind))
      .reduce((acc, f) => acc.plus(D(f.amount).abs()), ZERO);
  /** 1,000,000.00 was paid in, as stated, and this came back. */
  const said = (asOf: string, distributions: string | null): StatedTotals => ({
    asOf,
    source: 'capital_account',
    paidIn: '1000000.00',
    cost: null,
    distributions,
    recallable: null,
    unfunded: null,
  });

  it('an exit date alone makes no gain and no loss: it says nothing until the sale is paid or 90 days are over', () => {
    fc.assert(
      fc.property(
        before,
        fc.array(flow(1, 15), { maxLength: 4 }),
        cents(1, 60_000_000),
        fc.integer({ min: 0, max: 90 }),
        fc.integer({ min: 91, max: 900 }),
        (early, late, mark, soon, later) => {
          const flows = [...early, ...late];
          const held = at(flows, [locked(mark)], { asOf: addDays(SOLD, soon) });
          const { amount, paidInSince, receivedSince } = held.reported!;
          // Half of what was there came back before the day of the sale: that is the sale's money.
          const paid = receivedSince.times(2).gte(amount.plus(paidInSince));
          const sold = at(flows, [locked(mark)], {
            asOf: addDays(SOLD, soon),
            exitDate: SOLD,
          });
          if (paid)
            expect([sold.nav!.toString(), sold.reported, sold.missing]).toEqual(['0', null, null]);
          else expect(sold).toEqual(held);
          const over = at(flows, [locked(mark)], {
            asOf: addDays(SOLD, later),
            exitDate: SOLD,
          });
          expect(over.nav!.isZero()).toBe(true);
          expect(over.missing).toEqual(paid ? null : { shownBy: 'sale', date: SOLD });
          expect(gainOf(paid ? over : held)).not.toBeNull();
        },
      ),
      { numRuns: 200 },
    );
  });

  it('sold at its last value, it is worth the same before the money comes and after, however late', () => {
    fc.assert(
      fc.property(
        before,
        cents(1, 60_000_000),
        fc.integer({ min: 1, max: 700 }),
        (early, mark, days) => {
          const paidOn = addDays(SOLD, days);
          const price: TypedCashFlow = { date: paidOn, kind: 'distribution', amount: mark };
          const on = (asOf: string) =>
            at([...early, price], [locked(mark)], { asOf, exitDate: SOLD });
          const [waiting, there] = [on(addDays(paidOn, -1)), on(paidOn)];
          expect(waiting.missing).toBeNull();
          expect(waiting.nav!.eq(mark)).toBe(true);
          expect([there.nav!.toString(), there.reported]).toEqual(['0', null]);
          expect(gainOf(there)!.eq(gainOf(waiting)!)).toBe(true);
        },
      ),
      { numRuns: 100 },
    );
  });

  it('sold at its last value and paid in parts within the 90 days, it makes no gain and no loss on any day', () => {
    const part = fc.record({ size: cents(1, 20_000_000), day: fc.integer({ min: 0, max: 90 }) });
    fc.assert(
      fc.property(
        before,
        fc.array(part, { minLength: 1, maxLength: 5 }),
        fc.integer({ min: 0, max: 400 }),
        (early, parts, days) => {
          const price = parts.reduce((sum, { size }) => sum.plus(size), ZERO).toFixed(2);
          const flows = parts.map(({ size, day }): TypedCashFlow => ({
            date: addDays(SOLD, day),
            kind: 'distribution',
            amount: size,
          }));
          const on = (asOf: string) =>
            at([...early, ...flows], [locked(price)], { asOf, exitDate: SOLD });
          expect(gainOf(on(addDays(SOLD, days)))!.eq(gainOf(on(MARK))!)).toBe(true);
        },
      ),
      { numRuns: 200 },
    );
  });

  it('what is still owed is the mark given since, brought to the day, and never below zero', () => {
    fc.assert(
      fc.property(before, after, cents(0, 6_000_000), (early, late, owed) => {
        const sold = at([...early, ...late], [locked('5000000.00', '2023-06-30'), locked(owed)], {
          exitDate: '2023-08-15',
        });
        const held = at([...early, ...late], [locked(owed)]);
        expect(sold.nav!.eq(held.nav!)).toBe(true);
        // Once nothing is left there is no value for an IRR to end in, and nothing is used up.
        expect(sold.reported).toEqual(held.nav!.isZero() ? null : held.reported);
        expect(sold.missing).toBeNull();
      }),
      { numRuns: 200 },
    );
  });

  it('a value of zero given on the sale or after it settles it, however little was received', () => {
    fc.assert(
      fc.property(
        before,
        cents(1, 60_000_000),
        fc.integer({ min: 0, max: 400 }),
        fc.integer({ min: 0, max: 400 }),
        (early, mark, given, more) => {
          const day = addDays(SOLD, given);
          const settled = at(early, [locked(mark), locked('0.00', day)], {
            asOf: addDays(day, more),
            exitDate: SOLD,
          });
          expect([settled.nav!.toString(), settled.reported, settled.missing]).toEqual([
            '0',
            null,
            null,
          ]);
          expect(settled.totals.distributions!.eq(backOf(early))).toBe(true);
        },
      ),
      { numRuns: 100 },
    );
  });

  it('reads neither the order of the payments nor that of marks on different dates', () => {
    fc.assert(
      fc.property(
        before,
        after,
        cents(0, 60_000_000),
        cents(0, 60_000_000),
        fc.integer({ min: -120, max: 80 }),
        (early, late, mark, other, sold) => {
          const flows = [...early, ...late];
          const marks = [
            locked(other, '2023-06-30'),
            locked(mark),
            { ...locked(other, '2023-12-15'), state: 'In Review' as const },
          ];
          const exitDate = addDays(MARK, sold);
          const one = at(flows, marks, { exitDate });
          const two = at([...flows].reverse(), [...marks].reverse(), { exitDate });
          expect(two.nav?.toString()).toBe(one.nav?.toString());
          expect(two.missing).toEqual(one.missing);
          expect(reportedAsItTravels(two.reported)).toEqual(reportedAsItTravels(one.reported));
          expect(one.nav!.gte(0)).toBe(true);
          expect(one.reported === null).toBe(one.nav!.isZero());
        },
      ),
      { numRuns: 200 },
    );
  });

  it('knows what was paid in, and nothing of what came back, while what the sale brought is missing', () => {
    const interest: TypedCashFlow = { date: '2023-10-20', kind: 'interest', amount: '5000.00' };
    const open = at([PAID, interest], [locked('1200000.00')], {
      asOf: '2024-06-30',
      exitDate: SOLD,
    });
    expect(open).toMatchObject({
      payments: 'missing',
      missing: { shownBy: 'sale', date: SOLD },
      totals: { distributions: null, recallable: null, firstContributionDate: START },
    });
    expect(open.totals.contributions!.toString()).toBe('1000000');
    expect(pooledOnDate([open])).toMatchObject({ grossMoic: null, irrFlag: 'payments_missing' });
    // What shows that a payment before the sale is missing is named first.
    const noCall = at([interest], [locked('1200000.00')], { asOf: '2024-06-30', exitDate: SOLD });
    expect(noCall.missing).toEqual({ shownBy: 'receipt', date: '2023-10-20' });
    expect(noCall.totals.contributions).toBeNull();
  });

  it('leaves what was paid in open as well where nothing is on record by the day of the sale', () => {
    const shown = (asOf: string, extra: Partial<PositionOnDateInput> = {}) => {
      const p = at(extra.flows ?? [], extra.marks ?? [], { asOf, exitDate: SOLD, ...extra });
      const { contributions, distributions } = p.totals;
      const sums = [contributions, distributions, p.nav].map((sum) => sum?.toString() ?? null);
      return [p.payments, p.missing, ...sums];
    };
    const byTheSale = { shownBy: 'exit', date: SOLD };
    // Until then it is as any position that nobody has paid for yet.
    expect(shown(addDays(SOLD, -1))).toEqual(['dated', null, '0', '0', null]);
    // Nobody sells what was never paid for. Nor can anybody say that the price came: the value
    // waits for it 90 days, as it does beside a payment.
    for (const day of [0, 90])
      expect(shown(addDays(SOLD, day))).toEqual(['missing', byTheSale, null, null, null]);
    expect(shown(addDays(SOLD, 91))).toEqual(['missing', byTheSale, null, null, '0']);
    // A value of zero says that nothing is owed, and a payment after the sale what that one was.
    expect(shown(AS_OF, { marks: [locked('0.00', '2023-11-30')] })).toEqual([
      'missing',
      byTheSale,
      null,
      null,
      '0',
    ]);
    const late: TypedCashFlow = { date: addDays(SOLD, 20), kind: 'contribution', amount: '-50.00' };
    expect(shown(AS_OF, { flows: [late] })).toEqual(['missing', byTheSale, null, null, null]);
    // Money received by the day is named before it, and a statement that says more by either name.
    const back: TypedCashFlow = { date: addDays(SOLD, 20), kind: 'distribution', amount: '900.00' };
    expect(shown(AS_OF, { flows: [back] })[1]).toEqual({ shownBy: 'receipt', date: back.date });
    expect(shown(AS_OF, { statements: [said('2024-03-31', '0.00')] })[1]).toEqual({
      shownBy: 'statement',
      date: '2024-03-31',
    });
  });

  it('leaves what was paid for it open from its day on, whatever else is on record', () => {
    const marks = fc.array(
      fc
        .tuple(
          fc.integer({ min: -900, max: 400 }),
          fc.constantFrom('Locked', 'Draft'),
          cents(0, 60_000_000),
        )
        .map(([day, state, fairValue]) => ({ periodEnd: addDays(MARK, day), state, fairValue })),
      { maxLength: 3 },
    );
    fc.assert(
      fc.property(
        fc.array(flow(-900, 400), { maxLength: 6 }),
        marks,
        first,
        fc.integer({ min: 0, max: 900 }),
        (flows, values, paid, days) => {
          const on = { asOf: addDays(SOLD, days), exitDate: SOLD };
          const others = flows.filter((f) => f.kind !== 'contribution' || f.date > SOLD);
          const bare = at(others, values, on);
          expect([bare.payments, bare.totals.contributions]).toEqual(['missing', null]);
          expect(bare.missing!.date <= on.asOf).toBe(true);
          // Once a payment into it before anything else is there, only the price can be missing.
          const known = at([paid, ...others], values, on);
          expect(known.totals.contributions).not.toBeNull();
          expect([undefined, 'sale']).toContain(known.missing?.shownBy);
        },
      ),
      { numRuns: 300 },
    );
  });

  it('takes the word of a statement of the day of a sale or later that nothing was paid in', () => {
    const nothing = (day: string): StatedTotals => ({ ...said(day, '0.00'), paidIn: '0.00' });
    const shown = (day: string) => {
      const p = at([], [], { asOf: AS_OF, exitDate: SOLD, statements: [nothing(day)] });
      return [p.missing, p.totals.contributions?.toString() ?? null, p.nav?.toString() ?? null];
    };
    expect(shown(SOLD)).toEqual([null, '0', '0']);
    // One given before it stands behind nothing that comes later.
    expect(shown(addDays(SOLD, -1))).toEqual([{ shownBy: 'exit', date: SOLD }, null, null]);
  });

  it('is in no multiple of a pool while nothing says what was paid for it', () => {
    const whole = at(
      [
        { date: '2020-06-30', kind: 'contribution', amount: '-2000000.00' },
        { date: '2023-06-30', kind: 'distribution', amount: '5000000.00' },
      ],
      [],
      { exitDate: '2023-06-30' },
    );
    const bare = at([], [], { exitDate: '2022-12-31' });
    expect(pooledOnDate([whole, bare])).toMatchObject({
      count: 2,
      grossMoic: null,
      grossIrr: null,
      irrFlag: 'payments_missing',
    });
    const over = poolCoverage([whole, bare])!;
    expect(over).toMatchObject({ withoutValue: 0, withoutPayments: 1, withoutDistributions: 0 });
    expect(over.multiplesOver).toMatchObject({ count: 1, grossMoic: '2.5' });
    expect(over.irrOver).toMatchObject({ count: 1 });
  });

  it('stands past the 90 days while something later shows that the sale was still open', () => {
    const owed = (marks: ValuedMark[], flows: TypedCashFlow[], statements: StatedTotals[] = []) => {
      const all = [locked('1200000.00'), ...marks];
      const p = at([PAID, ...flows], all, { asOf: '2024-03-31', exitDate: SOLD, statements });
      return [p.nav!.toString(), p.missing?.shownBy ?? null];
    };
    const paid = (amount: string): TypedCashFlow[] => [
      { date: '2024-06-14', kind: 'distribution', amount },
    ];
    expect(owed([], [])).toEqual(['0', 'sale']);
    // Money that pays it, and not a last dividend.
    expect(owed([], paid('1300000.00'))).toEqual(['1200000', null]);
    expect(owed([], paid('119999.99'))).toEqual(['0', 'sale']);
    // A value of what was still owed.
    expect(owed([locked('1250000.00', '2024-06-30')], [])).toEqual(['1200000', null]);
    // A total given once the 90 days were over that has nothing back, and the price of it in a later one.
    const price = said('2024-12-31', '1300000.00');
    for (const day of ['2024-01-15', '2024-03-31', '2024-06-30'])
      expect(owed([], [], [said(day, '0.00'), price])).toEqual(['1200000', null]);
    // Without the first of them, with one of the 90 days or a silent one, nobody says that it was
    // open so long: the price came at some time, and where it is on record nobody sees.
    expect(owed([], [], [price])).toEqual(['0', 'statement']);
    for (const before of [said('2024-01-14', '0.00'), said('2024-03-31', null)])
      expect(owed([], [], [before, price])).toEqual(['0', 'sale']);
  });

  it('is settled past the 90 days by a total given since them, and by a value of zero whenever given', () => {
    const owed = (marks: ValuedMark[], statements: StatedTotals[] = []) => {
      const all = [locked('1200000.00'), ...marks];
      const p = at([PAID], all, { asOf: '2024-03-31', exitDate: SOLD, statements });
      const received = p.totals.distributions?.toString() ?? null;
      return [p.nav!.toString(), received, p.missing?.shownBy ?? null];
    };
    expect(owed([])).toEqual(['0', null, 'sale']);
    expect(owed([], [said('2024-03-31', '0.00')])).toEqual(['0', '0', null]);
    // That nothing was to come is no reason to show the last value for longer, however late it is said.
    for (const day of ['2024-06-30', '2030-03-31'])
      expect(owed([locked('0.00', day)])).toEqual(['0', '0', null]);
    expect(owed([{ ...locked('0.00', '2024-06-30'), state: 'Draft' }])).toEqual([
      '0',
      null,
      'sale',
    ]);
    // Beside a total that has the price of it, it says that it was paid, and nobody when.
    const statements = [said('2023-12-31', null), said('2024-12-31', '1300000.00')];
    expect(owed([locked('0.00', '2024-12-31')], statements)).toEqual(['0', null, 'sale']);
  });

  it('stays paid when a later statement is silent on what was received, or on what was paid in', () => {
    const shown = (statements: StatedTotals[], asOf: string, flows: TypedCashFlow[]) => {
      const marks = [locked('1200000.00')];
      const { nav, totals, missing } = at(flows, marks, { asOf, exitDate: SOLD, statements });
      return [nav!.toString(), totals.distributions?.toString() ?? null, missing?.shownBy ?? null];
    };
    const october = (back: string) => said('2023-10-31', back);
    const silent: StatedTotals = { ...said('2023-12-31', null), source: 'schedule' };
    const onlyBack: StatedTotals = { ...said('2023-12-31', '1300000.00'), paidIn: null };
    // Within the 90 days and after them, whether or not the purchase is on record. What was
    // received is open, as it is on every page: the totals that count do not have it.
    for (const flows of [[], [PAID]])
      for (const asOf of ['2023-12-31', '2024-03-31']) {
        expect(shown([october('1300000.00'), silent], asOf, flows)).toEqual(['0', null, null]);
        expect(shown([october('10000.00'), onlyBack], asOf, flows)).toEqual(['0', null, null]);
      }
    // Nor is the money of a poor sale missing again, once a total given after the 90 days had it.
    const january = said('2024-01-31', '50000.00');
    const march: StatedTotals = { ...silent, asOf: '2024-03-31' };
    expect(shown([january], '2024-03-31', [])).toEqual(['0', '50000', null]);
    expect(shown([january, march], '2024-03-31', [])).toEqual(['0', null, null]);
    // One of the 90 days had it as well: the rest could still come, and nobody says that it did.
    expect(shown([october('50000.00'), march], '2024-03-31', [])).toEqual(['0', null, 'sale']);
  });

  it('is not paid by money its last value was net of, where a later statement is silent on it', () => {
    // The totals of the day of the value had counted 800,000.00 that came ten days later. Some of
    // what was paid in is not on record, so it is the totals that count.
    const flows: TypedCashFlow[] = [
      { ...PAID, amount: '-900000.00' },
      { date: addDays(MARK, 10), kind: 'distribution', amount: '800000.00' },
    ];
    const silent: StatedTotals = { ...said('2023-12-31', null), source: 'schedule' };
    const statements = [said(MARK, '800000.00'), silent];
    const shown = (asOf: string) => {
      const marks = [locked('1200000.00')];
      const { nav, missing } = at(flows, marks, { asOf, exitDate: SOLD, statements });
      return [nav!.toString(), missing?.shownBy ?? null];
    };
    expect(shown('2023-12-30')).toEqual(['1200000', null]);
    expect(shown('2023-12-31')).toEqual(['1200000', null]);
    expect(shown('2024-03-31')).toEqual(['0', 'sale']);
  });

  it('known only as totals, a sale reads as it does with its payments on record', () => {
    const QUARTERS = ['2023-06-30', '2023-09-30', '2023-12-31', '2024-03-31', '2024-06-30'];
    fc.assert(
      fc.property(
        cents(1_000_000, 40_000_000),
        cents(1_000_000, 40_000_000),
        fc.integer({ min: 50, max: 200 }),
        fc.integer({ min: 1, max: 360 }),
        fc.integer({ min: 0, max: 200 }),
        (paid, value, price, sale, wait) => {
          const exitDate = addDays('2023-06-30', sale);
          const back = D(value).times(price).div(100).toFixed(2);
          const flows: TypedCashFlow[] = [
            { date: START, kind: 'contribution', amount: `-${paid}` },
            { date: addDays(exitDate, wait), kind: 'distribution', amount: back },
          ];
          const statements = QUARTERS.map((asOf): StatedTotals => ({
            asOf,
            source: 'schedule',
            paidIn: paid,
            cost: null,
            distributions: flows[1]!.date <= asOf ? back : '0.00',
            recallable: null,
            unfunded: null,
          }));
          const marks = QUARTERS.filter((day) => day < exitDate).map((day) => locked(value, day));
          for (const asOf of QUARTERS.slice(0, -1)) {
            // What nobody can know yet: money that comes after the last total there is.
            fc.pre(flows[1]!.date <= QUARTERS.at(-1)!);
            const recorded = at(flows, marks, { asOf, exitDate });
            const known = at([], marks, { asOf, exitDate, statements });
            expect([asOf, known.nav?.toString(), gainOf(known)?.toString()]).toEqual([
              asOf,
              recorded.nav?.toString(),
              gainOf(recorded)?.toString(),
            ]);
          }
        },
      ),
      { numRuns: 200 },
    );
  });

  it('has the money of the day in a mark of that day, and never a call of it twice', () => {
    const SOLD = '2023-09-28';
    const day = (kind: FlowKind, amount: string): TypedCashFlow => ({ date: SOLD, kind, amount });
    const flows = [PAID, day('distribution', '1440000.00'), day('contribution', '-10000.00')];
    // The last call of the day is in the mark with the money of the sale: nothing is still owed.
    const paid = at(flows, [locked('1440000.00', SOLD)], { exitDate: SOLD });
    expect([paid.nav!.toString(), paid.totals.contributions!.toString()]).toEqual(['0', '1010000']);
    // The same where only the totals of that day are known, with an earlier word on them or not.
    const totals = (fairValue: string, statements: StatedTotals[]) => {
      const p = at([], [locked(fairValue, SOLD)], { exitDate: SOLD, statements });
      return [p.nav!.toString(), gainOf(p)!.toString()];
    };
    for (const asOf of [SOLD, '2023-09-30'])
      for (const earlier of [[], [said('2023-06-30', '0.00')]]) {
        const all = [...earlier, said(asOf, '1440000.00')];
        expect([asOf, ...totals('1440000.00', all)]).toEqual([asOf, '0', '440000']);
        // A mark far below that money is what was left after it: held back, and still owed.
        expect([asOf, ...totals('140000.00', all)]).toEqual([asOf, '140000', '580000']);
      }
  });

  it('tells a mark of the investment from one that says what is still owed for it', () => {
    const SOLD = '2023-09-28';
    const received = (amount: string): TypedCashFlow[] => [
      { date: START, kind: 'contribution', amount: '-10000000' },
      { date: SOLD, kind: 'distribution', amount },
    ];
    const recorded = (flows: TypedCashFlow[]) => ({ flows, statements: [], asOf: '2024-06-30' });
    const states = (periodEnd: string, fairValue: string, flows: TypedCashFlow[] = []) =>
      statesInvestment({ periodEnd, fairValue }, SOLD, recorded(flows));
    expect(states('2023-09-27', '0')).toBe(true);
    expect(states('2023-09-29', '14000000')).toBe(false);
    // On the day itself: what it was sold for, paid that day or not, against what was left of it.
    expect(states(SOLD, '14000000')).toBe(true);
    expect(states(SOLD, '14000000', received('14400000'))).toBe(true);
    expect(states(SOLD, '7200000', received('14400000'))).toBe(true);
    expect(states(SOLD, '7199999.99', received('14400000'))).toBe(false);
    expect(states(SOLD, '0')).toBe(false);
    // While it is held every mark is one of the investment.
    const held = statesInvestment({ periodEnd: '2023-12-31', fairValue: '0' }, null, recorded([]));
    expect(held).toBe(true);
  });

  it('is worth the same by the marks handed on, whoever chose them', () => {
    const flows = [PAID];
    const marks = [locked('1200000.00'), locked('30000.00', '2023-12-31')];
    const input = { flows, marks, asOf: '2024-02-15', exitDate: SOLD };
    const { nav, reported } = positionOnDate(input);
    expect(positionValue(input)).toMatchObject({ nav, reported, proceedsMissing: false });
    expect(nav!.toString()).toBe('30000');
    // Without the later one the sale was never paid.
    expect(positionValue({ ...input, marks: marks.slice(0, 1) })).toMatchObject({
      reported: null,
      proceedsMissing: true,
    });
  });
});

describe('movedBetween (docs/08 rule 18.10)', () => {
  it('is what the totals moved by, and two spans add up, while every payment is on record', () => {
    fc.assert(
      fc.property(
        before,
        after,
        cents(1, 60_000_000),
        fc.tuple(fc.integer({ min: 0, max: 40 }), fc.integer({ min: 41, max: 83 })),
        (early, late, mark, [a, b]) => {
          const position = { flows: [...early, ...late], marks: [locked(mark)], exitDate: null };
          const [from, middle, to] = [MARK, addDays(MARK, a), addDays(MARK, b)];
          const whole = movedBetween(position, from, to);
          const [one, two] = [
            movedBetween(position, from, middle),
            movedBetween(position, middle, to),
          ];
          expect(one.paidIn!.plus(two.paidIn!).eq(whole.paidIn!)).toBe(true);
          expect(one.received!.plus(two.received!).eq(whole.received!)).toBe(true);
          const totals = (asOf: string) => positionOnDate({ ...position, asOf }).totals;
          expect(
            totals(to).contributions!.minus(totals(from).contributions!).eq(whole.paidIn!),
          ).toBe(true);
          expect(
            totals(to).distributions!.minus(totals(from).distributions!).eq(whole.received!),
          ).toBe(true);
          // With no first day it is everything up to the second.
          const all = movedBetween(position, null, to);
          expect(all.paidIn!.eq(totals(to).contributions!)).toBe(true);
          expect(all.received!.eq(totals(to).distributions!)).toBe(true);
        },
      ),
      { numRuns: 100 },
    );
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
  // Held, or sold within the 90 days before the as-of date, when its last value may stand.
  const position = fc
    .tuple(
      before,
      after,
      cents(0, 50_000_000),
      fc.constantFrom('2023-06-30', MARK),
      fc.constantFrom(null, '2023-10-02', '2023-12-15'),
    )
    .map(([early, late, mark, dated, exitDate]) =>
      at([...early, ...late], [locked(mark, dated)], { exitDate }),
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
            exitDate: null,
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
