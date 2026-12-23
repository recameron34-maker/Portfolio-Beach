import { asc, eq, inArray, sql } from 'drizzle-orm';
import type { AnyColumn, SQL } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import { D, daysBetween } from '@pb/calc';
import { dealStage, diligenceTaskStatus, icDecisionOutcome } from '@pb/contracts';
import type {
  DealStage,
  DiligenceTask,
  IcDecision,
  OpportunityRow,
  Person,
  StageHistoryEntry,
} from '@pb/contracts';
import { schema } from '@pb/db';
import type { Tx } from '@pb/db';
import {
  CLOSING_CONFIRMED_REFUSAL,
  dealDue,
  dealStageMachine,
  decisionsNewestFirst,
  isLiveStage,
} from '@pb/workflows';
import type { OpportunitySearch, StageMove } from '@pb/workflows';
import { grouped } from '../common/grouped.js';
import { ProblemError } from '../common/problem.js';

/*
 * The opportunity as the pipeline reads it (docs/04 M5 skeleton, docs/18 section 4, migration
 * 0013): the record with its sponsor, fund and deal lead named, the day its stage was entered (the
 * latest stage history row) and the child rows the detail shows. Every read runs under the
 * caller's row-level security: a walled opportunity is absent for a non-member (SEC-5.3), and a
 * name the caller may not read (a walled sponsor, a client outside their entitlement) shows as
 * NOT_VISIBLE while the id still travels, so the row is never dropped for a name.
 */

export const NOT_FOUND = 'Opportunity not found';
export const ENTITY = 'deal.opportunity';
/** The name shown for a record the caller may not read; the id still travels. */
export const NOT_VISIBLE = 'Not visible';

const opp = schema.opportunity;
const owner = alias(schema.appUser, 'owner');
const changer = alias(schema.appUser, 'changer');
const recorder = alias(schema.appUser, 'recorder');

/** The stages of a live deal, in pipeline order. */
export const LIVE_STAGES: readonly DealStage[] = dealStageMachine.states.filter(isLiveStage);

/** The outer opportunity id for a correlated subquery (Drizzle qualifies joined selects; this stays exact). */
const OUTER_OPPORTUNITY_ID = sql.raw('"deal"."opportunity"."id"');
/**
 * The day the current stage was entered in a time zone, by its name: that of the latest stage
 * history row, null without history. A deal brought in with its answer was closed or passed on the
 * day it was decided, when that is known, and not on the day it was brought in.
 */
const stageEnteredOn = (zone: string): SQL<string | null> =>
  sql<
    string | null
  >`coalesce(${opp.decidedOn}::text, (select to_char(max(h.changed_at) at time zone ${zone}, 'YYYY-MM-DD') from deal.opportunity_stage_history h where h.opportunity_id = ${OUTER_OPPORTUNITY_ID}))`;

/**
 * At this stage since before it was on record, and nobody said since when: it was brought in with
 * its answer and no day of it, or its history is the one step that recorded it.
 */
const broughtIn = sql<boolean>`(${opp.decidedOn} is null and (${opp.outcome} is not null
  or coalesce((select bool_and(h.from_stage is null and h.to_stage <> 'Sourced') from deal.opportunity_stage_history h where h.opportunity_id = ${OUTER_OPPORTUNITY_ID}), false)))`;

/** The stage by its code in the list of terms, as a file and a form give it (dealStageCode in @pb/workflows). */
export const stageCode = sql<string>`'deal_stage.' || lower(${opp.stage}::text)`;
/** What was said when the deal came to the stage it is at. */
export const stageNote = sql<
  string | null
>`(select h.reason from deal.opportunity_stage_history h where h.opportunity_id = ${OUTER_OPPORTUNITY_ID} order by h.changed_at desc, h.id desc limit 1)`;

/** The day the current stage was entered as the row answers it: the received date before any stage move. */
const enteredOn = (zone: string): SQL<string> =>
  sql<string>`coalesce(${stageEnteredOn(zone)}, ${opp.receivedDate}::text)`;

