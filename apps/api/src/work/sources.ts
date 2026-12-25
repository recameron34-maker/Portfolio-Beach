import { and, eq, exists, inArray, isNull, lte, ne, or, sql } from 'drizzle-orm';
import type { SQL } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import type { AnyPgColumn } from 'drizzle-orm/pg-core';
import { alignedQuarterEnd, dayIn } from '@pb/calc';
import {
  backgroundCheckState,
  changeRequestState,
  dataExceptionState,
  documentReviewStatus,
  extractionRunState,
  intakeSource,
  recordKind,
  rolesOfFile,
  rolesOfStep,
  splitState,
  valuationSuggestionState,
} from '@pb/contracts';
import type { ClosingChecklist, DealStage, RecordKind, RecordRef, WorkKind } from '@pb/contracts';
import { asSystemActor, schema } from '@pb/db';
import type { Tx } from '@pb/db';
import {
  VALUATION_IN_FLIGHT_STATES,
  caseWork,
  changeRequestWork,
  checkWork,
  closingWork,
  correctionWork,
  dealWork,
  diligenceWork,
  disclosureWork,
  documentWork,
  exceptionMachine,
  exceptionWork,
  fileWork,
  lateByManager,
  lateWork,
  mentionWork,
  nextStepMachine,
  nextStepWork,
  noticePayment,
  noticeWork,
  packageCommandRecord,
  packageWork,
  rowsOfPosition,
  runWork,
  sourceReviewersOf,
  splitWork,
  statisticWork,
  suggestionWork,
  taskMachine,
  taskWork,
  tieOutFromTotals,
  valuationWork,
  valuesToPropose,
  waitsForConflict,
  wireWork,
} from '@pb/workflows';
import type { NextStepState, WaitingRows, WorkDesk, WorkItem, WorkPerson } from '@pb/workflows';
import { DUE_ORDER, buildNoticeRows, noticesOfPosition } from '../capital/notices.js';
import { loadInstructionRows } from '../capital/register.js';
import { noticesWithPayments, settlementRuleOf } from '../capital/settlement.js';
import { OPEN_STATES, changeRequest, pageChangeRequests } from '../change-requests/queries.js';
import { closingStateOf, loadClosingItems } from '../closing/summary.js';
import { dayOnRecord } from '../common/dates.js';
import { fundOfPosition, loadLate } from '../documents/expected.js';
import { d as document, loadDocuments } from '../documents/rows.js';
import { documentSettingsOf } from '../documents/settings.js';
import { loadRuns, run } from '../extraction/rows.js';
import { pairsAsked } from '../join/doubles.service.js';
import { storedChangeLog } from '../packages/packages.service.js';
import { allocationsOf, loadAllocationTotals } from '../pipeline/allocations.js';
import { loadPeople, loadVoteRounds, waitedFor } from '../pipeline/committee.js';
import type { VoteRound } from '../pipeline/committee.js';
import { loadConflictGates } from '../pipeline/conflict-check.js';
import { loadDecisionsInForce } from '../pipeline/ic.js';
import { LIVE_STAGES, loadOpportunities, stageOf } from '../pipeline/rows.js';
import { conflictCheckRequired } from '../pipeline/settings.js';
import { heldOn, loadInvestmentRows } from '../portfolio/loaders.js';
import { statedEntryDate } from '../portfolio/metrics.js';
import { NOTE_ENTITY, occurredOn, onRecord } from '../relationships/interactions.js';
import { aboutSubject } from '../relationships/subject.js';
import { pageSuggestions, suggestion } from '../suggestions/rows.js';
import { takeBacksAsked } from '../take-back/take-back.service.js';
import { loadComments } from './comments.service.js';
import { givenToOf, isShutOut } from './records.js';
import type { WorkDays, WorkSettings } from './settings.js';
import { loadTasks } from './tasks.service.js';

/*
 * Where the lines of My work come from (decision 0041 D32): one reader for each kind of record. It
 * reads what is open under the caller's own row-level security, with the select its own page reads
 * where there is one, and the rule (controls-work.ts of @pb/workflows) says what each asks for and
 * of whom. A line names its record by its key alone: the names are read for all of them at once,
 * and a record the caller does not read has none (work.service.ts).
 */

export type FoundWork = WorkItem<RecordRef>;

export interface WorkRead {
  /** Whose list it is. */
  reader: WorkPerson;
  today: string;
  /** The zone its days are counted in. */
  zone: string;
  /** One position alone; the whole book when null. */
  position: string | null;
  definitions: WorkSettings;
  days: WorkDays;
  desk: WorkDesk;
  checklist: ClosingChecklist;
}

