import { eq } from 'drizzle-orm';
import { conflictResult } from '@pb/contracts';
import type { OpportunityGates } from '@pb/contracts';
import { schema } from '@pb/db';
import type { Tx } from '@pb/db';
import { conflictCleared, conflictInForce } from '@pb/workflows';
import { instantOf, loadStageMoves } from './rows.js';

/*
 * The gate of the look for a conflict (docs/18 section 4.1, decision 0041 D33): what somebody other
 * than the deal lead said last, since the deal was last reopened. The rule is the shared one of
 * @pb/workflows (controls-deal.ts), which the web preview follows too.
 */

const check = schema.conflictCheck;

export async function loadConflictGate(
  tx: Tx,
  opportunityId: string,
  isRequired: boolean,
): Promise<OpportunityGates['conflict']> {
  const checks = await tx
    .select({ result: check.result, at: instantOf(check.createdAt) })
    .from(check)
    .where(eq(check.opportunityId, opportunityId));
  const last = conflictInForce(checks, await loadStageMoves(tx, opportunityId));
  const result = last === null ? null : conflictResult.parse(last.result);
  return { required: isRequired, ok: conflictCleared(result, isRequired), result };
}
