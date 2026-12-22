import { useState } from 'react';
import type { ReactNode } from 'react';
import { Link } from '@tanstack/react-router';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Button, Dropdown, Input, Label, Option } from '@fluentui/react-components';
import { ArrowDownload16Regular } from '@fluentui/react-icons';
import type { MonitoringBoard, MonitoringBoardRow } from '@pb/contracts';
import { describeActionError } from '../../app/mutations.js';
import { PORTFOLIO_TABS } from '../../app/nav.js';
import {
  fetchMonitoringExport,
  investmentsQuery,
  LIST_LIMIT,
  monitoringBoardQuery,
} from '../../app/queries.js';
import type { MonitoringBoardFilters } from '../../app/queries.js';
import { freshness } from '../../components/marks/geometry.js';
import { Postmark } from '../../components/marks/Postmark.js';
import { UnavailableState } from '../../components/UnavailableState.js';
import {
  Badge,
  Card,
  EmptyState,
  Field,
  NumCell,
  PageHeader,
  PageSkeleton,
  SectionHeader,
  StatTile,
  TableWrap,
  TabNav,
  Toolbar,
} from '../../components/ui.js';
import { ActionStatus } from '../../components/WorkflowActions.js';
import { formatDate, labelOf, MISSING, plural } from '../../lib/format.js';
import { expectedStatusTone, runStateTone, runStateWord } from '../../lib/states.js';
import { balanceTiles } from '../../lib/tiles.js';
import { retryUnlessUnavailable } from '../../lib/unavailable.js';
import { useActionLog } from '../../lib/workflow.js';
import { AddFilesLine } from '../book/AddFilesLine.js';
import { POSITIONS } from '../book/nothing-on-record.js';
import { waitingCasesQuery } from '../deal/underwriting-api.js';
import {
  ageLabel,
  approvalTone,
  approvalWord,
  approvedOnText,
  csvRowCount,
  documentStatusWord,
  downloadText,
  DUE_DAYS_AFTER_QUARTER_END,
  everyPage,
  exportFileName,
  exportResult,
  flagsText,
  isAsOfDate,
  MONITORING_META,
  periodOptions,
  quarterLabel,
  thresholdsLine,
} from './monitoring.js';
import { WaitingCases } from './WaitingCases.js';
import './monitoring.css';

function Tiles({ counts }: { counts: MonitoringBoard['counts'] }): ReactNode {
  return (
    <div ref={balanceTiles} className="pb-tiles" data-testid="monitoring-tiles">
      <StatTile
        label="Expected"
        value={String(counts.expected)}
        hint="Not yet due, or within the grace period"
      />
      <StatTile
        label="Received"
        value={String(counts.received)}
        hint="A report is on file for the quarter"
        tone={counts.received > 0 ? 'good' : undefined}
      />
      <StatTile
        label="Late"
        value={String(counts.late)}
        hint="Past the grace period after the due date"
        tone={counts.late > 0 ? 'watch' : undefined}
      />
      <StatTile
        label="Missing"
        value={String(counts.missing)}
        hint="Past the missing threshold"
        tone={counts.missing > 0 ? 'bad' : undefined}
      />
      <StatTile
        label="In review"
        value={String(counts.inReview)}
        hint="An extraction run awaits approval"
        tone={counts.inReview > 0 ? 'watch' : undefined}
      />
      <StatTile
        label="Approved"
        value={String(counts.approved)}
        hint="Figures promoted into the record"
        tone={counts.approved > 0 ? 'good' : undefined}
      />
    </div>
  );
}

/** The expected report's status as a dot and a word; the word opens the document when one is on file. */
function ReportCell({ row }: { row: MonitoringBoardRow }): ReactNode {
  const word = documentStatusWord(row.documentStatus);
  const badge = <Badge tone={expectedStatusTone(row.documentStatus)}>{word}</Badge>;
  return (
    <td className="pb-nowrap">
      {row.documentId === null ? (
        badge
      ) : (
        <Link
          to="/documents/$id"
          params={{ id: row.documentId }}
          aria-label={`Document, ${row.companyName}, ${word}`}
        >
          {badge}
        </Link>
      )}
    </td>
  );
}

