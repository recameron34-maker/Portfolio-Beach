import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import {
  D,
  NOT_CALCULABLE_BAND,
  ONE,
  ZERO,
  addDays,
  commitmentAccount,
  commitmentAccountIn,
  daysBetween,
  entryCohortBands,
  exchanged,
  gainByDriver,
  gainInCurrency,
  inCurrency,
  movedBetween,
  movedInCurrency,
  poolCoverage,
  pooledFigures,
  pooledOnDate,
  positionOnDate,
  positionValue,
  rateOn,
  rateTable,
  ratesMissing,
  reportedAsItTravels,
  returnFlows,
  statedAsItTravels,
  toDecimalString,
  totalGain,
  valueCreationBridge,
  valueCreationRollup,
  xirr,
} from './index.js';
import type {
  BridgePoint,
  CalcError,
  CommitmentAccountInput,
  Conversion,
  Decimal,
  DecimalInput,
  Exchange,
  ExchangeRate,
  FlowKind,
  IsoDate,
  PositionOnDate,
  PositionOnDateInput,
  RollupPosition,
  StatedTotals,
  TypedCashFlow,
  ValuedMark,
} from './index.js';

/**
 * Property and unit tests for amounts in more than one currency (docs/08 section 19). Golden
 * fixture 56 pins the worked examples; these pin what holds for any book and any rates: what each
 * amount is counted at, what a missing rate opens and what it does not, and that the parts of a
 * gain add up to it.
 */

const START = '2020-01-01';
const DAYS = 480;
const AS_OF = addDays(START, DAYS);
const DAYS_BACK = 4;

const cents = (min: number, max: number): fc.Arbitrary<string> =>
  fc.integer({ min: min * 100, max: max * 100 }).map((c) => D(String(c)).div(100).toFixed(2));
const someDay = (from = 0, to = DAYS): fc.Arbitrary<IsoDate> =>
  fc.integer({ min: from, max: to }).map((n) => addDays(START, n));
/** A rate as it is kept: eight places, from a hundredth of a dollar to three hundred. */
const dollars = fc
  .integer({ min: 1_000_000, max: 2_000_000_000 })
  .map((n) => D(String(n)).div(100_000_000).toFixed(8));

const PAID: readonly FlowKind[] = ['contribution', 'fee', 'expense'];
const BACK: readonly FlowKind[] = ['distribution', 'interest', 'principal', 'recallable'];
const flow = fc
  .record({
    date: someDay(0, DAYS + 60),
    kind: fc.constantFrom<FlowKind>(...PAID, 'contribution', 'contribution', ...BACK),
    size: fc.oneof({ weight: 9, arbitrary: cents(1, 9_000_000) }, fc.constant('0.00')),
  })
  .map(({ date, kind, size }): TypedCashFlow => ({
    date,
    kind,
    amount: PAID.includes(kind) ? `-${size}` : size,
  }));
const mark = fc
  .record({ periodEnd: someDay(), fairValue: cents(0, 40_000_000) })
  .map((m): ValuedMark => ({
    ...m,
    state: 'Locked',
  }));
const statement = fc
  .record({ asOf: someDay(), paidIn: cents(1, 20_000_000), distributions: cents(0, 9_000_000) })
  .map((s): StatedTotals => ({
    ...s,
    source: 'capital_account',
    cost: null,
    recallable: null,
    unfunded: null,
  }));
type Input = Omit<PositionOnDateInput, 'asOf'>;
const position: fc.Arbitrary<Input> = fc.record({
  flows: fc.array(flow, { maxLength: 8 }),
  marks: fc.array(mark, { maxLength: 3 }),
  statements: fc.oneof(
    { weight: 3, arbitrary: fc.constant<StatedTotals[]>([]) },
    fc.array(statement, { maxLength: 2 }),
  ),
  exitDate: fc.oneof({ weight: 3, arbitrary: fc.constant(null) }, someDay()),
});

/** Rates of a currency on many days, none of them twice, in no order. */
const ratesOf = (currency: string, everyDay = false): fc.Arbitrary<ExchangeRate[]> =>
  fc
    .tuple(
      fc.uniqueArray(fc.integer({ min: -5, max: DAYS + 60 }), { minLength: 1, maxLength: 60 }),
      fc.array(dollars, { minLength: 7, maxLength: 7 }),
    )
    .map(([days, some]) =>
      (everyDay ? Array.from({ length: DAYS + 66 }, (_, n) => n - 5) : days).map((n) => ({
        date: addDays(START, n),
        currency,
        dollars: some[(n + 5) % 7]!,
      })),
    );

