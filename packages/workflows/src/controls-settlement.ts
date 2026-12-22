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
 * Which answer counts: the one nearest to the due date, when it is nearer by at least `clearDays`
 * days than every other answer to the notice, and than every other notice that one of its flows
 * could answer. Otherwise nothing is settled and a person says which it is. What is settled is
 * taken out and the rest is looked at again, until nothing is clear any more.
 *
 * Two clear answers never want the same notice or the same flow (each would have to be nearer than
 * the other), so the order the records are read in changes nothing.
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

/** Dated from the day of the notice to the set number of days after its due date. */
const inTime = (notice: NoticeToAnswer, date: string, rule: SettlementRule): boolean =>
  date >= notice.issueDate && date <= addDays(notice.dueDate, rule.daysAfterDue);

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

/** What the payments hold for one notice: those of its whole amount, the way its type goes. */
function ofTheAmount(
  notice: NoticeToAnswer,
  payments: ReadonlyMap<string, readonly Together[]>,
): NoticePayment[] {
  const kind = FLOW_OF_NOTICE[notice.noticeType];
  if (kind === undefined) return [];
  const key = moneyKey(notice.currency, D(notice.amount).times(kind.sign));
  return (payments.get(key) ?? []).map((together) => asPaymentOf(notice, together));
}

const awayOf = (payment: NoticePayment): number => Math.abs(payment.daysFromDue);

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
): NoticePayment[] {
  return ofTheAmount(notice, paymentsByMoney(flows))
    .filter(({ date }) => date >= notice.issueDate)
    .sort(
      (a, b) =>
        awayOf(a) - awayOf(b) ||
        byText(a.date, b.date) ||
        byText(a.flowIds.join(' '), b.flowIds.join(' ')),
    )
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
 * Whether a settled notice still has its payment once a flow of it was corrected. The time it was
 * due in is asked only when the payment was in it before: a person may have named a late one.
 */
export function stillAnswers(
  notice: NoticeToAnswer,
  flows: readonly PaymentFlow[],
  dateBefore: string,
  rule: SettlementRule,
): boolean {
  const payment = paymentOf(notice, flows);
  if (payment === null) return false;
  return inTime(notice, payment.date, rule) || !inTime(notice, dateBefore, rule);
}

/* ---- Which answer counts ---- */

interface Claim extends Settlement {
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
 * The notices whose answer is clear as the records stand. A notice whose ticket is approved is
 * not settled here, and still counts as what a payment may be for.
 */
export function clearAnswers(
  notices: readonly NoticeToAnswer[],
  flows: readonly PaymentFlow[],
  rule: SettlementRule,
): Settlement[] {
  // A tie is never clear, whatever the setting says.
  const margin = Math.max(1, rule.clearDays);
  const payments = paymentsByMoney(flows);
  const ofNotice = new Map<NoticeToAnswer, Claim[]>();
  const onFlow = new Map<string, Claim[]>();
  for (const notice of notices) {
    const claims = ofTheAmount(notice, payments)
      .filter(({ date }) => inTime(notice, date, rule))
      .map((payment) => ({ noticeId: notice.id, payment, away: awayOf(payment) }));
    ofNotice.set(notice, claims);
    for (const claim of claims) for (const id of claim.payment.flowIds) addTo(onFlow, id, claim);
  }
  const clear: Settlement[] = [];
  for (const [notice, claims] of ofNotice) {
    const answer = maySettle(notice.state) ? clearOf(claims, margin) : null;
    if (answer === null) continue;
    const { noticeId, payment } = answer;
    if (payment.flowIds.every((id) => clearOf(onFlow.get(id) ?? [], margin) === answer))
      clear.push({ noticeId, payment });
  }
  return clear;
}

const nameOf = ({ noticeId, payment }: Settlement): string =>
  [noticeId, ...payment.flowIds].join(' ');

/**
 * What the rule settles: every clear answer, then those that are clear once these are taken out,
 * and so on. An answer in `left` was clear before the records changed and a person left it open:
 * it stays open, and counts beside the others as any other does.
 */
export function settlementsOf(
  notices: readonly NoticeToAnswer[],
  flows: readonly PaymentFlow[],
  rule: SettlementRule,
  left: readonly Settlement[] = [],
): Settlement[] {
  const leave = new Set(left.map(nameOf));
  const settled: Settlement[] = [];
  let [open, loose] = [notices, flows];
  for (;;) {
    const found = clearAnswers(open, loose, rule).filter((answer) => !leave.has(nameOf(answer)));
    if (found.length === 0) return settled;
    settled.push(...found);
    const done = new Set(found.map(({ noticeId }) => noticeId));
    const used = new Set(found.flatMap(({ payment }) => payment.flowIds));
    open = open.filter(({ id }) => !done.has(id));
    loose = loose.filter(({ id }) => !used.has(id));
  }
}
