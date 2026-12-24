import { randomUUID } from 'node:crypto';
import { and, asc, eq, inArray, sql } from 'drizzle-orm';
import type { Principal } from '@pb/adapters';
import { asSystemActor, schema } from '@pb/db';
import type { Tx } from '@pb/db';
import { attempt, statedValueMachine, valuationMachine } from '@pb/workflows';
import type { ValuationState } from '@pb/workflows';
import { inChunks, updateEach } from '../common/batch.js';
import { valuationLockHash } from '../common/lock.js';
import { ProblemError, workflowProblem } from '../common/problem.js';
import { systemStep } from '../common/system-step.js';
import type { AuditEntry, AuditWriter } from '../db/db.service.js';
import type { SuggestionDerivationService } from '../suggestions/derivation.service.js';

/*
 * A value others state for a date, locked as they state it (docs/18 section 1, decision 0041 D9).
 * Nobody here prepared it, so the version names no preparer; its approver stands on it, and its
 * source in the inputs its lock hash seals. Where a value is locked already the version on record
 * is reopened by the valuation machine and the new one takes its place, with one reason for both.
 *
 * The decisions are the person's and are written as theirs: the reopening, the approvals and the
 * tasks. The new version is written by the system on their command, as every promotion is.
 */

export interface StatedValue {
  investmentId: string;
  investmentNumber: string;
  /** The date the value is of (mon.valuation.period_end). */
  asOf: string;
  value: string;
  method: string;
  currency: string;
  /** Where it was stated: flat names and texts or numbers, as the valuation page shows them. */
  inputs: Record<string, string | number>;
  /** The locked version it takes the place of. */
  replaces: { id: string; version: number; value: string } | null;
  /** Said in the audit events beside the value: the file and the row it came from. */
  details?: Record<string, unknown>;
}

export interface StatedValues {
  tx: Tx;
  audit: AuditWriter;
  principal: Principal;
  at: Date;
  /** What the person said; a value that is locked changes only for a reason. */
  reason: string | null;
  suggestions: Pick<SuggestionDerivationService, 'refreshPosition'>;
  values: readonly StatedValue[];
}

interface Version {
  id: string;
  version: number;
  state: ValuationState;
  dealTeamApprovedBy: string | null;
  approvedBy: string | null;
}

const v = schema.valuation;
const dateKey = (investmentId: string, date: string): string => `${investmentId}|${date}`;
const conflict = (): ProblemError =>
  new ProblemError(
    409,
    'conflict',
    'Someone else changed one of these values a moment ago, so nothing was written. Open the file again.',
  );

/** Every version on record for the dates the values are of, oldest first. */
async function versionsOf(
  tx: Tx,
  values: readonly StatedValue[],
): Promise<ReadonlyMap<string, readonly Version[]>> {
  const rows = await tx
    .select({
      investmentId: v.investmentId,
      periodEnd: v.periodEnd,
      id: v.id,
      version: v.version,
      state: v.state,
      dealTeamApprovedBy: v.dealTeamApprovedBy,
      approvedBy: v.approvedBy,
    })
    .from(v)
    .where(inArray(v.investmentId, [...new Set(values.map((value) => value.investmentId))]))
    .orderBy(asc(v.version));
  const byDate = new Map<string, Version[]>();
  for (const { investmentId, periodEnd, ...version } of rows) {
    const key = dateKey(investmentId, periodEnd);
    byDate.set(key, [...(byDate.get(key) ?? []), version]);
  }
  return byDate;
}

/** Locks every value; answers the new versions' ids in the order the values are given. */
export async function lockStatedValues(input: StatedValues): Promise<string[]> {
  const { tx, audit, principal, at, reason, suggestions, values } = input;
  if (values.length === 0) return [];
  const actor = { actorId: principal.userId, actorRoles: principal.roles };
  const byDate = await versionsOf(tx, values);

  const locked = values.map((value) => {
    const { investmentId, asOf, replaces, currency } = value;
    const versions = byDate.get(dateKey(investmentId, asOf)) ?? [];
    const before = versions.find((version) => version.state === 'Locked') ?? null;
    if ((before?.id ?? null) !== (replaces?.id ?? null)) throw conflict();
    if (before !== null) {
      const reopened = attempt(valuationMachine, before.state, 'reopen', {
        ...actor,
        ...(reason === null ? {} : { reason }),
        record: {},
      });
      if (!reopened.ok) throw workflowProblem(reopened);
    }
    const { method, value: fairValue, inputs } = value;
    const version = (versions.at(-1)?.version ?? 0) + 1;
    const lockHash = valuationLockHash({
      investmentId,
      periodEnd: asOf,
      version,
      method,
      fairValue,
      currency,
      inputs,
    });
    const decided = attempt(statedValueMachine, 'Stated', before === null ? 'record' : 'replace', {
      ...actor,
      ...(reason === null ? {} : { reason }),
      record: {
        valueLocked: false,
        lockedVersionReopened: before !== null,
        sourceNamed: Object.keys(inputs).length > 0,
        versionInProgress: versions.some(({ state }) => state !== 'Locked' && state !== 'Reopened'),
        lockHash,
      },
    });
    if (!decided.ok) throw workflowProblem(decided);
    return { value, before, id: randomUUID(), version, lockHash };
  });

  const replaced = locked.flatMap((item) =>
    item.before === null ? [] : [{ ...item, before: item.before }],
  );
  if (replaced.length > 0) await reopen(tx, replaced, reason);
  await systemStep(tx, principal, async () => {
    for (const batch of inChunks(locked))
      await tx.insert(v).values(
        batch.map(({ value, id, version, lockHash }) => ({
          id,
          investmentId: value.investmentId,
          periodEnd: value.asOf,
          version,
          method: value.method,
          inputs: value.inputs,
          fairValue: value.value,
          currency: value.currency,
          state: 'Locked' as const,
          lockHash,
          preparedBy: null,
          approvedBy: principal.userId,
          approvedAt: at,
        })),
      );
  });
  const approvals = [
    ...replaced.map(({ before }) => ({
      valuationId: before.id,
      step: 'reopen',
      decision: 'reopen',
    })),
    ...locked.map(({ id }) => ({ valuationId: id, step: 'final', decision: 'approve' })),
  ];
  for (const batch of inChunks(approvals))
    await tx
      .insert(schema.valuationApproval)
      .values(batch.map((row) => ({ ...row, approverId: principal.userId, comment: reason, at })));
  const tasks = await tellPriorApprovers(tx, principal, replaced);
  await audit(
    locked.flatMap((item): AuditEntry[] => [
      ...(item.before === null
        ? []
        : [reopenedEvent({ ...item, before: item.before }, reason, tasks)]),
      lockedEvent(item, principal.userId),
    ]),
  );
  const positions = [...new Set(values.map((value) => value.investmentId))];
  for (const investmentId of await openSuggestionsOf(tx, positions))
    await suggestions.refreshPosition(tx, audit, investmentId);
  return locked.map(({ id }) => id);
}

