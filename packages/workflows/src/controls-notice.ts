import {
  D,
  ZERO,
  daysBetween,
  decimalStringOf,
  openOnDate,
  paymentsOnDate,
  toCents,
} from '@pb/calc';
import type { DecimalValue, StatedTotals, TypedCashFlow } from '@pb/calc';
import { businessDaysBetween, isSettled } from './controls-capital.js';
import { FLOW_OF_NOTICE } from './controls-settlement.js';
import type { CapitalNoticeState } from './machines.js';

/*
 * What stands out about a notice before it is paid (docs/18 section 3, decision 0041 D41). A notice
 * is held against our record: what may still be called of the commitment, the notices our other
 * accounts in the fund got for the same call, what is on record for the account near the same day,
 * what it is made up of, and the days the fund's agreement gives. The API asks it before a notice
 * is taken in and on its page (apps/api/src/capital/notice-checks.ts). Plain data in, plain data out.
 *
 * A check says that something fits, that it stands out, or that the record cannot say. It never
 * says that a notice is wrong: a vehicle may pay no fee, or have joined the fund later. So nothing
 * is corrected and nothing is held back by it; whoever reviews the notice says why it is right.
 */

export const NOTICE_CHECK_RULES = [
  'may_be_called',
  'same_share',
  'others_have_theirs',
  'on_record_once',
  'parts_add_up',
  'time_to_pay',
] as const;
export type NoticeCheckRule = (typeof NOTICE_CHECK_RULES)[number];

export const NOTICE_CHECK_ANSWERS = ['fits', 'stands_out', 'not_known'] as const;
export type NoticeCheckAnswer = (typeof NOTICE_CHECK_ANSWERS)[number];

/** A notice as the checks read it. */
export interface NoticeOfAccount {
  id: string;
  noticeType: string;
  issueDate: string;
  dueDate: string;
  /** Without a sign: the type says which way the money goes. */
  amount: string;
  /** Its money has moved, or its payment is on record. */
  isPaid: boolean;
}

/** One of our accounts in a fund, with what is on record of it. */
export interface NoticeAccount {
  /** What a sentence calls it. */
  name: string;
  committed: string;
  /** The day it began, where somebody stated it. */
  began: string | null;
  flows: readonly TypedCashFlow[];
  statements: readonly StatedTotals[];
  notices: readonly NoticeOfAccount[];
}

export interface NoticeToCheck {
  notice: NoticeOfAccount;
  /** The amounts it is split into, where it is. */
  parts: readonly string[];
  /** The account it is for, the notice itself among its own; a position in a deal has no commitment. */
  own: Omit<NoticeAccount, 'committed'> & { committed: string | null };
  /** Our other accounts in the same fund. */
  others: readonly NoticeAccount[];
  /**
   * The business days between a notice and its due date by the agreement of its fund; null while
   * nobody put them on record, and left out where there is no fund to ask.
   */
  agreed?: number | null;
}

/** config/definitions.json capitalActivity, and the tie tolerance of the statements. */
export interface NoticeCheckSettings {
  /** How many days apart the due dates of one call may be. */
  sameCallDays: number;
  /** How far two shares of a commitment may be apart and still be the same: 0.0005 is 0.05%. */
  shareTolerance: string;
  /** What an amount may be off by. */
  tieTolerance: string;
}

/** What another account was asked for, as a share of its own commitment. */
export interface OtherShare {
  name: string;
  share: string;
  dueDate: string;
}

interface Answered<R extends NoticeCheckRule> {
  rule: R;
  answer: NoticeCheckAnswer;
}

export type NoticeCheck =
  | (Answered<'may_be_called'> & {
      /** What may still be called on the due date, before this notice; null when that is not known. */
      left: string | null;
      /** The calls that are not paid yet and make it too much together with this one. */
      beside: NoticeOfAccount[];
      over: string | null;
    })
  | (Answered<'same_share'> & {
      /** Its share of the commitment, as a fraction. */
      share: string;
      /** The other accounts that were asked for the same share. */
      alike: string[];
      /** Those that were asked for another one. */
      apart: OtherShare[];
      /** What it would be at the share most of those have; null where it fits. */
      even: { share: string; amount: string } | null;
    })
  | (Answered<'others_have_theirs'> & {
      /** The accounts without one, or where all have theirs, those. */
      names: string[];
    })
  | (Answered<'on_record_once'> & { twin: NoticeOfAccount | null })
  | (Answered<'parts_add_up'> & {
      sum: string;
      /** The sum less the amount: below zero when they come to less. */
      by: string;
    })
  | (Answered<'time_to_pay'> & { days: number; agreed: number | null });

