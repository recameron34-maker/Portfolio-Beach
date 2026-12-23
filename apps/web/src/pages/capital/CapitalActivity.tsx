import { useState } from 'react';
import type { ReactNode } from 'react';
import { Link } from '@tanstack/react-router';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Button, Dropdown, Label, Option, Switch } from '@fluentui/react-components';
import { ChevronLeft16Regular, ChevronRight16Regular } from '@fluentui/react-icons';
import type { CapitalNoticePage, CapitalNoticeRow, CapitalNoticeState } from '@pb/contracts';
import { privateMode } from '../../app/env.js';
import { CAPITAL_TABS } from '../../app/nav.js';
import {
  capitalNoticesPage,
  capitalNoticesQuery,
  LIST_LIMIT,
  taxonomyQuery,
  vehiclesQuery,
} from '../../app/queries.js';
import type { CapitalNoticeFilters } from '../../app/queries.js';
import { ListBar } from '../../components/ListBar.js';
import { ListSearch } from '../../components/ListSearch.js';
import { UnavailableState } from '../../components/UnavailableState.js';
import { TableWrap } from '../../components/TableWrap.js';
import {
  Badge,
  Card,
  EmptyState,
  Field,
  NumCell,
  CountTile,
  PageHeader,
  PageSkeleton,
  SectionHeader,
  TabNav,
  Toolbar,
} from '../../components/ui.js';
import { formatDate, labelOf, plural } from '../../lib/format.js';
import { useListAddress } from '../../lib/list-address.js';
import { checkNote, isSettled, noticeState, openWords, paymentNote } from '../../lib/notices.js';
import { dueLabel, dueTone } from '../../lib/states.js';
import { everyRow, isBehind } from '../../lib/pages.js';
import { tableFile, underFilters } from '../../lib/table-file.js';
import type { FileColumn } from '../../lib/table-file.js';
import { useActionLog } from '../../lib/workflow.js';
import { AddFilesLine } from '../book/AddFilesLine.js';
import { RecordButton, RecordResult } from '../book/RecordButton.js';
import { attentionFile } from './notice-files.js';
import {
  byDueDate,
  filterNotices,
  NOTICE_STATES,
  noticeAmount,
  noticeCounts,
  noticeSubject,
  noticeTypes,
  noticeVehicles,
  statesShown,
} from './notices.js';
import './capital.css';
import { balanceTiles } from '../../lib/tiles.js';

export { CommitmentsPage } from './Commitments.js';
export { CapitalNoticePage } from './NoticeDetail.js';

/**
 * The due date with its alert, which applies only until the money moves (docs/18 section 3), and
 * what is known of the payment: a notice may be overdue, or paid with nobody having told the portal.
 */
function DueCell({
  notice,
  page,
}: {
  notice: CapitalNoticeRow;
  page: CapitalNoticePage;
}): ReactNode {
  const known = paymentNote(notice, page);
  return (
    <td>
      <span className="pb-cap-due">
        <span className="pb-nowrap">{formatDate(notice.dueDate)}</span>
        {isSettled(notice.state) ? null : (
          <Badge tone={dueTone(notice.daysToDue, [page.alertDaysBeforeDue])}>
            {dueLabel(notice.daysToDue)}
          </Badge>
        )}
        {known === null ? null : <span className="pb-meta">{known}</span>}
      </span>
    </td>
  );
}

function SubjectLink({ notice }: { notice: CapitalNoticeRow }): ReactNode {
  return (
    <Link to="/capital-activity/$id" params={{ id: notice.id }}>
      {noticeSubject(notice)}
    </Link>
  );
}

/** Where a notice stands, and that something is to be looked at before anybody reviews it. */
function StateCell({
  notice: { id, state },
  page,
}: {
  notice: CapitalNoticeRow;
  page: CapitalNoticePage;
}): ReactNode {
  const { word, tone } = noticeState(state);
  const toCheck = checkNote(id, page);
  return (
    <td className="pb-nowrap">
      <Badge tone={tone}>{word}</Badge>
      {toCheck === null ? null : <span className="pb-cell-sub">{toCheck}</span>}
    </td>
  );
}

