import { useState } from 'react';
import type { ReactNode } from 'react';
import { Link } from '@tanstack/react-router';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import {
  Button,
  Checkbox,
  Dialog,
  DialogActions,
  DialogBody,
  DialogContent,
  DialogSurface,
  DialogTitle,
  Dropdown,
  Label,
  Option,
} from '@fluentui/react-components';
import { Add16Regular } from '@fluentui/react-icons';
import type {
  InvestmentPage,
  InvestmentSummary,
  ValuationBatchCommand,
  ValuationCommand,
  ValuationPage,
  ValuationRow,
  ValuationState,
  ValuationSuggestionRow,
} from '@pb/contracts';
import { latestQuarterEndOnOrBefore } from '@pb/calc';
import { latestQuarterOf, valuationMachine } from '@pb/workflows';
import { previewMode } from '../../app/env.js';
import {
  describeActionError,
  describeRefusal,
  useCreateValuation,
  usePreviewReset,
  useValuationCommand,
} from '../../app/mutations.js';
import type { ValuationCreateBody } from '../../app/mutations.js';
import { SUGGESTIONS_PATH } from '../../app/nav.js';
import { ValuationTabs } from './ValuationTabs.js';
import { suggestionsQuery } from './suggestions-api.js';
import { canReadSuggestions, SOURCE_LABEL, suggestedForQuarter } from './suggestions.js';
import {
  everyInvestmentQuery,
  LIST_LIMIT,
  meQuery,
  quarterValuationsQuery,
  valuationsQuery,
  vehiclesQuery,
} from '../../app/queries.js';
import { ListBar } from '../../components/ListBar.js';
import { ListSearch } from '../../components/ListSearch.js';
import { UnavailableState } from '../../components/UnavailableState.js';
import { TableWrap } from '../../components/TableWrap.js';
import {
  Badge,
  Card,
  CountTile,
  EmptyLine,
  EmptyState,
  Field,
  NumCell,
  PageHeader,
  PageSkeleton,
  PARTIAL_PAGE_HINT,
  RowsSkeleton,
  SectionHeader,
  SimulatedBadge,
  StatTile,
} from '../../components/ui.js';
import {
  formatDate,
  formatMoneyM,
  formatMoneyMIn,
  formatPct,
  labelOf,
  MISSING,
  plural,
} from '../../lib/format.js';
import { commandLabel, commandOptions, humanizeState, valuationTone } from '../../lib/states.js';
import type { CommandOption } from '../../lib/states.js';
import { retryUnlessUnavailable } from '../../lib/unavailable.js';
import { NO_INVESTMENT_DATE } from '../../lib/value-words.js';
import {
  describeValuationError,
  useRefreshIfVersionTaken,
  useValuationBatchCommand,
} from './api.js';
import {
  aboveVarianceFlag,
  ACTIVE_POSITIONS,
  approvedOn,
  batchLabel,
  batchPlanFor,
  batchPlans,
  currencyOf,
  filterRows,
  lastMethodOf,
  latestFirst,
  missingMarks,
  missingMarksFile,
  periodCounts,
  SOLD_POSITIONS,
  startablePositions,
  VALUATION_STATES,
  VARIANCE_TITLE,
  VERSIONS_FILE,
  versionLabel,
} from './board.js';
import type { BatchPlan } from './board.js';
import { NewValuationDialog } from './NewValuation.js';
import {
  ActionLogCard,
  ActionStatus,
  CommandButtons,
  ReasonDialog,
} from '../../components/WorkflowActions.js';
import { resultSuffix, useActionLog } from '../../lib/workflow.js';
import type { ActionLog } from '../../lib/workflow.js';
import { AddFilesLine } from '../book/AddFilesLine.js';
import './valuations.css';
import { balanceTiles } from '../../lib/tiles.js';
import { dialogSurfaceMotion, useJustChanged, useReducedMotion } from '../../components/motion.js';
import { useListAddress } from '../../lib/list-address.js';
import { useNarrowScreen } from '../../lib/media.js';
import { tableFile, underFilters } from '../../lib/table-file.js';

type ValuationOption = CommandOption<ValuationState, ValuationCommand>;

const GATE = 'Reports read Locked valuations only.';

/** The board's rule, one quiet line at the top of the tab, with what the preview does not do. */
function Gate(): ReactNode {
  return (
    <p className="pb-meta pb-tab-rule" data-testid="valuation-gate">
      {GATE}
      {previewMode
        ? ' In this preview, simulated changes do not recalculate NAV, MOIC or IRR.'
        : null}
    </p>
  );
}

/**
 * The change against the prior Locked mark. A change above the variance flag carries a watch dot
 * in a fixed slot before the figure, so every percentage keeps one right edge; the word is for a
 * screen reader and the flag's rule is in the slot's title.
 */
