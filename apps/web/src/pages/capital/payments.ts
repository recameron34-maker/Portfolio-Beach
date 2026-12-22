import type { CapitalNoticeCommand, CapitalNoticeDetail, NoticePayment } from '@pb/contracts';
import { D } from '@pb/calc';
import { FLOW_OF_NOTICE } from '@pb/workflows';
import { formatDate, joinList, labelOf, plural } from '../../lib/format.js';
import { commandLabel } from '../../lib/states.js';
import { amountText, lowerFirst } from '../book/book.js';
import { asTyped } from '../book/form-values.js';
import { ofInvestment } from '../book/of-investment.js';
import type { Facts, Typed } from '../book/record-entry.js';
import { noticeSubject } from './notices.js';

/*
 * The payment that answers a capital notice, in words and as the form it is recorded with (docs/18
 * section 3, decision 0041 D14). Amounts are whole and to the cent: it is by its amount that a
 * person knows a payment. Pure.
 */

/** The two commands about a payment go by what a person says with them; every other by its name. */
const SAID: Partial<Record<CapitalNoticeCommand, string>> = {
  settle: 'This is the payment',
  reopen: 'Not its payment',
};
export const noticeCommandLabel = (command: CapitalNoticeCommand): string =>
  SAID[command] ?? commandLabel(command);

type Part = Pick<NoticePayment['cashFlows'][number], 'flowType' | 'amount'>;

/** "contribution of $1,800,000": which way it went is what its type says, so it takes no sign. */
const partWords = ({ flowType, amount }: Part, currency: string): string =>
  `${lowerFirst(labelOf(flowType))} of ${amountText(D(amount).abs().toFixed(), currency)}`;

export interface PaidBy {
  /** "the contribution of $1,800,000 on Dec 15, 2026": every cash flow that names the notice. */
  words: string;
  several: boolean;
}

/** What paid a notice, from the approved cash flows that name it; null when none does. */
export function paidBy({
  cashFlows,
  currency,
}: Pick<CapitalNoticeDetail, 'cashFlows' | 'currency'>): PaidBy | null {
  const parts = cashFlows.filter(({ status }) => status === 'record_status.approved');
  if (parts.length === 0) return null;
  const days = [...new Set(parts.map(({ date }) => date))];
  const words = days.map((day) => {
    const ofDay = parts.filter(({ date }) => date === day);
    return `${joinList(ofDay.map((part) => `the ${partWords(part, currency)}`))} on ${formatDate(day)}`;
  });
  return { words: joinList(words), several: parts.length > 1 };
}

function fromDue(days: number): string {
  if (days === 0) return 'the due date';
  return `${plural(Math.abs(days), 'day')} ${days < 0 ? 'before' : 'after'} the due date`;
}

/** "Contribution of $1,800,000 on Dec 15, 2026, 3 days before the due date". */
export function offeredWords(payment: NoticePayment, currency: string): string {
  const parts = joinList(payment.cashFlows.map((part) => partWords(part, currency)));
  const words = parts.charAt(0).toUpperCase() + parts.slice(1);
  return `${words} on ${formatDate(payment.date)}, ${fromDue(payment.daysFromDue)}`;
}

export interface PaymentForm {
  fixed: Facts;
  begin: Typed;
  about: string;
}

/**
 * The form of a cash flow as the notice opens it: whose it is is settled, and what the notice says
 * of it stands in the form to be put right. Null for a kind of notice that no cash flow answers.
 */
export function paymentForm(notice: CapitalNoticeDetail): PaymentForm | null {
  const flow = FLOW_OF_NOTICE[notice.noticeType];
  if (flow === undefined) return null;
  const { investmentNumber, sponsorFundName, vehicleName, clientName, amount, currency } = notice;
  // What names a commitment: its fund, its vehicle and the client whose own it is, where it is one's.
  const commitment = { fund: sponsorFundName, vehicle: vehicleName, client: clientName };
  // Fees are not paid in, so a call that includes them is two cash flows; together they answer it.
  const fees =
    notice.noticeType === 'notice_type.capital_call'
      ? ' If part of it was fees, record them as a cash flow of their own on the same day.'
      : '';
  return {
    fixed:
      investmentNumber === null
        ? { investmentNumber, company: null, ...commitment }
        : ofInvestment('cash_flow', investmentNumber),
    begin: {
      flowType: flow.flowType,
      amount: asTyped({ type: 'amount' }, amount),
      date: notice.dueDate,
      currency,
    },
    about: `${labelOf(notice.noticeType)} for ${noticeSubject(notice)}: ${amountText(amount, currency)}, due ${formatDate(notice.dueDate)}.${fees}`,
  };
}