/**
 * The search of the pipeline list as the database is asked it (decision 0033); the
 * shared rule opportunityMatches of @pb/workflows reads a row the same way, and the API test
 * holds the two together. The text is compared as text, never as a pattern, and only against the
 * deal's own two names. The day a stage was entered is the day it was in `zone`, as the row says it.
 */
export function searchConditions(search: OpportunitySearch, zone: string): SQL[] {
  const conditions: SQL[] = [];
  if (search.q !== undefined) {
    const text = sql`lower(${search.q})`;
    conditions.push(
      sql`(position(${text} in lower(${opp.name})) > 0 or position(${text} in lower(${opp.companyName})) > 0)`,
    );
  }
  if (search.sponsorId !== undefined) conditions.push(eq(opp.sponsorId, search.sponsorId));
  if (search.passReasonCode !== undefined)
    conditions.push(eq(opp.passReasonCode, search.passReasonCode));
  if (search.enteredFrom !== undefined)
    conditions.push(sql`${enteredOn(zone)} >= ${search.enteredFrom}`);
  if (search.enteredTo !== undefined)
    conditions.push(sql`${enteredOn(zone)} <= ${search.enteredTo}`);
  return conditions;
}

/** An opportunity row with its names joined and the day its stage was entered. */
export interface LoadedOpportunity {
  id: string;
  name: string;
  companyName: string;
  portfolioCompanyId: string | null;
  sponsorId: string;
  sponsorName: string | null;
  sponsorFundId: string | null;
  sponsorFundName: string | null;
  dealType: string;
  sector: string | null;
  geography: string | null;
  stage: string;
  ownerId: string | null;
  ownerName: string | null;
  receivedDate: string;
  targetCommitment: string | null;
  currency: string;
  source: string | null;
  passReasonCode: string | null;
  passNote: string | null;
  investmentId: string | null;
  rowVersion: number;
  stageEnteredOn: string | null;
  broughtIn: boolean;
  answerBy: string | null;
  expectedClose: string | null;
  /** The day its closing says, for a deal that has one. */
  closeDate: string | null;
  nextStep: string | null;
  parkedUntil: string | null;
  outcome: string | null;
  decidedOn: string | null;
  previousFundId: string | null;
  offeredAmount: string | null;
  askedAmount: string | null;
  receivedAmount: string | null;
}

/** The opportunity as a command locks it: the columns the command reads, guards on and copies. */
export interface LockedOpportunity {
  id: string;
  name: string;
  companyName: string;
  portfolioCompanyId: string | null;
  sponsorId: string;
  sponsorFundId: string | null;
  dealType: string;
  sector: string | null;
  geography: string | null;
  stage: string;
  ownerId: string | null;
  currency: string;
  passReasonCode: string | null;
  passNote: string | null;
  investmentId: string | null;
  rowVersion: number;
  /** The answer the deal was brought in with, when it was over before it was on record. */
  outcome: string | null;
  decidedOn: string | null;
  askedAmount: string | null;
  receivedAmount: string | null;
}

/** A person reference from an id and the display name the join found (null when the caller may not read it). */
export const person = (id: string | null, name: string | null): Person | null =>
  id === null ? null : { id, name: name ?? NOT_VISIBLE };

/** The stored stage as the machine knows it; anything else is a record the pipeline cannot work. */
export function stageOf(value: string): DealStage {
  const parsed = dealStage.safeParse(value);
  if (!parsed.success)
    throw new ProblemError(
      500,
      'internal',
      'opportunity: the stored stage is not one the pipeline knows',
    );
  return parsed.data;
}

/** A money value from a body must fit the record's two decimals; more is a validation problem, never a silent rounding. */
export function requireMoney(value: string | undefined, path: string): void {
  if (value !== undefined && D(value).decimalPlaces() > 2)
    throw new ProblemError(400, 'validation', 'Invalid body', [
      { path, message: 'At most two decimal places' },
    ]);
}

