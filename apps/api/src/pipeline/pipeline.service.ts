import { randomUUID } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import { and, desc, eq, lt, or, sql } from 'drizzle-orm';
import type { SQL } from 'drizzle-orm';
import type { AdapterSet, Principal } from '@pb/adapters';
import type {
  AllocationsPutBody,
  ClosingChecklist,
  DiligenceTaskCommandBody,
  DiligenceTaskCreateBody,
  DiligenceTemplates,
  FitMeasureKey,
  IcDecisionBody,
  OpportunityCommandBody,
  OpportunityCreateBody,
  OpportunityDetail,
  OpportunityFit,
  OpportunityGates,
  OpportunityPage,
  OpportunityRow,
  opportunityListQuery,
} from '@pb/contracts';
import { schema } from '@pb/db';
import type { Tx } from '@pb/db';
import {
  CLOSING_NOT_CONFIRMED_REFUSAL,
  CLOSING_REENTERED_REASON,
  attempt,
  closingMachine,
  dealEntryRefusal,
  dealStageMachine,
  fitFlagApplies,
  fundFitFlags,
  isDealEntryStage,
  totalsForReader,
} from '@pb/workflows';
import type { ClosingState } from '@pb/workflows';
import type { z } from 'zod';
import { closingGateOf, closingStateOf, loadClosingView } from '../closing/summary.js';
import type { ClosingView } from '../closing/summary.js';
import { decodeCursor, encodeCursor } from '../common/cursor.js';
import { ProblemError, workflowProblem } from '../common/problem.js';
import { requireFreshRow } from '../common/row-version.js';
import { systemStep } from '../common/system-step.js';
import { ADAPTERS, CLOSING_CHECKLIST, DEFINITIONS, DILIGENCE_TEMPLATES } from '../common/tokens.js';
import { requireUuid } from '../common/validate.js';
import { DbService } from '../db/db.service.js';
import type { AuditEntry, AuditWriter } from '../db/db.service.js';
import { bookCurrencyOf, inBookCurrency } from '../portfolio/money.js';
import type { CurrencyDefinitions } from '../portfolio/money.js';
import {
  allocationsOf,
  loadAllocationRows,
  loadAllocationTotals,
  loadVehicleShares,
  replaceAllocations,
  requireLinesOpen,
} from './allocations.js';
import { loadConflictGate } from './conflict-check.js';
import { convertDeal } from './convert.js';
import type { Conversion } from './convert.js';
import { loadDealPositions, loadFundCommitmentGate } from './deal-positions.js';
import { fitFlagFloorsOf, fitOf, fitThresholdsOf, loadFitBook, loadOpportunityFit } from './fit.js';
import { createTask, createTemplateTasks, diligenceGate, taskCommand } from './diligence.js';
import { icConditionTaskConfigOf, latestDecisionApproved, recordDecision } from './ic.js';
import { openOpportunities } from './open.js';
import type { DealMore } from './open.js';
import { sourcesOf } from './offer.js';
import { requireAppUser, requireTaxonomyCodes } from './refs.js';
import {
  ENTITY,
  NOT_FOUND,
  conflict,
  loadIcDecisions,
  loadOpportunities,
  searchConditions,
  loadStageHistory,
  loadTasks,
  lockOpportunity,
  requireMoney,
  stageOf,
  toOpportunityRow,
} from './rows.js';
import type { LoadedOpportunity, LockedOpportunity } from './rows.js';
import { conflictCheckRequired, dueSoonDaysOf } from './settings.js';
import { requireSplitInForce } from './split.js';

/*
 * The pipeline (docs/04 M5 skeleton, docs/18 section 4, decision 0013): opportunities with their
 * stage commands through dealStageMachine. A command locks the opportunity, reads the gates from
 * the same rows the detail shows (the diligence tasks, the latest IC decision, the closing's
 * checklist and allocation tie-out), runs the machine for the role, the transition and the
 * preconditions, writes the stage with a guard on the stage and row version it read, appends the
 * stage history row and audits the change with the stage before and after. Advancing Approved to
 * Closing opens the closing record (docs/18 section 12) with the checklist from config, or, for a
 * deal that was passed and reopened, rewrites the record it had and returns it to Open so
 * operations confirm again; advancing Closing to Closed converts the deal into a position for each
 * vehicle that took part, with the data captured once and the opportunity's walls carried to each
 * (convert.ts). A deal into a fund must be able to become its commitments before its closing opens
 * and when it closes (deal-positions.ts). Anything the caller cannot see is 404 (row-level security
 * carries the opportunity wall).
 */

