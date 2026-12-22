import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import { D, ZERO, addDays, movedBetween, positionOnDate, positionValue } from './index.js';
import type {
  Decimal,
  FlowKind,
  PositionOnDateInput,
  StatedTotals,
  StatementSource,
  TypedCashFlow,
  ValuedMark,
} from './index.js';

/**
 * What moved between two days (docs/08 rule 18.10), the line of a client package: what holds for
 * any payments, whichever of them are on record, and any totals stated beside them. Golden fixture
 * 55 pins the worked examples.
 */

const M = 1_000_000;
const QUARTERS = [
  '2022-06-30',
  '2022-09-30',
  '2022-12-31',
  '2023-03-31',
  '2023-06-30',
  '2023-09-30',
  '2023-12-31',
  '2024-03-31',
];

const cents = (min: number, max: number): fc.Arbitrary<string> =>
  fc.integer({ min: min * 100, max: max * 100 }).map((c) => D(String(c)).div(100).toFixed(2));
const OUT: readonly FlowKind[] = ['contribution', 'fee', 'expense'];
const flow = (date: string, kind: FlowKind, size: string): TypedCashFlow => ({
  date,
  kind,
  amount: OUT.includes(kind) ? `-${size}` : size,
});
const locked = (periodEnd: string, fairValue: string): ValuedMark => ({
  periodEnd,
  state: 'Locked',
  fairValue,
});
const says = (
  asOf: string,
  paidIn: string | null,
  distributions: string | null,
  rest: Partial<StatedTotals> = {},
): StatedTotals => ({
  asOf,
  source: 'capital_account',
  paidIn,
  cost: null,
  distributions,
  recallable: null,
  unfunded: null,
  ...rest,
});

type Position = Omit<PositionOnDateInput, 'asOf'>;
const position = (given: Partial<Position>): Position => ({
  flows: [],
  marks: [],
  exitDate: null,
  ...given,
});
/** A line as text: what it begins at, what moved and what it ends at; the gain last. */
const line = (given: Partial<Position>, from: string | null, to: string) => {
  const held = position(given);
  const begin = from === null ? ZERO : positionValue({ ...held, asOf: from }).nav;
  const end = positionValue({ ...held, asOf: to }).nav;
  const { paidIn, received } = movedBetween(held, from, to);
  const gain =
    begin === null || end === null || paidIn === null || received === null
      ? null
      : end.minus(begin).minus(paidIn).plus(received);
  return [begin, paidIn, received, end, gain].map((v) => v?.toString() ?? null);
};

/** A payment as it was made, and whether it is on record. */
interface Paid {
  flow: TypedCashFlow;
  isOnRecord: boolean;
}
const total = (paid: readonly Paid[], side: 'paidIn' | 'received', after: string, by: string) =>
  paid
    .filter(
      ({ flow: { date, kind } }) =>
        date > after && date <= by && (kind === 'contribution') === (side === 'paidIn'),
    )
    .reduce((sum, { flow: { amount } }) => sum.plus(D(amount).abs()), ZERO);

/**
 * Payments as they were made, one or none of each kind in every quarter, never in its last ten days
 * nor in the first thirty, where a total may have counted one ahead; which of them are on record;
 * and which source states the totals of which quarter end, to the cent. What nobody states later is
 * on record: nothing could show that it is not.
 */
const history = fc
  .tuple(
    fc.array(
      fc.record({
        day: fc.integer({ min: 31, max: 78 }),
        called: fc.option(cents(M, 5 * M)),
        back: fc.option(cents(M, 5 * M)),
        isOnRecord: fc.boolean(),
        said: fc.subarray<StatementSource>(['capital_account', 'schedule']),
        value: fc.option(cents(20 * M, 60 * M)),
      }),
      { minLength: QUARTERS.length - 1, maxLength: QUARTERS.length - 1 },
    ),
    cents(5 * M, 20 * M),
    fc.boolean(),
  )
  .map(([quarters, first, isFirstOnRecord]) => {
    const paid: Paid[] = [
      { flow: flow('2022-05-15', 'contribution', first), isOnRecord: isFirstOnRecord },
    ];
    quarters.forEach(({ day, called, back, isOnRecord }, n) => {
      const date = addDays(QUARTERS[n]!, day);
      if (called !== null) paid.push({ flow: flow(date, 'contribution', called), isOnRecord });
      if (back !== null) paid.push({ flow: flow(date, 'distribution', back), isOnRecord });
    });
    const statements = quarters.flatMap(({ said }, n) =>
      said.map((source) => {
        const asOf = QUARTERS[n + 1]!;
        const sum = (side: 'paidIn' | 'received') => total(paid, side, '', asOf).toFixed(2);
        return says(asOf, sum('paidIn'), sum('received'), { source });
      }),
    );
    const lastWord = statements.map((said) => said.asOf).reduce((a, b) => (a > b ? a : b), '');
    return {
      paid,
      position: position({
        flows: paid.filter((p) => p.isOnRecord || p.flow.date > lastWord).map((p) => p.flow),
        statements,
        marks: quarters.flatMap(({ value }, n) =>
          value === null ? [] : [locked(QUARTERS[n + 1]!, value)],
        ),
      }),
    };
  });

