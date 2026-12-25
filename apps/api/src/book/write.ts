import { sql } from 'drizzle-orm';
import { updateEach } from '../common/batch.js';
import { ProblemError } from '../common/problem.js';
import { aboutOf } from './staged.js';
import { writeHeld, writePlans, writeRates, writeStatements } from './statement.js';
import { writeBaseCases } from './write-base-cases.js';
import { writeClientRecords } from './write-client-records.js';
import { writeValues } from './write-figures.js';
import { writeFlows, writeNotes } from './write-flows.js';
import { writeNotices } from './write-notices.js';
import { writeParties, writeRelations } from './write-parties.js';
import { writePositions } from './write-positions.js';
import { refreshAfterQuarters, writeQuarters } from './write-quarters.js';
import { writeSecurities } from './write-securities.js';
import { withSettlements } from './write-settlements.js';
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
      await writeClientRecords(work);
      await writeHeld(work);
      await writePlans(work);
      await writeRates(work);
      await writePositions(work);
      await writeSecurities(work);
      await writeStatements(work);
      await writeQuarters(work);
      await withSettlements(work, async () => {
        await writeFlows(work);
        await writeNotices(work);
      });
    },
    // A client opened here is one the step may write about.
    work.newOf('client').map(({ entity }) => entity.id),
  );
  await writeValues(work);
  await writeBaseCases(work);
  writeNotes(work);
  await refreshAfterQuarters(work);
  await approval.audit(work.events);
  await work.asSystem(() => claimRows(work));
}

/**
 * The staged rows as promoted, each with the record it became. A row is about what it opened from
 * now on, so a wall that is put up around it later stands around the row as well. One that another
 * command took meanwhile stops them all.
 */
async function claimRows(work: Work): Promise<void> {
  const { tx, rows, principal, reason, at } = work.approval;
  const written = new Set(work.events.map((event) => event.entityId));
  const claimed = await updateEach(
    tx,
    (list) => sql`
      update stg.intake_row r
         set status = 'promoted', decision = ${reason}, reviewer_id = ${principal.userId}::uuid,
             decided_at = ${at.toISOString()}::timestamptz, promoted_at = ${at.toISOString()}::timestamptz,
             target_id = x.target, payload = jsonb_set(r.payload, '{about}', x.about)
        from jsonb_to_recordset(${list}) as x(id uuid, target uuid, about jsonb)
       where r.id = x.id and r.status = 'validated'
      returning r.id`,
    rows.map((row) => {
      const opened = [...row.aboutNew].filter(([id]) => written.has(id));
      return {
        id: row.stagedId,
        target: work.targetOf(row),
        about: aboutOf([...row.about, ...opened]),
      };
    }),
  );
  if (claimed !== rows.length)
    throw new ProblemError(
      409,
      'conflict',
      'Someone else approved or rejected one of these rows first. Open the file again.',
    );
}
