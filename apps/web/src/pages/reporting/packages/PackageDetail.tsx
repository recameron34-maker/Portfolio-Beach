import { useId, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import { Link, useParams } from '@tanstack/react-router';
import { useQuery } from '@tanstack/react-query';
import { Button } from '@fluentui/react-components';
import { ChevronRight16Regular } from '@fluentui/react-icons';
import type { QaFindingRow, ReportPackageContent, ReportPackageDetail } from '@pb/contracts';
import { ApiError } from '../../../api/client.js';
import {
  fetchPackageFile,
  fetchPackageReviewCopy,
  investmentsQuery,
  LIST_LIMIT,
  meQuery,
} from '../../../app/queries.js';
import { LockedSeal } from '../../../components/marks/Seal.js';
import { UnavailableState } from '../../../components/UnavailableState.js';
import { StepStrip } from '../../../components/StepStrip.js';
import { ActionLogCard, ActionStatus } from '../../../components/WorkflowActions.js';
import {
  Badge,
  Card,
  EmptyLine,
  ErrorState,
  KeyValueTable,
  NumCell,
  PageHeader,
  PageSkeleton,
  SectionHeader,
  TableWrap,
} from '../../../components/ui.js';
import type { Tone } from '../../../components/ui.js';
import {
  formatDate,
  formatDateTime,
  formatMoneyM,
  formatPct,
  formatQuarter,
  MISSING,
  plural,
} from '../../../lib/format.js';
import { useActionLog } from '../../../lib/workflow.js';
import type { ActionLog } from '../../../lib/workflow.js';
import { reportPackageQuery } from './api.js';
import { DistributionCard } from './Distributions.js';
import { KeptFiles } from './KeptFiles.js';
import { OverridesCard } from './OverridesCard.js';
import { PackageActions } from './PackageActions.js';
import {
  BASIS_WORDS,
  beginNavCell,
  changeLogRows,
  checksSummary,
  clientShareRows,
  endNavCell,
  entityWords,
  explanationRows,
  fileVehicleName,
  findingResult,
  findingValue,
  footnoteSentence,
  gainLossCell,
  gateSteps,
  generatedBy,
  heldStep,
  LABEL_WORDS,
  markCell,
  NET_NOTICE,
  NEXT_STEP_WORDS,
  noFileWords,
  overrideLogRows,
  overridesOf,
  packagePositionNames,
  plannedFileWords,
  plannedFilesLead,
  positionNames,
  RESULT_WORDS,
  REVIEW_COPIES_NOTE,
  ruleWords,
  sendBackNote,
  sendBackRows,
  sinceInceptionByLine,
  sinceInceptionCells,
  splitFindings,
  START_ROLES,
  TOTAL_COLUMN_WORDS,
  TOTAL_COLUMNS,
  totalCell,
  totalsRows,
  WHO_READS_PACKAGES,
} from './packages.js';
import type {
  FigureCell,
  FindingResult,
  PositionNames,
  SinceInceptionCells,
} from './packages.js';
import { PackageStateBadge } from './Packages.js';
import './packages.css';

/** Where a package's page sits: Reporting, then its list. */
const TRAIL = [
  { label: 'Reporting', to: '/reporting' },
  { label: 'Packages', to: '/reporting/packages' },
];

/** A person with the time they acted, or in words that nobody has yet: a step still to come is not a missing value. */
function byAt(person: { name: string } | null, at: string | null, notYet: string): string {
  if (person === null) return notYet;
  return at === null ? person.name : `${person.name}, ${formatDateTime(at)}`;
}

/**
 * The row header of a position: its number, written as the app writes an identifier everywhere
 * and never broken across lines, then the company when the reader's own positions list has it.
 * In a row headed by something else (a time) it is a plain cell.
 */
function PositionTh({
  positionRef,
  names,
  header = true,
}: {
  positionRef: string;
  names: PositionNames;
  header?: boolean;
}): ReactNode {
  const name = names.get(positionRef);
  const words = (
    <>
      <span className="pb-key pb-nowrap">{positionRef}</span>
      {name === undefined ? null : ` ${name}`}
    </>
  );
  return header ? (
    <th scope="row" className="pb-col-text">
      {words}
    </th>
  ) : (
    <td className="pb-col-text">{words}</td>
  );
}

/** What every card of a Draft reads: there are no figures and no checks until it is generated. */
function NotGenerated(): ReactNode {
  return <EmptyLine title="Not generated yet" />;
}

/**
 * Every send back of the package (decision 0031, D18), newest first: when, by whom, from which
 * step and why, under a sentence that stays true once the package has moved on. The files of an
 * approval that was sent back are records the page no longer lists.
 */
function SendBacks({ detail }: { detail: ReportPackageDetail }): ReactNode {
  const rows = sendBackRows(detail.sendBacks);
  if (rows.length === 0) return null;
  return (
    <div data-testid="package-send-backs">
      <p className="pb-meta pb-pkg-note">{sendBackNote(detail.state, detail.sendBacks)}</p>
      <TableWrap label="Sent back">
        <table className="pb-table" aria-label="Sent back">
          <thead>
            <tr>
              <th>When</th>
              <th>By</th>
              <th>From</th>
              <th>Reason</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={`${row.at} ${row.from}`}>
                <th scope="row" className="pb-nowrap">
                  {row.at}
                </th>
                <td>{row.by}</td>
                <td className="pb-nowrap">{row.from}</td>
                {/* A reason keeps a readable measure: on a phone the table scrolls in its frame. */}
                <td className="pb-pkg-detail">{row.reason}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableWrap>
    </div>
  );
}

/**
 * The files the package will become at its approval, in plain words beside the gate (decision
 * 0031, S25 decision 8): what its latest content records of its client's report spec, from
 * Generated to In review. Nothing for a package that can have none, whose Files card says why,
 * and nothing from Approved on, when the Files card lists the files themselves.
 */
function PlannedFiles({ detail }: { detail: ReportPackageDetail }): ReactNode {
  const planned = detail.plannedFiles;
  if (planned.length === 0) return null;
  return (
    <div className="pb-pkg-planned" data-testid="package-planned-files">
      <p className="pb-pkg-note">{plannedFilesLead(planned.length)}</p>
      <ul className="pb-list" aria-label="Files once approved">
        {planned.map((file) => (
          <li key={`${file.code} ${file.vehicleRef ?? ''}`}>
            {plannedFileWords(file, fileVehicleName(detail.content, file.vehicleRef))}
          </li>
        ))}
      </ul>
    </div>
  );
}

/**
 * The release gate (docs/18 section 5): where the package stands among the six steps, what happens
 * next and who does it, the files an approval will make of it while it waits for one, who prepared,
 * approved and released it, the version of the calculations that made its figures, every send
 * back with its reason, and once it is approved the hash its
 * content was locked with (SEC-9.3), with the seal engraved from that hash before it (decision
 * 0031, D14: the seal's seventh placement). The seal lands still: no command of this page is the
 * reader's own lock of a figure. The commands that move the package sit in the header. A released
 * package is moved by nothing; whoever may start a package is linked to the start of its corrected
 * version.
 */
function ReleaseGateCard({
  detail,
  canStart,
}: {
  detail: ReportPackageDetail;
  /** The reader may start a package: a released one offers them its corrected version. */
  canStart: boolean;
}): ReactNode {
  return (
    <Card testId="package-gate">
      <SectionHeader>Release gate</SectionHeader>
      <StepStrip label="Release gate" steps={gateSteps(detail)} />
      <p className="pb-pkg-next" data-testid="package-next">
        {NEXT_STEP_WORDS[detail.state]}
      </p>
      <PlannedFiles detail={detail} />
      {/* Nothing moves a released package: its correction is a new version, started from the list. */}
      {detail.state === 'Released' && canStart ? (
        <p className="pb-pkg-correct" data-testid="package-correct">
          <Link to="/reporting/packages" search={{ correct: detail.id }}>
            Start a corrected version
          </Link>
        </p>
      ) : null}
      <KeyValueTable
        label="Who moved the package"
        rows={[
          { label: 'Prepared by', value: detail.preparedBy.name },
          { label: 'Checks', value: checksSummary(detail.qa) },
          // The calculations that made the figures (SEC-9.6): a content from before version 6
          // recorded none, so the placeholder stands there, never a guess.
          ...(detail.content === null
            ? []
            : [{ label: 'Calculation version', value: detail.content.calcVersion ?? MISSING }]),
          {
            label: 'Approved by',
            value: byAt(detail.reviewer, detail.approvedAt, 'Not approved yet'),
          },
          {
            label: 'Released by',
            value: byAt(detail.releasedBy, detail.releasedAt, 'Not released yet'),
          },
          ...(detail.correctionReason === null
            ? []
            : [{ label: 'Reason for this version', value: detail.correctionReason }]),
        ]}
      />
      <SendBacks detail={detail} />
      {detail.contentHash === null ? null : (
        <div className="pb-pkg-sealed">
          <LockedSeal hash={detail.contentHash} size={96} />
          <p className="pb-pkg-hash" data-testid="package-hash">
            <span className="pb-pkg-hash-label">Content hash (SHA-256)</span>
            <span className="pb-key pb-pkg-hash-value">{detail.contentHash}</span>
            <span className="pb-meta">Taken over everything this package shows, as approved.</span>
          </p>
        </div>
      )}
    </Card>
  );
}

/**
 * The files of the package's approval (decision 0031, D10): made once, when it is approved, and
 * never changed: its workbook, its summary deck and a Word document for each vehicle, named by
 * the vehicle as the package's own content names it. At QA passed and In review the card lists
 * the files it will have, each as a review copy made on request from its content (D19); in any
 * other state it says when the files are made, or for a package that can have none, why.
 */
function FilesCard({ detail, log }: { detail: ReportPackageDetail; log: ActionLog }): ReactNode {
  const none = noFileWords(detail);
  const about = (file: { vehicleRef: string | null }): string | null =>
    fileVehicleName(detail.content, file.vehicleRef);
  return (
    <Card testId="package-files">
      <SectionHeader>Files</SectionHeader>
      {detail.files.length > 0 ? (
        <KeptFiles
          ownerId={detail.id}
          files={detail.files}
          about={about}
          read={(file) => fetchPackageFile(detail.id, file)}
          log={log}
        />
      ) : detail.reviewCopies.length > 0 ? (
        <>
          <p className="pb-meta" data-testid="package-review-note">
            {REVIEW_COPIES_NOTE}
          </p>
          <KeptFiles
            ownerId={detail.id}
            files={detail.reviewCopies}
            about={about}
            reviewStamp={String(detail.rowVersion)}
            read={(file) => fetchPackageReviewCopy(detail.id, file)}
            log={log}
          />
        </>
      ) : (
        <EmptyLine title={none.title} detail={none.detail} />
      )}
    </Card>
  );
}

/** A failed check is an alarm, an overridden one was accepted by a person, a passed one needs no badge. */
const RESULT_TONES: Readonly<Record<Exclude<FindingResult, 'passed'>, Tone>> = {
  failed: 'bad',
  overridden: 'watch',
};

function ResultCell({ finding }: { finding: QaFindingRow }): ReactNode {
  const result = findingResult(finding);
  return (
    <td>
      {result === 'passed' ? (
        RESULT_WORDS.passed
      ) : (
        <Badge tone={RESULT_TONES[result]}>{RESULT_WORDS[result]}</Badge>
      )}
    </td>
  );
}

/** What a check expected or found; the placeholder reads muted, as it does in every table. */
function ValueCell({
  finding,
  value,
  names,
}: {
  finding: QaFindingRow;
  value: string | null;
  names: PositionNames;
}): ReactNode {
  const text = findingValue(finding.rule, value, names);
  const kind = ruleWords(finding.rule).kind;
  // A list of positions wraps; a figure, a date or a label stays on one line.
  const className = [
    kind === 'positions' ? '' : 'pb-pkg-value',
    text === MISSING ? 'is-missing' : '',
  ]
    .filter(Boolean)
    .join(' ');
  return <td {...(className === '' ? {} : { className })}>{text}</td>;
}

function ChecksTable({
  rows,
  names,
}: {
  rows: readonly QaFindingRow[];
  names: PositionNames;
}): ReactNode {
  // A passed check's row only exists once the reader asks for it, so it fades in as it appears.
  const shown = (finding: QaFindingRow): string | undefined =>
    findingResult(finding) === 'passed' ? 'pb-pkg-passed' : undefined;
  return (
    <TableWrap label="Checks">
      <table className="pb-table" aria-label="Checks">
        <thead>
          <tr>
            <th>Result</th>
            <th>Check</th>
            <th>About</th>
            <th>Expected</th>
            <th>Found</th>
            <th>Detail</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((finding) => (
            <tr key={finding.id} className={shown(finding)}>
              <ResultCell finding={finding} />
              <td className="pb-col-text">{ruleWords(finding.rule).name}</td>
              <td className="pb-col-text">{entityWords(finding.rule, finding.entityRef, names)}</td>
              <ValueCell finding={finding} value={finding.expected} names={names} />
              <ValueCell finding={finding} value={finding.actual} names={names} />
              <td className="pb-pkg-detail">{finding.detail}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </TableWrap>
  );
}

/**
 * The findings of the latest run (docs/08 section 7): the checks that did not pass first, with
 * what each expected and what it found, and the ones that passed behind a toggle. An override
 * is said once, above the table: an approver gives one reason for every failed check of a run.
 */
function ChecksCard({
  detail,
  names,
}: {
  detail: ReportPackageDetail;
  names: PositionNames;
}): ReactNode {
  const [showPassed, setShowPassed] = useState(false);
  const { notPassed, passed } = splitFindings(detail.findings);
  const rows = showPassed ? [...notPassed, ...passed] : notPassed;
  const runNo = detail.qa.runNo;
  return (
    <Card testId="package-checks">
      <SectionHeader aside={runNo === null ? undefined : `Run ${runNo}`}>Checks</SectionHeader>
      {detail.content === null ? (
        <NotGenerated />
      ) : detail.findings.length === 0 ? (
        <EmptyLine title="The checks have not answered yet" />
      ) : (
        <>
          {overridesOf(detail.findings).map((o) => (
            <p key={`${o.at} ${o.reason}`} className="pb-notice" data-testid="package-override">
              <span>
                {plural(o.checks, 'failed check')} overridden by {o.approver},{' '}
                {formatDateTime(o.at)}. Reason: {o.reason}
              </span>
            </p>
          ))}
          {notPassed.length === 0 ? (
            <p className="pb-meta pb-pkg-note" data-testid="package-checks-passed">
              All {plural(passed.length, 'check')} passed.
            </p>
          ) : null}
          {rows.length === 0 ? null : <ChecksTable rows={rows} names={names} />}
          {passed.length === 0 ? null : (
            <div className="pb-pkg-toggle">
              <Button
                size="small"
                appearance="transparent"
                icon={<ChevronRight16Regular className="pb-pkg-toggle-chevron" />}
                aria-expanded={showPassed}
                onClick={() => setShowPassed((shown) => !shown)}
              >
                {showPassed
                  ? `Hide the ${passed.length === 1 ? 'check' : 'checks'} that passed`
                  : `Show the ${plural(passed.length, 'check')} that passed`}
              </Button>
            </div>
          )}
        </>
      )}
    </Card>
  );
}

/**
 * A figure of a line, right aligned. A missing one is the muted placeholder with its note's letter
 * beside it (the reason is listed under the table), its reason in the title and for a screen reader.
 */
function FigureTd({
  cell,
  letter,
  className,
}: {
  cell: FigureCell;
  letter: string | undefined;
  className?: string;
}): ReactNode {
  if (cell.why === undefined) {
    return className === undefined ? (
      <NumCell>{cell.text}</NumCell>
    ) : (
      <td className={className}>{cell.text}</td>
    );
  }
  return (
    <td className={`${className ?? 'num'} is-missing`} title={cell.why}>
      {cell.text}
      {letter === undefined ? null : (
        <sup className="pb-note-ref" aria-hidden="true">
          {letter}
        </sup>
      )}
      <span className="pb-visually-hidden"> {cell.why}</span>
    </td>
  );
}

/** The since-inception columns, in the order the Positions card and the Totals card show them. */
const SINCE_COLUMNS: readonly [keyof SinceInceptionCells, string][] = [
  ['invested', 'Invested to date'],
  ['distributions', 'Distributed to date'],
  ['totalValue', 'Total value'],
  ['moic', 'Gross MOIC'],
  ['irr', 'Gross IRR'],
];

/**
 * The positions of the package for the quarter, as stored (docs/08 section 7), and from content
 * version 6 what each has made since inception (section 17). The page adds nothing up: the
 * totals are the Totals card's, as generation recorded them. The figures are the reading of whoever generated the
 * package, and a package is generated only by someone who reads every position of its client
 * (decision 0031 S11), so the card says the package holds them all and why. Each reason a figure
 * is missing is said once under the table, lettered, and the figure carries its letter.
 */
function PositionsCard({
  detail,
  content,
  names,
}: {
  detail: ReportPackageDetail;
  content: ReportPackageContent | null;
  names: PositionNames;
}): ReactNode {
  const since = sinceInceptionByLine(content);
  const showSince = content?.sinceInception !== undefined;
  const lines = (content?.lines ?? []).map((line) => ({
    line,
    begin: beginNavCell(line),
    gain: gainLossCell(line),
    end: endNavCell(line),
    mark: markCell(line, content?.periodEnd ?? ''),
    since: since.get(line.ref),
  }));
  // The reasons in the order a reader meets them, row by row and left to right.
  const reasons = [
    ...new Set(
      lines.flatMap((l) =>
        [
          l.begin,
          l.gain,
          l.end,
          l.mark,
          ...(l.since === undefined ? [] : SINCE_COLUMNS.map(([key]) => l.since![key])),
        ].flatMap((c) => (c.why === undefined ? [] : [c.why])),
      ),
    ),
  ];
  const letterOf = (cell: FigureCell): string | undefined =>
    cell.why === undefined ? undefined : String.fromCharCode(97 + reasons.indexOf(cell.why));
  return (
    <Card testId="package-positions">
      <SectionHeader
        aside={content === null ? undefined : plural(content.lines.length, 'position')}
      >
        Positions
      </SectionHeader>
      {content === null ? (
        <NotGenerated />
      ) : (
        <>
          <p className="pb-meta pb-pkg-note" data-testid="package-positions-note">
            Every position the client held in the quarter, as the record stood when{' '}
            {generatedBy(detail)} generated it. A package is only generated by someone who can read
            every one of the client&apos;s positions.
          </p>
          {content.lines.length === 0 ? (
            <EmptyLine title="No positions in this package" />
          ) : (
            <>
              <TableWrap label="Positions">
                <table className="pb-table" aria-label="Positions">
                  <thead>
                    <tr>
                      <th>Position</th>
                      <th className="num">Begin NAV</th>
                      <th className="num">Contributions</th>
                      <th className="num">Distributions</th>
                      <th className="num">Gain or loss</th>
                      <th className="num">End NAV</th>
                      <th>Mark</th>
                      {showSince
                        ? SINCE_COLUMNS.map(([key, label]) => (
                            <th key={key} className="num">
                              {label}
                            </th>
                          ))
                        : null}
                    </tr>
                  </thead>
                  <tbody>
                    {lines.map(({ line, begin, gain, end, mark, since: figures }) => (
                      <tr key={line.ref}>
                        <PositionTh positionRef={line.ref} names={names} />
                        <FigureTd cell={begin} letter={letterOf(begin)} />
                        <NumCell>{formatMoneyM(line.contributions)}</NumCell>
                        <NumCell>{formatMoneyM(line.distributions)}</NumCell>
                        <FigureTd cell={gain} letter={letterOf(gain)} />
                        <FigureTd cell={end} letter={letterOf(end)} />
                        <FigureTd
                          cell={mark}
                          letter={letterOf(mark)}
                          // The quarter end's own mark is the usual case: muted, so a roll-forward stands out.
                          className={
                            mark.why === undefined &&
                            line.endNavPeriodEnd !== null &&
                            line.endNavPeriodEnd >= content.periodEnd
                              ? 'pb-nowrap pb-pkg-mark-default'
                              : 'pb-nowrap'
                          }
                        />
                        {showSince
                          ? SINCE_COLUMNS.map(([key]) => {
                              const cell = figures?.[key] ?? { text: MISSING };
                              return <FigureTd key={key} cell={cell} letter={letterOf(cell)} />;
                            })
                          : null}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </TableWrap>
              {reasons.length === 0 ? null : (
                <ol className="pb-pkg-notes" data-testid="package-positions-notes">
                  {reasons.map((why, i) => (
                    <li key={why}>
                      <span className="pb-pkg-notes-letter">{String.fromCharCode(97 + i)}.</span>{' '}
                      {why}
                    </li>
                  ))}
                </ol>
              )}
            </>
          )}
        </>
      )}
    </Card>
  );
}

/**
 * The package's totals as generation recorded them (docs/08 section 17): each money column per
 * vehicle and over every position, the client's share, and what every position together has
 * made since inception. A total over a missing figure is the placeholder, naming the positions
 * that lack it; a package generated before totals says so.
 */
function TotalsCard({ content }: { content: ReportPackageContent | null }): ReactNode {
  const rows = totalsRows(content);
  const share = content?.totals?.clientShare;
  const since = content?.sinceInception;
  const sinceCells = since === undefined ? null : sinceInceptionCells(since.total);
  return (
    <Card testId="package-totals">
      <SectionHeader>Totals</SectionHeader>
      {content === null ? (
        <NotGenerated />
      ) : rows.length === 0 ? (
        <EmptyLine
          title="No totals recorded"
          detail="This package was generated before totals existed. Start a new version to get them."
        />
      ) : (
        <>
          <TableWrap label="Totals">
            <table className="pb-table" aria-label="Totals">
              <thead>
                <tr>
                  <th>Vehicle</th>
                  {TOTAL_COLUMNS.map((column) => (
                    <th key={column} className="num">
                      {TOTAL_COLUMN_WORDS[column]}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => (
                  <tr key={row.key} className={row.key === 'all' ? 'pb-pkg-total-row' : undefined}>
                    <th scope="row">{row.label}</th>
                    {TOTAL_COLUMNS.map((column) => (
                      <FigureTd key={column} cell={row.cells[column]} letter={undefined} />
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </TableWrap>
          {share === undefined ? null : (
            <p className="pb-meta" data-testid="package-totals-client-share">
              Client share of NAV, all positions:{' '}
              <FigureText cell={totalCell(share)} />
            </p>
          )}
          {sinceCells === null ? null : (
            <TableWrap label="Since inception">
              <table className="pb-table pb-table-short" aria-label="Since inception">
                <thead>
                  <tr>
                    <th>Since inception</th>
                    {SINCE_COLUMNS.map(([key, label]) => (
                      <th key={key} className="num">
                        {label}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  <tr className="pb-pkg-total-row">
                    <th scope="row">All positions</th>
                    {SINCE_COLUMNS.map(([key]) => (
                      <FigureTd key={key} cell={sinceCells[key]} letter={undefined} />
                    ))}
                  </tr>
                </tbody>
              </table>
            </TableWrap>
          )}
        </>
      )}
    </Card>
  );
}

/** A figure inside a sentence: the placeholder carries its reason for a screen reader. */
function FigureText({ cell }: { cell: FigureCell }): ReactNode {
  if (cell.why === undefined) return <strong>{cell.text}</strong>;
  return (
    <span className="is-missing" title={cell.why}>
      {cell.text}
      <span className="pb-visually-hidden"> {cell.why}</span>
    </span>
  );
}

function FootnotesCard({
  content,
  names,
}: {
  content: ReportPackageContent | null;
  names: PositionNames;
}): ReactNode {
  return (
    <Card testId="package-footnotes">
      <SectionHeader>Footnotes</SectionHeader>
      {content === null ? (
        <NotGenerated />
      ) : content.footnotes.length === 0 ? (
        <EmptyLine title="No footnotes" />
      ) : (
        <TableWrap label="Footnotes">
          <table className="pb-table pb-table-short" aria-label="Footnotes">
            <thead>
              <tr>
                <th>Position</th>
                <th>Footnote</th>
              </tr>
            </thead>
            <tbody>
              {content.footnotes.map((note) => (
                <tr key={`${note.ref} ${note.code}`}>
                  <PositionTh positionRef={note.ref} names={names} />
                  <td>{footnoteSentence(content, note)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableWrap>
      )}
    </Card>
  );
}

/**
 * The client's share of each position's end NAV, as stored. A position with no end NAV, or in a
 * vehicle the client's ownership share is not on record for, has no line: the card counts those
 * instead of showing a share of nothing.
 */
function ClientShareCard({
  content,
  names,
}: {
  content: ReportPackageContent | null;
  names: PositionNames;
}): ReactNode {
  const rows = clientShareRows(content?.clientLines ?? []);
  const shared = new Set(rows.map((line) => line.ref));
  const without = content?.lines.filter((line) => !shared.has(line.ref)).length ?? 0;
  return (
    <Card testId="package-client-share">
      <SectionHeader>Client share</SectionHeader>
      {content === null ? (
        <NotGenerated />
      ) : rows.length === 0 ? (
        <EmptyLine
          title="No client share to show"
          detail="A line appears for each position with an end NAV, once the client's ownership share of its vehicle is on record."
        />
      ) : (
        <>
          <TableWrap label="Client share">
            <table className="pb-table pb-table-short" aria-label="Client share">
              <thead>
                <tr>
                  <th>Position</th>
                  <th className="num">Ownership</th>
                  <th className="num">Client NAV</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((line, i) => (
                  // Two commitments to one vehicle give a position two lines: the row is its place.
                  <tr key={`${line.ref} ${i}`}>
                    <PositionTh positionRef={line.ref} names={names} />
                    <NumCell>{formatPct(line.ownershipPct)}</NumCell>
                    <NumCell>{formatMoneyM(line.nav)}</NumCell>
                  </tr>
                ))}
              </tbody>
            </table>
          </TableWrap>
          {without === 0 ? null : (
            <p className="pb-meta" data-testid="package-client-share-gaps">
              {plural(without, 'position')} of the package {without === 1 ? 'has' : 'have'} no
              client line: no end NAV, or no ownership share on record.
            </p>
          )}
        </>
      )}
    </Card>
  );
}

/** Why a begin NAV differs from the last released package, position by position; kept for good once recorded. */
function ExplanationsCard({
  detail,
  content,
  names,
}: {
  detail: ReportPackageDetail;
  content: ReportPackageContent | null;
  names: PositionNames;
}): ReactNode {
  const rows = explanationRows(detail.tieOutExplanations);
  return (
    <Card testId="package-explanations">
      <SectionHeader>Tie-out explanations</SectionHeader>
      {content === null ? (
        <NotGenerated />
      ) : (
        <>
          <p className="pb-meta pb-pkg-note">
            {content.priorRelease === null
              ? 'No earlier package was released to this client on this basis, so there is nothing to tie to.'
              : 'Each begin NAV is tied to the end NAV of the last package released to this client on this basis. A difference needs an explanation.'}
          </p>
          {rows.length > 0 ? null : content.priorRelease === null ? null : (
            // There is a release to tie to and nothing is explained: say so. With no release the
            // sentence above has said why there is nothing here.
            <EmptyLine title="No explanations recorded" />
          )}
          {rows.length === 0 ? null : (
            <TableWrap label="Tie-out explanations">
              <table className="pb-table pb-table-short" aria-label="Tie-out explanations">
                <thead>
                  <tr>
                    <th>Position</th>
                    <th>Explanation</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((row) => (
                    <tr key={row.ref}>
                      <PositionTh positionRef={row.ref} names={names} />
                      <td>{row.text}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </TableWrap>
          )}
        </>
      )}
    </Card>
  );
}

/**
 * The generation runs of a package, and the overrides set or withdrawn (decision 0031, S24),
 * each with the reason given for it, newest first.
 */
function ChangeLogCard({
  detail,
  names,
}: {
  detail: ReportPackageDetail;
  names: PositionNames;
}): ReactNode {
  const rows = changeLogRows(detail.changeLog);
  const overrides = overrideLogRows(detail);
  return (
    <Card testId="package-change-log">
      <SectionHeader aside={rows.length > 1 ? 'Newest first' : undefined}>Change log</SectionHeader>
      {rows.length === 0 ? (
        <NotGenerated />
      ) : (
        <>
          <p className="pb-meta pb-pkg-note">
            {overrides.length === 0
              ? 'Generation runs. Every other step is in the audit trail.'
              : 'Generation runs and the overrides set or withdrawn. Every other step is in the audit trail.'}
          </p>
          <TableWrap label="Change log">
            <table className="pb-table" aria-label="Change log">
              <thead>
                <tr>
                  <th>Run</th>
                  <th>When</th>
                  <th>By</th>
                  <th className="num">Positions</th>
                  <th className="num">Checks</th>
                  <th className="num">Failed</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => (
                  <tr key={row.runNo}>
                    <th scope="row" className="pb-nowrap">
                      Run {row.runNo}
                    </th>
                    <td className="pb-nowrap">{row.at}</td>
                    <td>{row.by}</td>
                    <NumCell>{String(row.positions)}</NumCell>
                    <NumCell>{String(row.checks)}</NumCell>
                    <NumCell>{String(row.failed)}</NumCell>
                  </tr>
                ))}
              </tbody>
            </table>
          </TableWrap>
          {overrides.length === 0 ? null : (
            <>
              <p className="pb-meta pb-pkg-note">
                The overrides set or withdrawn, newest first, each with its reason.
              </p>
              <TableWrap label="Overrides set or withdrawn">
                <table className="pb-table" aria-label="Overrides set or withdrawn">
                  <thead>
                    <tr>
                      <th>When</th>
                      <th>By</th>
                      <th>Position</th>
                      <th>Change</th>
                      <th>Reason</th>
                    </tr>
                  </thead>
                  <tbody>
                    {overrides.map((row, i) => (
                      // Two changes may share a second: the row's place keeps each its own key.
                      <tr key={`${row.at} ${i}`}>
                        <th scope="row" className="pb-nowrap">
                          {row.at}
                        </th>
                        <td className="pb-col-text">{row.by}</td>
                        <PositionTh positionRef={row.ref} names={names} header={false} />
                        <td className="pb-nowrap">{row.change}</td>
                        <td className="pb-pkg-detail">{row.reason}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </TableWrap>
            </>
          )}
        </>
      )}
    </Card>
  );
}

function Body({ detail }: { detail: ReportPackageDetail }): ReactNode {
  const log = useActionLog();
  const me = useQuery(meQuery);
  const { content } = detail;
  // A package generated with names shows those beside its numbers. The reader's own positions
  // list names anything else, and every position of content stored before names; a position the
  // reader cannot list, or a list that did not load, leaves the number alone.
  const positions = useQuery(investmentsQuery({ limit: LIST_LIMIT }));
  const names = useMemo(
    () => packagePositionNames(content, positionNames(positions.data?.items ?? [])),
    [content, positions.data],
  );
  // The result line can take focus: a command that leaves the person no button lands there.
  const statusId = useId();
  // A step the package holds back from this person: its button is disabled and points here.
  const held = heldStep(detail, me.data?.roles ?? [], names);
  const heldId = useId();
  return (
    <div data-testid="package-detail">
      <PageHeader
        testId="package-banner"
        crumbs={TRAIL}
        title={
          <>
            {detail.client.name}
            {/* The quarter is part of the heading; the colon is heard, a gap is seen. */}
            <span className="pb-visually-hidden">:</span>{' '}
            <span className="pb-title-suffix">{formatQuarter(detail.periodEnd)}</span>
          </>
        }
        meta={
          <span className="pb-meta-list">
            <span>
              <PackageStateBadge state={detail.state} />
            </span>
            <span>{BASIS_WORDS[detail.basis]}</span>
            <span>{LABEL_WORDS[detail.label]}</span>
            <span>Version {detail.version}</span>
            <span>As of {formatDate(detail.asOf)}</span>
          </span>
        }
        actions={
          <PackageActions
            detail={detail}
            roles={me.data?.roles ?? []}
            names={names}
            held={held === null ? null : { ...held, id: heldId }}
            statusId={statusId}
            onLog={log}
          />
        }
      />
      {held === null ? null : (
        <p className="pb-notice pb-pkg-standing" id={heldId} data-testid="package-held-notice">
          {held.words}
        </p>
      )}
      {detail.basis === 'net' ? (
        <p className="pb-notice pb-pkg-standing" data-testid="package-net-notice">
          {NET_NOTICE}
        </p>
      ) : null}
      <ActionStatus latest={log.latest} testId="package-action-status" id={statusId} />
      <ReleaseGateCard
        detail={detail}
        canStart={(me.data?.roles ?? []).some((role) => START_ROLES.includes(role))}
      />
      <FilesCard detail={detail} log={log} />
      <DistributionCard
        detail={detail}
        roles={me.data?.roles ?? []}
        clientIds={me.data?.clientIds ?? []}
        log={log}
      />
      <ChecksCard detail={detail} names={names} />
      <PositionsCard detail={detail} content={content} names={names} />
      <TotalsCard content={content} />
      <OverridesCard detail={detail} names={names} me={me.data} statusId={statusId} log={log} />
      <FootnotesCard content={content} names={names} />
      <ClientShareCard content={content} names={names} />
      <ExplanationsCard detail={detail} content={content} names={names} />
      <ChangeLogCard detail={detail} names={names} />
      <ActionLogCard entries={log.entries} />
    </div>
  );
}

/**
 * One reporting package (docs/04 M14): its header with the commands that move it, its release
 * gate, its files and, once it is released, who was sent each of them, the checks of its latest
 * run with what each expected and found, its positions, footnotes and client share as stored, the
 * tie-out explanations and the generation runs. A package of a client the reader does not read
 * answers 404 and reads as not found, so nothing says it exists.
 */
export function PackageDetailPage(): ReactNode {
  const { id } = useParams({ from: '/app/reporting/packages/$id' });
  const q = useQuery(reportPackageQuery(id));
  if (q.isPending) return <PageSkeleton rows={6} />;
  if (q.isError) {
    const missing = q.error instanceof ApiError && q.error.status === 404;
    return (
      <>
        <PageHeader crumbs={TRAIL} title="Client package" />
        {missing ? (
          <ErrorState
            title="Package not found"
            detail="There is no package at this address that you can open."
          />
        ) : (
          <UnavailableState
            card
            error={q.error}
            subject="This package"
            forbidden={{
              title: 'This package: not visible to your role',
              detail: WHO_READS_PACKAGES,
            }}
            errorTitle="Package unavailable"
            testId="package-unavailable"
          />
        )}
      </>
    );
  }
  return <Body detail={q.data} />;
}