function ChangeCell({ changePct }: { changePct: string | null }): ReactNode {
  const text = formatPct(changePct);
  if (!aboveVarianceFlag(changePct)) return <NumCell>{text}</NumCell>;
  return (
    <td className="num">
      <span className="pb-val-flag" title={VARIANCE_TITLE}>
        <span className="pb-val-flag-dot" aria-hidden="true" />
        <span className="pb-visually-hidden">Variance</span>
      </span>
      {text}
    </td>
  );
}

/** The commands that step back on the board: quiet, so the one that moves a version on reads first. */
const BACK: readonly ValuationCommand[] = ['sendBack', 'reopen'];

function VersionTable({
  rows,
  roles,
  plans,
  selected,
  busy,
  onToggle,
  onIssue,
  rowProps,
}: {
  rows: readonly ValuationRow[];
  roles: readonly string[];
  plans: readonly BatchPlan[];
  selected: ReadonlySet<string>;
  busy: boolean;
  onToggle: (id: string, checked: boolean) => void;
  onIssue: (row: ValuationRow, option: ValuationOption) => void;
  /** The wash on the row the reader's own command changed. */
  rowProps: ReturnType<typeof useJustChanged>['rowProps'];
}): ReactNode {
  const selectable = plans.length > 0;
  // On a phone the key figures come straight after the position, the first columns the held
  // position column reveals; on a wider screen they read prior, current, change.
  const narrow = useNarrowScreen();
  const figuresFirst = narrow;
  const head = {
    period: <th key="period">Period</th>,
    state: <th key="state">State</th>,
    prior: (
      <th key="prior" className="num">
        Prior fair value
      </th>
    ),
    fair: (
      <th key="fair" className="num">
        Fair value
      </th>
    ),
    change: (
      <th key="change" className="num">
        Change
      </th>
    ),
  };
  return (
    <TableWrap label="Valuations" file="above">
      <table className="pb-table pb-val-table" aria-label="Valuations">
        <thead>
          <tr>
            {selectable ? (
              <th className="pb-val-select">
                <span className="pb-visually-hidden">Select</span>
              </th>
            ) : null}
            <th>Position</th>
            {figuresFirst
              ? [head.fair, head.change, head.prior, head.period, head.state]
              : [head.period, head.state, head.prior, head.fair, head.change]}
            <th className="pb-val-actions-col">
              <span className="pb-val-actions-head">
                Actions
                <SimulatedBadge />
              </span>
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => {
            const plan = batchPlanFor(row, plans);
            const cell = {
              period: (
                <td key="period" className="pb-val-period">
                  <Link to="/valuations/$id" params={{ id: row.id }}>
                    {formatDate(row.periodEnd)}
                  </Link>
                  <span className="pb-cell-sub">
                    <span>v{row.version}</span>
                    <span>{labelOf(row.method)}</span>
                  </span>
                  {/* A sponsor that closes its books a few days early still reports for the quarter. */}
                  {row.periodEnd === row.quarterEnd ? null : (
                    <span className="pb-cell-sub">
                      In the quarter to {formatDate(row.quarterEnd)}
                    </span>
                  )}
                </td>
              ),
              state: (
                <td key="state" className="pb-val-state">
                  <Badge tone={valuationTone(row.state)}>{humanizeState(row.state)}</Badge>
                  {row.approvedAt === null ? null : (
                    <span className="pb-cell-sub">
                      Approved <span>{approvedOn(row.approvedAt)}</span>
                    </span>
                  )}
                </td>
              ),
              // The prior is the Locked mark of the quarter before alone, so the reason says that
              // much: an older Locked mark may exist.
              prior:
                row.priorFairValue === null ? (
                  <td key="prior" className="num is-missing">
                    <span aria-hidden="true">{MISSING}</span>
                    <span className="pb-cell-sub">No Locked mark for the quarter before</span>
                  </td>
                ) : (
                  <NumCell key="prior">
                    {formatMoneyMIn(row.priorFairValue, currencyOf(row))}
                  </NumCell>
                ),
              fair: <NumCell key="fair">{formatMoneyMIn(row.fairValue, currencyOf(row))}</NumCell>,
              change: <ChangeCell key="change" changePct={row.changePct} />,
            };
            return (
              <tr key={row.id} {...rowProps(row.id)}>
                {selectable ? (
                  <td className="pb-val-select">
                    {plan === undefined ? null : (
                      <Checkbox
                        aria-label={`Select ${versionLabel(row)}`}
                        data-testid={`valuation-batch-select-${row.id}`}
                        checked={selected.has(row.id)}
                        disabled={busy}
                        onChange={(_e, d) => onToggle(row.id, d.checked === true)}
                      />
                    )}
                  </td>
                ) : null}
                <td className="pb-val-position">
                  <Link to="/portfolio/$id" params={{ id: row.investmentId }}>
                    {row.companyName}
                  </Link>
                  <span className="pb-cell-sub">
                    <span className="pb-key">{row.investmentNumber}</span>
                    <span>{row.vehicleName}</span>
                  </span>
                </td>
                {figuresFirst
                  ? [cell.fair, cell.change, cell.prior, cell.period, cell.state]
                  : [cell.period, cell.state, cell.prior, cell.fair, cell.change]}
                <td className="pb-val-actions-col">
                  <CommandButtons
                    options={commandOptions(valuationMachine, row.state, roles)}
                    busy={busy}
                    appearance="outline"
                    quiet={BACK}
                    context={versionLabel(row)}
                    onIssue={(option) => onIssue(row, option)}
                  />
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </TableWrap>
  );
}

/**
 * The batch approval screen's bar (docs/04 M10): how many versions are selected and, per batch
 * command the roles may run, the button that sends them together. A button needs at least one
 * selected version in its starting state and says so while it has none.
 */
function BatchBar({
  plans,
  selected,
  rows,
  busy,
  onRun,
  onClear,
}: {
  plans: readonly BatchPlan[];
  selected: ReadonlySet<string>;
  rows: readonly ValuationRow[];
  busy: boolean;
  onRun: (plan: BatchPlan, ids: string[]) => void;
  onClear: () => void;
}): ReactNode {
  return (
    <div className="pb-val-batch" data-testid="valuation-batch-bar">
      <span className="pb-meta">{plural(selected.size, 'version')} selected</span>
      {plans.map((plan) => {
        const ids = rows
          .filter((r) => selected.has(r.id) && r.state === plan.from)
          .map((r) => r.id);
        const title =
          ids.length === 0
            ? `Select at least one ${humanizeState(plan.from)} version`
            : `${commandLabel(plan.command)} ${plural(ids.length, 'version')} to ${humanizeState(plan.to)}`;
        return (
          <Button
            key={plan.command}
            size="small"
            appearance="primary"
            disabled={ids.length === 0 || busy}
            title={title}
            onClick={() => onRun(plan, ids)}
          >
            {batchLabel(plan.command)}
            {ids.length === 0 ? '' : ` (${ids.length})`}
          </Button>
        );
      })}
      <Button
        size="small"
        appearance="subtle"
        disabled={selected.size === 0 || busy}
        onClick={onClear}
      >
        Clear selection
      </Button>
    </div>
  );
}

type MarksStatus =
  | { kind: 'loading' }
  | { kind: 'error'; error: unknown }
  | { kind: 'truncated' }
  | { kind: 'ready'; missing: InvestmentSummary[] };

/** The versions the board counts and lists, and whether they are all there are of the quarter. */
interface QuarterVersions {
  rows: readonly ValuationRow[];
  read: 'whole' | 'loading' | 'partial';
}

/**
 * The versions of the quarter shown. A book with some years of values, or with many positions,
 * holds more of them than the first page of the list: then the quarter is read by itself, all of
 * it. Until it is here, and when it cannot be read, the first page is what there is to show.
 */
function useQuarterVersions(page: ValuationPage, period: string | undefined): QuarterVersions {
  const isAll = page.nextCursor === null;
  const quarter = useQuery({
    ...quarterValuationsQuery(period ?? ''),
    enabled: !isAll && period !== undefined,
  });
  if (isAll) return { rows: page.items, read: 'whole' };
  if (quarter.data !== undefined) return { rows: quarter.data.items, read: 'whole' };
  return { rows: page.items, read: quarter.isError ? 'partial' : 'loading' };
}

/** Missing marks need every version of the quarter and every active position; a part would invent gaps. */
function marksStatus(
  active: {
    data: Pick<InvestmentPage, 'items'> | undefined;
    error: unknown;
    isError: boolean;
  },
  versions: QuarterVersions,
  period: string,
): MarksStatus {
  if (active.data === undefined) {
    return active.isError ? { kind: 'error', error: active.error } : { kind: 'loading' };
  }
  if (versions.read === 'loading') return { kind: 'loading' };
  if (versions.read === 'partial') return { kind: 'truncated' };
  return { kind: 'ready', missing: missingMarks(active.data.items, versions.rows, period) };
}

function marksTile(status: MarksStatus, period: string): ReactNode {
  switch (status.kind) {
    case 'loading':
      return <StatTile label="Missing marks" value={MISSING} hint="Loading active positions" />;
    case 'error':
      return (
        <StatTile label="Missing marks" value={MISSING} hint="Active positions could not load" />
      );
    case 'truncated':
      return <StatTile label="Missing marks" value={MISSING} hint={PARTIAL_PAGE_HINT} />;
    case 'ready':
      return (
        <StatTile
          label="Missing marks"
          value={String(status.missing.length)}
          hint={`Active positions with no version for ${formatDate(period)}`}
          tone={status.missing.length > 0 ? 'watch' : undefined}
        />
      );
  }
}

/** The mark suggested for a position with no version for the quarter, as a link to its workings. */
function SuggestedCell({
  suggestion,
  companyName,
}: {
  suggestion: ValuationSuggestionRow | undefined;
  companyName: string;
}): ReactNode {
  if (suggestion === undefined)
    return (
      <td>
        <span className="pb-meta">{MISSING}</span>
      </td>
    );
  return (
    <td>
      <Link to={SUGGESTIONS_PATH} search={{ id: suggestion.id }}>
        {suggestion.suggestedValue === null
          ? 'Not calculable'
          : formatMoneyM(suggestion.suggestedValue)}
        {/* The figure a person sees starts the link's name; the rest says what it is, for a reader who cannot see the column. */}
        <span className="pb-visually-hidden">, suggested mark for {companyName}</span>
      </Link>
      <span className="pb-cell-sub">{SOURCE_LABEL[suggestion.basis]}</span>
    </td>
  );
}

function MissingMarksCard({
  status,
  period,
  canStart,
  suggested,
  suggestedError,
  suggestedTruncated,
  onStart,
}: {
  status: MarksStatus;
  period: string;
  canStart: boolean;
  /** The Open suggestion of each position for this quarter; null when the reader is shown none. */
  suggested: ReadonlyMap<string, ValuationSuggestionRow> | null;
  /** Why the suggested marks could not be read, for a role that reads them; null otherwise. */
  suggestedError: unknown;
  /** True when more open suggestions exist for the quarter than the one page read holds. */
  suggestedTruncated: boolean;
  onStart: (investmentId: string) => void;
}): ReactNode {
  let body: ReactNode;
  switch (status.kind) {
    case 'loading':
      body = <RowsSkeleton rows={3} label="Loading active positions" />;
      break;
    case 'error':
      body = <UnavailableState inline error={status.error} subject="Active positions" />;
      break;
    case 'truncated':
      body = (
        <EmptyLine
          title="Missing marks need the full lists"
          detail="Not every version of this quarter could be read, so a position could have one that is not shown here. The list is not shown rather than guessed."
        />
      );
      break;
    case 'ready':
      body =
        status.missing.length === 0 ? (
          <p className="pb-meta" data-testid="missing-marks-none">
            Every active position has at least one valuation version for {formatDate(period)}.
          </p>
        ) : (
          <TableWrap
            label="Missing marks"
            file={tableFile(
              'valuations.missing',
              missingMarksFile(period, suggested),
              status.missing,
              { asOf: period },
            )}
          >
            <table className="pb-table" aria-label="Missing marks">
              <thead>
                <tr>
                  <th>Inv #</th>
                  <th>Company</th>
                  <th>Vehicle</th>
                  {suggested === null ? null : <th>Suggested</th>}
                  {canStart ? <th>Action</th> : null}
                </tr>
              </thead>
              <tbody>
                {status.missing.map((p) => (
                  <tr key={p.id}>
                    <td>
                      <span className="pb-key">{p.investmentNumber}</span>
                    </td>
                    <td>
                      <Link to="/portfolio/$id" params={{ id: p.id }}>
                        {p.companyName}
                      </Link>
                      {p.entryDate > period ? (
                        <span className="pb-cell-sub">
                          {NO_INVESTMENT_DATE}. Give it first if the position was held then.
                        </span>
                      ) : null}
                    </td>
                    <td className="pb-col-text">{p.vehicleName}</td>
                    {suggested === null ? null : (
                      <SuggestedCell suggestion={suggested.get(p.id)} companyName={p.companyName} />
                    )}
                    {canStart ? (
                      <td>
                        {p.entryDate > period ? null : (
                          <Button
                            size="small"
                            appearance="outline"
                            aria-label={`Start valuation, ${p.companyName}`}
                            onClick={() => onStart(p.id)}
                          >
                            Start valuation
                          </Button>
                        )}
                      </td>
                    ) : null}
                  </tr>
                ))}
              </tbody>
            </table>
          </TableWrap>
        );
      break;
  }
  return (
    <Card testId="missing-marks">
      <SectionHeader aside={formatDate(period)}>Missing marks</SectionHeader>
      {body}
      {/* The column is left out when its read failed, and the card says so: never a silent gap. */}
      {suggestedError === null || status.kind !== 'ready' || status.missing.length === 0 ? null : (
        <UnavailableState
          inline
          error={suggestedError}
          subject="Suggested marks"
          testId="missing-marks-suggested-unavailable"
        />
      )}
      {suggestedTruncated ? (
        <p className="pb-meta" data-testid="missing-marks-suggested-truncated">
          Showing the suggested marks of the first {LIST_LIMIT} open suggestions for this quarter;
          more exist.
        </p>
      ) : null}
    </Card>
  );
}

function ResetPreviewDialog({
  onCancel,
  onConfirm,
}: {
  onCancel: () => void;
  onConfirm: () => void;
}): ReactNode {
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
        <DialogBody>
          <DialogTitle>Reset preview</DialogTitle>
          <DialogContent className="pb-dialog-content">
            <p>Forget every simulated change in this page session?</p>
            <p className="pb-meta">
              The board returns to the recorded synthetic data. Nothing was saved or audited.
            </p>
          </DialogContent>
          <DialogActions>
            <Button appearance="secondary" onClick={onCancel}>
              Cancel
            </Button>
            <Button appearance="primary" onClick={onConfirm}>
              Forget changes
            </Button>
          </DialogActions>
        </DialogBody>
      </DialogSurface>
    </Dialog>
  );
}

interface Pending {
  row: ValuationRow;
  option: ValuationOption;
}

interface BoardActions {
  issue: (row: ValuationRow, option: ValuationOption, reason?: string) => void;
  createDraft: (body: ValuationCreateBody, position: InvestmentSummary) => void;
  runBatch: (
    command: ValuationBatchCommand,
    ids: string[],
    rows: readonly ValuationRow[],
    onDone: () => void,
  ) => void;
  resetPreview: () => void;
  busy: boolean;
}

/**
 * Commands, the batch, the new valuation form and the preview reset, each reporting into one
 * action log; `mark` washes the row a single command changed or created.
 */
function useBoardActions(log: ActionLog, mark: (id: string) => void): BoardActions {
  const command = useValuationCommand();
  const batch = useValuationBatchCommand();
  const create = useCreateValuation();
  const reset = usePreviewReset();
  // A create or a reopen that lost the race for a version number: the other version exists, so
  // the board is read again and the message says to continue with it.
  const refreshIfVersionTaken = useRefreshIfVersionTaken();
  const issue = (row: ValuationRow, option: ValuationOption, reason?: string): void => {
    command.mutate(
      {
        id: row.id,
        body:
          reason === undefined ? { command: option.command } : { command: option.command, reason },
      },
      {
        onSuccess: (updated) => {
          mark(row.id);
          log.record(
            'good',
            `${versionLabel(updated)} is now ${humanizeState(updated.state)} ${resultSuffix()}`,
          );
        },
        onError: (error) => {
          refreshIfVersionTaken(error);
          log.record(
            'bad',
            `${commandLabel(option.command)} for ${versionLabel(row)}: ${describeValuationError(error)}`,
          );
        },
      },
    );
  };
  const createDraft = (body: ValuationCreateBody, position: InvestmentSummary): void => {
    create.mutate(body, {
      onSuccess: (created) => {
        mark(created.id);
        log.record(
          'good',
          `Draft valuation created for ${created.companyName}, ${formatDate(created.periodEnd)} ${resultSuffix()}`,
        );
      },
      onError: (error) => {
        refreshIfVersionTaken(error);
        log.record(
          'bad',
          `New valuation for ${position.companyName}, ${formatDate(body.periodEnd)}: ${describeValuationError(error)}`,
        );
      },
    });
  };
  // One entry per version (its new state, or the rule that refused it), then the summary on top.
  const runBatch: BoardActions['runBatch'] = (command, ids, rows, onDone) => {
    const label = (id: string): string => {
      const row = rows.find((r) => r.id === id);
      return row === undefined ? id : versionLabel(row);
    };
    batch.mutate(
      { command, ids },
      {
        onSuccess: ({ results }) => {
          let done = 0;
          for (const r of results) {
            if (r.ok && r.state !== undefined) {
              done += 1;
              log.record(
                'good',
                `${label(r.id)} is now ${humanizeState(r.state)} ${resultSuffix()}`,
              );
            } else {
              const why =
                r.problem === undefined
                  ? 'The action failed.'
                  : describeRefusal(r.problem.status, r.problem.detail);
              log.record('bad', `${commandLabel(command)} for ${label(r.id)}: ${why}`);
            }
          }
          const refused = results.length - done;
          log.record(
            refused === 0 ? 'good' : 'bad',
            `${commandLabel(command)} on ${plural(results.length, 'version')}: ${done} done, ${refused} refused.`,
          );
          onDone();
        },
        onError: (error) =>
          log.record(
            'bad',
            `${commandLabel(command)} on ${plural(ids.length, 'version')}: ${describeActionError(error)}`,
          ),
      },
    );
  };
  const resetPreview = (): void => {
    reset.mutate(undefined, {
      onSuccess: () =>
        log.record(
          'good',
          'Preview reset. Every simulated change in this page session is forgotten.',
        ),
      onError: (error) => log.record('bad', `Reset preview: ${describeActionError(error)}`),
    });
  };
  return {
    issue,
    createDraft,
    runBatch,
    resetPreview,
    busy: command.isPending || batch.isPending || create.isPending || reset.isPending,
  };
}

function Board({ page, roles }: { page: ValuationPage; roles: readonly string[] }): ReactNode {
  const active = useQuery({
    ...everyInvestmentQuery(ACTIVE_POSITIONS),
    placeholderData: keepPreviousData,
    retry: retryUnlessUnavailable,
  });
  const vehicles = useQuery({
    ...vehiclesQuery,
    placeholderData: keepPreviousData,
    retry: retryUnlessUnavailable,
  });
  const isOps = roles.includes('operations');
  // Read for whoever may start a version, for the form alone: the board counts those held.
  const sold = useQuery({
    ...everyInvestmentQuery(SOLD_POSITIONS),
    enabled: isOps,
    placeholderData: keepPreviousData,
    retry: retryUnlessUnavailable,
  });
  const [address, narrowBy] = useListAddress('valuations');
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());
  const [reasonFor, setReasonFor] = useState<Pending | null>(null);
  const [newFor, setNewFor] = useState<{ investmentId: string | null } | null>(null);
  const [confirmReset, setConfirmReset] = useState(false);
  // The suggested marks are read for the roles that read suggestions and for nobody else.
  const reader = canReadSuggestions(roles);
  const log = useActionLog();
  const wash = useJustChanged();
  const actions = useBoardActions(log, wash.mark);

  const plans = batchPlans(roles);
  const activeItems = active.data?.items ?? [];
  // A quarter has no version until its first valuation is started, and it is started here: the
  // last quarter that ended is offered from its first day on, the board opens on what is there,
  // the latest quarter and not the day a deal was bought and valued on after it.
  const onRecord = latestFirst([...page.periods, ...page.items.map((r) => r.quarterEnd)]);
  const ended = latestQuarterEndOnOrBefore(page.asOf);
  const periods =
    onRecord.length > 0 || activeItems.length > 0 ? latestFirst([...onRecord, ended]) : [];
  const period =
    address.period !== undefined && periods.includes(address.period)
      ? address.period
      : (latestQuarterOf(onRecord) ?? periods[0]);
  // The open suggestions of the quarter shown and of no other, so the one page read holds that
  // quarter's alone.
  const suggestions = useQuery({
    ...suggestionsQuery({ periodEnd: period }),
    enabled: reader && period !== undefined,
  });
  const versions = useQuarterVersions(page, period);
  const soldItems = sold.data?.items ?? [];
  // The form offers the positions a version may start for; without every version of the quarter
  // that cannot be told, so every position is offered and the write decides.
  const startable = (items: readonly InvestmentSummary[]): readonly InvestmentSummary[] =>
    versions.read === 'whole' ? startablePositions(items, versions.rows, period ?? '') : items;
  const positions = startable(activeItems);
  const soldPositions = startable(soldItems);
  const noneOpen =
    missingMarks(activeItems, versions.rows, period ?? '').length === 0
      ? `Every active position has a version for ${formatDate(period)}`
      : 'Each position under Missing marks needs its investment date first';
  const newTitle =
    activeItems.length + soldItems.length === 0
      ? 'No active position to value yet'
      : positions.length + soldPositions.length === 0
        ? noneOpen
        : undefined;
  const clearSelection = (): void => setSelected(new Set());

  const newBlocked = isOps && newTitle !== undefined;
  const header = (
    <PageHeader
      title="Valuations"
      meta={`As of ${formatDate(page.asOf)}`}
      actions={
        isOps || previewMode ? (
          <span className="pb-actions pb-val-head-actions">
            {isOps ? (
              // Why New valuation is not offered, in words under it as well as in its title.
              <span className="pb-command-item">
                <Button
                  appearance="primary"
                  icon={<Add16Regular />}
                  disabled={newTitle !== undefined || period === undefined || actions.busy}
                  {...(newTitle === undefined ? {} : { title: newTitle })}
                  {...(newBlocked ? { 'aria-describedby': 'valuation-new-blocked' } : {})}
                  onClick={() => setNewFor({ investmentId: null })}
                >
                  New valuation
                </Button>
                {newBlocked ? (
                  <span className="pb-meta pb-command-reason" id="valuation-new-blocked">
                    {newTitle}
                  </span>
                ) : null}
              </span>
            ) : null}
            {previewMode ? (
              <span className="pb-val-reset">
                <Button
                  appearance="secondary"
                  disabled={actions.busy}
                  onClick={() => setConfirmReset(true)}
                >
                  Reset preview
                </Button>
                <SimulatedBadge />
              </span>
            ) : null}
          </span>
        ) : undefined
      }
    />
  );

  if (period === undefined) {
    return (
      <>
        {header}
        <ValuationTabs />
        <Gate />
        <Card>
          <EmptyState
            title="No valuations yet"
            detail="Valuation versions appear here once a position has a value on record."
          />
          <AddFilesLine />
        </Card>
      </>
    );
  }

  const counts = periodCounts(versions.rows, period);
  const isLoading = versions.read === 'loading';
  const counted = (label: string, count: number, hint: string): ReactNode =>
    isLoading ? (
      <StatTile label={label} value={MISSING} hint="Loading the quarter" />
    ) : (
      <CountTile label={label} count={count} hint={hint} partial={versions.read === 'partial'} />
    );
  const forPeriod = versions.rows.filter((r) => r.quarterEnd === period).length;
  // A version names its vehicle and not its id, so the address's vehicle is read from the list.
  const vehicle = vehicles.data?.items.find((v) => v.id === address.vehicle);
  const isNaming = address.vehicle !== undefined && vehicles.isPending;
  const rows = filterRows(versions.rows, {
    period,
    state: address.state,
    vehicle: address.vehicle === undefined ? undefined : (vehicle?.name ?? ''),
    q: address.q,
  });
  const marks = marksStatus(active, versions, period);
  const start = (row: ValuationRow, option: ValuationOption): void => {
    if (option.needsReason) setReasonFor({ row, option });
    else actions.issue(row, option);
  };
  const toggle = (id: string, checked: boolean): void =>
    setSelected((prev) => {
      const next = new Set(prev);
      if (checked) next.add(id);
      else next.delete(id);
      return next;
    });

  return (
    <>
      {header}
      <ValuationTabs />
      <Gate />
      <div ref={balanceTiles} className="pb-tiles" data-testid="valuation-tiles">
        {counted('Locked', counts.locked, 'Read by reports')}
        {counted('In flight', counts.inFlight, 'Draft, Ops prepared or Deal team approved')}
        {counted('Reopened', counts.reopened, 'Reopened after Locked')}
        {marksTile(marks, period)}
      </div>
      {isOps && period !== ended && !onRecord.includes(ended) ? (
        <p className="pb-notice" data-testid="valuation-quarter-ended">
          The quarter ended {formatDate(ended)} has no valuation on record yet.{' '}
          <Button size="small" onClick={() => narrowBy({ period: ended })}>
            Open it
          </Button>
        </p>
      ) : null}
      <Card testId="valuation-board">
        <SectionHeader
          aside={
            isLoading
              ? formatDate(period)
              : `${rows.length} of ${plural(forPeriod, 'version')} for ${formatDate(period)}`
          }
        >
          Versions
        </SectionHeader>
        <ListBar
          views="/valuations"
          file={
            rows.length === 0
              ? null
              : tableFile('valuations', VERSIONS_FILE, rows, {
                  // The quarter is said whether it was chosen or is the one the board opens on.
                  ...underFilters(
                    'valuations',
                    { ...address, period },
                    { state: humanizeState, vehicle: () => vehicle?.name },
                  ),
                  asOf: page.asOf,
                })
          }
          // A part of a quarter is no file of it.
          busy={versions.read !== 'whole'}
        >
          <Field>
            <Label htmlFor="valuation-period">Period</Label>
            <Dropdown
              id="valuation-period"
              className="pb-val-filter"
              value={formatDate(period)}
              selectedOptions={[period]}
              onOptionSelect={(_e, d) => {
                if (d.optionValue !== undefined) {
                  narrowBy({ period: d.optionValue });
                  clearSelection();
                }
              }}
            >
              {periods.map((p) => (
                <Option key={p} value={p}>
                  {formatDate(p)}
                </Option>
              ))}
            </Dropdown>
          </Field>
          <Field>
            <Label htmlFor="valuation-state">State</Label>
            <Dropdown
              id="valuation-state"
              className="pb-val-filter"
              value={address.state === undefined ? 'All states' : humanizeState(address.state)}
              selectedOptions={[address.state ?? '']}
              onOptionSelect={(_e, d) => narrowBy({ state: d.optionValue ?? '' })}
            >
              <Option value="">All states</Option>
              {VALUATION_STATES.map((s) => (
                <Option key={s} value={s}>
                  {humanizeState(s)}
                </Option>
              ))}
            </Dropdown>
          </Field>
          <Field>
            <Label htmlFor="valuation-vehicle">Vehicle</Label>
            <Dropdown
              id="valuation-vehicle"
              className="pb-val-filter is-wide"
              value={
                address.vehicle === undefined ? 'All vehicles' : (vehicle?.name ?? 'One vehicle')
              }
              selectedOptions={[address.vehicle ?? '']}
              onOptionSelect={(_e, d) => narrowBy({ vehicle: d.optionValue ?? '' })}
            >
              <Option value="">All vehicles</Option>
              {vehicles.data?.items.map((v) => (
                <Option key={v.id} value={v.id}>
                  {v.name}
                </Option>
              ))}
            </Dropdown>
          </Field>
          <ListSearch
            label="Search"
            className="pb-val-filter"
            words={address.q}
            narrowBy={narrowBy}
            placeholder="Inv # or company"
          />
        </ListBar>
        <ActionStatus latest={log.latest} testId="valuation-action-status" />
        {plans.length > 0 && rows.length > 0 ? (
          <BatchBar
            plans={plans}
            selected={selected}
            rows={rows}
            busy={actions.busy}
            onRun={(plan, ids) => actions.runBatch(plan.command, ids, rows, clearSelection)}
            onClear={clearSelection}
          />
        ) : null}
        {isLoading || isNaming ? (
          <RowsSkeleton rows={8} label="Loading the versions of the quarter" />
        ) : rows.length === 0 ? (
          <EmptyState
            title={
              forPeriod === 0 ? 'No versions for this period' : 'No versions match these filters'
            }
            detail={
              forPeriod === 0
                ? 'Pick another period, or start a valuation from the missing marks below.'
                : 'Clear the search, or pick another state or vehicle.'
            }
          />
        ) : (
          <VersionTable
            rows={rows}
            roles={roles}
            plans={plans}
            selected={selected}
            busy={actions.busy}
            onToggle={toggle}
            onIssue={start}
            rowProps={wash.rowProps}
          />
        )}
        {versions.read === 'partial' ? (
          <p className="pb-meta" data-testid="valuations-truncated">
            Showing the first {LIST_LIMIT} valuation versions; more exist.
          </p>
        ) : null}
      </Card>
      <div className="pb-two-col">
        <MissingMarksCard
          status={marks}
          period={period}
          canStart={isOps}
          suggested={
            reader && suggestions.data !== undefined
              ? suggestedForQuarter(suggestions.data.items, period)
              : null
          }
          suggestedError={reader && suggestions.isError ? suggestions.error : null}
          suggestedTruncated={
            suggestions.data !== undefined && suggestions.data.nextCursor !== null
          }
          onStart={(investmentId) => setNewFor({ investmentId })}
        />
        <ActionLogCard entries={log.entries} />
      </div>
      {reasonFor !== null ? (
        <ReasonDialog
          title={commandLabel(reasonFor.option.command)}
          subject={versionLabel(reasonFor.row)}
          onCancel={() => setReasonFor(null)}
          onSubmit={(reason) => {
            actions.issue(reasonFor.row, reasonFor.option, reason);
            setReasonFor(null);
          }}
        />
      ) : null}
      {newFor !== null ? (
        <NewValuationDialog
          positions={positions}
          sold={soldPositions}
          period={period}
          methodFor={(id) => lastMethodOf([...versions.rows, ...page.items], id)}
          initialInvestmentId={newFor.investmentId}
          onCancel={() => setNewFor(null)}
          onSubmit={(body, position) => {
            actions.createDraft(body, position);
            setNewFor(null);
          }}
        />
      ) : null}
      {confirmReset ? (
        <ResetPreviewDialog
          onCancel={() => setConfirmReset(false)}
          onConfirm={() => {
            actions.resetPreview();
            setConfirmReset(false);
          }}
        />
      ) : null}
    </>
  );
}

/**
 * The valuation batch screen (docs/04 M10, docs/18 section 1): every version for a period with its
 * state, the change against the prior Locked mark, the commands the signed-in roles may issue and,
 * for the deal team and approvers, the batch approval of the versions they select.
 */
export function ValuationsPage(): ReactNode {
  const me = useQuery(meQuery);
  const board = useQuery({ ...valuationsQuery({}), placeholderData: keepPreviousData });
  if (board.isPending) return <PageSkeleton tiles={4} rows={8} />;
  if (board.isError) {
    return (
      <>
        <PageHeader title="Valuations" />
        <ValuationTabs />
        <Gate />
        <UnavailableState
          card
          error={board.error}
          subject="The valuation board"
          errorTitle="Valuation board unavailable"
          testId="valuations-unavailable"
        />
      </>
    );
  }
  return <Board page={board.data} roles={me.data?.roles ?? []} />;
}
