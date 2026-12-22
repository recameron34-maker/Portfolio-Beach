import { and, asc, eq, inArray, isNull, ne, notExists, or, sql } from 'drizzle-orm';
import type { SQL } from 'drizzle-orm';
import type { CapitalNoticeRow, NoticePayment } from '@pb/contracts';
import { schema, SYSTEM_USER_ID } from '@pb/db';
import type { Tx } from '@pb/db';
import {
  attempt,
  capitalNoticeMachine,
  clearAnswers,
  maySettle,
  paymentOf,
  paymentsFor,
  settlementsOf,
  stillAnswers,
} from '@pb/workflows';
import type {
  NoticePayment as Payment,
  NoticeToAnswer,
  PaymentFlow,
  Settlement,
  SettlementRule,
} from '@pb/workflows';
import { updateEach } from '../common/batch.js';
import { configInteger } from '../common/definitions.js';
import { workflowProblem } from '../common/problem.js';
import { conflict, lockTickets, ticketImage, writeTicket } from './tickets.js';
import type { LockedTicket } from './tickets.js';

/*
 * A notice settled by its payment, over the database (docs/18 section 3, decision 0041 D14). Which
 * payment answers a notice is the rule of @pb/workflows (controls-settlement.ts); here are the
 * records it reads and what is written once it has answered. A payment that settles a notice names
 * it (mon.cash_flow.source_notice_id), the notice goes to Reconciled, and a ticket that was only
 * drafted is withdrawn. No amount and no date is written, so what reads the flows reads what it
 * read before, and no money is released (SEC-12.2, SEC-12.3).
 *
 * The system takes these steps inside the transaction of the approval or the command that brought
 * the second of the two (book/write-settlements.ts, capital.service.ts), under the lock of the book
 * (book/lock.ts). Each writer below answers what the caller puts in the audit trail, beside where
 * the change came from.
 */

const notice = schema.capitalNotice;
const flow = schema.cashFlow;

const APPROVED = 'record_status.approved';
const SYSTEM = { actorId: SYSTEM_USER_ID, actorRoles: ['service'] };

/** Why a drafted ticket is withdrawn when its notice is settled. */
export const PAID_ELSEWHERE = 'The payment is on record as a cash flow';
/** Why the system opens a notice again. */
export const NO_LONGER_ANSWERS = 'Its payment was corrected and does not answer it any more';

/** What config/definitions.json says of the rule (rule 9). */
export function settlementRuleOf(definitions: { capitalActivity?: unknown }): SettlementRule {
  const capital = (definitions.capitalActivity ?? {}) as Record<string, unknown>;
  return {
    daysAfterDue: configInteger(
      capital.settlementDaysAfterDue,
      'capitalActivity.settlementDaysAfterDue',
    ),
    clearDays: configInteger(capital.settlementClearDays, 'capitalActivity.settlementClearDays'),
  };
}

/* ---- The records the rule reads ---- */

interface Held {
  investmentId: string | null;
  commitmentId: string | null;
}
/** The position a notice or a flow belongs to: its commitment when it names one, else its investment. */
export const placeOf = ({ investmentId, commitmentId }: Held): string =>
  commitmentId ?? investmentId ?? '';

/** The rows of a table at these places, with any `placeOf` puts elsewhere: the reader checks it. */
const near = (table: typeof notice | typeof flow, places: readonly string[]): SQL | undefined =>
  or(inArray(table.commitmentId, [...places]), inArray(table.investmentId, [...places]));

const NOTICE = {
  id: notice.id,
  noticeType: notice.noticeType,
  state: notice.state,
  issueDate: notice.issueDate,
  dueDate: notice.dueDate,
  amount: notice.amount,
  currency: notice.currency,
  investmentId: notice.investmentId,
  commitmentId: notice.commitmentId,
};
const FLOW = {
  id: flow.id,
  date: flow.flowDate,
  flowType: flow.flowType,
  amount: flow.amount,
  currency: flow.currency,
  investmentId: flow.investmentId,
  commitmentId: flow.commitmentId,
};
type NoticeAt = NoticeToAnswer & Held;
type FlowAt = PaymentFlow & Held;

