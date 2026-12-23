import { and, asc, desc, eq, inArray } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import { D, ZERO } from '@pb/calc';
import type { Principal } from '@pb/adapters';
import { splitBasis, splitState } from '@pb/contracts';
import type {
  AllocationsPutBody,
  DealSplit,
  SplitBody,
  SplitCommandBody,
  SplitPolicy,
  SplitVersion,
} from '@pb/contracts';
import { asSystemActor, schema } from '@pb/db';
import type { Tx } from '@pb/db';
import {
  NO_MORE_SPLITS_REFUSAL,
  amountToShare,
  attempt,
  followsPolicy,
  isLiveStage,
  linesOfSplit,
  missingVehicleRefusal,
  offSplitRefusal,
  proposeSplit,
  splitMachine,
  splitRefusal,
} from '@pb/workflows';
import type { LineOnDeal, SplitVehicle } from '@pb/workflows';
import { compareText } from '../common/order.js';
import { isUniqueViolation } from '../common/pg-errors.js';
import { ProblemError, workflowProblem } from '../common/problem.js';
import { systemStep } from '../common/system-step.js';
import { requireUuid } from '../common/validate.js';
import type { AuditWriter } from '../db/db.service.js';
import { replaceAllocations } from './allocations.js';
import { loadCapitalLeft } from './capital-left.js';
import { requireVehicles } from './refs.js';
import { NOT_VISIBLE, conflict, person, requireMoney } from './rows.js';

/*
 * How a deal is shared between our vehicles by the policy (docs/18 section 4.3, decision 0041 D33,
 * migration 0102). The policy proposes; a person uses what it gives, or sends another split with a
 * reason to an approver. Only a split in force writes the allocation lines of the deal, and by the
 * one path that writes them (replaceAllocations), so each change is audited with its totals.
 *
 * A line may be a client's inside a vehicle, which not everybody is shown (migration 0017). The
 * lines are therefore read and written as the system actor here, and nothing of a client leaves
 * this file: a vehicle with lines by client keeps them where they come to its share, and is named
 * where they do not, because how a share is divided between clients is for a person to say.
 */

const split = schema.split;
const line = schema.splitLine;
const alloc = schema.allocation;
const preparer = alias(schema.appUser, 'preparer');
const decider = alias(schema.appUser, 'decider');
const NOT_FOUND = 'Split not found';
const ENTITY = 'deal.split';

const refuse = (path: string, message: string): ProblemError =>
  new ProblemError(400, 'validation', 'Invalid body', [{ path, message }]);
const precondition = (message: string): ProblemError =>
  new ProblemError(422, 'workflow-precondition', message);

export interface DealToSplit {
  id: string;
  stage: string;
  currency: string;
  offeredAmount: string | null;
  targetCommitment: string | null;
}

/** Every line of a deal the caller was already shown, whoever asks. */
const heldLines = (tx: Tx, opportunityId: string): Promise<LineOnDeal[]> =>
  asSystemActor(tx, (sys) =>
    sys
      .select({
        vehicleId: alloc.vehicleId,
        vehicleName: schema.vehicle.name,
        clientId: alloc.clientId,
        requested: alloc.requested,
        received: alloc.received,
      })
      .from(alloc)
      .innerJoin(schema.vehicle, eq(schema.vehicle.id, alloc.vehicleId))
      .where(eq(alloc.opportunityId, opportunityId))
      .orderBy(asc(alloc.id)),
  );

/** The vehicles on a deal, by name, with what was asked for on behalf of each and what it has left. */
async function vehiclesOf(
  tx: Tx,
  opportunityId: string,
): Promise<{ id: string; name: string; asked: string; capitalLeft: string | null }[]> {
  const asked = new Map<string, { name: string; sum: typeof ZERO }>();
  for (const held of await heldLines(tx, opportunityId)) {
    const { name, sum } = asked.get(held.vehicleId) ?? { name: held.vehicleName, sum: ZERO };
    asked.set(held.vehicleId, { name, sum: sum.plus(held.requested) });
  }
  const left = await loadCapitalLeft(tx, [...asked.keys()]);
  return [...asked]
    .map(([id, { name, sum }]) => ({
      id,
      name,
      asked: sum.toFixed(2),
      capitalLeft: left.get(id) ?? null,
    }))
    .sort((a, b) => compareText(a.name, b.name));
}