interface Source {
  kinds: readonly WorkKind[];
  /** Lines of one position; one that is never about a position has none. */
  ofPosition: boolean;
  read: (tx: Tx, at: WorkRead) => Promise<(FoundWork | null)[]>;
}

/** No list of open work is this long, and the readers of the lists take a number. */
const MOST = 10_000;

export const key = (entity: RecordKind, id: string): RecordRef => ({
  entity,
  id,
  name: '',
  under: null,
});
const keyOf = (entity: RecordKind, id: string | null): RecordRef | null =>
  id === null ? null : key(entity, id);
const position = (id: string): RecordRef => key('core.investment', id);

const isPosition = (column: AnyPgColumn, { position: id }: WorkRead): SQL | undefined =>
  id === null ? undefined : eq(column, id);

/** The day a line has been open since, where the time is on record. */
const sinceDay = (at: Date | null, { zone }: WorkRead): string | null =>
  at === null ? null : dayIn(at, zone);

/* ---- Capital ---- */

/** The position a notice is of, else the commitment it draws on, else our vehicle. */
export const aboutNotice = (notice: {
  investmentId: string | null;
  commitmentId: string | null;
  vehicleId: string;
}): RecordRef =>
  keyOf('core.investment', notice.investmentId) ??
  keyOf('core.commitment', notice.commitmentId) ??
  key('core.vehicle', notice.vehicleId);

async function notices(tx: Tx, at: WorkRead): Promise<(FoundWork | null)[]> {
  const open = and(
    ne(schema.capitalNotice.state, 'Reconciled'),
    at.position === null ? undefined : noticesOfPosition(at.position),
  );
  const rows = await buildNoticeRows(tx, at.today, open, { orderBy: DUE_ORDER });
  const beside = await noticesWithPayments(tx, settlementRuleOf(at.definitions), rows);
  return rows.map((row) =>
    noticeWork(
      {
        ...row,
        about: aboutNotice(row),
        payment: noticePayment(row, beside),
      },
      at.desk,
    ),
  );
}

async function wires(tx: Tx, { zone }: WorkRead): Promise<(FoundWork | null)[]> {
  const rows = await loadInstructionRows(tx, eq(schema.wireInstruction.state, 'Proposed'));
  return rows.map(({ counterparty, proposedBy, proposedAt, ...row }) =>
    wireWork({
      ...row,
      about: key(
        counterparty.kind === 'investment' ? 'core.investment' : 'core.sponsor_fund',
        counterparty.id,
      ),
      name: counterparty.name,
      proposedBy: proposedBy.id,
      since: dayIn(proposedAt, zone),
    }),
  );
}

/* ---- Values ---- */

const { valuation } = schema;

/**
 * Who stood behind a suggested value that a version of the same position and quarter carries, as
 * the workflow asks before it lets anybody approve one (workflow.service.ts, sourceReviewers): read
 * as the system actor, so nobody is asked for a step they would be refused.
 */
async function reviewersBehind(
  tx: Tx,
  positions: readonly string[],
  tolerance: number,
): Promise<(investmentId: string, quarterEnd: string) => string[]> {
  if (positions.length === 0) return () => [];
  const accepted = await asSystemActor(tx, (stx) =>
    stx
      .select({
        investmentId: valuation.investmentId,
        periodEnd: valuation.periodEnd,
        state: suggestion.state,
        sourceReviewerIds: suggestion.sourceReviewerIds,
      })
      .from(suggestion)
      .innerJoin(valuation, eq(valuation.id, suggestion.valuationId))
      .where(
        and(eq(suggestion.state, 'Accepted'), inArray(valuation.investmentId, [...positions])),
      ),
  );
  return (investmentId, quarterEnd) =>
    sourceReviewersOf(
      accepted.filter(
        (row) =>
          row.investmentId === investmentId &&
          alignedQuarterEnd(row.periodEnd, tolerance) === quarterEnd,
      ),
    );
}

async function valuations(tx: Tx, at: WorkRead): Promise<(FoundWork | null)[]> {
  const { tolerance } = at.days;
  const step = schema.valuationApproval;
  const rows = await tx
    .select({
      id: valuation.id,
      investmentId: valuation.investmentId,
      periodEnd: valuation.periodEnd,
      version: valuation.version,
      fairValue: valuation.fairValue,
      currency: valuation.currency,
      state: valuation.state,
      preparedBy: valuation.preparedBy,
      // Since its last step, and since it was opened while it has had none.
      since: dayOnRecord(
        sql`coalesce((select max(${step.at}) from ${step} where ${step.valuationId} = ${valuation.id}), ${valuation.createdAt})`,
        at.zone,
      ),
      rowVersion: valuation.rowVersion,
    })
    .from(valuation)
    .where(
      and(
        inArray(valuation.state, [...VALUATION_IN_FLIGHT_STATES]),
        lte(valuation.periodEnd, at.today),
        isPosition(valuation.investmentId, at),
      ),
    );
  const behind = await reviewersBehind(
    tx,
    rows.map((row) => row.investmentId),
    tolerance,
  );
  return rows.map((row) => {
    const quarterEnd = alignedQuarterEnd(row.periodEnd, tolerance);
    return valuationWork(
      {
        ...row,
        about: position(row.investmentId),
        quarterEnd,
        sourceReviewers: behind(row.investmentId, quarterEnd),
      },
      at.days.values,
    );
  });
}

