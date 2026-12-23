import type {
  CapitalNoticeRow,
  CapitalNoticeState,
  ChangeRequestRow,
  DiligenceTask,
  OpenNextStep,
  ValuationRow,
  ValuationSuggestionRow,
} from '@pb/contracts';
import {
  capitalNoticeMachine,
  dealChangeRequestMachine,
  VALUATION_IN_FLIGHT_STATES,
  valuationMachine,
  valuationSuggestionMachine,
} from '@pb/workflows';
import type { Machine } from '@pb/workflows';
import { privateMode } from '../../app/env.js';
import { formatDate, formatMoneyMIn, labelOf } from '../../lib/format.js';
import { isSettled, paymentNote } from '../../lib/notices.js';
import type { PaymentsBeside } from '../../lib/notices.js';
import { rolesLabel } from '../../lib/states.js';
import { BOOK_ROLES } from '../book/book.js';
import { isStepHere } from '../capital/notices.js';

/*
 * The open work on one position (the workspace's Tasks tab): the records of the built modules
 * that still wait for a step, read from the lists the other tabs already ask for. A valuation
 * version on its way to Locked, a suggested mark not yet decided (decision 0023), a capital notice
 * not yet reconciled, a change request not yet applied or rejected, an open diligence task of the
 * opportunity the position came from, and a next step somebody wrote down after a call or a
 * meeting about either (docs/18 section 27).
 * Who the next step is with comes from the transition tables (docs/18), never from the page.
 */

export type OpenItemKind =
  | 'Valuation'
  | 'Suggested mark'
  | 'Capital notice'
  | 'Change request'
  | 'Diligence task'
  | 'Next step';

const KIND_ORDER: readonly OpenItemKind[] = [
  'Valuation',
  'Suggested mark',
  'Capital notice',
  'Change request',
  'Diligence task',
  'Next step',
];

export interface OpenItem {
  key: string;
  kind: OpenItemKind;
  /** The record in words: what it is and which one. */
  title: string;
  /** The record its link opens: the version, the suggestion, the notice, the request, the task's opportunity, or the note a step came from. */
  recordId: string;
  state: string;
  dueDate: string | null;
  /** Days from the as-of date to the due date, for a notice that is not settled yet and for a next step. */
  daysToDue: number | null;
  /** What is known of the payment of a notice that is overdue, or has one on record to look at. */
  payment: string | null;
  /** Who the step ahead is with: the roles the table names, or the task's owner. Null when nobody is named. */
  nextWith: string | null;
  /** Why the item is the reader's: their role may take the step ahead, or they own the task. */
  yours: 'role' | 'owner' | null;
}

export interface OpenWorkInput {
  valuations: readonly ValuationRow[];
  /** Empty for a role that does not read suggestions: none is asked for. */
  suggestions: readonly ValuationSuggestionRow[];
  notices: readonly CapitalNoticeRow[];
  /** What is on record of their payments. */
  payments: PaymentsBeside;
  requests: readonly ChangeRequestRow[];
  /** The opportunity the position came from; null when it predates the pipeline. */
  opportunityId: string | null;
  diligenceTasks: readonly DiligenceTask[];
  /** Empty for a role that reads no notes: none is asked for. */
  nextSteps: readonly OpenNextStep[];
}

export interface Reader {
  userId: string;
  roles: readonly string[];
}

/** The role of a step no person takes: a job of the platform. */
const SYSTEM_ROLE = 'service';

/**
 * The roles the transition table gives a step ahead from a state: a move to a later state in the
 * machine's own order. A send-back is not a step ahead, and a state at rest has none. `counts`
 * leaves out a command that is no step of the record's own.
 */
function rolesAhead<S extends string, C extends string>(
  machine: Machine<S, C>,
  state: S,
  counts: (command: C) => boolean = () => true,
): string[] {
  const at = machine.states.indexOf(state);
  const roles = machine.transitions
    .filter((t) => t.from === state && counts(t.command) && machine.states.indexOf(t.to) > at)
    .flatMap((t) => t.roles);
  return [...new Set(roles)];
}

/**
 * Who a notice waits for: whoever says whether a payment on record is its own, where one might be;
 * else whoever takes its next step. In the private portal, where no ticket is drafted, a notice
 * that has been reviewed has none left: it is with whoever puts a payment on record.
 */
function noticeRoles(state: CapitalNoticeState, toConfirm: boolean): readonly string[] {
  if (toConfirm) return rolesAhead(capitalNoticeMachine, state, (command) => command === 'settle');
  const own = rolesAhead(capitalNoticeMachine, state, isStepHere);
  return own.length === 0 && privateMode && !isSettled(state) ? BOOK_ROLES.enter : own;
}

