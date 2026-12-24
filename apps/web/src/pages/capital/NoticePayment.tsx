import type { ReactNode } from 'react';
import { Link } from '@tanstack/react-router';
import type {
  CapitalNoticeCommand,
  CapitalNoticeDetail,
  CapitalNoticeState,
  NoticePayment,
} from '@pb/contracts';
import { SimulatedBadge } from '../../components/ui.js';
import { CommandButtons } from '../../components/WorkflowActions.js';
import type { CommandOption } from '../../lib/states.js';
import { useMay } from '../book/may.js';
import { EditRecordButton, RecordButton } from '../book/RecordButton.js';
import { noticeSubject } from './notices.js';
import {
  editWords,
  missingForm,
  noticeCommandLabel,
  offeredWords,
  otherAmountWords,
  paymentForm,
  putRightWords,
} from './payments.js';
import type { PaidBy } from './payments.js';

/*
 * What the notice's page says and offers of its payment (docs/18 section 3, decision 0041 D14).
 * The rule settles most notices by itself; what stands here is how one was paid, the payments on
 * record that may be its own, those of another amount, and the way to record one that is not on
 * record yet.
 */

type Option = CommandOption<CapitalNoticeState, CapitalNoticeCommand>;
type Said = (tone: 'good' | 'bad', words: string) => void;

/** How the notice was paid, in one line, with the way to the payment and the way back from it. */
export function PaidLine({
  notice,
  paid,
  reopen,
  busy,
  onReopen,
}: {
  notice: CapitalNoticeDetail;
  paid: PaidBy;
  /** The command that says this was not its payment. */
  reopen: Option | undefined;
  busy: boolean;
  onReopen: (option: Option) => void;
}): ReactNode {
  return (
    <div className="pb-cap-paid">
      <p data-testid="notice-paid">
        Paid:{' '}
        {notice.positionId === null ? (
          <Link to="/capital-activity/commitments">{paid.words}</Link>
        ) : (
          <Link to="/portfolio/$id" params={{ id: notice.positionId }}>
            {paid.words}
          </Link>
        )}{' '}
        {paid.several ? 'are' : 'is'} on record.
      </p>
      {/* For whoever may say it: to every other reader the line is the whole story. */}
      {reopen?.allowed === true ? (
        <>
          <CommandButtons
            options={[reopen]}
            busy={busy}
            label={(o) => noticeCommandLabel(o.command)}
            onIssue={onReopen}
          />
          <SimulatedBadge />
        </>
      ) : null}
    </div>
  );
}

/**
 * The payments on record that could answer the notice, each with the word that it is the one. The
 * question holds whether the rule could not tell or a person has said that it was not its payment.
 * The page leads with the only one there is, unless its amount came back: that one is more likely
 * undone than right.
 */
export function PaymentsOnRecord({
  notice,
  settle,
  busy,
  onSettle,
}: {
  notice: CapitalNoticeDetail;
  settle: Option;
  busy: boolean;
  onSettle: (payment: NoticePayment) => void;
}): ReactNode {
  const { payments, currency } = notice;
  const isOne = payments.length === 1;
  const others = isOne
    ? ' Someone in operations can confirm it.'
    : ' Someone in operations can say.';
  return (
    <div className="pb-cap-offers" data-testid="notice-payments">
      <p>
        {isOne
          ? 'This payment of the whole amount is on record. Is it the payment of this notice?'
          : 'These payments of the whole amount are on record. Which of them is the payment of this notice?'}
        {settle.allowed ? null : others}
      </p>
      <ul aria-label="Payments on record">
        {payments.map((payment) => {
          const words = offeredWords(payment, currency);
          return (
            <li key={payment.cashFlows.map(({ id }) => id).join()}>
              <span>{words}</span>
              {settle.allowed ? (
                <CommandButtons
                  options={[settle]}
                  busy={busy}
                  context={words}
                  appearance="secondary"
                  primary={isOne && payment.cameBackOn === null ? settle.command : undefined}
                  label={(o) => noticeCommandLabel(o.command)}
                  onIssue={() => onSettle(payment)}
                />
              ) : null}
            </li>
          );
        })}
      </ul>
    </div>
  );
}

/**
 * The payments on record that are not the whole amount: each with what it is short or over, and the
 * two ways to put it right. Without them the page would ask for a payment that is on record.
 */
export function OtherAmounts({
  notice,
  onSaid,
}: {
  notice: CapitalNoticeDetail;
  onSaid: Said;
}): ReactNode {
  const mayEnter = useMay('enter');
  const { otherAmounts, currency } = notice;
  return (
    <div className="pb-cap-offers" data-testid="notice-other-amounts">
      <p>
        {otherAmounts.length === 1
          ? 'This payment of another amount is on record.'
          : 'These payments of other amounts are on record.'}
      </p>
      <ul aria-label="Payments of another amount on record">
        {otherAmounts.map((other) => {
          const [flow, ...more] = other.cashFlows;
          const missing = missingForm(notice, other);
          return (
            <li key={other.cashFlows.map(({ id }) => id).join()}>
              <span>{otherAmountWords(other, currency)}</span>
              {mayEnter ? (
                <div className="pb-actions">
                  {/* Of a payment in parts it is not known which part is wrong. */}
                  {flow === undefined || more.length > 0 ? null : (
                    <EditRecordButton
                      kind="cash_flow"
                      id={flow.id}
                      name={notice.investmentNumber ?? noticeSubject(notice)}
                      label={editWords(other, currency)}
                      onSaid={onSaid}
                    />
                  )}
                  {missing === null ? null : (
                    <RecordButton
                      kind="cash_flow"
                      title="Record what is missing"
                      {...missing}
                      onSaid={onSaid}
                    />
                  )}
                </div>
              ) : null}
            </li>
          );
        })}
      </ul>
      {mayEnter ? <p className="pb-note">{putRightWords(notice)}</p> : null}
    </div>
  );
}

/**
 * The form of a cash flow, opened with what the notice says of its payment. It goes the book's own
 * way, and what is on record then settles the notice by the rule every file's payment goes by.
 */
export function RecordPayment({
  notice,
  primary,
  onSaid,
}: {
  notice: CapitalNoticeDetail;
  primary: boolean;
  onSaid: Said;
}): ReactNode {
  const form = paymentForm(notice);
  if (form === null) return null;
  return (
    <RecordButton
      kind="cash_flow"
      label="Record the payment"
      title="Record the payment"
      fixed={form.fixed}
      begin={form.begin}
      about={form.about}
      primary={primary}
      onSaid={onSaid}
    />
  );
}

/** Said of a notice that is due with no payment on record: it may well be paid. */
export function PaidAlready(): ReactNode {
  const mayTake = useMay('take');
  return (
    <p className="pb-note" data-testid="paid-already">
      Paid already? Record the payment
      {mayTake ? (
        <>
          , or <Link to="/data/add">add the file it is in</Link>
        </>
      ) : null}
      : once the whole amount is on record, this notice counts as paid.
    </p>
  );
}
