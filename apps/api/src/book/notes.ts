import { sql } from 'drizzle-orm';
import type { BookKind } from '@pb/contracts';
import type { Tx } from '@pb/db';
import type { Text } from './model.js';
import { LOCATOR } from './staged.js';

/*
 * What was said beside a record (decision 0041, D23). A cash flow, a notice and a value that is
 * locked keep no note of their own: it stays on the row that gave it, in the staging tables, and
 * is read from there. The last row that said one of a record counts, and a form that empties it
 * takes it off. What a file said that was taken back is not said any more.
 */

/** The kinds whose record has no place for a note, or none that changes once it is locked. */
export const NOTED_BY_ROW: ReadonlySet<BookKind> = new Set(['cash_flow', 'notice', 'mark']);

export interface NotedRecord {
  id: string;
  /** The row it came from, when its own table keeps that. */
  locator: Text;
  /** The date of the figures it shows. */
  asOf: Text;
}

/**
 * The note the last row said of each record, by the record's id, read as the person who asks. A
 * note on the figures of one date is not one on those of another, so a record that shows the
 * figures of a date is given with it.
 */
export async function notesFromRows(
  tx: Tx,
  records: readonly NotedRecord[],
): Promise<ReadonlyMap<string, Text>> {
  if (records.length === 0) return new Map();
  // One row of a ledger may give several flows, and stands for the first alone: the others keep
  // the place of their row.
  const list = records.map(({ id, locator, asOf }) => {
    const [, file = null, row = null] = LOCATOR.exec(locator ?? '') ?? [];
    return { id, file, row: row === null ? null : Number(row), day: asOf };
  });
  const { rows } = await tx.execute<{ id: string; note: Text }>(sql`
    with wanted as (
      select * from jsonb_to_recordset(${JSON.stringify(list)}::jsonb)
        as x(id uuid, file uuid, "row" integer, day text)
    ), about as (
      select w.id, w.day, r.id as row_id from wanted w join stg.intake_row r on r.target_id = w.id
      union
      select w.id, w.day, r.id
        from wanted w join stg.intake_row r on r.intake_file_id = w.file and r.row_no = w."row"
    )
    select distinct on (a.id) a.id, r.payload -> 'values' ->> 'note' as note
      from about a
      join stg.intake_row r on r.id = a.row_id
      join stg.intake_file f on f.id = r.intake_file_id
     where r.status = 'promoted' and r.taken_out_by is null and f.source in ('book', 'entry')
       and (r.payload -> 'values' ->> 'note' is not null or r.payload -> 'given' @> '["note"]'::jsonb)
       and coalesce(r.payload -> 'values' ->> 'asOf' = a.day, true)
     order by a.id, r.promoted_at desc, r.updated_at desc, r.id`);
  return new Map(rows.map(({ id, note }) => [id, note]));
}