/** The approved flows that answer no notice yet, by the place they belong to. */
async function looseAt(tx: Tx, places: readonly string[]): Promise<Map<string, FlowAt[]>> {
  const at = new Map(places.map((place): [string, FlowAt[]] => [place, []]));
  if (at.size === 0) return at;
  const flows = await tx
    .select(FLOW)
    .from(flow)
    .where(and(near(flow, places), eq(flow.status, APPROVED), isNull(flow.sourceNoticeId)))
    .orderBy(asc(flow.flowType), asc(flow.id));
  for (const one of flows) at.get(placeOf(one))?.push(one);
  return at;
}

/** What is open at one place: the notices without a payment, and the flows that could be one. */
interface OpenAt {
  notices: NoticeAt[];
  flows: FlowAt[];
}

async function openAt(tx: Tx, places: readonly string[]): Promise<OpenAt[]> {
  if (places.length === 0) return [];
  const answered = tx
    .select({ id: flow.id })
    .from(flow)
    .where(and(eq(flow.sourceNoticeId, notice.id), eq(flow.status, APPROVED)));
  const notices = await tx
    .select(NOTICE)
    .from(notice)
    .where(and(near(notice, places), ne(notice.state, 'Reconciled'), notExists(answered)));
  const at = new Map(
    [...(await looseAt(tx, places))].map(([place, flows]): [string, OpenAt] => [
      place,
      { notices: [], flows },
    ]),
  );
  for (const one of notices) at.get(placeOf(one))?.notices.push(one);
  return [...at.values()].filter((open) => open.notices.length > 0 && open.flows.length > 0);
}

/** A payment with its flows, as the notice's page and the audit trail show it. */
function shown(payment: Payment, flows: readonly PaymentFlow[]): NoticePayment {
  const { flowIds, date, daysFromDue } = payment;
  const of = flows.filter(({ id }) => flowIds.includes(id));
  return {
    date,
    daysFromDue,
    cashFlows: of.map(({ id, flowType, amount }) => ({ id, flowType, amount })),
  };
}

/** Whether a notice still waits for the payment that answers it. */
const waits = ({ state, settledAmount }: CapitalNoticeRow): boolean =>
  maySettle(state) && settledAmount === null;

/** The payments on record a person may say this notice was paid by, the nearest first. */
export async function paymentsOnRecord(tx: Tx, of: CapitalNoticeRow): Promise<NoticePayment[]> {
  if (!waits(of)) return [];
  const place = placeOf(of);
  const here = (await looseAt(tx, [place])).get(place) ?? [];
  return paymentsFor(of, here).map((payment) => shown(payment, here));
}

/** Those of these notices whose page offers such a payment, by their ids. */
export async function noticesToConfirm(
  tx: Tx,
  rows: readonly CapitalNoticeRow[],
): Promise<string[]> {
  const waiting = new Map(rows.filter(waits).map((of) => [of.id, of]));
  const flows = await looseAt(tx, [...new Set([...waiting.values()].map(placeOf))]);
  return [...waiting.values()]
    .filter((of) => paymentsFor(of, flows.get(placeOf(of)) ?? []).length > 0)
    .map(({ id }) => id);
}

/**
 * The flows a person names as the payment of a notice. Null when they are not one, and in the same
 * way when one of them is not on record, is not the person's to see, answers another notice or
 * belongs to another position: nothing is said of what stands elsewhere. Null as well when the
 * notice has its payment already: it has one answer.
 */
export async function namedPayment(
  tx: Tx,
  of: NoticeToAnswer & Held,
  cashFlowIds: readonly string[],
): Promise<NoticePayment | null> {
  const ids = [...new Set(cashFlowIds)];
  const flows = await tx
    .select({ ...FLOW, answers: flow.sourceNoticeId })
    .from(flow)
    .where(
      and(eq(flow.status, APPROVED), or(inArray(flow.id, ids), eq(flow.sourceNoticeId, of.id))),
    )
    .orderBy(asc(flow.flowType), asc(flow.id));
  const loose = flows.every((one) => one.answers === null && placeOf(one) === placeOf(of));
  if (!loose || flows.length !== ids.length) return null;
  const payment = paymentOf(of, flows);
  return payment === null ? null : shown(payment, flows);
}

/* ---- The link ---- */

