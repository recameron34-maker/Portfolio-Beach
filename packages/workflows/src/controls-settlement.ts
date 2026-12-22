import { D, ZERO, addDays, daysBetween } from '@pb/calc';
import type { DecimalValue } from '@pb/calc';
import { capitalNoticeMachine } from './machines.js';
import type { CapitalNoticeState } from './machines.js';

/*
 * A capital notice is settled by the payment that answers it (docs/18 section 3, decision 0041
 * D14). The API (apps/api/src/capital/settlement.ts) reads the rule over the database and the
 * preview over its session, so the two cannot drift. Plain data in, plain data out.
 *
 * What answers a notice: approved cash flows of the same investment or commitment, which name no
 * notice yet, in the notice's direction and currency, for its whole amount to the cent, dated from
 * the day of the notice to `daysAfterDue` days after its due date. One flow, or the flows of one
 * day together: one of each type (a call and its fees), or everything that moved that way that day.
 *
 * Which answer counts: the one nearest to the due date, when all of this holds.
 * - It is nearer by at least `clearDays` days than every other answer to the notice, and than every
 *   other notice that one of its flows could answer.
 * - It passes no notice over. Of two equal calls a month apart, a payment that comes late for the
 *   first comes near the day of the second, so the days alone would give it to the second.
 * - It did not come back: the same amount the other way, soon after it, may have undone it.
 * Otherwise nothing is settled and a person says which it is. What is settled is taken out and the
 * rest is looked at again, until nothing is clear any more. Two clear answers never want the same
 * notice or the same flow (each would have to be nearer than the other), so the order the records
 * are read in changes nothing.
 *
 * Nor does the order they come in: with every change the rule looks at the whole record of the
 * position again, at what it settled itself as well (`movesAfter`). What a person said stands.
 */

/** The cash flow a notice becomes, signed from the investor's side: money out is negative. */
export interface NoticeFlow {
  flowType: string;
  sign: 1 | -1;
}

/**
 * The cash flow a notice type reconciles into (docs/03, docs/08 section 2), and so its direction.
 * An equalization notice credits the equalizing LPs, booked as a recallable distribution as the
 * synthetic sequence shapes it (docs/14); the call to the new LP it follows is a capital call
 * notice of its own.
 */
export const FLOW_OF_NOTICE: Readonly<Record<string, NoticeFlow>> = {
  'notice_type.capital_call': { flowType: 'flow_type.contribution', sign: -1 },
  'notice_type.distribution': { flowType: 'flow_type.distribution', sign: 1 },
  'notice_type.equalization': { flowType: 'flow_type.recallable', sign: 1 },
  'notice_type.interest_payment': { flowType: 'flow_type.interest', sign: 1 },
  'notice_type.principal_repayment': { flowType: 'flow_type.principal', sign: 1 },
  'notice_type.fee_notice': { flowType: 'flow_type.fee', sign: -1 },
};

/** config/definitions.json capitalActivity: settlementDaysAfterDue and settlementClearDays. */
export interface SettlementRule {
  daysAfterDue: number;
  clearDays: number;
}

export interface NoticeToAnswer {
  id: string;
  noticeType: string;
  state: CapitalNoticeState;
  issueDate: string;
  dueDate: string;
  /** Without a sign: the type says which way the money goes. */
  amount: string;
  currency: string;
}

/** An approved cash flow that is not the answer to a notice yet. */
export interface PaymentFlow {
  id: string;
  date: string;
  flowType: string;
  /** Signed as mon.cash_flow keeps it. */
  amount: string;
  currency: string;
}

/** Flows of one day that make up the whole amount of a notice. */
export interface NoticePayment {
  /** In the order of the ids. */
  flowIds: string[];
  date: string;
  /** Days from the due date to the payment; negative before it. */
  daysFromDue: number;
}

/** A payment a person may choose, with what they should know of it. */
export interface OfferedPayment extends NoticePayment {
  /** The first day the same amount went back the other way, soon after it; null when none did. */
  cameBackOn: string | null;
}

