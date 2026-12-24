import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import {
  D,
  ZERO,
  addDays,
  pooledFigures,
  pooledOnDate,
  positionOnDate,
  returnFlows,
  returnInShort,
  traceOf,
  xirr,
} from './index.js';
import { travels } from './decimal.js';
import type {
  CashFlow,
  Decimal,
  FlowKind,
  IsoDate,
  PositionOnDateInput,
  StatedTotals,
  Traced,
  TypedCashFlow,
  ValuedMark,
} from './index.js';

/**
 * What a figure of a position is made of (decision 0041 D28): payments, stated totals, the mark
 * and what moved since, each with the record it stands on. The one rule is that the parts add up
 * to the figure, whatever is on record.
 */

type Flow = TypedCashFlow & { id: string };
type Mark = ValuedMark & { id: string };
type Said = StatedTotals & { id: string };
interface Input extends Omit<PositionOnDateInput, 'flows' | 'marks' | 'statements'> {
  flows: readonly Flow[];
  marks: readonly Mark[];
  statements: readonly Said[];
}

const sumOf = ({ parts }: Traced<Flow, Mark, Said>): Decimal =>
  parts.reduce((sum, { amount }) => sum.plus(amount), ZERO);

let ids = 0;
const flow = (date: IsoDate, kind: FlowKind, amount: string): Flow => ({
  id: `flow ${(ids += 1)}`,
  date,
  kind,
  amount,
});
const locked = (periodEnd: IsoDate, fairValue: string, state = 'Locked'): Mark => ({
  id: `mark ${(ids += 1)}`,
  periodEnd,
  state,
  fairValue,
});
const said = (asOf: IsoDate, totals: Partial<StatedTotals>): Said => ({
  id: `said ${(ids += 1)}`,
  asOf,
  source: 'capital_account',
  paidIn: null,
  cost: null,
  distributions: null,
  recallable: null,
  unfunded: null,
  ...totals,
});
const of = (input: Partial<Input>) =>
  traceOf({ flows: [], marks: [], statements: [], asOf: '2024-12-31', exitDate: null, ...input });
/** A part in few words: what it is, what it comes to and the record it stands on. */
const words = (traced: Traced<Flow, Mark, Said>): string[] =>
  traced.parts.map((part) =>
    [part.kind, part.amount.toString(), 'record' in part ? part.record.id : null]
      .filter((word) => word !== null)
      .join(' '),
  );

describe('traceOf: what a figure of a position is made of (decision 0041 D28)', () => {
  it('lists each payment behind what was paid in and received, the first one first, and no fee', () => {
    const [call, more, fee, back, late] = [
      flow('2021-06-30', 'contribution', '-600'),
      flow('2020-01-15', 'contribution', '-400'),
      flow('2020-01-15', 'fee', '-10'),
      flow('2022-03-31', 'interest', '25'),
      flow('2025-01-02', 'distribution', '99'),
    ];
    const { invested, distributions } = of({ flows: [call, more, fee, back, late] });
    expect(invested.isWhole).toBe(true);
    expect(words(invested)).toEqual([`payment 400 ${more.id}`, `payment 600 ${call.id}`]);
    expect(words(distributions)).toEqual([`payment 25 ${back.id}`]);
    // Each carries the day it is counted on, which a rate would be asked for.
    expect(invested.parts.map(({ on }) => on)).toEqual(['2020-01-15', '2021-06-30']);
  });

  it('puts a stated total in the place of the payments it holds, and those after it one by one', () => {
    const [known, after] = [
      flow('2022-02-01', 'contribution', '-100'),
      flow('2024-10-15', 'contribution', '-50'),
    ];
    const statement = said('2024-09-30', { paidIn: '1000', distributions: '200' });
    const { invested, distributions } = of({ flows: [known, after], statements: [statement] });
    expect(words(invested)).toEqual([`stated 1000 ${statement.id}`, `payment 50 ${after.id}`]);
    expect(words(distributions)).toEqual([`stated 200 ${statement.id}`]);
  });

  it('brings a value to the day by the payments since its mark, and to zero where they use it up', () => {
    const [first, before, since, back] = [
      flow('2023-01-15', 'contribution', '-1000'),
      flow('2024-09-30', 'distribution', '40'),
      flow('2024-10-10', 'contribution', '-30'),
      flow('2024-11-11', 'distribution', '70'),
    ];
    const mark = locked('2024-09-30', '1200');
    const open = locked('2024-12-31', '9000', 'Prepared');
    const { nav, grossIrr } = of({ flows: [first, before, since, back], marks: [open, mark] });
    expect(words(nav)).toEqual([
      `mark 1200 ${mark.id}`,
      `payment 30 ${since.id}`,
      `payment -70 ${back.id}`,
    ]);
    // A return ends in the mark, on its own day, and what moved since is in neither.
    expect(words(grossIrr)).toEqual([
      `payment -1000 ${first.id}`,
      `payment 40 ${before.id}`,
      `mark 1200 ${mark.id}`,
    ]);

    const more = flow('2024-12-01', 'distribution', '1500');
    const used = of({ flows: [first, before, since, back, more], marks: [mark] });
    expect(words(used.nav)).toEqual([
      `mark 1200 ${mark.id}`,
      `payment 30 ${since.id}`,
      `payment -70 ${back.id}`,
      `payment -1500 ${more.id}`,
      'floor 340',
    ]);
    expect(sumOf(used.nav).isZero()).toBe(true);
    // Its cash is the whole return then, and no value ends it.
    expect(used.grossIrr.parts.every(({ kind }) => kind === 'payment')).toBe(true);
  });

  it('says of what moved since a mark that a statement tells it, where no payment on record does', () => {
    const mark = locked('2024-06-30', '1500');
    const [then, now] = [
      said('2024-06-30', { paidIn: '1000', distributions: '0' }),
      said('2024-09-30', { paidIn: '1100', distributions: '60' }),
    ];
    const after = flow('2024-10-20', 'contribution', '-25');
    const { nav } = of({ flows: [after], marks: [mark], statements: [then, now] });
    expect(words(nav)).toEqual([
      `mark 1500 ${mark.id}`,
      `moved 100 ${now.id}`,
      `payment 25 ${after.id}`,
      `moved -60 ${now.id}`,
    ]);
    expect(sumOf(nav).toString()).toBe('1565');
  });

  it('is a value of nothing, made of nothing, once a sale is paid', () => {
    const paid = flow('2024-07-05', 'distribution', '1800');
    const sold = of({
      flows: [flow('2020-01-15', 'contribution', '-1000'), paid],
      marks: [locked('2024-03-31', '1700')],
      exitDate: '2024-06-28',
    });
    expect(sold.nav).toEqual({ isWhole: true, parts: [] });
    expect(sold.grossIrr.parts).toHaveLength(2);
  });

  it('gives what is on record of a figure that is open, and says that it is not the figure', () => {
    const back = flow('2024-02-15', 'distribution', '80');
    const { held, invested, distributions, nav, grossIrr } = of({ flows: [back] });
    expect(held.totals.contributions).toBeNull();
    expect(invested).toEqual({ isWhole: false, parts: [] });
    expect(distributions.isWhole).toBe(false);
    expect(words(distributions)).toEqual([`payment 80 ${back.id}`]);
    expect(nav).toEqual({ isWhole: false, parts: [] });
    expect(grossIrr.isWhole).toBe(false);
  });
});