/** The values nobody has begun, of the positions held today (the watchlist's own question). */
async function missingValues(tx: Tx, at: WorkRead): Promise<(FoundWork | null)[]> {
  const { tolerance } = at.days;
  const held = await loadInvestmentRows(tx, {
    where: and(heldOn(at.today), isPosition(schema.investment.id, at)),
  });
  const newest = new Map(
    (
      await tx
        .select({
          investmentId: valuation.investmentId,
          periodEnd: sql<string>`max(${valuation.periodEnd})::text`,
        })
        .from(valuation)
        .where(
          and(
            inArray(valuation.state, ['Locked', ...VALUATION_IN_FLIGHT_STATES]),
            lte(valuation.periodEnd, at.today),
            isPosition(valuation.investmentId, at),
          ),
        )
        .groupBy(valuation.investmentId)
    ).map((row) => [row.investmentId, row.periodEnd]),
  );
  const suggested = await tx
    .select({ investmentId: suggestion.investmentId, periodEnd: suggestion.periodEnd })
    .from(suggestion)
    .where(and(eq(suggestion.state, 'Open'), isPosition(suggestion.investmentId, at)));
  return valuesToPropose(
    held.map((row) => ({
      id: row.id,
      about: position(row.id),
      dealType: row.dealType,
      entryDate: statedEntryDate(row),
      newest: newest.get(row.id) ?? null,
      suggested: suggested
        .filter(({ investmentId }) => investmentId === row.id)
        .map(({ periodEnd }) => alignedQuarterEnd(periodEnd, tolerance)),
    })),
    at.today,
    { days: at.days.values, toleranceDays: tolerance, roles: rolesOfStep('propose_value') },
  );
}

async function suggestions(tx: Tx, at: WorkRead): Promise<(FoundWork | null)[]> {
  const open = [eq(suggestion.state, 'Open'), isPosition(suggestion.investmentId, at)];
  return (await pageSuggestions(tx, open, MOST)).map((row) =>
    suggestionWork({
      id: row.id,
      about: position(row.investmentId),
      state: valuationSuggestionState.parse(row.state),
      quarterEnd: alignedQuarterEnd(row.periodEnd, at.days.tolerance),
      value: row.suggestedValue,
      // The table keeps dollars alone (decision 0023).
      currency: 'USD',
      since: sinceDay(row.createdAt, at),
      rowVersion: row.rowVersion,
    }),
  );
}

async function baseCases(tx: Tx, at: WorkRead): Promise<(FoundWork | null)[]> {
  const base = schema.underwritingCase;
  const rows = await tx
    .select({
      id: base.id,
      investmentId: base.investmentId,
      state: base.state,
      version: base.version,
      document: base.sourceDocumentId,
      note: base.sourceNote,
      enteredBy: base.enteredBy,
      since: dayOnRecord(base.enteredAt, at.zone),
      rowVersion: base.rowVersion,
    })
    .from(base)
    .where(and(eq(base.state, 'Draft'), isPosition(base.investmentId, at)));
  return rows.map((row) =>
    caseWork({
      ...row,
      about: position(row.investmentId),
      hasSource: row.document !== null || row.note !== null,
    }),
  );
}

/* ---- Files and papers ---- */

const NO_ROWS: WaitingRows = { toAdd: 0, forApprover: 0, toSettle: 0 };

/**
 * The rows of files nobody has decided on, as far as the caller reads them: one behind a wall
 * waits for whoever is inside it. A row of the book that is on record already adds nothing and is
 * closed with the others, and one that changes a locked value is left for an approver
 * (book/commands.ts).
 */