/** Flows of one day that went the way of a notice and do not come to its whole amount. */
export interface OtherAmount extends NoticePayment {
  /** What they come to less the amount of the notice, both without a sign: below zero when short. */
  difference: string;
}

export interface Settlement {
  noticeId: string;
  payment: NoticePayment;
}

const SETTLEABLE: ReadonlySet<CapitalNoticeState> = new Set(
  capitalNoticeMachine.transitions.filter((t) => t.command === 'settle').map((t) => t.from),
);
/** Whether a payment on record may settle a notice that stands here: before its ticket is approved. */
export const maySettle = (state: CapitalNoticeState): boolean => SETTLEABLE.has(state);

/* ---- What answers a notice ---- */

interface Together {
  flowIds: string[];
  date: string;
}

const sumOf = (flows: readonly PaymentFlow[]): DecimalValue =>
  flows.reduce((sum, flow) => sum.plus(D(flow.amount)), ZERO);
/** A currency and a signed amount as one key: 5 and 5.00 are one amount. */
const moneyKey = (currency: string, amount: DecimalValue): string =>
  `${currency} ${amount.toFixed()}`;
const byText = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);
/** Adds one to the list a key has. */
function addTo<T>(lists: Map<string, T[]>, key: string, one: T): void {
  const list = lists.get(key);
  if (list === undefined) lists.set(key, [one]);
  else list.push(one);
}

/** The days a payment of a notice may have: from its own day to the set number after its due date. */
interface Days {
  from: string;
  to: string;
}
const timeOf = (notice: NoticeToAnswer, rule: SettlementRule): Days => ({
  from: notice.issueDate,
  to: addDays(notice.dueDate, rule.daysAfterDue),
});
const isIn = ({ from, to }: Days, date: string): boolean => date >= from && date <= to;

const asPaymentOf = (notice: NoticeToAnswer, { flowIds, date }: Together): NoticePayment => ({
  flowIds: [...flowIds].sort(byText),
  date,
  daysFromDue: daysBetween(notice.dueDate, date),
});

/** The most ways to put the flows of one day together that are tried; past it, all of them or one. */
const MOST_WAYS = 1000;

/** The flows of one day and direction put together: one of each type, or all of them. */
function waysOf(day: readonly PaymentFlow[]): PaymentFlow[][] {
  const types = new Map<string, PaymentFlow[]>();
  for (const flow of day) addTo(types, flow.flowType, flow);
  const count = [...types.values()].reduce((ways, flows) => ways * (flows.length + 1), 1);
  let ways: PaymentFlow[][] = [[]];
  if (count <= MOST_WAYS)
    for (const flows of types.values())
      ways = ways.flatMap((way) => [way, ...flows.map((flow) => [...way, flow])]);
  const several = ways.filter((way) => way.length > 1);
  return several.some((way) => way.length === day.length) ? several : [...several, [...day]];
}

/** Everything the flows could have paid, by currency and signed amount. */
function paymentsByMoney(flows: readonly PaymentFlow[]): Map<string, Together[]> {
  const out = new Map<string, Together[]>();
  const days = new Map<string, PaymentFlow[]>();
  const add = ({ currency, date }: PaymentFlow, together: readonly PaymentFlow[]): void =>
    addTo(out, moneyKey(currency, sumOf(together)), {
      flowIds: together.map(({ id }) => id),
      date,
    });
  for (const flow of flows) {
    const amount = D(flow.amount);
    if (amount.isZero()) continue;
    add(flow, [flow]);
    addTo(days, `${flow.currency} ${flow.date} ${amount.isNegative() ? 'out' : 'in'}`, flow);
  }
  for (const day of days.values()) {
    const [first] = day;
    if (first === undefined || day.length === 1) continue;
    for (const together of waysOf(day)) add(first, together);
  }
  return out;
}

type Payments = ReadonlyMap<string, readonly Together[]>;

