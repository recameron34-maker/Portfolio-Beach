import { describe, expect, it } from 'vitest';
import { D } from '@pb/calc';
import type { StatedTotals, TypedCashFlow } from '@pb/calc';
import {
  NOTICE_CHECK_RULES,
  isToBePaid,
  isToReview,
  noticeChecks,
  whatStandsOut,
} from './controls-notice.js';
import type {
  NoticeAccount,
  NoticeCheck,
  NoticeCheckRule,
  NoticeOfAccount,
  NoticeToCheck,
} from './controls-notice.js';
import { capitalNoticeMachine } from './machines.js';

const SETTINGS = { sameCallDays: 10, shareTolerance: '0.0005', tieTolerance: '1' };
const ISSUED = '2026-12-01';
const DUE = '2026-12-15';

const notice = (more: Partial<NoticeOfAccount> = {}): NoticeOfAccount => ({
  id: 'this',
  noticeType: 'notice_type.capital_call',
  issueDate: ISSUED,
  dueDate: DUE,
  amount: '2500000.00',
  isPaid: false,
  ...more,
});
const paid = (date: string, amount: string): TypedCashFlow => ({
  date,
  kind: 'contribution',
  amount: D(amount).negated(),
});
const back = (date: string, amount: string, kind: TypedCashFlow['kind']): TypedCashFlow => ({
  date,
  kind,
  amount: D(amount),
});
const account = (name: string, more: Partial<NoticeAccount> = {}): NoticeAccount => ({
  name,
  committed: '25000000.00',
  began: null,
  flows: [paid('2025-03-01', '10000000')],
  statements: [],
  notices: [],
  ...more,
});
const toCheck = (more: Partial<NoticeToCheck> = {}): NoticeToCheck => ({
  notice: notice(),
  parts: [],
  own: account('Sample Beach I'),
  others: [],
  agreed: null,
  ...more,
});

const check = <R extends NoticeCheckRule>(
  facts: NoticeToCheck,
  rule: R,
): Extract<NoticeCheck, { rule: R }> | undefined =>
  noticeChecks(facts, SETTINGS).find(
    (one): one is Extract<NoticeCheck, { rule: R }> => one.rule === rule,
  );
const answers = (facts: NoticeToCheck): Record<string, string> =>
  Object.fromEntries(noticeChecks(facts, SETTINGS).map(({ rule, answer }) => [rule, answer]));

describe('what may still be called', () => {
  it('fits what is left of the commitment, the whole of it too', () => {
    expect(check(toCheck(), 'may_be_called')).toEqual({
      rule: 'may_be_called',
      answer: 'fits',
      left: '15000000.00',
      beside: [],
      over: null,
    });
    const last = toCheck({ notice: notice({ amount: '15000000.00' }) });
    expect(check(last, 'may_be_called')).toMatchObject({ answer: 'fits' });
  });

  it('stands out where more is asked for, with how much more', () => {
    const more = toCheck({ notice: notice({ amount: '15500000.00' }) });
    expect(check(more, 'may_be_called')).toMatchObject({
      answer: 'stands_out',
      left: '15000000.00',
      over: '500000.00',
      beside: [],
    });
  });

  it('lets what came back and may be called again be called again', () => {
    const own = account('Sample Beach I', {
      flows: [paid('2025-03-01', '24000000'), back('2025-09-01', '2000000', 'recallable')],
    });
    expect(check(toCheck({ own }), 'may_be_called')).toMatchObject({
      answer: 'fits',
      left: '3000000.00',
    });
  });

  it('counts the calls that are not paid yet, and only where they are what makes it too much', () => {
    const open = notice({ id: 'open', amount: '13000000.00', dueDate: '2026-12-20' });
    const own = account('Sample Beach I', { notices: [notice(), open] });
    expect(check(toCheck({ own }), 'may_be_called')).toMatchObject({
      answer: 'stands_out',
      left: '15000000.00',
      over: '500000.00',
      beside: [open],
    });
    const alone = toCheck({ own, notice: notice({ amount: '16000000.00' }) });
    expect(check(alone, 'may_be_called')).toMatchObject({ beside: [], over: '1000000.00' });
  });

  it('leaves out a call that is paid, and one that was due before this one was sent', () => {
    const notices = [
      notice({ id: 'paid', amount: '13000000.00', isPaid: true }),
      notice({ id: 'old', amount: '13000000.00', issueDate: '2025-02-10', dueDate: '2025-03-01' }),
      notice({ id: 'fee', amount: '13000000.00', noticeType: 'notice_type.fee_notice' }),
      notice({ id: 'in', amount: '13000000.00', noticeType: 'notice_type.distribution' }),
    ];
    const own = account('Sample Beach I', { notices });
    expect(check(toCheck({ own }), 'may_be_called')).toMatchObject({ answer: 'fits' });
  });

  it('does not count its own payment against it, where that is on record and not named yet', () => {
    const own = account('Sample Beach I', {
      committed: '12500000.00',
      flows: [paid('2025-03-01', '10000000'), paid('2026-12-14', '2500000')],
    });
    expect(check(toCheck({ own }), 'may_be_called')).toMatchObject({
      answer: 'fits',
      left: '2500000.00',
    });
  });

  it('starts from what a statement says where the payments before it are only totals', () => {
    const statement: StatedTotals = {
      asOf: '2026-09-30',
      source: 'capital_account',
      paidIn: '22000000',
      cost: null,
      distributions: '0',
      recallable: null,
      unfunded: '1500000',
    };
    const own = account('Sample Beach I', { flows: [], statements: [statement] });
    expect(check(toCheck({ own }), 'may_be_called')).toMatchObject({
      answer: 'stands_out',
      left: '1500000.00',
      over: '1000000.00',
    });
  });

  it('is asked of a call alone, and of no position in a deal', () => {
    for (const type of ['fee_notice', 'distribution', 'equalization', 'interest_payment'])
      expect(
        check(toCheck({ notice: notice({ noticeType: `notice_type.${type}` }) }), 'may_be_called'),
      ).toBeUndefined();
    const deal = toCheck({ own: { ...account('Sample Beach I'), committed: null } });
    expect(Object.keys(answers(deal))).toEqual(['on_record_once', 'time_to_pay']);
  });
});