const own = (input: Input): PositionOnDate => positionOnDate({ ...input, asOf: AS_OF });
const exchange = (
  rates: readonly ExchangeRate[],
  from = 'EUR',
  to = 'USD',
): Exchange & { rates: ReturnType<typeof rateTable> } => ({
  from,
  to,
  rates: rateTable(rates),
  daysBack: DAYS_BACK,
});
const there = (input: Input, rates: readonly ExchangeRate[]): PositionOnDate =>
  inCurrency(own(input), input.flows, AS_OF, exchange(rates));

/** The rule for a day in plain words: the last rate on or before it, at most four days earlier. */
function onRecord(
  rates: readonly ExchangeRate[],
  currency: string,
  day: IsoDate,
): ExchangeRate | null {
  for (let back = 0; back <= DAYS_BACK; back += 1) {
    const found = rates.find((r) => r.currency === currency && r.date === addDays(day, -back));
    if (found !== undefined) return found;
  }
  return null;
}
const atTen = (value: Decimal): Decimal => D(value.toFixed(10));
const isClose = (a: Decimal | null, b: Decimal | null, tolerance = '0.000000001'): boolean =>
  a === null || b === null ? a === b : a.minus(b).abs().lte(tolerance);

/** What each figure of a position is made of: an amount of its own currency and a day. */
interface Made {
  paidIn: TypedCashFlow[] | null;
  received: TypedCashFlow[] | null;
  value: { amount: string; day: IsoDate } | null;
}
function madeOf(input: Input, held: PositionOnDate): Made {
  const upTo = input.flows.filter((f) => f.date <= AS_OF && !D(f.amount).isZero());
  const of = (kinds: readonly FlowKind[]): TypedCashFlow[] =>
    upTo.filter((f) => kinds.includes(f.kind));
  const isUndated = held.addedAfter !== null;
  const { reported, nav } = held;
  return {
    paidIn: held.totals.contributions === null || isUndated ? null : of(['contribution']),
    received: held.totals.distributions === null || isUndated ? null : of(BACK),
    value: nav === null || nav.isZero() ? null : { amount: nav.toFixed(), day: reported!.date },
  };
}
const conversionOf = (held: PositionOnDate): Conversion => held.conversion!;

describe('the rate for a day (docs/08 rule 19.3)', () => {
  it('is the last one on record on or before it, at most so many days earlier', () => {
    fc.assert(
      fc.property(ratesOf('EUR'), ratesOf('GBP'), someDay(-9, DAYS + 70), (eur, gbp, day) => {
        const table = rateTable([...eur, ...gbp]);
        for (const currency of ['EUR', 'GBP']) {
          const found = rateOn(table, currency, day, DAYS_BACK);
          const wanted = onRecord([...eur, ...gbp], currency, day);
          expect(found?.date ?? null).toBe(wanted?.date ?? null);
          if (found !== null) {
            expect(found.dollars.eq(D(wanted!.dollars))).toBe(true);
            expect(daysBetween(found.date, day)).toBeLessThanOrEqual(DAYS_BACK);
          }
        }
        expect(rateOn(table, 'CHF', day, DAYS_BACK)).toBeNull();
        expect(rateOn(table, 'USD', day, 0)).toEqual({ date: day, dollars: ONE });
      }),
      { numRuns: 300 },
    );
  });

  it('takes one rate for each currency and day, above zero, and none for the dollar', () => {
    const rate = (over: Partial<ExchangeRate>): ExchangeRate => ({
      date: START,
      currency: 'EUR',
      dollars: '1.1',
      ...over,
    });
    const wrong: ExchangeRate[][] = [
      [rate({ currency: 'USD', dollars: '1' })],
      [rate({ dollars: '0' })],
      [rate({ dollars: '-1.1' })],
      [rate({}), rate({ date: AS_OF }), rate({ dollars: '1.2' })],
    ];
    for (const rates of wrong) {
      let code: string | null = null;
      try {
        rateTable(rates);
      } catch (err) {
        code = (err as CalcError).code;
      }
      expect(code).toBe('invalid_exchange_rate');
    }
    expect(rateTable([rate({}), rate({ currency: 'GBP' })]).size).toBe(2);
    expect(rateTable([]).size).toBe(0);
  });
});

