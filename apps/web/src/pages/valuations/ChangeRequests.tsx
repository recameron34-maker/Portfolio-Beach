import { useState } from 'react';
import type { ReactNode } from 'react';
import { Link } from '@tanstack/react-router';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import {
  Button,
  Dialog,
  DialogActions,
  DialogBody,
  DialogContent,
  DialogSurface,
  DialogTitle,
  Dropdown,
  Field as FluentField,
  Label,
  Option,
} from '@fluentui/react-components';
import type {
  ChangeRequestCommand,
  ChangeRequestCommandBody,
  ChangeRequestPage,
  ChangeRequestRow,
  ChangeRequestState,
  MockUser,
  QuarterEndCheckResult,
} from '@pb/contracts';
import { containingQuarterEnd } from '@pb/calc';
import { dealChangeRequestMachine } from '@pb/workflows';
import { previewMode } from '../../app/env.js';
import { describeActionError } from '../../app/mutations.js';
import { ValuationTabs } from './ValuationTabs.js';
import { dataHealthQuery, LIST_LIMIT, meQuery, mockUsersQuery } from '../../app/queries.js';
import { ListBar } from '../../components/ListBar.js';
import { UnavailableState } from '../../components/UnavailableState.js';
import { TableWrap } from '../../components/TableWrap.js';
import {
  Badge,
  Card,
  CountTile,
  EmptyState,
  Field,
  PageHeader,
  PageSkeleton,
  SectionHeader,
  SimulatedBadge,
  Toolbar,
} from '../../components/ui.js';
import {
  ActionLogCard,
  ActionStatus,
  CommandButtons,
  ReasonDialog,
} from '../../components/WorkflowActions.js';
import { formatDate, labelOf, MISSING, plural } from '../../lib/format.js';
import {
  changeRequestTone,
  commandLabel,
  commandOptions,
  humanizeState,
} from '../../lib/states.js';
import type { CommandOption } from '../../lib/states.js';
import { balanceTiles } from '../../lib/tiles.js';
import { blockedTitle, resultSuffix, useActionLog } from '../../lib/workflow.js';
import type { ActionLog } from '../../lib/workflow.js';
import {
  changeRequestsPage,
  changeRequestsQuery,
  useChangeRequestCommand,
  useQuarterEndCheck,
} from './api.js';
import {
  applicablePeriods,
  canRunQuarterEndCheck,
  CHANGE_REQUEST_STATES,
  filterRequests,
  investmentOptions,
  ownerCandidates,
  QUARTER_END_CHECK_ROLES,
  recentQuarterEnds,
  requestCounts,
  requestLabel,
} from './changes.js';
import type { NamedOption } from './changes.js';
import './valuations.css';
import { dialogSurfaceMotion, useJustChanged, useReducedMotion } from '../../components/motion.js';
import { useListAddress } from '../../lib/list-address.js';
import { everyRow } from '../../lib/pages.js';
import { tableFile, underFilters } from '../../lib/table-file.js';
import type { FileColumn } from '../../lib/table-file.js';

type RequestOption = CommandOption<ChangeRequestState, ChangeRequestCommand>;

const META = 'Changes to a position, routed to operations and applied in a quarter';

/** What a role the queue refuses is told (the API answers 403). */
const FORBIDDEN = {
  title: 'Change requests are for the deal team, operations, approvers and auditors',
  detail: 'Your role does not read this queue. Ask a platform administrator if you need access.',
};

/** How many recent quarter ends the check offers. */
const QUARTER_ENDS_OFFERED = 12;

/** The day of this machine as an ISO date: the fallback when the record's day cannot be read. */
function todayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