describe('the share of the commitment', () => {
  const other = (amount: string, more: Partial<NoticeOfAccount> = {}): NoticeAccount =>
    account('Sample Beach II', {
      committed: '10000000.00',
      flows: [paid('2025-03-01', '4000000')],
      notices: [notice({ id: 'other', amount, ...more })],
    });

  it('fits where our other account in the fund was asked for the same share', () => {
    expect(check(toCheck({ others: [other('1000000.00')] }), 'same_share')).toEqual({
      rule: 'same_share',
      answer: 'fits',
      share: '0.1',
      alike: ['Sample Beach II'],
      apart: [],
      even: null,
    });
  });

  it('stands out where it is another one, with what this one would be at the share of the other', () => {
    expect(check(toCheck({ others: [other('800000.00')] }), 'same_share')).toMatchObject({
      answer: 'stands_out',
      share: '0.1',
      alike: [],
      apart: [{ name: 'Sample Beach II', share: '0.08', dueDate: DUE }],
      even: { amount: '2000000.00' },
    });
  });

  it('is the odd one out that stands out, and not those that were asked for the same', () => {
    const named = (name: string, amount: string): NoticeAccount => ({ ...other(amount), name });
    const [two, three] = [named('Beach II', '900000.00'), named('Beach III', '1000000.00')];
    // Two of the three were asked for 10%: the notice of the third is the one to look at.
    expect(check(toCheck({ others: [three, two] }), 'same_share')).toMatchObject({
      answer: 'fits',
      alike: ['Beach III'],
      apart: [{ name: 'Beach II', share: '0.09' }],
      even: null,
    });
    const odd = toCheck({ notice: notice({ amount: '2250000.00' }) });
    expect(
      check({ ...odd, others: [three, named('Beach IV', '1000000.00')] }, 'same_share'),
    ).toMatchObject({ answer: 'stands_out', alike: [], even: { amount: '2500000.00' } });
    // As many the one way as the other: nobody can say which of them is right.
    expect(
      check({ ...odd, others: [two, three, named('Beach IV', '1000000.00')] }, 'same_share'),
    ).toMatchObject({ answer: 'stands_out', alike: ['Beach II'], even: { amount: '2500000.00' } });
  });

  it('gives the amount at the share most of the others have', () => {
    const others = ['700000.00', '800000.00', '800000.00'].map((amount, at) => ({
      ...other(amount),
      name: `Beach ${String(at + 2)}`,
    }));
    expect(check(toCheck({ others }), 'same_share')).toMatchObject({
      even: { amount: '2000000.00' },
    });
  });

  it('lets a rounded amount pass', () => {
    const others = [
      account('Sample Beach II', {
        committed: '3333333.00',
        notices: [notice({ id: 'other', amount: '333333.30' })],
      }),
      account('Sample Beach III', {
        committed: '7100000.00',
        notices: [notice({ id: 'third', amount: '710001.00' })],
      }),
    ];
    expect(check(toCheck({ others }), 'same_share')).toMatchObject({ answer: 'fits' });
  });

  it('compares with the notice of the same call, the nearest by its due date', () => {
    const two = account('Sample Beach II', {
      committed: '10000000.00',
      notices: [
        notice({ id: 'before', amount: '700000.00', dueDate: '2026-12-08' }),
        notice({ id: 'same', amount: '1000000.00', dueDate: '2026-12-16' }),
      ],
    });
    expect(check(toCheck({ others: [two] }), 'same_share')).toMatchObject({
      answer: 'fits',
      alike: ['Sample Beach II'],
    });
    expect(
      check(toCheck({ notice: notice({ amount: '2000000.00' }), others: [two] }), 'same_share'),
    ).toMatchObject({ apart: [{ share: '0.1', dueDate: '2026-12-16' }] });
    // Another call, two months before, says nothing of this one.
    const before = other('500000.00', { dueDate: '2026-10-15', issueDate: '2026-10-01' });
    expect(check(toCheck({ others: [before] }), 'same_share')).toBeUndefined();
  });

  it('holds a distribution against a distribution, and no notice of an equalization', () => {
    const pays = notice({ noticeType: 'notice_type.distribution' });
    const theirs = other('600000.00', { noticeType: 'notice_type.distribution' });
    expect(check(toCheck({ notice: pays, others: [theirs] }), 'same_share')).toMatchObject({
      answer: 'stands_out',
      even: { amount: '1500000.00' },
    });
    expect(check(toCheck({ notice: pays, others: [other('600000.00')] }), 'same_share')).toBe(
      undefined,
    );
    const evens = notice({ noticeType: 'notice_type.equalization' });
    expect(check(toCheck({ notice: evens, others: [theirs] }), 'same_share')).toBeUndefined();
  });
});

