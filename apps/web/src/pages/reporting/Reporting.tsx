import type { ReactNode } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useParams } from '@tanstack/react-router';
import { Button } from '@fluentui/react-components';
import { Print20Regular } from '@fluentui/react-icons';
import type { WeeklyIssueDetail, WeeklyReport } from '@pb/contracts';
import { ApiError } from '../../api/client.js';
import { REPORTING_TABS } from '../../app/nav.js';
import { fetchWeeklyIssueFile, weeklyReportQuery } from '../../app/queries.js';
import { ClientLookThrough } from '../../components/ClientLookThrough.js';
import { TableWrap } from '../../components/TableWrap.js';
import {
  AiDraftBadge,
  Badge,
  Card,
  EmptyLine,
  ErrorState,
  NumCell,
  PageHeader,
  PageSkeleton,
  SectionHeader,
  StatTile,
  TabNav,
} from '../../components/ui.js';
import {
  formatDate,
  formatMoic,
  formatMoneyM,
  formatMoneyMIn,
  formatPct,
  irrDisplay,
  labelOf,
  MISSING,
  plural,
} from '../../lib/format.js';
import { TablesOf } from '../../components/DownloadTable.js';
import { UnavailableState } from '../../components/UnavailableState.js';
import { ActionStatus } from '../../components/WorkflowActions.js';
import { useActionLog } from '../../lib/workflow.js';
import { anyConverted, inBookCurrency, keptIn } from '../../lib/currency-words.js';
import { irrFlagHint } from '../../lib/labels.js';
import { isSettled, noticeState } from '../../lib/notices.js';
import { dueLabel } from '../../lib/states.js';
import { eachInItsOwn, inOneCurrency, tableFile } from '../../lib/table-file.js';
import type { FileColumn } from '../../lib/table-file.js';
import { AddFilesLine } from '../book/AddFilesLine.js';
import { POSITIONS } from '../book/nothing-on-record.js';
import { changeBadge } from './report-ui.js';
import { balanceTiles } from '../../lib/tiles.js';
import { NAV_BASIS } from '../../lib/value-words.js';
import { IssuedReports } from './IssuedReports.js';
import { KeptFiles } from './packages/KeptFiles.js';
import { ISSUE_COVERS, issueTime, positionsSentence, weeklyIssueQuery } from './weekly-issues.js';
import { PipelineSection, ScheduleSection, SumCells } from './WeeklySections.js';
import { allLines, openFiguresNote } from './weekly-open.js';
import type { ScheduleLines } from './weekly-open.js';
import './reporting.css';

/**
 * The report a section shows: the live one, or an issue's as it was issued. An issue of content
 * version 1 was issued before the pipeline section and the schedule existed, so it has neither;
 * the live report of a role that does not read the pipeline has no pipeline section (null).
 */
type ShownReport = WeeklyReport | WeeklyIssueDetail['report'];

function SummaryTiles({ report }: { report: ShownReport }): ReactNode {
  const s = report.summary;
  const open = openFiguresNote(allLines(report.schedule), s);
  return (
    <>
      <div ref={balanceTiles} className="pb-tiles" data-testid="weekly-tiles">
        <StatTile label="Active positions" value={String(s.activeInvestments)} />
        <StatTile label="Invested" value={formatMoneyM(s.invested)} />
        <StatTile label="Distributions" value={formatMoneyM(s.distributions)} />
        <StatTile label="NAV" value={formatMoneyM(s.nav)} hint={NAV_BASIS} />
        <StatTile label="DPI" value={formatMoic(s.dpi)} hint="Distributions / invested" />
        <StatTile label="TVPI" value={formatMoic(s.tvpi)} hint="(Distributions + NAV) / invested" />
        <StatTile label="Gross MOIC" value={formatMoic(s.grossMoic)} />
        <StatTile
          label="Gross IRR"
          value={irrDisplay(s)}
          hint={irrFlagHint(s.irrFlag) ?? 'Pooled cash flows'}
        />
      </div>
      {open === null ? null : (
        <p className="pb-meta pb-tiles-note" data-testid="weekly-open">
          {open}
        </p>
      )}
    </>
  );
}

