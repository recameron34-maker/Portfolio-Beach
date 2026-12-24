import { sql } from 'drizzle-orm';
import type { Principal } from '@pb/adapters';
import type { Tx } from '@pb/db';
import { refreshStatus } from '../book/commands.js';
import { lockBook } from '../book/lock.js';
import { systemStep } from '../common/system-step.js';
import type { AuditWriter } from '../db/db.service.js';
import { turnDownWaiting } from './waiting.js';

/*
 * The same file added again (decision 0041 D39). While an earlier reading of it still waits, the
 * newer one takes its place: the rows that waited are turned down with why, and the earlier file
 * stays on record as set aside, by whom and when, with the one that came after it. What was approved
 * from it stays as it is. A file whose rows were all turned down stands in nobody's way either: the
 * same one added again is read and taken in as new.
 */

const TAKEN_ITS_PLACE = 'The same file was added again, and that reading took its place.';

/** An earlier file of the same bytes. */
interface Earlier extends Record<string, unknown> {
  id: string;
  fileName: string;
}

const mark = (
  tx: Tx,
  principal: Principal,
  file: Earlier,
  by: { at: Date; fileId: string | null },
): Promise<void> =>
  systemStep(tx, principal, async () => {
    await tx.execute(sql`
      update stg.intake_file
         set set_aside_at = coalesce(set_aside_at, ${by.at.toISOString()}::timestamptz),
             set_aside_by = coalesce(set_aside_by, ${principal.userId}::uuid),
             replaced_by_file_id = coalesce(replaced_by_file_id, ${by.fileId}::uuid)
       where id = ${file.id}::uuid`);
  });

const say = (audit: AuditWriter, { id, fileName }: Earlier, replacedBy: string | null) =>
  audit({
    action: 'intake.set_aside',
    entity: 'stg.intake_file',
    entityId: id,
    details: { fileName, ...(replacedBy === null ? {} : { replacedBy }) },
  });

/** Before a file is added again: one with the same key whose rows were all turned down makes way. */
export async function clearTheWay(
  tx: Tx,
  audit: AuditWriter,
  principal: Principal,
  contentHash: string,
  at: Date,
): Promise<void> {
  const found = await systemStep(tx, principal, async () => {
    const files = await tx.execute<Earlier>(sql`
      select f.id::text as id, f.file_name as "fileName" from stg.intake_file f
       where f.source = 'book' and f.content_hash = ${contentHash}
         and f.taken_out_by is null and f.set_aside_at is null and f.row_count > 0
         and not exists (select 1 from stg.intake_row r
                          where r.intake_file_id = f.id and r.status <> 'rejected')`);
    return files.rows;
  });
  for (const file of found) {
    await mark(tx, principal, file, { at, fileId: null });
    await say(audit, file, null);
  }
}

/** Once a file is taken in: the earlier readings of it that still wait are set aside for it. */
export async function takeTheirPlace(
  tx: Tx,
  audit: AuditWriter,
  principal: Principal,
  { fileId, fileHash, at }: { fileId: string; fileHash: string; at: Date },
): Promise<void> {
  const earlier = (): Promise<(Earlier & { isAside: boolean })[]> =>
    systemStep(tx, principal, async () => {
      const files = await tx.execute<Earlier & { isAside: boolean }>(sql`
        select f.id::text as id, f.file_name as "fileName", f.set_aside_at is not null as "isAside"
          from stg.intake_file f
         where f.source = 'book' and f.id <> ${fileId}::uuid and f.reading ->> 'fileHash' = ${fileHash}
           and f.taken_out_by is null and f.replaced_by_file_id is null
           and (f.set_aside_at is not null or exists (
             select 1 from stg.intake_row r
              where r.intake_file_id = f.id and r.status in ('validated', 'flagged')))
         order by f.received_at, f.id`);
      return files.rows;
    });
  if ((await earlier()).length === 0) return;
  // Someone may be approving one of them: what they add stays, and what they left makes way.
  await lockBook(tx);
  for (const { isAside, ...file } of await earlier()) {
    await turnDownWaiting(tx, principal, file.id, TAKEN_ITS_PLACE, at);
    await mark(tx, principal, file, { at, fileId });
    await refreshStatus(tx, principal, file.id);
    // One that made way a moment ago was said to be set aside then.
    if (!isAside) await say(audit, file, fileId);
  }
}
