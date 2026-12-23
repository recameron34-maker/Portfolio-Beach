import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import {
  D,
  Decimal,
  ZERO,
  addDays,
  costHeldOn,
  partSold,
  partsSoldTogether,
  positionOnDate,
  saleOfAll,
} from './index.js';
import type { FlowKind, PartSold, SaleOfAll, TypedCashFlow } from './index.js';

/*
 * A sale recorded by a person (docs/08 section 27, rules 27.1 and 27.2, decision 0041 D27). The
 * worked examples are the golden file (fixtures/70_sales_and_capital.json); here is what holds for
 * any price, any day of the sale and any payment around it.
 */

const SOLD = '2026-09-28';
const BOUGHT = '2021-09-30';

const cents = (min: number, max: number): fc.Arbitrary<string> =>
  fc.integer({ min: min * 100, max: max * 100 }).map((c) => D(String(c)).div(100).toFixed(2));

const receipt = (from: number, to: number): fc.Arbitrary<TypedCashFlow> =>
  fc.record({
    date: fc.integer({ min: from, max: to }).map((day) => addDays(SOLD, day)),
    kind: fc.constantFrom<FlowKind>('distribution', 'interest', 'principal', 'recallable'),
    amount: cents(1, 9_000_000),
  });

/** A position with one payment in, one mark before the sale or none, and receipts on both sides of it. */
const position: fc.Arbitrary<Omit<SaleOfAll, 'received' | 'toCome'>> = fc
  .record({
    paidIn: cents(1, 20_000_000),
    mark: fc.option(cents(0, 40_000_000), { nil: null }),
    markedOn: fc.integer({ min: -300, max: -1 }),
    receipts: fc.array(receipt(-600, 200), { maxLength: 4 }),
  })
  .map(({ paidIn, mark, markedOn, receipts }) => ({
    flows: [{ date: BOUGHT, kind: 'contribution' as const, amount: `-${paidIn}` }, ...receipts],
    marks:
      mark === null
        ? []
        : [{ periodEnd: addDays(SOLD, markedOn), state: 'Locked', fairValue: mark }],
    soldOn: SOLD,
  }));

const sale: fc.Arbitrary<SaleOfAll> = fc
  .record({
    position,
    received: fc.option(
      fc.record({
        date: fc.integer({ min: -20, max: 120 }).map((day) => addDays(SOLD, day)),
        amount: cents(0, 40_000_000),
      }),
      { nil: null },
    ),
    toCome: fc.oneof(fc.constant('0.00'), cents(1, 9_000_000)),
  })
  .map(({ position: of, received, toCome }) => ({ ...of, received, toCome }));

/** The record as it stands once the sale is written: the payment, the exit date and its value. */
function written(input: SaleOfAll): Parameters<typeof positionOnDate>[0] {
  const { value } = saleOfAll(input);
  const { received } = input;
  return {
    flows: [
      ...input.flows,
      ...(received === null ? [] : [{ ...received, kind: 'distribution' as const }]),
    ],
    marks: [
      ...(value === null ? [] : [{ periodEnd: SOLD, state: 'Locked', fairValue: value }]),
      ...input.marks,
    ],
    statements: input.statements ?? [],
    asOf: SOLD,
    exitDate: SOLD,
  };
}

const receivedAfter = (flows: readonly TypedCashFlow[], day: string): Decimal =>
  flows.filter((f) => f.date > day).reduce((sum, f) => sum.plus(D(f.amount).abs()), ZERO);

describe('a whole sale (rule 27.1)', () => {
  it('leaves the position worth what is still to come, on every day from the sale on', () => {
    fc.assert(
      fc.property(sale, fc.integer({ min: 0, max: 400 }), (input, after) => {
        const record = written(input);
        const day = addDays(SOLD, after);
        const nav = positionOnDate({ ...record, asOf: day }).nav ?? ZERO;
        const owed = D(input.toCome).plus(receivedAfter(record.flows, day));
        expect(nav.toFixed(2)).toBe(owed.toFixed(2));
      }),
      { numRuns: 400 },
    );
  });

  it('keeps a value whenever something is still to come, and never one below zero', () => {
    fc.assert(
      fc.property(sale, (input) => {
        const { value, owed } = saleOfAll(input);
        if (D(input.toCome).gt(ZERO)) expect(value).not.toBeNull();
        if (value !== null) expect(D(value).gte(ZERO)).toBe(true);
        expect(D(owed).gte(D(input.toCome))).toBe(true);
      }),
    );
  });

  it('says the same whether its money is given with it or was on record already', () => {
    fc.assert(
      fc.property(sale, (input) => {
        const { received } = input;
        fc.pre(received !== null);
        const onRecord = {
          ...input,
          flows: [...input.flows, { ...received, kind: 'distribution' as const }],
          received: null,
        };
        expect(saleOfAll(onRecord)).toEqual(saleOfAll(input));
      }),
    );
  });
});