/* Any record at all: payments of every kind, two sources that state what they like, marks in any
 * state on any day, and a sale now and then. */
const DAYS = ['2023-03-31', '2023-06-30', '2023-09-30', '2023-12-31', '2024-03-31'] as const;
const day = fc
  .tuple(fc.constantFrom(...DAYS), fc.constantFrom(0, 0, 0, -40, -9, -1, 1, 6, 12, 28, 45))
  .map(([on, by]) => addDays(on, by));
const amount = fc.integer({ min: 0, max: 40 }).map((n) => String(n * 25));
const maybe = <T>(value: fc.Arbitrary<T>): fc.Arbitrary<T | null> =>
  fc.option(value, { nil: null, freq: 3 });
const KINDS: readonly FlowKind[] = [
  'contribution',
  'contribution',
  'contribution',
  'distribution',
  'distribution',
  'interest',
  'principal',
  'recallable',
  'fee',
  'expense',
];
const anyRecord: fc.Arbitrary<Input> = fc.record({
  flows: fc.array(
    fc
      .tuple(day, fc.constantFrom(...KINDS), amount)
      .map(([on, kind, size]) =>
        flow(on, kind, ['contribution', 'fee', 'expense'].includes(kind) ? `-${size}` : size),
      ),
    { maxLength: 8 },
  ),
  marks: fc.array(
    fc
      .tuple(day, amount, fc.constantFrom('Locked', 'Locked', 'Locked', 'Prepared'))
      .map(([on, value, state]) => locked(on, value, state)),
    { maxLength: 4 },
  ),
  statements: fc.array(
    fc
      .tuple(
        fc.constantFrom(...DAYS),
        fc.constantFrom('capital_account' as const, 'schedule' as const),
        maybe(amount),
        maybe(amount),
        maybe(amount),
      )
      .map(([asOf, source, paidIn, cost, distributions]) =>
        said(asOf, { source, paidIn, cost, distributions }),
      ),
    { maxLength: 4 },
  ),
  asOf: day,
  exitDate: maybe(day),
});