export type OpportunityListOptions = z.infer<typeof opportunityListQuery>;

const opp = schema.opportunity;
const history = schema.opportunityStageHistory;
const closingTable = schema.closing;
const closingItem = schema.closingItem;
const UUID = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';
/** The cursor is "receivedDate|id" of the last row, the list's sort key (newest received first). */
const CURSOR = new RegExp(`^(\\d{4}-\\d{2}-\\d{2})\\|(${UUID})$`);
/** The reason on record when a confirmed closing returns to Open because its deal came back to Closing. */
const CLOSING_REENTERED = CLOSING_REENTERED_REASON;

const validation = (path: string, message: string): ProblemError =>
  new ProblemError(400, 'validation', 'Invalid body', [{ path, message }]);

/** What a deal keeps of the answer it was brought in with: gone when the deal is live again. */
const BROUGHT_IN_WITH = ['outcome', 'decidedOn', 'askedAmount', 'receivedAmount'] as const;

/** What comes next and what is offered, as the form gives it: each term typed here has that said of it. */
function offeredBy(body: OpportunityCreateBody, today: string): DealMore & { ownerId?: string } {
  const terms = {
    strategy: body.strategy ?? null,
    roundSize: body.roundSize ?? null,
    offeredAmount: body.offeredAmount ?? null,
    offeredFee: body.offeredFee ?? null,
    offeredCarry: body.offeredCarry ?? null,
    offeredCostShare: body.offeredCostShare ?? null,
  };
  const termsFrom = body.termsFrom ?? null;
  return {
    ...terms,
    termsFrom,
    termSources: sourcesOf(terms, {
      from: termsFrom,
      fileName: null,
      sheet: null,
      row: null,
      on: today,
    }),
    answerBy: body.answerBy ?? null,
    expectedClose: body.expectedClose ?? null,
    nextStep: body.nextStep ?? null,
    parkedUntil: body.parkedUntil ?? null,
    previousFundId: body.previousFundId ?? null,
    ...(body.ownerId === undefined ? {} : { ownerId: body.ownerId }),
  };
}

@Injectable()
export class PipelineService {
  constructor(
    private readonly db: DbService,
    @Inject(ADAPTERS) private readonly adapters: AdapterSet,
    @Inject(DILIGENCE_TEMPLATES) private readonly templates: DiligenceTemplates,
    @Inject(CLOSING_CHECKLIST) private readonly checklist: ClosingChecklist,
    @Inject(DEFINITIONS)
    private readonly definitions: CurrencyDefinitions & { dealFit?: unknown; pipeline?: unknown },
  ) {}

  /** A deal as its row, with what it is due today. */
  private rowOf(row: LoadedOpportunity): OpportunityRow {
    return toOpportunityRow(row, this.adapters.clock.today(), dueSoonDaysOf(this.definitions));
  }