function PeriodDialog({
  title,
  subject,
  hint,
  periods,
  noPeriods,
  submitLabel,
  onCancel,
  onSubmit,
}: {
  title: string;
  subject: string;
  hint: string;
  periods: readonly string[];
  /** What to say when no quarter end can be offered: the dialog then only explains. */
  noPeriods: string;
  submitLabel: string;
  onCancel: () => void;
  onSubmit: (periodEnd: string) => void;
}): ReactNode {
  const [period, setPeriod] = useState(periods[0] ?? '');
  const motion = dialogSurfaceMotion(useReducedMotion());
  return (
    <Dialog
      surfaceMotion={motion}
      open
      onOpenChange={(_e, d) => {
        if (!d.open) onCancel();
      }}
    >
      <DialogSurface className="pb-dialog" backdrop={{ className: 'pb-dialog-backdrop' }}>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (period !== '') onSubmit(period);
          }}
        >
          <DialogBody>
            <DialogTitle>{title}</DialogTitle>
            <DialogContent className="pb-dialog-content">
              <p className="pb-meta">{subject}</p>
              <FluentField
                label="Quarter end"
                required
                {...(periods.length === 0
                  ? { validationState: 'error' as const, validationMessage: noPeriods }
                  : { hint })}
              >
                <Dropdown
                  value={period === '' ? '' : formatDate(period)}
                  selectedOptions={period === '' ? [] : [period]}
                  disabled={periods.length === 0}
                  onOptionSelect={(_e, d) => setPeriod(d.optionValue ?? '')}
                >
                  {periods.map((p) => (
                    <Option key={p} value={p} text={formatDate(p)}>
                      {formatDate(p)}
                    </Option>
                  ))}
                </Dropdown>
              </FluentField>
            </DialogContent>
            <DialogActions>
              <Button appearance="secondary" onClick={onCancel}>
                Cancel
              </Button>
              <Button appearance="primary" type="submit" disabled={period === ''}>
                {submitLabel}
              </Button>
            </DialogActions>
          </DialogBody>
        </form>
      </DialogSurface>
    </Dialog>
  );
}

/**
 * Names the owner a request is routed to. A refusal stays in the dialog (the API refuses an
 * owner who is outside the wall of the position and could not open the request), so another
 * owner can be named without starting over.
 */
function RouteDialog({
  subject,
  owners,
  busy,
  error,
  onCancel,
  onSubmit,
}: {
  subject: string;
  owners: readonly NamedOption[];
  busy: boolean;
  /** Why the last attempt was refused, in the page's words; null before one is made. */
  error: string | null;
  onCancel: () => void;
  onSubmit: (ownerId: string) => void;
}): ReactNode {
  const [ownerId, setOwnerId] = useState('');
  const owner = owners.find((o) => o.id === ownerId);
  const motion = dialogSurfaceMotion(useReducedMotion());
  return (
    <Dialog
      surfaceMotion={motion}
      open
      onOpenChange={(_e, d) => {
        if (!d.open) onCancel();
      }}
    >
      <DialogSurface className="pb-dialog" backdrop={{ className: 'pb-dialog-backdrop' }}>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (owner !== undefined && !busy) onSubmit(owner.id);
          }}
        >
          <DialogBody>
            <DialogTitle>Route</DialogTitle>
            <DialogContent className="pb-dialog-content">
              <p className="pb-meta">{subject}</p>
              <FluentField
                label="Owner"
                required
                hint="An operations user who will apply the change in a quarter or reject it. The owner must be able to open the position."
                {...(owners.length === 0
                  ? {
                      validationState: 'error' as const,
                      validationMessage: 'No operations user is available to route to.',
                    }
                  : {})}
              >
                <Dropdown
                  placeholder="Choose an owner"
                  value={owner?.name ?? ''}
                  selectedOptions={ownerId === '' ? [] : [ownerId]}
                  disabled={owners.length === 0}
                  onOptionSelect={(_e, d) => setOwnerId(d.optionValue ?? '')}
                >
                  {owners.map((o) => (
                    <Option key={o.id} value={o.id} text={o.name}>
                      {o.name}
                    </Option>
                  ))}
                </Dropdown>
              </FluentField>
              {error === null ? null : (
                <p className="pb-notice pb-notice-bad" role="alert">
                  {error}
                </p>
              )}
            </DialogContent>
            <DialogActions>
              <Button appearance="secondary" onClick={onCancel}>
                Cancel
              </Button>
              <Button appearance="primary" type="submit" disabled={owner === undefined || busy}>
                Route
              </Button>
            </DialogActions>
          </DialogBody>
        </form>
      </DialogSurface>
    </Dialog>
  );
}

const REQUESTS: readonly FileColumn<ChangeRequestRow>[] = [
  ['Position', 'text', (r) => r.investmentName],
  ['Change', 'text', (r) => labelOf(r.changeType)],
  ['Effective', 'day', (r) => r.effectiveDate],
  ['Summary', 'text', (r) => r.summary],
  ['Owner', 'text', (r) => r.owner?.name],
  ['Submitted by', 'text', (r) => r.submittedBy.name],
  ['Submitted at', 'moment', (r) => r.createdAt],
  ['State', 'text', (r) => humanizeState(r.state)],
  ['Applied in', 'day', (r) => r.appliedPeriod],
  ['Rejected because', 'text', (r) => r.rejectionReason],
];