/** While its money has not moved, a notice is checked. */
export const isToBePaid = (state: CapitalNoticeState): boolean => !isSettled(state);

/** Before anybody has reviewed it. */
export const isToReview = (state: CapitalNoticeState): boolean =>
  state === 'Received' || state === 'Extracted';

/** The checks that somebody has to look at. */
export const whatStandsOut = (checks: readonly NoticeCheck[]): NoticeCheck[] =>
  checks.filter(({ answer }) => answer === 'stands_out');

/** Every check there is something to say about, in the order of NOTICE_CHECK_RULES. */
export function noticeChecks(facts: NoticeToCheck, settings: NoticeCheckSettings): NoticeCheck[] {
  const inOrder: NoticeToCheck = {
    ...facts,
    others: [...facts.others].sort((a, b) => compareText(a.name, b.name)),
  };
  return [mayBeCalled, sameShare, othersHaveTheirs, onRecordOnce, partsAddUp, timeToPay].flatMap(
    (check) => check(inOrder, settings) ?? [],
  );
}

type Check = (facts: NoticeToCheck, settings: NoticeCheckSettings) => NoticeCheck | null;

const compareText = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);
const cents = (amount: DecimalValue): string => toCents(amount).toFixed(2);

type Way = 'called' | 'fee' | 'paid_out';
const WAYS: Readonly<Partial<Record<string, Way>>> = {
  'flow_type.contribution': 'called',
  'flow_type.fee': 'fee',
  'flow_type.distribution': 'paid_out',
};
/** What a notice does with the commitment; the others move money between investors, or pay a loan. */
const wayOf = ({ noticeType }: NoticeOfAccount): Way | null =>
  WAYS[FLOW_OF_NOTICE[noticeType]?.flowType ?? ''] ?? null;

/* ---- What may still be called ---- */

const mayBeCalled: Check = ({ notice, own }, { tieTolerance }) => {
  if (wayOf(notice) !== 'called' || own.committed === null) return null;
  const amount = D(notice.amount);
  // Its own payment may be on record already and wait for somebody to say so.
  const isItsOwn = ({ date, kind, amount: paid }: TypedCashFlow): boolean =>
    kind === 'contribution' && date >= notice.issueDate && D(paid).abs().equals(amount);
  const left = openOnDate(own.committed, {
    flows: own.flows.filter((flow) => !isItsOwn(flow)),
    statements: own.statements,
    asOf: notice.dueDate,
  });
  if (left === null)
    return { rule: 'may_be_called', answer: 'not_known', left: null, beside: [], over: null };
  const open = own.notices
    .filter(
      (one) =>
        one.id !== notice.id &&
        !one.isPaid &&
        wayOf(one) === 'called' &&
        one.dueDate >= notice.issueDate,
    )
    .sort((a, b) => compareText(a.dueDate, b.dueDate) || compareText(a.id, b.id));
  const alone = amount.minus(left);
  const isTooMuch = alone.gt(tieTolerance);
  const over = isTooMuch ? alone : open.reduce((sum, one) => sum.plus(one.amount), alone);
  const standsOut = over.gt(tieTolerance);
  return {
    rule: 'may_be_called',
    answer: standsOut ? 'stands_out' : 'fits',
    left: cents(left),
    beside: standsOut && !isTooMuch ? open : [],
    over: standsOut ? cents(over) : null,
  };
};

/* ---- Our other accounts in the fund ---- */

/** The notice another account got for the same call or payment: the nearest by its due date. */
function ofTheSameCall(
  notice: NoticeOfAccount,
  { notices }: Pick<NoticeAccount, 'notices'>,
  { sameCallDays }: NoticeCheckSettings,
): NoticeOfAccount | null {
  const apart = ({ dueDate }: NoticeOfAccount): number =>
    Math.abs(daysBetween(notice.dueDate, dueDate));
  const [nearest] = notices
    .filter((one) => one.noticeType === notice.noticeType && apart(one) <= sameCallDays)
    .sort(
      (a, b) => apart(a) - apart(b) || compareText(a.dueDate, b.dueDate) || compareText(a.id, b.id),
    );
  return nearest ?? null;
}

const isCommitted = ({ committed }: { committed: string | null }): boolean =>
  committed !== null && D(committed).gt(0);

/**
 * Of accounts that were asked for different shares, the odd one out is what somebody looks at: a
 * notice stands out unless more of the others were asked for its share than for any other one.
 */