type VehicleSums = ShownReport['byVehicle'][number];
const BY_VEHICLE: readonly FileColumn<
  Omit<VehicleSums, 'vehicleId' | 'vehicleType'> & Partial<Pick<VehicleSums, 'vehicleType'>>
>[] = [
  ['Vehicle', 'text', (v) => v.vehicleName],
  ['Vehicle type', 'text', (v) => labelOf(v.vehicleType ?? null)],
  ['Positions', 'count', (v) => v.count],
  ['Invested', 'money', (v) => v.invested],
  ['Distributions', 'money', (v) => v.distributions],
  ['NAV', 'money', (v) => v.nav],
  ['Gross MOIC', 'multiple', (v) => v.grossMoic],
];
const MOVERS: readonly FileColumn<ShownReport['movers'][number]>[] = [
  ['Investment', 'text', (m) => `${m.investmentNumber} ${m.companyName}`],
  ['Period', 'day', (m) => m.periodEnd],
  ['Prior fair value', 'money', (m) => m.priorFairValue],
  ['Fair value', 'money', (m) => m.fairValue],
  ['Change', 'percent', (m) => m.changePct],
  ['Direction', 'text', (m) => changeBadge(m.changePct)?.word],
];
const CAPITAL = eachInItsOwn<ShownReport['capitalActivity'][number]>(
  [
    ['Type', 'text', (n) => labelOf(n.noticeType)],
    ['Company or fund', 'text', (n) => n.companyName ?? n.sponsorFundName],
    ['Vehicle', 'text', (n) => n.vehicleName],
    ['Due', 'day', (n) => n.dueDate],
    ['Amount', 'money', (n) => n.amount],
    ['State', 'text', (n) => noticeState(n.state).word],
  ],
  (n) => n.currency,
);

function ByVehicle({ report }: { report: ShownReport }): ReactNode {
  const s = report.summary;
  const linesOf = (id: string): ScheduleLines =>
    allLines((report.schedule ?? []).filter((v) => v.vehicleId === id));
  return (
    <Card>
      <SectionHeader aside={`${plural(report.byVehicle.length, 'vehicle')} with active positions`}>
        By vehicle
      </SectionHeader>
      {report.byVehicle.length === 0 ? (
        <EmptyLine
          title="No active positions"
          detail="No vehicle you can see holds an active position as of this date."
        />
      ) : (
        <TableWrap
          label="By vehicle"
          file={tableFile(
            'weekly.by_vehicle',
            BY_VEHICLE,
            [...report.byVehicle, { ...s, vehicleName: 'Total', count: s.activeInvestments }],
            { asOf: report.asOf },
          )}
        >
          <table className="pb-table" aria-label="By vehicle">
            <thead>
              <tr>
                <th>Vehicle</th>
                <th className="num">Positions</th>
                <th className="num">Invested</th>
                <th className="num">Distributions</th>
                <th className="num">NAV</th>
                <th className="num">Gross MOIC</th>
              </tr>
            </thead>
            <tbody>
              {report.byVehicle.map((v) => (
                <tr key={v.vehicleId}>
                  <td className="pb-col-text">
                    {v.vehicleName}
                    <span className="pb-cell-sub">{labelOf(v.vehicleType)}</span>
                  </td>
                  <NumCell>{String(v.count)}</NumCell>
                  <SumCells sums={v} lines={linesOf(v.vehicleId)} />
                </tr>
              ))}
            </tbody>
            {/* The report's own totals, as the API gives them: the page adds nothing up. */}
            <tfoot>
              <tr>
                <th scope="row">Total</th>
                <NumCell>{String(s.activeInvestments)}</NumCell>
                <SumCells sums={s} lines={allLines(report.schedule)} />
              </tr>
            </tfoot>
          </table>
        </TableWrap>
      )}
    </Card>
  );
}