/** The payment names the notice it answers. One that another command took first stops them all. */
export async function linkPayments(
  tx: Tx,
  links: readonly { noticeId: string; payment: NoticePayment }[],
): Promise<void> {
  const items = links.flatMap(({ noticeId, payment }) =>
    payment.cashFlows.map(({ id }) => ({ id, notice_id: noticeId })),
  );
  const linked = await updateEach(
    tx,
    (list) => sql`
      update mon.cash_flow f
         set source_notice_id = x.notice_id
        from jsonb_to_recordset(${list}) as x(id uuid, notice_id uuid)
       where f.id = x.id and f.source_notice_id is null and f.status = ${APPROVED}
      returning f.id`,
    items,
  );
  if (linked !== items.length) throw conflict('cash_flow');
}

/** Every flow that names these notices names them no more; answered by notice, for the trail. */
export async function unlinkPayments(
  tx: Tx,
  noticeIds: readonly string[],
): Promise<Map<string, PaymentFlow[]>> {
  const out = new Map(noticeIds.map((id): [string, PaymentFlow[]] => [id, []]));
  const theirs = inArray(flow.sourceNoticeId, [...noticeIds]);
  const { id, date, flowType, amount, currency } = FLOW;
  const rows = await tx
    .select({ noticeId: flow.sourceNoticeId, one: { id, date, flowType, amount, currency } })
    .from(flow)
    .where(theirs)
    .orderBy(asc(flow.flowDate), asc(flow.id));
  for (const { noticeId, one } of rows) if (noticeId !== null) out.get(noticeId)?.push(one);
  await tx.update(flow).set({ sourceNoticeId: null }).where(theirs);
  return out;
}

/** A ticket that was only drafted has nothing left to pay; any other stays as it is. */
export const withdrawDraft = async (
  tx: Tx,
  ticket: LockedTicket | null,
): Promise<LockedTicket | null> =>
  ticket?.state === 'Drafted'
    ? writeTicket(tx, ticket, { state: 'Withdrawn', withdrawnReason: PAID_ELSEWHERE })
    : ticket;

/* ---- The steps the system takes ---- */

/** A notice the system moved, and what its audit event says of it. */
export interface MovedNotice {
  noticeId: string;
  place: string;
  cashFlowIds: string[];
  details: Record<string, unknown>;
}

/** Each notice from the state it was read in to the next; one that moved meanwhile stops them all. */
async function moveNotices(
  tx: Tx,
  moves: readonly { id: string; before: string; after: string }[],
): Promise<void> {
  const moved = await updateEach(
    tx,
    (list) => sql`
      update mon.capital_notice n
         set state = x.after::mon.capital_notice_state
        from jsonb_to_recordset(${list}) as x(id uuid, before text, after text)
       where n.id = x.id and n.state::text = x.before
      returning n.id`,
    moves,
  );
  if (moved !== moves.length) throw conflict('capital_notice');
}

/** The answers that are clear before anything is written: a person left these open. */
export async function clearNow(
  tx: Tx,
  rule: SettlementRule,
  places: readonly string[],
): Promise<Settlement[]> {
  return (await openAt(tx, places)).flatMap(({ notices, flows }) =>
    clearAnswers(notices, flows, rule),
  );
}

/** Settles every notice at these places whose answer has become clear, those in `left` aside. */
export async function settleClear(
  tx: Tx,
  rule: SettlementRule,
  places: readonly string[],
  left: readonly Settlement[],
): Promise<MovedNotice[]> {
  const found = new Map<string, { place: string; payment: NoticePayment }>();
  for (const { notices, flows } of await openAt(tx, places)) {
    const placed = new Map(notices.map((one) => [one.id, placeOf(one)]));
    for (const { noticeId, payment } of settlementsOf(notices, flows, rule, left))
      found.set(noticeId, { place: placed.get(noticeId) ?? '', payment: shown(payment, flows) });
  }
  if (found.size === 0) return [];
  // Read again under the lock: a notice whose ticket was approved meanwhile goes on with it.
  const locked = await tx
    .select({ id: notice.id, state: notice.state })
    .from(notice)
    .where(inArray(notice.id, [...found.keys()]))
    .orderBy(asc(notice.id))
    .for('update');
  const moves = locked.flatMap(({ id, state }) => {
    const answer = found.get(id);
    const step = attempt(capitalNoticeMachine, state, 'settle', {
      ...SYSTEM,
      record: { paymentOnRecord: true },
    });
    return answer !== undefined && step.ok
      ? [{ ...answer, noticeId: id, before: state, after: step.to }]
      : [];
  });
  const tickets = await lockTickets(
    tx,
    moves.map(({ noticeId }) => noticeId),
  );
  await linkPayments(tx, moves);
  await moveNotices(
    tx,
    moves.map(({ noticeId, before, after }) => ({ id: noticeId, before, after })),
  );
  const settled: MovedNotice[] = [];
  for (const { noticeId, place, payment, before, after } of moves) {
    const ticket = tickets.get(noticeId) ?? null;
    settled.push({
      noticeId,
      place,
      cashFlowIds: payment.cashFlows.map(({ id }) => id),
      details: {
        by: 'system',
        state: { before, after },
        payment,
        ticket: {
          before: ticketImage(ticket),
          after: ticketImage(await withdrawDraft(tx, ticket)),
        },
      },
    });
  }
  return settled;
}

