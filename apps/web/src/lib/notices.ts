import type {
  CapitalNoticePage,
  CapitalNoticeRow,
  CapitalNoticeState,
  TradeTicketState,
} from '@pb/contracts';
import { capitalNoticeMachine, isSettled } from '@pb/workflows';
import { privateMode } from '../app/env.js';
import type { Step } from '../components/StepStrip.js';
import type { Tone } from '../components/ui.js';
import { humanizeState, noticeTone } from './states.js';

/*
 * What a page says of a capital notice wherever it shows one (docs/18 section 3): its state in the
 * words of this build, the steps it takes, and what is known of its payment.
 */

export { isSettled };

/*
 * The private portal keeps no bank details and releases no money (decision 0041, D11): a notice
 * there is received, reviewed and paid. The states between are a trade ticket's, and it has none.
 */
const RECEIVED = { word: 'Received', tone: 'watch' } as const;
const REVIEWED = { word: 'Reviewed', tone: 'watch' } as const;
const PAID = { word: 'Paid', tone: 'good' } as const;
const IN_PRIVATE: Readonly<Record<string, StateShown>> = {
  Received: RECEIVED,
  Extracted: RECEIVED,
  Reviewed: REVIEWED,
  TicketDrafted: REVIEWED,
  TicketApproved: REVIEWED,
  Funded: PAID,
  Reconciled: PAID,
};

export interface StateShown {
  word: string;
  tone: Tone;
}

export function noticeState(state: string): StateShown {
  const own = privateMode ? IN_PRIVATE[state] : undefined;
  return own ?? { word: humanizeState(state), tone: noticeTone(state) };
}

/**
 * What every notice still open has in common. The private portal is told of a payment made
 * elsewhere, so there it says what it shows, not that the money has not moved.
 */
export const openWords = (): string =>
  privateMode ? 'not yet shown as paid' : 'not yet reconciled';

/** Settled by the payment on record that answers it, and not through a trade ticket of its own. */
export const settledByPayment = (
  state: CapitalNoticeState,
  ticket: TradeTicketState | null,
): boolean => state === 'Reconciled' && ticket !== 'Funded';

/**
 * The strip of a notice. Its payment settles it from wherever it stood, and which steps it had
 * taken by then is in its history alone: the strip of a notice settled so shows where it began and
 * where it ended, and claims nothing between. One that was funded through its ticket took them all.
 */
export function noticeSteps(state: CapitalNoticeState, ticket: TradeTicketState | null): Step[] {
  const states: readonly CapitalNoticeState[] = settledByPayment(state, ticket)
    ? ['Received', 'Reconciled']
    : privateMode
      ? ['Received', 'Reviewed', 'Reconciled']
      : capitalNoticeMachine.states;
  const words = states.map((s) => noticeState(s).word);
  const at = words.indexOf(noticeState(state).word);
  return states.map((key, i) => ({
    key,
    label: words[i] ?? key,
    status: i < at ? 'done' : i === at ? 'current' : 'upcoming',
  }));
}

/** How many things stand out about a notice before it is paid (docs/18 section 3). */
export const standsOutWords = (count: number): string =>
  count === 1 ? '1 thing stands out' : `${String(count)} things stand out`;

/** What a list says of a notice nobody has reviewed yet and that something stands out about. */
export function checkNote(
  id: string,
  { toCheck }: Pick<CapitalNoticePage, 'toCheck'>,
): string | null {
  const count = toCheck.find((one) => one.id === id)?.count;
  return count === undefined ? null : standsOutWords(count);
}

/** What a list of notices says of the payments on record beside them. */
export type PaymentsBeside = Pick<CapitalNoticePage, 'toConfirm' | 'otherAmounts'>;

export const TO_CONFIRM = 'Payment to confirm';
export const OTHER_AMOUNT = 'Another amount on record';

/**
 * What the portal knows of the payment of an open notice, in the words that stand by its due date.
 * An overdue notice may well have been paid without the portal being told, so what it says is only
 * what it can: that no payment is on record, or that one is and waits for a person to confirm it or
 * to put its amount right.
 */
export function paymentNote(
  notice: Pick<CapitalNoticeRow, 'id' | 'state' | 'daysToDue' | 'settledAmount'>,
  { toConfirm, otherAmounts }: PaymentsBeside,
): string | null {
  if (isSettled(notice.state) || notice.settledAmount !== null) return null;
  if (toConfirm.includes(notice.id)) return TO_CONFIRM;
  if (otherAmounts.includes(notice.id)) return OTHER_AMOUNT;
  return notice.daysToDue < 0 ? 'No payment on record' : null;
}