describe('our other accounts in the fund', () => {
  const without = (more: Partial<NoticeAccount> = {}): NoticeAccount =>
    account('Sample Beach II', { committed: '10000000.00', ...more, notices: [] });

  it('stands out where one of them has neither a notice nor a payment of the call', () => {
    expect(
      check(toCheck({ others: [without({ flows: [] })] }), 'others_have_theirs'),
    ).toMatchObject({
      answer: 'stands_out',
      names: ['Sample Beach II'],
    });
  });

  it('fits where each has its notice, or paid it without one', () => {
    const paidIt = without({
      flows: [paid('2025-03-01', '4000000'), paid('2026-12-14', '1000000')],
    });
    const has = {
      ...without(),
      name: 'Sample Beach III',
      notices: [notice({ id: 'third', amount: '1000000.00' })],
    };
    expect(check(toCheck({ others: [paidIt, has] }), 'others_have_theirs')).toEqual({
      rule: 'others_have_theirs',
      answer: 'fits',
      names: ['Sample Beach II', 'Sample Beach III'],
    });
  });

  it('asks after no account that has nothing left to call, or that began later', () => {
    const full = without({ flows: [paid('2025-03-01', '10000000')] });
    const later = without({ flows: [], began: '2027-01-10' });
    expect(check(toCheck({ others: [full, later] }), 'others_have_theirs')).toBeUndefined();
  });

  it('asks after a distribution of those alone that paid something in', () => {
    const pays = notice({ noticeType: 'notice_type.distribution' });
    const fresh = without({ flows: [] });
    const held = { ...without({ flows: [paid('2025-03-01', '10000000')] }), name: 'Sample Reef' };
    expect(
      check(toCheck({ notice: pays, others: [fresh, held] }), 'others_have_theirs'),
    ).toMatchObject({ answer: 'stands_out', names: ['Sample Reef'] });
  });
});

describe('the same money twice', () => {
  const twin = (more: Partial<NoticeOfAccount>): NoticeToCheck =>
    toCheck({
      own: account('Sample Beach I', { notices: [notice(), notice({ id: 'twin', ...more })] }),
    });

  it('stands out where another notice of the account asks for the same amount near the same day', () => {
    expect(check(twin({ dueDate: '2026-12-18', isPaid: true }), 'on_record_once')).toMatchObject({
      answer: 'stands_out',
      twin: { id: 'twin', isPaid: true },
    });
  });

  it('fits for the fee of the next month, another amount, and money that goes the other way', () => {
    for (const more of [
      { dueDate: '2027-01-15', issueDate: '2027-01-02' },
      { amount: '2500000.01' },
      { noticeType: 'notice_type.distribution' },
    ])
      expect(check(twin(more), 'on_record_once')).toEqual({
        rule: 'on_record_once',
        answer: 'fits',
        twin: null,
      });
  });
});

