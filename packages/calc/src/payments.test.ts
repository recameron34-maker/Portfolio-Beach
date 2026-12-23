import { afterEach, describe, expect, it, vi } from 'vitest';
import fc from 'fast-check';
import {
  D,
  ZERO,
  addDays,
  commitmentAccount,
  isStatedTotal,
  movedBetween,
  multiplesOnDate,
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
  CommitmentAccountInput,
  Decimal,
  FlowKind,
  PositionOnDate,
  PositionOnDateInput,
  StatedTotals,
  TypedCashFlow,
  ValuedMark,
} from './index.js';
import { Decimal as OurDecimal } from './decimal.js';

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
const BACK: readonly FlowKind[] = ['distribution', 'interest', 'principal', 'recallable'];
const KINDS: readonly FlowKind[] = [...OUT, ...BACK];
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
  positionOnDate({ flows: [], marks: [], asOf: AS_OF, exitDate: null, ...input });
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
          // Short of a total by 1%, a payment that brings the record to it was counted ahead.
          const isBroughtTo = (total: string, ...kinds: FlowKind[]): boolean =>
            flows.some(({ date }) => {
              const by = flows.filter((f) => f.date <= date);
              return (
                date > STATED &&
                sum(by, ...kinds)
                  .minus(total)
                  .abs()
                  .lte(D(total).div(1000))
              );
            });
          fc.pre(!isBroughtTo(share(paid), 'contribution') && !isBroughtTo(share(paid), ...OUT));
          fc.pre(!isBroughtTo(share(back), ...BACK));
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
    // Where the calls before it are on record, a first receipt of what was stated is that receipt.
    const receipt = flow('2023-10-10', 'distribution', '500000.00');
    const figures = (flows: TypedCashFlow[]) => {
      const { totals, nav } = at({
        flows,
        marks: [locked('9000000.00')],
        statements: [says('8000000.00', '500000.00')],
      });
      return [totals.contributions, totals.distributions, nav].map(String);
    };
    expect(figures([receipt])).toEqual(['8000000', '1000000', '8500000']);
    expect(figures([flow(START, 'contribution', '7000000.00'), receipt])).toEqual([
      '8000000',
      '500000',
      '9000000',
    ]);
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

  it('a value holds what a statement of its own day counted ahead, whichever statement counts', () => {
    const next = { asOf: '2023-12-15' };
    fc.assert(
      fc.property(
        cents(5 * M, 30 * M),
        cents(M, 5 * M),
        cents(10 * M, 60 * M),
        fc.integer({ min: 1, max: 30 }),
        fc.constantFrom('first call', 'call', 'receipt'),
        fc.boolean(),
        fc.constantFrom('one', 'one beside a balance', 'two'),
        (paid, moved, mark, days, ahead, atCost, told) => {
          const call = ahead !== 'receipt';
          const before = ahead === 'first call' ? '0.00' : paid;
          const flows = [
            flow(START, 'contribution', before),
            flow(addDays(STATED, days), call ? 'contribution' : 'distribution', moved),
          ];
          const all = call ? D(before).plus(moved).toFixed(2) : paid;
          const back = call ? '0.00' : moved;
          // The value is that of a schedule, which may leave out what was paid in. A statement of
          // the same day may give no more than a balance, or what the schedule leaves out.
          const schedule = { source: 'schedule' };
          const givesBack = told !== 'two' && !(atCost && call);
          const own = [
            says(atCost ? null : all, givesBack ? back : null, {
              ...schedule,
              ...(atCost ? { cost: all } : {}),
            }),
            ...(told === 'one' ? [] : [says(null, told === 'two' ? back : null)]),
          ];
          const read = (...later: StatedTotals[]): PositionOnDate => ({
            ...at({ flows, marks: [locked(mark)], statements: [...own, ...later] }),
            stated: null,
          });
          const alone = read();
          expect(alone.nav!.toString()).toBe(D(mark).toString());
          expect(alone.payments).toBe('dated');
          for (const source of ['schedule', 'capital_account'])
            expect(read(says(all, back, { ...next, source }))).toEqual(alone);
          // The other total of the next one is not on record: it moves the value from what anyone
          // had said it was by then, and leaves it as it is where nobody had.
          const more = call ? says(all, moved, next) : says(D(all).times(2).toFixed(2), back, next);
          const isTold = !atCost || (call && told === 'two');
          const since = !isTold ? ZERO : call ? D(moved).neg() : D(all);
          expect(read(more).payments).toBe('stated');
          expect(read(more).nav!.toString()).toBe(D(mark).plus(since).toString());
        },
      ),
      { numRuns: 100 },
    );
    // Between two statements of one source: 10,000,000.00 less the 9,000,000.00 of June and the
    // 1,000,000.00 of October, which the value on the other source's statement holds.
    const between = at({
      flows: [
        flow(START, 'contribution', '9000000.00'),
        flow('2023-10-10', 'contribution', '1000000.00'),
      ],
      marks: [locked('14000000.00')],
      statements: [
        says('9000000.00', '0.00', { asOf: '2023-06-30' }),
        says('10000000.00', '0.00', { source: 'schedule' }),
        says('10000000.00', '3000000.00', next),
      ],
    });
    expect(between.reported!.paidInSince.toString()).toBe('0');
  });

  it('a payment made before the one a statement counted ahead moves the value, and leaves no IRR', () => {
    const next = { asOf: '2023-12-15' };
    const twoDays = fc.uniqueArray(fc.integer({ min: 1, max: 30 }), { minLength: 2, maxLength: 2 });
    fc.assert(
      fc.property(
        cents(5 * M, 30 * M),
        cents(M, 5 * M),
        cents(M, 5 * M),
        cents(20 * M, 60 * M),
        twoDays,
        fc.boolean(),
        fc.constantFrom('stated', 'silent', 'at cost'),
        (paid, between, ahead, mark, days, call, other) => {
          const [first, then] = [...days].sort((a, b) => a - b).map((n) => addDays(STATED, n));
          const [kind, before] = call
            ? (['contribution', 'distribution'] as const)
            : (['distribution', 'contribution'] as const);
          const flows = [
            flow(START, 'contribution', paid),
            flow(first!, before, between),
            flow(then!, kind, ahead),
          ];
          // The value counts the later of the two already, and not the earlier one of the other
          // kind, whether its statement says so or leaves that total out.
          const all = call ? D(paid).plus(ahead).toFixed(2) : paid;
          const own = says(
            other === 'stated' || (call && other === 'silent') ? all : null,
            call ? (other === 'stated' ? '0.00' : null) : ahead,
            other === 'at cost' ? { cost: all } : {},
          );
          const [paidIn, back] = call ? [D(all), D(between)] : [D(paid).plus(between), D(ahead)];
          const position = { flows, marks: [locked(mark)] };
          const figures = (...statements: StatedTotals[]): unknown => {
            const p = at({ ...position, statements });
            return [p.payments, p.totals.contributions, p.totals.distributions, p.nav].map(String);
          };
          const worth = call ? D(mark).minus(between) : D(mark).plus(between);
          const right = ['stated', paidIn, back, worth].map(String);
          expect(figures(own)).toEqual(right);
          for (const source of ['schedule', 'capital_account'] as const)
            expect(
              figures(own, says(paidIn.toFixed(2), back.toFixed(2), { ...next, source })),
            ).toEqual(right);
          // With a mark given after both there is a day for it to end on again.
          const marks = [locked(mark), locked(mark, '2023-12-20')];
          expect(at({ flows, marks, statements: [own] }).payments).toBe(
            other === 'stated' ? 'stated' : 'dated',
          );
        },
      ),
      { numRuns: 200 },
    );
  });

  it('tells what moved from what the source said both times, and not from what is on record', () => {
    const june = '2023-06-30';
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
    // The first call of all, made days after the statement of June that had counted it: on the day
    // of a value of June or of September that source had 10,000,000.00 paid in, and not twice that.
    for (const day of [june, STATED]) {
      const first = at({
        flows: [flow('2023-07-10', 'contribution', '10000000.00')],
        marks: [locked('12000000.00', day)],
        statements: [
          says('10000000.00', '0.00', { asOf: june }),
          says('10000000.00', '1000000.00', { asOf: '2023-12-15' }),
        ],
      });
      expect(first.nav!.toString()).toBe('11000000');
    }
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
    // Where this source had not said what came back by then, another one's word on it is read.
    const [march, june, september] = position.statements;
    const byOther = at({
      ...position,
      statements: [
        { ...march!, distributions: null },
        { ...june!, source: 'capital_account' },
        september!,
      ],
    });
    expect(byOther.reported!.receivedSince.toString()).toBe('1000000');
    expect(byOther.nav!.toString()).toBe('11000000');
  });

  it('sets later totals against the last word on them by the day of the value, of either source', () => {
    const june = '2023-06-30';
    const schedule = { source: 'schedule' } as const;
    fc.assert(
      fc.property(
        stated,
        fc.tuple(cents(2 * M, 9 * M), cents(2 * M, 9 * M)),
        payments(-91, 83, M),
        fc.constantFrom('nobody', 'the same source, short of it', 'the same source, the same day'),
        cents(1, M),
        ([paid, back, mark], unseen, flows, alsoSaid, apart) => {
          // On record are only payments made after June; more were made that nobody recorded.
          const later = flows.filter((f) => f.date > june);
          const between = later.filter((f) => f.date <= STATED);
          const [paidSince, backSince] = [
            sum(between, 'contribution').plus(unseen[0]),
            sum(between, ...BACK).plus(unseen[1]),
          ];
          const september = says(
            D(paid).plus(paidSince).toFixed(2),
            D(back).plus(backSince).toFixed(2),
          );
          const own =
            alsoSaid === 'the same source, the same day'
              ? [says(paid, back, { asOf: june })]
              : [says(D(paid).times('0.4').toFixed(2), '0.00', { asOf: '2022-12-31' })];
          // Beside the word of the same source for that day, another count of it is not read.
          const isRead = alsoSaid !== 'the same source, the same day';
          const other = says(isRead ? paid : D(paid).plus(apart).toFixed(2), back, {
            asOf: june,
            ...schedule,
          });
          const statements = [september, other, ...(alsoSaid === 'nobody' ? [] : own)];
          const now = at({ flows: later, marks: [locked(mark, june)], statements });
          fc.pre(now.payments === 'stated' && !now.reported!.usedUp);
          const after = sum(
            later.filter((f) => f.date > STATED),
            'contribution',
          );
          expect(now.reported!.paidInSince.toString()).toBe(paidSince.plus(after).toString());
          const gain = D(mark).plus(back).minus(paid);
          expect(gainOf(now)!.toString()).toBe(gain.toString());
        },
      ),
      { numRuns: 300 },
    );
    // 11,000,000.00 now, and 1,000,000.00 of it on record as paid in July. Two sources may count
    // fees apart or round: within 2% of the later total only the payment on record moved. Where the
    // other source had said as much or more, July's payment was in its word and in the value.
    for (const [before, nav] of [
      ['9950000.00', '13000000'],
      ['10100000.00', '13000000'],
      ['8000000.00', '15000000'],
      ['11000000.00', '12000000'],
      ['11500000.00', '12000000'],
    ] as const) {
      const now = at({
        flows: [flow('2023-07-20', 'contribution', '1000000.00')],
        marks: [locked('12000000.00', june)],
        statements: [
          says('11000000.00', '0.00'),
          says(before, '0.00', { asOf: june, ...schedule }),
        ],
      });
      expect(now.nav!.toString()).toBe(nav);
    }
  });

  it('moves by the totals that count, where another source has another sum on one of the days', () => {
    const june = '2023-06-30';
    const schedule = { source: 'schedule' } as const;
    /** What was paid in, what came back and the value of 20,000,000.00 in June, on September 30. */
    const now = (statements: StatedTotals[], flows: TypedCashFlow[] = []) => {
      const marks = [locked('20000000.00', june)];
      const { totals, nav } = at({ flows, statements, marks, asOf: STATED });
      return [totals.contributions, totals.distributions, nav].map((v) => v?.toString());
    };
    // The schedule has both days, and on the last one the capital account counts, which has more.
    const before = says('10000000.00', '2000000.00', { asOf: june, ...schedule });
    const beside = (paidIn: string, back: string, other = '2000000.00') =>
      now([before, says('10000000.00', other, schedule), says(paidIn, back)]);
    expect(beside('10000000.00', '5000000.00')).toEqual(['10000000', '5000000', '17000000']);
    expect(beside('13000000.00', '2000000.00')).toEqual(['13000000', '2000000', '23000000']);
    // Or less: what only the schedule has is in no figure, so it does not come off the value.
    expect(beside('10000000.00', '2000000.00', '5000000.00')).toEqual([
      ...['10000000', '2000000', '20000000'],
    ]);
    // On the day of the value 1,000,000.00 had come back, the schedule says; five days later the
    // capital account has 3,000,000.00: the rest came since, and not in the 91 days before.
    const early = says('10000000.00', '1000000.00', { asOf: june, ...schedule });
    const july = says('10000000.00', '3000000.00', { asOf: '2023-07-05' });
    const later = says('10000000.00', '3000000.00');
    expect(now([early, july, later])).toEqual(['10000000', '3000000', '18000000']);
    // A capital account of June 26 had counted what was paid on July 3, and the value had not.
    const bought = flow('2021-09-30', 'contribution', '10000000.00');
    const paid = [
      flow('2023-02-10', 'distribution', '1000000.00'),
      flow('2023-07-03', 'distribution', '4000000.00'),
    ];
    const ahead = says('10000000.00', '5000000.00', { asOf: '2023-06-26' });
    const september = says('10000000.00', '9000000.00');
    for (const said of [
      [ahead, early, september],
      [ahead, september],
    ])
      expect(now(said, [bought, ...paid])).toEqual(['10000000', '9000000', '12000000']);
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
    // No figure but the word on what is short, which it may still give of what came back.
    const { shortOf: _none, ...alone } = at({ marks: [locked('100.00')] });
    for (const silent of [
      says(null, null),
      says(null, '5.00'),
      // At cost is what was paid in only while nothing came back, and somebody says so.
      says(null, null, { cost: '80.00' }),
      says(null, '5.00', { cost: '80.00' }),
    ]) {
      const { shortOf: _told, ...one } = at({ marks: [locked('100.00')], statements: [silent] });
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

  it('leaves what came back open while a statement says that more did than is known', () => {
    const paid = flow('2021-09-30', 'contribution', '10000000.00');
    const back = (date: string, size = '2000000.00') => flow(date, 'distribution', size);
    const marks = [locked('12000000.00')];
    const june = { asOf: '2023-06-30' };
    const atCost = { source: 'schedule', cost: '8000000.00' };
    const shown = (flows: TypedCashFlow[], ...statements: StatedTotals[]) => {
      const p = at({ flows, marks, statements });
      const { invested, distributions, rvpi, tvpi, irrFlag } = pooledFigures(pooledOnDate([p]));
      return [p.payments, invested, distributions, rvpi, tvpi, irrFlag];
    };
    const open = ['stated', '10000000', null, '1.2', null, 'undated_flows'];
    // The totals that count are silent on what came back, and an earlier statement is not, or
    // another one of the same day.
    const silent = says('10000000.00', null, { source: 'schedule' });
    const twoBack = says('10000000.00', '2000000.00', june);
    expect(shown([paid], twoBack, silent)).toEqual(open);
    expect(
      shown([paid], says('10000000.00', null), says('10000000.00', '2000000.00', atCost)),
    ).toEqual(open);
    // They say that nothing did, and a later one that is silent on what was paid in says 2,000,000.00.
    const nothingBack = says('10000000.00', '0.00', june);
    expect(shown([paid], nothingBack, says(null, '2000000.00', atCost))).toEqual(open);
    expect(shown([], says('10000000.00', '1000000.00', june), says(null, '2000000.00'))).toEqual(
      open,
    );
    // Nobody says it by the as-of date, and the first statement after it does.
    const next = says('10000000.00', '2000000.00', { asOf: '2023-12-31' });
    expect(shown([paid], silent, next)).toEqual(open);

    // On record, by then or as one of the payments it counted ahead, it is no longer open.
    const alone = shown([paid, back('2022-06-30')]);
    expect(alone.slice(0, 3)).toEqual(['dated', '10000000', '2000000']);
    expect(shown([paid, back('2022-06-30')], twoBack, silent)).toEqual(alone);
    expect(shown([paid, back('2022-06-30')], nothingBack, says(null, '2000000.00'))).toEqual(alone);
    // The value of the day of that statement had counted it as well: 2 + 12 over 10.
    expect(shown([paid, back('2023-10-12')], silent, says(null, '2000000.00'))[4]).toBe('1.4');
    expect(shown([paid, back('2023-12-27')], silent, next)[0]).toBe('dated');
    // One it states less of than is on record says nothing.
    expect(shown([paid, back('2022-06-30', '9000000.00')], twoBack, silent)[0]).toBe('dated');
  });

  it('moves nothing but what was received when another statement says that more came back', () => {
    const paid = flow('2021-09-30', 'contribution', '10000000.00');
    const figures = (input: Partial<PositionOnDateInput>) => {
      const { totals, nav } = at(input);
      return [totals.contributions, totals.distributions, nav].map((v) => v?.toString() ?? null);
    };
    // The record holds what was paid in, the fees beside it: what was invested stays 10,000,000.00.
    const fee = flow('2022-03-31', 'fee', '500000.00');
    const marks = [locked('12000000.00')];
    const withFee = says('10500000.00', null, { source: 'schedule' });
    const twoBack = says('10500000.00', '2000000.00', { asOf: '2023-06-30' });
    expect(figures({ flows: [paid, fee], marks, statements: [withFee, twoBack] })).toEqual([
      '10000000',
      null,
      '12000000',
    ]);
    // A mark given for the first payment still holds it.
    const closing = flow('2023-10-05', 'contribution', '10000000.00');
    const december = says('10000000.00', null, { asOf: '2023-12-15' });
    const oneBack = says(null, '1000000.00', { asOf: '2023-12-15', source: 'schedule' });
    expect(
      figures({
        flows: [closing],
        marks: [locked('10000000.00')],
        statements: [december, oneBack],
      }),
    ).toEqual(['10000000', null, '10000000']);
    // What the source says came back since a mark still comes off it.
    const june = { marks: [locked('12000000.00', '2023-06-30')] };
    const own = [
      says('10000000.00', '1000000.00', { asOf: '2023-06-30' }),
      says('10000000.00', '3000000.00'),
    ];
    const fourBack = says(null, '4000000.00', { asOf: '2023-10-31', source: 'schedule' });
    expect(figures({ ...june, statements: own })).toEqual(['10000000', '3000000', '10000000']);
    expect(figures({ ...june, statements: [...own, fourBack] })).toEqual([
      '10000000',
      null,
      '10000000',
    ]);
  });

  it('what may still be called is as the statement says when more came back than is on record', () => {
    const account = (rest: Partial<StatedTotals>, flows: CommitmentAccountInput['flows']) =>
      commitmentAccount({
        commitment: '20000000.00',
        flows,
        marks: null,
        exitDate: null,
        asOf: AS_OF,
        statements: [
          says('10000000.00', null, rest),
          says('10000000.00', '3000000.00', { asOf: '2023-06-30' }),
        ],
      });
    const paid = { ...flow('2021-09-30', 'contribution', '9000000.00'), character: null };
    const ahead = { ...flow('2023-10-10', 'contribution', '1000000.00'), character: null };
    const again = { ...flow('2022-06-30', 'recallable', '1000000.00'), character: null };
    // The statement had counted the call of October, in what may still be called as well.
    const stated = account({ unfunded: '13000000.00' }, [paid, again, ahead]);
    expect(stated).toMatchObject({
      payments: 'stated',
      paidIn: '10000000',
      distributed: null,
      recallable: null,
      notSplitToDate: null,
      unfunded: '13000000',
    });
    // Without its word, what is on record of it: 20 - 10 + 1.
    expect(account({}, [paid, again, ahead]).unfunded).toBe('11000000');

    // The same where only the next statement says so, beside a value later than the one in force.
    const told = (periodEnd: string) =>
      commitmentAccount({
        commitment: '20000000.00',
        flows: [paid, again, { ...ahead, date: '2023-07-14' }],
        marks: [locked('18000000.00', periodEnd)],
        exitDate: null,
        asOf: AS_OF,
        statements: [
          says('10000000.00', '1000000.00', { unfunded: '9500000.00' }),
          says('10000000.00', '4000000.00', { asOf: '2023-12-31' }),
        ],
      });
    expect(told('2023-11-30')).toMatchObject({
      payments: 'stated',
      paidIn: '10000000',
      distributed: null,
      recallable: null,
      unfunded: '9500000',
    });
    // Beside a value of its own day every payment is on record: 20 - 10 + 1, whatever it says.
    expect(told(STATED)).toMatchObject({ payments: 'dated', unfunded: '11000000' });
  });

  it('what may still be called is open once a call after the statement in force is missing', () => {
    const account = (...later: StatedTotals[]) =>
      commitmentAccount({
        commitment: '20000000.00',
        flows: [{ ...flow('2021-09-30', 'contribution', '10000000.00'), character: null }],
        marks: [locked('18000000.00', '2023-11-30')],
        exitDate: null,
        asOf: AS_OF,
        statements: [says('10000000.00', '0.00', { unfunded: '10000000.00' }), ...later],
      });
    const open = { payments: 'missing', paidIn: null, unfunded: null };
    // 4,000,000.00 was called between the two, on this side of the day asked about or the other.
    const next = { asOf: '2023-12-31', unfunded: '6000000.00' };
    expect(account(says('14000000.00', '0.00', next))).toMatchObject(open);
    // A schedule of November has more left at cost than had been paid in by September.
    const november = { asOf: '2023-11-30', source: 'schedule', cost: '14000000.00' };
    expect(account(says(null, null, november))).toMatchObject(open);
    // Where that one says itself what may still be called, the call is in its word.
    expect(account(says(null, null, { ...november, unfunded: '6000000.00' }))).toMatchObject({
      ...open,
      unfunded: '6000000',
    });
  });

  it('what may still be called is open once a value shows a call after a statement of none', () => {
    const account = (...later: StatedTotals[]) =>
      commitmentAccount({
        commitment: '20000000.00',
        flows: [],
        marks: [locked('6000000.00', '2023-11-30')],
        exitDate: null,
        asOf: AS_OF,
        statements: [says('0.00', '0.00', { unfunded: '20000000.00' }), ...later],
      });
    const open = { payments: 'missing', paidIn: null };
    expect(account()).toMatchObject({ ...open, unfunded: null });
    // A schedule of the day of the value that gives it has the call in its word.
    const november = { asOf: '2023-11-30', source: 'schedule', unfunded: '14500000.00' };
    expect(account(says(null, null, november))).toMatchObject({ ...open, unfunded: '14500000' });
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
        fc.constantFrom(null, '2023-12-01'),
        cents(1, 90 * M),
        (began, later, latest, exitDate, paidIn) => {
          const flows = 'received' in began ? [flow(STATED, 'distribution', began.received)] : [];
          const marks = 'mark' in began ? [locked(began.mark)] : [];
          const input = {
            flows: [...later, ...flows],
            marks: [...marks, locked(latest, '2023-12-21')],
            exitDate,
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
            positionOnDate({ flows, marks, statements, asOf: early, exitDate: null });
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
          // An earlier one vouches for the payments up to it, and for a mark of its day or before.
          const before = { ...says(paid, null), asOf: '2023-06-30' };
          expect(asked([before, says(stated, null)]).payments).toBe('dated');
        },
      ),
      { numRuns: 200 },
    );
    // Each total by itself: with money back between the statement and the call it counted ahead no
    // day has both of them as it says, and still nothing is missing.
    const flows = [
      flow(START, 'contribution', '9000000.00'),
      flow('2023-10-03', 'distribution', '1500000.00'),
      flow('2023-10-05', 'contribution', '1000000.00'),
    ];
    const marks = [locked('12000000.00', '2023-06-30')];
    const read = (statement: StatedTotals): PositionOnDate =>
      positionOnDate({ flows, marks, statements: [statement], asOf: early, exitDate: null });
    expect(read(says('10000000.00', '0.00'))).toEqual({
      ...positionOnDate({ flows, marks, asOf: early, exitDate: null }),
      payments: 'dated',
    });
    expect(read(says('10000000.00', '3000000.00')).payments).toBe('missing');
    expect(read(says('12000000.00', '0.00')).payments).toBe('missing');
  });

  it('a value later than the statement in force leaves open what only the next one tells', () => {
    fc.assert(
      fc.property(
        cents(M, 20 * M),
        cents(0, 5 * M),
        cents(M, 60 * M),
        cents(0, 9 * M),
        cents(0, 9 * M),
        fc.boolean(),
        (paid, back, value, called, returned, isOnRecord) => {
          const flows = isOnRecord
            ? [flow(START, 'contribution', paid), flow('2020-06-30', 'distribution', back)]
            : [];
          const total = (first: string, more: string) => D(first).plus(more).toFixed(2);
          const asked = (statements: StatedTotals[]) =>
            positionOnDate({
              flows,
              marks: [locked(value, '2023-07-31')],
              statements: [{ ...says(paid, back), asOf: '2023-06-30' }, ...statements],
              asOf: '2023-08-15',
              exitDate: null,
            });
          const isMore = (first: string, more: string) =>
            D(total(first, more)).times('0.98').gt(first);
          const alone = asked([]);
          const next = asked([says(total(paid, called), total(back, returned))]);
          expect(next.nav).toEqual(alone.nav);
          expect(next.reported).toEqual(alone.reported);
          if (isMore(paid, called)) {
            expect(next.missing).toEqual({ shownBy: 'statement', date: STATED });
          } else if (isMore(back, returned)) {
            // Both say what was paid in: it is certain, whatever came back between them.
            expect(next.missing).toBeNull();
            expect(next.payments).toBe('stated');
            expect(next.totals.contributions).toEqual(alone.totals.contributions);
            expect(next.totals.distributions).toBeNull();
          } else {
            expect(next).toEqual(alone);
          }
        },
      ),
      { numRuns: 300 },
    );
  });

  it('a statement that is silent on what was paid in still shows that payments are missing', () => {
    const paid = flow('2021-09-30', 'contribution', '10000000.00');
    const back = (date: string) => flow(date, 'distribution', '2000000.00');
    const followOn = flow('2023-03-15', 'contribution', '2000000.00');
    const marks = [locked('12000000.00')];
    const atCost = (rest = {}) => says(null, null, { cost: '8000000.00', ...rest });
    const shown = (flows: TypedCashFlow[], statements: StatedTotals[], asOf = AS_OF) =>
      at({ flows, marks, statements, asOf }).missing;
    const byStatement = (date = STATED) => ({ shownBy: 'statement', date });
    // More came back than is on record: 1.4x, never 12 / 10.
    const returned = says(null, '2000000.00', { cost: '8000000.00' });
    expect(shown([paid], [returned])).toEqual(byStatement());
    expect(shown([paid], [says(null, '2000000.00')])).toEqual(byStatement());
    // More is left at cost than went in: never 12 / 2 over a follow-on alone.
    expect(shown([followOn], [atCost()])).toEqual(byStatement());
    // The totals in force say what was paid in up to their date, and no more than that.
    const early = says('2000000.00', '0.00', { asOf: '2023-06-30' });
    expect(shown([followOn], [early, atCost()])).toEqual(byStatement());
    expect(at({ marks, statements: [early, atCost()] })).toMatchObject({
      payments: 'missing',
      stated: { asOf: '2023-06-30' },
    });
    // The first one after the as-of date shows it as well, where none says so by then.
    const before = '2023-08-15';
    expect(shown([paid], [returned], before)).toEqual(byStatement());
    expect(shown([followOn], [atCost()], before)).toEqual(byStatement());
    const juneHeld = says(null, '0.00', { cost: '2000000.00', asOf: '2023-06-30' });
    expect(shown([followOn], [{ ...juneHeld, distributions: null }, atCost()], before)).toBeNull();
    // Nothing is missing once the record holds what they say, a payment counted ahead or a fee too.
    expect(shown([paid, back('2022-06-30')], [returned])).toBeNull();
    expect(shown([paid, back('2023-10-12')], [returned])).toBeNull();
    expect(shown([paid, back('2023-10-12')], [returned], '2023-10-11')).toEqual(byStatement());
    expect(shown([paid, back('2023-10-31')], [returned])).toEqual(byStatement());
    const fee = flow('2022-03-31', 'fee', '500000.00');
    expect(shown([paid, fee], [atCost({ cost: '10500000.00' })])).toBeNull();
    // Nor on a loan, whose cost may hold interest that was added to it and never paid in.
    const coupon = flow('2022-12-31', 'interest', '100000.00');
    const accreted = atCost({ cost: '10600000.00' });
    expect(shown([paid, coupon], [accreted])).toBeNull();
    for (const other of [{ kind: 'distribution' as const }, { amount: '0.00' }])
      expect(shown([paid, { ...coupon, ...other }], [accreted])).toEqual(byStatement());
    // Nor where somebody says later what was paid in, or says it beside what is left at cost.
    const later = says('2000000.00', '0.00');
    expect(shown([followOn], [atCost({ asOf: '2023-06-30' }), later])).toBeNull();
    expect(shown([followOn], [atCost({ paidIn: '2000000.00' })])).toBeNull();
    // An older one that a later one of its kind replaces says nothing either of what came back.
    const replaced = says(null, '5000000.00', { asOf: '2023-06-30' });
    expect(shown([paid, back('2022-06-30')], [replaced, returned])).toBeNull();
    // What is left at cost falls with each return, so an older one still shows what went in.
    const june = { asOf: '2023-06-30' };
    const fell = atCost({ cost: '1500000.00' });
    expect(shown([followOn], [atCost(june), fell])).toEqual(byStatement('2023-06-30'));
    expect(shown([followOn], [atCost({ ...june, cost: '2000000.00' }), fell])).toBeNull();
    // A call made after it explains what is left only where that is what is left with it.
    const call = (size: string) => flow('2023-10-20', 'contribution', size);
    const left = [atCost({ cost: '13000000.00' })];
    expect(shown([paid, back('2022-06-30'), call('4000000.00')], left)).toBeNull();
    expect(shown([paid, back('2022-06-30'), call('2000000.00')], left)).toEqual(byStatement());
    expect(shown([paid, back('2022-06-30'), call('9000000.00')], left)).toEqual(byStatement());
    expect(shown([paid, call('4000000.00')], left)).toEqual(byStatement());
  });

  it('what is left at cost after a return holds a call it counted ahead, as the value does', () => {
    fc.assert(
      fc.property(
        cents(10 * M, 30 * M),
        cents(M, 5 * M),
        fc.integer({ min: 0, max: 100 }),
        cents(M, 9 * M),
        cents(10 * M, 60 * M),
        fc.integer({ min: 1, max: 30 }),
        fc.boolean(),
        fc.boolean(),
        fc.constantFrom('distribution', 'principal', 'interest'),
        (paid, back, ofCapital, call, mark, days, givesBack, inForce, kind) => {
          const day = addDays(STATED, days);
          const flows = [
            flow(START, 'contribution', paid),
            flow('2022-06-30', kind, back),
            flow(day, 'contribution', call),
          ];
          const returned = D(back).times(ofCapital).div(100);
          const cost = D(paid).plus(call).minus(returned).toFixed(2);
          // So much is left that the record is short of it without the call.
          fc.pre(D(cost).times('0.98').gt(paid));
          const statements = [
            says(null, givesBack ? back : null, { cost }),
            ...(inForce ? [says(paid, back, { asOf: '2023-06-30' })] : []),
          ];
          const position = { flows, marks: [locked(mark)], statements };
          const p = at(position);
          expect([p.payments, p.missing]).toEqual(['dated', null]);
          expect(p.nav!.toString()).toBe(D(mark).toString());
          const before = at({ ...position, asOf: addDays(day, -1) });
          expect(before.missing).toEqual({ shownBy: 'statement', date: STATED });
          expect(before.nav!.toString()).toBe(D(mark).toString());
        },
      ),
      { numRuns: 200 },
    );
  });

  it('a silent statement that says no more than is known changes no figure', () => {
    fc.assert(
      fc.property(
        stated,
        payments(-1200, 83),
        fc.integer({ min: 0, max: 102 }),
        fc.integer({ min: 0, max: 102 }),
        fc.boolean(),
        fc.integer({ min: 0, max: 83 }),
        ([paid, back, mark], more, ofPaid, ofBack, inForce, behind) => {
          const flows = [flow(START, 'contribution', paid), ...more];
          const marks = [locked(mark)];
          const june = says(paid, back, { asOf: '2023-06-30' });
          const statements = inForce ? [june] : [];
          const day = addDays(STATED, behind);
          const by = at({ flows, marks, statements, asOf: day }).totals;
          const share = (sum: Decimal, percent: number): string =>
            sum.times(percent).div(100).toFixed(2, 1);
          const silent = says(null, share(by.distributions!, ofBack), {
            asOf: day,
            source: 'schedule',
            cost: share(by.contributions!, ofPaid),
          });
          fc.pre(!D(silent.distributions!).isZero());
          const alone = at({ flows, marks, statements });
          expect(at({ flows, marks, statements: [...statements, silent] })).toEqual(alone);
        },
      ),
      { numRuns: 200 },
    );
  });

  it('a statement that nothing was paid in answers up to its own date, and for nothing after it', () => {
    const nothing = says('0.00', '0.00');
    const shown = (input: Partial<PositionOnDateInput>) =>
      at({ ...input, statements: [nothing, ...(input.statements ?? [])] });
    const value = locked('9000000.00', '2023-11-30');
    const byMark = { shownBy: 'mark', date: '2023-11-30' };
    // A value two months later rests on payments nobody recorded, and stands alone.
    const alone = shown({ marks: [value] });
    expect(alone).toMatchObject({ payments: 'missing', missing: byMark });
    expect(pooledFigures(pooledOnDate([alone]))).toMatchObject({
      invested: null,
      nav: '9000000',
      irrFlag: 'payments_missing',
    });
    // A call after it does not make the multiple 10.0x.
    const call = flow('2023-12-15', 'contribution', '1000000.00');
    expect(shown({ marks: [value], flows: [call] }).missing).toEqual(byMark);
    // So does the first money received, on record or by the word of another statement.
    const back = flow('2023-11-15', 'distribution', '500000.00');
    expect(shown({ marks: [value], flows: [back, call] }).missing).toEqual({
      shownBy: 'receipt',
      date: '2023-11-15',
    });
    const returned = says(null, '500000.00', { asOf: '2023-10-31', source: 'schedule' });
    expect(shown({ statements: [returned], flows: [call] }).missing).toEqual({
      shownBy: 'statement',
      date: '2023-10-31',
    });
    // Its own date is in its word: a fund may invest on credit before it calls anything.
    const early = locked('300000.00');
    const called = flow('2023-11-15', 'contribution', '5000000.00');
    expect(shown({ marks: [early] })).toMatchObject({ payments: 'dated', missing: null });
    const first = shown({ marks: [early], flows: [called] });
    expect(first.payments).toBe('dated');
    expect(pooledFigures(pooledOnDate([first])).grossMoic).toBe('1.06');
    // A payment by the day of the value is what the value rests on, one it was given for as well.
    expect(shown({ marks: [value], flows: [called] })).toMatchObject({ missing: null });
    const soon = flow('2023-12-10', 'contribution', '8800000.00');
    expect(shown({ marks: [value], flows: [soon] })).toMatchObject({
      missing: null,
      reported: { countedFrom: '2023-12-10' },
    });
    // The next one that says what was paid in answers for the value again.
    const next = says('8000000.00', '0.00', { asOf: '2023-12-15' });
    expect(shown({ marks: [value], statements: [next] })).toMatchObject({
      payments: 'stated',
      missing: null,
    });
  });

  it('a statement of nothing before everything else hides no gap and changes no figure', () => {
    const marks = fc.array(
      fc
        .tuple(cents(0, 40 * M), fc.integer({ min: 1, max: 83 }))
        .map(([value, days]) => locked(value, addDays(STATED, days))),
      { maxLength: 2 },
    );
    const sold = fc.option(fc.integer({ min: 1, max: 83 }).map((days) => addDays(STATED, days)));
    fc.assert(
      fc.property(payments(1, 83, 20 * M), marks, sold, (flows, values, exitDate) => {
        const input = { flows, marks: values, exitDate };
        const { stated: inForce, ...beside } = at({ ...input, statements: [says('0.00', '0.00')] });
        expect(inForce!.paidIn.isZero()).toBe(true);
        expect({ ...beside, stated: null }).toEqual(at(input));
      }),
      { numRuns: 300 },
    );
  });

  it('a position nobody paid into, marked or stated is not funded yet, and counts as nothing', () => {
    const unfunded = at({});
    expect(unfunded.payments).toBe('dated');
    expect(unfunded.totals.contributions!.isZero()).toBe(true);
    const worthNothing = at({ marks: [locked('0.00')] });
    expect(worthNothing.payments).toBe('dated');
    expect(pooledOnDate([worthNothing])).toMatchObject({
      invested: null,
      irrFlag: 'insufficient_flows',
    });
    // One that was sold had been paid for (rule 18.4 (f)).
    const over = at({ exitDate: '2023-03-31' });
    expect(over.missing).toEqual({ shownBy: 'exit', date: '2023-03-31' });
    expect(pooledOnDate([over])).toMatchObject({ invested: null, irrFlag: 'payments_missing' });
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

describe('a day before a payment the statement had counted (docs/08 section 18)', () => {
  /** What is shown but for the IRR, which needs every payment to be on record by the day. */
  const shown = (p: PositionOnDate): unknown => ({
    ...pooledFigures(pooledOnDate([p])),
    since: [p.reported!.paidInSince, p.reported!.receivedSince].map(String),
    grossIrr: null,
    irrFlag: null,
  });
  const million = (n: number): string => (n * M).toFixed(2);

  it('shows from the date of the statement what it shows once the last of them is made', () => {
    const ahead = fc.uniqueArray(
      fc.tuple(fc.integer({ min: 1, max: 30 }), fc.boolean(), cents(M, 3 * M)),
      { selector: ([day]) => day, minLength: 1, maxLength: 3 },
    );
    fc.assert(
      fc.property(
        fc.oneof(cents(5 * M, 30 * M), fc.constant('0.00')),
        fc.oneof(cents(M, 4 * M), fc.constant('0.00')),
        ahead,
        cents(20 * M, 60 * M),
        fc.boolean(),
        fc.constantFrom('schedule', 'capital_account'),
        (paid, back, counted, mark, isOlder, source) => {
          const isFirst = D(paid).isZero();
          fc.pre(!isFirst || (counted.some(([, call]) => call) && D(back).isZero() && !isOlder));
          const flows = [
            flow(START, 'contribution', paid),
            flow('2022-06-30', 'distribution', back),
            ...counted.map(([day, call, size]) =>
              flow(addDays(STATED, day), call ? 'contribution' : 'distribution', size),
            ),
          ];
          const totals = says(
            sum(flows, 'contribution').toFixed(2),
            sum(flows, 'distribution').toFixed(2),
            { source },
          );
          const position = {
            flows,
            marks: [locked(mark, isOlder ? '2023-06-30' : STATED)],
            statements: [totals],
          };
          const last = Math.max(...counted.map(([day]) => day));
          const made = at({ ...position, asOf: addDays(STATED, last) });
          expect(made.payments).toBe('dated');
          const figures = shown(made);
          for (let day = 0; day < last; day += 1) {
            const before = at({ ...position, asOf: addDays(STATED, day) });
            expect(before.payments).toBe('stated');
            expect(shown(before)).toEqual(figures);
          }
        },
      ),
      { numRuns: 200 },
    );
  });

  it('adds none of them to the totals, to the value or to what was called', () => {
    // 10,600,000.00 as stated counts 1,200,000.00 of 5 October and 2,500,000.00 of the 17th.
    const position = {
      flows: [
        flow('2023-02-19', 'contribution', million(6.9)),
        flow('2023-10-05', 'contribution', million(1.2)),
        flow('2023-10-17', 'contribution', million(2.5)),
      ],
      marks: [locked(million(13.25))],
      statements: [says(million(10.6), '0.00', { unfunded: million(9.4) })],
    };
    for (const asOf of ['2023-10-04', '2023-10-05', '2023-10-16', '2023-10-17']) {
      expect(shown(at({ ...position, asOf }))).toMatchObject({
        invested: '10600000',
        nav: '13250000',
        grossMoic: '1.25',
      });
      const account = commitmentAccount({
        ...position,
        flows: position.flows.map((f) => ({ ...f, character: null })),
        commitment: million(20),
        exitDate: null,
        asOf,
      });
      expect(account.unfunded).toBe('9400000');
    }
  });

  it('holds first calls to be in the total they come to, whatever came back between them', () => {
    const position = {
      flows: [
        flow('2023-10-13', 'contribution', million(20)),
        flow('2023-10-21', 'distribution', million(4.5)),
        flow('2023-10-25', 'contribution', million(2.7)),
      ],
      marks: [locked(million(27.24))],
      statements: [says(million(22.7), '0.00')],
    };
    const worth = { invested: '22700000', grossMoic: '1.2' };
    for (const asOf of [STATED, '2023-10-13', '2023-10-20'])
      expect(shown(at({ ...position, asOf }))).toMatchObject({ ...worth, nav: '27240000' });
    for (const asOf of ['2023-10-21', '2023-10-25', AS_OF])
      expect(shown(at({ ...position, asOf }))).toMatchObject({ ...worth, nav: '22740000' });
  });

  it('brings a value to the payments the totals hold, also where nobody had stated any by its day', () => {
    const june = [locked(million(12), '2023-06-30')];
    const start = flow(START, 'contribution', million(9));
    // The call of 10 October is in the 10,000,000.00: 13 / 10 and never 12 / 10.
    const called = {
      flows: [start, flow('2023-10-10', 'contribution', million(1))],
      marks: june,
      statements: [says(million(10), '0.00')],
    };
    // And so is what came back that day: (1 + 11) / 9 and never (1 + 12) / 9.
    const returned = {
      flows: [start, flow('2023-10-10', 'distribution', million(1))],
      marks: june,
      statements: [says(million(9), million(1))],
    };
    for (const asOf of [STATED, '2023-10-09', '2023-10-10']) {
      expect(shown(at({ ...called, asOf }))).toMatchObject({ nav: '13000000', grossMoic: '1.3' });
      expect(shown(at({ ...returned, asOf }))).toMatchObject({
        nav: '11000000',
        grossMoic: '1.3333333333',
      });
    }
    expect(shown(at({ ...called, asOf: '2023-09-29' }))).toMatchObject({ nav: '12000000' });
  });

  it('leaves a total open that does not count such a payment while the value does', () => {
    const start = flow(START, 'contribution', million(9));
    const schedule = { source: 'schedule' };
    // A schedule at cost counts a draw of ten days later; interest was received on the loan.
    const loan = {
      flows: [
        start,
        flow('2022-09-30', 'interest', million(0.5)),
        flow('2023-10-10', 'contribution', million(1)),
      ],
      marks: [locked(million(10.1))],
      statements: [says(null, null, { ...schedule, cost: million(10) })],
    };
    for (const asOf of [STATED, '2023-10-09'])
      expect(at({ ...loan, asOf })).toMatchObject({
        payments: 'missing',
        missing: { shownBy: 'statement', date: STATED },
        nav: D(million(10.1)),
      });
    expect(shown(at({ ...loan, asOf: '2023-10-10' }))).toMatchObject({ grossMoic: '1.06' });
    // Somebody states the totals between the two, without the call the value counts.
    const between = { asOf: '2023-10-05' };
    const apart = at({
      flows: [start, flow('2023-10-20', 'contribution', million(1))],
      marks: [locked(million(14))],
      statements: [says(million(10), '0.00', schedule), says(million(9), '0.00', between)],
      asOf: '2023-10-12',
    });
    expect(apart).toMatchObject({
      payments: 'missing',
      missing: { shownBy: 'statement', date: STATED },
      nav: D(million(14)),
    });
    // The same with money received: the value is net of it, and what was received is not known.
    const net = at({
      flows: [start, flow('2023-10-20', 'distribution', million(1))],
      marks: [locked(million(14))],
      statements: [says(million(9), million(1), schedule), says(million(9), '0.00', between)],
      asOf: '2023-10-12',
    });
    expect(net).toMatchObject({ payments: 'stated', totals: { distributions: null } });
    expect(shown(net)).toMatchObject({ invested: '9000000', grossMoic: null, nav: '14000000' });
  });
});

describe('a payment smaller than the 2% that a statement had counted ahead (docs/08 section 18)', () => {
  const money = (millions: number): string => (millions * M).toFixed(2);

  it('is in the value from the day it is made, while the record holds the statement all along', () => {
    fc.assert(
      fc.property(
        cents(20 * M, 60 * M),
        cents(20 * M, 90 * M),
        cents(M, 30 * M),
        fc.integer({ min: 2, max: 19 }),
        fc.integer({ min: 1, max: 30 }),
        fc.boolean(),
        (paid, back, mark, perMille, days, call) => {
          const day = addDays(STATED, days);
          const small = D(call ? paid : back)
            .times(perMille)
            .div(1000)
            .toFixed(2);
          const flows = [
            flow(START, 'contribution', paid),
            flow('2022-06-30', 'distribution', back),
            flow(day, call ? 'contribution' : 'distribution', small),
          ];
          const whole = (total: string): string => D(total).plus(small).toFixed(2);
          const statements = [call ? says(whole(paid), back) : says(paid, whole(back))];
          const position = { flows, marks: [locked(mark)], statements };
          const before = at({ ...position, asOf: addDays(day, -1) });
          const made = at(position);
          for (const [p, countedFrom] of [
            [before, STATED],
            [made, day],
          ] as const) {
            expect(p.payments).toBe('dated');
            expect(p.nav!.toFixed(2)).toBe(D(mark).toFixed(2));
            expect(p.reported!.countedFrom).toBe(countedFrom);
          }
        },
      ),
      { numRuns: 100 },
    );
  });

  // 50 paid in, 99 back of which 1.5 is paid on October 12, and 12 left.
  const receipt = flow('2023-10-12', 'distribution', money(1.5));
  const paid = flow('2016-09-30', 'contribution', money(50));
  const returned = (millions: number): TypedCashFlow =>
    flow('2021-09-30', 'distribution', money(millions));
  const beside = { marks: [locked(money(12))], statements: [says(money(50), money(99))] };

  it('comes off the value once, whatever else was paid in the weeks after the statement', () => {
    const made = at({ ...beside, flows: [paid, returned(97.5), receipt] });
    expect(made.nav!.toNumber()).toBe(12 * M);
    const over = [
      { date: '2016-09-30', amount: `-${money(50)}` },
      { date: '2021-09-30', amount: money(97.5) },
      { date: '2023-10-12', amount: money(13.5) },
    ];
    const { grossMoic, grossIrr } = pooledFigures(pooledOnDate([made]));
    expect(grossMoic).toBe('2.22');
    expect(D(grossIrr!).toFixed(8)).toBe(xirr(over).value!.toFixed(8));
    // The statement does not have a call of October 5: it is added, and as no day has both the call
    // and the whole of the value, the IRR stays the one on the date of the mark.
    const call = flow('2023-10-05', 'contribution', money(0.6));
    const both = at({ ...beside, flows: [paid, returned(97.5), call, receipt] });
    expect([both.payments, both.reported!.countedFrom]).toEqual(['dated', STATED]);
    expect(both.nav!.toNumber()).toBe(12.6 * M);
    expect(both.totals.distributions!.toNumber()).toBe(99 * M);
  });

  it('is a payment like any other where it does not bring the record to what is stated', () => {
    // 98.7 of 99: something else is not on record, and nothing shows what the statement had counted.
    const now = at({ ...beside, flows: [paid, returned(97.2), receipt] });
    expect([now.payments, now.nav!.toNumber()]).toEqual(['dated', 10.5 * M]);
  });

  it('is the last of a total that an earlier one had brought to within the 2%', () => {
    const flows = [
      flow(START, 'contribution', money(90)),
      flow('2023-10-05', 'contribution', money(9)),
      flow('2023-10-17', 'contribution', money(1)),
    ];
    const position = { flows, marks: [locked(money(120))], statements: [says(money(100), '0.00')] };
    for (const [asOf, in_, payments] of [
      ['2023-10-04', 100, 'stated'],
      ['2023-10-10', 99, 'dated'],
      [AS_OF, 100, 'dated'],
    ] as const) {
      const p = at({ ...position, asOf });
      expect([p.payments, p.totals.contributions!.toNumber()]).toEqual([payments, in_ * M]);
      expect(p.nav!.toNumber()).toBe(120 * M);
    }
  });

  it('is the last of what is left at cost too, where what came back was income', () => {
    const flows = [
      flow(START, 'contribution', money(40)),
      flow('2022-06-30', 'distribution', money(3)),
      flow('2023-10-05', 'contribution', money(9)),
      flow('2023-10-17', 'contribution', money(0.5)),
    ];
    const schedule = says(null, money(3), { source: 'schedule', cost: money(49.5) });
    const p = at({ flows, marks: [locked(money(60))], statements: [schedule] });
    expect([p.payments, p.totals.contributions!.toNumber()]).toEqual(['dated', 49.5 * M]);
    expect([p.nav!.toNumber(), p.reported!.countedFrom]).toEqual([60 * M, '2023-10-17']);
  });

  it('is in stated totals and in what may still be called once too', () => {
    const flows = [
      flow('2016-09-30', 'contribution', money(49.2)),
      flow('2023-10-05', 'contribution', money(0.8)),
    ].map((f) => ({ ...f, character: null }));
    const account = (statements: StatedTotals[]): unknown => {
      const {
        payments: basis,
        paidIn,
        unfunded,
        nav,
      } = commitmentAccount({
        commitment: money(80),
        asOf: AS_OF,
        exitDate: null,
        flows,
        marks: [locked(money(12))],
        statements,
      });
      return [basis, paidIn, unfunded, nav];
    };
    const open = { unfunded: money(31) };
    // What came back is on nobody's record: the statement has it, or is silent on it after another.
    const all = ['stated', String(50 * M), String(31 * M), String(12 * M)];
    expect(account([says(money(50), money(99), open)])).toEqual(all);
    const june = says(money(49.2), money(99), { asOf: '2023-06-30' });
    expect(account([june, says(money(50), null, open)])).toEqual(all);
  });
});

describe('pools with something open (docs/08 section 18)', () => {
  const member = fc
    .tuple(
      stated,
      payments(1, 83),
      fc.constantFrom('dated', 'stated', 'silent', 'alone', 'unmarked'),
      // Held; sold before the statement's date; or sold since, so that its last value may stand.
      fc.constantFrom(null, null, '2023-08-15', '2023-11-01'),
    )
    .map(([[paid, back, mark], later, how, exitDate]) => {
      const marks = how === 'unmarked' ? [] : [locked(mark)];
      const flows =
        how === 'dated' || how === 'unmarked'
          ? [flow(START, 'contribution', paid), ...later]
          : later;
      const statements =
        how === 'stated' ? [says(paid, back)] : how === 'silent' ? [says(paid, null)] : [];
      return at({ flows, marks, statements, exitDate });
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

  it('gives its multiples alone as with its return, and works no return out for them', () => {
    const pow = vi.spyOn(OurDecimal.prototype, 'pow');
    fc.assert(
      fc.property(fc.array(member, { maxLength: 5 }), (positions) => {
        const { grossIrr: _irr, irrFlag: _flag, ...multiples } = pooledOnDate(positions);
        pow.mockClear();
        expect(multiplesOnDate(positions)).toEqual(multiples);
        expect(pow).not.toHaveBeenCalled();
      }),
      { numRuns: 200 },
    );
    pow.mockRestore();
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
          withoutPayments: count((p) => p.totals.contributions === null),
          // What was paid into one whose sale was never paid is known, and in the sum.
          withoutDistributions: count(
            (p) => p.totals.contributions !== null && p.totals.distributions === null,
          ),
          withoutDates: count((p) => known(p) === 'stated'),
        });
        // Each sum of the pool is open while a count of those it lacks says so, and only then.
        const whole = pooledFigures(pooledOnDate(positions));
        const { withoutValue, withoutPayments, withoutDistributions } = coverage!;
        expect([whole.nav, whole.invested, whole.distributions].map((v) => v === null)).toEqual([
          withoutValue > 0,
          withoutPayments > 0,
          withoutPayments + withoutDistributions > 0,
        ]);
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

describe('the totals a period opened with (docs/08 rules 18.5 and 18.10)', () => {
  const QUARTER = '2023-07-01';
  const JUNE = '2023-06-30';
  /** Totals of a quarter end, and how much of each was paid in and received in the quarter. */
  const quarter = fc.tuple(
    cents(10 * M, 40 * M),
    cents(0, 30 * M),
    cents(0, 10 * M),
    cents(0, 9 * M),
    fc.integer({ min: 0, max: 100 }),
  );
  const period = (called: string | null, back: string | null, periodStart = QUARTER) => ({
    periodStart,
    contributionsInPeriod: called,
    distributionsInPeriod: back,
  });

  it('are worth a statement of the day before it: the same value, gain and quarter', () => {
    fc.assert(
      fc.property(
        quarter,
        cents(20 * M, 60 * M),
        payments(1, 83),
        fc.integer({ min: 0, max: 7 }),
        ([paid, back, called, , share], mark, flows, early) => {
          const returned = D(back).times(share).div(100).toFixed(2);
          const one = says(paid, back, period(called, returned));
          const opened = {
            ...says(D(paid).minus(called).toFixed(2), D(back).minus(returned).toFixed(2)),
            asOf: JUNE,
          };
          const marks = [locked(mark, addDays(JUNE, early))];
          const [short, long] = [
            { flows, marks, exitDate: null, statements: [one] },
            { flows, marks, exitDate: null, statements: [says(paid, back), opened] },
          ];
          expect(at(short)).toEqual(at(long));
          const moved = movedBetween(short, JUNE, STATED);
          expect(moved.paidIn!.eq(called)).toBe(true);
          expect(moved.received!.eq(returned)).toBe(true);
          expect(movedBetween(long, JUNE, STATED)).toEqual(moved);
          // They are never the totals in force: on the day itself nothing is stated yet.
          expect(at({ ...short, asOf: JUNE }).stated).toBeNull();
        },
      ),
      { numRuns: 100 },
    );
  });

  it('say nothing of a quarter that began more than a week after them', () => {
    fc.assert(
      fc.property(quarter, fc.integer({ min: 8, max: 400 }), ([paid, back, called], days) => {
        fc.pre(D(called).gt(ZERO));
        const start = addDays(JUNE, 1 - days);
        const statements = [says(paid, back, period(called, '0', start))];
        const marks = [locked('12000000.00', JUNE)];
        // The value is brought on from the last word there is, however old, so that it makes no
        // gain of its own. How much of that went in before June 30 nobody can say, nor a quarter:
        // only that something did since the last word on it.
        expect(at({ marks, statements }).nav!.eq(D('12000000').plus(called))).toBe(true);
        expect(
          movedBetween({ flows: [], marks, statements, exitDate: null }, JUNE, STATED),
        ).toEqual({ paidIn: null, received: D('0'), hasMoved: true });
      }),
      { numRuns: 100 },
    );
  });

  it('a quarter between two statements that the payments on record do not explain is not known', () => {
    fc.assert(
      fc.property(
        cents(M, 20 * M),
        cents(M, 9 * M),
        fc.integer({ min: 0, max: 97 }),
        (paid, more, share) => {
          const flows = [
            flow('2023-08-15', 'contribution', D(more).times(share).div(100).toFixed(2)),
          ];
          const then = { ...says(paid, '0'), asOf: '2023-03-31' };
          const now = { ...says(D(paid).plus(more).toFixed(2), '0'), asOf: '2023-12-31' };
          const record = { flows, marks: [], statements: [then, now], exitDate: null };
          const [q2, q3, year] = [
            movedBetween(record, '2023-03-31', JUNE),
            movedBetween(record, JUNE, STATED),
            movedBetween(record, '2023-03-31', '2023-12-31'),
          ];
          expect([q2.paidIn, q3.paidIn]).toEqual([null, null]);
          // Over the whole time between them it is, and nothing came back in any part of it.
          expect(year.paidIn!.eq(more)).toBe(true);
          expect([q2, q3, year].every((m) => m.received!.isZero())).toBe(true);
        },
      ),
      { numRuns: 100 },
    );
  });
});

describe('a sale beside totals stated without their dates (docs/08 section 2, After a sale)', () => {
  it('is not taken for paid by what came back long before the sale', () => {
    // 98,000,000 came back between the two statements, and the record says when: before the mark.
    // So nothing of the last 1,000,000 has come back since.
    const flows = [flow('2023-05-15', 'distribution', '98000000.00')];
    const statements = [
      { ...says('50000000.00', '0'), asOf: '2023-03-31' },
      says('50000000.00', '98000000.00'),
    ];
    const sold = at({
      flows,
      statements,
      marks: [locked('1000000.00', '2023-06-30')],
      exitDate: '2023-10-16',
    });
    expect([sold.payments, sold.nav!.toString()]).toEqual(['stated', '1000000']);
    // With no earlier statement it may have come back since, and nothing says that it did not.
    const alone = at({
      flows: [],
      statements: statements.slice(1),
      marks: [locked('1000000.00', '2023-06-30')],
      exitDate: '2023-10-16',
    });
    expect(alone.nav!.toString()).toBe('0');
  });

  it('counts what is stated as received over what is on record while there is no value at all', () => {
    // The statement counts 1,000,000 back; more is on record, and the paid in falls short of it.
    const flows = [flow('2023-05-15', 'distribution', '6000000.00')];
    const statements = [says('10000000.00', '1000000.00')];
    const sold = at({ flows, statements, exitDate: '2023-10-16' });
    expect([sold.nav, sold.totals.distributions!.toString()]).toEqual([null, '1000000']);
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

describe('of which total some is not on record, and by whose word (docs/08 rule 18.4)', () => {
  const NONE = { paidIn: null, received: null };

  it('is of neither once what it falls short of is on record, and the other one stays as it was', () => {
    const word = fc.tuple(cents(0, 12 * M), fc.option(cents(0, 12 * M)));
    fc.assert(
      fc.property(payments(-900, 60), word, (flows, [paid, back]) => {
        const read = (...more: TypedCashFlow[]) =>
          at({ flows: [...flows, ...more], statements: [says(paid, back)] }).shortOf;
        const short = read();
        const by = flows.filter((f) => f.date <= STATED);
        for (const [side, kind, total] of [
          ['paidIn', 'contribution', D(paid).minus(sum(by, 'contribution'))],
          ['received', 'distribution', D(back ?? '0').minus(sum(by, ...BACK))],
        ] as const) {
          if (short[side] === null) continue;
          expect(short[side]).toBe(STATED);
          expect(read(flow(STATED, kind, total.toFixed(2)))).toEqual({ ...short, [side]: null });
        }
      }),
      { numRuns: 300 },
    );
  });

  it('is of one at least where a statement shows that payments are missing, and of none on dated ones', () => {
    const day = (from: number, to: number) =>
      fc.integer({ min: from, max: to }).map((days) => addDays(STATED, days));
    const word = fc
      .record({
        asOf: day(-200, 120),
        source: fc.constantFrom('capital_account' as const, 'schedule' as const),
        paidIn: fc.option(cents(0, 12 * M)),
        cost: fc.option(cents(0, 12 * M)),
        distributions: fc.option(cents(0, 6 * M)),
      })
      .map((rest) => says(rest.paidIn, rest.distributions, rest));
    // Nothing paid in, and what two later ones say came back: chance alone hardly ever has them.
    const nothingYet = fc
      .tuple(day(1, 83), cents(1, M), fc.constantFrom('0.00', null), cents(M, 6 * M))
      .map(([on, back, paidIn, more]) => [
        says('0.00', '0.00'),
        says(null, back, { asOf: on }),
        says(paidIn, more, { asOf: addDays(AS_OF, 9) }),
      ]);
    const words = fc.oneof(fc.array(word, { maxLength: 4 }), nothingYet);
    const marks = fc.array(
      fc
        .tuple(fc.oneof(fc.constant('0.00'), cents(0, 20 * M)), day(-100, 80))
        .map(([value, on]) => locked(value, on)),
      { maxLength: 1 },
    );
    const paid = fc.oneof(fc.constant([]), payments(-900, 110));
    fc.assert(
      fc.property(paid, words, marks, (flows, statements, valued) => {
        const p = at({ flows, statements, marks: valued });
        const { shortOf, missing, totals, stated: inForce } = p;
        if (missing?.shownBy === 'statement')
          expect([shortOf.paidIn, shortOf.received]).toContain(missing.date);
        if (p.payments === 'dated') expect(shortOf).toEqual(NONE);
        // Received is open beside what was paid in where nobody states it, or by that word.
        if (totals.contributions !== null && totals.distributions === null)
          expect(inForce?.distributions === null || shortOf.received !== null).toBe(true);
      }),
      { numRuns: 1000 },
    );
  });

  it('names each of the two by the statement that says more of it', () => {
    const followOn = flow('2023-03-15', 'contribution', '2000000.00');
    const atCost = says(null, null, { cost: '8000000.00', asOf: '2023-06-30' });
    const back = says(null, '1000000.00');
    const marks = [locked('12000000.00')];
    expect(at({ flows: [followOn], marks, statements: [atCost, back] })).toMatchObject({
      missing: { shownBy: 'statement', date: STATED },
      shortOf: { paidIn: '2023-06-30', received: STATED },
    });
  });

  it('names one day where two statements after one of nothing paid in say that more came back', () => {
    const known = [
      says('0.00', '0.00'),
      says(null, '500000.00', { asOf: '2023-10-31', source: 'schedule' }),
      says('0.00', '900000.00', { asOf: '2023-12-31' }),
    ];
    const nothingLeft = locked('0.00', '2023-11-30');
    expect(at({ marks: [nothingLeft], statements: known })).toMatchObject({
      missing: { shownBy: 'statement', date: '2023-12-31' },
      shortOf: { paidIn: null, received: '2023-12-31' },
    });
  });

  it('is of neither where only the value waits for the next one (worked example 10)', () => {
    const flows = [
      flow('2021-09-30', 'contribution', '9000000.00'),
      flow('2023-10-03', 'distribution', '1500000.00'),
      flow('2023-10-05', 'contribution', '1000000.00'),
    ];
    for (const said of [
      says('10000000.00', '0.00'),
      says('10000000.00', null),
      says(null, null, { cost: '10000000.00' }),
    ])
      expect(at({ flows, marks: [locked('14000000.00')], statements: [said] })).toMatchObject({
        payments: 'stated',
        missing: null,
        shortOf: NONE,
      });
  });
});

describe('a stated total beside a sum of payments (docs/08 rule 18.2)', () => {
  it('is that sum within 2% of the total either way, to the cent', () => {
    const total = '10000000.00';
    const answers = ['9799999.99', '9800000.00', '10000000.00', '10200000.00', '10200000.01'].map(
      (sum) => isStatedTotal(total, sum),
    );
    expect(answers).toEqual([false, true, true, true, false]);
    expect([isStatedTotal('0', '0.00'), isStatedTotal('0', '0.01')]).toEqual([true, false]);
  });
});

describe('what the payments on record cost to add up, counted and not timed', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });
  const DAYS = 300;
  const paidDaily = (): TypedCashFlow[] => [
    flow(START, 'contribution', '1000.00'),
    ...Array.from({ length: DAYS }, (_, i) => flow(addDays(START, i + 1), 'distribution', '1.00')),
  ];
  const worth = (flows: readonly TypedCashFlow[]): { value: Decimal; added: number } => {
    const plus = vi.spyOn(OurDecimal.prototype, 'plus');
    const { value } = valueOnDate(locked('900.00'), flows, AS_OF, [says('1000.00', '300.00')]);
    const added = plus.mock.calls.length;
    vi.restoreAllMocks();
    return { value, added };
  };

  it('a list nobody can change any more is added up once for each day', () => {
    const flows = Object.freeze(paidDaily());
    const first = worth(flows);
    expect(first.added).toBeGreaterThan(DAYS);
    const again = worth(flows);
    expect(again.value.eq(first.value)).toBe(true);
    expect(again.added).toBeLessThan(DAYS / 10);
  });

  it('a list that can still change is read as it stands each time', () => {
    const flows = paidDaily();
    expect(worth(flows).value.eq('900')).toBe(true);
    flows.push(flow(addDays(STATED, 40), 'distribution', '100.00'));
    expect(worth(flows).value.eq('800')).toBe(true);
  });

  it('a pool whose open positions leave one set for its multiples and its IRR solves that one once', () => {
    const paid = at({
      flows: [flow(START, 'contribution', '1000.00')],
      marks: [locked('1500.00')],
    });
    const unmarked = at({ flows: [flow(START, 'contribution', '1000.00')] });
    const pow = vi.spyOn(OurDecimal.prototype, 'pow');
    const coverage = poolCoverage([paid, unmarked, paid]);
    expect(coverage).toMatchObject({ withoutValue: 1, irrOver: { count: 2, irrFlag: null } });
    expect(coverage!.irrOver!.grossIrr).not.toBeNull();
    // One solved rate raises a decimal to a power once (irr.test.ts).
    expect(pow.mock.calls).toHaveLength(1);
  });
});
