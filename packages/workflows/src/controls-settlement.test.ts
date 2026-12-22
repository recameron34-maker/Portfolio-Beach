import { describe, expect, it } from 'vitest';
import { D, addDays } from '@pb/calc';
import {
  FLOW_OF_NOTICE,
  clearAnswers,
  maySettle,
  paymentOf,
  paymentsFor,
  settlementsOf,
  stillAnswers,
} from './controls-settlement.js';
import type { NoticeToAnswer, PaymentFlow, Settlement } from './controls-settlement.js';
import { capitalNoticeMachine } from './machines.js';

const RULE = { daysAfterDue: 45, clearDays: 7 };
const DUE = '2026-12-15';

const call = (
  id: string,
  dueDate = DUE,
  amount = '1800000.00',
  more: Partial<NoticeToAnswer> = {},
): NoticeToAnswer => ({
  id,
  noticeType: 'notice_type.capital_call',
  state: 'Extracted',
  issueDate: addDays(dueDate, -14),
  dueDate,
  amount,
  currency: 'USD',
  ...more,
});
/** Money paid: signed as the record keeps it. */
const paid = (
  id: string,
  date = DUE,
  amount = '1800000.00',
  more: Partial<PaymentFlow> = {},
): PaymentFlow => ({
  id,
  date,
  flowType: 'flow_type.contribution',
  amount: `-${amount}`,
  currency: 'USD',
  ...more,
});
const received = (id: string, date = DUE, amount = '1800000.00', type = 'distribution') =>
  paid(id, date, amount, { amount, flowType: `flow_type.${type}` });

const said = (settlements: readonly Settlement[]): string[] =>
  settlements.map((s) => `${s.noticeId} by ${s.payment.flowIds.join(' and ')}`).sort();
const settled = (
  notices: readonly NoticeToAnswer[],
  flows: readonly PaymentFlow[],
  left?: readonly Settlement[],
): string[] => said(settlementsOf(notices, flows, RULE, left));

describe('the payment that answers a notice', () => {
  it('is a cash flow the same way, for the whole amount, in time', () => {
    expect(settlementsOf([call('n1')], [paid('f1', '2026-12-17')], RULE)).toEqual([
      {
        noticeId: 'n1',
        payment: { flowIds: ['f1'], date: '2026-12-17', daysFromDue: 2 },
      },
    ]);
  });
  it('goes the way of the notice: calls and fee notices out, everything else in', () => {
    const out = ['capital_call', 'fee_notice'];
    const back = ['distribution', 'equalization', 'interest_payment', 'principal_repayment'];
    expect(Object.keys(FLOW_OF_NOTICE).sort()).toEqual(
      [...out, ...back].map((t) => `notice_type.${t}`).sort(),
    );
    for (const type of out) {
      const notice = call('n1', DUE, '500.00', { noticeType: `notice_type.${type}` });
      expect(settled([notice], [paid('f1', DUE, '500.00')]), type).toEqual(['n1 by f1']);
      expect(settled([notice], [received('f1', DUE, '500.00')]), type).toEqual([]);
    }
    for (const type of back) {
      const notice = call('n1', DUE, '500.00', { noticeType: `notice_type.${type}` });
      expect(settled([notice], [received('f1', DUE, '500.00')]), type).toEqual(['n1 by f1']);
      expect(settled([notice], [paid('f1', DUE, '500.00')]), type).toEqual([]);
    }
    const odd = call('n1', DUE, '500.00', { noticeType: 'notice_type.of_another_kind' });
    expect(settled([odd], [paid('f1', DUE, '500.00')])).toEqual([]);
  });
  it('is never of another amount, not by a cent, nor in another currency', () => {
    for (const amount of ['1799999.99', '1800000.01'])
      expect(settled([call('n1')], [paid('f1', DUE, amount)])).toEqual([]);
    expect(settled([call('n1')], [paid('f1', DUE, '1800000.00', { currency: 'EUR' })])).toEqual([]);
    // The same amount written another way is the same amount.
    expect(settled([call('n1', DUE, '1800000')], [paid('f1')])).toEqual(['n1 by f1']);
    expect(settled([call('n1', DUE, '0.00')], [paid('f1', DUE, '0.00')])).toEqual([]);
  });
  it('is dated from the day of the notice to the set number of days after the due date', () => {
    const notice = call('n1');
    const on = (date: string) => settled([notice], [paid('f1', date)]);
    expect(on(notice.issueDate)).toEqual(['n1 by f1']);
    expect(on(addDays(notice.issueDate, -1))).toEqual([]);
    expect(on(addDays(DUE, 45))).toEqual(['n1 by f1']);
    expect(on(addDays(DUE, 46))).toEqual([]);
  });
});