describe('an amount in another currency', () => {
  it('is the amount at the rates of its day, held to ten places, and comes back within a hair', () => {
    fc.assert(
      fc.property(cents(-9_000_000, 9_000_000), dollars, dollars, (amount, eur, gbp) => {
        const rates = [
          { date: START, currency: 'EUR', dollars: eur },
          { date: START, currency: 'GBP', dollars: gbp },
        ];
        const inDollars = exchanged(amount, START, exchange(rates));
        // A cent times a rate of eight places has ten: nothing is rounded.
        expect(inDollars.amount!.eq(D(amount).times(eur))).toBe(true);
        const inPounds = exchanged(amount, START, exchange(rates, 'EUR', 'GBP'));
        expect(isClose(inPounds.amount, D(amount).times(eur).div(gbp), '0.00000000005')).toBe(true);
        const back = exchanged(inPounds.amount!, START, exchange(rates, 'GBP', 'EUR'));
        expect(isClose(back.amount, D(amount), '0.0000001')).toBe(true);
        expect(exchanged(D(amount).neg(), START, exchange(rates)).amount!.neg().toString()).toBe(
          inDollars.amount!.toString(),
        );
      }),
      { numRuns: 300 },
    );
  });
});

describe('a position in another currency (docs/08 rules 19.3, 19.5 and 19.6)', () => {
  it('is the same position, the very object, in its own', () => {
    fc.assert(
      fc.property(position, (input) => {
        const held = own(input);
        expect(inCurrency(held, input.flows, AS_OF, exchange([], 'EUR', 'EUR'))).toBe(held);
      }),
      { numRuns: 50 },
    );
  });

  it('counts each payment at the rate of its day, and the value at that of the day of its mark', () => {
    fc.assert(
      fc.property(position, ratesOf('EUR', true), (input, rates) => {
        const held = own(input);
        const made = madeOf(input, held);
        const answer = there(input, rates);
        const at = (amount: DecimalInput, day: IsoDate): Decimal =>
          D(amount).times(onRecord(rates, 'EUR', day)!.dollars);
        const sum = (flows: TypedCashFlow[] | null): Decimal | null =>
          flows?.reduce((all, f) => all.plus(at(f.amount, f.date).abs()), ZERO) ?? null;
        expect(isClose(answer.totals.contributions, sum(made.paidIn), '0')).toBe(true);
        expect(isClose(answer.totals.distributions, sum(made.received), '0')).toBe(true);
        const value = made.value === null ? held.nav : atTen(at(made.value.amount, made.value.day));
        expect(isClose(answer.nav, value, '0')).toBe(true);
        expect(conversionOf(answer).needed).toEqual([]);
        expect(conversionOf(answer).undated).toBe(held.addedAfter !== null);
        // What is known of the position stays as it is.
        expect(answer.payments).toBe(held.payments);
        expect(answer.missing).toEqual(held.missing);
        expect(statedAsItTravels(answer.stated)).toEqual(statedAsItTravels(held.stated));
        expect(answer.totals.firstContributionDate).toBe(held.totals.firstContributionDate);
      }),
      { numRuns: 300 },
    );
  });

  it('has the multiples and the IRR of its own currency when the rate never moves', () => {
    fc.assert(
      fc.property(position, dollars, (input, rate) => {
        const held = own(input);
        fc.pre(held.addedAfter === null);
        const rates = Array.from({ length: DAYS + 70 }, (_, n) => ({
          date: addDays(START, n - 5),
          currency: 'EUR',
          dollars: rate,
        }));
        const [mine, answer] = [pooledOnDate([held]), pooledOnDate([there(input, rates)])];
        for (const key of ['dpi', 'rvpi', 'tvpi', 'grossMoic'] as const)
          expect(isClose(answer[key], mine[key], '0.00000001')).toBe(true);
        expect(answer.irrFlag).toBe(mine.irrFlag);
        expect(isClose(answer.grossIrr, mine.grossIrr, '0.0000001')).toBe(true);
        expect(poolCoverage([there(input, rates)]) === null).toBe(poolCoverage([held]) === null);
      }),
      { numRuns: 120 },
    );
  });

  it('is open where an amount of its own has no rate, and only there', () => {
    fc.assert(
      fc.property(position, ratesOf('EUR'), (input, rates) => {
        const held = own(input);
        const made = madeOf(input, held);
        const answer = there(input, rates);
        const { open, needed, used } = conversionOf(answer);
        const lacks = (day: IsoDate): boolean => onRecord(rates, 'EUR', day) === null;
        const isOpen = (flows: TypedCashFlow[] | null): boolean =>
          flows === null ? held.addedAfter !== null : flows.some((f) => lacks(f.date));
        const known = {
          paidIn: held.totals.contributions !== null,
          received: held.totals.distributions !== null,
        };
        expect(open.paidIn).toBe(known.paidIn && isOpen(made.paidIn));
        expect(open.received).toBe(known.received && isOpen(made.received));
        expect(open.value).toBe(made.value !== null && lacks(made.value.day));
        expect(answer.totals.contributions === null).toBe(!known.paidIn || open.paidIn);
        expect(answer.totals.distributions === null).toBe(!known.received || open.received);
        expect(answer.nav === null).toBe(held.nav === null || open.value);

        // An IRR runs over the payments, fees among them, up to the mark it ends in.
        const ends = held.reported === null || held.reported.usedUp ? null : held.reported;
        const runsOver = returnFlows(
          input.flows.filter((f) => f.date <= AS_OF && !D(f.amount).isZero()),
          held.reported,
        );
        const irrLacks =
          held.payments === 'dated' &&
          (runsOver.slice(0, ends === null ? undefined : -1).some((f) => lacks(f.date)) ||
            (ends !== null && !ends.amount.isZero() && lacks(ends.date)));
        expect(open.irr).toBe(irrLacks);
        const { irrFlag } = pooledOnDate([answer]);
        const inItsOwn = pooledOnDate([held]).irrFlag;
        if (irrLacks && inItsOwn !== 'no_valuation') expect(irrFlag).toBe('rate_missing');
        if (held.payments !== 'dated' || inItsOwn === 'no_valuation')
          expect(irrFlag).toBe(inItsOwn);

        // The rates that count, and those asked for, are of the amounts these figures are made of
        // and of no other: each day once, in order.
        const isDated = held.payments === 'dated';
        const mine = ends === null || ends.amount.isZero() ? [] : [ends.date];
        const madeOn = [
          ...(made.paidIn ?? []).map((f) => f.date),
          ...(made.received ?? []).map((f) => f.date),
          ...(made.value === null ? [] : [made.value.day]),
          ...(isDated
            ? [...runsOver.slice(0, ends === null ? undefined : -1).map((f) => f.date), ...mine]
            : []),
        ];
        const each = (isMissing: boolean): IsoDate[] =>
          [...new Set(madeOn.filter((day) => lacks(day) === isMissing))].sort();
        const days = needed.map((n) => n.day);
        expect(days).toEqual(each(true));
        expect(used.map((u) => u.day)).toEqual(each(false));
        for (const rate of used)
          expect(onRecord(rates, 'EUR', rate.day)).toMatchObject({ date: rate.date });
        // With those days on record nothing is open but what is in the position's own currency.
        const filled = [
          ...rates,
          ...days.map((date) => ({ date, currency: 'EUR', dollars: '1.23456789' })),
        ];
        const whole = conversionOf(there(input, filled));
        expect(whole.needed).toEqual([]);
        expect(whole.open).toEqual({
          value: false,
          paidIn: known.paidIn && held.addedAfter !== null,
          received: known.received && held.addedAfter !== null,
          irr: false,
        });
      }),
      { numRuns: 500 },
    );
  });
});