/**
 * The refusal for a change to what operations confirmed (docs/18 section 12): the allocation lines
 * and the checklist items of a confirmed closing stay as confirmed until it returns to Open.
 */
export const closingConfirmed = (): ProblemError =>
  new ProblemError(422, 'workflow-precondition', CLOSING_CONFIRMED_REFUSAL);

/** The problem when a command finds the record already changed by another command. */
export const conflict = (what: string): ProblemError =>
  new ProblemError(
    409,
    'conflict',
    `${what}: another command changed the record first; open it again`,
  );

/** The deals the caller can see, each with the day its stage was entered in `zone`, the portal's own. */
export async function loadOpportunities(
  tx: Tx,
  opts: { zone: string; where?: SQL | undefined; orderBy?: SQL[]; limit?: number },
): Promise<LoadedOpportunity[]> {
  let query = tx
    .select({
      id: opp.id,
      name: opp.name,
      companyName: opp.companyName,
      portfolioCompanyId: opp.portfolioCompanyId,
      sponsorId: opp.sponsorId,
      sponsorName: schema.sponsor.name,
      sponsorFundId: opp.sponsorFundId,
      sponsorFundName: schema.sponsorFund.name,
      dealType: opp.dealType,
      sector: opp.sector,
      geography: opp.geography,
      stage: opp.stage,
      ownerId: opp.ownerId,
      ownerName: owner.displayName,
      receivedDate: opp.receivedDate,
      targetCommitment: opp.targetCommitment,
      currency: opp.currency,
      source: opp.source,
      passReasonCode: opp.passReasonCode,
      passNote: opp.passNote,
      investmentId: opp.investmentId,
      rowVersion: opp.rowVersion,
      stageEnteredOn: stageEnteredOn(opts.zone),
      broughtIn,
      answerBy: opp.answerBy,
      expectedClose: opp.expectedClose,
      closeDate: schema.closing.closeDate,
      nextStep: opp.nextStep,
      parkedUntil: opp.parkedUntil,
      outcome: opp.outcome,
      decidedOn: opp.decidedOn,
      previousFundId: opp.previousFundId,
      offeredAmount: opp.offeredAmount,
      askedAmount: opp.askedAmount,
      receivedAmount: opp.receivedAmount,
    })
    .from(opp)
    .leftJoin(schema.sponsor, eq(schema.sponsor.id, opp.sponsorId))
    .leftJoin(schema.sponsorFund, eq(schema.sponsorFund.id, opp.sponsorFundId))
    .leftJoin(schema.closing, eq(schema.closing.opportunityId, opp.id))
    .leftJoin(owner, eq(owner.id, opp.ownerId))
    .$dynamic();
  if (opts.where !== undefined) query = query.where(opts.where);
  if (opts.orderBy !== undefined) query = query.orderBy(...opts.orderBy);
  if (opts.limit !== undefined) query = query.limit(opts.limit);
  return query;
}

/** Days in the current stage: from the day it was entered (the received date before any history) to today, never negative. */
export function daysInStage(row: LoadedOpportunity, today: string): number {
  return Math.max(0, daysBetween(row.stageEnteredOn ?? row.receivedDate, today));
}