async function waitingRows(
  tx: Tx,
  fileIds: readonly string[],
): Promise<ReadonlyMap<string, WaitingRows>> {
  const out = new Map<string, WaitingRows>();
  if (fileIds.length === 0) return out;
  const row = schema.intakeRow;
  const value = schema.stagedValuation;
  const count = (where: SQL): SQL<number> => sql<number>`(count(*) filter (where ${where}))::int`;
  const found = [
    ...(await tx
      .select({
        fileId: row.intakeFileId,
        toAdd: count(
          sql`${row.status} = 'validated' and coalesce(${row.payload}->>'effect', '') <> 'unchanged'`,
        ),
        forApprover: count(
          sql`${row.status} = 'validated' and coalesce((${row.payload}->>'needsApprover')::boolean, false)`,
        ),
        toSettle: count(sql`${row.status} = 'flagged'`),
      })
      .from(row)
      .where(inArray(row.intakeFileId, [...fileIds]))
      .groupBy(row.intakeFileId)),
    ...(await tx
      .select({
        fileId: value.intakeFileId,
        toAdd: count(sql`${value.status} = 'validated'`),
        forApprover: sql<number>`0`,
        toSettle: count(sql`${value.status} = 'flagged'`),
      })
      .from(value)
      .where(inArray(value.intakeFileId, [...fileIds]))
      .groupBy(value.intakeFileId)),
  ];
  for (const { fileId, ...rows } of found) if (fileId !== null) out.set(fileId, rows);
  return out;
}

async function files(tx: Tx, { zone }: WorkRead): Promise<(FoundWork | null)[]> {
  const file = schema.intakeFile;
  const open = await tx
    .select({
      id: file.id,
      fileName: file.fileName,
      source: file.source,
      since: dayOnRecord(file.receivedAt, zone),
      rowVersion: file.rowVersion,
    })
    .from(file)
    .where(inArray(file.status, ['validated', 'flagged']));
  const rows = await waitingRows(
    tx,
    open.map((one) => one.id),
  );
  return open.map((one) =>
    fileWork(
      { ...one, rows: rows.get(one.id) ?? NO_ROWS },
      rolesOfFile(intakeSource.parse(one.source)),
    ),
  );
}

/** What somebody asked to take back, to join or to make two again. */
async function corrections(tx: Tx, { reader, zone }: WorkRead): Promise<(FoundWork | null)[]> {
  const files = await takeBacksAsked(tx, reader.id);
  const pairs = await pairsAsked(tx, reader.id);
  return [
    ...files.map(({ fileId, fileName, askerId, askedBy, askedAt }) =>
      correctionWork<RecordRef>({
        id: fileId,
        what: 'take_back',
        fileName,
        pair: null,
        askedBy: askerId,
        askerName: askedBy,
        since: dayIn(askedAt, zone),
      }),
    ),
    ...pairs.map(({ item, of, request }) =>
      correctionWork<RecordRef>({
        id: of.id,
        what: request.what,
        fileName: null,
        pair: item,
        askedBy: of.askedBy,
        askerName: request.askedBy,
        since: dayIn(of.askedAt, zone),
      }),
    ),
  ];
}

async function runs(tx: Tx, at: WorkRead): Promise<(FoundWork | null)[]> {
  const rows = await loadRuns(tx, {
    where: and(
      eq(run.state, 'Succeeded'),
      isNull(run.approvedAt),
      isPosition(run.investmentId, at),
    ),
    limit: MOST,
  });
  return rows.map((row) =>
    runWork(
      {
        id: row.id,
        about: keyOf('core.investment', row.investmentId) ?? keyOf('doc.document', row.documentId),
        state: extractionRunState.parse(row.state),
        approved: row.approvedAt !== null,
        title: row.documentTitle,
        periodEnd: row.periodEnd,
        since: sinceDay(row.finishedAt, at),
        rowVersion: row.rowVersion,
      },
      rolesOfStep('review_figures'),
    ),
  );
}

async function documents(tx: Tx, at: WorkRead): Promise<(FoundWork | null)[]> {
  const rows = await loadDocuments(tx, {
    where: and(eq(document.reviewStatus, 'NeedsReview'), isPosition(document.investmentId, at)),
    limit: MOST,
  });
  return rows.map((row) =>
    documentWork({
      id: row.id,
      // What it was filed under, the nearest first; a paper nobody placed yet is about nothing.
      about:
        keyOf('core.investment', row.investmentId) ??
        keyOf('core.sponsor_fund', row.sponsorFundId) ??
        keyOf('core.sponsor', row.sponsorId),
      reviewStatus: documentReviewStatus.parse(row.reviewStatus),
      title: row.title,
      docType: row.docType,
      since: sinceDay(row.receivedAt, at),
    }),
  );
}