describe('a commitment in another currency (docs/08 rules 19.4 and 19.6)', () => {
  const FAR_BACK = 100;
  const commitment = fc.record({
    input: position,
    isHeld: fc.boolean(),
    committed: cents(0, 90_000_000),
    character: fc.constantFrom(null, 'income' as const, 'return_of_capital' as const),
  });
  type Commitment = typeof commitment extends fc.Arbitrary<infer C> ? C : never;
  const asked = ({ input, isHeld, committed, character }: Commitment): CommitmentAccountInput => ({
    ...input,
    commitment: committed,
    marks: isHeld ? input.marks : null,
    flows: input.flows.map((f) => ({
      ...f,
      character: f.kind === 'distribution' ? character : null,
    })),
    asOf: AS_OF,
  });
  const without = <T extends object>({ conversion: _, ...account }: T & { conversion: object }) =>
    account;

  it('is the account of its own currency when nothing is converted', () => {
    fc.assert(
      fc.property(commitment, (one) => {
        const rates = { ...exchange([], 'EUR', 'EUR'), openDaysBack: FAR_BACK };
        const { committed, ...account } = without(commitmentAccountIn(asked(one), rates));
        expect(account).toEqual(commitmentAccount(asked(one)));
        expect(D(committed!).eq(one.committed)).toBe(true);
      }),
      { numRuns: 120 },
    );
  });

  it('is what the position comes to, with what is open at the last rate of a hundred days', () => {
    fc.assert(
      fc.property(commitment, ratesOf('EUR'), fc.integer({ min: 0, max: 130 }), (one, all, old) => {
        // Nothing on record of the last days, so what is open looks further back than a payment.
        const rates = all.filter((r) => r.date <= addDays(AS_OF, -old));
        fc.pre(rates.length > 0);
        const question = asked(one);
        const inItsOwn = commitmentAccount(question);
        const answer = commitmentAccountIn(question, {
          ...exchange(rates),
          openDaysBack: FAR_BACK,
        });
        const { conversion } = answer;
        const last = rateOn(rateTable(rates), 'EUR', AS_OF, FAR_BACK);
        const atLast = (amount: string | null): string | null =>
          amount === null
            ? null
            : D(amount).isZero()
              ? '0'
              : last === null
                ? null
                : toDecimalString(D(amount).times(last.dollars));
        expect(answer.committed).toBe(atLast(one.committed));
        expect(answer.unfunded).toBe(atLast(inItsOwn.unfunded));
        const isOpen = [one.committed, inItsOwn.unfunded].some((a) => a !== null && !D(a).isZero());
        expect(conversion.openAt.map((r) => r.date)).toEqual(
          isOpen && last !== null ? [last.date] : [],
        );
        // The rest is the position's: the same figures, and the same rates asked for.
        const held = there({ ...one.input, ...(one.isHeld ? {} : { marks: [], exitDate: null }) }, [
          ...rates,
        ]);
        expect(answer.nav).toBe(toDecimalString(held.nav));
        expect(answer.tvpi).toBe(toDecimalString(pooledOnDate([held]).tvpi));
        expect(answer.irrFlag).toBe(pooledOnDate([held]).irrFlag);
        const waitsForOpen = isOpen && last === null ? [AS_OF] : [];
        expect(conversion.needed.map((n) => n.day)).toEqual(
          [...new Set([...conversionOf(held).needed.map((n) => n.day), ...waitsForOpen])].sort(),
        );
        // The parts of what came back add up to it.
        if (answer.distributed !== null) {
          const parts = [
            answer.incomeToDate,
            answer.returnOfCapitalToDate,
            answer.realisedGainToDate,
            answer.otherToDate,
            answer.notSplitToDate,
          ];
          const sum = parts.reduce<Decimal>((total, part) => total.plus(part!), ZERO);
          expect(isClose(sum, D(answer.distributed))).toBe(true);
        }
        // Why there is no value is said as in its own currency; a missing rate is named instead.
        expect(answer.markReason).toBe(inItsOwn.markReason);
      }),
      { numRuns: 300 },
    );
  });
});