  /**
   * The board's rows, newest received first, paged on (receivedDate, id), filtered by stage and
   * deal lead and searched by name, sponsor, pass reason and the day the stage was entered.
   */
  async list(
    principal: Principal,
    requestId: string,
    opts: OpportunityListOptions,
  ): Promise<OpportunityPage> {
    const { zone } = this.adapters.clock;
    const today = this.adapters.clock.today();
    const conditions: (SQL | undefined)[] = [];
    if (opts.stage !== undefined) conditions.push(eq(opp.stage, opts.stage));
    if (opts.ownerId !== undefined) conditions.push(eq(opp.ownerId, opts.ownerId));
    conditions.push(...searchConditions(opts, zone));
    if (opts.cursor !== undefined) {
      const [receivedDate = '', id = ''] = decodeCursor(opts.cursor, CURSOR, [1]);
      const date = sql`${receivedDate}::date`;
      conditions.push(
        or(
          lt(opp.receivedDate, date),
          and(eq(opp.receivedDate, date), lt(opp.id, sql`${id}::uuid`)),
        ),
      );
    }
    const thresholds = fitThresholdsOf(this.definitions);
    const floors = fitFlagFloorsOf(this.definitions);
    const asked = inBookCurrency(this.definitions);
    return this.db.run(principal, requestId, async (tx) => {
      const rows = await loadOpportunities(tx, {
        zone,
        where: and(...conditions),
        orderBy: [desc(opp.receivedDate), desc(opp.id)],
        limit: opts.limit + 1,
      });
      const page = rows.slice(0, opts.limit);
      const last = page[page.length - 1];
      // The fund-fit flag of every deal in flight, from one read of the book the caller may see
      // today; a page of settled deals reads no book at all.
      const inFlight = page.filter((r) => fitFlagApplies(r.stage));
      const book = inFlight.length === 0 ? null : await loadFitBook(tx, today, asked, inFlight);
      const flagsOf = (r: (typeof page)[number]): FitMeasureKey[] | null =>
        book === null || !fitFlagApplies(r.stage)
          ? null
          : fundFitFlags(fitOf(book, r, thresholds).measures, floors, r.dealType);
      return {
        items: page.map((r) => ({ ...this.rowOf(r), fitFlags: flagsOf(r) })),
        nextCursor:
          rows.length > opts.limit && last !== undefined
            ? encodeCursor([last.receivedDate, last.id])
            : null,
      };
    });
  }

  /** One opportunity with everything the workspace shows; 404 when the caller cannot see it. The open is audited. */
  async detail(principal: Principal, requestId: string, id: string): Promise<OpportunityDetail> {
    requireUuid(id, NOT_FOUND);
    return this.db.run(principal, requestId, async (tx, audit) => {
      const detail = await this.loadDetail(tx, id);
      await audit({ action: 'opportunity.read', entity: ENTITY, entityId: id });
      return detail;
    });
  }

  /**
   * How a deal the caller can see sits against the portfolio they can see, as of a date (today
   * when none is asked for): the fit measures of docs/08 section 8 with the figures behind them.
   */
  async fit(
    principal: Principal,
    requestId: string,
    id: string,
    asOf: string | undefined,
  ): Promise<OpportunityFit> {
    requireUuid(id, NOT_FOUND);
    const thresholds = fitThresholdsOf(this.definitions);
    const asked = inBookCurrency(this.definitions);
    const at = asOf ?? this.adapters.clock.today();
    return this.db.run(principal, requestId, async (tx, audit) => {
      const row = await this.loadOne(tx, id);
      const fit = await loadOpportunityFit(tx, row, at, thresholds, asked);
      await audit({ action: 'opportunity.fit.read', entity: ENTITY, entityId: id });
      return fit;
    });
  }

  /** A new deal at the stage it stands at, led by the creator unless another is named, with its first stage history row. */
  async create(
    principal: Principal,
    requestId: string,
    body: OpportunityCreateBody,
  ): Promise<OpportunityDetail> {
    for (const field of ['targetCommitment', 'roundSize', 'offeredAmount'] as const)
      requireMoney(body[field], field);
    const stage = body.stage ?? 'Sourced';
    if (!isDealEntryStage(stage))
      throw new ProblemError(422, 'workflow-precondition', dealEntryRefusal(stage));
    return this.db.run(principal, requestId, async (tx, audit) => {
      await requireTaxonomyCodes(tx, [
        { code: body.dealType, path: 'dealType' },
        { code: body.sector, path: 'sector' },
        { code: body.geography, path: 'geography' },
        { code: body.strategy, path: 'strategy' },
      ]);
      if (body.ownerId !== undefined) await requireAppUser(tx, body.ownerId, 'ownerId');
      const sponsor = (
        await tx
          .select({ id: schema.sponsor.id })
          .from(schema.sponsor)
          .where(eq(schema.sponsor.id, body.sponsorId))
          .limit(1)
      )[0];
      if (sponsor === undefined) throw validation('sponsorId', 'Unknown sponsor');
      await this.requireFundsOf(tx, body);
      const id = randomUUID();
      await openOpportunities(
        tx,
        audit,
        [
          {
            id,
            name: body.name,
            companyName: body.companyName,
            sponsorId: body.sponsorId,
            sponsorFundId: body.sponsorFundId ?? null,
            dealType: body.dealType,
            sector: body.sector ?? null,
            geography: body.geography ?? null,
            receivedDate: body.receivedDate,
            targetCommitment: body.targetCommitment ?? null,
            currency: body.currency ?? bookCurrencyOf(this.definitions),
            source: body.source ?? null,
            stage,
            note: body.note ?? null,
            ...offeredBy(body, this.adapters.clock.today()),
          },
        ],
        principal.userId,
        this.templates,
      );
      return this.loadDetail(tx, id);
    });
  }

