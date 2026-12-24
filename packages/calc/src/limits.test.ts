import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import {
  CalcError,
  D,
  ZERO,
  againstLimit,
  commitmentCounts,
  commitmentTakes,
  costHeldOn,
  investmentCounts,
  investmentTakes,
} from './index.js';
import type { LimitInput, LimitLine, LimitStanding, TypedCashFlow } from './index.js';

/*
 * A limit of a vehicle or a client and where it stands (docs/08 section 27, rule 27.5, decision
 * 0041 D27). The worked example and the edges are in the golden file (fixtures/
 * 70_sales_and_capital.json); here is what holds for any limit and anything that counts against it.
 */

const cents = (min: number, max: number): fc.Arbitrary<string> =>
  fc.integer({ min: min * 100, max: max * 100 }).map((c) => D(String(c)).div(100).toFixed(2));
const share = fc
  .integer({ min: 1, max: 10_000 })
  .map((points) => D(String(points)).div(10_000).toString());

const lines: fc.Arbitrary<LimitLine[]> = fc
  .array(fc.array(cents(0, 20_000_000), { minLength: 1, maxLength: 4 }), { maxLength: 5 })
  .map((all) => all.map((amounts, n) => ({ key: `line-${n}`, amounts })));

const limits: fc.Arbitrary<LimitInput> = fc.record({
  limit: share,
  nearAt: share,
  base: cents(1, 200_000_000),
  lines,
  unplaced: fc.array(cents(0, 9_000_000), { maxLength: 3 }),
});

const sum = (amounts: readonly string[]) => amounts.reduce((total, a) => total.plus(a), ZERO);
const RANK: Record<LimitStanding, number> = { within: 0, near: 1, over: 2 };
const lineOf = (input: LimitInput, key: string) =>
  againstLimit(input).lines.find((line) => line.key === key)!;
const standingOf = (input: LimitInput, key: string) => lineOf(input, key).standing;

describe('where a limit stands (docs/08 rule 27.5)', () => {
  it('leaves room for what is allowed less what counts, to the cent, below zero only when it is over', () => {
    fc.assert(
      fc.property(limits, (input) => {
        const { allowed, lines: answered } = againstLimit(input);
        expect(D(allowed!).eq(D(input.base!).times(input.limit))).toBe(true);
        for (const { amount, room, standing } of answered) {
          expect(D(amount!).plus(room!).eq(allowed!)).toBe(true);
          expect(D(room!).lt(ZERO)).toBe(standing === 'over');
        }
      }),
    );
  });

  it('is over only above the limit, and near from the part of it that is said', () => {
    fc.assert(
      fc.property(share, share, cents(1, 200_000_000), (limit, nearAt, base) => {
        const allowed = D(base).times(limit);
        const at = (amount: string): LimitStanding | null =>
          standingOf(
            { limit, nearAt, base, lines: [{ key: 'one', amounts: [amount] }], unplaced: [] },
            'one',
          );
        const cent = '0.01';
        expect(at(allowed.toString())).toBe('near');
        expect(at(allowed.plus(cent).toString())).toBe('over');
        expect(at(allowed.times(nearAt).toString())).toBe('near');
        const below = allowed.times(nearAt).minus(cent);
        if (below.gte(ZERO)) expect(at(below.toString())).toBe('within');
      }),
    );
  });

  it('never stands better with more in a line, and never worse with a higher limit', () => {
    fc.assert(
      fc.property(limits, cents(0, 9_000_000), share, (input, more, other) => {
        const at = (given: LimitInput): (LimitStanding | null)[] =>
          given.lines.map(({ key }) => standingOf({ ...given, unplaced: [] }, key));
        const now = at(input);
        const fuller = at({
          ...input,
          lines: input.lines.map((line) => ({ ...line, amounts: [...line.amounts, more] })),
        });
        const higher = D(other).gt(input.limit) ? other : input.limit;
        const wider = at({ ...input, limit: higher });
        now.forEach((standing, n) => {
          expect(RANK[fuller[n]!]).toBeGreaterThanOrEqual(RANK[standing!]);
          expect(RANK[wider[n]!]).toBeLessThanOrEqual(RANK[standing!]);
        });
      }),
    );
  });

  it('says of a line only what holds wherever the amounts without a place belong', () => {
    fc.assert(
      fc.property(limits, (input) => {
        const placedIn = (key: string): LimitInput => ({
          ...input,
          unplaced: [],
          lines: input.lines.map((line) =>
            line.key === key ? { ...line, amounts: [...line.amounts, ...input.unplaced] } : line,
          ),
        });
        for (const { key, standing, reason } of againstLimit(input).lines) {
          const [least, most] = [
            standingOf({ ...input, unplaced: [] }, key),
            standingOf(placedIn(key), key),
          ];
          if (reason === null) expect([least, most]).toEqual([standing, standing]);
          else {
            expect(reason).toBe('unplaced');
            expect(least).not.toBe(most);
            // A warning stands on what is known; "within" would be a promise.
            expect(standing).toBe(least === 'within' ? null : least);
          }
        }
      }),
    );
  });

  it('does not say "within" of a line with a part nobody knows, and warns by what is known', () => {
    fc.assert(
      fc.property(limits, (input) => {
        const known = againstLimit({ ...input, unplaced: [] });
        const open = againstLimit({
          ...input,
          unplaced: [],
          lines: input.lines.map((line) => ({ ...line, amounts: [...line.amounts, null] })),
        });
        open.lines.forEach((line, n) => {
          const { known: amount, standing } = known.lines[n]!;
          expect(line).toMatchObject({ known: amount, amount: null, room: null });
          expect(line.standing).toBe(standing === 'within' ? null : standing);
          expect(line.reason).toBe(standing === 'over' ? null : 'no_amount');
        });
      }),
    );
  });

  it('is the worst of its lines, in any order and in any parts', () => {
    fc.assert(
      fc.property(limits, (input) => {
        const answer = againstLimit(input);
        const standings = answer.lines.map(({ standing }) => standing);
        const worst = (['over', 'near', null, 'within'] as const).find((one) =>
          standings.includes(one),
        );
        if (worst === 'over' || worst === 'near') expect(answer.standing).toBe(worst);
        // What has no place may be a line nobody has named yet.
        if (worst === null) expect(answer.standing).toBeNull();
        if (answer.standing === 'within') expect(standings.every((s) => s === 'within')).toBe(true);
        const whole = input.lines.map(({ key, amounts }) => ({
          key,
          amounts: [sum(amounts as string[]).toFixed(2)],
        }));
        expect(againstLimit({ ...input, lines: whole.toReversed() })).toEqual(answer);
      }),
    );
  });

  it('has the largest first', () => {
    fc.assert(
      fc.property(limits, (input) => {
        const amounts = againstLimit(input).lines.map(({ known }) => D(known));
        amounts.slice(1).forEach((amount, n) => {
          expect(amount.lte(amounts[n]!)).toBe(true);
        });
      }),
    );
  });

  it('refuses a limit that is none and an amount below zero', () => {
    const one: LimitInput = {
      limit: '0.15',
      nearAt: '0.9',
      base: '100.00',
      lines: [],
      unplaced: [],
    };
    const refused: [string, Partial<LimitInput>][] = [
      ['a limit of nothing', { limit: '0' }],
      ['a limit above everything', { limit: '1.0001' }],
      ['near from nothing', { nearAt: '0' }],
      ['near from beyond the limit', { nearAt: '1.1' }],
      ['a base below zero', { base: '-1' }],
      ['an amount below zero', { lines: [{ key: 'a', amounts: ['-0.01'] }] }],
      ['an amount without a place below zero', { unplaced: ['-0.01'] }],
      [
        'one line twice',
        {
          lines: [
            { key: 'a', amounts: ['1'] },
            { key: 'a', amounts: ['2'] },
          ],
        },
      ],
    ];
    for (const [what, change] of refused) {
      let code = 'taken';
      try {
        againstLimit({ ...one, ...change });
      } catch (error) {
        code = error instanceof CalcError ? error.code : 'another error';
      }
      expect({ what, code }).toEqual({ what, code: 'invalid_limit' });
    }
  });
});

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
  { minLength: 1, maxLength: 8 },
);