/**
 * When the report is due, and under the date how early, late or far off it is, for every report:
 * quiet for a report received or still expected, in the report's own ink (watch or bad) once it is
 * late or missing. A row with no due date has no expected report: not yet, while the quarter's are
 * not generated, and none on record once they are (none may be due, or the position came on the
 * books after the quarter was generated).
 */
function DueCell({ row, generated }: { row: MonitoringBoardRow; generated: boolean }): ReactNode {
  const age = ageLabel(row.documentStatus, row.ageDays);
  const overdue = row.documentStatus === 'late' || row.documentStatus === 'missing';
  return (
    <td className="pb-nowrap">
      {row.dueDate === null ? (
        <span className="pb-meta">{generated ? 'None on record' : 'Not set yet'}</span>
      ) : (
        formatDate(row.dueDate)
      )}
      {age === null ? null : (
        <span
          className={
            overdue
              ? `pb-cell-sub pb-monitoring-age is-${expectedStatusTone(row.documentStatus)}`
              : 'pb-cell-sub pb-monitoring-age'
          }
        >
          {age}
        </span>
      )}
    </td>
  );
}

/** The latest extraction run of the position for the quarter, as a dot and a word that opens its review. */
function RunCell({ row }: { row: MonitoringBoardRow }): ReactNode {
  if (row.runState === null) return <td className="is-missing">{MISSING}</td>;
  const word = runStateWord(row.runState);
  const badge = <Badge tone={runStateTone(row.runState)}>{word}</Badge>;
  return (
    <td className="pb-nowrap">
      {row.runId === null ? (
        badge
      ) : (
        <Link
          to="/documents/extraction/$id"
          params={{ id: row.runId }}
          aria-label={`Run, ${row.companyName}, ${word}`}
        >
          {badge}
        </Link>
      )}
    </td>
  );
}

/** The approval the quarter has reached, with the day beside it; an approved quarter without a recorded time says so. */
function ApprovalCell({ row }: { row: MonitoringBoardRow }): ReactNode {
  return (
    <td className="pb-nowrap">
      <Badge tone={approvalTone(row.approval)}>{approvalWord(row.approval)}</Badge>
      {row.approval !== 'approved' ? null : row.approvedAt === null ? (
        <span className="pb-monitoring-day pb-meta">date not recorded</span>
      ) : (
        <span className="pb-monitoring-day">{approvedOnText(row.approvedAt)}</span>
      )}
    </td>
  );
}

/**
 * Why a row has no due date, said once above the board. With no expected report on any row the
 * quarter's were not generated, and generating them on Expected documents sets the dates. Once
 * some are, a row without one has none on record: its sponsor fund may have no statement due, or
 * the position came on the books after the quarter was generated (a closing converted later), when
 * generating again adds it. The page cannot tell which, so it says both.
 */
function NotGeneratedLine({ rows }: { rows: readonly MonitoringBoardRow[] }): ReactNode {
  const n = rows.filter((r) => r.expectedDocumentId === null).length;
  if (n === 0) return null;
  return (
    <p className="pb-meta" data-testid="monitoring-not-generated">
      {n === rows.length ? (
        <>
          No report is expected for this quarter yet, so no position has a due date. The dates are
          set when the quarter is generated on{' '}
          <Link to="/documents/expected">Expected documents</Link>.
        </>
      ) : (
        <>
          {plural(n, 'position')} {n === 1 ? 'has' : 'have'} no expected report on record for this
          quarter. Generating the quarter again on{' '}
          <Link to="/documents/expected">Expected documents</Link> adds any now due.
        </>
      )}
    </p>
  );
}

