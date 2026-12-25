import { and, eq, inArray, isNull } from 'drizzle-orm';
import type { Principal } from '@pb/adapters';
import type { IcConditionInput, IcDecisionBody } from '@pb/contracts';
import { schema } from '@pb/db';
import type { Tx } from '@pb/db';
import {
  DECISION_TO_COME_REFUSAL,
  attempt,
  decisionRefusal,
  icConditionTasks,
  icGateDecision,
  voteRoundMachine,
} from '@pb/workflows';
import type { IcConditionTaskConfig, RoundDecision } from '@pb/workflows';
import { configError } from '../common/definitions.js';
import { grouped } from '../common/grouped.js';
import { ProblemError, workflowProblem } from '../common/problem.js';
import type { AuditEntry } from '../db/db.service.js';
import { loadVoteRound, paperInForce, tallyKept } from './committee.js';
import { createTask } from './diligence.js';
import { requireVisibleDocument } from './refs.js';
import { loadMovesOf, requireMoney, roundDecision } from './rows.js';

/*
 * The IC decision record (docs/04 M7, docs/18 section 4, migration 0013): an approver records the
 * committee's decision while the deal is at IC; a row is never edited, a later decision takes its
 * place, and the gate from IC to Approved reads the one in force of the current IC round. The
 * amount is in the opportunity's currency.
 *
 * A round starts when the deal enters IC. A deal that was passed and reopened walks to IC again,
 * and what the committee decided before the pass is history, not the gate: only a decision
 * recorded since the deal last entered IC counts, and from a reopen until the next IC none does.
 * "Since" compares the instant the decision row was written with the instant of the stage history
 * row, both the database's clock, rather than the decision date an approver types: that date may
 * rightly be the day the committee met, a day or two before the record moved. The rule (where a
 * round starts, which decision of it the gate reads) is the shared one in @pb/workflows
 * (controls-closing.ts), which the web preview follows too.
 */

const decision = schema.icDecision;
const ENTITY = 'deal.ic_decision';

/** A decision as the gate reads it, with what it approved. */
type DecisionInForce = RoundDecision & { amount: string | null };

/**
 * The decision in force of each of these deals: the latest of its current IC round, and none for
 * one the committee has not decided. This loads the decisions and the stage history with their
 * instants to the microsecond, as the database holds them; the shared rule picks the round and
 * the decision.
 */
export async function loadDecisionsInForce(
  tx: Tx,
  opportunityIds: readonly string[],
): Promise<ReadonlyMap<string, DecisionInForce>> {
  const inForce = new Map<string, DecisionInForce>();
  if (opportunityIds.length === 0) return inForce;
  const decisions = await tx
    .select({ ...roundDecision, dealId: decision.opportunityId, amount: decision.amount })
    .from(decision)
    .where(inArray(decision.opportunityId, [...opportunityIds]));
  const moves = await loadMovesOf(tx, opportunityIds);
  for (const [dealId, made] of grouped(
    decisions,
    (one) => one.dealId,
    (one) => one,
  )) {
    const last = icGateDecision(made, moves.get(dealId) ?? []);
    if (last !== null) inForce.set(dealId, last);
  }
  return inForce;
}

/** The gate as the machine reads it: the decision in force is an approval. */
export const latestDecisionApproved = async (tx: Tx, opportunityId: string): Promise<boolean> =>
  (await loadDecisionsInForce(tx, [opportunityId])).get(opportunityId)?.decision === 'approved';

/** `pipeline.icConditionTask` of config/definitions.json, checked here so a bad one names its key (rule 9). */
export function icConditionTaskConfigOf(definitions: {
  pipeline?: unknown;
}): IcConditionTaskConfig {
  const raw = (definitions.pipeline ?? {}) as { icConditionTask?: unknown };
  const group = (raw.icConditionTask ?? {}) as { workstream?: unknown; titlePrefix?: unknown };
  const { workstream, titlePrefix } = group;
  if (typeof workstream !== 'string' || !workstream.startsWith('diligence_workstream.'))
    throw configError('pipeline.icConditionTask.workstream');
  if (typeof titlePrefix !== 'string' || titlePrefix.trim() === '')
    throw configError('pipeline.icConditionTask.titlePrefix');
  return { workstream, titlePrefix };
}

/** A condition as it was given: its words, and who sees to it by when, where somebody said so. */
const conditionOf = (
  given: IcConditionInput,
): { text: string; ownerId?: string | undefined; dueDate?: string | undefined } =>
  typeof given === 'string' ? { text: given } : given;

