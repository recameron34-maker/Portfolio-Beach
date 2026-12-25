import { and, desc, eq } from 'drizzle-orm';
import type { SQL } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import type { Principal } from '@pb/adapters';
import type { DealFollowUp, DealFollowUpBody, Person } from '@pb/contracts';
import { schema } from '@pb/db';
import type { Tx } from '@pb/db';
import { NOT_PASSED_REFUSAL, answerGiven, decisionsNewestFirst } from '@pb/workflows';
import type { DealAnswer } from '@pb/workflows';
import { dayOnRecord } from '../common/dates.js';
import { grouped } from '../common/grouped.js';
import { ProblemError } from '../common/problem.js';
import type { AuditWriter } from '../db/db.service.js';
import {
  NOT_VISIBLE,
  conditionsOf,
  loadMovesOf,
  loadOpportunities,
  roundDecision,
} from '../pipeline/rows.js';
import type { LoadedOpportunity } from '../pipeline/rows.js';

/*
 * What each deal was answered, and when (docs/04 M5, decision 0041 D33): read once for the log of
 * offers, the memory of a deal and the funds that come back. Every row is read under the caller's
 * row-level security, so a walled deal is in none of them.
 */

const decision = schema.icDecision;
const follow = schema.passFollowUp;
const moves = schema.opportunityStageHistory;
const recorder = alias(schema.appUser, 'follow_recorder');
const decider = alias(schema.appUser, 'ic_recorder');
const passer = alias(schema.appUser, 'passer');

export interface LastDecision {
  decision: string;
  decisionDate: string;
  amount: string | null;
  conditions: string[];
  recordedBy: Person;
}

export interface AnsweredDeal {
  deal: LoadedOpportunity;
  answer: DealAnswer;
  answeredOn: string | null;
  /** Who recorded the approval of a deal taken, or passed one; null for one brought in with its answer. */
  answeredBy: Person | null;
  /** The committee's last decision on it. */
  last: LastDecision | null;
  followUp: DealFollowUp | null;
}

/** What became of the deals we passed on, by deal and newest first. */
export async function loadFollowUps(
  tx: Tx,
  opportunityId?: string,
): Promise<Map<string, DealFollowUp[]>> {
  const rows = await tx
    .select({
      id: follow.id,
      opportunityId: follow.opportunityId,
      knownOn: follow.knownOn,
      what: follow.what,
      source: follow.source,
      recordedById: follow.recordedBy,
      recordedByName: recorder.displayName,
    })
    .from(follow)
    .leftJoin(recorder, eq(recorder.id, follow.recordedBy))
    .where(opportunityId === undefined ? undefined : eq(follow.opportunityId, opportunityId))
    .orderBy(desc(follow.knownOn), desc(follow.createdAt), desc(follow.id));
  const out = new Map<string, DealFollowUp[]>();
  for (const { opportunityId: deal, recordedById, recordedByName, ...row } of rows) {
    const list = out.get(deal) ?? [];
    list.push({ ...row, recordedBy: { id: recordedById, name: recordedByName ?? NOT_VISIBLE } });
    out.set(deal, list);
  }
  return out;
}

/**
 * Records what became of a deal we passed on: a line, where it was read and the day it was known.
 * Nothing that was recorded is changed: a later line stands beside it.
 */
export async function recordFollowUp(
  tx: Tx,
  audit: AuditWriter,
  principal: Principal,
  deal: LoadedOpportunity,
  body: DealFollowUpBody,
  today: string,
): Promise<void> {
  if (deal.stage !== 'Passed')
    throw new ProblemError(422, 'workflow-precondition', NOT_PASSED_REFUSAL);
  if (body.knownOn > today)
    throw new ProblemError(400, 'validation', 'Invalid body', [
      { path: 'knownOn', message: 'This day is still to come' },
    ]);
  const written = await tx
    .insert(follow)
    .values({ opportunityId: deal.id, ...body, recordedBy: principal.userId })
    .returning();
  await audit({
    action: 'pass_follow_up.record',
    entity: 'deal.pass_follow_up',
    entityId: written[0]?.id ?? null,
    details: { opportunityId: deal.id, knownOn: body.knownOn },
  });
}

export interface Pass {
  id: string;
  opportunityId: string;
  passedOn: string;
  by: Person;
  /** The words given with it, as the stage history kept them. */
  reason: string | null;
}

/** Every pass the caller may see, newest first. One that was reopened stays: it was a decision. */
export async function loadPasses(tx: Tx, zone: string): Promise<Pass[]> {
  const rows = await tx
    .select({
      id: moves.id,
      opportunityId: moves.opportunityId,
      passedOn: dayOnRecord(moves.changedAt, zone),
      reason: moves.reason,
      byId: moves.changedBy,
      byName: passer.displayName,
    })
    .from(moves)
    .leftJoin(passer, eq(passer.id, moves.changedBy))
    .where(and(eq(moves.toStage, 'Passed'), eq(moves.command, 'pass')))
    .orderBy(desc(moves.changedAt), desc(moves.id));
  return rows.map(({ byId, byName, ...row }) => ({
    ...row,
    by: { id: byId, name: byName ?? NOT_VISIBLE },
  }));
}

/**
 * Every deal the caller may see, or those asked for, newest received first, with its answer. The
 * days are those of the portal's time zone.
 */
export async function loadAnswers(tx: Tx, zone: string, where?: SQL): Promise<AnsweredDeal[]> {
  const deals = await loadOpportunities(tx, {
    zone,
    where,
    orderBy: [desc(schema.opportunity.receivedDate), desc(schema.opportunity.id)],
  });
  const decisions = grouped(
    await tx
      .select({
        ...roundDecision,
        opportunityId: decision.opportunityId,
        amount: decision.amount,
        conditions: decision.conditions,
        recordedById: decision.recordedBy,
        recordedByName: decider.displayName,
      })
      .from(decision)
      .leftJoin(decider, eq(decider.id, decision.recordedBy)),
    ({ opportunityId }) => opportunityId,
    (made) => made,
  );
  const history = await loadMovesOf(tx, [...decisions.keys()]);
  const lastOf = (id: string): LastDecision | null => {
    const [row] = decisionsNewestFirst(decisions.get(id) ?? [], history.get(id) ?? []);
    return row === undefined
      ? null
      : {
          decision: row.decision,
          decisionDate: row.decisionDate,
          amount: row.amount,
          conditions: conditionsOf(row.conditions),
          recordedBy: { id: row.recordedById, name: row.recordedByName ?? NOT_VISIBLE },
        };
  };
  const passedBy = new Map<string, Person>();
  for (const { opportunityId, by } of await loadPasses(tx, zone))
    if (!passedBy.has(opportunityId)) passedBy.set(opportunityId, by);
  const followUps = await loadFollowUps(tx);
  return deals.map((deal) => {
    const last = lastOf(deal.id);
    const approval = last?.decision === 'approved' ? last : null;
    const given = answerGiven({
      stage: deal.stage,
      outcome: deal.outcome,
      decidedOn: deal.decidedOn,
      stageEnteredOn: deal.stageEnteredOn ?? deal.receivedDate,
      approvedOn: approval?.decisionDate ?? null,
    });
    const by = { open: null, taken: approval?.recordedBy, passed: passedBy.get(deal.id) };
    return {
      deal,
      ...given,
      answeredBy: deal.outcome === null ? (by[given.answer] ?? null) : null,
      last,
      followUp: followUps.get(deal.id)?.[0] ?? null,
    };
  });
}