async function latePapers(tx: Tx, at: WorkRead): Promise<(FoundWork | null)[]> {
  const late = (await loadLate(tx, at.definitions, at)).map(({ row }) => row);
  const asked =
    at.position === null
      ? late
      : rowsOfPosition(late, {
          investmentId: at.position,
          fundId: await fundOfPosition(tx, at.position),
        });
  const { askAgainAfterDays } = documentSettingsOf(at.definitions);
  return lateByManager(asked).map(({ sponsorId, items }) =>
    lateWork(
      { about: key('core.sponsor', sponsorId), items },
      askAgainAfterDays,
      rolesOfStep('ask_manager'),
    ),
  );
}

const OPEN_EXCEPTIONS = exceptionMachine.states.filter(
  (state) => !exceptionMachine.terminal.includes(state),
);

/** Findings, each about the position its row is linked to, or the paper it could not read. */
async function exceptions(tx: Tx, at: WorkRead): Promise<(FoundWork | null)[]> {
  const x = schema.dataException;
  const row = schema.intakeRow;
  const value = schema.stagedValuation;
  const file = schema.intakeFile;
  const linked = sql<
    string | null
  >`coalesce(${row.payload}->'link'->>'investmentId', ${value.investmentId}::text)`;
  const rows = await tx
    .select({
      id: x.id,
      entity: x.entity,
      entityId: x.entityId,
      ruleId: x.ruleId,
      state: x.state,
      investmentId: linked,
      documentId: run.documentId,
      fileName: file.fileName,
      since: dayOnRecord(x.createdAt, at.zone),
      rowVersion: x.rowVersion,
    })
    .from(x)
    .leftJoin(row, and(eq(x.entity, 'stg.intake_row'), eq(row.id, x.entityId)))
    .leftJoin(value, and(eq(x.entity, 'stg.valuation'), eq(value.id, x.entityId)))
    .leftJoin(run, and(eq(x.entity, 'doc.extraction_run'), eq(run.id, x.entityId)))
    .leftJoin(file, sql`${file.id} = coalesce(${row.intakeFileId}, ${value.intakeFileId})`)
    .where(
      and(
        inArray(x.state, OPEN_EXCEPTIONS),
        at.position === null ? undefined : sql`${linked} = ${at.position}`,
      ),
    );
  return rows.map(({ entity, entityId, investmentId, documentId, ...one }) =>
    exceptionWork({
      ...one,
      about:
        keyOf('core.investment', investmentId) ??
        keyOf('doc.document', entity === 'doc.document' ? entityId : documentId) ??
        keyOf('mon.deal_change_request', entity === 'mon.deal_change_request' ? entityId : null),
      state: dataExceptionState.parse(one.state),
    }),
  );
}

/* ---- Deals ---- */

async function changeRequests(tx: Tx, at: WorkRead): Promise<(FoundWork | null)[]> {
  const open = [
    inArray(changeRequest.state, [...OPEN_STATES]),
    isPosition(changeRequest.investmentId, at),
  ];
  return (await pageChangeRequests(tx, open, MOST)).map((row) =>
    changeRequestWork({
      id: row.id,
      about: position(row.investmentId),
      state: changeRequestState.parse(row.state),
      changeType: row.changeType,
      summary: row.summary,
      owner: givenToOf(row.ownerId, row.ownerName, row.ownerGone),
      effectiveDate: row.effectiveDate,
      since: sinceDay(row.createdAt, at),
      rowVersion: row.rowVersion,
    }),
  );
}

const { opportunity } = schema;

/** What the votes of a deal at the committee still wait for; null for a team that keeps no votes. */
const votesOf = (
  round: VoteRound | undefined,
  names: ReadonlyMap<string, string>,
): { waiting: WorkPerson[]; carries: boolean } | null =>
  round === undefined
    ? null
    : { waiting: waitedFor(round, names), carries: round.tally.carries !== null };

/** The deals of these whose lead cannot open them any more. */
async function ledByNobody(tx: Tx, where: SQL): Promise<ReadonlySet<string>> {
  const { appUser } = schema;
  const rows = await tx
    .select({ id: opportunity.id })
    .from(opportunity)
    .innerJoin(appUser, eq(appUser.id, opportunity.ownerId))
    .where(and(where, isShutOut(appUser, 'deal.opportunity', opportunity.id)));
  return new Set(rows.map(({ id }) => id));
}

