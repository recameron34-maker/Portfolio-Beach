import { describe, expect, it } from 'vitest';
import { D, addDays } from '@pb/calc';
import {
  FLOW_OF_NOTICE,
  maySettle,
  movesAfter,
  otherAmountsFor,
  paymentOf,
  paymentsFor,
  settlementsOf,
} from './controls-settlement.js';
import type {
  FlowOnRecord,
  Moves,
  NoticeOnRecord,
  NoticeToAnswer,
  PaymentFlow,
  Settlement,
} from './controls-settlement.js';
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
  may?: (answer: Settlement) => boolean,
): string[] => said(settlementsOf(notices, flows, RULE, may));

/** Some positions as the API keeps them: every change is followed by what the rule makes of it. */
class Book {
  readonly notices = new Map<string, NoticeOnRecord>();
  readonly flows = new Map<string, FlowOnRecord>();
  /** How often the system opened a notice again. */
  opened = 0;

  take(...records: (NoticeToAnswer | PaymentFlow)[]): Moves {
    return this.change(() => {
      for (const one of records) this.put(one);
    });
  }
  put(one: NoticeToAnswer | PaymentFlow, place = 'here'): void {
    if ('dueDate' in one) this.notices.set(one.id, { said: false, ...one, place });
    else this.flows.set(one.id, { answers: null, ...this.flows.get(one.id), ...one, place });
  }
  /** Operations say that these flows were the payment of the notice. */
  settle(noticeId: string, ...flowIds: string[]): Moves {
    return this.change(() => this.link(noticeId, flowIds, true));
  }
  /** Operations say that what settled the notice was not its payment. */
  reopen(noticeId: string): Moves {
    return this.change(() => this.unlink(noticeId, true));
  }
  change(write: () => void): Moves {
    const before = this.record();
    write();
    const moves = movesAfter(before, this.record(), RULE);
    for (const { noticeId } of moves.opened) this.unlink(noticeId, false);
    for (const { noticeId, payment } of moves.settled) this.link(noticeId, payment.flowIds, false);
    this.opened += moves.opened.length;
    return moves;
  }
  /** "n1 by f1 and f2", for every notice that is paid. */
  paid(): string[] {
    return [...this.notices.values()]
      .filter(({ state }) => state === 'Reconciled')
      .map(({ id }) => `${id} by ${this.paymentOf(id).join(' and ')}`)
      .sort();
  }
  paymentOf(noticeId: string): string[] {
    return [...this.flows.values()]
      .filter(({ answers }) => answers === noticeId)
      .map(({ id }) => id)
      .sort();
  }

  private record() {
    return {
      notices: [...this.notices.values()].map((notice) => ({ ...notice })),
      flows: [...this.flows.values()].map((flow) => ({ ...flow })),
    };
  }
  private notice(id: string): NoticeOnRecord {
    const notice = this.notices.get(id);
    if (notice === undefined) throw new Error(`no notice ${id}`);
    return notice;
  }
  private link(noticeId: string, flowIds: readonly string[], said: boolean): void {
    const notice = this.notice(noticeId);
    if (!maySettle(notice.state)) throw new Error(`${noticeId} is ${notice.state}`);
    this.notices.set(noticeId, { ...notice, state: 'Reconciled', said });
    for (const id of flowIds) {
      const flow = this.flows.get(id);
      if (flow?.answers !== null) throw new Error(`${id} is not free`);
      this.flows.set(id, { ...flow, answers: noticeId });
    }
  }
  private unlink(noticeId: string, said: boolean): void {
    const notice = this.notice(noticeId);
    if (notice.state !== 'Reconciled') throw new Error(`${noticeId} is ${notice.state}`);
    this.notices.set(noticeId, { ...notice, state: 'Extracted', said });
    for (const flow of this.flows.values())
      if (flow.answers === noticeId) this.flows.set(flow.id, { ...flow, answers: null });
  }
}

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
    // f1 is a day nearer to n2 than f2 is: only once n1 has it is f2 the one answer of n2.
    const notices = [call('n1', '2026-10-01'), call('n2', '2026-10-15')];
    const flows = [paid('f1', '2026-10-02'), paid('f2', '2026-10-27')];
    const not = (id: string) => (answer: Settlement) => answer.noticeId !== id;
    expect(settled(notices, flows, not('n1'))).toEqual([]);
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
  it('an answer that is refused stays open, and still counts beside the others', () => {
    const notices = [call('n1')];
    const not = (id: string) => (answer: Settlement) => !answer.payment.flowIds.includes(id);
    expect(settled(notices, [paid('f1')], not('f1'))).toEqual([]);
    // Another payment settles it when it is clearly the nearer.
    const later = paid('f1', addDays(DUE, 9));
    expect(settled(notices, [later, paid('f2')], not('f1'))).toEqual(['n1 by f2']);
    expect(settled(notices, [paid('f1'), paid('f2', addDays(DUE, 2))], not('f1'))).toEqual([]);
  });
});

