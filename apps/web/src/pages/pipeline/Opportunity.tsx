import type { ReactNode } from 'react';
import { Link, useParams } from '@tanstack/react-router';
import { useQuery } from '@tanstack/react-query';
import type { DealDossier, DealStage, OpportunityDetail, RecordRef } from '@pb/contracts';
import { isLiveStage } from '@pb/workflows';
import { ApiError } from '../../api/client.js';
import { meQuery } from '../../app/queries.js';
import { TablesOf } from '../../components/DownloadTable.js';
import { UnavailableState } from '../../components/UnavailableState.js';
import { TableWrap } from '../../components/TableWrap.js';
import {
  Badge,
  Breadcrumbs,
  Card,
  EmptyState,
  ErrorState,
  KeyValueTable,
  PageHeader,
  PageSkeleton,
  SectionHeader,
  SimulatedBadge,
  StatTile,
} from '../../components/ui.js';
import { StepStrip } from '../../components/StepStrip.js';
import { ActionLogCard, ActionStatus } from '../../components/WorkflowActions.js';
import { AmountsCurrency, useAmounts } from '../../lib/amounts.js';
import { formatDate, formatDateTime, labelOf, MISSING } from '../../lib/format.js';
import { humanizeState } from '../../lib/states.js';
import { balanceTiles } from '../../lib/tiles.js';
import { useActionLog } from '../../lib/workflow.js';
import type { ActionLog } from '../../lib/workflow.js';
import { EditRecordButton } from '../book/RecordButton.js';
import { JumpLinks } from '../deal/parts.js';
import { DocumentsCard } from '../documents/DocumentsCard.js';
import { NotesCard } from '../notes/NotesCard.js';
import { RecordComments } from '../work/Comments.js';
import { useAskedPart } from '../work/anchors.js';
import { RecordTasks } from '../work/Tasks.js';
import { AllocationsEditor } from './AllocationsEditor.js';
import { opportunityQuery } from './api.js';
import { dossierQuery } from './deal-api.js';
import { BackgroundCard } from './DealBackground.js';
import { ConflictCard } from './DealConflict.js';
import { DealFitCard } from './DealFit.js';
import { WaitingCard } from './DealForm.js';
import { EarlierFundsCard, MemoryCard } from './DealMemory.js';
import { DueLine, EndedCard, NextCard, OfferCard } from './DealNext.js';
import { PapersCard } from './DealPapers.js';
import { DealPositionsCard } from './DealPositions.js';
import { SplitCard } from './DealSplit.js';
import { VotesCard } from './DealVotes.js';
import { DiligenceTasksCard } from './DiligenceTasks.js';
import { IcDecisionsCard } from './IcDecisions.js';
import { isOffered, isWritten } from './deal-words.js';
import {
  agingHint,
  broughtInHint,
  daysWords,
  allocationsLock,
  gateLines,
  isAging,
  personName,
  stageSteps,
  tieOutLabel,
} from './pipeline.js';
import { StageActions } from './StageActions.js';
import { closingTone } from '../../lib/states.js';
import { tableFile } from '../../lib/table-file.js';
import type { FileColumn } from '../../lib/table-file.js';
import './pipeline.css';

const TRAIL = [{ label: 'Pipeline', to: '/pipeline' }];

/** The live stages of docs/18 section 4 as an ordered strip; the current one is marked. */
function StageStrip({ stage }: { stage: DealStage }): ReactNode {
  return (
    <StepStrip
      label="Deal stages"
      steps={stageSteps(stage).map((step) => ({
        key: step.stage,
        label: humanizeState(step.stage),
        status: step.status,
      }))}
    />
  );
}

/**
 * The stage as a word with its days in it, a neutral dot unless the deal sits past the stage's
 * guide (watch). A settled deal (Closed, Passed) shows its stage alone.
 */
export function StageWord({
  stage,
  daysInStage,
  broughtIn = false,
}: {
  stage: DealStage;
  daysInStage: number;
  broughtIn?: boolean;
}): ReactNode {
  const settled = stage === 'Closed' || stage === 'Passed';
  const word = settled
    ? humanizeState(stage)
    : `${humanizeState(stage)}, ${daysWords({ daysInStage, broughtIn })}`;
  const hint = agingHint(stage, daysInStage);
  return (
    <span className="pb-pipe-stage" title={hint ?? undefined}>
      <Badge tone={isAging(stage, daysInStage) ? 'watch' : 'neutral'}>{word}</Badge>
    </span>
  );
}

/**
 * The gates the stage commands check (docs/18 sections 4 and 12), each a dot and a sentence. A deal
 * that was passed waits for none: its reason stands there instead.
 */