const sameShare: Check = (facts, settings) => {
  const { notice, own, others } = facts;
  if (wayOf(notice) === null || own.committed === null || !isCommitted(own)) return null;
  const [amount, committed] = [D(notice.amount), D(own.committed)];
  const share = amount.div(committed);
  const theirs = others.filter(isCommitted).flatMap((account) => {
    const same = ofTheSameCall(notice, account, settings);
    if (same === null) return [];
    return [
      { name: account.name, share: D(same.amount).div(account.committed), dueDate: same.dueDate },
    ];
  });
  if (theirs.length === 0) return null;
  const isNear = (a: DecimalValue, b: DecimalValue): boolean =>
    a.minus(b).abs().lte(settings.shareTolerance);
  const isSame = (one: (typeof theirs)[number]): boolean =>
    isNear(one.share, share) ||
    one.share.times(committed).minus(amount).abs().lte(settings.tieTolerance);
  const alike = theirs.filter(isSame);
  const apart = theirs.filter((one) => !isSame(one));
  const asked = apart.map((one) => ({
    share: one.share,
    count: apart.filter((other) => isNear(other.share, one.share)).length,
  }));
  const most = asked.find(({ count }) => asked.every((one) => one.count <= count));
  const standsOut = most !== undefined && most.count > alike.length;
  return {
    rule: 'same_share',
    answer: standsOut ? 'stands_out' : 'fits',
    share: decimalStringOf(share),
    alike: alike.map(({ name }) => name),
    apart: apart.map((one) => ({ ...one, share: decimalStringOf(one.share) })),
    even: standsOut
      ? { share: decimalStringOf(most.share), amount: cents(most.share.times(committed)) }
      : null,
  };
};

const othersHaveTheirs: Check = (facts, settings) => {
  const { notice, own, others } = facts;
  const way = wayOf(notice);
  if ((way !== 'called' && way !== 'paid_out') || own.committed === null) return null;
  const has = (account: NoticeAccount): boolean =>
    ofTheSameCall(notice, account, settings) !== null ||
    account.flows.some(
      ({ date, kind }) =>
        kind === (way === 'called' ? 'contribution' : 'distribution') &&
        Math.abs(daysBetween(notice.dueDate, date)) <= settings.sameCallDays,
    );
  const expected = others.filter(
    (account) => has(account) || isExpected(account, notice.dueDate, way, settings),
  );
  if (expected.length === 0) return null;
  const without = expected.filter((account) => !has(account));
  return {
    rule: 'others_have_theirs',
    answer: without.length === 0 ? 'fits' : 'stands_out',
    names: (without.length === 0 ? expected : without).map(({ name }) => name),
  };
};

/** Whether an account gets a notice too: there is something left to call, or something it paid in. */
function isExpected(
  { committed, began, flows, statements }: NoticeAccount,
  day: string,
  way: 'called' | 'paid_out',
  { tieTolerance }: NoticeCheckSettings,
): boolean {
  if (began !== null && began > day) return false;
  const record = { flows, statements, asOf: day };
  if (way === 'paid_out') return paymentsOnDate(record).paidIn.gt(0);
  return openOnDate(committed, record)?.gt(tieTolerance) ?? false;
}

/* ---- The notice by itself ---- */

const onRecordOnce: Check = ({ notice, own }, settings) => {
  const twin = ofTheSameCall(
    notice,
    {
      notices: own.notices.filter(
        ({ id, amount }) => id !== notice.id && D(amount).equals(notice.amount),
      ),
    },
    settings,
  );
  return { rule: 'on_record_once', answer: twin === null ? 'fits' : 'stands_out', twin };
};

const partsAddUp: Check = ({ notice, parts }, { tieTolerance }) => {
  if (parts.length === 0) return null;
  const sum = parts.reduce((total, part) => total.plus(part), ZERO);
  const by = sum.minus(notice.amount);
  return {
    rule: 'parts_add_up',
    answer: by.abs().gt(tieTolerance) ? 'stands_out' : 'fits',
    sum: cents(sum),
    by: cents(by),
  };
};

const timeToPay: Check = ({ notice, agreed }) => {
  const way = wayOf(notice);
  if (agreed === undefined || (way !== 'called' && way !== 'fee')) return null;
  const days = businessDaysBetween(notice.issueDate, notice.dueDate);
  return {
    rule: 'time_to_pay',
    answer: agreed === null ? 'not_known' : days < agreed ? 'stands_out' : 'fits',
    days,
    agreed,
  };
};
