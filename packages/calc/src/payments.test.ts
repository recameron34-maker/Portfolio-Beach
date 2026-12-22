import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import {
  D,
  ZERO,
  addDays,
  commitmentAccount,
  poolCoverage,
  pooledFigures,
  pooledOnDate,
  positionOnDate,
  returnFlows,
  statedAsItTravels,
  totalGain,
  valueOnDate,
  xirr,
} from './index.js';
import type {
  Decimal,
  FlowKind,
  PositionOnDate,
  PositionOnDateInput,
  StatedTotals,
  TypedCashFlow,
  ValuedMark,
} from './index.js';

/**
 * Property and unit tests for what a position has paid in and received when a source states totals
 * and not the dates of the payments (docs/08 section 18). Golden fixture 53 pins the worked
 * examples; these pin what holds for any statement and any payments beside it.
 */

const START = '2020-01-15';
const STATED = '2023-09-30';
const AS_OF = '2023-12-22';
const M = 1_000_000;

const cents = (min: number, max: number): fc.Arbitrary<string> =>
  fc.integer({ min: min * 100, max: max * 100 }).map((c) => D(String(c)).div(100).toFixed(2));

const OUT: readonly FlowKind[] = ['contribution', 'fee', 'expense'];
const KINDS: readonly FlowKind[] = [...OUT, 'distribution', 'interest', 'principal', 'recallable'];
const flow = (date: string, kind: FlowKind, size: string): TypedCashFlow => ({
  date,
  kind,
  amount: OUT.includes(kind) ? `-${size}` : size,
});
/** Payments of any kind, a number of days from the statement. */
const payments = (from: number, to: number, most = 3 * M): fc.Arbitrary<TypedCashFlow[]> =>
  fc.array(
    fc
      .tuple(fc.integer({ min: from, max: to }), fc.constantFrom(...KINDS), cents(1, most))
      .map(([day, kind, size]) => flow(addDays(STATED, day), kind, size)),
    { maxLength: 6 },
  );

const says = (paidIn: string | null, distributions: string | null, rest = {}): StatedTotals => ({
  asOf: STATED,
  source: 'capital_account',
  paidIn,
  cost: null,
  distributions,
  recallable: null,
  unfunded: null,
  ...rest,
});
const locked = (fairValue: string, periodEnd = STATED): ValuedMark => ({
  periodEnd,
  state: 'Locked',
  fairValue,
});
const at = (input: Partial<PositionOnDateInput>): PositionOnDate =>
  positionOnDate({ flows: [], marks: [], asOf: AS_OF, isActive: true, ...input });
const gainOf = (p: PositionOnDate): Decimal | null =>
  p.nav === null || p.totals.contributions === null || p.totals.distributions === null
    ? null
    : totalGain(p.totals.distributions, p.nav, p.totals.contributions);
const sum = (flows: readonly TypedCashFlow[], ...kinds: FlowKind[]): Decimal =>
  flows.filter((f) => kinds.includes(f.kind)).reduce((acc, f) => acc.plus(D(f.amount).abs()), ZERO);

/** What a source states, on more than the payments after it can be taken for. */
const stated = fc.tuple(cents(10 * M, 40 * M), cents(0, 30 * M), cents(20 * M, 60 * M));