/** The amount of a notice as its payment is signed; null for a kind that no cash flow answers. */
function signedAmount({ noticeType, amount }: NoticeToAnswer): DecimalValue | null {
  const kind = FLOW_OF_NOTICE[noticeType];
  return kind === undefined ? null : D(amount).times(kind.sign);
}

/** What the payments hold for one notice: those of its whole amount, the way its type goes. */
function ofTheAmount(notice: NoticeToAnswer, payments: Payments): readonly Together[] {
  const amount = signedAmount(notice);
  return amount === null ? [] : (payments.get(moneyKey(notice.currency, amount)) ?? []);
}

/**
 * The first day the whole amount of a notice went the other way, from the day of a payment on and
 * within the time a payment has. Money that has a notice of its own is out of the payments by then.
 */
function cameBackOn(
  notice: NoticeToAnswer,
  date: string,
  payments: Payments,
  rule: SettlementRule,
): string | null {
  const amount = signedAmount(notice);
  const back = amount && payments.get(moneyKey(notice.currency, amount.negated()));
  if (!back) return null;
  const soon = { from: date, to: addDays(date, rule.daysAfterDue) };
  const days = back.map((payment) => payment.date).filter((day) => isIn(soon, day));
  return days.sort(byText)[0] ?? null;
}

const awayOf = (payment: NoticePayment): number => Math.abs(payment.daysFromDue);
/** The flows of a payment as one text: what tells it from every other. */
const flowsOf = (payment: NoticePayment): string => payment.flowIds.join(' ');

/** The most payments a person is offered for one notice. */
const MOST_OFFERED = 5;

/**
 * The payments a person may choose from: those of the whole amount dated from the day of the
 * notice on, a late one among them, the nearest to the due date first. A call of one amount every
 * quarter has many of them, so the farthest are left out.
 */
export function paymentsFor(
  notice: NoticeToAnswer,
  flows: readonly PaymentFlow[],
  rule: SettlementRule,
): OfferedPayment[] {
  const payments = paymentsByMoney(flows);
  return ofTheAmount(notice, payments)
    .filter(({ date }) => date >= notice.issueDate)
    .map((together) => asPaymentOf(notice, together))
    .sort(
      (a, b) => awayOf(a) - awayOf(b) || byText(a.date, b.date) || byText(flowsOf(a), flowsOf(b)),
    )
    .slice(0, MOST_OFFERED)
    .map((payment) => ({
      ...payment,
      cameBackOn: cameBackOn(notice, payment.date, payments, rule),
    }));
}

/** The kind a cash flow is of: a distribution that can be called again is one as well. */
const kindOf = (flowType: string): string =>
  flowType === 'flow_type.recallable' ? 'flow_type.distribution' : flowType;

/** The nearest to the amount of the notice first, and of two as near the earlier. */
const byDifference = (a: OtherAmount, b: OtherAmount): number =>
  D(a.difference).abs().comparedTo(D(b.difference).abs()) ||
  byText(a.date, b.date) ||
  byText(flowsOf(a), flowsOf(b));

/**
 * The money on record that may be a payment of the notice and is not its whole amount: one short
 * by the bank's fee, or a part of it. It settles nothing as it stands. A person who is told only
 * that no payment is on record would enter the whole amount beside it, and have it paid twice. Of
 * each day in the notice's time it is the flows that come nearest to the amount, one of the
 * notice's own kind among them.
 */
export function otherAmountsFor(
  notice: NoticeToAnswer,
  flows: readonly PaymentFlow[],
  rule: SettlementRule,
): OtherAmount[] {
  const kind = FLOW_OF_NOTICE[notice.noticeType];
  if (kind === undefined) return [];
  const time = timeOf(notice, rule);
  const days = new Map<string, PaymentFlow[]>();
  for (const flow of flows)
    if (
      flow.currency === notice.currency &&
      isIn(time, flow.date) &&
      D(flow.amount).times(kind.sign).greaterThan(ZERO)
    )
      addTo(days, flow.date, flow);
  const nearestOf = ([date, day]: [string, PaymentFlow[]]): OtherAmount[] =>
    [...day.map((flow) => [flow]), ...waysOf(day)]
      .filter((way) => way.some(({ flowType }) => kindOf(flowType) === kindOf(kind.flowType)))
      .map((way) => ({
        ...asPaymentOf(notice, { flowIds: way.map(({ id }) => id), date }),
        difference: sumOf(way).times(kind.sign).minus(D(notice.amount)).toFixed(2),
      }))
      .sort(byDifference)
      .slice(0, 1);
  return [...days]
    .flatMap(nearestOf)
    .filter(({ difference }) => !D(difference).isZero())
    .sort(byDifference)
    .slice(0, MOST_OFFERED);
}

