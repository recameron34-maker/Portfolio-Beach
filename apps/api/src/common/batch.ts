import { sql } from 'drizzle-orm';
import type { SQL } from 'drizzle-orm';
import type { Tx } from '@pb/db';

/* Many rows written at once: a file of thousands of rows takes a few statements, not thousands. */

/** Rows written by one statement. */
const AT_ONCE = 500;

export function inChunks<T>(items: readonly T[], atOnce = AT_ONCE): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += atOnce) out.push(items.slice(i, i + atOnce));
  return out;
}

/**
 * Many rows of one table changed by one statement, each by its id: the values travel as one JSON
 * list, which the statement reads with jsonb_to_recordset and answers with the ids it changed.
 */
export async function updateEach(
  tx: Tx,
  statement: (list: SQL) => SQL,
  items: readonly Record<string, unknown>[],
): Promise<number> {
  let changed = 0;
  for (const batch of inChunks(items)) {
    const result = await tx.execute<{ id: string }>(
      statement(sql`${JSON.stringify(batch)}::jsonb`),
    );
    changed += result.rows.length;
  }
  return changed;
}