describe('what moved between two values, in another currency (docs/08 rule 19.8)', () => {
  const days = fc
    .tuple(fc.integer({ min: 0, max: DAYS - 1 }), fc.integer({ min: 1, max: 200 }), fc.boolean())
    .map(([from, more, isFirst]) => ({
      from: isFirst ? null : addDays(START, from),
      to: addDays(START, Math.min(DAYS, from + more)),
    }));
  const SIDES = ['paidIn', 'received'] as const;
  /** The payments between the last one the first value holds and the last one the second does. */
  const between = (
    input: Input,
    side: (typeof SIDES)[number],
    { from, to }: { from: IsoDate | null; to: IsoDate },
  ): TypedCashFlow[] => {
    const after = from === null ? '' : positionValue({ ...input, asOf: from }).holds[side];
    const until = positionValue({ ...input, asOf: to }).holds[side];
    const kinds = side === 'paidIn' ? ['contribution'] : BACK;
    return input.flows.filter(
      (f) => kinds.includes(f.kind) && f.date > after && f.date <= until && !D(f.amount).isZero(),
    );
  };

  it('is what moved, untouched, in its own currency', () => {
    fc.assert(
      fc.property(position, days, ratesOf('EUR'), (input, { from, to }, rates) => {
        const { open, needed, used, ...moved } = movedInCurrency(
          input,
          from,
          to,
          exchange(rates, 'EUR', 'EUR'),
        );
        expect(moved).toEqual(movedBetween(input, from, to));
        expect([open, needed, used]).toEqual([{ paidIn: null, received: null }, [], []]);
      }),
    );
  });

  it('counts each payment at the rate of its day, and says why an amount is open', () => {
    fc.assert(
      fc.property(position, days, ratesOf('EUR'), (input, span, rates) => {
        const own = movedBetween(input, span.from, span.to);
        const there = movedInCurrency(input, span.from, span.to, exchange(rates));
        expect(there.hasMoved).toBe(own.hasMoved);
        for (const side of SIDES) {
          const [told, why] = [own[side], there.open[side]];
          const payments = between(input, side, span);
          const sum = payments.reduce((all, f) => all.plus(D(f.amount).abs()), ZERO);
          if (told === null || told.isZero()) {
            // Open in its own currency, or nothing: no rate is asked for.
            expect([there[side]?.toFixed() ?? null, why]).toEqual([
              told === null ? null : '0',
              null,
            ]);
            continue;
          }
          if (!sum.eq(told)) {
            expect([there[side], why]).toEqual([null, 'no_day']);
            continue;
          }
          const at = payments.map((f) => ({ ...f, rate: onRecord(rates, 'EUR', f.date) }));
          if (at.some(({ rate }) => rate === null)) {
            expect([there[side], why]).toEqual([null, 'no_rate']);
            continue;
          }
          expect(why).toBeNull();
          expect(there[side]!.toFixed()).toBe(
            at
              .reduce((all, f) => all.plus(atTen(D(f.amount).abs().times(f.rate!.dollars))), ZERO)
              .toFixed(),
          );
        }
        for (const { day } of there.needed) expect(onRecord(rates, 'EUR', day)).toBeNull();
        expect(there.needed.length > 0).toBe(SIDES.some((side) => there.open[side] === 'no_rate'));
      }),
      { numRuns: 400 },
    );
  });

  it('has each payment in one line, so the lines of a position come to what all of them do', () => {
    fc.assert(
      fc.property(
        position,
        fc.uniqueArray(fc.integer({ min: 0, max: DAYS }), { minLength: 2, maxLength: 5 }),
        ratesOf('EUR', true),
        (input, some, rates) => {
          const ends = [...some].sort((a, b) => a - b).map((n) => addDays(START, n));
          const lines = ends.map((to, i) =>
            movedInCurrency(input, i === 0 ? null : ends[i - 1]!, to, exchange(rates)),
          );
          const last = ends.at(-1)!;
          for (const side of SIDES) {
            if (lines.some((line) => line[side] === null)) continue;
            const sum = lines.reduce((all, line) => all.plus(line[side]!), ZERO);
            const all = between(input, side, { from: null, to: last }).reduce(
              (total, f) =>
                total.plus(
                  atTen(
                    D(f.amount)
                      .abs()
                      .times(onRecord(rates, 'EUR', f.date)!.dollars),
                  ),
                ),
              ZERO,
            );
            expect(sum.toFixed()).toBe(all.toFixed());
          }
        },
      ),
      { numRuns: 300 },
    );
  });
});

