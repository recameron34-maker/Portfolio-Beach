import { sql } from 'drizzle-orm';
import type { Principal } from '@pb/adapters';
import type { Tx } from '@pb/db';
import { attempt, stagingMachine } from '@pb/workflows';
import { workflowProblem } from '../common/problem.js';
import { systemStep } from '../common/system-step.js';

/**
 * Turns down every row of a file that still waits, the ones the person may not read included, with
 * the reason: the file was taken back, or a newer reading of it took its place (docs/18 section 2).
 */
export async function turnDownWaiting(
  tx: Tx,
  principal: Principal,
  fileId: string,
  reason: string,
  at: Date,
): Promise<void> {
  for (const from of ['validated', 'flagged'] as const) {
    const turned = attempt(stagingMachine, from, 'withdraw', {
      actorId: principal.userId,
      actorRoles: ['service'],
      reason,
      record: {},
    });
    if (!turned.ok) throw workflowProblem(turned);
  }
  await systemStep(tx, principal, async () => {
    await tx.execute(sql`
      update stg.intake_row r
         set status = 'rejected', decision = ${reason}, reviewer_id = ${principal.userId}::uuid,
             decided_at = ${at.toISOString()}::timestamptz
       where r.intake_file_id = ${fileId}::uuid and r.status in ('validated', 'flagged')`);
  });
}