describe('a call paid in several flows of one day', () => {
  const fee = (id: string, date = DUE, amount = '300000.00') =>
    paid(id, date, amount, { flowType: 'flow_type.fee' });
  const expense = (id: string, date = DUE, amount = '20000.00') =>
    paid(id, date, amount, { flowType: 'flow_type.expense' });

  it('counts the investment, its fees and its expenses together', () => {
    const flows = [paid('f1', DUE, '1480000.00'), fee('f2'), expense('f3')];
    expect(settled([call('n1')], flows)).toEqual(['n1 by f1 and f2 and f3']);
    // Without the expense it is short of the amount, and nothing is settled.
    expect(settled([call('n1')], flows.slice(0, 2))).toEqual([]);
  });
  it('does not put two days together', () => {
    const flows = [paid('f1', DUE, '1500000.00'), fee('f2', addDays(DUE, 1))];
    expect(settled([call('n1')], flows)).toEqual([]);
  });
  it('reads two calls of one day, one of them with its fees', () => {
    const flows = [paid('f1', DUE, '1500000.00'), fee('f2'), paid('f3', DUE, '900000.00')];
    expect(settled([call('n1'), call('n2', DUE, '900000.00')], flows)).toEqual([
      'n1 by f1 and f2',
      'n2 by f3',
    ]);
  });
  it('takes everything that went out on the day as one payment, when that is the amount', () => {
    const parts = [paid('f1', DUE, '1000000.00'), paid('f2', DUE, '800000.00')];
    expect(settled([call('n1')], parts)).toEqual(['n1 by f1 and f2']);
    // With another flow of the same type that day, which two belong together is for a person.
    expect(settled([call('n1')], [...parts, paid('f3', DUE, '5.00')])).toEqual([]);
  });
  it('a distribution comes with the part that can be called again', () => {
    const notice = call('n1', DUE, '2500000.00', { noticeType: 'notice_type.distribution' });
    const flows = [
      received('f1', DUE, '2000000.00'),
      received('f2', DUE, '500000.00', 'recallable'),
      paid('f3', DUE, '70000.00'),
    ];
    expect(settled([notice], flows)).toEqual(['n1 by f1 and f2']);
  });
  it('reads a day with very many flows without trying every way to put them together', () => {
    const many = Array.from({ length: 400 }, (_, i) => [
      paid(`c${i}`, DUE, `${i + 1}.00`),
      fee(`e${i}`, DUE, `${i + 1}.10`),
      expense(`x${i}`, DUE, `${i + 1}.01`),
    ]).flat();
    const before = performance.now();
    // One flow of the amount is found; the ways to add three of them up are not tried.
    expect(settled([call('n1', DUE, '400.10')], many)).toEqual(['n1 by e399']);
    expect(settled([call('n2', DUE, '1000.11')], many)).toEqual([]);
    expect(performance.now() - before).toBeLessThan(2000);
  });
});