type Unapplied = QuarterEndCheckResult['unapplied'][number];
const UNAPPLIED: readonly FileColumn<Unapplied>[] = [
  ['Position', 'text', (r) => r.investmentName],
  ['Change', 'text', (r) => labelOf(r.changeType)],
  ['Effective', 'day', (r) => r.effectiveDate],
  ['Owner', 'text', (r) => r.owner?.name],
  ['State', 'text', (r) => humanizeState(r.state)],
];

function QueueTable({
  rows,
  roles,
  busy,
  onIssue,
  rowProps,
}: {
  rows: readonly ChangeRequestRow[];
  roles: readonly string[];
  busy: boolean;
  onIssue: (row: ChangeRequestRow, option: RequestOption) => void;
  /** The wash on the row the reader's own command changed. */
  rowProps: ReturnType<typeof useJustChanged>['rowProps'];
}): ReactNode {
  return (
    <TableWrap label="Change requests" file="above">
      <table
        className="pb-table pb-val-table"
        aria-label="Change requests"
        data-testid="change-requests-table"
      >
        <thead>
          <tr>
            <th>Position</th>
            <th>Change</th>
            <th>Summary</th>
            <th>Owner</th>
            <th>Submitted</th>
            <th>State</th>
            <th className="pb-val-actions-col">
              <span className="pb-val-actions-head">
                Actions
                <SimulatedBadge />
              </span>
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.id} {...rowProps(r.id)}>
              <td className="pb-val-position">
                <Link to="/portfolio/$id" params={{ id: r.investmentId }}>
                  {r.investmentName}
                </Link>
              </td>
              <td className="pb-val-period">
                <span>{labelOf(r.changeType)}</span>
                <span className="pb-cell-sub">
                  <span>Effective {formatDate(r.effectiveDate)}</span>
                </span>
              </td>
              <td>{r.summary}</td>
              <td className="pb-nowrap">{r.owner?.name ?? MISSING}</td>
              <td className="pb-val-period">
                <span>{r.submittedBy.name}</span>
                <span className="pb-cell-sub">
                  <span>{formatDate(r.createdAt.slice(0, 10))}</span>
                </span>
              </td>
              <td className="pb-val-state">
                <Badge tone={changeRequestTone(r.state)}>{humanizeState(r.state)}</Badge>
                {r.appliedPeriod === null ? null : (
                  <span className="pb-cell-sub">
                    Applied in <span>{formatDate(r.appliedPeriod)}</span>
                  </span>
                )}
                {r.rejectionReason === null ? null : (
                  <span className="pb-cell-sub">
                    <span>{r.rejectionReason}</span>
                  </span>
                )}
              </td>
              <td className="pb-val-actions-col" data-testid="change-request-actions">
                <CommandButtons
                  options={commandOptions(dealChangeRequestMachine, r.state, roles)}
                  busy={busy}
                  appearance="outline"
                  context={requestLabel(r)}
                  onIssue={(option) => onIssue(r, option)}
                />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </TableWrap>
  );
}

/** What the page says of the requests the check counted and the caller cannot see: how many, and that each has its exception. */
function hiddenNote(hidden: number): string {
  return hidden === 1
    ? '1 more request not applied is on a position you cannot see. It is not listed here; it has a data exception that people who can see the position work.'
    : `${hidden} more requests not applied are on positions you cannot see. They are not listed here; each has a data exception that people who can see the position work.`;
}

/**
 * The quarter-end check (M11): every request not Applied by the quarter end, each opening a data
 * exception so it appears on the exceptions list. Operations runs it; the answer stays on the
 * page until the next run. The check covers every request on the book: the ones on positions the
 * caller cannot see are counted, never listed, and the page says how many there are.
 */
