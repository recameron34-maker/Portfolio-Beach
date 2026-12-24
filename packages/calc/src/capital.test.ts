import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import { D, ZERO, capitalLeft, commitmentTakes, investmentTakes } from './index.js';
import type { CapitalOfVehicle, Taken, TypedCashFlow } from './index.js';

/*
 * What a vehicle has left to invest (docs/08 section 27, rule 27.4, decision 0041 D27). The worked
 * examples are in the golden file (fixtures/70_sales_and_capital.json); here is what holds for any
 * vehicle and anything it holds.
 */

const DAY = '2026-06-30';

const cents = (min: number, max: number): fc.Arbitrary<string> =>
  fc.integer({ min: min * 100, max: max * 100 }).map((c) => D(String(c)).div(100).toFixed(2));

/** Payments on days of one year, in any order. */
const payments: fc.Arbitrary<TypedCashFlow[]> = fc.array(
  fc
    .record({
      day: fc.integer({ min: 1, max: 28 }),
      month: fc.integer({ min: 1, max: 12 }),
      kind: fc.constantFrom('contribution', 'contribution', 'recallable', 'distribution', 'fee'),
      amount: cents(0, 20_000_000),
    })
    .map(({ day, month, kind, amount }) => ({
      date: `2025-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`,
      kind,
      amount,
    })),
  { maxLength: 8 },
);

const paidBy = (flows: readonly TypedCashFlow[]) => ({ by: 'payments' as const, flows });
const sumOf = (flows: readonly TypedCashFlow[], kind: TypedCashFlow['kind']) =>
  flows.filter((flow) => flow.kind === kind).reduce((sum, { amount }) => sum.plus(amount), ZERO);

const investment = fc
  .record({
    flows: payments,
    committed: fc.option(cents(0, 40_000_000), { nil: null }),
    open: fc.option(cents(-2_000_000, 9_000_000), { nil: null }),
    called: cents(0, 5_000_000),
    isSold: fc.boolean(),
  })
  .map(({ flows, ...of }) => investmentTakes({ paid: paidBy(flows), atCost: null, ...of }));

const commitment = fc
  .record({ amount: cents(0, 60_000_000), flows: payments })
  .map(({ amount, flows }) => ({
    amount,
    paid: paidBy(flows),
    unfunded: D(amount)
      .minus(sumOf(flows, 'contribution'))
      .plus(sumOf(flows, 'recallable'))
      .toFixed(2),
    isSold: false,
  }));

const vehicle: fc.Arbitrary<CapitalOfVehicle> = fc
  .record({
    clients: fc.array(cents(0, 90_000_000), { minLength: 1, maxLength: 4 }),
    investments: fc.array(investment, { maxLength: 4 }),
    commitments: fc.array(commitment, { maxLength: 4 }),
    deals: fc.array(cents(0, 30_000_000), { maxLength: 3 }),
    reserve: fc.option(cents(0, 20_000_000), { nil: null }),
  })
  .map(({ clients, investments, commitments, deals, reserve }) => ({
    asOf: DAY,
    clients: clients.map((amount) => ({ amount, date: '2024-01-31', share: null })),
    holdings: [...investments, ...commitments.map(commitmentTakes)],
    deals,
    reserve,
  }));