/**
 * The flows a person names as the payment of a notice, when together they are one: of one day, the
 * same way, in its currency, for its whole amount. The date is the person's to judge.
 */
export function paymentOf(
  notice: NoticeToAnswer,
  flows: readonly PaymentFlow[],
): NoticePayment | null {
  const kind = FLOW_OF_NOTICE[notice.noticeType];
  const [first] = flows;
  if (kind === undefined || first === undefined) return null;
  const fits = flows.every(
    ({ amount, date, currency }) =>
      D(amount).times(kind.sign).greaterThan(ZERO) &&
      date === first.date &&
      currency === notice.currency,
  );
  if (!fits || !sumOf(flows).times(kind.sign).equals(D(notice.amount))) return null;
  return asPaymentOf(notice, { flowIds: flows.map(({ id }) => id), date: first.date });
}

/**
 * Whether a payment that was corrected is still in the time of its notice. It is asked only when it
 * was in it before: a person may have named a late one.
 */
function stillInTime(
  notice: NoticeToAnswer,
  { date }: NoticePayment,
  before: NoticePayment,
  rule: SettlementRule,
): boolean {
  const time = timeOf(notice, rule);
  return isIn(time, date) || !isIn(time, before.date);
}

/* ---- Which answer counts ---- */

interface Claim {
  notice: NoticeToAnswer;
  payment: NoticePayment;
  /** The payment as one text, and its days from the due date without a sign. */
  key: string;
  away: number;
}

/** The nearest of the claims, when it is nearer than every other by the margin. */
function clearOf(claims: readonly Claim[], margin: number): Claim | null {
  let first: Claim | null = null;
  let second: Claim | null = null;
  for (const claim of claims)
    if (first === null || claim.away < first.away) [first, second] = [claim, first];
    else if (second === null || claim.away < second.away) second = claim;
  return first === null || (second !== null && second.away - first.away < margin) ? null : first;
}

/**
 * Whose each payment is when notices of one amount are paid in turn: the payments in the order of
 * their days, each to the notice due first that it could answer and that has none yet. A notice
 * whose ticket is approved waits for none of them: its own release books its cash flow.
 */
function inTurn(claims: readonly Claim[]): ReadonlyMap<string, NoticeToAnswer> {
  const turns = new Map<string, NoticeToAnswer>();
  const served = new Set<string>();
  const inOrder = claims
    .filter(({ notice }) => maySettle(notice.state))
    .sort(
      (a, b) =>
        byText(a.payment.date, b.payment.date) ||
        byText(a.notice.dueDate, b.notice.dueDate) ||
        byText(a.notice.id, b.notice.id) ||
        byText(a.key, b.key),
    );
  for (const { notice, key } of inOrder) {
    if (served.has(notice.id) || turns.has(key)) continue;
    served.add(notice.id);
    turns.set(key, notice);
  }
  return turns;
}

/**
 * The notices whose answer is clear as the records stand. A notice whose ticket is approved is
 * not settled here, and still counts as what a payment may be for.
 */