/** The live deals: what each is due next, and what the tables of its stage ask before it goes on. */
async function deals(tx: Tx, { zone, today, definitions }: WorkRead): Promise<FoundWork[]> {
  const isLive = inArray(opportunity.stage, [...LIVE_STAGES]);
  const live = await loadOpportunities(tx, { zone, where: isLive });
  const at = (stage: DealStage): string[] =>
    live.flatMap((deal) => (deal.stage === stage ? [deal.id] : []));

  const conflicts = await loadConflictGates(
    tx,
    live.filter(({ stage }) => waitsForConflict(stage)),
    conflictCheckRequired(definitions),
  );
  const rounds = await loadVoteRounds(tx, at('IC'));
  const decided = await loadDecisionsInForce(tx, at('IC'));
  const names = rounds.size === 0 ? new Map<string, string>() : await loadPeople(tx);
  const confirmed = await confirmedCloses(tx, at('Closing'));
  const alone = await ledByNobody(tx, isLive);
  const lines = live.flatMap((deal) => {
    const { decision = null } = decided.get(deal.id) ?? {};
    return dealWork(
      {
        ...deal,
        about: key('deal.opportunity', deal.id),
        stage: stageOf(deal.stage),
        stageEnteredOn: deal.stageEnteredOn ?? deal.receivedDate,
        lead: givenToOf(deal.ownerId, deal.ownerName, alone.has(deal.id)),
        conflict: conflicts.get(deal.id) ?? null,
        committee:
          deal.stage !== 'IC'
            ? null
            : {
                votes: votesOf(rounds.get(deal.id), names),
                decision: decision === 'approved' || decision === 'declined' ? decision : null,
              },
        confirmedClose: confirmed.get(deal.id) ?? null,
      },
      today,
    );
  });

  const { split } = schema;
  const sent = await tx
    .select({
      id: split.id,
      dealId: split.opportunityId,
      state: split.state,
      amount: split.amount,
      currency: opportunity.currency,
      preparedBy: split.preparedBy,
      answerBy: opportunity.answerBy,
      since: dayOnRecord(split.createdAt, zone),
    })
    .from(split)
    .innerJoin(opportunity, eq(opportunity.id, split.opportunityId))
    .where(and(eq(split.state, 'Sent'), isLive));
  return [
    ...lines,
    ...sent.flatMap(
      ({ dealId, ...one }) =>
        splitWork({
          ...one,
          about: key('deal.opportunity', dealId),
          state: splitState.parse(one.state),
        }) ?? [],
    ),
  ];
}

/** The day each of these deals closes, where operations have confirmed that it did. */
async function confirmedCloses(
  tx: Tx,
  dealIds: readonly string[],
): Promise<ReadonlyMap<string, string>> {
  const { closing } = schema;
  if (dealIds.length === 0) return new Map();
  const rows = await tx
    .select({ dealId: closing.opportunityId, on: closing.closeDate })
    .from(closing)
    .where(and(eq(closing.state, 'OpsConfirmed'), inArray(closing.opportunityId, [...dealIds])));
  return new Map(rows.flatMap(({ dealId, on }) => (dealId === null ? [] : [[dealId, on]])));
}

async function closings(tx: Tx, at: WorkRead): Promise<(FoundWork | null)[]> {
  const { closing } = schema;
  const open = await tx
    .select({
      id: closing.id,
      opportunityId: closing.opportunityId,
      investmentId: closing.investmentId,
      state: closing.state,
      closeDate: closing.closeDate,
      commitmentAmount: closing.commitmentAmount,
      dealStage: opportunity.stage,
      since: dayOnRecord(closing.createdAt, at.zone),
    })
    .from(closing)
    .leftJoin(opportunity, eq(opportunity.id, closing.opportunityId))
    .where(
      and(
        eq(closing.state, 'Open'),
        at.position === null
          ? undefined
          : or(isPosition(closing.investmentId, at), isPosition(opportunity.investmentId, at)),
      ),
    );
  const roles = {
    papers: rolesOfStep('receive_paper'),
    allocations: rolesOfStep('settle_allocations'),
  };
  const lines: FoundWork[] = [];
  // A deal closes now and then: few are open on one day.
  for (const one of open) {
    const items = await loadClosingItems(tx, one.id, at.checklist);
    const totals = await loadAllocationTotals(
      tx,
      allocationsOf(one.opportunityId, one.investmentId),
    );
    lines.push(
      ...closingWork(
        {
          ...one,
          about:
            keyOf('deal.opportunity', one.opportunityId) ??
            keyOf('core.investment', one.investmentId),
          state: closingStateOf(one.state),
          tiedOut: tieOutFromTotals(one.commitmentAmount, totals).tiedOut,
          items,
        },
        roles,
      ),
    );
  }
  return lines;
}