function Tiles({ page }: { page: CapitalNoticePage }): ReactNode {
  // Every notice that waits comes with each page of the register, however long that is; the paid
  // ones are counted on the page alone, so a register of several pages has no count of them.
  const waiting = noticeCounts(page.attention, page.alertDaysBeforeDue);
  const { reconciled } = noticeCounts(page.items, page.alertDaysBeforeDue);
  // A funded notice is no longer due, though it still waits to be reconciled; the private portal
  // funds nothing (decision 0041, D11).
  const waits = privateMode ? openWords() : 'not yet funded';
  const open = openWords();
  return (
    <div ref={balanceTiles} className="pb-tiles" data-testid="notice-tiles">
      <CountTile
        label="Overdue"
        count={waiting.overdue}
        hint={`Past the due date, ${waits}`}
        tone={waiting.overdue > 0 ? 'bad' : undefined}
      />
      <CountTile
        label="Due soon"
        count={waiting.dueSoon}
        hint={`Due within ${plural(page.alertDaysBeforeDue, 'day')}, ${waits}`}
        tone={waiting.dueSoon > 0 ? 'watch' : undefined}
      />
      <CountTile
        label="In flight"
        count={waiting.inFlight}
        hint={open.charAt(0).toUpperCase() + open.slice(1)}
      />
      <CountTile
        label={noticeState('Reconciled').word}
        count={reconciled}
        hint="The payment is on record"
        partial={page.nextCursor !== null}
      />
    </div>
  );
}

function AttentionCard({ page }: { page: CapitalNoticePage }): ReactNode {
  const rows = byDueDate(page.attention);
  return (
    <Card testId="notice-attention">
      <SectionHeader aside={rows.length === 0 ? undefined : plural(rows.length, 'notice')}>
        In flight or due soon
      </SectionHeader>
      {rows.length === 0 ? (
        <EmptyState
          title="Nothing in flight or due soon"
          detail={`Every notice is ${noticeState('Reconciled').word.toLowerCase()} as of ${formatDate(page.asOf)}.`}
        />
      ) : (
        <TableWrap label="Notices in flight or due soon" file={attentionFile(rows, page)}>
          <table className="pb-table" aria-label="Notices in flight or due soon">
            <thead>
              <tr>
                <th>Due</th>
                <th>Type</th>
                <th>Company or fund</th>
                <th className="num">Amount</th>
                <th>State</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((n) => (
                <tr key={n.id}>
                  <DueCell notice={n} page={page} />
                  <td className="pb-nowrap">{labelOf(n.noticeType)}</td>
                  <td>
                    <SubjectLink notice={n} />
                    {n.scenarioTag === null ? null : (
                      // The scenario a synthetic notice plays, as quiet words after a dot.
                      <span className="pb-cap-scenario">{labelOf(n.scenarioTag)}</span>
                    )}
                  </td>
                  <NumCell>{noticeAmount(n.amount, n.currency)}</NumCell>
                  <StateCell notice={n} page={page} />
                </tr>
              ))}
            </tbody>
          </table>
        </TableWrap>
      )}
    </Card>
  );
}

/** Rows per page of the notice register: the full history runs to hundreds of notices. */
const PAGE_SIZE = 25;

const oneStateOf = (state: CapitalNoticeState): boolean =>
  NOTICE_STATES.filter((other) => noticeState(other).word === noticeState(state).word).length === 1;

/**
 * The types and the vehicles the register can be narrowed by: those of its notices, and every one
 * there is where more notices exist than are read here.
 */
function useChoices({ items, nextCursor }: CapitalNoticePage): {
  types: string[];
  vehicles: { id: string; name: string }[];
} {
  const enabled = nextCursor !== null;
  const every = useQuery({ ...vehiclesQuery, enabled }).data?.items ?? [];
  const lists = useQuery({ ...taxonomyQuery, enabled }).data?.domains ?? [];
  const terms = lists.find(({ domain }) => domain === 'notice_type')?.terms ?? [];
  if (!enabled) return { types: noticeTypes(items), vehicles: noticeVehicles(items) };
  return {
    types: noticeTypes([...items, ...terms.map(({ code }) => ({ noticeType: code }))]),
    vehicles: noticeVehicles([
      ...items,
      ...every.map(({ id, name }) => ({ vehicleId: id, vehicleName: name })),
    ]),
  };
}

