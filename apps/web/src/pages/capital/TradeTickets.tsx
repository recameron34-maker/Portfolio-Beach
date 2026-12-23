import type { ReactNode } from 'react';
import { Link } from '@tanstack/react-router';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Dropdown, Label, Option } from '@fluentui/react-components';
import type { CapitalNoticeRow, TradeTicketRow } from '@pb/contracts';
import { CAPITAL_TABS } from '../../app/nav.js';
import { capitalNoticesPage, capitalNoticesQuery, LIST_LIMIT } from '../../app/queries.js';
import { ListBar } from '../../components/ListBar.js';
import { UnavailableState } from '../../components/UnavailableState.js';
import { TableWrap } from '../../components/TableWrap.js';
import {
  Badge,
  Card,
  EmptyState,
  Field,
  NumCell,
  PageHeader,
  PageSkeleton,
  SectionHeader,
  TabNav,
} from '../../components/ui.js';
import { formatDate, labelOf, MISSING, plural } from '../../lib/format.js';
import { useListAddress } from '../../lib/list-address.js';
import { humanizeState } from '../../lib/states.js';
import { everyRow } from '../../lib/pages.js';
import { tableFile, underFilters } from '../../lib/table-file.js';
import type { FileColumn } from '../../lib/table-file.js';
import { tradeTicketsPage, tradeTicketsQuery } from './api.js';
import { noticeAmount, noticeSubject } from './notices.js';
import {
  BLOCKER_WORDS,
  blockerLabel,
  filterTickets,
  instructionWithheld,
  noticeStandIn,
  nothingToRelease,
  REGISTER_RESTRICTED,
  TICKET_STATES,
} from './tickets.js';
import { ticketTone } from '../../lib/states.js';
import './capital.css';

/** Whether the ticket may be released now, or each blocker as a badge with its sentence on hover (SEC-12.3). */
function ReleaseCell({ ticket }: { ticket: TradeTicketRow }): ReactNode {
  if (nothingToRelease(ticket.state)) return <td className="pb-meta">Nothing to release</td>;
  if (ticket.release.allowed) {
    return (
      <td>
        <Badge tone="good">Allowed</Badge>
      </td>
    );
  }
  return (
    <td>
      <span className="pb-cap-subject">
        {ticket.release.blockers.map((b) => (
          <span key={b} title={BLOCKER_WORDS[b]}>
            <Badge tone="bad">{blockerLabel(b)}</Badge>
          </span>
        ))}
      </span>
    </td>
  );
}

/**
 * The notice a ticket pays: the company or fund as the link, the notice type on a second line.
 * The link's name reads as the notice board names the notice ("Capital call: Summit Services
 * Co"), the type heard once; the short id stands in when the notice list is not at hand.
 */
function NoticeCell({
  ticket,
  notices,
}: {
  ticket: TradeTicketRow;
  notices: ReadonlyMap<string, CapitalNoticeRow>;
}): ReactNode {
  const notice = notices.get(ticket.capitalNoticeId);
  if (notice === undefined)
    return (
      <td>
        <Link to="/capital-activity/$id" params={{ id: ticket.capitalNoticeId }}>
          {noticeStandIn(ticket)}
        </Link>
      </td>
    );
  const type = labelOf(notice.noticeType);
  return (
    <td>
      <Link to="/capital-activity/$id" params={{ id: ticket.capitalNoticeId }}>
        <span className="pb-visually-hidden">{type}:</span> {noticeSubject(notice)}
      </Link>
      <span className="pb-cell-sub" aria-hidden="true">
        {type}
      </span>
    </td>
  );
}

const instructionWords = (t: TradeTicketRow): string =>
  t.wireInstruction !== null
    ? `Version ${t.wireInstruction.version}: ${t.wireInstruction.bankDetailsMasked}`
    : instructionWithheld(t)
      ? REGISTER_RESTRICTED
      : MISSING;
const releaseWords = (t: TradeTicketRow): string =>
  nothingToRelease(t.state)
    ? 'Nothing to release'
    : t.release.allowed
      ? 'Allowed'
      : t.release.blockers.map(blockerLabel).join('; ');

/** A ticket and the notice it pays, for the file; none where the notice list is not at hand. */
interface TicketLine {
  ticket: TradeTicketRow;
  notice: CapitalNoticeRow | undefined;
}
const TICKETS: readonly FileColumn<TicketLine>[] = [
  [
    'Notice',
    'text',
    ({ ticket, notice }) => (notice === undefined ? noticeStandIn(ticket) : noticeSubject(notice)),
  ],
  ['Notice type', 'text', ({ notice }) => labelOf(notice?.noticeType ?? null)],
  ['Currency', 'text', ({ ticket }) => ticket.currency],
  ['Amount', 'money', ({ ticket }) => ticket.amount],
  ['Funding date', 'day', ({ ticket }) => ticket.fundingDate],
  ['Prepared by', 'text', ({ ticket }) => ticket.preparedBy.name],
  ['Approved by', 'text', ({ ticket }) => ticket.approvedBy?.name],
  ['Instruction', 'text', ({ ticket }) => instructionWords(ticket)],
  ['State', 'text', ({ ticket }) => humanizeState(ticket.state)],
  ['Release', 'text', ({ ticket }) => releaseWords(ticket)],
];

const byId = (notices: readonly CapitalNoticeRow[]): Map<string, CapitalNoticeRow> =>
  new Map(notices.map((notice) => [notice.id, notice]));