async function diligence(tx: Tx, at: WorkRead): Promise<(FoundWork | null)[]> {
  const task = schema.diligenceTask;
  const check = schema.backgroundCheck;
  const owner = alias(schema.appUser, 'diligence_owner');
  const rows = await tx
    .select({
      id: task.id,
      dealId: task.opportunityId,
      dealStage: opportunity.stage,
      title: task.title,
      ownerId: task.ownerId,
      ownerName: owner.displayName,
      ownerGone: isShutOut(owner, 'deal.opportunity', task.opportunityId),
      dueDate: task.dueDate,
      since: dayOnRecord(task.createdAt, at.zone),
      answerBy: opportunity.answerBy,
      checkId: task.backgroundCheckId,
      checkState: check.state,
      requestedBy: check.requestedBy,
    })
    .from(task)
    .innerJoin(opportunity, eq(opportunity.id, task.opportunityId))
    .leftJoin(owner, eq(owner.id, task.ownerId))
    .leftJoin(check, eq(check.id, task.backgroundCheckId))
    .where(and(eq(task.status, 'open'), isPosition(opportunity.investmentId, at)));
  return rows.map(
    ({ dealId, ownerId, ownerName, ownerGone, checkId, checkState, requestedBy, ...row }) => {
      const about = key('deal.opportunity', dealId);
      if (checkId === null)
        return diligenceWork({ ...row, about, owner: givenToOf(ownerId, ownerName, ownerGone) });
      // A check is read by fewer people than the tasks of its deal: nobody else is told that it waits.
      return checkState === null || requestedBy === null
        ? null
        : checkWork({ ...row, about, state: backgroundCheckState.parse(checkState), requestedBy });
    },
  );
}

/* ---- Reports to clients ---- */

async function packages(tx: Tx, at: WorkRead): Promise<(FoundWork | null)[]> {
  const pack = schema.reportingPackage;
  const found = schema.qaResult;
  const rows = await tx
    .select({
      id: pack.id,
      clientId: pack.clientId,
      state: pack.state,
      periodEnd: pack.periodEnd,
      version: pack.version,
      preparedBy: pack.preparedBy,
      submittedBy: pack.submittedBy,
      changeLog: pack.changeLog,
      since: dayOnRecord(pack.updatedAt, at.zone),
      rowVersion: pack.rowVersion,
    })
    .from(pack)
    .where(ne(pack.state, 'Released'));
  if (rows.length === 0) return [];
  // What the latest run of the checks found and nobody has overridden.
  const failed = await tx
    .select({
      packageId: found.packageId,
      runNo: found.runNo,
      n: sql<number>`(count(*) filter (where not ${found.passed} and ${found.overrideReason} is null))::int`,
    })
    .from(found)
    .where(
      inArray(
        found.packageId,
        rows.map((row) => row.id),
      ),
    )
    .groupBy(found.packageId, found.runNo)
    .orderBy(found.runNo);
  const latest = new Map(failed.map(({ packageId, n }) => [packageId, n]));
  return rows.map(({ clientId, preparedBy, changeLog, ...row }) => {
    const record = packageCommandRecord({
      preparedBy,
      changeLog: storedChangeLog.parse(changeLog),
      submittedBy: row.submittedBy,
    });
    return packageWork(
      {
        ...row,
        about: key('core.client', clientId),
        failed: latest.get(row.id) ?? 0,
        preparers: [preparedBy, ...record.generatedBy, ...record.overriddenBy],
      },
      at.days.reports,
    );
  });
}

async function disclosures(tx: Tx, { zone }: WorkRead): Promise<(FoundWork | null)[]> {
  const text = schema.disclosure;
  const rows = await tx
    .select({
      id: text.id,
      state: text.state,
      code: text.code,
      version: text.version,
      effectiveFrom: text.effectiveFrom,
      writtenBy: text.writtenBy,
      since: dayOnRecord(text.createdAt, zone),
      rowVersion: text.rowVersion,
    })
    .from(text)
    .where(eq(text.state, 'Draft'));
  return rows.map((row) => disclosureWork(row));
}

async function statistics(tx: Tx, at: WorkRead): Promise<(FoundWork | null)[]> {
  const stat = schema.approvedStatistic;
  const rows = await tx
    .select({
      id: stat.id,
      state: stat.state,
      name: stat.name,
      asOf: stat.asOf,
      expiresAt: stat.expiresAt,
      proposedBy: stat.proposedBy,
      since: dayOnRecord(stat.proposedAt, at.zone),
      rowVersion: stat.rowVersion,
    })
    .from(stat)
    .where(eq(stat.state, 'Proposed'));
  return rows.map((row) => statisticWork(row, at.today));
}

/* ---- What people give each other ---- */

/** Whether a record is the position, or stands under it: a value of it, a notice, a base case. */
const isAt = (about: RecordRef | null, id: string): boolean =>
  about?.id === id || about?.under?.id === id;

async function tasks(tx: Tx, at: WorkRead): Promise<(FoundWork | null)[]> {
  const open = await loadTasks(tx, at.zone, eq(schema.task.state, taskMachine.initial));
  return open
    .filter(({ about }) => at.position === null || isAt(about, at.position))
    .map((task) => taskWork(task));
}