describe('what was paid in and received, from totals stated without their dates (docs/08 section 18)', () => {
  it('adds the payments dated after the statement to its totals, and never works out an IRR', () => {
    fc.assert(
      fc.property(stated, payments(1, 83), ([paid, back, mark], later) => {
        const now = at({ flows: later, marks: [locked(mark)], statements: [says(paid, back)] });
        expect(now.payments).toBe('stated');
        expect(now.totals.contributions!.eq(sum(later, 'contribution').plus(paid))).toBe(true);
        const received = sum(later, 'distribution', 'interest', 'principal', 'recallable');
        expect(now.totals.distributions!.eq(received.plus(back))).toBe(true);
        expect(now.totals.firstContributionDate).toBeNull();
        expect(pooledOnDate([now])).toMatchObject({ grossIrr: null, irrFlag: 'undated_flows' });
      }),
      { numRuns: 200 },
    );
  });

  it('cash after the statement makes no gain and no loss while the mark can hold it', () => {
    fc.assert(
      fc.property(stated, payments(1, 83), ([paid, back, mark], later) => {
        const position = { marks: [locked(mark)], statements: [says(paid, back)] };
        const now = at({ ...position, flows: later });
        fc.pre(!now.reported!.usedUp);
        const then = at({ ...position, asOf: STATED });
        expect(gainOf(now)!.eq(gainOf(then)!)).toBe(true);
      }),
      { numRuns: 200 },
    );
  });

  it('a statement the payments on record hold changes no figure, the IRR among them', () => {
    const first = cents(M, 40 * M).map((size) => flow(START, 'contribution', size));
    const record = fc
      .tuple(first, payments(-1200, 0), payments(1, 83))
      .map(([a, b, c]) => [a, ...b, ...c]);
    fc.assert(
      fc.property(
        record,
        cents(0, 60 * M),
        // From what the record falls short of by less than 2%, down to half of it.
        fc.integer({ min: 50, max: 101 }),
        fc.boolean(),
        (flows, mark, pct, withFees) => {
          const upTo = flows.filter((f) => f.date <= STATED);
          const paid = sum(
            upTo,
            'contribution',
            ...(withFees ? (['fee', 'expense'] as const) : []),
          );
          const back = sum(upTo, 'distribution', 'interest', 'principal', 'recallable');
          const share = (v: Decimal): string => v.times(pct).div(100).toFixed(2);
          const alone = at({ flows, marks: [locked(mark)] });
          const beside = at({
            flows,
            marks: [locked(mark)],
            statements: [says(share(paid), share(back))],
          });
          expect(beside.payments).toBe('dated');
          expect(pooledFigures(pooledOnDate([beside]))).toEqual(
            pooledFigures(pooledOnDate([alone])),
          );
          expect(returnFlows(beside.signed, beside.reported)).toEqual(
            returnFlows(alone.signed, alone.reported),
          );
        },
      ),
      { numRuns: 100 },
    );
  });

  it('counts the stated totals as soon as the record falls short of one of them by more than 2%', () => {
    fc.assert(
      fc.property(cents(M, 40 * M), fc.integer({ min: 21, max: 900 }), (paid, perMille) => {
        const flows = [flow(START, 'contribution', paid), flow(START, 'fee', '1.00')];
        // The record holds less than 98% of what is stated, fees counted.
        const more = D(paid)
          .plus('1.00')
          .times(1000)
          .div(1000 - perMille)
          .toFixed(2);
        const short = at({ flows, statements: [says(more, '0.00')] });
        expect(short.payments).toBe('stated');
        expect(short.totals.contributions!.eq(more)).toBe(true);
        const unseen = at({ flows, statements: [says(paid, more)] });
        expect(unseen.payments).toBe('stated');
        expect(unseen.totals.distributions!.eq(more)).toBe(true);
      }),
      { numRuns: 100 },
    );
  });

  it('a payment the statement counts before it is made changes no figure when it is made', () => {
    fc.assert(
      fc.property(
        cents(5 * M, 30 * M),
        cents(M, 5 * M),
        cents(10 * M, 60 * M),
        fc.integer({ min: 1, max: 30 }),
        fc.boolean(),
        (paid, moved, mark, days, call) => {
          const day = addDays(STATED, days);
          const flows = [
            flow(START, 'contribution', paid),
            flow(day, call ? 'contribution' : 'distribution', moved),
          ];
          const statements = [
            call ? says(D(paid).plus(moved).toFixed(2), '0.00') : says(paid, moved),
          ];
          const position = { flows, marks: [locked(mark)], statements };
          const before = at({ ...position, asOf: addDays(day, -1) });
          const after = at({ ...position, asOf: day });
          expect([before.payments, after.payments]).toEqual(['stated', 'dated']);
          expect(after.reported!.countedFrom).toBe(day);
          const figures = (p: PositionOnDate): unknown => ({
            ...pooledFigures(pooledOnDate([p])),
            grossIrr: null,
            irrFlag: null,
          });
          expect(figures(after)).toEqual(figures(before));
          // From that day it runs over dated payments, to the mark on the day they reach.
          expect(xirr(returnFlows(after.signed, after.reported)).value).not.toBeNull();
        },
      ),
      { numRuns: 100 },
    );
    // A day later than the thirtieth it is a payment of its own.
    const late = at({
      flows: [
        flow(START, 'contribution', '9000000.00'),
        flow(addDays(STATED, 31), 'contribution', '1000000.00'),
      ],
      marks: [locked('14000000.00')],
      statements: [says('10000000.00', '0.00')],
    });
    expect(late.payments).toBe('stated');
    expect(late.totals.contributions!.toString()).toBe('11000000');
    expect(late.nav!.toString()).toBe('15000000');
  });

  it('counts such a payment once where something else in the statement is not on record', () => {
    const lots = cents(5 * M, 30 * M);
    fc.assert(
      fc.property(
        fc.record({
          onRecord: lots,
          ahead: cents(M, 5 * M),
          unseen: lots,
          mark: cents(20 * M, 60 * M),
        }),
        fc.integer({ min: 1, max: 30 }),
        fc.boolean(),
        payments(31, 83, M),
        ({ onRecord, ahead, unseen, mark }, days, call, later) => {
          const day = addDays(STATED, days);
          const kind = call ? 'contribution' : 'distribution';
          const total = D(onRecord).plus(ahead).toFixed(2);
          const position = {
            flows: [flow(START, kind, onRecord), flow(day, kind, ahead), ...later],
            marks: [locked(mark)],
            // The other total is stated and nothing of it is on record, so there is no IRR.
            statements: [call ? says(total, unseen) : says(unseen, total)],
          };
          const figures = (asOf: string): unknown => {
            const p = at({ ...position, asOf });
            expect(p.payments).toBe('stated');
            return { ...pooledFigures(pooledOnDate([p])), gain: gainOf(p)?.toString() };
          };
          const before = figures(addDays(day, -1));
          expect(before).toMatchObject(
            call ? { invested: D(total).toString() } : { distributions: D(total).toString() },
          );
          expect(figures(day)).toEqual(before);
          // What is paid after it is added, and still makes no gain and no loss.
          const now = at(position);
          fc.pre(!now.reported!.usedUp);
          const [paidIn, back] = call ? [total, unseen] : [unseen, total];
          expect(now.totals.contributions!.eq(sum(later, 'contribution').plus(paidIn))).toBe(true);
          const received = sum(later, 'distribution', 'interest', 'principal', 'recallable');
          expect(now.totals.distributions!.eq(received.plus(back))).toBe(true);
          expect(gainOf(now)!.eq(gainOf(at({ ...position, asOf: STATED }))!)).toBe(true);
        },
      ),
      { numRuns: 200 },
    );
    // Money that came back in between and is not in the statement comes off the value alone.
    const between = at({
      flows: [
        flow(START, 'contribution', '9000000.00'),
        flow('2023-10-03', 'distribution', '1500000.00'),
        flow('2023-10-05', 'contribution', '1000000.00'),
      ],
      marks: [locked('14000000.00')],
      statements: [says('10000000.00', '0.00')],
    });
    expect(pooledFigures(pooledOnDate([between]))).toMatchObject({
      invested: '10000000',
      distributions: '1500000',
      nav: '12500000',
      grossMoic: '1.4',
    });
  });

  it('adds the first payment on record to totals that no payment on record came before', () => {
    // 8,000,000.00 was stated with nothing on record, and as much is called ten days later: no
    // payment shows that the statement had counted this one.
    const twice = at({
      flows: [flow('2023-10-10', 'contribution', '8000000.00')],
      marks: [locked('9000000.00')],
      statements: [says('8000000.00', '500000.00')],
    });
    expect(twice.totals.contributions!.toString()).toBe('16000000');
    expect(twice.nav!.toString()).toBe('17000000');
  });

  it('what may still be called counts such a payment once too, and none of a total is split', () => {
    const account = (asOf: string, paidBefore: string, distributed: string) =>
      commitmentAccount({
        commitment: '40000000.00',
        asOf,
        exitDate: null,
        flows: [
          { ...flow('2022-06-30', 'contribution', paidBefore), character: null },
          { ...flow('2022-12-15', 'distribution', '4000000.00'), character: 'income' },
          { ...flow('2023-10-05', 'contribution', '2000000.00'), character: null },
          { ...flow('2023-10-10', 'recallable', '500000.00'), character: 'return_of_capital' },
          { ...flow('2023-11-20', 'recallable', '100000.00'), character: 'return_of_capital' },
        ],
        marks: [locked('36800000.00')],
        statements: [
          says('31500000.00', distributed, { recallable: '1200000.00', unfunded: '9700000.00' }),
        ],
      });
    // The call is in what was stated; 5,000,000.00 of what came back is not on record.
    for (const asOf of ['2023-10-04', '2023-10-05'])
      expect(account(asOf, '29500000.00', '9000000.00')).toMatchObject({
        paidIn: '31500000',
        unfunded: '9700000',
      });
    expect(account(AS_OF, '29500000.00', '9000000.00')).toMatchObject({
      payments: 'stated',
      paidIn: '31500000',
      distributed: '9600000',
      recallable: '1800000',
      unfunded: '10300000',
      incomeToDate: '0',
      returnOfCapitalToDate: '600000',
      notSplitToDate: '9000000',
      nav: '36200000',
    });
    // The other way round: 2,000,000.00 paid in is not on record, and the total of what came back
    // counts the 500,000.00 of ten days later.
    expect(account(AS_OF, '27500000.00', '4500000.00')).toMatchObject({
      payments: 'stated',
      paidIn: '33500000',
      distributed: '4600000',
      recallable: '1300000',
      unfunded: '7800000',
      returnOfCapitalToDate: '100000',
      notSplitToDate: '4500000',
      nav: '38700000',
    });
  });

  it('a value older than the totals moves by what the same source says moved since', () => {
    fc.assert(
      fc.property(
        stated,
        cents(0, 9 * M),
        cents(0, 9 * M),
        payments(-91, 83, M),
        ([paid, back, mark], paidSince, backSince, flows) => {
          const june = '2023-06-30';
          const later = flows.filter((f) => f.date > june);
          const statements = [
            says(D(paid).plus(paidSince).toFixed(2), D(back).plus(backSince).toFixed(2)),
            says(paid, back, { asOf: june }),
          ];
          const position = { flows: later, marks: [locked(mark, june)], statements };
          const now = at(position);
          fc.pre(!now.reported!.usedUp);
          const then = at({ ...position, asOf: june });
          expect(gainOf(now)!.eq(gainOf(then)!)).toBe(true);
        },
      ),
      { numRuns: 200 },
    );
  });

  it('tells what moved from what the source said both times, and not from what is on record', () => {
    // The first statement is held: by more than it says, by a little less, or by fees it counts.
    const held = fc.tuple(fc.integer({ min: -19, max: 100 }), fc.boolean());
    fc.assert(
      fc.property(
        stated,
        held,
        cents(2 * M, 9 * M),
        cents(0, 9 * M),
        // Past the 30 days a payment of which the later statement may have counted ahead.
        payments(31, 83, M),
        ([paid, back, mark], [thousandths, inFees], paidSince, backSince, later) => {
          const june = '2023-06-30';
          const share = (amount: string, of: number): string =>
            D(amount).times(of).div(1000).toFixed(2);
          const flows = [
            flow(START, 'contribution', share(paid, inFees ? 940 : 1000 + thousandths)),
            ...(inFees ? [flow('2021-03-31', 'fee', share(paid, 60 + thousandths))] : []),
            flow('2022-03-31', 'distribution', back),
            ...later,
          ];
          const statements = [
            says(paid, back, { asOf: june }),
            says(D(paid).plus(paidSince).toFixed(2), D(back).plus(backSince).toFixed(2)),
          ];
          const position = { flows, marks: [locked(mark, june)], statements };
          expect(at({ ...position, asOf: june }).payments).toBe('dated');
          const now = at(position);
          fc.pre(now.payments === 'stated');
          expect(now.reported!.paidInSince.toString()).toBe(
            D(paidSince).plus(sum(later, 'contribution')).toString(),
          );
          expect(now.reported!.receivedSince.toString()).toBe(
            D(backSince)
              .plus(sum(later, 'distribution', 'interest', 'principal', 'recallable'))
              .toString(),
          );
        },
      ),
      { numRuns: 200 },
    );
  });

  it('takes each total from the last statement of the source that gives it by the mark', () => {
    const schedule = (asOf: string, paidIn: string | null, back: string | null, rest = {}) =>
      says(paidIn, back, { asOf, source: 'schedule', ...rest });
    const position = {
      marks: [locked('12000000.00', '2023-06-30')],
      statements: [
        schedule('2023-03-31', '10000000.00', '0.00'),
        // At cost after a return: 2,000,000.00 had come back by the day of the mark.
        schedule('2023-06-30', null, '2000000.00', { cost: '8000000.00' }),
        schedule('2023-09-30', '10000000.00', '3000000.00'),
      ],
    };
    const now = at(position);
    const { paidInSince, receivedSince } = now.reported!;
    expect([paidInSince, receivedSince].map(String)).toEqual(['0', '1000000']);
    expect(now.nav!.toString()).toBe('11000000');
    expect(pooledFigures(pooledOnDate([now])).tvpi).toBe('1.4');
    // Another source's word on what came back is not set against this one's.
    const [march, june, september] = position.statements;
    const byOther = at({
      ...position,
      statements: [
        { ...march!, distributions: null },
        { ...june!, source: 'capital_account' },
        september!,
      ],
    });
    expect(byOther.reported!.receivedSince.toString()).toBe('0');
  });

  it('reads neither the order of statements and payments nor a statement dated later', () => {
    fc.assert(
      fc.property(stated, payments(1, 83), ([paid, back, mark], later) => {
        const marks = [locked(mark), locked('1.00', '2023-06-30')];
        const statements = [
          says(paid, back),
          says('5.00', '1.00', { source: 'schedule' }),
          says('7.00', '0.00', { asOf: '2023-06-30' }),
          says('9.00', '9.00', { asOf: '2023-12-23' }),
        ];
        const one = at({ flows: later, marks, statements });
        const two = at({
          flows: [...later].reverse(),
          marks: [...marks].reverse(),
          statements: [...statements].reverse(),
        });
        expect(pooledFigures(pooledOnDate([two]))).toEqual(pooledFigures(pooledOnDate([one])));
        expect(statedAsItTravels(one.stated)).toEqual(statedAsItTravels(two.stated));
        expect(one.stated).toMatchObject({ asOf: STATED, source: 'capital_account' });
        expect(at({ marks, statements, asOf: '2023-06-29' }).stated).toBeNull();
      }),
      { numRuns: 100 },
    );
  });

  it('a statement that names no total for what was paid in says nothing of it', () => {
    const alone = at({ marks: [locked('100.00')] });
    for (const silent of [
      says(null, null),
      says(null, '5.00'),
      // At cost is what was paid in only while nothing came back, and somebody says so.
      says(null, null, { cost: '80.00' }),
      says(null, '5.00', { cost: '80.00' }),
    ]) {
      const one = at({ marks: [locked('100.00')], statements: [silent] });
      expect(one).toEqual(alone);
      expect(one.payments).toBe('missing');
    }
    const atCost = at({
      marks: [locked('100.00')],
      statements: [says(null, '0.00', { cost: '80.00' })],
    });
    expect(atCost.totals.contributions!.toString()).toBe('80');
    // What was paid in, where it is stated too, counts before what it stands at.
    const both = at({ statements: [says('90.00', '0.00', { cost: '80.00' })] });
    expect(both.totals.contributions!.toString()).toBe('90');
  });

  it('what came back is unknown when nobody states it, whatever came back since', () => {
    fc.assert(
      fc.property(stated, payments(1, 83), ([paid, , mark], later) => {
        const now = at({ flows: later, marks: [locked(mark)], statements: [says(paid, null)] });
        expect(now.totals.distributions).toBeNull();
        expect(pooledFigures(pooledOnDate([now]))).toMatchObject({
          distributions: null,
          dpi: null,
          tvpi: null,
          grossMoic: null,
        });
        expect(now.nav).not.toBeNull();
      }),
      { numRuns: 60 },
    );
  });
});