describe('what one holding takes of what its vehicle has (docs/08 rule 27.4)', () => {
  it('is the whole commitment to a fund, or what the fund called where that is more', () => {
    fc.assert(
      fc.property(commitment, (held) => {
        const { flows } = held.paid;
        const out = sumOf(flows, 'contribution').minus(sumOf(flows, 'recallable'));
        const whole = out.gt(held.amount) ? out : D(held.amount);
        const { takes } = commitmentTakes(held);
        expect(D(takes!).eq(whole.plus(sumOf(flows, 'fee')))).toBe(true);
      }),
    );
  });

  it('counts money once that came back, may be called again and was called again', () => {
    fc.assert(
      fc.property(
        payments,
        cents(0, 9_000_000),
        fc.option(cents(0, 40_000_000), { nil: null }),
        (flows, amount, committed) => {
          const of = { committed, open: null, atCost: null, called: '0', isSold: false };
          const before = investmentTakes({ paid: paidBy(flows), ...of });
          const back = [...flows, { date: '2026-01-31', kind: 'recallable' as const, amount }];
          const again = [...back, { date: '2026-02-28', kind: 'contribution' as const, amount }];
          for (const later of [back, again])
            expect(investmentTakes({ paid: paidBy(later), ...of }).takes).toBe(before.takes);
        },
      ),
    );
  });

  it('stays as it is when what was called is paid: the amount moves from one line to another', () => {
    fc.assert(
      fc.property(
        payments,
        fc.option(cents(0, 40_000_000), { nil: null }),
        fc.option(cents(-2_000_000, 9_000_000), { nil: null }),
        cents(0, 9_000_000),
        (flows, committed, open, called) => {
          const of = { committed, atCost: null, isSold: false };
          const before = investmentTakes({ paid: paidBy(flows), open, called, ...of });
          const after = investmentTakes({
            paid: paidBy([...flows, { date: '2026-01-31', kind: 'contribution', amount: called }]),
            // Brought to the day of the payment, as rule 18.7 does.
            open: open === null ? null : D(open).minus(called),
            called: '0',
            ...of,
          });
          expect(after.takes).toBe(before.takes);
          expect(D(after.paidIn!).minus(before.paidIn!).eq(called)).toBe(true);
        },
      ),
    );
  });

  it('is what went out and what is still to go: never less than was paid in, net', () => {
    fc.assert(
      fc.property(investment, ({ paidIn, fees, cameBack, promised, takes }) => {
        expect(D(takes!).eq(D(paidIn!).plus(fees).minus(cameBack).plus(promised))).toBe(true);
        expect(D(promised).gte(ZERO)).toBe(true);
      }),
    );
  });

  it('has nothing left to be called again once it is sold', () => {
    fc.assert(
      fc.property(payments, cents(0, 40_000_000), (flows, committed) => {
        const sold = investmentTakes({
          paid: paidBy(flows),
          committed,
          open: committed,
          atCost: null,
          called: '0',
          isSold: true,
        });
        expect(sold.promised).toBe('0');
      }),
    );
  });

  it('goes by the last word on what may still be called, and never below a call that is open', () => {
    fc.assert(
      fc.property(
        payments,
        cents(-2_000_000, 9_000_000),
        cents(0, 5_000_000),
        (flows, open, called) => {
          const held = {
            paid: paidBy(flows),
            committed: '40000000',
            atCost: null,
            called,
            isSold: false,
          };
          const { promised } = investmentTakes({ ...held, open });
          expect(D(promised).eq(D(open).gt(called) ? open : called)).toBe(true);
        },
      ),
    );
  });

  it('is what was committed while nobody knows what was paid, and what is held at cost where that is more', () => {
    fc.assert(
      fc.property(cents(0, 40_000_000), cents(0, 40_000_000), (committed, atCost) => {
        const held = { paid: null, committed, open: null, atCost, called: '0', isSold: false };
        const { paidIn, promised, takes } = investmentTakes(held);
        expect(paidIn).toBeNull();
        expect(D(takes!).eq(D(committed).gt(atCost) ? committed : atCost)).toBe(true);
        expect(promised).toBe(takes);
      }),
    );
  });
});

describe('what a vehicle has left to invest (docs/08 rule 27.4)', () => {
  it('and what is taken off come to what its clients committed, to the cent', () => {
    fc.assert(
      fc.property(vehicle, (of) => {
        const { committed, taken, left } = capitalLeft(of);
        const whole = of.clients.reduce((sum, { amount }) => sum.plus(amount), ZERO);
        expect(D(committed!).eq(whole)).toBe(true);
        expect(D(left!).plus(taken!).eq(whole)).toBe(true);
      }),
    );
  });

  it('falls by what a holding, a deal and a reserve take, in whatever order they come', () => {
    fc.assert(
      fc.property(vehicle, investment, cents(0, 9_000_000), (of, more, deal) => {
        const left = (holdings: readonly Taken[], deals: CapitalOfVehicle['deals']) =>
          D(capitalLeft({ ...of, holdings, deals }).left!);
        const before = left(of.holdings, of.deals);
        const after = left([more, ...of.holdings].reverse(), [deal, ...of.deals]);
        expect(before.minus(after).eq(D(more.takes!).plus(deal))).toBe(true);
        const kept = capitalLeft({ ...of, reserve: deal });
        const none = capitalLeft({ ...of, reserve: null });
        expect(D(none.left!).minus(kept.left!).eq(deal)).toBe(true);
      }),
    );
  });

  it('keeps apart what counts whole for want of its payments, and takes it off all the same', () => {
    fc.assert(
      fc.property(vehicle, cents(0, 60_000_000), (of, amount) => {
        const held = { amount, paid: null, unfunded: null, isSold: false };
        const before = capitalLeft(of);
        const after = capitalLeft({ ...of, holdings: [...of.holdings, commitmentTakes(held)] });
        expect(after).toMatchObject({ paidIn: before.paidIn, promised: before.promised });
        expect(D(after.countedWhole).minus(before.countedWhole).eq(amount)).toBe(true);
        expect(D(before.left!).minus(after.left!).eq(amount)).toBe(true);
      }),
    );
  });

  it('is not known while a payment or the commitment of a client is missing', () => {
    const missing = investmentTakes({
      paid: null,
      committed: null,
      open: null,
      atCost: '1',
      called: '0',
      isSold: false,
    });
    fc.assert(
      fc.property(vehicle, (of) => {
        expect(capitalLeft({ ...of, holdings: [...of.holdings, missing] })).toMatchObject({
          paidIn: null,
          taken: null,
          left: null,
        });
        const nobody = capitalLeft({ ...of, clients: [] });
        expect(nobody).toMatchObject({ committed: null, clients: 'none', left: null });
        const half = of.clients.map((client) => ({ ...client, share: '0.1' }));
        expect(capitalLeft({ ...of, clients: half })).toMatchObject({
          committed: null,
          clients: 'not_whole',
          left: null,
        });
      }),
    );
  });
});
