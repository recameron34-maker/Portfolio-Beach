import type {
  CapitalNoticeCommand,
  CapitalNoticeDetail,
  NoticePayment,
  OfferedPayment,
  OtherAmount,
} from '@pb/contracts';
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
function onRecordWords(payment: NoticePayment, currency: string): string {
  const parts = joinList(payment.cashFlows.map((part) => partWords(part, currency)));
  const words = parts.charAt(0).toUpperCase() + parts.slice(1);
  return `${words} on ${formatDate(payment.date)}, ${fromDue(payment.daysFromDue)}`;
}

/** The same, with the day its amount went back the other way where it did: it may be undone. */
export function offeredWords({ cameBackOn, ...payment }: OfferedPayment, currency: string): string {
  const words = onRecordWords(payment, currency);
  if (cameBackOn === null) return words;
  const wentOut = payment.cashFlows.every(({ amount }) => D(amount).isNegative());
  return `${words}; the same amount ${wentOut ? 'came back' : 'was paid back'} on ${formatDate(cameBackOn)}`;
}

/** The same, with what it is short or over: "...: $25 less than the notice". */
export function otherAmountWords(other: OtherAmount, currency: string): string {
  const by = D(other.difference);
  const difference = amountText(by.abs().toFixed(), currency);
  return `${onRecordWords(other, currency)}: ${difference} ${by.isNegative() ? 'less' : 'more'} than the notice`;
}

/** What the button that opens a payment of another amount is called: there may be several. */
export function editWords({ cashFlows, date }: OtherAmount, currency: string): string {
  const parts = joinList(cashFlows.map((part) => partWords(part, currency)));
  return `Edit the ${parts} on ${formatDate(date)}`;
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

const isShort = ({ difference }: OtherAmount): boolean => D(difference).isNegative();
const goesOut = ({ noticeType }: CapitalNoticeDetail): boolean =>
  FLOW_OF_NOTICE[noticeType]?.sign === -1;

/** How a payment of another amount is put right, in the words under the list of them. */
export function putRightWords(notice: CapitalNoticeDetail): string {
  const { otherAmounts } = notice;
  const which = otherAmounts.length === 1 ? 'it' : 'one of them';
  const further = !otherAmounts.some(isShort)
    ? ''
    : goesOut(notice)
      ? ' or record what is missing'
      : ' and record what a bank kept as an expense';
  return `If ${which} is the payment of this notice, put its amount right${further}: once the whole amount is on record, this notice counts as paid.`;
}

export interface MissingForm extends PaymentForm {
  label: string;
}

/**
 * The form of what a payment that went out is short of: a cash flow of its own on the same day.
 * What it was is asked and not guessed. Null where nothing is missing, and for money that came in:
 * what a bank kept of that never came, so it is the amount itself that is put right.
 */
export function missingForm(notice: CapitalNoticeDetail, other: OtherAmount): MissingForm | null {
  const missing = D(other.difference).negated();
  const form = paymentForm(notice);
  if (form === null || !goesOut(notice) || !isShort(other)) return null;
  const { currency } = notice;
  const words = amountText(missing.toFixed(), currency);
  return {
    label: `Record the missing ${words}`,
    fixed: form.fixed,
    begin: { amount: asTyped({ type: 'amount' }, missing.toFixed()), date: other.date, currency },
    about: `${labelOf(notice.noticeType)} for ${noticeSubject(notice)}: ${words} of ${amountText(notice.amount, currency)} is not on record. It was an expense if a bank kept it, and a fee if the fund charged it.`,
  };
}