/** The next steps of notes the caller reads (docs/18 section 27), with what each note is about. */
export async function loadSteps(
  tx: Tx,
  zone: string,
  where: SQL | undefined,
): Promise<FoundStep[]> {
  const { task, interaction, appUser } = schema;
  const rows = await tx
    .select({
      id: task.id,
      title: task.title,
      state: task.state,
      ownerId: task.ownerId,
      ownerName: appUser.displayName,
      ownerGone: isShutOut(appUser, NOTE_ENTITY, interaction.id),
      dueDate: task.dueDate,
      since: dayOnRecord(task.createdAt, zone),
      type: interaction.type,
      on: occurredOn(zone),
      sponsorId: interaction.sponsorId,
      opportunityId: interaction.opportunityId,
      investmentId: interaction.investmentId,
    })
    .from(task)
    .innerJoin(interaction, eq(interaction.id, task.regardingId))
    .leftJoin(appUser, eq(appUser.id, task.ownerId))
    .where(and(eq(task.regardingEntity, NOTE_ENTITY), onRecord, where));
  return rows.map(({ state, ownerId, ownerName, ownerGone, type, on, ...row }) => ({
    id: row.id,
    title: row.title,
    dueDate: row.dueDate,
    since: row.since,
    state: state as NextStepState,
    owner: givenToOf(ownerId, ownerName, ownerGone),
    note: { type, on },
    about:
      keyOf('core.investment', row.investmentId) ??
      keyOf('deal.opportunity', row.opportunityId) ??
      key('core.sponsor', row.sponsorId),
  }));
}
type FoundStep = Parameters<typeof nextStepWork<RecordRef>>[0];

/** With a position come those about the deal it came from, as they do on its own page. */
async function nextSteps(tx: Tx, at: WorkRead): Promise<(FoundWork | null)[]> {
  const open = await loadSteps(
    tx,
    at.zone,
    and(
      eq(schema.task.state, nextStepMachine.initial),
      at.position === null ? undefined : await aboutSubject(tx, 'position', at.position),
    ),
  );
  return open.map((step) => nextStepWork(step));
}

/** The comments that name the reader and that they have not opened yet. */
async function mentions(tx: Tx, at: WorkRead): Promise<(FoundWork | null)[]> {
  const { comment, commentMention: named } = schema;
  const waiting = await loadComments(
    tx,
    at.reader.id,
    exists(
      tx
        .select({ id: named.commentId })
        .from(named)
        .where(
          and(
            eq(named.commentId, comment.id),
            eq(named.userId, at.reader.id),
            isNull(named.openedAt),
          ),
        ),
    ),
  );
  return waiting.map(({ id, about, body, by, at: said }) =>
    mentionWork({
      id,
      about: key(recordKind.parse(about.entity), about.id),
      body,
      by,
      on: dayIn(said, at.zone),
      reader: at.reader,
    }),
  );
}

/* ---- All of them ---- */

/** In no order that matters: the rule sorts the lines. */
export const WORK_SOURCES: readonly Source[] = [
  { kinds: ['notice'], ofPosition: true, read: notices },
  { kinds: ['wire'], ofPosition: false, read: wires },
  { kinds: ['valuation'], ofPosition: true, read: valuations },
  { kinds: ['value_to_propose'], ofPosition: true, read: missingValues },
  { kinds: ['suggestion'], ofPosition: true, read: suggestions },
  { kinds: ['base_case'], ofPosition: true, read: baseCases },
  { kinds: ['file'], ofPosition: false, read: files },
  { kinds: ['correction'], ofPosition: false, read: corrections },
  { kinds: ['extraction'], ofPosition: true, read: runs },
  { kinds: ['document'], ofPosition: true, read: documents },
  { kinds: ['late_documents'], ofPosition: true, read: latePapers },
  { kinds: ['exception'], ofPosition: true, read: exceptions },
  { kinds: ['change_request'], ofPosition: true, read: changeRequests },
  { kinds: ['deal'], ofPosition: false, read: deals },
  { kinds: ['closing'], ofPosition: true, read: closings },
  { kinds: ['diligence'], ofPosition: true, read: diligence },
  { kinds: ['package'], ofPosition: false, read: packages },
  { kinds: ['disclosure'], ofPosition: false, read: disclosures },
  { kinds: ['statistic'], ofPosition: false, read: statistics },
  { kinds: ['question', 'task'], ofPosition: true, read: tasks },
  { kinds: ['next_step'], ofPosition: true, read: nextSteps },
  { kinds: ['mention'], ofPosition: false, read: mentions },
];