  /** The fund a deal is for, and the one before it, are funds of its sponsor, and not the same one. */
  private async requireFundsOf(tx: Tx, body: OpportunityCreateBody): Promise<void> {
    const fund = schema.sponsorFund;
    for (const path of ['sponsorFundId', 'previousFundId'] as const) {
      const id = body[path];
      if (id === undefined) continue;
      const found = await tx
        .select({ sponsorId: fund.sponsorId })
        .from(fund)
        .where(eq(fund.id, id))
        .limit(1);
      if (found[0]?.sponsorId !== body.sponsorId)
        throw validation(path, 'Not a fund of the sponsor');
    }
    if (body.previousFundId !== undefined && body.previousFundId === body.sponsorFundId)
      throw validation('previousFundId', 'The fund before it is the fund the deal is for');
  }

  /**
   * advance, pass and reopen through docs/18 section 4. The machine sees the gates as the detail
   * shows them; the service adds what the machine has no flag for: the closing must be confirmed
   * by operations before Closing advances to Closed (M8). The write guards on the stage and the
   * row version read under lock; If-Match, when sent, is checked against that row version first.
   */
  async command(
    principal: Principal,
    requestId: string,
    id: string,
    body: OpportunityCommandBody,
    ifMatch: readonly number[] | undefined,
  ): Promise<OpportunityDetail> {
    requireUuid(id, NOT_FOUND);
    if (body.command === 'advance') requireMoney(body.commitmentAmount, 'commitmentAmount');
    return this.db.run(principal, requestId, async (tx, audit) => {
      const locked = await lockOpportunity(tx, id);
      requireFreshRow(ifMatch, locked.rowVersion, 'opportunity');
      const from = stageOf(locked.stage);
      const closing = await loadClosingView(tx, eq(closingTable.opportunityId, id), this.checklist);
      const gate = await diligenceGate(tx, id);
      const icApproved = await latestDecisionApproved(tx, id);
      const closingGate = closingGateOf(closing);
      const conflicts = await loadConflictGate(tx, locked, conflictCheckRequired(this.definitions));
      const record = {
        requiredTasksDone: gate.ok,
        conflictCleared: conflicts.ok,
        icDecisionRecorded: icApproved,
        closingChecklistComplete: closingGate.checklistComplete,
        allocationTiedOut: closingGate.allocationTiedOut,
        closingRecordReady:
          body.command === 'advance' &&
          body.closeDate !== undefined &&
          body.commitmentAmount !== undefined,
        ...(body.command === 'pass' ? { passReasonCode: body.passReasonCode } : {}),
      };
      const reason = body.command === 'pass' ? body.note : body.reason;
      const result = attempt(dealStageMachine, from, body.command, {
        actorId: principal.userId,
        actorRoles: principal.roles,
        ...(reason !== undefined ? { reason } : {}),
        record,
      });
      if (!result.ok) throw workflowProblem(result);
      const to = result.to;
      if (body.command === 'advance') {
        const fund = await loadFundCommitmentGate(tx, locked);
        if (fund?.ok === false)
          throw new ProblemError(422, 'workflow-precondition', fund.reason ?? '');
      }

      const patch: Partial<typeof opp.$inferInsert> = { stage: to };
      const details: Record<string, unknown> = { stage: { before: from, after: to } };
      if (body.command === 'pass') {
        await requireTaxonomyCodes(tx, [{ code: body.passReasonCode, path: 'passReasonCode' }]);
        patch.passReasonCode = body.passReasonCode;
        patch.passNote = body.note ?? null;
        details.passReasonCode = { before: locked.passReasonCode, after: body.passReasonCode };
        details.passNote = { before: locked.passNote, after: patch.passNote };
      } else if (body.command === 'reopen') {
        // The pass stays on record in the stage history and the audit trail; the live record is a deal again.
        patch.passReasonCode = null;
        patch.passNote = null;
        details.passReasonCode = { before: locked.passReasonCode, after: null };
        details.passNote = { before: locked.passNote, after: null };
        // So does the answer a finished deal was brought in with (docs/18 section 4.5).
        if (locked.outcome !== null)
          for (const field of BROUGHT_IN_WITH) {
            patch[field] = null;
            details[field] = { before: locked[field], after: null };
          }
      } else if (from === 'Approved' && to === 'Closing') {
        if (body.closeDate === undefined || body.commitmentAmount === undefined)
          throw new ProblemError(
            422,
            'workflow-precondition',
            'a close date and commitment are required to open closing',
          );
        details.closing = await this.openClosing(
          tx,
          audit,
          principal,
          locked,
          closing,
          body.closeDate,
          body.commitmentAmount,
        );
      } else if (from === 'Closing' && to === 'Closed') {
        if (closing?.summary.state !== 'OpsConfirmed')
          throw new ProblemError(422, 'workflow-precondition', CLOSING_NOT_CONFIRMED_REFUSAL);
        const created = await this.convert(tx, audit, locked, closing);
        patch.investmentId = created.lead.investmentId;
        details.created = {
          ...created.lead,
          entryDate: created.entryDate,
          positions: created.positions,
        };
      }
      if (to === 'Diligence')
        details.diligenceTasksCreated = await createTemplateTasks(
          tx,
          audit,
          { id, dealType: locked.dealType, ownerId: locked.ownerId },
          this.templates,
        );

      const updated = await tx
        .update(opp)
        .set(patch)
        .where(and(eq(opp.id, id), eq(opp.stage, from), eq(opp.rowVersion, locked.rowVersion)))
        .returning();
      if (updated[0] === undefined) throw conflict('opportunity');
      await tx.insert(history).values({
        opportunityId: id,
        fromStage: from,
        toStage: to,
        command: body.command,
        reason: reason ?? null,
        changedBy: principal.userId,
      });
      await audit({
        action: `opportunity.${body.command}`,
        entity: ENTITY,
        entityId: id,
        ...(reason !== undefined ? { reason } : {}),
        details,
      });
      return this.loadDetail(tx, id);
    });
  }