describe('what the exchange rate did (docs/08 rule 19.7)', () => {
  const entry = { ebitda: '10', ev: '100', netDebt: '40', revenue: '55' };
  const current = { ebitda: '13', ev: '121', netDebt: '37', revenue: '71' };

  it('has a day with a rate for the parts whenever there is a gain', () => {
    fc.assert(
      fc.property(position, fc.boolean(), ratesOf('EUR', true), ratesOf('EUR'), (p, all, a, b) => {
        const answer = there(p, all ? a : b);
        const { contributions, distributions } = answer.totals;
        const hasMoved = !(contributions ?? ZERO).plus(distributions ?? ZERO).isZero();
        const isKnown = contributions !== null && distributions !== null && answer.nav !== null;
        const hasGain = isKnown && (hasMoved || !answer.nav!.isZero());
        const { partsOn } = conversionOf(answer);
        expect(partsOn !== null).toBe(hasGain);
        // And a rate on that day: a gain that is known is never without its split for want of one.
        if (partsOn !== null) expect(onRecord(all ? a : b, 'EUR', partsOn)).not.toBeNull();
      }),
      { numRuns: 300 },
    );
  });

  it('has a rate for the parts on that day, and the five add up to the gain exactly', () => {
    fc.assert(
      fc.property(position, ratesOf('EUR', true), fc.boolean(), (input, rates, hasRevenue) => {
        const held = own(input);
        const answer = there(input, rates);
        const { contributions, distributions } = answer.totals;
        if (contributions === null || distributions === null || answer.nav === null) return;
        if (contributions.isZero()) return;
        const { partsOn } = conversionOf(answer);
        const gain = totalGain(distributions, answer.nav, contributions)!;
        const mine = totalGain(held.totals.distributions!, held.nav!, held.totals.contributions!)!;
        const at = (p: typeof entry): BridgePoint =>
          hasRevenue ? p : { ebitda: p.ebitda, ev: p.ev, netDebt: p.netDebt };
        const bridge = valueCreationBridge(at(entry), at(current)).value!;
        const parts = gainByDriver(mine, held.totals.contributions, bridge).value!;
        const split = gainInCurrency(parts, gain, partsOn!, exchange(rates))!;
        const { ebitdaGrowth, multipleExpansion, debtPaydown, other, exchangeRate } = split;
        const four = ebitdaGrowth.plus(multipleExpansion).plus(debtPaydown).plus(other);
        expect(four.plus(exchangeRate).eq(gain)).toBe(true);
        expect(split.stake.eq(parts.stake)).toBe(true);
        expect(split.revenueGrowth === null).toBe(!hasRevenue);
        if (split.revenueGrowth !== null)
          expect(split.revenueGrowth.plus(split.marginChange!).eq(ebitdaGrowth)).toBe(true);
        // The first four are the whole gain of the position at one rate.
        const rate = onRecord(rates, 'EUR', partsOn!)!;
        expect(isClose(four, mine.times(rate.dollars))).toBe(true);
      }),
      { numRuns: 300 },
    );
  });

  it('is nothing when the rate never moved, and there is no split without a rate', () => {
    const input: Input = {
      flows: [
        { date: START, kind: 'contribution', amount: '-1000000.00' },
        { date: addDays(START, 150), kind: 'distribution', amount: '250000.00' },
      ],
      marks: [{ periodEnd: addDays(START, 420), state: 'Locked', fairValue: '1500000.00' }],
      exitDate: null,
    };
    const rates = [0, 150, 420].map((n) => ({
      date: addDays(START, n),
      currency: 'EUR',
      dollars: '1.125',
    }));
    const answer = there(input, rates);
    const parts = gainByDriver('750000', '1000000', valueCreationBridge(entry, current).value!);
    const gain = totalGain(
      answer.totals.distributions!,
      answer.nav!,
      answer.totals.contributions!,
    )!;
    const day = conversionOf(answer).partsOn!;
    expect(day).toBe(addDays(START, 420));
    expect(gain.toString()).toBe('843750');
    expect(gainInCurrency(parts.value!, gain, day, exchange(rates))!.exchangeRate.toString()).toBe(
      '0',
    );
    expect(gainInCurrency(parts.value!, gain, AS_OF, exchange(rates))).toBeNull();
  });

  it('takes the parts of a sold position at its last payment, and not at a fee after it', () => {
    const [bought, paid, billed] = [START, addDays(START, 200), addDays(START, 230)];
    const input: Input = {
      flows: [
        { date: bought, kind: 'contribution', amount: '-1000000.00' },
        { date: paid, kind: 'distribution', amount: '1400000.00' },
        { date: billed, kind: 'fee', amount: '-2000.00' },
      ],
      marks: [],
      exitDate: paid,
    };
    const rates = [bought, paid].map((date) => ({ date, currency: 'EUR', dollars: '1.1' }));
    const { conversion, nav, totals } = there(input, rates);
    expect(nav!.isZero()).toBe(true);
    expect(totals.distributions!.toString()).toBe('1540000');
    expect(conversion).toMatchObject({
      partsOn: paid,
      needed: [{ currency: 'EUR', day: billed }],
      open: { value: false, paidIn: false, received: false, irr: true },
    });
  });
});

