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
import { RecordButton } from '../book/RecordButton.js';
import { noticeCommandLabel, offeredWords, paymentForm } from './payments.js';
import type { PaidBy } from './payments.js';

/*
 * What the notice's page says and offers of its payment (docs/18 section 3, decision 0041 D14).
 * The rule settles most notices by itself; what stands here is how one was paid, the payments on
 * record that may be its own, and the way to record one that is not on record yet.
 */

type Option = CommandOption<CapitalNoticeState, CapitalNoticeCommand>;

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
                  primary={isOne ? settle.command : undefined}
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
  onSaid: (tone: 'good' | 'bad', words: string) => void;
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