describe('a value with no payment behind it (docs/08 section 18)', () => {
  it('has no invested, no multiple and no IRR, and neither has a pool that holds it', () => {
    fc.assert(
      fc.property(cents(1, 60 * M), payments(31, 83), (mark, later) => {
        const alone = at({ flows: later, marks: [locked(mark)] });
        expect(alone.payments).toBe('missing');
        expect(alone.totals).toMatchObject({ contributions: null, distributions: null });
        const whole = at({
          flows: [flow(START, 'contribution', '100.00')],
          marks: [locked('120.00')],
        });
        const pool = pooledFigures(pooledOnDate([whole, alone]));
        expect(pool).toMatchObject({
          invested: null,
          distributions: null,
          grossMoic: null,
          grossIrr: null,
          irrFlag: 'payments_missing',
        });
        // The value itself is known and stays in the pool's.
        expect(D(pool.nav!).eq(whole.nav!.plus(alone.nav!))).toBe(true);
      }),
      { numRuns: 60 },
    );
  });

  it('a later payment, mark or exit does not bring back what was paid before; stated totals do', () => {
    // A first mark, or a first receipt, that nothing on record came before.
    const first = fc.oneof(
      fc.record({ mark: cents(1, 40 * M) }),
      fc.record({ received: cents(1, 40 * M) }),
    );
    fc.assert(
      fc.property(
        first,
        payments(31, 80, 40 * M),
        cents(1, 90 * M),
        fc.boolean(),
        cents(1, 90 * M),
        (began, later, latest, isActive, paidIn) => {
          const flows = 'received' in began ? [flow(STATED, 'distribution', began.received)] : [];
          const marks = 'mark' in began ? [locked(began.mark)] : [];
          const input = {
            flows: [...later, ...flows],
            marks: [...marks, locked(latest, '2023-12-21')],
            isActive,
          };
          const p = at(input);
          expect(p.payments).toBe('missing');
          const { invested, distributions, tvpi, irrFlag } = pooledFigures(pooledOnDate([p]));
          expect([invested, distributions, tvpi]).toEqual([null, null, null]);
          expect(irrFlag).toBe('payments_missing');
          expect(at({ ...input, statements: [says(paidIn, '0')] }).payments).not.toBe('missing');
        },
      ),
      { numRuns: 100 },
    );
  });

  it('names what shows that payments are missing: the first receipt, the first mark or a later statement', () => {
    const paid = flow('2023-08-15', 'contribution', '2000000.00');
    const shown = (input: Partial<PositionOnDateInput>) => at(input).missing;
    expect(shown({ flows: [paid], marks: [locked('10000000.00', '2023-06-30')] })).toEqual({
      shownBy: 'mark',
      date: '2023-06-30',
    });
    // Money received counts before the mark does, whichever came first.
    expect(
      shown({
        flows: [flow('2023-08-01', 'interest', '1.00'), paid],
        marks: [locked('10000000.00', '2023-06-30')],
      }),
    ).toEqual({ shownBy: 'receipt', date: '2023-08-01' });
    expect(
      shown({
        flows: [flow('2023-03-15', 'contribution', '2000000.00')],
        marks: [locked('10000000.00', '2023-06-30')],
        statements: [{ ...says('10000000.00', '0'), asOf: '2024-03-31' }],
      }),
    ).toEqual({ shownBy: 'statement', date: '2024-03-31' });
    // Nothing is missing where the record is whole, where totals are stated or before any payment.
    expect(
      shown({ flows: [flow('2023-03-15', 'contribution', '2000000.00')], marks: [locked('1')] }),
    ).toBeNull();
    expect(shown({ marks: [locked('1')], statements: [says('10000000.00', '0')] })).toBeNull();
    expect(shown({})).toBeNull();
  });

  it('before the first statement the record counts only where it holds what that statement says', () => {
    const early = '2023-08-15';
    fc.assert(
      fc.property(
        cents(M, 20 * M),
        cents(M, 60 * M),
        fc.integer({ min: 0, max: 400 }),
        (paid, value, percent) => {
          const flows = [flow('2023-03-15', 'contribution', paid)];
          const marks = [locked(value, '2023-06-30')];
          const stated = D(paid).times(percent).div(100).toFixed(2);
          const asked = (statements: StatedTotals[]) =>
            positionOnDate({ flows, marks, statements, asOf: early, isActive: true });
          const alone = asked([]);
          const next = asked([says(stated, null)]);
          // On its own date the statement is held, or its totals count: it says the same earlier.
          const then = at({ flows, marks, statements: [says(stated, null)] });
          expect(next.payments).toBe(then.payments === 'dated' ? 'dated' : 'missing');
          expect(next.nav).toEqual(alone.nav);
          expect(next.stated).toBeNull();
          if (next.payments === 'dated') expect(next).toEqual(alone);
          // One that says nothing of what was paid in shows nothing.
          expect(asked([{ ...says(stated, null), paidIn: null }])).toEqual(alone);
          // An earlier one the record holds vouches for the payments up to it.
          const before = { ...says(paid, null), asOf: '2023-06-30' };
          expect(asked([before, says(stated, null)]).payments).toBe('dated');
        },
      ),
      { numRuns: 200 },
    );
  });

  it('a position nobody paid into, marked or stated is not funded yet, and counts as nothing', () => {
    const unfunded = at({});
    expect(unfunded.payments).toBe('dated');
    expect(unfunded.totals.contributions!.isZero()).toBe(true);
    const over = at({ isActive: false });
    expect(over.payments).toBe('dated');
    expect(pooledOnDate([over])).toMatchObject({ invested: null, irrFlag: 'insufficient_flows' });
  });

  it('a mark was given for a first payment only when the two are of one size', () => {
    const paid = (size: string, mark: string) =>
      at({
        flows: [flow('2023-10-05', 'contribution', size)],
        marks: [locked(mark)],
      });
    for (const mark of ['50.00', '100.00', '200.00'])
      expect(paid('100.00', mark)).toMatchObject({
        payments: 'dated',
        reported: { countedFrom: '2023-10-05' },
      });
    for (const mark of ['49.99', '200.01'])
      expect(paid('100.00', mark)).toMatchObject({
        payments: 'missing',
        reported: { countedFrom: STATED },
      });
    // Every contribution of that first day is one payment; one of a later day is not.
    const twoParts = [
      flow('2023-10-05', 'contribution', '60.00'),
      flow('2023-10-05', 'contribution', '40.00'),
      flow('2023-10-06', 'contribution', '500.00'),
    ];
    expect(at({ flows: twoParts, marks: [locked('200.00')] }).nav!.toString()).toBe('700');
  });
});