describe('one answer only', () => {
  it('two equal calls of one quarter are each settled by their own payment', () => {
    const notices = [call('n1', '2026-10-15'), call('n2', '2026-11-16')];
    const flows = [paid('f1', '2026-10-15'), paid('f2', '2026-11-16')];
    expect(settled(notices, flows)).toEqual(['n1 by f1', 'n2 by f2']);
    // Only the first is paid so far: the second stays open.
    expect(settled(notices, flows.slice(0, 1))).toEqual(['n1 by f1']);
  });
  it('the nearest payment wins when it is nearer by the clear margin, and not by a day less', () => {
    const with2 = (days: number) => [paid('f1', DUE), paid('f2', addDays(DUE, days))];
    expect(settled([call('n1')], with2(7))).toEqual(['n1 by f1']);
    expect(settled([call('n1')], with2(6))).toEqual([]);
    expect(settled([call('n1')], with2(0))).toEqual([]);
    // Before the due date counts as after it: it is the days between them that are compared.
    expect(
      settled([call('n1')], [paid('f1', addDays(DUE, -3)), paid('f2', addDays(DUE, 4))]),
    ).toEqual([]);
  });
  it('the nearest notice wins a payment by the same margin', () => {
    const with2 = (days: number) => [call('n1', DUE), call('n2', addDays(DUE, days))];
    expect(settled(with2(7), [paid('f1')])).toEqual(['n1 by f1']);
    expect(settled(with2(6), [paid('f1')])).toEqual([]);
    expect(settled(with2(0), [paid('f1')])).toEqual([]);
  });
  it('two equal calls a few days apart are left to a person, and naming one settles the other', () => {
    const notices = [call('n1'), call('n2', addDays(DUE, 3))];
    const flows = [paid('f1'), paid('f2', addDays(DUE, 3))];
    expect(settled(notices, flows)).toEqual([]);
    expect(settled(notices.slice(1), flows.slice(1))).toEqual(['n2 by f2']);
  });
  it('one that is settled takes its payment away, and what is left is looked at again', () => {
    // f1 could answer both, n2 the less: once n1 has it, f2 is the only one left for n2.
    const notices = [call('n1', '2026-10-01'), call('n2', '2026-10-15')];
    const flows = [paid('f1', '2026-10-02'), paid('f2', '2026-10-27')];
    expect(said(clearAnswers(notices, flows, RULE))).toEqual(['n1 by f1']);
    expect(settled(notices, flows)).toEqual(['n1 by f1', 'n2 by f2']);
  });
  it('a notice whose ticket is approved may be what the payment is for, and is not settled itself', () => {
    for (const state of ['TicketApproved', 'Funded'] as const) {
      const going = call('n1', DUE, '1800000.00', { state });
      expect(settled([going], [paid('f1')]), state).toEqual([]);
      expect(settled([going, call('n2', addDays(DUE, 6))], [paid('f1')]), state).toEqual([]);
      // Far enough from it, the payment is the other one's.
      expect(
        settled([going, call('n2', addDays(DUE, 30))], [paid('f1', addDays(DUE, 30))]),
      ).toEqual(['n2 by f1']);
    }
    for (const state of capitalNoticeMachine.states)
      expect(maySettle(state), state).toBe(
        ['Received', 'Extracted', 'Reviewed', 'TicketDrafted'].includes(state),
      );
  });
  it('a margin of nothing never lets a tie through', () => {
    const none = { ...RULE, clearDays: 0 };
    expect(settlementsOf([call('n1')], [paid('f1'), paid('f2')], none)).toEqual([]);
    expect(
      said(settlementsOf([call('n1')], [paid('f1'), paid('f2', addDays(DUE, 1))], none)),
    ).toEqual(['n1 by f1']);
  });
  it('what a person left open stays open, and still counts beside the others', () => {
    const notices = [call('n1')];
    const left = clearAnswers(notices, [paid('f1')], RULE);
    expect(said(left)).toEqual(['n1 by f1']);
    expect(settled(notices, [paid('f1')], left)).toEqual([]);
    // Another payment settles it when it is clearly the nearer.
    expect(settled(notices, [paid('f1', addDays(DUE, 9)), paid('f2')], left)).toEqual(['n1 by f2']);
    expect(settled(notices, [paid('f1'), paid('f2', addDays(DUE, 2))], left)).toEqual([]);
  });
});

describe('the rule as a whole', () => {
  /** A made-up position: few amounts and near dates, so that much is unclear. */
  function made(seed: number): { notices: NoticeToAnswer[]; flows: PaymentFlow[] } {
    let state = seed;
    const upTo = (n: number): number => {
      state = (state * 1103515245 + 12345) % 2147483648;
      return Math.floor((state / 2147483648) * n);
    };
    const amount = (): string => ['100.00', '200.00', '300.00'][upTo(3)] ?? '100.00';
    const states = ['Extracted', 'Reviewed', 'TicketApproved'] as const;
    const type = (): string => ['capital_call', 'distribution', 'fee_notice'][upTo(3)] ?? '';
    return {
      notices: Array.from({ length: 1 + upTo(7) }, (_, i) =>
        call(`n${i}`, addDays(DUE, upTo(60)), amount(), {
          noticeType: `notice_type.${type()}`,
          state: states[upTo(3)] ?? 'Extracted',
        }),
      ),
      flows: Array.from({ length: 1 + upTo(9) }, (_, i) => {
        const date = addDays(DUE, upTo(70) - 5);
        const kind = ['contribution', 'fee', 'expense', 'distribution', 'recallable'][upTo(5)];
        const own = kind === 'distribution' || kind === 'recallable';
        const value = amount();
        return paid(`f${i}`, date, value, {
          flowType: `flow_type.${kind ?? ''}`,
          amount: own ? value : `-${value}`,
        });
      }),
    };
  }
  const SEEDS = Array.from({ length: 400 }, (_, i) => i * 7919 + 17);

  it('gives the same answers whatever the order the records are read in', () => {
    let some = 0;
    for (const seed of SEEDS) {
      const { notices, flows } = made(seed);
      const as = settled(notices, flows);
      some += as.length;
      expect(settled([...notices].reverse(), [...flows].reverse()), String(seed)).toEqual(as);
      expect(settled(notices, [...flows.slice(3), ...flows.slice(0, 3)]), String(seed)).toEqual(as);
    }
    expect(some).toBeGreaterThan(100);
  });
  it('uses no payment twice, adds each up to the cent, and leaves nothing clear behind', () => {
    for (const seed of SEEDS) {
      const { notices, flows } = made(seed);
      const done = settlementsOf(notices, flows, RULE);
      const used = done.flatMap((s) => s.payment.flowIds);
      expect(new Set(used).size, String(seed)).toBe(used.length);
      expect(new Set(done.map((s) => s.noticeId)).size, String(seed)).toBe(done.length);
      for (const { noticeId, payment } of done) {
        const notice = notices.find((n) => n.id === noticeId);
        const of = flows.filter((f) => payment.flowIds.includes(f.id));
        if (notice === undefined) throw new Error('an answer to no notice');
        expect(maySettle(notice.state)).toBe(true);
        const total = of.reduce((sum, f) => sum.plus(D(f.amount)), D('0'));
        expect(total.times(FLOW_OF_NOTICE[notice.noticeType]?.sign ?? 0).toFixed(2)).toBe(
          notice.amount,
        );
        expect(new Set(of.map((f) => f.date)).size).toBe(1);
        expect(payment.date >= notice.issueDate).toBe(true);
        expect(payment.daysFromDue).toBeLessThanOrEqual(RULE.daysAfterDue);
        expect(paymentOf(notice, of)).toEqual(payment);
      }
      const names = new Set(done.map((s) => s.noticeId));
      const still = notices.filter((n) => !names.has(n.id));
      const loose = flows.filter((f) => !used.includes(f.id));
      expect(settled(still, loose), String(seed)).toEqual([]);
    }
  });
});