describe('what moved between two days (docs/08 rule 18.10)', () => {
  it('says what was paid in and received, or nothing: never an amount nobody paid', () => {
    let known = 0;
    fc.assert(
      fc.property(
        history,
        fc.uniqueArray(fc.nat(QUARTERS.length - 1), { minLength: 2, maxLength: 2 }),
        ({ paid, position: held }, days) => {
          const [from, to] = [...days].sort().map((n) => QUARTERS[n]!) as [string, string];
          const moved = movedBetween(held, from, to);
          for (const side of ['paidIn', 'received'] as const) {
            if (moved[side] === null) continue;
            known += 1;
            expect([side, moved[side].toString()]).toEqual([
              side,
              total(paid, side, from, to).toString(),
            ]);
          }
        },
      ),
      { numRuns: 400 },
    );
    expect(known).toBeGreaterThan(200);
  });

  it('is known wherever both days are stated, whatever is on record', () => {
    fc.assert(
      fc.property(history, ({ paid, position: held }) => {
        for (const source of ['capital_account', 'schedule'] as const) {
          const own = (held.statements ?? []).filter((said) => said.source === source);
          own.slice(1).forEach((said, n) => {
            const from = own[n]!.asOf;
            const moved = movedBetween(held, from, said.asOf);
            for (const side of ['paidIn', 'received'] as const)
              expect(moved[side]?.toString()).toBe(total(paid, side, from, said.asOf).toString());
          });
        }
      }),
      { numRuns: 100 },
    );
  });

  it('adds up to what the pages have on the last day, also where two sources do not agree', () => {
    // Four quarters of large payments on any day, each source counting some of them up to 25 days
    // early. Two totals within 2% are one, so four lines may be off by 8%: no payment is as small.
    // One that counted a payment ahead is followed by a total of the next quarter end: until then
    // the pages add that payment to it while older ones are not on record (rule 18.3).
    const large = fc.option(cents(10 * M, 20 * M));
    const days = QUARTERS.slice(0, 5);
    const quarter = fc.record({
      day: fc.integer({ min: 1, max: 90 }),
      called: large,
      back: large,
      isOnRecord: fc.boolean(),
      ahead: fc.record({
        capital_account: fc.option(fc.constantFrom(0, 0, 25)),
        schedule: fc.option(fc.constantFrom(0, 0, 25)),
      }),
      value: fc.option(cents(20 * M, 60 * M)),
    });
    let known = 0;
    const adds = fc.property(
      fc.array(quarter, { minLength: 5, maxLength: 5 }),
      cents(10 * M, 20 * M),
      (quarters, first) => {
        const paid: Paid[] = [
          { flow: flow('2022-04-15', 'contribution', first), isOnRecord: quarters[0]!.isOnRecord },
        ];
        quarters.slice(1).forEach(({ day, called, back, isOnRecord }, n) => {
          const date = addDays(days[n]!, day);
          if (called !== null) paid.push({ flow: flow(date, 'contribution', called), isOnRecord });
          if (back !== null) paid.push({ flow: flow(date, 'distribution', back), isOnRecord });
        });
        const statements = quarters.flatMap(({ ahead }, n) => {
          const next = quarters[n + 1]?.ahead;
          const isFollowed = next === undefined || Object.values(next).some((d) => d !== null);
          return (['capital_account', 'schedule'] as const).flatMap((source) => {
            const early = ahead[source];
            if (early === null) return [];
            const by = addDays(days[n]!, isFollowed ? early : 0);
            const sum = (side: 'paidIn' | 'received') => total(paid, side, '', by).toFixed(2);
            return says(days[n]!, sum('paidIn'), sum('received'), { source });
          });
        });
        const held = position({
          flows: paid.filter((p) => p.isOnRecord).map((p) => p.flow),
          statements,
          marks: quarters.flatMap(({ value }, n) =>
            value === null ? [] : [locked(days[n]!, value)],
          ),
        });
        const { totals } = positionOnDate({ ...held, asOf: days.at(-1)! });
        const lines = days.map((to, n) => movedBetween(held, days[n - 1] ?? null, to));
        for (const side of ['paidIn', 'received'] as const) {
          const now = side === 'paidIn' ? totals.contributions : totals.distributions;
          const amounts = lines.map((moved) => moved[side]);
          if (now === null || amounts.includes(null)) continue;
          known += 1;
          const sum = amounts.reduce<Decimal>((all, amount) => all.plus(amount ?? ZERO), ZERO);
          const isOff = sum.minus(now).abs().gt(now.times('0.08'));
          expect([side, isOff ? sum.toString() : now.toString()]).toEqual([side, now.toString()]);
        }
      },
    );
    fc.assert(adds, { numRuns: 600 });
    expect(known).toBeGreaterThan(200);
  });

  it('gives a value that is only brought on no gain: nothing was earned in such a quarter', () => {
    let known = 0;
    fc.assert(
      fc.property(
        history,
        fc.nat(QUARTERS.length - 3),
        fc.integer({ min: 0, max: 200 }),
        fc.integer({ min: 1, max: 200 }),
        ({ position: held }, n, wait, days) => {
          const mark = locked(QUARTERS[n + 1]!, '60000000.00');
          const from = addDays(mark.periodEnd, wait);
          const [begin, , , end, gain] = line(
            { ...held, marks: [mark] },
            from,
            addDays(from, days),
          );
          expect(begin).not.toBeNull();
          if (gain === null || end === '0') return;
          known += 1;
          expect(gain).toBe('0');
        },
      ),
      { numRuns: 400 },
    );
    expect(known).toBeGreaterThan(100);
  });

  it('books a call that a statement had counted ahead in the quarter that counted it, and once', () => {
    // 10,000,000 stated for September 30, 9,000,000 of it on record: the rest is paid on October 5,
    // two days after 1,500,000 comes back, which the statement had not counted.
    const held = {
      flows: [
        flow('2021-09-30', 'contribution', '9000000.00'),
        flow('2023-10-03', 'distribution', '1500000.00'),
        flow('2023-10-05', 'contribution', '1000000.00'),
      ],
      statements: [says('2023-09-30', '10000000.00', '0.00')],
      marks: [
        locked('2023-06-30', '12000000.00'),
        locked('2023-09-30', '14000000.00'),
        locked('2023-12-31', '13000000.00'),
      ],
    };
    expect(line(held, '2023-06-30', '2023-09-30')).toEqual([
      ...['12000000', '1000000', '0', '14000000', '1000000'],
    ]);
    expect(line(held, '2023-09-30', '2023-12-31')).toEqual([
      ...['14000000', '0', '1500000', '13000000', '500000'],
    ]);
  });

  it('adds up to what is stated, with a fee the totals count and the payments on record keep apart', () => {
    const held = {
      flows: [
        flow('2023-05-10', 'contribution', '2000000.00'),
        flow('2023-08-10', 'contribution', '3000000.00'),
        flow('2023-08-10', 'fee', '200000.00'),
      ],
      statements: [says('2023-03-31', '10000000.00', '0'), says('2023-09-30', '15200000.00', '0')],
    };
    const paidIn = (from: string | null, to: string) =>
      movedBetween(position(held), from, to).paidIn?.toString();
    expect(paidIn(null, '2023-03-31')).toBe('10000000');
    expect(paidIn('2023-03-31', '2023-06-30')).toBe('2000000');
    expect(paidIn('2023-06-30', '2023-09-30')).toBe('3200000');
    expect(paidIn(null, '2023-09-30')).toBe('15200000');
  });

  it('takes a total stated within a week of a value for the one of its day', () => {
    // A close two days before the quarter end: the call of the quarter is in the value already.
    const statements = [
      says('2023-06-30', '10000000.00', '0.00'),
      says('2023-09-30', '13000000.00', '0.00'),
    ];
    const nav = (periodEnd: string, flows: TypedCashFlow[] = []) =>
      positionOnDate({
        flows,
        statements,
        marks: [locked(periodEnd, '17000000.00')],
        asOf: '2023-09-30',
        exitDate: null,
      }).nav?.toString();
    expect(nav('2023-09-28')).toBe('17000000');
    // Paid after the close, as the record says: not in it.
    expect(nav('2023-09-28', [flow('2023-09-29', 'contribution', '3000000.00')])).toBe('20000000');
    // Eight days before is no close of that quarter end.
    expect(nav('2023-09-22')).toBe('20000000');
  });

  it('leaves what was received open while the totals count and none of them says it', () => {
    const marks = [locked('2023-06-30', '25000000'), locked('2023-09-30', '28000000')];
    const statements = [says('2023-06-30', '20000000', null), says('2023-09-30', '22000000', null)];
    // Nothing on record is no receipt of zero: the 20.0 paid in is not on record either.
    const [from, to] = ['2023-06-30', '2023-09-30'];
    const open = ['25000000', '2000000', null, '28000000', null];
    expect(line({ marks, statements }, from, to)).toEqual(open);
    // Nor is one receipt on record all there was.
    const flows = [flow('2023-08-15', 'distribution', '500000')];
    expect(line({ marks, statements, flows }, from, to)).toEqual(open);
    // With every payment on record it is what is on record, whoever is silent.
    const paid = [flow('2021-03-31', 'contribution', '20000000')];
    const called = flow('2023-08-10', 'contribution', '2000000');
    expect(line({ marks, statements, flows: [...paid, called, ...flows] }, from, to)).toEqual([
      '25000000',
      '2000000',
      '500000',
      '28000000',
      '1500000',
    ]);
  });

  it('moves a value given before anything was stated by what is stated since, whoever states it', () => {
    // The schedule is first to say what had come back by then, and the manager's statement counts now.
    const schedule = (asOf: string, back: string) =>
      says(asOf, '5000000.00', back, { source: 'schedule' });
    const held = {
      statements: [
        schedule('2022-12-31', '0.00'),
        says('2023-03-31', '5000000.00', '1000000.00'),
        schedule('2023-03-31', '1000000.00'),
      ],
      marks: [locked('2022-09-30', '20000000.00')],
    };
    expect(line(held, '2022-12-31', '2023-03-31')).toEqual([
      ...['20000000', '0', '1000000', '19000000', '0'],
    ]);
    // What is on record between the value and that first word moved as well, 500,000.00 on October
    // 20, and it is all that did where the first word was higher than the one that counts now.
    const flows = [flow('2022-10-20', 'distribution', '500000.00')];
    const valued = (first: string) => {
      const statements = [schedule('2022-12-31', first), ...held.statements.slice(1)];
      return line({ ...held, flows, statements }, '2022-09-30', '2023-03-31');
    };
    expect(valued('500000.00')).toEqual(['20000000', null, null, '19000000', null]);
    expect(valued('1200000.00')).toEqual(['20000000', null, null, '19500000', null]);
  });

  it('tells no payment in two quarters where two sources do not agree on the day between them', () => {
    const [march, june, september, december] = [
      '2023-03-31',
      '2023-06-30',
      '2023-09-30',
      '2023-12-31',
    ];
    const schedule = (asOf: string, back: string) =>
      says(asOf, '10000000.00', back, { source: 'schedule' });
    const account = (asOf: string, back: string) => says(asOf, '10000000.00', back);
    /** What was received up to March, and in each of the three quarters after it. */
    const received = (statements: StatedTotals[], flows: TypedCashFlow[] = []) =>
      [null, march, june, september].map(
        (from, n) =>
          movedBetween(
            position({ statements, flows }),
            from,
            [march, june, september, december][n]!,
          ).received?.toString() ?? null,
      );
    // The 4,000,000.00 of July 13 are in the schedule of June already, and in the capital account,
    // which counts from September on, only then.
    const july = flow('2023-07-13', 'distribution', '4000000.00');
    const early = [
      ...[account(march, '1000000.00'), schedule(march, '1000000.00')],
      ...[schedule(june, '5000000.00'), account(september, '5000000.00')],
      ...[schedule(september, '5000000.00'), account(december, '5000000.00')],
    ];
    expect(received(early, [july])).toEqual(['1000000', '4000000', '0', '0']);
    // On March 31 the capital account counts, which has them. Whether something else came in by
    // June it does not say, and the schedule had said less in March.
    const apart = [
      ...[account(march, '5000000.00'), schedule(march, '1000000.00')],
      ...[schedule(june, '5000000.00'), schedule(september, '5000000.00')],
      ...[account(december, '7000000.00'), schedule(december, '7000000.00')],
    ];
    expect(received(apart)).toEqual(['5000000', null, '0', '2000000']);
    // The 1,000,000.00 of July 5 is the first payment on record. Whether it is the one the schedule
    // has in June nothing shows, so it is not in the quarter after, nor known not to be in this one.
    const first = [
      ...[account(march, '0.00'), schedule(june, '1000000.00')],
      ...[account(september, '9000000.00'), schedule(september, '9000000.00')],
    ];
    const flows = [
      flow('2023-07-05', 'distribution', '1000000.00'),
      flow('2023-08-29', 'distribution', '8000000.00'),
    ];
    expect(received(first, flows).slice(0, 3)).toEqual(['0', null, '8000000']);
  });

  it('receives the money of a sale once, though a statement had counted it before it came', () => {
    const held = {
      exitDate: '2023-12-20',
      flows: [
        flow('2021-09-30', 'contribution', '10000000.00'),
        flow('2024-01-10', 'distribution', '14400000.00'),
      ],
      statements: [says('2023-12-31', '10000000.00', '14400000.00')],
      marks: [locked('2023-09-30', '14000000.00')],
    };
    expect(line(held, '2023-09-30', '2023-12-31')).toEqual([
      ...['14000000', '0', '14400000', '0', '400000'],
    ]);
    expect(line(held, '2023-12-31', '2024-03-31')).toEqual(['0', '0', '0', '0', '0']);
  });

  it('has no loss where a statement had counted the money of a sale and the next one is silent', () => {
    const flows = [
      flow('2021-09-30', 'contribution', '10000000.00'),
      flow('2024-01-10', 'distribution', '14400000.00'),
    ];
    const statements = [
      says('2023-06-30', '10000000.00', '0.00'),
      says('2023-12-20', '10000000.00', '14400000.00'),
      says('2023-12-31', '10000000.00', null, { source: 'schedule' }),
    ];
    const marks = [locked('2023-06-30', '14000000.00')];
    const sold = { exitDate: '2023-10-20', flows, marks, statements };
    // On the last day of the year it was not there yet: the last value stands until it is.
    expect(line(sold, '2023-09-30', '2023-12-31')).toEqual(['14000000', '0', '0', '14000000', '0']);
    expect(line(sold, '2023-12-31', '2024-03-31')).toEqual([
      '14000000',
      '0',
      '14400000',
      '0',
      '400000',
    ]);
  });

  it('says that something moved after a sale that was settled, though nobody can say when', () => {
    const bought = flow('2021-09-30', 'contribution', '10000000.00');
    const price = flow('2023-10-10', 'distribution', '14400000.00');
    const [known, now] = ['2023-12-31', '2025-03-31'];
    /** What moved over the first quarter of 2025, a year and more after the sale was paid. */
    const moved = (given: Partial<Position>) => {
      const marks = [locked('2023-06-30', '14000000.00')];
      const sold = position({ exitDate: '2023-09-28', marks, ...given });
      const { paidIn, received, hasMoved } = movedBetween(sold, '2024-12-31', now);
      return [paidIn?.toString() ?? null, received?.toString() ?? null, hasMoved];
    };
    const settled = says(known, '10000000.00', '14400000.00');
    const byTotals = (paidIn: string, back: string, source: StatementSource = 'capital_account') =>
      moved({ statements: [settled, says(now, paidIn, back, { source })] });
    expect(byTotals('10000000.00', '14400000.00')).toEqual(['0', '0', false]);
    // One source that states another sum of it, a little of it among them, more or less.
    expect(byTotals('10000000.00', '15300000.00')).toEqual(['0', null, true]);
    expect(byTotals('10000000.00', '14400000.01')).toEqual(['0', null, true]);
    expect(byTotals('10000000.00', '14000000.00')).toEqual(['0', null, true]);
    expect(byTotals('10100000.00', '14400000.00')).toEqual([null, '0', true]);
    // Two that differ by no more than how they count, and by more than that.
    expect(byTotals('10100000.00', '14500000.00', 'schedule')).toEqual([null, null, false]);
    expect(byTotals('10000000.00', '15300000.00', 'schedule')).toEqual([null, null, true]);
    // The same against the payments on record, which hold a total within 2% of them.
    const beside = (back: string) =>
      moved({ flows: [bought, price], statements: [says(now, '10000000.00', back)] });
    expect(beside('14500000.00')).toEqual(['0', '0', false]);
    expect(beside('15300000.00')).toEqual(['0', null, true]);
    const statements = [says(now, '10500000.00', '14400000.00')];
    expect(moved({ flows: [bought, price], statements })).toEqual([null, '0', true]);
    // A statement in between that is silent on what was received does not hide it, nor does a total
    // of the week after the last day: it is the one of that day.
    const silent = says('2024-12-31', '10000000.00', null);
    const more = (asOf: string) => says(asOf, '10000000.00', '15300000.00');
    expect(moved({ statements: [settled, silent, more(now)] })).toEqual(['0', null, true]);
    expect(moved({ statements: [settled, silent, more('2025-04-05')] })).toEqual(['0', null, true]);
    expect(moved({ statements: [settled, silent, more('2025-04-15')] })).toEqual([
      '0',
      null,
      false,
    ]);
  });

  it('says of the price of a sale that it moved in the quarter that counted it, and in no other', () => {
    const sold = position({
      exitDate: '2023-09-28',
      flows: [
        flow('2021-09-30', 'contribution', '9000000.00'),
        flow('2023-10-10', 'distribution', '14400000.00'),
      ],
      marks: [locked('2023-06-30', '14000000.00')],
      statements: [
        says('2023-09-30', '10000000.00', '14400000.00'),
        says('2023-12-31', '10000000.00', null, { source: 'schedule' }),
      ],
    });
    const received = (from: string, to: string) => {
      const line = movedBetween(sold, from, to);
      return [line.received?.toString() ?? null, line.hasMoved];
    };
    expect(received('2023-06-30', '2023-09-30')).toEqual(['14400000', true]);
    expect(received('2023-09-30', '2023-12-31')).toEqual([null, false]);
  });

  it('does not take the first word on an old sale, or its missing price, for something that moved', () => {
    const bought = flow('2021-09-30', 'contribution', '10000000.00');
    const [from, to] = ['2024-12-31', '2025-03-31'];
    const moved = (given: Partial<Position>, exitDate = '2023-09-28') => {
      const sold = position({ exitDate, marks: [locked('2023-06-30', '14000000.00')], ...given });
      const { received, hasMoved } = movedBetween(sold, from, to);
      return [received?.toString() ?? null, hasMoved];
    };
    const statements = [says(to, '10000000.00', '14400000.00')];
    // A book that opens with its totals: with no payment on record, and with the purchase alone.
    expect(moved({ statements })).toEqual([null, false]);
    expect(moved({ statements, marks: [] })).toEqual([null, false]);
    expect(moved({ statements, flows: [bought] })).toEqual([null, false]);
    // Nor is it the first word on what was received where only that had never been said.
    const silent = [says('2023-12-31', '10000000.00', null), ...statements];
    const nothing = [locked('2023-12-31', '0.00')];
    expect(moved({ statements: silent, marks: nothing })).toEqual([null, false]);
    // Nor what somebody has given since: on the first day nobody knew that nothing was to come.
    const marks = [locked('2023-06-30', '14000000.00'), locked(to, '0.00')];
    expect(moved({ statements, marks, flows: [bought] })).toEqual([null, false]);
    expect(moved({ flows: [bought] })).toEqual([null, false]);
    // A payment on record did come, whatever else is missing.
    const refund = flow('2025-02-10', 'distribution', '500000.00');
    expect(moved({ flows: [bought, refund] })).toEqual([null, true]);
    // One of zero did not.
    expect(moved({ flows: [bought, { ...refund, amount: '0.00' }] })).toEqual([null, false]);
  });

  it('knows nothing of what was paid in while more is left at cost than anybody says', () => {
    const left = says('2023-09-30', null, null, { source: 'schedule', cost: '13000000.00' });
    const held = {
      statements: [says('2023-06-30', '10000000.00', '0.00'), left],
      marks: [locked('2023-06-30', '12000000.00'), locked('2023-09-30', '16000000.00')],
    };
    expect(line(held, '2023-06-30', '2023-09-30')).toEqual([
      ...['12000000', null, '0', '16000000', null],
    ]);
  });
});