describe('a pool of more than one currency (docs/08 rules 19.2 and 19.6)', () => {
  const book = fc.array(fc.tuple(fc.constantFrom('USD', 'EUR', 'GBP'), position), {
    minLength: 1,
    maxLength: 4,
  });
  const toDollars = (
    [currency, input]: [string, Input],
    rates: readonly ExchangeRate[],
  ): PositionOnDate => inCurrency(own(input), input.flows, AS_OF, exchange(rates, currency));

  it('sums what each position comes to, and says what each of them waits for', () => {
    fc.assert(
      fc.property(book, ratesOf('EUR'), ratesOf('GBP'), (rows, eur, gbp) => {
        const rates = [...eur, ...gbp];
        const held = rows.map((row) => toDollars(row, rates));
        const pool = pooledOnDate(held);
        const navs = held.map((p) => p.nav);
        expect(
          isClose(
            pool.nav,
            navs.includes(null) ? null : navs.reduce<Decimal>((all, n) => all.plus(n!), ZERO),
            '0',
          ),
        ).toBe(true);
        const coverage = poolCoverage(held);
        const waiting = held.filter((p) => (p.conversion?.needed.length ?? 0) > 0);
        const undated = held.filter((p) => p.conversion?.undated === true);
        expect(coverage?.withoutRate ?? 0).toBe(waiting.length);
        expect(coverage?.withoutDay ?? 0).toBe(undated.length);
        expect(coverage?.ratesMissing).toEqual(
          waiting.length === 0
            ? undefined
            : ratesMissing(waiting.flatMap((p) => p.conversion!.needed)),
        );
        // What the positions lack in their own currency is counted as if there were one currency.
        const alone = poolCoverage(rows.map(([, input]) => own(input)));
        for (const key of [
          'withoutValue',
          'withoutPayments',
          'withoutDistributions',
          'withoutDates',
        ] as const)
          expect(coverage?.[key] ?? 0).toBe(alone?.[key] ?? 0);
        // The part the rest is worked out over has every rate it needs.
        const over = coverage?.irrOver;
        if (over) expect(over.irrFlag).not.toBe('rate_missing');
        if (pool.irrFlag === 'rate_missing') {
          expect(held.every((p) => p.payments === 'dated')).toBe(true);
          expect(alone?.withoutValue ?? 0).toBe(0);
          expect(waiting.length).toBeGreaterThan(0);
        }
      }),
      { numRuns: 300 },
    );
  });

  it('is the same for a roll-up of its rows as they travel', () => {
    const row = (p: PositionOnDate): RollupPosition => {
      const alone = pooledFigures(pooledOnDate([p]));
      return {
        payments: p.payments,
        invested: alone.invested,
        nav: alone.nav,
        reported: reportedAsItTravels(p.reported),
        distributions: alone.distributions,
        gain: null,
        gainByDriver: null,
        gainNotCalculable: 'no_current_quarter',
        growth: { ebitdaGrowth: null },
        flows: p.signed.map((f) => ({ date: f.date, amount: toDecimalString(D(f.amount))! })),
        ...(p.conversion ? { openInCurrency: p.conversion.open } : {}),
        entryMultipleBand: NOT_CALCULABLE_BAND,
        entryLeverageBand: NOT_CALCULABLE_BAND,
      };
    };
    const bands = {
      byEntryMultiple: entryCohortBands(['8']),
      byEntryLeverage: entryCohortBands(['4']),
    };
    fc.assert(
      fc.property(book, ratesOf('EUR'), ratesOf('GBP'), (rows, eur, gbp) => {
        const held = rows.map((r) => toDollars(r, [...eur, ...gbp]));
        // A row states what it received only beside what was paid in (rule 18.4).
        fc.pre(held.every((p) => p.payments !== 'stated' || !p.totals.contributions?.isZero()));
        const pool = pooledFigures(pooledOnDate(held));
        const cohort = valueCreationRollup(held.map(row), bands).cohorts.byEntryMultiple.find(
          (c) => c.key === NOT_CALCULABLE_BAND,
        )!;
        expect(cohort).toMatchObject({ ...pool });
      }),
      { numRuns: 300 },
    );
  });

  it('names the rates that are missing by currency, each day once and in order', () => {
    expect(
      ratesMissing([
        { currency: 'GBP', day: '2024-03-28' },
        { currency: 'EUR', day: '2024-06-30' },
        { currency: 'EUR', day: '2021-01-04' },
        { currency: 'EUR', day: '2024-06-30' },
      ]),
    ).toEqual([
      { currency: 'EUR', days: ['2021-01-04', '2024-06-30'] },
      { currency: 'GBP', days: ['2024-03-28'] },
    ]);
    expect(ratesMissing([])).toEqual([]);
  });

  it('has the return of all its cash, each payment at its own rate', () => {
    fc.assert(
      fc.property(book, ratesOf('EUR', true), ratesOf('GBP', true), (rows, eur, gbp) => {
        const held = rows.map((row) => toDollars(row, [...eur, ...gbp]));
        const { grossIrr } = pooledOnDate(held);
        const cash = held.flatMap((p) => returnFlows(p.signed, p.reported));
        if (grossIrr !== null) expect(grossIrr.toString()).toBe(xirr(cash).value!.toString());
      }),
      { numRuns: 60 },
    );
  });
});