function BoardTable({
  rows,
  busy,
}: {
  rows: readonly MonitoringBoardRow[];
  busy: boolean;
}): ReactNode {
  const generated = rows.some((r) => r.expectedDocumentId !== null);
  return (
    <TableWrap label="Monitoring board" busy={busy}>
      <table className="pb-table pb-monitoring-table" aria-label="Monitoring board">
        <thead>
          <tr>
            <th>Company</th>
            <th>Vehicle</th>
            <th>Sponsor fund</th>
            <th>Deal type</th>
            <th>Report</th>
            <th>Due</th>
            <th>Run</th>
            <th className="num">Flags</th>
            <th>Approval</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.investmentId}>
              <td className="pb-monitoring-company">
                <Link to="/portfolio/$id" params={{ id: row.investmentId }}>
                  {row.companyName}
                </Link>{' '}
                <span className="pb-key">{row.investmentNumber}</span>
              </td>
              <td className="pb-col-text">{row.vehicleName}</td>
              <td className="pb-col-text">{row.sponsorFundName ?? MISSING}</td>
              <td className="pb-col-text">{labelOf(row.dealType)}</td>
              <ReportCell row={row} />
              <DueCell row={row} generated={generated} />
              <RunCell row={row} />
              <NumCell>{flagsText(row)}</NumCell>
              <ApprovalCell row={row} />
            </tr>
          ))}
        </tbody>
      </table>
    </TableWrap>
  );
}

/**
 * The board's postmark (decision 0029): the quarter's date, worn by the board's own as-of day (never
 * the machine clock) against the day the next quarter's reports are due by the hub's rule. Only a
 * fresh board's first load draws it in.
 */
function BoardPostmark({
  data,
  firstLoad,
}: {
  data: MonitoringBoard;
  firstLoad: boolean;
}): ReactNode {
  const { state, due } = freshness(data.periodEnd, data.asOf, DUE_DAYS_AFTER_QUARTER_END);
  return (
    <span className="pb-monitoring-postmark">
      <Postmark
        asOf={data.periodEnd}
        today={data.asOf}
        label={`Reports for the quarter ended ${formatDate(data.periodEnd)}, as of ${formatDate(data.asOf)}. The next quarter's reports ${state === 'overdue' ? 'were' : 'are'} due ${formatDate(due)}.`}
        width={120}
        lagDays={DUE_DAYS_AFTER_QUARTER_END}
        draw={firstLoad && state === 'fresh'}
      />
    </span>
  );
}

/**
 * The monitoring board (docs/04 M9, decision 0012): one row per position held on the quarter end,
 * under the Portfolio tabs. The quarter and the as-of day are the API's unless the reader picks
 * them; the rows are what the reader's row-level security allows, so a walled position is absent
 * for a non-member, never counted. The export is the same rows as CSV, fetched with the reader's
 * credential and offered as a file. The base cases that wait for a second person come first: they
 * are the one thing here that asks something of the reader.
 */