function clearAnswers(
  notices: readonly NoticeToAnswer[],
  flows: readonly PaymentFlow[],
  rule: SettlementRule,
): Settlement[] {
  // A tie is never clear, whatever the setting says.
  const margin = Math.max(1, rule.clearDays);
  const payments = paymentsByMoney(flows);
  const claims = notices.flatMap((notice) => {
    const time = timeOf(notice, rule);
    return ofTheAmount(notice, payments)
      .filter(({ date }) => isIn(time, date) && cameBackOn(notice, date, payments, rule) === null)
      .map((together): Claim => {
        const payment = asPaymentOf(notice, together);
        return { notice, payment, key: flowsOf(payment), away: awayOf(payment) };
      });
  });
  const ofNotice = new Map<string, Claim[]>();
  const onFlow = new Map<string, Claim[]>();
  for (const claim of claims) {
    addTo(ofNotice, claim.notice.id, claim);
    for (const id of claim.payment.flowIds) addTo(onFlow, id, claim);
  }
  const turns = inTurn(claims);
  const clear: Settlement[] = [];
  for (const own of ofNotice.values()) {
    const answer = clearOf(own, margin);
    if (answer === null || !maySettle(answer.notice.state)) continue;
    const { notice, payment, key } = answer;
    if ((turns.get(key) ?? notice).dueDate < notice.dueDate) continue;
    if (payment.flowIds.every((id) => clearOf(onFlow.get(id) ?? [], margin) === answer))
      clear.push({ noticeId: notice.id, payment });
  }
  return clear;
}

/**
 * What the rule settles: every clear answer, then those that are clear once these are taken out,
 * and so on. An answer that `may` refuses stays open, and counts beside the others as any other
 * does.
 */
export function settlementsOf(
  notices: readonly NoticeToAnswer[],
  flows: readonly PaymentFlow[],
  rule: SettlementRule,
  may: (answer: Settlement) => boolean = () => true,
): Settlement[] {
  const settled: Settlement[] = [];
  let [open, loose] = [notices, flows];
  for (;;) {
    const found = clearAnswers(open, loose, rule).filter(may);
    if (found.length === 0) return settled;
    settled.push(...found);
    const done = new Set(found.map(({ noticeId }) => noticeId));
    const used = new Set(found.flatMap(({ payment }) => payment.flowIds));
    open = open.filter(({ id }) => !done.has(id));
    loose = loose.filter(({ id }) => !used.has(id));
  }
}

/* ---- What a change of the record does ---- */

/** A notice as it is kept: open, or Reconciled by the cash flows that name it. */
export interface NoticeOnRecord extends NoticeToAnswer {
  /** The investment or the commitment it belongs to. */
  place: string;
  /** A person was the last to say whether it is paid. */
  said: boolean;
}

export interface FlowOnRecord extends PaymentFlow {
  place: string;
  /** The notice it is the payment of. */
  answers: string | null;
}

/** Every approved cash flow of some positions, and their notices that the rule may be asked about. */
export interface OnRecord {
  notices: readonly NoticeOnRecord[];
  flows: readonly FlowOnRecord[];
}

export interface OpenedAgain {
  noticeId: string;
  /** Its payment was corrected and does not answer it. If not, whose the payment is is not clear any more. */
  corrected: boolean;
}

/** What is to be done, in this order: a payment is free once its notice is open again. */
export interface Moves {
  opened: OpenedAgain[];
  settled: Settlement[];
}

const isPaid = ({ state }: NoticeToAnswer): boolean => state === 'Reconciled';
const idsOf = (list: readonly { id: string }[]): Set<string> => new Set(list.map(({ id }) => id));

/** The payment each paid notice has: its flows, none of them at another position. Null when they are not one. */
function paymentsHeld({ notices, flows }: OnRecord): Map<string, NoticePayment | null> {
  const paid = new Map(notices.filter(isPaid).map((notice) => [notice.id, notice]));
  const named = new Map<string, FlowOnRecord[]>();
  for (const flow of flows)
    if (flow.answers !== null && paid.get(flow.answers)?.place === flow.place)
      addTo(named, flow.answers, flow);
  return new Map(
    [...paid.values()].map((notice) => [notice.id, paymentOf(notice, named.get(notice.id) ?? [])]),
  );
}