describe('what a holding counts against a limit (docs/08 rule 27.5)', () => {
  it('is what an investment takes of its vehicle without its fees, while no part of it is sold', () => {
    fc.assert(
      fc.property(
        payments,
        fc.option(cents(0, 40_000_000), { nil: null }),
        cents(0, 5_000_000),
        (flows, committed, called) => {
          const out = sum(
            flows.filter((f) => f.kind === 'contribution').map((f) => String(f.amount)),
          );
          const back = sum(
            flows.filter((f) => f.kind === 'recallable').map((f) => String(f.amount)),
          );
          const { cost } = costHeldOn({ flows, marks: [], asOf: '2026-06-30', exitDate: null });
          // Money back with none paid in says that payments are missing, and no cost is below zero.
          fc.pre(cost !== null && back.lte(out));
          const held = {
            paid: { by: 'payments' as const, flows },
            committed,
            open: null,
            atCost: cost,
            called,
            isSold: false,
          };
          const { takes, fees } = investmentTakes(held);
          expect(D(investmentCounts(held)!).eq(D(takes!).minus(fees))).toBe(true);
        },
      ),
    );
  });

  it('is less by the cost of a part that is sold', () => {
    fc.assert(
      fc.property(cents(0, 20_000_000), cents(0, 20_000_000), (left, sold) => {
        const flows = [
          { date: '2025-01-31', kind: 'contribution' as const, amount: D(left).plus(sold) },
        ];
        const held = {
          paid: { by: 'payments' as const, flows },
          committed: null,
          open: null,
          atCost: left,
          called: '0',
          isSold: false,
        };
        expect(D(investmentCounts(held)!).eq(left)).toBe(true);
      }),
    );
  });

  it('is never below what was committed to a fund, nor below what the fund has of it', () => {
    fc.assert(
      fc.property(cents(0, 60_000_000), payments, (amount, flows) => {
        const held = {
          amount,
          paid: { by: 'payments' as const, flows },
          unfunded: null,
          isSold: false,
        };
        const counts = D(commitmentCounts(held));
        const { takes, fees } = commitmentTakes(held);
        expect(counts.gte(amount)).toBe(true);
        expect(counts.gte(D(takes!).minus(fees))).toBe(true);
        expect(counts.eq(amount) || counts.eq(D(takes!).minus(fees))).toBe(true);
      }),
    );
  });

  it('is nothing once it is sold, whatever is known of it', () => {
    const sold = { isSold: true, open: null, called: '1.00' };
    expect(investmentCounts({ ...sold, paid: null, committed: null, atCost: null })).toBe('0');
    expect(commitmentCounts({ amount: '5.00', paid: null, unfunded: null, isSold: true })).toBe(
      '0',
    );
  });
});
