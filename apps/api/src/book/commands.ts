import { eq, sql } from 'drizzle-orm';
import type { Principal } from '@pb/adapters';
import type { BookCommandBody, BookSheet, StagingState } from '@pb/contracts';
import { schema } from '@pb/db';
import type { Tx } from '@pb/db';
import { emptyCounts, fileStatusOf, isLaidOut } from '@pb/validation';
import { attempt, stagingMachine } from '@pb/workflows';
import { updateEach } from '../common/batch.js';
import { plural } from '../common/format.js';
import { ProblemError, workflowProblem } from '../common/problem.js';
import { systemStep } from '../common/system-step.js';
import { countsByFile } from '../intake/stage.js';
import { pageOf } from './paper.js';
import type { StagedBookRow } from './staged.js';

/* Which rows of a staged file a command is for, and turning rows down (docs/18 section 2). */

/** Decided on by nobody yet. */
export const WAITING: readonly StagingState[] = ['validated', 'flagged'];

/**
 * The rows a command is for: the ones named, each a row of this file the person sees that has not
 * been decided on, or every row that waits for them. A row they do not see is refused like one of
 * another file.
 */
export function rowsFor(
  rows: readonly StagedBookRow[],
  rowIds: readonly string[] | undefined,
  waitsForThem: (row: StagedBookRow) => boolean,
): StagedBookRow[] {
  if (rowIds === undefined) return rows.filter(waitsForThem);
  const byId = new Map(rows.map((row) => [row.id, row]));
  return [...new Set(rowIds)].map((id) => {
    const row = byId.get(id);
    if (row === undefined || !WAITING.includes(row.status))
      throw new ProblemError(400, 'validation', 'Invalid rowIds', [
        {
          path: 'rowIds',
          message: 'Every row must belong to this file and still wait for a decision',
        },
      ]);
    return row;
  });
}

/**
 * A file with several papers in it, or one that gives several accounts, is approved paper by paper:
 * each has figures of its own that a person held against its pages, so the request names them
 * (decision 0041, D41). The companies of one report are one paper, and so is a sheet of a workbook
 * that is laid out as one.
 */
export function requirePapersNamed(
  rows: readonly StagedBookRow[],
  sheets: readonly BookSheet[],
  rowIds: readonly string[] | undefined,
): void {
  if (rowIds !== undefined) return;
  const laidOut = new Set(sheets.filter(isLaidOut).map(({ name }) => name));
  const papers = new Set(
    rows.flatMap(({ status, payload: { kind, cells, sheet } }) =>
      status === 'validated' && (pageOf(kind, cells) !== null || laidOut.has(sheet)) ? [sheet] : [],
    ),
  );
  if (papers.size > 1)
    throw new ProblemError(400, 'validation', 'Name the papers you have checked', [
      {
        path: 'rowIds',
        message: `This file has ${plural(papers.size, 'paper')} in it. Each is approved by itself: name the rows of the ones that were checked`,
      },
    ]);
}

/** Turns rows down for good, with a reason; answers how many. */
export async function rejectRows(
  tx: Tx,
  principal: Principal,
  rows: readonly StagedBookRow[],
  body: BookCommandBody,
  at: Date,
): Promise<number> {
  const decide = (status: StagingState) =>
    attempt(stagingMachine, status, 'reject', {
      actorId: principal.userId,
      actorRoles: principal.roles,
      ...(body.reason === undefined ? {} : { reason: body.reason }),
      record: {},
    });
  const turned = rowsFor(rows, body.rowIds, (row) => {
    const decided = WAITING.includes(row.status) ? decide(row.status) : null;
    // A row this role does not decide on is left; a reason that is missing is said below.
    return decided !== null && (decided.ok || decided.code === 'precondition');
  });
  for (const status of new Set(turned.map((row) => row.status))) {
    const decided = decide(status);
    if (!decided.ok) throw workflowProblem(decided);
  }
  const { userId } = principal;
  const written = await systemStep(tx, principal, () =>
    updateEach(
      tx,
      (list) => sql`
        update stg.intake_row r
           set status = 'rejected', decision = ${body.reason ?? null}, reviewer_id = ${userId}::uuid,
               decided_at = ${at.toISOString()}::timestamptz
          from jsonb_to_recordset(${list}) as x(id uuid)
         where r.id = x.id and r.status in ('validated', 'flagged')
        returning r.id`,
      turned.map(({ id }) => ({ id })),
    ),
  );
  if (written !== turned.length)
    throw new ProblemError(
      409,
      'conflict',
      'Someone else approved or rejected one of these rows first. Open the file again.',
    );
  return turned.length;
}

/** The status of the file from its rows, as every intake derives it. */
export async function refreshStatus(tx: Tx, principal: Principal, fileId: string): Promise<void> {
  const counts = (await countsByFile(tx, [fileId])).get(fileId) ?? emptyCounts();
  await systemStep(tx, principal, async () => {
    await tx
      .update(schema.intakeFile)
      .set({ status: fileStatusOf(counts) })
      .where(eq(schema.intakeFile.id, fileId));
  });
}