/**
 * Which way a mover went, in neutral words after a small mark: a fall in value is reported, not
 * alarmed, so the direction never takes a status colour. The mark is drawn, never read.
 */
const DIRECTION_MARKS: Readonly<Record<string, string>> = {
  Up: '4,0 8,7 0,7',
  Down: '0,0 8,0 4,7',
  Flat: '0,2.5 8,2.5 8,4.5 0,4.5',
};

function Direction({ word }: { word: string }): ReactNode {
  return (
    <span className="pb-direction">
      {/* A drawn shape, so it prints like the words beside it. */}
      <svg className="pb-direction-mark" viewBox="0 0 8 7" aria-hidden="true">
        <polygon points={DIRECTION_MARKS[word] ?? DIRECTION_MARKS.Flat} />
      </svg>
      {word}
    </span>
  );
}

/** "In US dollars" beside the dates of a report that holds a position kept in another currency. */
function CurrencyItem({ report }: { report: ShownReport }): ReactNode {
  return inBookCurrency(anyConverted(allLines(report.schedule))).map((words) => (
    <span key={words}>{words}</span>
  ));
}

function Movers({ report }: { report: ShownReport }): ReactNode {
  // A position held is a line of the schedule, which says so where it is kept in another currency.
  // What the line waits for is not for a mover to say: both of its values are known.
  const kept = new Map(
    allLines(report.schedule).flatMap(({ investmentId, converted }) =>
      converted === undefined ? [] : [[investmentId, { from: converted.from }] as const],
    ),
  );
  const columns = inOneCurrency(MOVERS, ({ investmentId }) => ({
    converted: kept.get(investmentId),
  }));
  return (
    <Card>
      <SectionHeader aside="Locked fair value against the prior quarter end, cash paid in or received included">
        Movers
      </SectionHeader>
      {report.movers.length === 0 ? (
        <EmptyLine
          title="No movers"
          detail="No position has a Locked valuation for both the period end and the prior quarter end, so no change is calculable."
          testId="movers-empty"
        />
      ) : (
        <TableWrap
          label="Movers"
          file={tableFile('weekly.movers', columns, report.movers, { asOf: report.asOf })}
        >
          <table className="pb-table" aria-label="Movers">
            <thead>
              <tr>
                <th>Investment</th>
                <th>Period</th>
                <th className="num">Prior fair value</th>
                <th className="num">Fair value</th>
                <th className="num">Change</th>
                <th>Direction</th>
              </tr>
            </thead>
            <tbody>
              {report.movers.map((m) => {
                const badge = changeBadge(m.changePct);
                return (
                  <tr key={m.investmentId}>
                    <td className="pb-col-text">
                      <span className="pb-key">{m.investmentNumber}</span> {m.companyName}
                      {kept.has(m.investmentId) ? (
                        <span className="pb-cell-sub">{keptIn(kept.get(m.investmentId))}</span>
                      ) : null}
                    </td>
                    <td className="pb-nowrap">{formatDate(m.periodEnd)}</td>
                    <NumCell>{formatMoneyM(m.priorFairValue)}</NumCell>
                    <NumCell>{formatMoneyM(m.fairValue)}</NumCell>
                    <NumCell>{formatPct(m.changePct)}</NumCell>
                    {badge === null ? (
                      <td className="is-missing">{MISSING}</td>
                    ) : (
                      <td>
                        <Direction word={badge.word} />
                      </td>
                    )}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </TableWrap>
      )}
    </Card>
  );
}

/** Whether a footnote already names a date, as the page writes it or as stored: it is said once. */
function namesDate(text: string, date: string): boolean {
  return text.includes(formatDate(date)) || text.includes(date);
}

function StaleValuations({ report }: { report: ShownReport }): ReactNode {
  const items = report.staleValuations;
  return (
    <Card>
      <SectionHeader
        aside={`${items.length} of ${plural(report.summary.activeInvestments, 'active position')}`}
      >
        Stale valuations
      </SectionHeader>
      {report.summary.activeInvestments === 0 ? (
        <p className="pb-meta" data-testid="stale-none">
          No active position is on record.
        </p>
      ) : items.length === 0 ? (
        <p className="pb-chips">
          <Badge tone="good">All current</Badge>
          <span className="pb-meta">
            Every active position has a Locked valuation for {formatDate(report.periodEnd)}.
          </span>
        </p>
      ) : (
        <ul className="pb-list" data-testid="stale-list">
          {items.map((s) => (
            <li key={s.investmentId}>
              <span className="pb-key">{s.investmentNumber}</span> {s.companyName}: {s.footnote}
              {s.latestLockedPeriodEnd === null ||
              namesDate(s.footnote, s.latestLockedPeriodEnd) ? null : (
                <span className="pb-meta">
                  {' '}
                  Latest Locked {formatDate(s.latestLockedPeriodEnd)}.
                </span>
              )}
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

function CapitalActivity({ report }: { report: ShownReport }): ReactNode {
  const rows = report.capitalActivity;
  return (
    <Card>
      <SectionHeader aside="Open notices and those due around the as-of date">
        Capital activity
      </SectionHeader>
      {rows.length === 0 ? (
        <EmptyLine
          title="No capital activity"
          detail="No notice is open or due within the reporting window."
          testId="capital-empty"
        />
      ) : (
        <TableWrap
          label="Capital activity"
          file={tableFile('weekly.capital', CAPITAL, rows, { asOf: report.asOf })}
        >
          <table className="pb-table" aria-label="Capital activity">
            <thead>
              <tr>
                <th>Type</th>
                <th>Company or fund</th>
                <th>Vehicle</th>
                <th>Due</th>
                <th className="num">Amount</th>
                <th>State</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((n) => (
                <tr key={n.id}>
                  <td>{labelOf(n.noticeType)}</td>
                  <td className="pb-col-text">{n.companyName ?? n.sponsorFundName ?? MISSING}</td>
                  <td className="pb-col-text">{n.vehicleName}</td>
                  <td className="pb-nowrap">
                    {formatDate(n.dueDate)}
                    {/* The alert applies only until the money moves, as on the notice register. */}
                    {n.daysToDue < 0 && !isSettled(n.state) ? (
                      <span className="pb-cell-sub">
                        <Badge tone="bad">{dueLabel(n.daysToDue)}</Badge>
                      </span>
                    ) : null}
                  </td>
                  <NumCell>{formatMoneyMIn(n.amount, n.currency)}</NumCell>
                  <td>
                    <Badge tone={noticeState(n.state).tone}>{noticeState(n.state).word}</Badge>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableWrap>
      )}
    </Card>
  );
}

function Commentary({ report }: { report: ShownReport }): ReactNode {
  const c = report.commentary;
  return (
    <Card>
      <SectionHeader aside={c.aiDraft ? <AiDraftBadge /> : undefined}>Commentary</SectionHeader>
      {c.paragraphs.length === 0 ? (
        <p className="pb-meta">No commentary for this period.</p>
      ) : (
        <div className="pb-prose" data-testid="commentary">
          {c.paragraphs.map((p, i) => (
            <p key={i}>{p}</p>
          ))}
        </div>
      )}
      {c.source === 'template' ? (
        <p className="pb-meta pb-report-source" data-testid="commentary-source">
          Written by a fixed template from the figures above.
        </p>
      ) : null}
    </Card>
  );
}

/** The period end and the as-of date of a header, said once when they are the same day. */
function PeriodItems({ periodEnd, asOf }: { periodEnd: string; asOf: string }): ReactNode {
  if (periodEnd === asOf) return <span>Period and as-of date {formatDate(periodEnd)}</span>;
  return (
    <>
      <span>Period {formatDate(periodEnd)}</span>
      <span>As of {formatDate(asOf)}</span>
    </>
  );
}

/** The footnotes and whose positions the figures cover: the reader's on the live page, the issuer's in an issue. */
function Footnotes({ report, issued }: { report: ShownReport; issued: boolean }): ReactNode {
  return (
    <Card>
      <SectionHeader>Footnotes</SectionHeader>
      {report.footnotes.length === 0 ? (
        <p className="pb-meta">No footnotes.</p>
      ) : (
        <ol className="pb-list" data-testid="footnotes">
          {report.footnotes.map((f, i) => (
            <li key={i}>{f}</li>
          ))}
        </ol>
      )}
      <p className="pb-meta pb-report-source">
        Figures use calculation rules version {report.calcVersion} and cover{' '}
        {issued ? `${ISSUE_COVERS}.` : 'the positions you are entitled to see.'}
        <span className="pb-no-print">
          {' '}
          An issued report keeps a workbook and a PDF. Word and PowerPoint files are made for a
          client package once it is approved.
        </span>
      </p>
    </Card>
  );
}

/** The report's sections in their order, for the live page and for an issue alike. */
function ReportSections({ report, issued }: { report: ShownReport; issued: boolean }): ReactNode {
  return (
    <>
      <SummaryTiles report={report} />
      <ByVehicle report={report} />
      <Movers report={report} />
      <StaleValuations report={report} />
      <CapitalActivity report={report} />
      <PipelineSection report={report} />
      <ScheduleSection report={report} />
      <Commentary report={report} />
      <Footnotes report={report} issued={issued} />
    </>
  );
}

/** The Print button; its wrapper keeps it off paper (the kit's own display rule outranks a class on it). */
function PrintAction(): ReactNode {
  return (
    <span className="pb-no-print">
      <Button size="small" icon={<Print20Regular />} onClick={() => window.print()}>
        Print
      </Button>
    </span>
  );
}

/**
 * The weekly portfolio report assembled by the API from approved figures (M12), laid out to print.
 * The title and the tabs stay in place while it loads or cannot be shown, so the reader can leave
 * for another tab; the period, the date and whom it is for arrive with the report.
 */
export function WeeklyReportPage(): ReactNode {
  const q = useQuery({ ...weeklyReportQuery, placeholderData: keepPreviousData });
  const tabs = <TabNav label="Reporting" items={REPORTING_TABS} className="pb-no-print" />;
  if (q.isPending || q.isError) {
    return (
      <>
        <PageHeader title="Weekly portfolio report" testId="weekly-header" />
        {tabs}
        {q.isPending ? (
          <PageSkeleton tiles={8} rows={6} />
        ) : (
          <UnavailableState
            card
            subject="The weekly report"
            error={q.error}
            forbidden={{
              title: 'The weekly report is not available to your role',
              detail: 'It is assembled from the positions each reader is entitled to see.',
            }}
            notReady={{ title: 'The weekly report is not available yet' }}
            errorTitle="Weekly report unavailable"
          />
        )}
      </>
    );
  }
  const r = q.data;
  return (
    <>
      <PageHeader
        title="Weekly portfolio report"
        testId="weekly-header"
        meta={
          <span className="pb-meta-list">
            <PeriodItems periodEnd={r.periodEnd} asOf={r.asOf} />
            <span>Prepared for {r.preparedFor}</span>
            <CurrencyItem report={r} />
          </span>
        }
        actions={<PrintAction />}
      />
      {tabs}
      {r.summary.activeInvestments === 0 ? (
        <div className="pb-no-print">
          <AddFilesLine without={POSITIONS} />
        </div>
      ) : null}
      <ReportSections report={r} issued={false} />
      <IssuedReports report={r} />
    </>
  );
}

const ISSUE_TRAIL = [{ label: 'Weekly report', to: '/reporting' }];

/**
 * What an issue is: how many of the positions its reader can read it holds (counted for them,
 * never a count on record: decision 0031, D29 as amended), when it was issued and its content
 * hash. An issue of content version 1 was made before the pipeline and the schedule, and says so.
 */
function IssueRecord({ issue }: { issue: WeeklyIssueDetail }): ReactNode {
  return (
    <Card testId="weekly-issue-record">
      <SectionHeader>This issue</SectionHeader>
      <p className="pb-issue-holds">
        Issued {issueTime(issue)} and unchanged since. {positionsSentence(issue)}
      </p>
      {issue.report.pipeline === undefined ? (
        <p className="pb-issue-holds" data-testid="issue-before-sections">
          The pipeline and the schedule of investments were added to the weekly report after this
          issue, so it holds neither.
        </p>
      ) : null}
      <p className="pb-issue-hash">
        <span className="pb-issue-hash-label">Content hash (SHA-256)</span>
        <span className="pb-key pb-issue-hash-value" data-testid="weekly-issue-hash">
          {issue.contentHash}
        </span>
      </p>
    </Card>
  );
}

/**
 * The files kept when the report was issued (decision 0031, D29), listed as a package's are:
 * Download and Look inside read the issue's own file route. The card belongs to the page, not
 * to the report, so it never prints.
 */
function IssueFiles({ issue }: { issue: WeeklyIssueDetail }): ReactNode {
  const log = useActionLog();
  return (
    <div className="pb-no-print">
      <ActionStatus latest={log.latest} testId="issue-file-status" />
      <Card testId="weekly-issue-files">
        <SectionHeader aside="Made once, when the report was issued">Files</SectionHeader>
        {issue.files.length === 0 ? (
          <EmptyLine
            title="No file"
            detail="A file over the size limit is not kept. The report below is the issue."
          />
        ) : (
          <KeptFiles
            ownerId={issue.id}
            files={issue.files}
            read={(file) => fetchWeeklyIssueFile(issue.id, file.format)}
            log={log}
          />
        )}
      </Card>
    </div>
  );
}

/**
 * One issued weekly report (docs/04 M12): the stored content laid out by the sections of the live
 * page, under who issued it and its hash. An issue naming a position or a deal the reader cannot
 * read answers 404 and reads as not found, so nothing says it exists.
 */
export function WeeklyIssuePage(): ReactNode {
  const { id } = useParams({ from: '/app/reporting/issues/$id' });
  const q = useQuery(weeklyIssueQuery(id));
  if (q.isPending || q.isError) {
    const missing = q.isError && q.error instanceof ApiError && q.error.status === 404;
    return (
      <>
        <PageHeader
          crumbs={ISSUE_TRAIL}
          title="Issued weekly report"
          testId="weekly-issue-header"
        />
        {q.isPending ? (
          <PageSkeleton tiles={8} rows={6} />
        ) : missing ? (
          <ErrorState
            title="Issued report not found"
            detail="There is no issued report at this address among the positions and deals you are entitled to see."
          />
        ) : (
          <UnavailableState
            card
            subject="This issued report"
            error={q.error}
            errorTitle="Issued report unavailable"
          />
        )}
      </>
    );
  }
  const issue = q.data;
  return (
    <>
      <PageHeader
        crumbs={ISSUE_TRAIL}
        title="Issued weekly report"
        testId="weekly-issue-header"
        meta={
          <span className="pb-meta-list">
            <PeriodItems periodEnd={issue.periodEnd} asOf={issue.asOf} />
            <span>Issue time {issueTime(issue)}</span>
            <span>Issued by {issue.issuedBy}</span>
            <CurrencyItem report={issue.report} />
          </span>
        }
        actions={<PrintAction />}
      />
      <IssueRecord issue={issue} />
      <IssueFiles issue={issue} />
      <TablesOf
        id={issue.id}
        name={`Weekly report as of ${formatDate(issue.asOf)}, issued ${issueTime(issue)}`}
      >
        <ReportSections report={issue.report} issued />
      </TablesOf>
    </>
  );
}

/** Client look-through (docs/03 section 4): the same component the Analytics Clients tab renders. */
export function ClientsPage(): ReactNode {
  return (
    <>
      <PageHeader title="Clients" />
      <TabNav label="Reporting" items={REPORTING_TABS} />
      <ClientLookThrough
        views="/reporting/clients"
        note={"Shares are the vehicle's pooled figures times the client's ownership percentage."}
        whenEmpty={<AddFilesLine without={['client']} />}
      />
    </>
  );
}
