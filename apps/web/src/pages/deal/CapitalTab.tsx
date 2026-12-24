import type { ReactNode } from 'react';
import { Link } from '@tanstack/react-router';
import { useQuery } from '@tanstack/react-query';
import type { CapitalNoticePage, CapitalNoticeRow, InvestmentDetail } from '@pb/contracts';
import { privateMode } from '../../app/env.js';
import { capitalNoticesPage, capitalNoticesQuery } from '../../app/queries.js';
import { UnavailableState } from '../../components/UnavailableState.js';
import { TableWrap } from '../../components/TableWrap.js';
import {
  Badge,
  Card,
  EmptyState,
  NumCell,
  PageSkeleton,
  RowsSkeleton,
  SectionHeader,
  StatTile,
} from '../../components/ui.js';
import { formatDate, formatMoneyM, labelOf } from '../../lib/format.js';
import { isFundPosition } from '../../lib/labels.js';
import { isSettled, noticeState, paymentNote } from '../../lib/notices.js';
import { dueLabel, dueTone } from '../../lib/states.js';
import { everyRow } from '../../lib/pages.js';
import { tableFile } from '../../lib/table-file.js';
import type { FileColumn } from '../../lib/table-file.js';
import { openReasons, paymentsBasis } from '../../lib/value-words.js';
import { AddFilesLine } from '../book/AddFilesLine.js';
import { CashFlowTable } from './CashFlowTable.js';
import { ALERT_DAYS_BEFORE_DUE, useDealDetail, useDealId } from './data.js';
import './deal.css';

const latestDueFirst = (rows: readonly CapitalNoticeRow[]): CapitalNoticeRow[] =>
  [...rows].sort((a, b) => b.dueDate.localeCompare(a.dueDate));