describe('the parts of a figure and the figure (decision 0041 D28)', () => {
  it('add up to it for any record, or say that they do not make it', () => {
    let whole = 0;
    const seen = new Set<string>();
    fc.assert(
      fc.property(anyRecord, (input) => {
        const { held, invested, distributions, nav } = traceOf(input);
        for (const { kind } of [invested, distributions, nav].flatMap(({ parts }) => parts))
          seen.add(kind);
        expect(held).toEqual(positionOnDate(input));
        for (const [traced, figure] of [
          [invested, held.totals.contributions],
          [distributions, held.totals.distributions],
          [nav, held.nav],
        ] as const) {
          expect(traced.isWhole).toBe(figure !== null);
          if (figure === null) continue;
          whole += 1;
          expect(travels(sumOf(traced))).toBe(travels(figure));
        }
      }),
      { numRuns: 3000 },
    );
    expect(whole).toBeGreaterThan(2000);
    // Every kind of part came up, so none is only believed to add up.
    expect([...seen].sort()).toEqual(['floor', 'mark', 'moved', 'payment', 'stated']);
  });

  it('are the payments and the value a return is worked out from, on its own days', () => {
    let rates = 0;
    fc.assert(
      fc.property(anyRecord, (input) => {
        const { held, grossIrr } = traceOf(input);
        const figure = pooledFigures(pooledOnDate([held]));
        const asked = grossIrr.parts.map(({ on, amount: size }) => ({ date: on, amount: size }));
        const inShort = (flows: readonly CashFlow[]): string[] =>
          flows.map(({ date, amount: size }) => `${date} ${D(size).toString()}`).sort();
        expect(inShort(asked)).toEqual(inShort(returnFlows(held.signed, held.reported)));
        if (figure.grossIrr === null) return;
        rates += 1;
        expect(grossIrr.isWhole).toBe(true);
        expect(travels(xirr(asked).value)).toBe(figure.grossIrr);
      }),
      { numRuns: 1500 },
    );
    expect(rates).toBeGreaterThan(50);
  });

  it('come to the one line a position has in the return of a pool', () => {
    fc.assert(
      fc.property(anyRecord, (input) => {
        const { held, grossIrr } = traceOf(input);
        const { payments, paid, received, end } = returnInShort(held);
        const own = grossIrr.parts.filter(({ kind }) => kind === 'payment');
        const last = grossIrr.parts.find(({ kind }) => kind === 'mark');
        expect(payments).toBe(own.length);
        expect(end).toEqual(last === undefined ? null : { amount: last.amount, on: last.on });
        const total = received.minus(paid).plus(end?.amount ?? ZERO);
        expect(total.eq(sumOf(grossIrr))).toBe(true);
        expect(paid.isNegative() || received.isNegative()).toBe(false);
      }),
      { numRuns: 1000 },
    );
  });

  it('stand on records that were handed in, each no more than once in a figure', () => {
    fc.assert(
      fc.property(anyRecord, (input) => {
        const { invested, distributions, nav, grossIrr } = traceOf(input);
        for (const { parts } of [invested, distributions, nav, grossIrr]) {
          const payments = parts.flatMap((p) => (p.kind === 'payment' ? [p.record] : []));
          expect(new Set(payments).size).toBe(payments.length);
          expect(payments.every((record) => input.flows.includes(record))).toBe(true);
          expect(parts.filter(({ kind }) => kind === 'mark').length).toBeLessThan(2);
        }
      }),
      { numRuns: 500 },
    );
  });

  it.each([
    '53_totals_stated_without_dates.json',
    '54_value_and_cash_on_one_date.json',
    '55_what_is_still_owed_after_a_sale.json',
  ])('hold for every worked example of %s', (file) => {
    const golden = JSON.parse(
      readFileSync(new URL(`../fixtures/${file}`, import.meta.url), 'utf8'),
    ) as unknown;
    let read = 0;
    /** Every object of the file that is a position, wherever it stands. */
    const walk = (node: unknown): void => {
      if (node === null || typeof node !== 'object') return;
      const one = node as Partial<Record<'flows' | 'marks' | 'statements' | 'exitDate', unknown>>;
      if (Array.isArray(one.flows) && Array.isArray(one.marks)) {
        const position = one as unknown as Omit<Input, 'asOf' | 'statements'> & {
          statements?: readonly Said[];
        };
        const days = [
          ...position.flows.map(({ date }) => date),
          ...position.marks.map(({ periodEnd }) => periodEnd),
          ...(position.statements ?? []).map(({ asOf }) => asOf),
        ].flatMap((on) => [addDays(on, -1), on, addDays(on, 20), addDays(on, 100)]);
        for (const asOf of new Set(days)) {
          const { held, ...figures } = traceOf({
            ...position,
            statements: position.statements ?? [],
            exitDate: position.exitDate ?? null,
            asOf,
          });
          read += 1;
          const { contributions, distributions } = held.totals;
          for (const [traced, figure] of [
            [figures.invested, contributions],
            [figures.distributions, distributions],
            [figures.nav, held.nav],
          ] as const)
            if (figure !== null) expect(travels(sumOf(traced))).toBe(travels(figure));
        }
      }
      for (const inner of Object.values(node)) walk(inner);
    };
    walk(golden);
    expect(read).toBeGreaterThan(20);
  });
});