describe('pools with something open (docs/08 section 18)', () => {
  const member = fc
    .tuple(
      stated,
      payments(1, 83),
      fc.constantFrom('dated', 'stated', 'silent', 'alone', 'unmarked'),
      fc.boolean(),
    )
    .map(([[paid, back, mark], later, how, isActive]) => {
      const marks = how === 'unmarked' ? [] : [locked(mark)];
      const flows =
        how === 'dated' || how === 'unmarked'
          ? [flow(START, 'contribution', paid), ...later]
          : later;
      const statements =
        how === 'stated' ? [says(paid, back)] : how === 'silent' ? [says(paid, null)] : [];
      return at({ flows, marks, statements, isActive });
    });

  it('names the missing value first, then missing payments, then missing dates', () => {
    fc.assert(
      fc.property(fc.array(member, { minLength: 1, maxLength: 5 }), (positions) => {
        const { irrFlag, grossIrr } = pooledOnDate(positions);
        const some = (basis: string): boolean => positions.some((p) => p.payments === basis);
        if (positions.some((p) => p.nav === null)) expect(irrFlag).toBe('no_valuation');
        else if (some('missing')) expect(irrFlag).toBe('payments_missing');
        else if (some('stated')) expect(irrFlag).toBe('undated_flows');
        else expect(['no_valuation', 'payments_missing', 'undated_flows']).not.toContain(irrFlag);
        if (positions.some((p) => p.nav === null || p.payments !== 'dated'))
          expect(grossIrr).toBeNull();
      }),
      { numRuns: 200 },
    );
  });

  it('counts what is open and pools the rest by the one pooled rule', () => {
    fc.assert(
      fc.property(fc.array(member, { maxLength: 5 }), (positions) => {
        const coverage = poolCoverage(positions);
        const count = (open: (p: PositionOnDate) => boolean): number =>
          positions.filter(open).length;
        const { nav, payments: known } = {
          nav: (p: PositionOnDate) => p.nav === null,
          payments: (p: PositionOnDate) => p.payments,
        };
        const complete = positions.filter(
          (p) =>
            p.nav !== null && p.totals.contributions !== null && p.totals.distributions !== null,
        );
        const dated = positions.filter((p) => p.nav !== null && p.payments === 'dated');
        if (complete.length === positions.length && dated.length === positions.length) {
          expect(coverage).toBeNull();
          return;
        }
        expect(coverage).toMatchObject({
          withoutValue: count(nav),
          withoutPayments: count((p) => known(p) === 'missing'),
          withoutDistributions: count(
            (p) => p.totals.contributions !== null && p.totals.distributions === null,
          ),
          withoutDates: count((p) => known(p) === 'stated'),
        });
        const { grossIrr, irrFlag, ...multiples } = pooledFigures(pooledOnDate(complete));
        expect(coverage!.multiplesOver).toEqual(
          complete.length === 0 || complete.length === positions.length ? null : multiples,
        );
        const rate = pooledFigures(pooledOnDate(dated));
        expect(coverage!.irrOver).toEqual(
          dated.length === 0 || dated.length === positions.length
            ? null
            : { count: rate.count, grossIrr: rate.grossIrr, irrFlag: rate.irrFlag },
        );
        expect(typeof irrFlag === 'string' || irrFlag === null).toBe(true);
        expect(grossIrr === null || typeof grossIrr === 'string').toBe(true);
      }),
      { numRuns: 40 },
    );
  });
});