function TicketsTable({
  rows,
  notices,
}: {
  rows: readonly TradeTicketRow[];
  notices: ReadonlyMap<string, CapitalNoticeRow>;
}): ReactNode {
  return (
    <TableWrap label="Trade tickets" tall file="above">
      <table className="pb-table" aria-label="Trade tickets">
        <thead>
          <tr>
            <th>Notice</th>
            <th className="num">Amount</th>
            <th>Funding date</th>
            <th>Prepared by</th>
            <th>Approved by</th>
            <th>Instruction</th>
            <th>State</th>
            <th>Release</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((t) => (
            <tr key={t.id}>
              <NoticeCell ticket={t} notices={notices} />
              <NumCell>{noticeAmount(t.amount, t.currency)}</NumCell>
              <td className="pb-nowrap">{formatDate(t.fundingDate)}</td>
              <td className="pb-nowrap">{t.preparedBy.name}</td>
              <td className="pb-nowrap">{t.approvedBy === null ? MISSING : t.approvedBy.name}</td>
              <td className="pb-nowrap pb-wire-masked">{instructionWords(t)}</td>
              <td className="pb-nowrap">
                <Badge tone={ticketTone(t.state)}>{humanizeState(t.state)}</Badge>
              </td>
              <ReleaseCell ticket={t} />
            </tr>
          ))}
        </tbody>
      </table>
    </TableWrap>
  );
}

/**
 * Every trade ticket the caller can see (docs/04 M16, SEC-12.3): one per notice, the preparer and
 * the approver, the instruction version it was approved against and whether it may be released
 * now. The version is a register row: the deal team, who read tickets but not the register,
 * see that it is restricted (SEC-12.2). The notice names come from the notice board's own list
 * when it is at hand.
 */
export function TradeTicketsPage(): ReactNode {
  const q = useQuery({ ...tradeTicketsQuery(), placeholderData: keepPreviousData });
  const notices = useQuery(capitalNoticesQuery({}));
  const [address, narrowBy] = useListAddress('tickets');
  const { state = '' } = address;
  const header = (
    <>
      <PageHeader title="Trade tickets" />
      <TabNav label="Capital activity" items={CAPITAL_TABS} />
      <p className="pb-meta pb-tab-rule">
        One ticket per notice. The preparer and the approver must differ, and a ticket releases only
        against a Verified wire instruction that did not change within the hold window.
      </p>
    </>
  );
  if (q.isPending) return <PageSkeleton rows={8} />;
  if (q.isError) {
    return (
      <>
        {header}
        <UnavailableState
          card
          error={q.error}
          subject="Trade tickets"
          forbidden={{
            title: 'Trade tickets: not visible to your role',
            detail:
              'Operations, approvers, auditors and the deal team read trade tickets. Ask a platform administrator if you need access.',
          }}
          errorTitle="Trade tickets unavailable"
          testId="tickets-unavailable"
        />
      </>
    );
  }
  const page = q.data;
  const rows = filterTickets(page.items, { state });
  /** Every ticket and every notice, past what the page shows of either. */
  const everyLine = async (): Promise<TicketLine[]> => {
    const [tickets, named] = await Promise.all([
      everyRow([page], tradeTicketsPage),
      everyRow(notices.data === undefined ? [] : [notices.data], (cursor) =>
        capitalNoticesPage({}, cursor),
      ),
    ]);
    const paid = byId(named);
    return filterTickets(tickets, { state }).map((ticket) => ({
      ticket,
      notice: paid.get(ticket.capitalNoticeId),
    }));
  };
  return (
    <>
      {header}
      <Card testId="trade-tickets">
        <SectionHeader aside="Latest funding date first">Tickets</SectionHeader>
        <ListBar
          views="/capital-activity/tickets"
          file={
            rows.length === 0
              ? null
              : tableFile(
                  'tickets',
                  TICKETS,
                  everyLine,
                  underFilters('tickets', address, { state: humanizeState }),
                )
          }
          // Without the notices the file would name each by a piece of its id.
          busy={notices.isPending}
        >
          <Field>
            <Label htmlFor="ticket-state">State</Label>
            <Dropdown
              id="ticket-state"
              className="pb-cap-filter"
              value={state === '' ? 'All states' : humanizeState(state)}
              selectedOptions={[state]}
              onOptionSelect={(_e, d) => narrowBy({ state: d.optionValue ?? '' })}
            >
              <Option value="">All states</Option>
              {TICKET_STATES.map((s) => (
                <Option key={s} value={s}>
                  {humanizeState(s)}
                </Option>
              ))}
            </Dropdown>
          </Field>
        </ListBar>
        {rows.length === 0 ? (
          <EmptyState
            title={page.items.length === 0 ? 'No trade tickets yet' : 'No tickets in this state'}
            detail={
              page.items.length === 0
                ? 'A ticket is drafted from a reviewed capital notice on its page.'
                : 'Pick another state.'
            }
          />
        ) : (
          <TicketsTable rows={rows} notices={byId(notices.data?.items ?? [])} />
        )}
        <p className="pb-meta" data-testid="ticket-count">
          {plural(rows.length, 'ticket')} shown.
          {page.nextCursor === null ? null : ` Showing the first ${LIST_LIMIT}; more exist.`}
        </p>
      </Card>
    </>
  );
}