export function toOpportunityRow(
  row: LoadedOpportunity,
  today: string,
  dueSoonDays: number,
): OpportunityRow {
  const stageEnteredOn = row.stageEnteredOn ?? row.receivedDate;
  return {
    id: row.id,
    name: row.name,
    companyName: row.companyName,
    sponsor: { id: row.sponsorId, name: row.sponsorName ?? NOT_VISIBLE },
    sponsorFund:
      row.sponsorFundId === null
        ? null
        : { id: row.sponsorFundId, name: row.sponsorFundName ?? NOT_VISIBLE },
    dealType: row.dealType,
    sector: row.sector,
    geography: row.geography,
    stage: stageOf(row.stage),
    owner: person(row.ownerId, row.ownerName),
    receivedDate: row.receivedDate,
    targetCommitment: row.targetCommitment,
    currency: row.currency,
    stageEnteredOn,
    broughtIn: row.broughtIn,
    daysInStage: daysInStage(row, today),
    passReasonCode: row.passReasonCode,
    investmentId: row.investmentId,
    rowVersion: row.rowVersion,
    answerBy: row.answerBy,
    expectedClose: row.expectedClose,
    nextStep: row.nextStep,
    parkedUntil: row.parkedUntil,
    due: dealDue({ ...row, stageEnteredOn }, today, dueSoonDays),
    outcome: row.outcome,
    decidedOn: row.decidedOn,
  };
}

/** The opportunity locked for a command, or 404 when the caller cannot see it. */
export async function lockOpportunity(tx: Tx, id: string): Promise<LockedOpportunity> {
  const locked = (
    await tx
      .select({
        id: opp.id,
        name: opp.name,
        companyName: opp.companyName,
        portfolioCompanyId: opp.portfolioCompanyId,
        sponsorId: opp.sponsorId,
        sponsorFundId: opp.sponsorFundId,
        dealType: opp.dealType,
        sector: opp.sector,
        geography: opp.geography,
        stage: opp.stage,
        ownerId: opp.ownerId,
        currency: opp.currency,
        passReasonCode: opp.passReasonCode,
        passNote: opp.passNote,
        investmentId: opp.investmentId,
        rowVersion: opp.rowVersion,
        outcome: opp.outcome,
        decidedOn: opp.decidedOn,
        askedAmount: opp.askedAmount,
        receivedAmount: opp.receivedAmount,
      })
      .from(opp)
      .where(eq(opp.id, id))
      .for('update')
  )[0];
  if (locked === undefined) throw new ProblemError(404, 'not-found', NOT_FOUND);
  return locked;
}

/** The stage history oldest first: who moved the deal, when and why. */
export async function loadStageHistory(
  tx: Tx,
  opportunityId: string,
): Promise<StageHistoryEntry[]> {
  const h = schema.opportunityStageHistory;
  const rows = await tx
    .select({
      fromStage: h.fromStage,
      toStage: h.toStage,
      command: h.command,
      reason: h.reason,
      changedById: h.changedBy,
      changedByName: changer.displayName,
      changedAt: h.changedAt,
    })
    .from(h)
    .leftJoin(changer, eq(changer.id, h.changedBy))
    .where(eq(h.opportunityId, opportunityId))
    .orderBy(asc(h.changedAt), asc(h.id));
  return rows.map((r) => ({
    fromStage: r.fromStage === null ? null : stageOf(r.fromStage),
    toStage: stageOf(r.toStage),
    command: r.command,
    reason: r.reason,
    changedBy: { id: r.changedById, name: r.changedByName ?? NOT_VISIBLE },
    changedAt: r.changedAt.toISOString(),
  }));
}

/**
 * An instant as the gates compare it (controls-closing.ts in @pb/workflows): the UTC timestamp to
 * the microsecond in one fixed-width format, so the text sorts exactly as the database orders the
 * column. A JavaScript date would keep only the millisecond.
 */
export const instantOf = (column: SQL | AnyColumn): SQL<string> =>
  sql<string>`to_char(${column} at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US')`;

/** The stage history of these deals as the gates read it: every move with the instant it was made. */
export async function loadMovesOf(
  tx: Tx,
  opportunityIds: readonly string[],
): Promise<ReadonlyMap<string, StageMove[]>> {
  const h = schema.opportunityStageHistory;
  if (opportunityIds.length === 0) return new Map();
  const moves = await tx
    .select({
      id: h.opportunityId,
      fromStage: h.fromStage,
      toStage: h.toStage,
      at: instantOf(h.changedAt),
    })
    .from(h)
    .where(inArray(h.opportunityId, [...opportunityIds]));
  return grouped(
    moves,
    ({ id }) => id,
    ({ id: _id, ...move }) => move,
  );
}