/** What the rule says of each position when everything but what `stands` is still to be settled. */
function answersTo(
  { notices, flows }: OnRecord,
  rule: SettlementRule,
  stands: ReadonlySet<string>,
  may: (answer: Settlement) => boolean,
): Settlement[] {
  const open = notices.filter(({ id }) => !stands.has(id));
  const asked = idsOf(open);
  const at = new Map<string, { notices: NoticeToAnswer[]; flows: PaymentFlow[] }>();
  for (const { place } of open) at.set(place, { notices: [], flows: [] });
  for (const notice of open)
    at.get(notice.place)?.notices.push(isPaid(notice) ? { ...notice, state: 'Extracted' } : notice);
  for (const flow of flows)
    if (flow.answers === null || asked.has(flow.answers)) at.get(flow.place)?.flows.push(flow);
  return [...at.values()].flatMap((here) => settlementsOf(here.notices, here.flows, rule, may));
}

const samePayment = (a: NoticePayment | null | undefined, b: NoticePayment): boolean =>
  a !== null && a !== undefined && flowsOf(a) === flowsOf(b);

/**
 * The notices the rule settled itself, and may open again: nobody said so, and the rule gives the
 * record the same answer. Any other was settled by a person, or before there was a rule.
 */
function settledByRule(record: OnRecord, rule: SettlementRule): Set<string> {
  const held = paymentsHeld(record);
  const said = idsOf(record.notices.filter((notice) => notice.said));
  const stands = new Set(
    [...held].flatMap(([id, has]) => (has === null || said.has(id) ? id : [])),
  );
  const answers = answersTo(record, rule, stands, ({ noticeId }) => !said.has(noticeId));
  return new Set(
    answers
      .filter(({ noticeId, payment }) => samePayment(held.get(noticeId), payment))
      .map(({ noticeId }) => noticeId),
  );
}

/** What the rule reads of a cash flow: one that differs in none of it says nothing new. */
const FACTS = ['place', 'date', 'flowType', 'amount', 'currency'] as const;

/**
 * What the rule makes of a change: of the record as it was and as it is now. It looks at the whole
 * record again, so what is paid at the end does not depend on what came first.
 *
 * - What a person said stands. A notice they settled keeps its payment, and one they opened is
 *   settled by the rule only through a payment that came, or was corrected, with this change.
 * - What the rule settled itself is asked again, and is open when it is not clear any more.
 * - Whoever settled it, a notice whose payment was corrected and does not answer it is open again.
 */
export function movesAfter(before: OnRecord, now: OnRecord, rule: SettlementRule): Moves {
  const [had, has] = [paymentsHeld(before), paymentsHeld(now)];
  const byRule = settledByRule(before, rule);
  const paid = now.notices.filter(isPaid);
  const corrected = idsOf(
    paid.filter((notice) => {
      const [was, is] = [had.get(notice.id) ?? null, has.get(notice.id) ?? null];
      return was !== null && !(is !== null && stillInTime(notice, is, was, rule));
    }),
  );
  const stands = idsOf(paid.filter(({ id }) => !corrected.has(id) && !byRule.has(id)));

  const known = new Map(before.flows.map((flow) => [flow.id, flow]));
  const isNew = idsOf(
    now.flows.filter((flow) => FACTS.some((fact) => known.get(flow.id)?.[fact] !== flow[fact])),
  );
  const said = idsOf(now.notices.filter((notice) => notice.said && !corrected.has(notice.id)));
  const answers = answersTo(
    now,
    rule,
    stands,
    ({ noticeId, payment }) => !said.has(noticeId) || payment.flowIds.some((id) => isNew.has(id)),
  );
  const kept = new Set(
    answers
      .filter(({ noticeId, payment }) => samePayment(has.get(noticeId), payment))
      .map(({ noticeId }) => noticeId),
  );
  return {
    opened: paid
      .filter(({ id }) => !stands.has(id) && !kept.has(id))
      .map(({ id }) => ({ noticeId: id, corrected: corrected.has(id) })),
    settled: answers.filter(({ noticeId }) => !kept.has(noticeId)),
  };
}