function NoticesCard({ all }: { all: CapitalNoticePage }): ReactNode {
  const [address, narrowBy] = useListAddress('notices');
  const { q, type = '', vehicle = '', state = '' } = address;
  const includeReconciled = address.settled === undefined;
  // The API narrows the register, so a filter counts past the first page of it. A word that stands
  // for several states of this build is one it does not know, and is narrowed here.
  const asked: CapitalNoticeFilters = {
    q,
    vehicleId: vehicle === '' ? undefined : vehicle,
    noticeType: type === '' ? undefined : type,
    state: state !== '' && oneStateOf(state) ? state : undefined,
  };
  const found = useQuery({ ...capitalNoticesQuery(asked), placeholderData: keepPreviousData });
  const page = found.data ?? all;
  const narrowed = (items: readonly CapitalNoticeRow[]): CapitalNoticeRow[] =>
    filterNotices(items, { state, noticeType: type, vehicle, includeReconciled });
  const rows = narrowed(page.items);
  // Any change of the filters starts again from the first page.
  const filters = JSON.stringify(address);
  const [turned, setTurned] = useState({ filters, to: 0 });
  const setPageIndex = (to: number): void => setTurned({ filters, to });
  const pages = Math.max(1, Math.ceil(rows.length / PAGE_SIZE));
  const current = Math.min(turned.filters === filters ? turned.to : 0, pages - 1);
  const from = current * PAGE_SIZE;
  const shown = rows.slice(from, from + PAGE_SIZE);
  const { types, vehicles } = useChoices(all);
  const vehicleName = vehicles.find((v) => v.id === vehicle)?.name;
  const settled = noticeState('Reconciled').word.toLowerCase();
  const columns: readonly FileColumn<CapitalNoticeRow>[] = [
    ['Due', 'day', (n) => n.dueDate],
    ['Payment', 'text', (n) => paymentNote(n, page)],
    ['Type', 'text', (n) => labelOf(n.noticeType)],
    ['Company or fund', 'text', noticeSubject],
    ['Vehicle', 'text', (n) => n.vehicleName],
    ['Issued', 'day', (n) => n.issueDate],
    ['Currency', 'text', (n) => n.currency],
    ['Amount', 'money', (n) => n.amount],
    [privateMode ? 'Paid' : 'Settled', 'money', (n) => n.settledAmount],
    ['State', 'text', (n) => noticeState(n.state).word],
    ['Stands out', 'text', (n) => checkNote(n.id, page)],
  ];
  const file =
    rows.length === 0
      ? null
      : tableFile(
          'notices',
          columns,
          async () =>
            narrowed(await everyRow([page], (cursor) => capitalNoticesPage(asked, cursor))),
          {
            ...underFilters('notices', address, {
              state: () => (state === '' ? undefined : noticeState(state).word),
              vehicle: () => vehicleName ?? 'One vehicle',
              settled: () => 'Left out',
            }),
            asOf: page.asOf,
          },
        );
  return (
    <Card testId="notice-board">
      <SectionHeader aside="Latest due date first">All notices</SectionHeader>
      <ListBar views="/capital-activity" file={file} busy={isBehind(found)}>
        <ListSearch words={q} narrowBy={narrowBy} label="Search" placeholder="Company or fund" />
        <Field>
          <Label htmlFor="notice-state">State</Label>
          <Dropdown
            id="notice-state"
            className="pb-cap-filter"
            value={state === '' ? 'All states' : noticeState(state).word}
            selectedOptions={[state]}
            onOptionSelect={(_e, d) => narrowBy({ state: d.optionValue ?? '' })}
          >
            <Option value="">All states</Option>
            {statesShown().map((s) => (
              <Option key={s} value={s}>
                {noticeState(s).word}
              </Option>
            ))}
          </Dropdown>
        </Field>
        <Field>
          <Label htmlFor="notice-type">Type</Label>
          <Dropdown
            id="notice-type"
            className="pb-cap-filter"
            value={type === '' ? 'All types' : labelOf(type)}
            selectedOptions={[type]}
            onOptionSelect={(_e, d) => narrowBy({ type: d.optionValue ?? '' })}
          >
            <Option value="">All types</Option>
            {types.map((t) => (
              <Option key={t} value={t}>
                {labelOf(t)}
              </Option>
            ))}
          </Dropdown>
        </Field>
        <Field>
          <Label htmlFor="notice-vehicle">Vehicle</Label>
          <Dropdown
            id="notice-vehicle"
            className="pb-cap-filter is-wide"
            value={vehicle === '' ? 'All vehicles' : (vehicleName ?? 'One vehicle')}
            selectedOptions={[vehicle]}
            onOptionSelect={(_e, d) => narrowBy({ vehicle: d.optionValue ?? '' })}
          >
            <Option value="">All vehicles</Option>
            {vehicles.map((v) => (
              <Option key={v.id} value={v.id}>
                {v.name}
              </Option>
            ))}
          </Dropdown>
        </Field>
        <Switch
          label={`Include ${settled}`}
          checked={includeReconciled}
          onChange={(_e, d) => narrowBy({ settled: d.checked ? '' : 'no' })}
        />
      </ListBar>
      {found.isError ? (
        <UnavailableState error={found.error} subject="Capital notices" />
      ) : rows.length === 0 ? (
        <EmptyState
          title="No notices match these filters"
          detail={`Pick another state, type or vehicle, clear the search, or include ${settled} notices.`}
        />
      ) : (
        <TableWrap label="Capital notices" tall busy={found.isPlaceholderData} file="above">
          <table className="pb-table" aria-label="Capital notices">
            <thead>
              <tr>
                <th>Due</th>
                <th>Type</th>
                <th>Company or fund</th>
                <th>Vehicle</th>
                <th>Issued</th>
                <th className="num">Amount</th>
                <th className="num">{privateMode ? 'Paid' : 'Settled'}</th>
                <th>State</th>
              </tr>
            </thead>
            <tbody>
              {shown.map((n) => (
                <tr key={n.id}>
                  <DueCell notice={n} page={page} />
                  <td className="pb-nowrap">{labelOf(n.noticeType)}</td>
                  <td>
                    <SubjectLink notice={n} />
                  </td>
                  <td>{n.vehicleName}</td>
                  <td className="pb-nowrap">{formatDate(n.issueDate)}</td>
                  <NumCell>{noticeAmount(n.amount, n.currency)}</NumCell>
                  <NumCell>{noticeAmount(n.settledAmount, n.currency)}</NumCell>
                  <StateCell notice={n} page={page} />
                </tr>
              ))}
            </tbody>
          </table>
        </TableWrap>
      )}
      {found.isError ? null : (
        <Toolbar
          end={
            pages > 1 ? (
              <>
                <Button
                  size="small"
                  appearance="subtle"
                  icon={<ChevronLeft16Regular />}
                  disabled={current === 0}
                  onClick={() => setPageIndex(current - 1)}
                >
                  Previous
                </Button>
                <Button
                  size="small"
                  appearance="subtle"
                  icon={<ChevronRight16Regular />}
                  iconPosition="after"
                  disabled={current >= pages - 1}
                  onClick={() => setPageIndex(current + 1)}
                >
                  Next
                </Button>
              </>
            ) : undefined
          }
        >
          <p className="pb-meta" data-testid="notice-count">
            {pages > 1
              ? `Notices ${from + 1} to ${from + shown.length} of ${rows.length}`
              : rows.length === 1
                ? '1 notice shown'
                : `${rows.length} notices shown`}
            {page.nextCursor === null ? null : `. Showing the first ${LIST_LIMIT}; more exist.`}
          </p>
        </Toolbar>
      )}
    </Card>
  );
}