/** A notice that is settled by the flows that name it, and the day they are dated. */
export interface PaidNotice {
  of: NoticeAt;
  date: string;
}

/**
 * Whether the portal funded a notice itself, through its trade ticket. What was funded here stays
 * finished, whatever is said of its cash flow later.
 */
export const FUNDED_HERE = sql<boolean>`(mon.capital_notice.funded_at is not null or exists (
  select 1 from mon.trade_ticket t
   where t.capital_notice_id = mon.capital_notice.id and t.state = 'Funded'))`;

/** Those of these notices that are settled because the flows that name them answer them. */
export async function paidNow(tx: Tx, noticeIds: readonly string[]): Promise<PaidNotice[]> {
  if (noticeIds.length === 0) return [];
  const settled = and(eq(notice.state, 'Reconciled'), sql`not ${FUNDED_HERE}`);
  const notices = await tx
    .select(NOTICE)
    .from(notice)
    .where(and(inArray(notice.id, [...noticeIds]), settled));
  const flows = await flowsNaming(tx, notices);
  return notices.flatMap((of) => {
    const payment = paymentOf(of, flows.get(of.id) ?? []);
    return payment === null ? [] : [{ of, date: payment.date }];
  });
}

/** The approved flows that name each notice; none when one of them belongs to another position. */
async function flowsNaming(
  tx: Tx,
  notices: readonly NoticeAt[],
): Promise<Map<string, PaymentFlow[]>> {
  const out = new Map(notices.map((of): [string, PaymentFlow[]] => [of.id, []]));
  if (notices.length === 0) return out;
  const rows = await tx
    .select({ ...FLOW, answers: flow.sourceNoticeId })
    .from(flow)
    .where(and(inArray(flow.sourceNoticeId, [...out.keys()]), eq(flow.status, APPROVED)));
  const places = new Map(notices.map((of) => [of.id, placeOf(of)]));
  const elsewhere = new Set<string>();
  for (const { answers, ...one } of rows) {
    if (answers === null) continue;
    out.get(answers)?.push(one);
    if (placeOf(one) !== places.get(answers)) elsewhere.add(answers);
  }
  for (const id of elsewhere) out.set(id, []);
  return out;
}

/** Opens the notices again whose payment was corrected and does not answer them any more. */
export async function reopenUnanswered(
  tx: Tx,
  rule: SettlementRule,
  paid: readonly PaidNotice[],
): Promise<MovedNotice[]> {
  const flows = await flowsNaming(
    tx,
    paid.map(({ of }) => of),
  );
  const unanswered = paid.filter(
    ({ of, date }) => !stillAnswers(of, flows.get(of.id) ?? [], date, rule),
  );
  if (unanswered.length === 0) return [];
  const step = attempt(capitalNoticeMachine, 'Reconciled', 'reopen', {
    ...SYSTEM,
    reason: NO_LONGER_ANSWERS,
    record: { fundedHere: false },
  });
  if (!step.ok) throw workflowProblem(step);
  const { to } = step;
  const ids = unanswered.map(({ of }) => of.id);
  const theirs = await unlinkPayments(tx, ids);
  await moveNotices(
    tx,
    ids.map((id) => ({ id, before: 'Reconciled', after: to })),
  );
  return unanswered.map(({ of }) => {
    const cashFlows = theirs.get(of.id) ?? [];
    return {
      noticeId: of.id,
      place: placeOf(of),
      cashFlowIds: cashFlows.map(({ id }) => id),
      details: {
        by: 'system',
        state: { before: 'Reconciled', after: to },
        payment: { cashFlows },
      },
    };
  });
}