/** What there is to share of a deal: the closing's, the committee's, the offer's or the target's figure. */
async function amountOf(tx: Tx, deal: DealToSplit): Promise<ReturnType<typeof amountToShare>> {
  const c = schema.closing;
  const d = schema.icDecision;
  const closing = await tx
    .select({ amount: c.commitmentAmount })
    .from(c)
    .where(eq(c.opportunityId, deal.id))
    .limit(1);
  const decided = await tx
    .select({ decision: d.decision, amount: d.amount })
    .from(d)
    .where(eq(d.opportunityId, deal.id))
    .orderBy(desc(d.decisionDate), desc(d.createdAt))
    .limit(1);
  return amountToShare({
    closing: closing[0]?.amount ?? null,
    approved: decided[0]?.decision === 'approved' ? decided[0].amount : null,
    offered: deal.offeredAmount,
    target: deal.targetCommitment,
  });
}

async function loadVersions(tx: Tx, opportunityId: string): Promise<SplitVersion[]> {
  const rows = await tx
    .select({
      id: split.id,
      version: split.version,
      state: split.state,
      amount: split.amount,
      basis: split.basis,
      followsPolicy: split.followsPolicy,
      reason: split.reason,
      preparedById: split.preparedBy,
      preparedByName: preparer.displayName,
      preparedAt: split.createdAt,
      decidedById: split.decidedBy,
      decidedByName: decider.displayName,
      decidedAt: split.decidedAt,
      decisionNote: split.decisionNote,
    })
    .from(split)
    .leftJoin(preparer, eq(preparer.id, split.preparedBy))
    .leftJoin(decider, eq(decider.id, split.decidedBy))
    .where(eq(split.opportunityId, opportunityId))
    .orderBy(desc(split.version));
  if (rows.length === 0) return [];
  const lines = await tx
    .select({
      splitId: line.splitId,
      vehicle: { id: line.vehicleId, name: schema.vehicle.name },
      asked: line.asked,
      capitalLeft: line.capitalLeft,
      proposed: line.proposed,
      amount: line.amount,
    })
    .from(line)
    .innerJoin(schema.vehicle, eq(schema.vehicle.id, line.vehicleId))
    .where(
      inArray(
        line.splitId,
        rows.map((r) => r.id),
      ),
    );
  return rows.map((r) => ({
    id: r.id,
    version: r.version,
    state: splitState.parse(r.state),
    amount: r.amount,
    basis: r.basis === null ? null : splitBasis.parse(r.basis),
    followsPolicy: r.followsPolicy,
    reason: r.reason,
    lines: lines
      .filter((l) => l.splitId === r.id)
      .map(({ splitId: _splitId, ...l }) => l)
      .sort((a, b) => compareText(a.vehicle.name, b.vehicle.name)),
    preparedBy: { id: r.preparedById, name: r.preparedByName ?? NOT_VISIBLE },
    preparedAt: r.preparedAt.toISOString(),
    decidedBy: person(r.decidedById, r.decidedByName),
    decidedAt: r.decidedAt?.toISOString() ?? null,
    decisionNote: r.decisionNote,
  }));
}

/** Everything the page needs to share a deal out: the policy, the amount, the vehicles and every version. */
export async function loadDealSplit(
  tx: Tx,
  deal: DealToSplit,
  policy: SplitPolicy,
): Promise<DealSplit> {
  const amount = await amountOf(tx, deal);
  return {
    policy,
    amount: amount?.amount ?? null,
    amountFrom: amount?.from ?? null,
    vehicles: await vehiclesOf(tx, deal.id),
    versions: await loadVersions(tx, deal.id),
  };
}

/**
 * Lines written by hand keep to the split in force, the last one that was approved. Without a
 * split the lines are free, as they were.
 */