export const loadStageMoves = async (tx: Tx, opportunityId: string): Promise<StageMove[]> =>
  (await loadMovesOf(tx, [opportunityId])).get(opportunityId) ?? [];

/** The diligence tasks by workstream (the taxonomy's order), then as created, then by title. */
export async function loadTasks(tx: Tx, opportunityId: string): Promise<DiligenceTask[]> {
  const t = schema.diligenceTask;
  const said = schema.comment;
  const workstream = schema.taxonomyTerm;
  const rows = await tx
    .select({
      id: t.id,
      workstream: t.workstream,
      title: t.title,
      ownerId: t.ownerId,
      ownerName: owner.displayName,
      dueDate: t.dueDate,
      status: t.status,
      requiredForIc: t.requiredForIc,
      evidenceDocumentId: t.evidenceDocumentId,
      waivedReason: t.waivedReason,
      // A deal is read by more people than what is said about its tasks (docs/18 section 26).
      comments: sql<number | null>`case when pb.comment_readable('deal.diligence_task', ${t.id})
        then (select count(*)::int from ${said} where ${said.entity} = 'deal.diligence_task'
          and ${said.entityId} = ${t.id}) end`,
      backgroundCheckId: t.backgroundCheckId,
    })
    .from(t)
    .leftJoin(owner, eq(owner.id, t.ownerId))
    .leftJoin(workstream, eq(workstream.code, t.workstream))
    .where(eq(t.opportunityId, opportunityId))
    .orderBy(asc(workstream.sortOrder), asc(t.createdAt), asc(t.title), asc(t.id));
  return rows.map((r) => ({
    id: r.id,
    workstream: r.workstream,
    title: r.title,
    owner: person(r.ownerId, r.ownerName),
    dueDate: r.dueDate,
    status: diligenceTaskStatus.parse(r.status),
    requiredForIc: r.requiredForIc,
    evidenceDocumentId: r.evidenceDocumentId,
    waivedReason: r.waivedReason,
    comments: r.comments,
    isBackgroundCheck: r.backgroundCheckId !== null,
  }));
}

/** The conditions of a decision as plain sentences. */
export const conditionsOf = (value: unknown): string[] =>
  Array.isArray(value) ? value.map(String) : [];

/** What puts the IC decisions of a deal in order (decisionsNewestFirst in @pb/workflows). */
export const roundDecision = {
  id: schema.icDecision.id,
  decisionDate: schema.icDecision.decisionDate,
  decision: schema.icDecision.decision,
  recordedAt: instantOf(schema.icDecision.createdAt),
  onVotes: sql<boolean>`${schema.icDecision.tally} is not null`,
};

/** The IC decisions, latest first: the first row is the one the gate reads, once its round has one. */
export async function loadIcDecisions(tx: Tx, opportunityId: string): Promise<IcDecision[]> {
  const d = schema.icDecision;
  const rows = await tx
    .select({
      ...roundDecision,
      amount: d.amount,
      conditions: d.conditions,
      memoDocumentId: d.memoDocumentId,
      recordedById: d.recordedBy,
      recordedByName: recorder.displayName,
    })
    .from(d)
    .leftJoin(recorder, eq(recorder.id, d.recordedBy))
    .where(eq(d.opportunityId, opportunityId));
  return decisionsNewestFirst(rows, await loadStageMoves(tx, opportunityId)).map((r) => ({
    id: r.id,
    decisionDate: r.decisionDate,
    decision: icDecisionOutcome.parse(r.decision),
    amount: r.amount,
    conditions: conditionsOf(r.conditions),
    memoDocumentId: r.memoDocumentId,
    recordedBy: { id: r.recordedById, name: r.recordedByName ?? NOT_VISIBLE },
  }));
}