function GatesCard({ detail }: { detail: OpportunityDetail }): ReactNode {
  return detail.stage === 'Passed' ? (
    <Card testId="opportunity-gates" id="opportunity-gates">
      <SectionHeader>Why we passed</SectionHeader>
      <KeyValueTable
        label="Pass"
        columns={1}
        rows={[
          { label: 'Reason', value: labelOf(detail.passReasonCode) },
          { label: 'Note', value: detail.passNote ?? MISSING },
        ]}
      />
    </Card>
  ) : (
    <Card testId="opportunity-gates" id="opportunity-gates">
      <SectionHeader>Gates</SectionHeader>
      <ul className="pb-pipe-gates">
        {gateLines(detail.gates, detail.closing !== null, detail.stage).map((g) => (
          <li key={g.key}>
            <Badge tone={g.ok ? 'good' : 'watch'}>
              {g.ok ? 'Clear' : g.isBehind ? 'Open' : 'Waiting'}
            </Badge>
            <span>{g.text}</span>
          </li>
        ))}
      </ul>
    </Card>
  );
}

const STAGE_MOVES: readonly FileColumn<OpportunityDetail['stageHistory'][number]>[] = [
  ['When', 'moment', (h) => h.changedAt],
  ['From', 'text', (h) => (h.fromStage === null ? null : humanizeState(h.fromStage))],
  ['To', 'text', (h) => humanizeState(h.toStage)],
  ['Command', 'text', (h) => humanizeState(h.command)],
  ['By', 'text', (h) => h.changedBy.name],
  ['Reason', 'text', (h) => h.reason],
];