describe('two equal calls a month apart', () => {
  const march = call('march', '2025-03-17');
  const april = call('april', '2025-04-17');
  const late = paid('late', '2025-04-06');
  const inApril = paid('in april', '2025-04-17');

  it('a late payment is never taken for the next call, however near it is to its date', () => {
    // Eleven days before the one is due and twenty after the other was: the days alone say April.
    expect(settled([march, april], [late])).toEqual([]);
    expect(settled([march], [late])).toEqual(['march by late']);
    // With April's own on record each has its own.
    expect(settled([march, april], [late, inApril])).toEqual([
      'april by in april',
      'march by late',
    ]);
  });
  it('while the first has no payment, one on the day of the second may be either', () => {
    expect(settled([march, april], [inApril])).toEqual([]);
    // Past the time of the first it can only be the second's.
    const may = call('may', '2025-05-16');
    expect(settled([march, may], [paid('in may', '2025-05-16')])).toEqual(['may by in may']);
  });
  it('one person saying whose the first is settles every call after it', () => {
    const months = ['03-17', '04-17', '05-16', '06-17', '07-17'].map((day) => `2025-${day}`);
    const calls = months.map((due, i) => call(`n${i + 1}`, due));
    // The first was never paid, or its payment was never put on record.
    const flows = months.slice(1).map((day, i) => paid(`f${i + 2}`, day));
    expect(settled(calls, flows)).toEqual([]);
    const without = calls.filter(({ id }) => id !== 'n2');
    expect(settled(without, flows.slice(1))).toEqual(['n3 by f3', 'n4 by f4', 'n5 by f5']);
    // And so does the payment that was missing, once it is on record.
    expect(settled(calls, [...flows, paid('f1', '2025-03-18')])).toHaveLength(5);
  });
  it('a call of another amount is not in the same line', () => {
    const other = call('other', '2025-03-17', '900000.00');
    expect(settled([other, april], [inApril])).toEqual(['april by in april']);
  });
});

