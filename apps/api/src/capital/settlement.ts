import { and, asc, eq, inArray, isNull, ne, notExists, or, sql } from 'drizzle-orm';
import type { SQL } from 'drizzle-orm';
import type {
  CapitalNoticeDetail,
  CapitalNoticePage,
  CapitalNoticeRow,
  NoticePayment,
} from '@pb/contracts';
import { schema, SYSTEM_USER_ID } from '@pb/db';
import type { Tx } from '@pb/db';
import {
  attempt,
  capitalNoticeMachine,
  maySettle,
  movesAfter,
  otherAmountsFor,
  paymentOf,
  paymentsFor,
} from '@pb/workflows';
import type {
  NoticePayment as Payment,
  NoticeToAnswer,
  OnRecord,
  OpenedAgain,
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
 * Who said so is kept as well, since the rule does not overrule a person: `funded_by` with no
 * `funded_at` is the person who was the last to say whether a payment on record is the notice's,
 * and empty when the system was.
 *
 * The system takes its steps inside the transaction of the approval or the command that changed the
 * record (book/write-settlements.ts, capital.service.ts), under the lock of the book
 * (book/lock.ts): `recordAt` before the change, `followChange` after it. Each step says what the
 * caller puts in the audit trail, beside where the change came from.
 */

const notice = schema.capitalNotice;
const flow = schema.cashFlow;

const APPROVED = 'record_status.approved';
const SYSTEM = { actorId: SYSTEM_USER_ID, actorRoles: ['service'] };

/** Why a drafted ticket is withdrawn when its notice is settled. */
export const PAID_ELSEWHERE = 'The payment is on record as a cash flow';
/** Why the system opens a notice again. */
export const NO_LONGER_ANSWERS = 'Its payment was corrected and does not answer it any more';
export const NOT_CLEAR_ANY_MORE =
  'With what is on record now, it is not clear that this was its payment';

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

/**
 * Whether the portal funded a notice itself, through its trade ticket. What was funded here stays
 * finished, whatever is said of its cash flow later.
 */
export const FUNDED_HERE = sql<boolean>`(mon.capital_notice.funded_at is not null or exists (
  select 1 from mon.trade_ticket t
   where t.capital_notice_id = mon.capital_notice.id and t.state = 'Funded'))`;

/**
 * What the rule reads of these places: the notices that are open, or were settled by a payment
 * made elsewhere, and every approved flow beside them. An open notice that a flow names has its
 * payment, and is not asked about.
 */
export async function recordAt(tx: Tx, places: readonly string[]): Promise<OnRecord> {
  if (places.length === 0) return { notices: [], flows: [] };
  const answered = tx
    .select({ id: flow.id })
    .from(flow)
    .where(and(eq(flow.sourceNoticeId, notice.id), eq(flow.status, APPROVED)));
  const open = and(ne(notice.state, 'Reconciled'), notExists(answered));
  const settled = and(eq(notice.state, 'Reconciled'), sql`not ${FUNDED_HERE}`);
  const said = sql<boolean>`${notice.fundedBy} is not null`;
  const notices = await tx
    .select({ ...NOTICE, said })
    .from(notice)
    .where(and(near(notice, places), or(open, settled)));
  // Most places have no notice at all, and then none of their flows is read.
  const asked = new Set(notices.map(placeOf).filter((place) => places.includes(place)));
  if (asked.size === 0) return { notices: [], flows: [] };
  const flows = await tx
    .select({ ...FLOW, answers: flow.sourceNoticeId })
    .from(flow)
    .where(and(near(flow, [...asked]), eq(flow.status, APPROVED)));
  const here = <T extends Held>(rows: readonly T[]): (T & { place: string })[] =>
    rows.map((row) => ({ ...row, place: placeOf(row) })).filter(({ place }) => asked.has(place));
  return { notices: here(notices), flows: here(flows) };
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

/** What is on record beside a notice that is not settled: what may have paid it, and what falls short. */
export async function paymentsOnRecord(
  tx: Tx,
  rule: SettlementRule,
  of: CapitalNoticeRow,
): Promise<Pick<CapitalNoticeDetail, 'payments' | 'otherAmounts'>> {
  if (!waits(of)) return { payments: [], otherAmounts: [] };
  const place = placeOf(of);
  const here = (await looseAt(tx, [place])).get(place) ?? [];
  return {
    payments: paymentsFor(of, here, rule).map((payment) => ({
      ...shown(payment, here),
      cameBackOn: payment.cameBackOn,
    })),
    otherAmounts: otherAmountsFor(of, here, rule).map((other) => ({
      ...shown(other, here),
      difference: other.difference,
    })),
  };
}

/** The same of many notices, by their ids: those whose page offers a payment, and those of the rest with another amount. */
export async function noticesWithPayments(
  tx: Tx,
  rule: SettlementRule,
  rows: readonly CapitalNoticeRow[],
): Promise<Pick<CapitalNoticePage, 'toConfirm' | 'otherAmounts'>> {
  const waiting = new Map(rows.filter(waits).map((of) => [of.id, of]));
  const flows = await looseAt(tx, [...new Set([...waiting.values()].map(placeOf))]);
  const [toConfirm, otherAmounts]: [string[], string[]] = [[], []];
  for (const of of waiting.values()) {
    const here = flows.get(placeOf(of)) ?? [];
    if (paymentsFor(of, here, rule).length > 0) toConfirm.push(of.id);
    else if (otherAmountsFor(of, here, rule).length > 0) otherAmounts.push(of.id);
  }
  return { toConfirm, otherAmounts };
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
    .orderBy(asc(flow.flowDate), asc(flow.flowType), asc(flow.id));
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

/** A step the system took on a notice, and what its audit event says of it. */
export interface SystemStep {
  action: 'capital_notice.settle' | 'capital_notice.reopen';
  noticeId: string;
  /** Where the notice belongs, and the flows the step is about: what brought it is found by them. */
  place: string;
  cashFlowIds: string[];
  reason?: string;
  details: Record<string, unknown>;
}

/** What the rule makes of a change at these places, given the record as it was before it. */
export async function followChange(
  tx: Tx,
  rule: SettlementRule,
  places: readonly string[],
  before: OnRecord,
): Promise<SystemStep[]> {
  const now = await recordAt(tx, places);
  const { opened, settled } = movesAfter(before, now, rule);
  const at = new Map(now.notices.map(({ id, place }) => [id, place]));
  // A payment is free for another notice once its own is open again.
  const steps = [...(await openAgain(tx, opened)), ...(await settleBy(tx, settled, now))];
  return steps.map((step) => ({ ...step, place: at.get(step.noticeId) ?? '' }));
}

type Taken = Omit<SystemStep, 'place'>;

/**
 * Each notice from the state it was read in to the next; one that moved meanwhile stops them all.
 * One that is opened again is reviewed anew, so what was said of its review goes with it.
 */
async function moveNotices(
  tx: Tx,
  moves: readonly { id: string; before: string; after: string }[],
): Promise<void> {
  const moved = await updateEach(
    tx,
    (list) => sql`
      update mon.capital_notice n
         set state = x.after::mon.capital_notice_state, funded_by = null,
             reviewed_by = case when n.state = 'Reconciled' then null else n.reviewed_by end,
             reviewed_at = case when n.state = 'Reconciled' then null else n.reviewed_at end,
             review_reason = case when n.state = 'Reconciled' then null else n.review_reason end
        from jsonb_to_recordset(${list}) as x(id uuid, before text, after text)
       where n.id = x.id and n.state::text = x.before
      returning n.id`,
    moves,
  );
  if (moved !== moves.length) throw conflict('capital_notice');
}

/** Opens these notices again; the flows that named them stay on record and name them no more. */
async function openAgain(tx: Tx, opened: readonly OpenedAgain[]): Promise<Taken[]> {
  if (opened.length === 0) return [];
  const theirs = await unlinkPayments(
    tx,
    opened.map(({ noticeId }) => noticeId),
  );
  const steps = opened.map(({ noticeId, corrected }) => {
    const reason = corrected ? NO_LONGER_ANSWERS : NOT_CLEAR_ANY_MORE;
    const step = attempt(capitalNoticeMachine, 'Reconciled', 'reopen', {
      ...SYSTEM,
      reason,
      record: { fundedHere: false },
    });
    if (!step.ok) throw workflowProblem(step);
    return { noticeId, reason, after: step.to, cashFlows: theirs.get(noticeId) ?? [] };
  });
  await moveNotices(
    tx,
    steps.map(({ noticeId, after }) => ({ id: noticeId, before: 'Reconciled', after })),
  );
  return steps.map(({ noticeId, reason, after, cashFlows }) => ({
    action: 'capital_notice.reopen',
    noticeId,
    cashFlowIds: cashFlows.map(({ id }) => id),
    reason,
    details: { by: 'system', state: { before: 'Reconciled', after }, payment: { cashFlows } },
  }));
}

/** Settles these notices, each by its payment. */
async function settleBy(
  tx: Tx,
  settled: readonly Settlement[],
  { flows }: OnRecord,
): Promise<Taken[]> {
  if (settled.length === 0) return [];
  const answers = new Map(settled.map(({ noticeId, payment }) => [noticeId, payment]));
  // Read again under the lock: a notice whose ticket was approved meanwhile goes on with it.
  const locked = await tx
    .select({ id: notice.id, state: notice.state })
    .from(notice)
    .where(inArray(notice.id, [...answers.keys()]))
    .orderBy(asc(notice.id))
    .for('update');
  const moves = locked.flatMap(({ id, state }) => {
    const answer = answers.get(id);
    const step = attempt(capitalNoticeMachine, state, 'settle', {
      ...SYSTEM,
      record: { paymentOnRecord: true },
    });
    return answer !== undefined && step.ok
      ? [{ noticeId: id, payment: shown(answer, flows), before: state, after: step.to }]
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
  const steps: Taken[] = [];
  for (const { noticeId, payment, before, after } of moves) {
    const ticket = tickets.get(noticeId) ?? null;
    const withdrawn = await withdrawDraft(tx, ticket);
    steps.push({
      action: 'capital_notice.settle',
      noticeId,
      cashFlowIds: payment.cashFlows.map(({ id }) => id),
      details: {
        by: 'system',
        state: { before, after },
        payment,
        ticket: { before: ticketImage(ticket), after: ticketImage(withdrawn) },
      },
    });
  }
  return steps;
}
