import { sql } from 'drizzle-orm';
import { updateEach } from '../common/batch.js';
import { ProblemError } from '../common/problem.js';
import { writeStatements } from './statement.js';
import { writeValues } from './write-figures.js';
import { writeFlows } from './write-flows.js';
import { writeNotices } from './write-notices.js';
import { writeParties, writeRelations } from './write-parties.js';
import { writePositions } from './write-positions.js';
import { refreshAfterQuarters, writeQuarters } from './write-quarters.js';
import { Work } from './work.js';
import type { Approval } from './work.js';

/*
 * Approved rows, written in one transaction: what others name comes first, then everything that
 * names it, then the audit trail, then the rows themselves as taken in. The writes are the
 * system's, on the person's command and stamped with them (docs/18 section 2: a person approves,
 * the system promotes); whatever fails, nothing is written.
 */
export async function writeApproved(approval: Approval): Promise<void> {
  const work = new Work(approval);
  await work.asSystem(
    async () => {
      await writeParties(work);
      await writeRelations(work);
      await writePositions(work);
      await writeStatements(work);
      await writeFlows(work);
      await writeQuarters(work);
      await writeNotices(work);
    },
    // A client opened here is one the step may write about.
    work.newOf('client').map(({ entity }) => entity.id),
  );
  await writeValues(work);
  await refreshAfterQuarters(work);
  await approval.audit(work.events);
  await work.asSystem(() => claimRows(work));
}

/** The staged rows as promoted, each with the record it became; one that another command took meanwhile stops them all. */
async function claimRows(work: Work): Promise<void> {
  const { tx, rows, principal, reason, at } = work.approval;
  const claimed = await updateEach(
    tx,
    (list) => sql`
      update stg.intake_row r
         set status = 'promoted', decision = ${reason}, reviewer_id = ${principal.userId}::uuid,
             decided_at = ${at.toISOString()}::timestamptz, promoted_at = ${at.toISOString()}::timestamptz,
             target_id = x.target
        from jsonb_to_recordset(${list}) as x(id uuid, target uuid)
       where r.id = x.id and r.status = 'validated'
      returning r.id`,
    rows.map((row) => ({ id: row.stagedId, target: work.targetOf(row) })),
  );
  if (claimed !== rows.length)
    throw new ProblemError(
      409,
      'conflict',
      'Someone else approved or rejected one of these rows first. Open the file again.',
    );
}