describe('a payment that came back', () => {
  const back = (id: string, date: string, more: Partial<PaymentFlow> = {}) =>
    received(id, date, '1800000.00', more.flowType ?? 'recallable');

  it('does not settle its notice, and one made again after it does', () => {
    const flows = [paid('f1'), back('b1', addDays(DUE, 3))];
    expect(settled([call('n1')], flows)).toEqual([]);
    expect(settled([call('n1')], [...flows, paid('f2', addDays(DUE, 5))])).toEqual(['n1 by f2']);
  });
  it('is one that the same amount follows the other way, in the time a payment has', () => {
    const on = (days: number) =>
      settled([call('n1')], [paid('f1'), back('b1', addDays(DUE, days))]);
    expect(on(0)).toEqual([]);
    expect(on(45)).toEqual([]);
    expect(on(46)).toEqual(['n1 by f1']);
    // What came in before it was not its return, nor was another amount or another currency.
    expect(on(-1)).toEqual(['n1 by f1']);
    const other = [received('b1', DUE, '1799999.99'), { ...back('b2', DUE), currency: 'EUR' }];
    expect(settled([call('n1')], [paid('f1'), ...other])).toEqual(['n1 by f1']);
  });
  it('may have come back in several parts of one day', () => {
    const parts = [
      received('b1', addDays(DUE, 2), '1500000.00', 'recallable'),
      received('b2', addDays(DUE, 2), '300000.00'),
    ];
    expect(settled([call('n1')], [paid('f1'), ...parts])).toEqual([]);
  });
  it('is none when what came in has a notice of its own', () => {
    const due = addDays(DUE, 20);
    const distribution = call('n2', due, '1800000.00', { noticeType: 'notice_type.distribution' });
    expect(settled([call('n1'), distribution], [paid('f1'), received('f2', due)])).toEqual([
      'n1 by f1',
      'n2 by f2',
    ]);
    // Received first and called again: both ways round.
    const first = call('n0', addDays(DUE, -20), '1800000.00', {
      noticeType: 'notice_type.distribution',
    });
    expect(settled([first, call('n1')], [received('f0', addDays(DUE, -20)), paid('f1')])).toEqual([
      'n0 by f0',
      'n1 by f1',
    ]);
  });
});