  /** A task beside the template ones (deal team). */
  async createTask(
    principal: Principal,
    requestId: string,
    id: string,
    body: DiligenceTaskCreateBody,
  ): Promise<OpportunityDetail> {
    requireUuid(id, NOT_FOUND);
    return this.db.run(principal, requestId, async (tx, audit) => {
      const locked = await lockOpportunity(tx, id);
      await createTask(tx, audit, locked.id, body);
      return this.loadDetail(tx, id);
    });
  }

  /** complete, waive or reopen one task of the opportunity. */
  async taskCommand(
    principal: Principal,
    requestId: string,
    id: string,
    taskId: string,
    body: DiligenceTaskCommandBody,
  ): Promise<OpportunityDetail> {
    requireUuid(id, NOT_FOUND);
    return this.db.run(principal, requestId, async (tx, audit) => {
      const locked = await lockOpportunity(tx, id);
      await taskCommand(tx, audit, locked.id, taskId, body);
      return this.loadDetail(tx, id);
    });
  }

  /**
   * The committee's decision, recorded by an approver while the deal is at IC, on the votes of the
   * committee where the team has one (docs/18 section 4.2); the conditions of an approval become
   * open diligence tasks in the same write.
   */
  async recordIcDecision(
    principal: Principal,
    requestId: string,
    id: string,
    body: IcDecisionBody,
  ): Promise<OpportunityDetail> {
    requireUuid(id, NOT_FOUND);
    const config = icConditionTaskConfigOf(this.definitions);
    return this.db.run(principal, requestId, async (tx, audit) => {
      const locked = await lockOpportunity(tx, id);
      const today = this.adapters.clock.today();
      await recordDecision(tx, audit, locked, body, principal, config, today);
      return this.loadDetail(tx, id);
    });
  }

  /** The whole allocation list at once (M22): what is sent replaces what was there, within the split in force. */
  async putAllocations(
    principal: Principal,
    requestId: string,
    id: string,
    body: AllocationsPutBody,
  ): Promise<OpportunityDetail> {
    requireUuid(id, NOT_FOUND);
    return this.db.run(principal, requestId, async (tx, audit) => {
      const locked = await lockOpportunity(tx, id);
      // Where no line changes any more, that is said, and not that a new split would change one.
      await requireLinesOpen(tx, locked);
      await requireSplitInForce(tx, id, body);
      await replaceAllocations(tx, audit, locked, body);
      return this.loadDetail(tx, id);
    });
  }