export async function requireSplitInForce(
  tx: Tx,
  opportunityId: string,
  body: AllocationsPutBody,
): Promise<void> {
  const last = (
    await tx
      .select({ id: split.id })
      .from(split)
      .where(and(eq(split.opportunityId, opportunityId), eq(split.state, 'Approved')))
      .orderBy(desc(split.version))
      .limit(1)
  )[0];
  if (last === undefined) return;
  const shares = await tx
    .select({ vehicleId: line.vehicleId, name: schema.vehicle.name, amount: line.amount })
    .from(line)
    .innerJoin(schema.vehicle, eq(schema.vehicle.id, line.vehicleId))
    .where(eq(line.splitId, last.id));
  const why = offSplitRefusal(shares, body.allocations);
  if (why !== null) throw precondition(why);
}

/** Writes the lines of the deal from a split that is in force from now on. */
async function putInForce(
  tx: Tx,
  audit: AuditWriter,
  principal: Principal,
  deal: DealToSplit,
  shares: readonly { vehicleId: string; asked: string; amount: string }[],
): Promise<void> {
  const after = linesOfSplit(await heldLines(tx, deal.id), shares);
  if (!after.ok) throw precondition(after.why);
  const allocations = after.lines.map(({ clientId, received, ...l }) => ({
    ...l,
    ...(clientId === null ? {} : { clientId }),
    ...(received === null ? {} : { received }),
  }));
  // An approver writes no line of a deal: the step writes what they approved, and the lines of
  // clients that not everybody reads as they stand.
  await systemStep(tx, principal, () => replaceAllocations(tx, audit, deal, { allocations }));
}

/**
 * Sends a split of a live deal. One that is what the policy gives, of the amount on record, is in
 * force at once: a person used it. Any other says why and waits for an approver.
 */
export async function sendSplit(
  tx: Tx,
  audit: AuditWriter,
  principal: Principal,
  deal: DealToSplit,
  body: SplitBody,
  policy: SplitPolicy,
): Promise<void> {
  if (!isLiveStage(deal.stage)) throw precondition(NO_MORE_SPLITS_REFUSAL);
  requireMoney(body.amount, 'amount');
  const seen = new Set<string>();
  body.lines.forEach((l, i) => {
    if (seen.has(l.vehicleId)) throw refuse(`lines.${i}.vehicleId`, 'A vehicle may appear once');
    seen.add(l.vehicleId);
    requireMoney(l.amount, `lines.${i}.amount`);
    requireMoney(l.asked, `lines.${i}.asked`);
  });
  await requireVehicles(
    tx,
    body.lines.map((l, i) => ({ vehicleId: l.vehicleId, path: `lines.${i}` })),
  );
  const difference = splitRefusal(body.amount, body.lines);
  if (difference !== null) throw refuse('lines', difference);
  const missing = missingVehicleRefusal(await heldLines(tx, deal.id), body.lines);
  if (missing !== null) throw precondition(missing);
  const onDeal = new Map((await vehiclesOf(tx, deal.id)).map((v) => [v.id, v]));
  const left = await loadCapitalLeft(tx, [...seen]);
  const vehicles = body.lines.map((l, i): SplitVehicle & { asked: string } => {
    const asked = l.asked ?? onDeal.get(l.vehicleId)?.asked;
    if (asked === undefined)
      throw refuse(`lines.${i}.asked`, 'Say what was asked for: it has no line on the deal yet');
    return { id: l.vehicleId, asked, capitalLeft: left.get(l.vehicleId) ?? null };
  });
  const amount = await amountOf(tx, deal);
  const proposal = proposeSplit(body.amount, vehicles, policy);
  const follows =
    amount !== null && D(amount.amount).eq(body.amount) && followsPolicy(proposal, body.lines);
  const result = attempt(splitMachine, 'New', follows ? 'use' : 'send', {
    actorId: principal.userId,
    actorRoles: principal.roles,
    ...(body.reason === undefined ? {} : { reason: body.reason }),
    record: { followsPolicy: follows },
  });
  if (!result.ok) throw workflowProblem(result);
  const last = await tx
    .select({ version: split.version })
    .from(split)
    .where(eq(split.opportunityId, deal.id))
    .orderBy(desc(split.version))
    .limit(1);
  const version = (last[0]?.version ?? 0) + 1;
  let id: string | undefined;
  try {
    id = (
      await tx
        .insert(split)
        .values({
          opportunityId: deal.id,
          version,
          amount: body.amount,
          basis: proposal.ok ? proposal.basis : null,
          followsPolicy: follows,
          reason: body.reason ?? null,
          state: result.to,
          preparedBy: principal.userId,
        })
        .returning()
    )[0]?.id;
  } catch (error) {
    if (!isUniqueViolation(error)) throw error;
    throw new ProblemError(
      409,
      'conflict',
      'a split of this deal waits for an approver: it is answered or withdrawn first',
    );
  }
  if (id === undefined) throw new ProblemError(500, 'internal', 'split: not recorded');
  const proposed = new Map(
    proposal.ok ? proposal.lines.map((l) => [l.vehicleId, l.amount] as const) : [],
  );
  const lines = body.lines.map((l, i) => ({
    vehicleId: l.vehicleId,
    asked: vehicles[i]?.asked ?? '0',
    capitalLeft: vehicles[i]?.capitalLeft ?? null,
    proposed: proposed.get(l.vehicleId) ?? null,
    amount: l.amount,
  }));
  const splitId = id;
  await tx.insert(line).values(lines.map((l) => ({ splitId, ...l })));
  await audit({
    action: `split.${follows ? 'use' : 'send'}`,
    entity: ENTITY,
    entityId: id,
    ...(body.reason === undefined ? {} : { reason: body.reason }),
    details: {
      opportunityId: deal.id,
      version,
      state: { before: null, after: result.to },
      amount: body.amount,
      followsPolicy: follows,
      lines: lines.map(({ vehicleId, proposed: given, amount: share }) => ({
        vehicleId,
        proposed: given,
        amount: share,
      })),
    },
  });
  if (result.to === 'Approved') await putInForce(tx, audit, principal, deal, lines);
}