describe('the payments a person may choose from', () => {
  it('are those of the whole amount from the day of the notice on, the nearest first', () => {
    const flows = [
      paid('late', addDays(DUE, 90)),
      paid('near', addDays(DUE, 2)),
      paid('early', addDays(DUE, -10)),
      paid('before the notice', addDays(DUE, -40)),
      paid('of another amount', DUE, '1800000.01'),
      received('the other way', DUE),
    ];
    expect(paymentsFor(call('n1'), flows)).toEqual([
      { flowIds: ['near'], date: addDays(DUE, 2), daysFromDue: 2 },
      { flowIds: ['early'], date: addDays(DUE, -10), daysFromDue: -10 },
      { flowIds: ['late'], date: addDays(DUE, 90), daysFromDue: 90 },
    ]);
    expect(paymentsFor(call('n1'), [])).toEqual([]);
  });
  it('are the five nearest when a call of one amount comes every quarter', () => {
    const quarters = Array.from({ length: 9 }, (_, i) => paid(`q${i}`, addDays(DUE, 91 * i)));
    expect(paymentsFor(call('n1'), quarters).map(({ flowIds }) => flowIds[0])).toEqual([
      'q0',
      'q1',
      'q2',
      'q3',
      'q4',
    ]);
  });
  it('takes the flows a person names when together they are one payment of the amount', () => {
    const notice = call('n1');
    const parts = [paid('f1', DUE, '1000000.00'), paid('f2', DUE, '800000.00')];
    expect(paymentOf(notice, parts)).toEqual({ flowIds: ['f1', 'f2'], date: DUE, daysFromDue: 0 });
    // The date is the person's to judge.
    expect(paymentOf(notice, [paid('f1', addDays(DUE, 200))])?.daysFromDue).toBe(200);
    const not: Record<string, PaymentFlow[]> = {
      'none named': [],
      'short of the amount': parts.slice(0, 1),
      'on two days': [parts[0] ?? paid('f1'), paid('f2', addDays(DUE, 1), '800000.00')],
      'the other way': [received('f1')],
      'one out and one back': [paid('f1', DUE, '2000000.00'), received('f2', DUE, '200000.00')],
      'in another currency': [paid('f1', DUE, '1800000.00', { currency: 'EUR' })],
    };
    for (const [why, flows] of Object.entries(not))
      expect(paymentOf(notice, flows), why).toBeNull();
  });
});

describe('a payment that is corrected later', () => {
  const notice = call('n1');
  const still = (flows: PaymentFlow[], before = DUE) => stillAnswers(notice, flows, before, RULE);

  it('answers as long as it is the whole amount, the same way, on one day', () => {
    expect(still([paid('f1')])).toBe(true);
    expect(still([paid('f1', addDays(DUE, 45))])).toBe(true);
    expect(still([paid('f1', DUE, '1800000.01')])).toBe(false);
    expect(still([received('f1')])).toBe(false);
    expect(still([])).toBe(false);
    const parts = [paid('f1', DUE, '1000000.00'), paid('f2', addDays(DUE, 1), '800000.00')];
    expect(still(parts)).toBe(false);
  });
  it('is held against the time it was due only when it was in time before', () => {
    expect(still([paid('f1', addDays(DUE, 46))])).toBe(false);
    // A person named a late one: a correction that leaves it late changes nothing.
    expect(still([paid('f1', addDays(DUE, 60))], addDays(DUE, 90))).toBe(true);
    expect(still([paid('f1', addDays(DUE, 60), '1.00')], addDays(DUE, 90))).toBe(false);
  });
});