const share = fc.integer({ min: 1, max: 99_999_999 }).map((n) => D(String(n)).div(1e8).toFixed(8));
const part: fc.Arbitrary<PartSold> = fc
  .record({
    held: cents(0, 90_000_000),
    of: fc.integer({ min: 0, max: 100 }),
    shareSold: share,
    received: fc.option(cents(0, 90_000_000), { nil: null, freq: 5 }),
    toCome: cents(0, 9_000_000),
  })
  .map(({ held, of, shareSold, received, toCome }) => ({
    costHeld: held,
    shareSold,
    costSold: D(held).times(of).div(100).toDecimalPlaces(2, Decimal.ROUND_DOWN).toFixed(2),
    received,
    toCome,
  }));

describe('a part sold (rule 27.2)', () => {
  it('splits the cost into what went and what is left, to the cent', () => {
    fc.assert(
      fc.property(part, (input) => {
        const { costLeft, costOffered } = partSold(input);
        expect(
          D(costLeft ?? '-1')
            .plus(D(input.costSold))
            .toFixed(2),
        ).toBe(D(input.costHeld ?? '0').toFixed(2));
        const offered = D(costOffered ?? '-1');
        expect(offered.gte(ZERO) && offered.lte(D(input.costHeld ?? '0'))).toBe(true);
        expect(offered.eq(offered.toDecimalPlaces(2))).toBe(true);
      }),
    );
  });

  it('adds up with others to what each of them says, and its multiple lies among theirs', () => {
    fc.assert(
      fc.property(fc.array(part, { maxLength: 6 }), (parts) => {
        const each = parts.map((one) => ({ one, says: partSold(one) }));
        const priced = each.filter(({ says }) => says.proceeds !== null);
        const all = partsSoldTogether(parts);
        const sum = (of: (one: (typeof priced)[number]) => string): string =>
          priced.reduce((total, one) => total.plus(D(of(one))), ZERO).toFixed(2);
        expect([all.count, all.withProceeds]).toEqual([parts.length, priced.length]);
        expect(D(all.proceeds).toFixed(2)).toBe(sum(({ says }) => says.proceeds ?? 'x'));
        expect(D(all.costSold).toFixed(2)).toBe(sum(({ one }) => String(one.costSold)));
        expect(D(all.gain).eq(D(all.proceeds).minus(D(all.costSold)))).toBe(true);
        const multiples = priced.flatMap(({ says }) => says.multiple ?? []).map((m) => D(m));
        const hasFree = priced.some(({ says }) => says.multiple === null);
        if (all.multiple === null || hasFree || multiples.length === 0) return;
        const slack = D('0.0000000001');
        expect(D(all.multiple).gte(Decimal.min(...multiples).minus(slack))).toBe(true);
        expect(D(all.multiple).lte(Decimal.max(...multiples).plus(slack))).toBe(true);
      }),
    );
  });

  it('leaves at cost what the statement of the part says, until more is paid in', () => {
    // Never more than was paid in: a statement that says so shows that a payment is missing.
    const costs = fc
      .tuple(cents(1, 9_000_000), fc.integer({ min: 0, max: 100 }))
      .map(([paid, of]) => [paid, D(paid).times(of).div(100).toFixed(2)] as const);
    fc.assert(
      fc.property(costs, cents(1, 9_000_000), ([paid, left], more) => {
        const at = (asOf: string): string | null =>
          costHeldOn({
            flows: [
              { date: BOUGHT, kind: 'contribution', amount: `-${paid}` },
              { date: '2026-10-15', kind: 'contribution', amount: `-${more}` },
            ],
            marks: [],
            statements: [
              {
                asOf: SOLD,
                source: 'schedule',
                paidIn: null,
                cost: left,
                distributions: null,
                recallable: null,
                unfunded: null,
              },
            ],
            asOf,
            exitDate: null,
          }).cost;
        expect(D(at('2026-09-27') ?? '-1').eq(D(paid))).toBe(true);
        expect(D(at('2026-10-14') ?? '-1').eq(D(left))).toBe(true);
        expect(D(at('2026-10-15') ?? '-1').eq(D(left).plus(D(more)))).toBe(true);
      }),
    );
  });
});