/**
 * The funding tracker (docs/04 M16, docs/18 section 3): calls, distributions and payments with
 * their due-date alerts, what needs attention now, and every notice with client-side filters.
 */
export function CapitalActivityPage(): ReactNode {
  const q = useQuery({ ...capitalNoticesQuery({}), placeholderData: keepPreviousData });
  const log = useActionLog();
  if (q.isPending) return <PageSkeleton tiles={4} rows={8} />;
  if (q.isError) {
    return (
      <>
        <PageHeader title="Capital activity" />
        <TabNav label="Capital activity" items={CAPITAL_TABS} />
        <UnavailableState
          card
          error={q.error}
          subject="Capital notices"
          errorTitle="Capital notices unavailable"
          testId="notices-unavailable"
        />
      </>
    );
  }
  const page = q.data;
  return (
    <>
      <PageHeader
        title="Capital activity"
        meta={`As of ${formatDate(page.asOf)}. Alerts at ${plural(page.alertDaysBeforeDue, 'day')} before the due date.`}
        actions={<RecordButton kind="notice" label="Add notice" primary onSaid={log.record} />}
      />
      <TabNav label="Capital activity" items={CAPITAL_TABS} />
      <RecordResult log={log} />
      {page.items.length === 0 ? (
        <Card testId="notice-board">
          <EmptyState
            title="No notices to show"
            detail="No capital call, distribution or payment notice that you may see is on record."
          />
          <AddFilesLine />
        </Card>
      ) : (
        <>
          <Tiles page={page} />
          <AttentionCard page={page} />
          <NoticesCard all={page} />
        </>
      )}
    </>
  );
}