describe('a value on a date with statements beside it', () => {
  it('is the same through valueOnDate as through the position', () => {
    fc.assert(
      fc.property(stated, payments(1, 83), ([paid, back, mark], flows) => {
        const statements = [says(paid, back)];
        const { value, reported } = valueOnDate(locked(mark), flows, AS_OF, statements);
        const whole = at({ flows, marks: [locked(mark)], statements });
        expect(value.eq(whole.nav!)).toBe(true);
        expect(reported).toEqual(whole.reported);
      }),
      { numRuns: 60 },
    );
  });
});

describe('our account in a fund commitment from stated totals (docs/08 section 18, rule 13.2)', () => {
  const fund = (rest: Partial<StatedTotals>, flows: TypedCashFlow[] = [], asOf = AS_OF) =>
    commitmentAccount({
      commitment: '40000000.00',
      flows: flows.map((f) => ({ ...f, character: null })),
      asOf,
      marks: [locked('36800000.00')],
      exitDate: null,
      statements: [says('31500000.00', '9250000.00', rest)],
    });

  it('what was distributed by character and what was not split add up to what was distributed', () => {
    fc.assert(
      fc.property(payments(1, 83, 9000), (flows) => {
        const a = fund({}, flows);
        const parts = [
          a.incomeToDate,
          a.returnOfCapitalToDate,
          a.realisedGainToDate,
          a.otherToDate,
          a.notSplitToDate,
        ];
        const added = parts.reduce((acc, v) => acc.plus(v!), ZERO);
        expect(added.eq(a.distributed!)).toBe(true);
      }),
      { numRuns: 60 },
    );
  });

  it('what may still be called moves with the calls and what may be called again', () => {
    fc.assert(
      fc.property(payments(1, 83, 9000), cents(0, 9 * M), (flows, open) => {
        const moved = sum(flows, 'recallable').minus(sum(flows, 'contribution'));
        expect(D(fund({ unfunded: open }, flows).unfunded!).eq(moved.plus(open))).toBe(true);
        // Not stated: the commitment less what was paid in, plus what may be called again.
        const ours = fund({ recallable: '1200000.00' }, flows).unfunded!;
        expect(D(ours).eq(moved.plus('9700000'))).toBe(true);
      }),
      { numRuns: 60 },
    );
  });

  it('a commitment with no position reads its payments the same way, and has no value', () => {
    const a = commitmentAccount({
      commitment: '40000000.00',
      flows: [],
      asOf: AS_OF,
      marks: null,
      exitDate: null,
      statements: [says('31500000.00', '9250000.00', { unfunded: '9700000.00' })],
    });
    expect(a).toMatchObject({
      paidIn: '31500000',
      distributed: '9250000',
      unfunded: '9700000',
      nav: null,
      markReason: 'no_position',
      irrFlag: 'no_valuation',
      payments: 'stated',
    });
  });
});