/**
 * Records the decision and, for an approval, makes each of its conditions an open diligence task
 * in the same write (docs/04 M7, decision 0033): through createTask, so each is audited as a task
 * created and moves by the task table like any other. It is the task of whoever the condition
 * names, with the due date it gives, and of the deal lead where it names nobody. Which conditions
 * make a task, and that each does once only, is the shared rule icConditionTasks. A condition is
 * not required for IC: the committee has sat.
 *
 * Where the team has a committee, the decision is the one its votes carry (docs/18 section 4.2),
 * and it keeps the votes and the rule it stood on. Without one, a single recorded decision is the
 * rule as it was. The paper the committee had before it is the one last sent from here, and the one
 * named when it is in the hub (decision 0041, D24 and D33).
 */
export async function recordDecision(
  tx: Tx,
  audit: (entry: AuditEntry) => Promise<void>,
  opportunity: { id: string; stage: string; currency: string; ownerId: string | null },
  body: IcDecisionBody,
  principal: Principal,
  config: IcConditionTaskConfig,
  today: string,
): Promise<void> {
  if (opportunity.stage !== 'IC')
    throw new ProblemError(
      422,
      'workflow-precondition',
      'an IC decision is recorded while the deal is at IC (docs/18 section 4)',
    );
  if (body.decisionDate > today)
    throw new ProblemError(400, 'validation', 'Invalid body', [
      { path: 'decisionDate', message: DECISION_TO_COME_REFUSAL },
    ]);
  requireMoney(body.amount, 'amount');
  if (body.memoDocumentId !== undefined)
    await requireVisibleDocument(tx, body.memoDocumentId, 'memoDocumentId', opportunity.id);
  const conditions = body.conditions.map(conditionOf);
  const round = await loadVoteRound(tx, opportunity.id);
  if (round !== null) {
    const says = decisionRefusal(round.rule, round.tally, body.decision);
    const result = attempt(
      voteRoundMachine,
      round.isDecided ? 'Decided' : 'Voting',
      body.decision === 'deferred' ? 'defer' : 'decide',
      {
        actorId: principal.userId,
        actorRoles: principal.roles,
        record: { votesCarry: says === null, votesSay: says },
      },
    );
    if (!result.ok) throw workflowProblem(result);
  }
  // Votes begin again with a deferral, on the same day too, so there the one recorded last counts.
  const sameDay =
    round !== null
      ? []
      : await tx
          .select({ id: decision.id })
          .from(decision)
          .where(
            and(
              eq(decision.opportunityId, opportunity.id),
              eq(decision.decisionDate, body.decisionDate),
              isNull(decision.tally),
            ),
          )
          .limit(1);
  if (sameDay.length > 0)
    throw new ProblemError(
      409,
      'conflict',
      'a decision is already recorded for that date; a decision on another date supersedes it',
    );
  const inserted = await tx
    .insert(decision)
    .values({
      opportunityId: opportunity.id,
      decisionDate: body.decisionDate,
      decision: body.decision,
      amount: body.amount ?? null,
      currency: opportunity.currency,
      conditions: conditions.map((c) => c.text),
      memoDocumentId: body.memoDocumentId ?? null,
      recordedBy: principal.userId,
      paperId: await paperInForce(tx, opportunity.id),
      tally: round === null ? null : tallyKept(round),
    })
    .returning();
  const recorded = inserted[0];
  if (recorded === undefined) throw new ProblemError(500, 'internal', 'ic decision: not recorded');
  const titles = await tx
    .select({ title: schema.diligenceTask.title })
    .from(schema.diligenceTask)
    .where(eq(schema.diligenceTask.opportunityId, opportunity.id));
  const tasks = icConditionTasks(
    { decision: body.decision, conditions: conditions.map((c) => c.text) },
    titles.map((t) => t.title),
    config,
  );
  await audit({
    action: 'ic_decision.record',
    entity: ENTITY,
    entityId: recorded.id,
    details: {
      opportunityId: opportunity.id,
      decisionDate: body.decisionDate,
      decision: body.decision,
      amount: body.amount ?? null,
      conditions: conditions.length,
      conditionTasks: tasks.length,
      ...(body.memoDocumentId === undefined ? {} : { memoDocumentId: body.memoDocumentId }),
      ...(round === null ? {} : { votes: tallyKept(round).votes.length }),
    },
  });
  for (const made of tasks) {
    const { ownerId = opportunity.ownerId ?? undefined, dueDate } =
      conditions[made.condition] ?? {};
    await createTask(
      tx,
      audit,
      opportunity.id,
      {
        workstream: config.workstream,
        title: made.title,
        ...(ownerId === undefined ? {} : { ownerId }),
        ...(dueDate === undefined ? {} : { dueDate }),
        requiredForIc: false,
      },
      { icDecisionId: recorded.id, condition: made.condition },
    );
  }
}