describe('what it is made up of', () => {
  it('adds up, or says by how much not; one without parts is not asked', () => {
    expect(check(toCheck(), 'parts_add_up')).toBeUndefined();
    const parts = ['2300000.00', '150000.00', '50000.00'];
    expect(check(toCheck({ parts }), 'parts_add_up')).toMatchObject({ answer: 'fits' });
    expect(check(toCheck({ parts: parts.slice(0, 2) }), 'parts_add_up')).toEqual({
      rule: 'parts_add_up',
      answer: 'stands_out',
      sum: '2450000.00',
      by: '-50000.00',
    });
    expect(check(toCheck({ parts: [...parts, '25000.00'] }), 'parts_add_up')).toMatchObject({
      by: '25000.00',
    });
  });
});

describe('the time to pay', () => {
  it('counts the business days, and holds them against the agreement', () => {
    expect(check(toCheck({ agreed: 10 }), 'time_to_pay')).toEqual({
      rule: 'time_to_pay',
      answer: 'fits',
      days: 10,
      agreed: 10,
    });
    const hurried = toCheck({ agreed: 10, notice: notice({ dueDate: '2026-12-11' }) });
    expect(check(hurried, 'time_to_pay')).toMatchObject({ answer: 'stands_out', days: 8 });
  });

  it('says that it is not known, where the fund is and its agreement is not on record', () => {
    expect(check(toCheck(), 'time_to_pay')).toMatchObject({ answer: 'not_known', agreed: null });
  });

  it('is asked of money that we owe, and of nothing that has no fund', () => {
    const { agreed: _agreed, ...bare } = toCheck();
    expect(check(bare, 'time_to_pay')).toBeUndefined();
    const pays = toCheck({
      agreed: 10,
      notice: notice({ noticeType: 'notice_type.distribution' }),
    });
    expect(check(pays, 'time_to_pay')).toBeUndefined();
    const fee = toCheck({ agreed: 10, notice: notice({ noticeType: 'notice_type.fee_notice' }) });
    expect(check(fee, 'time_to_pay')).toMatchObject({ answer: 'fits' });
  });
});

describe('the checks together', () => {
  it('answers them in one order, each once', () => {
    const facts = toCheck({
      parts: ['2500000.00'],
      agreed: 10,
      others: [
        account('Sample Beach II', { notices: [notice({ id: 'other' })] }),
        account('Sample Beach III', { flows: [] }),
      ],
    });
    const rules = noticeChecks(facts, SETTINGS).map(({ rule }) => rule);
    expect(rules).toEqual([...NOTICE_CHECK_RULES]);
    expect(whatStandsOut(noticeChecks(facts, SETTINGS)).map(({ rule }) => rule)).toEqual([
      'others_have_theirs',
    ]);
  });

  it('is of a notice whose money has not moved', () => {
    expect(capitalNoticeMachine.states.filter(isToBePaid)).toEqual([
      'Received',
      'Extracted',
      'Reviewed',
      'TicketDrafted',
      'TicketApproved',
    ]);
  });

  it('waits for its review until somebody takes that step', () => {
    for (const state of capitalNoticeMachine.states)
      expect(isToReview(state), state).toBe(
        capitalNoticeMachine.transitions.some(
          ({ from, command }) =>
            command === 'review' &&
            (from === state ||
              capitalNoticeMachine.transitions.some(
                (step) => step.command === 'extract' && step.from === state && step.to === from,
              )),
        ),
      );
  });

  it('answers the same whatever order the accounts and the notices come in', () => {
    const others = ['II', 'III', 'IV'].map((name, at) =>
      account(`Sample Beach ${name}`, {
        committed: `${at + 1}0000000.00`,
        notices: at === 2 ? [] : [notice({ id: name, amount: `${at + 1}100000.00` })],
        flows: [],
      }),
    );
    const own = account('Sample Beach I', {
      notices: [notice(), notice({ id: 'a', isPaid: true }), notice({ id: 'b' })],
    });
    const forward = noticeChecks(toCheck({ own, others }), SETTINGS);
    const turned = noticeChecks(
      toCheck({
        own: { ...own, notices: [...own.notices].reverse() },
        others: [...others].reverse(),
      }),
      SETTINGS,
    );
    expect(turned).toEqual(forward);
  });
});
