import { inArray } from 'drizzle-orm';
import { conflictResult } from '@pb/contracts';
import type { ConflictResult, OpportunityGates } from '@pb/contracts';
import { schema } from '@pb/db';
import type { Tx } from '@pb/db';
import { conflictCleared, conflictInForce } from '@pb/workflows';
import { grouped } from '../common/grouped.js';
import { instantOf, loadMovesOf } from './rows.js';

/*
 * The gate of the look for a conflict (docs/18 section 4.1, decision 0041 D33): what somebody other
 * than the deal lead said last, since the deal was last reopened. The rule is the shared one of
 * @pb/workflows (controls-deal.ts), which the web preview follows too.
 */

const check = schema.conflictCheck;

/** What was said last of each of these deals; one that nobody looked at is not in it. */
export async function loadConflictAnswers(
  tx: Tx,
  opportunityIds: readonly string[],
): Promise<ReadonlyMap<string, ConflictResult>> {
  const answers = new Map<string, ConflictResult>();
  if (opportunityIds.length === 0) return answers;
  const checks = await tx
    .select({ id: check.opportunityId, result: check.result, at: instantOf(check.createdAt) })
    .from(check)
    .where(inArray(check.opportunityId, [...opportunityIds]));
  const moves = await loadMovesOf(tx, opportunityIds);
  for (const [id, said] of grouped(
    checks,
    (one) => one.id,
    (one) => one,
  )) {
    const last = conflictInForce(said, moves.get(id) ?? []);
    if (last !== null) answers.set(id, conflictResult.parse(last.result));
  }
  return answers;
}

export async function loadConflictGate(
  tx: Tx,
  opportunityId: string,
  isRequired: boolean,
): Promise<OpportunityGates['conflict']> {
  const result = (await loadConflictAnswers(tx, [opportunityId])).get(opportunityId) ?? null;
  return { required: isRequired, ok: conflictCleared(result, isRequired), result };
}