function NoticesTable({
  page,
  investmentId,
}: {
  page: CapitalNoticePage;
  investmentId: string;
}): ReactNode {
  const rows = latestDueFirst(page.items);
  const columns: readonly FileColumn<CapitalNoticeRow>[] = [
    ['Due', 'day', (n) => n.dueDate],
    ['Payment', 'text', (n) => paymentNote(n, page)],
    ['Type', 'text', (n) => labelOf(n.noticeType)],
    ['Amount', 'money', (n) => n.amount],
    [privateMode ? 'Paid' : 'Settled', 'money', (n) => n.settledAmount],
    ['State', 'text', (n) => noticeState(n.state).word],
  ];
  const file = tableFile(
    'deal.notices',
    columns,
    async () =>
      latestDueFirst(
        await everyRow([page], (cursor) => capitalNoticesPage({ investmentId }, cursor)),
      ),
    { asOf: page.asOf },
  );
  return (
    <TableWrap label="Capital notices" file={file}>
      <table className="pb-table" aria-label="Capital notices">
        <thead>
          <tr>
            <th>Due</th>
            <th>Type</th>
            <th className="num">Amount</th>
            <th className="num">{privateMode ? 'Paid' : 'Settled'}</th>
            <th>State</th>
            <th>
              <span className="pb-visually-hidden">Notice</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map((n) => {
            const { word, tone } = noticeState(n.state);
            const known = paymentNote(n, page);
            return (
              <tr key={n.id}>
                <td>
                  <span className="pb-deal-period">
                    <span className="pb-nowrap">{formatDate(n.dueDate)}</span>
                    {isSettled(n.state) ? null : (
                      <Badge tone={dueTone(n.daysToDue, ALERT_DAYS_BEFORE_DUE)}>
                        {dueLabel(n.daysToDue)}
                      </Badge>
                    )}
                    {known === null ? null : <span className="pb-meta">{known}</span>}
                  </span>
                </td>
                <td>{labelOf(n.noticeType)}</td>
                <NumCell>{formatMoneyM(n.amount)}</NumCell>
                <NumCell>{formatMoneyM(n.settledAmount)}</NumCell>
                <td>
                  <Badge tone={tone}>{word}</Badge>
                </td>
                <td>
                  <Link to="/capital-activity/$id" params={{ id: n.id }}>
                    {/* The space sits outside the hidden span: a leading space inside it is dropped from the name. */}
                    Open{' '}
                    <span className="pb-visually-hidden">
                      {`${labelOf(n.noticeType)} due ${formatDate(n.dueDate)}`}
                    </span>
                  </Link>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </TableWrap>
  );
}

/** The approved cash flows on the position record, newest first: what is true while notices are unavailable. */
function RecordedCashFlows({ detail }: { detail: InvestmentDetail }): ReactNode {
  const flows = [...detail.cashFlows].sort((a, b) => b.date.localeCompare(a.date));
  return (
    <Card testId="deal-cash-flows">
      <SectionHeader aside="Approved, newest first">Cash flows on record</SectionHeader>
      <CashFlowTable flows={flows} />
    </Card>
  );
}

function CapitalLink({ investmentId }: { investmentId: string }): ReactNode {
  return (
    <p className="pb-meta pb-deal-note">
      <Link to="/capital-activity">Open capital activity</Link>
      {privateMode
        ? ' to review a notice or to record its payment.'
        : '. Review, trade tickets and funding live there.'}{' '}
      <Link to="/capital-activity/cash-flows" search={{ investment: investmentId } as never}>
        Every payment of this investment
      </Link>{' '}
      stands under Cash flows, with where it came from.
    </p>
  );
}

/**
 * Capital activity tab (docs/04 M16): what went in and came out, and this position's capital
 * notices with their due dates and settlement; for a fund commitment's position, what was called
 * and the notices of its commitment (decision 0027). Read only: the funding workflow lives on the
 * notice pages.
 */
export function CapitalTab(): ReactNode {
  const id = useDealId();
  const detail = useDealDetail();
  const q = useQuery(capitalNoticesQuery({ investmentId: id }));
  const d = detail.data;
  if (d === undefined) return detail.isPending ? <PageSkeleton tiles={2} rows={4} /> : null;
  const n = q.data?.items.length ?? 0;
  // A fund's calls and distributions are noticed on its commitment; the list asked for by the
  // position carries them, and the words say whose they are.
  const isFund = isFundPosition(d);
  const why = openReasons(d);
  const basis = paymentsBasis(d, [d.invested, d.distributions]);
  return (
    <>
      <div className="pb-tiles pb-deal-tiles is-compact" data-testid="deal-capital-tiles">
        <StatTile
          label={isFund ? 'Called' : d.credit !== null ? 'Funded' : 'Invested capital'}
          value={formatMoneyM(d.invested)}
          hint={why.invested ?? basis ?? 'Contributions to date'}
        />
        <StatTile
          label="Distributions"
          value={formatMoneyM(d.distributions)}
          hint={why.distributions ?? basis ?? 'Received to date'}
        />
      </div>
      {q.isLoadingError ? (
        <>
          <UnavailableState
            card
            error={q.error}
            subject="Capital notices"
            notReady={{
              title: 'Capital notices are not available yet',
              detail: 'The approved cash flows on record for this position are below.',
            }}
            errorTitle="Capital notices could not load"
            testId="deal-notices-unavailable"
          />
          <RecordedCashFlows detail={d} />
        </>
      ) : (
        <Card testId="deal-notices">
          <SectionHeader
            aside={
              q.data === undefined
                ? undefined
                : `${n} ${n === 1 ? 'notice' : 'notices'}, latest due date first`
            }
          >
            Capital notices
          </SectionHeader>
          {q.isPending ? <RowsSkeleton rows={3} label="Loading capital notices" /> : null}
          {q.data !== undefined ? (
            n === 0 ? (
              <>
                {isFund ? (
                  <EmptyState
                    title="No capital notices on this fund's commitment"
                    detail="Calls and distributions on the fund's commitment appear here."
                  />
                ) : (
                  <EmptyState
                    title="No capital notices for this position"
                    detail="Calls, distributions and payment notices for this position appear here."
                  />
                )}
                <AddFilesLine />
              </>
            ) : (
              <>
                <NoticesTable page={q.data} investmentId={id} />
                {q.data.nextCursor !== null ? (
                  <p className="pb-meta pb-deal-note">
                    Showing the first {n} notices; capital activity lists every notice.
                  </p>
                ) : null}
              </>
            )
          ) : null}
          <CapitalLink investmentId={id} />
        </Card>
      )}
    </>
  );
}