  /** One deal as the caller sees it; 404 when they cannot. */
  private async loadOne(tx: Tx, id: string): Promise<LoadedOpportunity> {
    const { zone } = this.adapters.clock;
    const [row] = await loadOpportunities(tx, { zone, where: eq(opp.id, id), limit: 1 });
    if (row === undefined) throw new ProblemError(404, 'not-found', NOT_FOUND);
    return row;
  }

  /**
   * The detail from the rows the caller can see; the gates are computed from the same rows the
   * machine reads. The allocation lines are the ones the caller is shown (a client line follows
   * the client rule, migration 0017); the totals are the deal's, answered at every stage, with
   * the number of lines the caller is not shown. A deal with a closing takes its lines and its
   * totals from the one read the closing's tie-out is built from, so the two cannot disagree.
   */
  private async loadDetail(tx: Tx, id: string): Promise<OpportunityDetail> {
    const row = await this.loadOne(tx, id);
    const stageHistory = await loadStageHistory(tx, id);
    const diligenceTasks = await loadTasks(tx, id);
    const icDecisions = await loadIcDecisions(tx, id);
    const closing = await loadClosingView(tx, eq(closingTable.opportunityId, id), this.checklist);
    const lines = allocationsOf(id, row.investmentId);
    const allocations = closing?.allocations ?? (await loadAllocationRows(tx, lines));
    const totals = closing?.totals ?? (await loadAllocationTotals(tx, lines));
    const gate = await diligenceGate(tx, id);
    const icApproved = await latestDecisionApproved(tx, id);
    const gates: OpportunityGates = {
      diligence: gate,
      icDecision: { ok: icApproved },
      closing: closingGateOf(closing),
      fundCommitment: await loadFundCommitmentGate(tx, row),
      conflict: await loadConflictGate(tx, row, conflictCheckRequired(this.definitions)),
    };
    return {
      ...this.rowOf(row),
      source: row.source,
      passNote: row.passNote,
      stageHistory,
      diligenceTasks,
      icDecisions,
      allocations,
      allocationTotals: totalsForReader(totals, allocations.length),
      closing: closing?.summary ?? null,
      gates,
      positions: await loadDealPositions(tx, row),
    };
  }

  /**
   * The closing record opened by Approved > Closing (docs/18 section 12): Open, with the close
   * date and commitment given and one item per entry of config/closing_checklist.json. A deal
   * that reaches Closing again (passed and reopened) keeps the record it had.
   */
  private async openClosing(
    tx: Tx,
    audit: (entry: AuditEntry) => Promise<void>,
    principal: Principal,
    locked: LockedOpportunity,
    existing: ClosingView | null,
    closeDate: string,
    commitmentAmount: string,
  ): Promise<Record<string, unknown>> {
    if (existing !== null)
      return this.reuseClosing(tx, audit, principal, locked, existing, closeDate, commitmentAmount);
    const inserted = (
      await tx
        .insert(closingTable)
        .values({
          opportunityId: locked.id,
          investmentId: null,
          closeDate,
          commitmentAmount,
          currency: locked.currency,
          state: 'Open',
        })
        .returning()
    )[0];
    if (inserted === undefined)
      throw new ProblemError(500, 'internal', 'closing: the record was not written');
    await tx.insert(closingItem).values(
      this.checklist.items.map((i) => ({
        closingId: inserted.id,
        itemCode: i.code,
        label: i.label,
        required: i.required,
        status: 'open',
      })),
    );
    await audit({
      action: 'closing.open',
      entity: 'deal.closing',
      entityId: inserted.id,
      details: {
        opportunityId: locked.id,
        closeDate,
        commitmentAmount,
        items: this.checklist.items.map((i) => i.code),
      },
    });
    return { id: inserted.id, closeDate, commitmentAmount, items: this.checklist.items.length };
  }