/** An approver's answer to a split on its way, or its preparer's withdrawal. */
export async function answerSplit(
  tx: Tx,
  audit: AuditWriter,
  principal: Principal,
  deal: DealToSplit,
  splitId: string,
  body: SplitCommandBody,
  now: string,
): Promise<void> {
  requireUuid(splitId, NOT_FOUND);
  const held = (
    await tx
      .select({
        id: split.id,
        version: split.version,
        state: split.state,
        preparedBy: split.preparedBy,
        rowVersion: split.rowVersion,
      })
      .from(split)
      .where(and(eq(split.id, splitId), eq(split.opportunityId, deal.id)))
  )[0];
  if (held === undefined) throw new ProblemError(404, 'not-found', NOT_FOUND);
  const from = splitState.parse(held.state);
  const note = body.command === 'withdraw' ? undefined : body.note;
  const result = attempt(splitMachine, from, body.command, {
    actorId: principal.userId,
    actorRoles: principal.roles,
    ...(note === undefined ? {} : { reason: note }),
    record: { preparedBy: held.preparedBy, isOwn: held.preparedBy === principal.userId },
  });
  if (!result.ok) throw workflowProblem(result);
  if (body.command === 'approve' && !isLiveStage(deal.stage))
    throw precondition(NO_MORE_SPLITS_REFUSAL);
  const written = await tx
    .update(split)
    .set({
      state: result.to,
      decidedBy: principal.userId,
      decidedAt: new Date(now),
      decisionNote: note ?? null,
    })
    .where(and(eq(split.id, held.id), eq(split.state, from), eq(split.rowVersion, held.rowVersion)))
    .returning();
  if (written[0] === undefined) throw conflict('split');
  await audit({
    action: `split.${body.command}`,
    entity: ENTITY,
    entityId: held.id,
    ...(note === undefined ? {} : { reason: note }),
    details: {
      opportunityId: deal.id,
      version: held.version,
      state: { before: from, after: result.to },
    },
  });
  if (result.to !== 'Approved') return;
  const lines = await tx
    .select({ vehicleId: line.vehicleId, asked: line.asked, amount: line.amount })
    .from(line)
    .where(eq(line.splitId, held.id));
  await putInForce(tx, audit, principal, deal, lines);
}