function QuarterEndCard({
  roles,
  today,
  log,
}: {
  roles: readonly string[];
  today: string;
  log: ActionLog;
}): ReactNode {
  const check = useQuarterEndCheck();
  const periods = recentQuarterEnds(today, QUARTER_ENDS_OFFERED);
  // Null until a quarter is picked: the latest one offered, which follows the record's day.
  const [picked, setPicked] = useState<string | null>(null);
  const period = picked ?? periods[0] ?? '';
  const [result, setResult] = useState<QuarterEndCheckResult | null>(null);
  const blocked = blockedTitle({
    allowed: canRunQuarterEndCheck(roles),
    roles: QUARTER_END_CHECK_ROLES,
  });
  const run = (): void => {
    check.mutate(
      { periodEnd: period },
      {
        onSuccess: (answer) => {
          setResult(answer);
          const hidden = answer.hidden > 0 ? `, ${answer.hidden} more not visible to you` : '';
          log.record(
            'good',
            `Quarter-end check for ${formatDate(answer.periodEnd)}: ${plural(answer.unapplied.length, 'request')} not applied${hidden}, ${plural(answer.exceptionsOpened, 'data exception')} opened ${resultSuffix()}`,
          );
        },
        onError: (error) =>
          log.record(
            'bad',
            `Quarter-end check for ${formatDate(period)}: ${describeActionError(error)}`,
          ),
      },
    );
  };
  return (
    <Card testId="quarter-end-check">
      <SectionHeader>Quarter-end check</SectionHeader>
      <p className="pb-meta">
        Lists every request not applied by the quarter end and opens a data exception for each one
        still missing from the exceptions list. Running it again opens nothing more.
      </p>
      {/* The command follows the one field it acts on, so the two read as one row. */}
      <Toolbar>
        <Field>
          <Label htmlFor="quarter-end-period">Quarter end</Label>
          <Dropdown
            id="quarter-end-period"
            className="pb-val-filter"
            value={period === '' ? '' : formatDate(period)}
            selectedOptions={period === '' ? [] : [period]}
            onOptionSelect={(_e, d) => setPicked(d.optionValue ?? null)}
          >
            {periods.map((p) => (
              <Option key={p} value={p} text={formatDate(p)}>
                {formatDate(p)}
              </Option>
            ))}
          </Dropdown>
        </Field>
        <span className="pb-actions">
          <Button
            size="small"
            appearance="primary"
            disabled={blocked !== null || check.isPending || period === ''}
            {...(blocked === null ? {} : { title: blocked })}
            onClick={run}
          >
            Run quarter-end check
          </Button>
          {previewMode ? <SimulatedBadge /> : null}
        </span>
      </Toolbar>
      {result === null ? null : (
        <div data-testid="quarter-end-result">
          <p className="pb-notice">
            {formatDate(result.periodEnd)}: {plural(result.unapplied.length, 'request')} not
            applied, {plural(result.exceptionsOpened, 'data exception')} opened.{' '}
            <Link to="/data/exceptions" search={{}}>
              Open the exceptions queue
            </Link>
          </p>
          {result.hidden === 0 ? null : (
            <p className="pb-notice" data-testid="quarter-end-hidden">
              {hiddenNote(result.hidden)}
            </p>
          )}
          {result.unapplied.length === 0 ? (
            result.hidden === 0 ? (
              <EmptyState
                title="Every request is applied"
                detail={`No change request with an effective date on or before ${formatDate(result.periodEnd)} is still open.`}
              />
            ) : (
              <EmptyState
                title="No unapplied request on the positions you can see"
                detail={`Every change request you can see with an effective date on or before ${formatDate(result.periodEnd)} is applied or rejected.`}
              />
            )
          ) : (
            <TableWrap
              label="Unapplied change requests"
              file={tableFile('change_requests.unapplied', UNAPPLIED, result.unapplied, {
                asOf: result.periodEnd,
              })}
            >
              <table className="pb-table" aria-label="Unapplied change requests">
                <thead>
                  <tr>
                    <th>Position</th>
                    <th>Change</th>
                    <th>Effective</th>
                    <th>Owner</th>
                    <th>State</th>
                  </tr>
                </thead>
                <tbody>
                  {result.unapplied.map((r) => (
                    <tr key={r.id}>
                      <td>
                        <Link to="/portfolio/$id" params={{ id: r.investmentId }}>
                          {r.investmentName}
                        </Link>
                      </td>
                      <td>{labelOf(r.changeType)}</td>
                      <td className="pb-nowrap">{formatDate(r.effectiveDate)}</td>
                      <td>{r.owner?.name ?? MISSING}</td>
                      <td>
                        <Badge tone={changeRequestTone(r.state)}>{humanizeState(r.state)}</Badge>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </TableWrap>
          )}
        </div>
      )}
    </Card>
  );
}

type Pending =
  | { kind: 'route'; row: ChangeRequestRow }
  | { kind: 'apply'; row: ChangeRequestRow }
  | { kind: 'reject'; row: ChangeRequestRow };

function Queue({
  page,
  roles,
  users,
  today,
}: {
  page: ChangeRequestPage;
  roles: readonly string[];
  users: readonly MockUser[] | undefined;
  /** The API's day where the page could read it, else the day of this machine. */
  today: string;
}): ReactNode {
  const [address, narrowBy] = useListAddress('change_requests');
  const { state = '', position: investmentId = '' } = address;
  const [pending, setPending] = useState<Pending | null>(null);
  const [routeError, setRouteError] = useState<string | null>(null);
  const log = useActionLog();
  const wash = useJustChanged();
  const command = useChangeRequestCommand();
  const counts = requestCounts(page.items);
  const partial = page.nextCursor !== null;
  const narrow = (requests: readonly ChangeRequestRow[]): ChangeRequestRow[] =>
    filterRequests(requests, { state, investmentId });
  const rows = narrow(page.items);
  const positions = investmentOptions(page.items);
  const position = positions.find((p) => p.id === investmentId);
  const owners = ownerCandidates(users, page.items);
  // `settled` hears how the command ended: null when it went through, the refusal in words
  // otherwise (the route dialog stays open on one, so another owner can be named).
  const issue = (
    row: ChangeRequestRow,
    body: ChangeRequestCommandBody,
    settled?: (refusal: string | null) => void,
  ): void => {
    command.mutate(
      { id: row.id, body },
      {
        onSuccess: (updated) => {
          wash.mark(row.id);
          log.record(
            'good',
            `${requestLabel(updated)} is now ${humanizeState(updated.state)} ${resultSuffix()}`,
          );
          settled?.(null);
        },
        onError: (error) => {
          const why = describeActionError(error);
          log.record('bad', `${commandLabel(body.command)} for ${requestLabel(row)}: ${why}`);
          settled?.(why);
        },
      },
    );
  };
  const start = (row: ChangeRequestRow, option: RequestOption): void => {
    switch (option.command) {
      case 'route':
        setRouteError(null);
        setPending({ kind: 'route', row });
        break;
      case 'apply':
        setPending({ kind: 'apply', row });
        break;
      case 'reject':
        setPending({ kind: 'reject', row });
        break;
      case 'start':
        issue(row, { command: 'start' });
        break;
    }
  };
  const narrowed = state !== '' || investmentId !== '';
  return (
    <>
      <PageHeader title="Change requests" meta={META} />
      <ValuationTabs />
      <div ref={balanceTiles} className="pb-tiles" data-testid="change-request-tiles">
        <CountTile
          label="Submitted"
          count={counts.submitted}
          hint="Waiting for the deal team to route"
          tone={counts.submitted > 0 ? 'watch' : undefined}
          partial={partial}
        />
        <CountTile
          label="Routed"
          count={counts.routed}
          hint="With an operations owner"
          partial={partial}
        />
        <CountTile
          label="In progress"
          count={counts.inProgress}
          hint="Being applied by operations"
          partial={partial}
        />
        <CountTile
          label="Applied"
          count={counts.applied}
          hint="Applied in a quarter"
          partial={partial}
        />
      </div>
      <Card testId="change-requests-card">
        <SectionHeader aside={`${rows.length} of ${plural(page.items.length, 'request')}`}>
          Queue
        </SectionHeader>
        <ListBar
          views="/valuations/changes"
          file={
            rows.length === 0
              ? null
              : tableFile(
                  'change_requests',
                  REQUESTS,
                  async () =>
                    narrow(await everyRow([page], (cursor) => changeRequestsPage({}, cursor))),
                  underFilters('change_requests', address, {
                    state: humanizeState,
                    position: () => position?.name,
                  }),
                )
          }
        >
          <Field>
            <Label htmlFor="change-request-state">State</Label>
            <Dropdown
              id="change-request-state"
              className="pb-val-filter"
              value={state === '' ? 'All states' : humanizeState(state)}
              selectedOptions={[state]}
              onOptionSelect={(_e, d) => narrowBy({ state: d.optionValue ?? '' })}
            >
              <Option value="">All states</Option>
              {CHANGE_REQUEST_STATES.map((s) => (
                <Option key={s} value={s}>
                  {humanizeState(s)}
                </Option>
              ))}
            </Dropdown>
          </Field>
          <Field>
            <Label htmlFor="change-request-position">Position</Label>
            <Dropdown
              id="change-request-position"
              className="pb-val-filter is-wide"
              value={position?.name ?? 'All positions'}
              selectedOptions={[investmentId]}
              onOptionSelect={(_e, d) => narrowBy({ position: d.optionValue ?? '' })}
            >
              <Option value="">All positions</Option>
              {positions.map((p) => (
                <Option key={p.id} value={p.id} text={p.name}>
                  {p.name}
                </Option>
              ))}
            </Dropdown>
          </Field>
        </ListBar>
        <ActionStatus latest={log.latest} testId="change-request-action-status" />
        {rows.length === 0 ? (
          <EmptyState
            title={narrowed ? 'No requests match these filters' : 'No change requests'}
            detail={
              narrowed
                ? 'Pick another state or position.'
                : 'The deal team submits a request from the Valuations tab of a position; it appears here for routing.'
            }
            testId="change-requests-empty"
          />
        ) : (
          <QueueTable
            rows={rows}
            roles={roles}
            busy={command.isPending}
            onIssue={start}
            rowProps={wash.rowProps}
          />
        )}
        {partial ? (
          <p className="pb-meta" data-testid="change-requests-truncated">
            Showing the first {LIST_LIMIT} change requests; more exist.
          </p>
        ) : null}
      </Card>
      <div className="pb-two-col">
        <QuarterEndCard roles={roles} today={today} log={log} />
        <ActionLogCard entries={log.entries} />
      </div>
      {pending?.kind === 'route' ? (
        <RouteDialog
          subject={requestLabel(pending.row)}
          owners={owners}
          busy={command.isPending}
          error={routeError}
          onCancel={() => setPending(null)}
          onSubmit={(ownerId) =>
            issue(pending.row, { command: 'route', ownerId }, (refusal) => {
              setRouteError(refusal);
              if (refusal === null) setPending(null);
            })
          }
        />
      ) : null}
      {pending?.kind === 'apply' ? (
        <PeriodDialog
          title="Apply"
          subject={requestLabel(pending.row)}
          hint={`The quarter the change is applied in: a quarter end on or after the effective date, ${formatDate(pending.row.effectiveDate)}, and no later than the current quarter.`}
          periods={applicablePeriods(pending.row.effectiveDate, today)}
          noPeriods={`This change takes effect on ${formatDate(pending.row.effectiveDate)}, after the current quarter end, ${formatDate(containingQuarterEnd(today))}, so it cannot be applied yet.`}
          submitLabel="Apply"
          onCancel={() => setPending(null)}
          onSubmit={(appliedPeriod) => {
            issue(pending.row, { command: 'apply', appliedPeriod });
            setPending(null);
          }}
        />
      ) : null}
      {pending?.kind === 'reject' ? (
        <ReasonDialog
          title="Reject"
          subject={requestLabel(pending.row)}
          onCancel={() => setPending(null)}
          onSubmit={(reason) => {
            issue(pending.row, { command: 'reject', reason });
            setPending(null);
          }}
        />
      ) : null}
    </>
  );
}

/**
 * The deal change request queue (docs/04 M11, docs/18 section 8): every request on the positions
 * the caller can see, with the commands the signed-in roles may issue (route with an owner, start,
 * apply in a quarter, reject with a reason) and the quarter-end check for operations.
 */
export function ChangeRequestsPage(): ReactNode {
  const me = useQuery(meQuery);
  const list = useQuery({ ...changeRequestsQuery({}), placeholderData: keepPreviousData });
  // The owner picker names the operations users of the mock list, which exists only with the mock identity.
  const users = useQuery({ ...mockUsersQuery, enabled: me.data?.mockIdentity === true });
  // The API judges "the current quarter" by its own clock (a change is never applied in a quarter
  // that has not started), so the quarter ends offered follow the record's day, which data
  // health carries. One try: without it the day of this machine stands in.
  const health = useQuery({ ...dataHealthQuery, retry: false });
  if (list.isPending || health.isPending) return <PageSkeleton tiles={4} rows={6} />;
  if (list.isError) {
    return (
      <>
        <PageHeader title="Change requests" meta={META} />
        <ValuationTabs />
        <UnavailableState
          card
          error={list.error}
          subject="Change requests"
          forbidden={FORBIDDEN}
          errorTitle="Change requests unavailable"
          testId="change-requests-unavailable"
        />
      </>
    );
  }
  return (
    <Queue
      page={list.data}
      roles={me.data?.roles ?? []}
      users={users.data?.users}
      today={health.data?.asOf ?? todayIso()}
    />
  );
}