function HistoryCard({ detail }: { detail: OpportunityDetail }): ReactNode {
  const rows = [...detail.stageHistory].sort((a, b) => b.changedAt.localeCompare(a.changedAt));
  return (
    <Card testId="opportunity-history">
      <SectionHeader aside={rows.length === 0 ? undefined : 'Newest first'}>
        Stage history
      </SectionHeader>
      {rows.length === 0 ? (
        <p className="pb-meta">No stage changes recorded.</p>
      ) : (
        <TableWrap label="Stage history" file={tableFile('opportunity.stages', STAGE_MOVES, rows)}>
          <table className="pb-table" aria-label="Stage history">
            <thead>
              <tr>
                <th className="pb-col-fit">When</th>
                <th className="pb-col-fit">From</th>
                <th className="pb-col-fit">To</th>
                <th className="pb-col-fit">Command</th>
                <th className="pb-col-fit">By</th>
                <th>Reason</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((h, i) => (
                <tr key={`${h.changedAt}-${i}`}>
                  <td className="pb-col-fit">{formatDateTime(h.changedAt)}</td>
                  <td className="pb-col-fit">
                    {h.fromStage === null ? MISSING : humanizeState(h.fromStage)}
                  </td>
                  <td className="pb-col-fit">{humanizeState(h.toStage)}</td>
                  <td className="pb-col-fit">{humanizeState(h.command)}</td>
                  <td className="pb-col-fit">{h.changedBy.name}</td>
                  <td className="pb-col-text">{h.reason ?? MISSING}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableWrap>
      )}
    </Card>
  );
}

function ClosingSummaryCard({ detail }: { detail: OpportunityDetail }): ReactNode {
  const { money, words } = useAmounts();
  const c = detail.closing;
  return (
    <Card testId="opportunity-closing" id="opportunity-closing">
      <SectionHeader>Closing</SectionHeader>
      {c === null ? (
        <EmptyState
          title="No closing record yet"
          detail="The closing opens when the deal advances from Approved with a close date and a commitment."
          testId="opportunity-closing-empty"
        />
      ) : (
        <>
          <KeyValueTable
            label="Closing summary"
            rows={[
              { label: 'Close date', value: formatDate(c.closeDate) },
              { label: 'Commitment', value: money(c.commitmentAmount) },
              {
                label: 'State',
                value: <Badge tone={closingTone(c.state)}>{humanizeState(c.state)}</Badge>,
              },
              { label: 'Confirmed by', value: personName(c.opsConfirmedBy) },
              {
                label: 'Items open',
                value: `${c.itemsOpen} (${c.itemsRequiredOpen} required)`,
              },
              { label: 'Allocation tie-out', value: words(tieOutLabel(c.allocationTieOut)) },
            ]}
          />
          <p className="pb-note">
            <Link to="/pipeline/$id/closing" params={{ id: detail.id }}>
              Open the closing page
            </Link>{' '}
            for the checklist, the confirmation and the legal terms.
          </p>
        </>
      )}
    </Card>
  );
}

/** What the deal's documents say while there is none. */
const noPapers = (adds: boolean): { title: string; detail: string } => ({
  title: 'No documents for this deal',
  detail: adds
    ? 'Add what the deal is judged on: the investment memo, reports, letters and drafts. When it closes they are found from its position too.'
    : 'What the deal is judged on is kept here once it is added, and is found from its position too when it closes.',
});

/**
 * The record facts after who and when: where the deal came from, its sector, geography and
 * currency. A fact the record lacks keeps its name and shows the missing placeholder (docs/06).
 */
function contextItems(detail: OpportunityDetail): string[] {
  return [
    detail.sponsorFund === null
      ? detail.sponsor.name
      : `${detail.sponsor.name}, ${detail.sponsorFund.name}`,
    labelOf(detail.dealType),
    `Received ${formatDate(detail.receivedDate)}`,
    `Deal lead ${personName(detail.owner)}`,
    `Source: ${detail.source ?? MISSING}`,
    detail.sector === null ? `Sector: ${MISSING}` : labelOf(detail.sector),
    detail.geography === null ? `Geography: ${MISSING}` : labelOf(detail.geography),
    detail.currency,
  ];
}

/**
 * Which cards stand beside a deal. On a live one all of them, each with what is to be done next; on
 * one that is over only those that kept something, since nothing can be added to them any more.
 */
interface Beside {
  conflict: boolean;
  background: boolean;
  papers: boolean;
  votes: boolean;
  split: boolean;
}
function besideOf(stage: DealStage, dossier: DealDossier): Beside {
  const isLive = isLiveStage(stage);
  const { conflicts, background, papers, votes, split } = dossier;
  return {
    conflict: isLive || conflicts.checks.length > 0,
    background: background !== null && (isLive || background.checks.length > 0),
    papers: isLive || papers.versions.length > 0 || papers.parts.some(isWritten),
    votes: isLive || votes.votes.length > 0,
    split: isLive || split.versions.length > 0,
  };
}

/**
 * Which of its own parts a deal shows, by the same rule: on a live one all of them, on one that is
 * over those that hold something. One brought in with its answer went through no gate here, and one
 * that was passed keeps its reason where the gates stood.
 */
interface Own {
  gates: boolean;
  tasks: boolean;
  decision: boolean;
  allocations: boolean;
  closing: boolean;
}
function ownOf(detail: OpportunityDetail): Own {
  const isLive = isLiveStage(detail.stage);
  return {
    gates: isLive || detail.stage === 'Passed' || detail.outcome === null,
    tasks: isLive || detail.diligenceTasks.length > 0,
    decision: isLive || detail.icDecisions.length > 0,
    allocations: isLive || detail.allocationTotals.lines > 0,
    closing: isLive || detail.closing !== null,
  };
}

/** The parts of the page one can jump to, in the order they stand; some only once the rest is read. */
const partsOf = (
  stage: DealStage,
  own: Own,
  beside: Beside | null,
): { id: string; label: string }[] =>
  [
    { id: 'opportunity-gates', label: stage === 'Passed' ? 'Reason' : 'Gates', isThere: own.gates },
    { id: 'deal-conflict', label: 'Conflict', isThere: beside?.conflict === true },
    { id: 'diligence-tasks', label: 'Diligence', isThere: own.tasks },
    { id: 'deal-papers', label: 'Papers', isThere: beside?.papers === true },
    { id: 'deal-decision', label: 'Decision', isThere: own.decision || beside?.votes === true },
    { id: 'deal-split', label: 'Shares', isThere: beside?.split === true },
    { id: 'deal-memory', label: 'From before', isThere: beside !== null },
    { id: 'opportunity-closing', label: 'Closing', isThere: own.closing },
  ].filter((part) => part.isThere);

interface PartsProps {
  detail: OpportunityDetail;
  /** What stands beside the deal; null while it is read. */
  dossier: DealDossier | null;
  roles: readonly string[];
  userId: string | null;
  log: ActionLog;
}

/** What comes next and what is offered on a live deal; how it ended on one that is over. */
function AtHand({ detail, dossier, roles, log }: Omit<PartsProps, 'userId'>): ReactNode {
  const isLive = isLiveStage(detail.stage);
  if (dossier === null)
    return isLive ? (
      <div className="pb-two-col">
        <NextCard detail={detail} />
        <WaitingCard title="What we are offered" />
      </div>
    ) : null;
  return (
    <>
      {isLive ? (
        <div className="pb-two-col">
          <NextCard detail={detail} />
          <OfferCard detail={detail} dossier={dossier} />
        </div>
      ) : (
        <>
          <EndedCard detail={detail} dossier={dossier} roles={roles} log={log} />
          {isOffered(dossier.offer) ? <OfferCard detail={detail} dossier={dossier} /> : null}
        </>
      )}
    </>
  );
}

/** Whether there is a conflict, and that the background was looked at: both stand before the committee. */
function BeforeCommittee({
  detail,
  dossier,
  beside,
  roles,
  userId,
  log,
}: PartsProps & { beside: Beside | null }): ReactNode {
  if (dossier === null || beside === null)
    return isLiveStage(detail.stage) ? (
      <WaitingCard title="Is there a conflict?" id="deal-conflict" />
    ) : null;
  return (
    <>
      {beside.conflict ? (
        <ConflictCard detail={detail} dossier={dossier} roles={roles} userId={userId} log={log} />
      ) : null}
      {dossier.background === null || !beside.background ? null : (
        <BackgroundCard
          detail={detail}
          background={dossier.background}
          roles={roles}
          userId={userId}
          log={log}
        />
      )}
    </>
  );
}

function Body({
  detail,
  roles,
  userId,
}: {
  detail: OpportunityDetail;
  roles: readonly string[];
  userId: string | null;
}): ReactNode {
  const log = useActionLog();
  const read = useQuery(dossierQuery(detail.id));
  const dossier = read.data ?? null;
  const beside = dossier === null ? null : besideOf(detail.stage, dossier);
  useAskedPart(dossier !== null);
  const { money, words } = useAmounts();
  const requiredOpen = detail.gates.diligence.requiredOpen;
  const agingNote = agingHint(detail.stage, detail.daysInStage);
  const parts = { detail, dossier, roles, userId, log };
  const own = ownOf(detail);
  const isLive = isLiveStage(detail.stage);
  // Brought in with its answer, a deal is still put right by editing it: it never moved here.
  const isHistory = !isLive && detail.outcome === null;
  const about: RecordRef = {
    entity: 'deal.opportunity',
    id: detail.id,
    name: detail.name,
    under: null,
  };
  return (
    <div data-testid="opportunity-detail">
      <PageHeader
        testId="opportunity-banner"
        crumbs={TRAIL}
        title={`${detail.name}: ${detail.companyName}`}
        meta={
          <span className="pb-meta-list">
            {contextItems(detail).map((item, i) => (
              <span key={i}>{item}</span>
            ))}
          </span>
        }
        actions={
          <span className="pb-pipe-head-actions">
            <StageWord
              stage={detail.stage}
              daysInStage={detail.daysInStage}
              broughtIn={detail.broughtIn}
            />
            <DueLine due={detail.due} />
            <StageActions detail={detail} roles={roles} log={log} />
            {/* A closed deal lives on in its positions, and one that was passed is history. */}
            {isHistory ? null : (
              <EditRecordButton kind="deal" id={detail.id} name={detail.name} onSaid={log.record} />
            )}
            <SimulatedBadge />
          </span>
        }
      />
      <ActionStatus latest={log.latest} testId="opportunity-action-status" />
      <StageStrip stage={detail.stage} />
      <div ref={balanceTiles} className="pb-tiles" data-testid="opportunity-tiles">
        <StatTile
          label="Target commitment"
          value={money(detail.targetCommitment)}
          hint={detail.currency}
        />
        <StatTile
          label="Days in stage"
          value={`${detail.daysInStage}${detail.broughtIn ? '+' : ''}`}
          hint={agingNote ?? broughtInHint(detail) ?? undefined}
          tone={agingNote === null ? undefined : 'watch'}
        />
        <StatTile
          label="Required tasks open"
          value={String(requiredOpen)}
          hint="Diligence tasks required for IC"
          tone={requiredOpen > 0 ? 'watch' : undefined}
        />
        <StatTile
          label="Allocation tie-out"
          value={
            detail.closing === null ? MISSING : words(tieOutLabel(detail.closing.allocationTieOut))
          }
          hint={
            detail.closing === null
              ? `No closing record${isLive ? ' yet' : ''}`
              : 'Received amounts against the closing commitment'
          }
          tone={
            detail.closing === null
              ? undefined
              : detail.closing.allocationTieOut.tiedOut
                ? 'good'
                : 'bad'
          }
        />
      </div>
      <JumpLinks items={partsOf(detail.stage, own, beside)} label="On this page" />
      {read.isError ? (
        <UnavailableState
          card
          error={read.error}
          subject="What stands beside this deal"
          errorTitle="What stands beside this deal could not be read"
          testId="dossier-unavailable"
        />
      ) : (
        <AtHand detail={detail} dossier={dossier} roles={roles} log={log} />
      )}
      <DealPositionsCard detail={detail} onSaid={log.record} />
      {own.gates ? <GatesCard detail={detail} /> : null}
      {read.isError ? null : <BeforeCommittee {...parts} beside={beside} />}
      <DocumentsCard
        home={{ opportunityId: detail.id }}
        empty={noPapers}
        onSaid={log.list}
        testId="opportunity-documents"
      />
      <NotesCard
        about={{ kind: 'deal', id: detail.id, name: detail.name, sponsor: detail.sponsor }}
        onSaid={log.list}
        testId="opportunity-notes"
      />
      {own.tasks ? (
        <DiligenceTasksCard
          opportunityId={detail.id}
          tasks={detail.diligenceTasks}
          carriedOver={detail.gates.diligence.carriedOver}
          roles={roles}
          log={log}
          takesMore={isLive}
        />
      ) : null}
      {dossier === null ? (
        read.isError || !isLive ? null : (
          <WaitingCard title="Papers" id="deal-papers" />
        )
      ) : beside?.papers === true ? (
        <PapersCard detail={detail} dossier={dossier} roles={roles} log={log} />
      ) : null}
      <div id="deal-decision">
        {dossier === null || beside?.votes !== true ? null : (
          <VotesCard detail={detail} dossier={dossier} userId={userId} log={log} />
        )}
        {own.decision ? (
          <IcDecisionsCard
            opportunityId={detail.id}
            stage={detail.stage}
            decisions={detail.icDecisions}
            dossier={dossier}
            roles={roles}
            log={log}
            readOnly={!isLive}
          />
        ) : null}
      </div>
      {dossier === null || beside?.split !== true ? null : (
        <SplitCard detail={detail} dossier={dossier} roles={roles} userId={userId} log={log} />
      )}
      {own.allocations ? (
        <AllocationsEditor
          opportunityId={detail.id}
          name={detail.name}
          rows={detail.allocations}
          totals={detail.allocationTotals}
          targetCommitment={detail.targetCommitment}
          closing={detail.closing}
          roles={roles}
          log={log}
          lock={allocationsLock(detail.stage, detail.closing)}
        />
      ) : null}
      {dossier === null ? null : (
        <>
          <MemoryCard detail={detail} dossier={dossier} />
          <EarlierFundsCard detail={detail} dossier={dossier} />
        </>
      )}
      <DealFitCard detail={detail} />
      <HistoryCard detail={detail} />
      {own.closing ? <ClosingSummaryCard detail={detail} /> : null}
      <RecordTasks
        about={about}
        title="Other tasks"
        empty={
          isLive
            ? 'What is to be done on this deal beside its diligence tasks stands here until it is done.'
            : 'What is still to be done about this deal stands here until it is done.'
        }
      />
      <RecordComments about={about} />
      <ActionLogCard entries={log.entries} />
    </div>
  );
}

/**
 * One deal (docs/04 M5), in the order of the work: the stage and its commands in the header, what
 * comes next and what is offered, the positions a closed deal became, the gates the commands
 * check, what the committee needs first, its documents and notes, the tasks, the papers, the votes
 * and the decision, the shares and the allocations, then what is known from before, the fit, the
 * history, the closing, and what is said and to be done beside all that.
 */
export function OpportunityPage(): ReactNode {
  const { id } = useParams({ from: '/app/pipeline/$id' });
  const me = useQuery(meQuery);
  const q = useQuery(opportunityQuery(id));
  if (q.isPending) return <PageSkeleton tiles={4} rows={8} />;
  if (q.isError) {
    const hidden =
      q.error instanceof ApiError && (q.error.status === 404 || q.error.status === 403);
    return (
      <>
        <Breadcrumbs items={TRAIL} />
        {hidden ? (
          <ErrorState
            title="Opportunity not found or not visible to you"
            detail="There is no opportunity with this id in your view of the pipeline. It may sit behind an information wall you are not on."
          />
        ) : (
          <UnavailableState
            card
            error={q.error}
            subject="This opportunity"
            errorTitle="Opportunity unavailable"
            testId="opportunity-unavailable"
          />
        )}
      </>
    );
  }
  // Every amount of a deal is in the currency of the deal, its closing and its lines included.
  return (
    <AmountsCurrency value={q.data.currency}>
      <TablesOf id={id} name={`${q.data.name}: ${q.data.companyName}`}>
        <Body detail={q.data} roles={me.data?.roles ?? []} userId={me.data?.userId ?? null} />
      </TablesOf>
    </AmountsCurrency>
  );
}