function nextStep(roles: readonly string[], reader: Reader): Pick<OpenItem, 'nextWith' | 'yours'> {
  const people = roles.filter((r) => r !== SYSTEM_ROLE);
  if (people.length === 0) return { nextWith: 'The system', yours: null };
  const words = rolesLabel(people);
  return {
    nextWith: words.charAt(0).toUpperCase() + words.slice(1),
    yours: people.some((r) => reader.roles.includes(r)) ? 'role' : null,
  };
}

/** Earliest due date first, and an item with no date after every dated one. */
function byDue(a: OpenItem, b: OpenItem): number {
  if (a.dueDate === b.dueDate) return 0;
  if (a.dueDate === null) return 1;
  if (b.dueDate === null) return -1;
  return a.dueDate.localeCompare(b.dueDate);
}

/**
 * Every open record of the position, the reader's own first, then by due date, then by kind.
 * Whether the reader may in fact take a step is the API's to say (segregation of duties, missing
 * inputs): the list says only that the table gives their role the step.
 */
export function openItems(input: OpenWorkInput, reader: Reader): OpenItem[] {
  const items: OpenItem[] = [];
  for (const v of input.valuations) {
    if (!VALUATION_IN_FLIGHT_STATES.includes(v.state)) continue;
    items.push({
      key: `valuation-${v.id}`,
      kind: 'Valuation',
      title: `Valuation for ${formatDate(v.periodEnd)}, version ${v.version}`,
      recordId: v.id,
      state: v.state,
      dueDate: null,
      daysToDue: null,
      payment: null,
      ...nextStep(rolesAhead(valuationMachine, v.state), reader),
    });
  }
  for (const g of input.suggestions) {
    const roles = rolesAhead(valuationSuggestionMachine, g.state);
    if (roles.length === 0) continue;
    items.push({
      key: `suggestion-${g.id}`,
      kind: 'Suggested mark',
      title: `Suggested mark for ${formatDate(g.periodEnd)}`,
      recordId: g.id,
      state: g.state,
      dueDate: null,
      daysToDue: null,
      payment: null,
      ...nextStep(roles, reader),
    });
  }
  for (const n of input.notices) {
    const roles = noticeRoles(n.state, input.payments.toConfirm.includes(n.id));
    if (roles.length === 0) continue;
    items.push({
      key: `notice-${n.id}`,
      kind: 'Capital notice',
      title: `${labelOf(n.noticeType)} of ${formatMoneyMIn(n.amount, n.currency)}`,
      recordId: n.id,
      state: n.state,
      dueDate: n.dueDate,
      daysToDue: isSettled(n.state) ? null : n.daysToDue,
      payment: paymentNote(n, input.payments),
      ...nextStep(roles, reader),
    });
  }
  for (const r of input.requests) {
    const roles = rolesAhead(dealChangeRequestMachine, r.state);
    if (roles.length === 0) continue;
    items.push({
      key: `request-${r.id}`,
      kind: 'Change request',
      title: `${labelOf(r.changeType)}: ${r.summary}`,
      recordId: r.id,
      state: r.state,
      dueDate: null,
      daysToDue: null,
      payment: null,
      ...nextStep(roles, reader),
    });
  }
  if (input.opportunityId !== null) {
    for (const t of input.diligenceTasks) {
      if (t.status !== 'open') continue;
      items.push({
        key: `task-${t.id}`,
        kind: 'Diligence task',
        title: t.title,
        recordId: input.opportunityId,
        state: t.status,
        dueDate: t.dueDate,
        daysToDue: null,
        payment: null,
        nextWith: t.owner?.name ?? null,
        yours: t.owner?.id === reader.userId ? 'owner' : null,
      });
    }
  }
  for (const step of input.nextSteps) {
    items.push({
      key: `step-${step.id}`,
      kind: 'Next step',
      title: step.title,
      recordId: step.noteId,
      state: step.state,
      dueDate: step.dueDate,
      daysToDue: step.daysToDue,
      payment: null,
      nextWith: step.owner.name,
      yours: step.owner.id === reader.userId ? 'owner' : null,
    });
  }
  return items.sort(
    (a, b) =>
      Number(b.yours !== null) - Number(a.yours !== null) ||
      byDue(a, b) ||
      KIND_ORDER.indexOf(a.kind) - KIND_ORDER.indexOf(b.kind) ||
      a.title.localeCompare(b.title),
  );
}