describe('the rule as a whole', () => {
  /** Whole numbers below n, the same ones for the same seed. */
  function random(seed: number): (n: number) => number {
    let state = seed;
    return (n) => {
      state = (state * 1103515245 + 12345) % 2147483648;
      return Math.floor((state / 2147483648) * n);
    };
  }
  /** A made-up position: few amounts and near dates, so that much is unclear. */
  function made(seed: number): { notices: NoticeToAnswer[]; flows: PaymentFlow[] } {
    const upTo = random(seed);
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

  const shuffled = <T>(list: readonly T[], upTo: (n: number) => number): T[] =>
    list
      .map((one): [number, T] => [upTo(1_000_000), one])
      .sort(([a], [b]) => a - b)
      .map(([, one]) => one);

  it('ends the same whatever the order the records come in, also when one is put right later', () => {
    let opened = 0;
    // Each of these is a book of its own, looked at again with every record: a third of them will do.
    for (const seed of SEEDS.slice(0, 130)) {
      const { notices, flows } = made(seed);
      const end = settled(notices, flows);
      for (const turn of [1, 2, 3]) {
        const upTo = random(seed * 31 + turn);
        const records = shuffled([...notices, ...flows], upTo);
        // One flow in three came with another day or amount at first.
        const first = records.map((one) =>
          'dueDate' in one || upTo(3) > 0
            ? one
            : upTo(2) === 0
              ? { ...one, date: addDays(one.date, 1 + upTo(40)) }
              : { ...one, amount: `${one.amount.startsWith('-') ? '-' : ''}100.00` },
        );
        const book = new Book();
        while (first.length > 0) book.take(...first.splice(0, 1 + upTo(3)));
        for (const flow of shuffled(flows, upTo)) book.take(flow);
        expect(book.paid(), `${seed}, ${turn}`).toEqual(end);
        opened += book.opened;
      }
    }
    expect(opened).toBeGreaterThan(100);
  });
  it('never takes back what a person said, and never pays one twice', () => {
    let kept = 0;
    let left = 0;
    for (const seed of SEEDS) {
      const { notices, flows } = made(seed);
      const upTo = random(seed * 17 + 5);
      const book = new Book();
      /** What was on record when a person said that a notice was not paid by it. */
      const not = new Map<string, Set<string>>();
      const named = new Map<string, string[]>();
      for (const one of shuffled([...notices, ...flows], upTo)) {
        book.take(one);
        const open = [...book.notices.values()].filter(({ state }) => maySettle(state));
        const paidNow = [...book.notices.values()].filter(({ state }) => state === 'Reconciled');
        const [toSettle, toOpen] = [open[upTo(open.length)], paidNow[upTo(paidNow.length)]];
        const free = [...book.flows.values()].filter(({ answers }) => answers === null);
        const offered = toSettle && paymentsFor(toSettle, free, RULE)[0];
        if (upTo(4) === 0 && toSettle !== undefined && offered !== undefined) {
          book.settle(toSettle.id, ...offered.flowIds);
          named.set(toSettle.id, offered.flowIds);
          not.delete(toSettle.id);
        } else if (upTo(4) === 0 && toOpen !== undefined) {
          book.reopen(toOpen.id);
          not.set(toOpen.id, new Set(book.flows.keys()));
          named.delete(toOpen.id);
        }
        for (const [id, flowIds] of named) expect(book.paymentOf(id), id).toEqual(flowIds);
        for (const [id, were] of not) {
          const payment = book.paymentOf(id);
          if (payment.length > 0) {
            expect(payment.some((flowId) => !were.has(flowId))).toBe(true);
            not.delete(id);
          }
        }
        for (const notice of book.notices.values())
          if (notice.state === 'Reconciled') {
            const own = [...book.flows.values()].filter(({ answers }) => answers === notice.id);
            expect(paymentOf(notice, own), notice.id).not.toBeNull();
          }
      }
      kept += named.size;
      left += not.size;
    }
    // Both happen often enough for the test to mean something.
    expect(kept).toBeGreaterThan(50);
    expect(left).toBeGreaterThan(20);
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
    expect(paymentsFor(call('n1'), flows, RULE)).toEqual([
      { flowIds: ['near'], date: addDays(DUE, 2), daysFromDue: 2, cameBackOn: null },
      {
        flowIds: ['early'],
        date: addDays(DUE, -10),
        daysFromDue: -10,
        cameBackOn: addDays(DUE, 0),
      },
      { flowIds: ['late'], date: addDays(DUE, 90), daysFromDue: 90, cameBackOn: null },
    ]);
    expect(paymentsFor(call('n1'), [], RULE)).toEqual([]);
  });
  it('say of one that came back when it did, the first day of several', () => {
    const flows = [
      paid('f1'),
      received('b1', addDays(DUE, 12)),
      received('b2', addDays(DUE, 4), '1800000.00', 'recallable'),
      paid('f2', addDays(DUE, 13)),
    ];
    const offered = paymentsFor(call('n1'), flows, RULE);
    expect(offered.map(({ flowIds, cameBackOn }) => [flowIds[0], cameBackOn])).toEqual([
      ['f1', addDays(DUE, 4)],
      ['f2', null],
    ]);
  });
  it('are the five nearest when a call of one amount comes every quarter', () => {
    const quarters = Array.from({ length: 9 }, (_, i) => paid(`q${i}`, addDays(DUE, 91 * i)));
    expect(paymentsFor(call('n1'), quarters, RULE).map(({ flowIds }) => flowIds[0])).toEqual([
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

describe('money on record in another amount', () => {
  const beside = (notice: NoticeToAnswer, ...flows: PaymentFlow[]): string[] =>
    otherAmountsFor(notice, flows, RULE).map(
      ({ flowIds, daysFromDue, difference }) =>
        `${flowIds.join(' and ')} at ${daysFromDue}: ${difference}`,
    );

  it('is what went the way of the notice in its time, with what it is short or over', () => {
    expect(beside(call('n'), paid('short', '2026-12-16', '1799975.00'))).toEqual([
      'short at 1: -25.00',
    ]);
    expect(beside(call('n'), paid('over', DUE, '1800000.01'))).toEqual(['over at 0: 0.01']);
    const distribution = call('n', DUE, '1800000.00', { noticeType: 'notice_type.distribution' });
    expect(beside(distribution, received('part', DUE, '600000.00'))).toEqual([
      'part at 0: -1200000.00',
    ]);
  });

  it('is of each day what comes nearest to the amount, a call with its fees among it', () => {
    const day = [
      paid('call', DUE, '1500000.00'),
      paid('fee', DUE, '299975.00', { flowType: 'flow_type.fee' }),
      paid('other', DUE, '12000.00', { flowType: 'flow_type.expense' }),
    ];
    const before = paid('before', '2026-12-10', '1700000.00');
    expect(beside(call('n'), before, ...day)).toEqual([
      'call and fee at 0: -25.00',
      'before at -5: -100000.00',
    ]);
  });

  it('of a distribution counts one that can be called again as well', () => {
    const notice = (type: string): NoticeToAnswer =>
      call('n', DUE, '1800000.00', { noticeType: `notice_type.${type}` });
    const short = (type: string): PaymentFlow => received('short', DUE, '1799975.00', type);
    for (const kind of ['distribution', 'equalization'])
      for (const type of ['distribution', 'recallable'])
        expect(beside(notice(kind), short(type))).toEqual(['short at 0: -25.00']);
    expect(beside(notice('distribution'), short('interest'))).toEqual([]);
  });

  it('leaves out what cannot be a payment of the notice, and a day that has its whole amount', () => {
    const other = '1799975.00';
    expect(
      beside(
        call('n'),
        paid('early', '2026-11-30', other),
        paid('late', addDays(DUE, 46), other),
        paid('euros', DUE, other, { currency: 'EUR' }),
        received('in', DUE, other),
        // A fee by itself pays no call.
        paid('fee', '2026-12-14', other, { flowType: 'flow_type.fee' }),
        paid('nothing', DUE, '0.00'),
      ),
    ).toEqual([]);
    const fees = paid('fees', DUE, '25.00', { flowType: 'flow_type.expense' });
    expect(beside(call('n'), paid('call', DUE, other), fees)).toEqual([]);
  });

  it('is said of the five days that come nearest', () => {
    const days = Array.from({ length: 8 }, (_, i) =>
      paid(`f${i}`, addDays(DUE, i), `${1000000 + i * 1000}.00`),
    );
    expect(otherAmountsFor(call('n'), days, RULE).map(({ flowIds }) => flowIds[0])).toEqual([
      'f7',
      'f6',
      'f5',
      'f4',
      'f3',
    ]);
    // Of two as near the earlier is first, whichever was read first.
    const [under, over] = [
      paid('under', addDays(DUE, 3), '1799000.00'),
      paid('over', addDays(DUE, 1), '1801000.00'),
    ];
    for (const flows of [
      [under, over],
      [over, under],
    ])
      expect(beside(call('n'), ...flows)).toEqual(['over at 1: 1000.00', 'under at 3: -1000.00']);
  });
});

describe('what a change of the record does', () => {
  const march = call('march', '2025-03-17');
  const april = call('april', '2025-04-17');
  const inMarch = paid('in march', '2025-03-18');
  const inApril = paid('in april', '2025-04-17');
  const ways = <T>(list: readonly T[]): T[][] =>
    list.length === 0
      ? [[]]
      : list.flatMap((one) => ways(list.filter((x) => x !== one)).map((rest) => [one, ...rest]));
  const after = (records: readonly (NoticeToAnswer | PaymentFlow)[]): string[] => {
    const book = new Book();
    for (const one of records) book.take(one);
    return book.paid();
  };

  it('two equal calls and their payments end the same in every order they come in', () => {
    const orders = ways([march, april, inMarch, inApril]);
    expect(orders).toHaveLength(24);
    for (const order of orders)
      expect(after(order), order.map(({ id }) => id).join(', ')).toEqual([
        'april by in april',
        'march by in march',
      ]);
  });
  it('a payment that was the only one a notice could have is let go when it may be the next one’s', () => {
    const book = new Book();
    book.take(march, inApril);
    expect(book.paid()).toEqual(['march by in april']);
    // April's notice comes: the payment of its very day was never clearly March's.
    expect(book.take(april)).toEqual({
      opened: [{ noticeId: 'march', corrected: false }],
      settled: [],
    });
    // The payment of March was on another sheet, and settles both.
    book.take(inMarch);
    expect(book.paid()).toEqual(['april by in april', 'march by in march']);
    for (const order of ways([march, april, inApril])) expect(after(order)).toEqual([]);
  });
  it('a change that says nothing new of a payment leaves every notice as it is', () => {
    const book = new Book();
    book.take(march, april, inMarch, inApril);
    const nothing = { opened: [], settled: [] };
    expect(book.take(inMarch)).toEqual(nothing);
    expect(book.change(() => undefined)).toEqual(nothing);
    // Nor does a flow of another amount, or a notice of one.
    expect(book.take(paid('x', '2025-03-18', '5.00'), call('y', '2025-03-17', '6.00'))).toEqual(
      nothing,
    );
  });

  describe('a payment that is corrected', () => {
    const corrected = (more: Partial<PaymentFlow>, place?: string) => {
      const book = new Book();
      book.take(call('n1'), paid('f1'));
      expect(book.paid()).toEqual(['n1 by f1']);
      const moves = book.change(() => book.put({ ...paid('f1'), ...more }, place));
      return { ...moves, paid: book.paid() };
    };
    const opened = [{ noticeId: 'n1', corrected: true }];

    it('keeps its notice as long as it is the whole amount, the same way, in time', () => {
      for (const more of [{ date: addDays(DUE, 45) }, { flowType: 'flow_type.expense' }])
        expect(corrected(more)).toEqual({ opened: [], settled: [], paid: ['n1 by f1'] });
      const not: Record<string, Partial<PaymentFlow>> = {
        'a cent off': { amount: '-1800000.01' },
        'the other way': { amount: '1800000.00', flowType: 'flow_type.distribution' },
        'in another currency': { currency: 'EUR' },
        'too late': { date: addDays(DUE, 46) },
        'before the notice': { date: addDays(DUE, -15) },
      };
      for (const [why, more] of Object.entries(not))
        expect(corrected(more), why).toEqual({ opened, settled: [], paid: [] });
      expect(corrected({}, 'elsewhere')).toEqual({ opened, settled: [], paid: [] });
    });
    it('of several flows, needs them all on one day', () => {
      const book = new Book();
      const parts = [paid('f1', DUE, '1000000.00'), paid('f2', DUE, '800000.00')];
      book.take(call('n1'), ...parts);
      expect(book.paid()).toEqual(['n1 by f1 and f2']);
      expect(book.take(paid('f2', addDays(DUE, 1), '800000.00')).opened).toEqual(opened);
      expect(book.take(paid('f2', DUE, '800000.00')).settled).toHaveLength(1);
      // Taken out of the record: the other part alone is not the amount.
      expect(book.change(() => book.flows.delete('f2')).opened).toEqual(opened);
      expect(book.paid()).toEqual([]);
    });
    it('settles the notice it is right for now, at another position as well', () => {
      const book = new Book();
      book.change(() => {
        book.put(call('n1'));
        book.put(call('n2'), 'elsewhere');
        book.put(paid('f1'));
      });
      expect(book.paid()).toEqual(['n1 by f1']);
      const moves = book.change(() => book.put(paid('f1'), 'elsewhere'));
      expect(moves.opened).toEqual(opened);
      expect(book.paid()).toEqual(['n2 by f1']);
    });
  });

  describe('what a person said', () => {
    it('stands when what comes later would leave it open', () => {
      const book = new Book();
      book.take(march, april, inApril);
      expect(book.paid()).toEqual([]);
      book.settle('march', 'in april');
      book.take(call('beside', '2025-04-18'), paid('f2', '2025-04-19'));
      expect(book.paid()).toContain('march by in april');
      // And it settles what was waiting for it.
      const other = new Book();
      other.take(march, april, inApril);
      expect(other.settle('april', 'in april')).toEqual({ opened: [], settled: [] });
      expect(other.paid()).toEqual(['april by in april']);
      other.take(inMarch);
      expect(other.paid()).toEqual(['april by in april', 'march by in march']);
    });
    it('that it was not its payment is not taken back, whatever is settled beside it', () => {
      const book = new Book();
      book.take(call('n1'), paid('f1'));
      book.reopen('n1');
      expect(book.paid()).toEqual([]);
      // Another notice makes it unclear for a while, and is paid: what was said is still said.
      book.take(call('n2', addDays(DUE, 2)));
      book.take(paid('f2', addDays(DUE, 30)));
      book.settle('n2', 'f2');
      expect(book.paid()).toEqual(['n2 by f2']);
      // It is the rule's to settle again once a payment comes that was not there.
      book.take(paid('f3', addDays(DUE, -9)), paid('f4', addDays(DUE, 40)));
      expect(book.paid()).toEqual(['n2 by f2']);
      expect(book.notices.get('n1')?.said).toBe(true);
    });
    it('that it was not its payment holds until a payment comes that is', () => {
      const book = new Book();
      book.take(call('n1'), paid('f1', addDays(DUE, 20)));
      book.reopen('n1');
      expect(book.take(paid('f2', addDays(DUE, 1))).settled).toHaveLength(1);
      expect(book.paid()).toEqual(['n1 by f2']);
      expect(book.notices.get('n1')?.said).toBe(false);
      // Or the one that was not is corrected, which says something new of it.
      const other = new Book();
      other.take(call('n1'), paid('f1', addDays(DUE, 20)));
      other.reopen('n1');
      other.take(paid('f1', addDays(DUE, 2)));
      expect(other.paid()).toEqual(['n1 by f1']);
    });
    it('is over when the payment they named is corrected and is none any more', () => {
      const book = new Book();
      // A late one, which only a person can name.
      book.take(call('n1'), paid('f1', addDays(DUE, 90)));
      book.settle('n1', 'f1');
      // It stays late when it is corrected: that changes nothing.
      expect(book.take(paid('f1', addDays(DUE, 60))).opened).toEqual([]);
      expect(book.take(paid('f1', addDays(DUE, 60), '1.00')).opened).toEqual([
        { noticeId: 'n1', corrected: true },
      ]);
      book.take(paid('f2'));
      expect(book.paid()).toEqual(['n1 by f2']);
    });
  });

  it('a notice settled before there was a rule keeps the payment it has', () => {
    const book = new Book();
    // Settled by a payment that the rule finds too late, and nobody is on record as having said so.
    book.notices.set('n1', { ...call('n1'), state: 'Reconciled', place: 'here', said: false });
    book.flows.set('f1', { ...paid('f1', addDays(DUE, 80)), answers: 'n1', place: 'here' });
    // One that has no payment on record at all.
    book.notices.set('n2', { ...call('n2'), state: 'Reconciled', place: 'here', said: false });
    expect(book.take(call('n3', addDays(DUE, 80)), paid('f3', addDays(DUE, 80)))).toEqual({
      opened: [],
      settled: [expect.objectContaining({ noticeId: 'n3' })],
    });
    expect(book.paid()).toEqual(['n1 by f1', 'n2 by ', 'n3 by f3']);
  });
  it('a notice and a payment on record from before there was a rule are settled at the next change', () => {
    const book = new Book();
    book.put(call('n1'));
    book.put(paid('f1'));
    book.take(paid('of another call', DUE, '7.00'));
    expect(book.paid()).toEqual(['n1 by f1']);
  });
});