interface Locked {
  value: StatedValue;
  before: Version | null;
  id: string;
  version: number;
  lockHash: string;
}
type Replaced = Locked & { before: Version };

/** The versions that give way, reopened as the person who decides it. */
async function reopen(tx: Tx, replaced: readonly Replaced[], reason: string | null): Promise<void> {
  const changed = await updateEach(
    tx,
    (list) => sql`
      update mon.valuation v
         set state = 'Reopened', reopen_reason = ${reason}
        from jsonb_to_recordset(${list}) as x(id uuid)
       where v.id = x.id and v.state = 'Locked'
      returning v.id`,
    replaced.map(({ before }) => ({ id: before.id })),
  );
  if (changed !== replaced.length) throw conflict();
}

/** Whoever approved a value that no longer stands is told, as when a valuation is reopened by hand. */
async function tellPriorApprovers(
  tx: Tx,
  principal: Principal,
  replaced: readonly Replaced[],
): Promise<ReadonlyMap<string, number>> {
  const tasks = replaced.flatMap(({ before, id, value }) =>
    [...new Set([before.dealTeamApprovedBy, before.approvedBy])].flatMap((ownerId) =>
      ownerId === null || ownerId === principal.userId
        ? []
        : [
            {
              regardingEntity: 'mon.valuation',
              regardingId: id,
              title: `Locked value changed: ${value.investmentNumber} ${value.asOf}`,
              ownerId,
              state: 'open' as const,
              priority: 'normal' as const,
            },
          ],
    ),
  );
  for (const batch of inChunks(tasks)) await tx.insert(schema.task).values(batch);
  const told = new Map<string, number>();
  for (const { regardingId } of tasks) told.set(regardingId, (told.get(regardingId) ?? 0) + 1);
  return told;
}

const said = ({ value }: Locked, version: number): Record<string, unknown> => ({
  investmentId: value.investmentId,
  investmentNumber: value.investmentNumber,
  periodEnd: value.asOf,
  version,
});

const reopenedEvent = (
  item: Replaced,
  reason: string | null,
  tasks: ReadonlyMap<string, number>,
): AuditEntry => ({
  action: 'valuation.reopen',
  entity: 'mon.valuation',
  entityId: item.before.id,
  details: {
    ...said(item, item.before.version),
    state: { before: 'Locked', after: 'Reopened' },
    reopenReason: { before: null, after: reason },
    newVersion: { id: item.id, version: item.version },
    tasks: tasks.get(item.id) ?? 0,
    ...item.value.details,
  },
});

const lockedEvent = (item: Locked, approvedBy: string): AuditEntry => ({
  action: 'valuation.lock',
  entity: 'mon.valuation',
  entityId: item.id,
  details: {
    ...said(item, item.version),
    method: item.value.method,
    fairValue: { before: item.value.replaces?.value ?? null, after: item.value.value },
    state: { before: 'Stated', after: 'Locked' },
    approvedBy: { before: null, after: approvedBy },
    lockHash: { before: null, after: item.lockHash },
    ...item.value.details,
  },
});

/** Which of these positions have a value suggested: read as the system, because not everyone reads one. */
export async function openSuggestionsOf(
  tx: Tx,
  investmentIds: readonly string[],
): Promise<string[]> {
  if (investmentIds.length === 0) return [];
  const s = schema.valuationSuggestion;
  const open = await asSystemActor(tx, (stx) =>
    stx
      .selectDistinct({ investmentId: s.investmentId })
      .from(s)
      .where(and(eq(s.state, 'Open'), inArray(s.investmentId, [...investmentIds])))
      .orderBy(asc(s.investmentId)),
  );
  return open.map(({ investmentId }) => investmentId);
}