export function MonitoringPage(): ReactNode {
  const [period, setPeriod] = useState<string | undefined>(undefined);
  // null until the reader types: the control then shows the board's own as-of day.
  const [asOfInput, setAsOfInput] = useState<string | null>(null);
  const filters: MonitoringBoardFilters = {
    ...(period === undefined ? {} : { periodEnd: period }),
    ...(asOfInput !== null && isAsOfDate(asOfInput) ? { asOf: asOfInput.trim() } : {}),
  };
  const board = useQuery({ ...monitoringBoardQuery(filters), placeholderData: keepPreviousData });
  // Read with the board, so that the page comes as one: the list over it would push it down later.
  // One that could not be read is no reason to wait, also while it is asked for again.
  const { isFetched: isListRead } = useQuery(waitingCasesQuery());
  // The quarters a reader may pick span the positions held, from the earliest entry to the as-of
  // day. The board answers for every position held on a quarter end, those since exited included,
  // so the picker reads the whole list the reader may see, paged to its end: one page ordered by
  // investment number need not hold the earliest entry (docs/17 section 3).
  const client = useQueryClient();
  const positions = useQuery({
    queryKey: ['investments', 'every-page'],
    queryFn: () =>
      everyPage((cursor) =>
        client.fetchQuery(
          investmentsQuery({ limit: LIST_LIMIT, ...(cursor === undefined ? {} : { cursor }) }),
        ),
      ),
    retry: retryUnlessUnavailable,
  });
  const log = useActionLog();
  const exporter = useMutation({
    mutationFn: (f: MonitoringBoardFilters) => fetchMonitoringExport(f),
  });

  if (board.isPending || !isListRead) return <PageSkeleton tiles={6} rows={8} />;

  const data = board.data;
  const exportCsv = (): void => {
    if (data === undefined) return;
    const fileName = exportFileName(data.periodEnd);
    exporter.mutate(filters, {
      onSuccess: (csv) => {
        downloadText(fileName, csv, 'text/csv');
        log.record('good', exportResult(csvRowCount(csv), fileName));
      },
      onError: (error) => log.record('bad', `Export CSV: ${describeActionError(error)}`),
    });
  };

  return (
    <>
      <PageHeader
        title="Monitoring"
        meta={
          data === undefined
            ? MONITORING_META
            : `Quarter ended ${formatDate(data.periodEnd)}, as of ${formatDate(data.asOf)}. ${MONITORING_META}.`
        }
        actions={
          <Button
            size="small"
            appearance="outline"
            icon={<ArrowDownload16Regular />}
            data-testid="monitoring-export"
            disabled={data === undefined || exporter.isPending}
            onClick={exportCsv}
          >
            Export CSV
          </Button>
        }
        mark={
          data === undefined ? undefined : (
            <BoardPostmark data={data} firstLoad={period === undefined && asOfInput === null} />
          )
        }
      />
      <TabNav label="Portfolio" items={PORTFOLIO_TABS} />
      <WaitingCases />
      {board.isError || data === undefined ? (
        <UnavailableState
          card
          error={board.error}
          subject="The monitoring board"
          errorTitle="Monitoring board unavailable"
          testId="monitoring-unavailable"
        />
      ) : (
        <>
          <Toolbar>
            <Field>
              <Label htmlFor="monitoring-period">Quarter</Label>
              <Dropdown
                id="monitoring-period"
                className="pb-monitoring-filter"
                value={quarterLabel(period ?? data.periodEnd)}
                selectedOptions={[period ?? data.periodEnd]}
                onOptionSelect={(_e, d) => {
                  if (d.optionValue !== undefined) setPeriod(d.optionValue);
                }}
              >
                {periodOptions(
                  positions.data?.map((i) => i.entryDate) ?? [],
                  filters.asOf ?? data.asOf,
                  data.periodEnd,
                ).map((end) => (
                  <Option key={end} value={end}>
                    {quarterLabel(end)}
                  </Option>
                ))}
              </Dropdown>
            </Field>
            <Field>
              <Label htmlFor="monitoring-asof">As of</Label>
              <Input
                id="monitoring-asof"
                type="date"
                className="pb-monitoring-date"
                value={asOfInput ?? data.asOf}
                onChange={(_e, d) => setAsOfInput(d.value)}
              />
            </Field>
          </Toolbar>
          <Tiles counts={data.counts} />
          <Card testId="monitoring-board">
            <SectionHeader aside={plural(data.rows.length, 'position')}>
              Positions for the quarter
            </SectionHeader>
            <ActionStatus latest={log.latest} testId="monitoring-action-status" />
            <NotGeneratedLine rows={data.rows} />
            {data.rows.length === 0 ? (
              <>
                <EmptyState
                  title="No positions on the board"
                  detail={`No position in your view was held on ${formatDate(data.periodEnd)}. Positions behind a wall appear only to wall members.`}
                  testId="monitoring-empty"
                />
                <AddFilesLine without={POSITIONS} />
              </>
            ) : (
              <BoardTable rows={data.rows} busy={board.isPlaceholderData} />
            )}
            <p className="pb-note">{thresholdsLine()}</p>
          </Card>
        </>
      )}
    </>
  );
}