  /**
   * The closing of a deal that reaches Closing again after a pass and a reopen: the record it had
   * takes the new close date and commitment, and a confirmation given for the old ones does not
   * carry over. A confirmed closing returns to Open through closingMachine (the reopen row, as the
   * system step it names) with the reason on record and the confirmation cleared, so operations
   * confirm again before the deal can close; the checklist items stay as they are (the documents
   * received are still on file). The stage machine authorized the actor for Approved > Closing,
   * while deal.closing is updated by operations and the service only (migration 0013), so the
   * write runs as a system step: the roles alone, the actor kept, and updated_by names the person.
   * It guards on the state and row version read, and the audit event carries the values read
   * before and the row as written.
   */
  private async reuseClosing(
    tx: Tx,
    audit: (entry: AuditEntry) => Promise<void>,
    principal: Principal,
    locked: LockedOpportunity,
    existing: ClosingView,
    closeDate: string,
    commitmentAmount: string,
  ): Promise<Record<string, unknown>> {
    const before = existing.closing;
    const from = closingStateOf(before.state);
    let to: ClosingState = from;
    if (from === 'OpsConfirmed') {
      const moved = attempt(closingMachine, from, 'reopen', {
        actorId: principal.userId,
        actorRoles: ['service'],
        reason: CLOSING_REENTERED,
        record: {},
      });
      if (!moved.ok) throw workflowProblem(moved);
      to = moved.to;
    }
    const reopened = to !== from;
    const written = (
      await systemStep(tx, principal, () =>
        tx
          .update(closingTable)
          .set({
            closeDate,
            commitmentAmount,
            ...(reopened
              ? {
                  state: to,
                  reopenReason: CLOSING_REENTERED,
                  opsConfirmedBy: null,
                  opsConfirmedAt: null,
                }
              : {}),
          })
          .where(
            and(
              eq(closingTable.id, before.id),
              eq(closingTable.state, from),
              eq(closingTable.rowVersion, before.rowVersion),
            ),
          )
          .returning(),
      )
    )[0];
    if (written === undefined) throw conflict('closing');
    await audit({
      action: 'closing.reuse',
      entity: 'deal.closing',
      entityId: before.id,
      ...(reopened ? { reason: CLOSING_REENTERED } : {}),
      details: {
        opportunityId: locked.id,
        state: { before: from, after: written.state },
        closeDate: { before: before.closeDate, after: written.closeDate },
        commitmentAmount: { before: before.commitmentAmount, after: written.commitmentAmount },
        opsConfirmedBy: { before: before.opsConfirmedById, after: written.opsConfirmedBy },
      },
    });
    return {
      id: before.id,
      closeDate: written.closeDate,
      commitmentAmount: written.commitmentAmount,
      state: written.state,
      items: existing.items.length,
    };
  }

  /**
   * Closing > Closed: the closing is locked so a close-date change cannot slip in, the positions
   * are created from the deal as captured, the closing and its legal terms are stamped with the
   * largest and every allocation line with its own vehicle's, so they follow it (M22). The line of
   * a vehicle that received nothing names no position.
   */
  private async convert(
    tx: Tx,
    audit: AuditWriter,
    locked: LockedOpportunity,
    view: ClosingView,
  ): Promise<Conversion> {
    const lockedClosing = (
      await tx
        .select({
          id: closingTable.id,
          state: closingTable.state,
          closeDate: closingTable.closeDate,
          currency: closingTable.currency,
        })
        .from(closingTable)
        .where(eq(closingTable.id, view.closing.id))
        .for('update')
    )[0];
    if (lockedClosing?.state !== 'OpsConfirmed')
      throw new ProblemError(422, 'workflow-precondition', CLOSING_NOT_CONFIRMED_REFUSAL);
    const created = await convertDeal(
      tx,
      audit,
      locked,
      lockedClosing,
      await loadVehicleShares(tx, eq(schema.allocation.opportunityId, locked.id)),
    );
    await tx
      .update(closingTable)
      .set({ investmentId: created.lead.investmentId })
      .where(eq(closingTable.id, lockedClosing.id));
    await tx
      .update(schema.legalTerm)
      .set({ investmentId: created.lead.investmentId })
      .where(eq(schema.legalTerm.closingId, lockedClosing.id));
    for (const { investmentId, vehicleId } of created.positions)
      await tx
        .update(schema.allocation)
        .set({ investmentId })
        .where(
          and(
            eq(schema.allocation.opportunityId, locked.id),
            eq(schema.allocation.vehicleId, vehicleId),
          ),
        );
    return created;
  }
}
