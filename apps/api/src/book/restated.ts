import { randomUUID } from 'node:crypto';
import { sql } from 'drizzle-orm';
import type { PgTable } from 'drizzle-orm/pg-core';
import type { NamedKind } from '../audit/records.js';
import { inChunks, updateEach } from '../common/batch.js';
import type { Facts, Write } from './model.js';
import { notWritten } from './work.js';
import type { ApprovedRow, Work } from './work.js';

/*
 * Figures somebody else states for a date, in the tables that keep them as they were stated
 * (docs/03 section 3; decision 0041, D8 and D22), and the commitment plan of a vehicle by year,
 * which is kept the same way. One row is in force for what they are about and a date. The rows of a
 * file that speak of the same one add up to it; one that is there already is superseded, never
 * changed, and the new one carries what it said and nobody restated.
 */

/** What a row gives of the figures of a date, and those on record that it restates. */
interface Restating {
  figures: Facts;
  /** With what they were in, where a row may say that they are in another currency. */
  replaces: { id: string; figures: Facts; currency?: string } | null;
}

/** A table of such figures. */
export interface StatedTable<W extends Restating> {
  table: PgTable;
  /** As the audit trail names it: its table, and what its actions are about. */
  entity: NamedKind;
  action: string;
  /** For the sentence that says somebody else was faster: "A statement". */
  called: string;
  /** Without one of these there is nothing left to keep. */
  figures: ReadonlySet<string>;
  /** The write as one of this table; null for every other. */
  of: (write: Write) => W | null;
  keyOf: (write: W) => string;
  /** The columns that say what the figures are of, and when. */
  columns: (write: W) => Record<string, unknown>;
  /** The same in words, for the audit trail. */
  about: (write: W) => Record<string, unknown>;
  /** Whether a row is one of these figures itself, and not only a source of some. */
  isRow?: (row: ApprovedRow) => boolean;
}

interface Gathered<W> {
  id: string;
  /** Null once a form has emptied every figure: then there is nothing left to state. */
  figures: Facts | null;
  write: W;
  /** What all of them are in: the rows about one date agree on it. */
  currency: string;
  /** Each figure with the first row that gives it, for the audit trail. */
  given: Map<ApprovedRow, Record<string, { before: string | null; after: string | null }>>;
}

/** One for everything the approved rows speak of. */
function gather<W extends Restating>(work: Work, to: StatedTable<W>): Gathered<W>[] {
  const all = new Map<string, Gathered<W>>();
  const book = work.approval.currency;
  for (const row of work.approval.rows)
    for (const any of row.writes) {
      const write = to.of(any);
      if (write === null) continue;
      const one: Gathered<W> = all.get(to.keyOf(write)) ?? {
        id: randomUUID(),
        figures: { ...write.replaces?.figures },
        write,
        currency: row.currency ?? book,
        given: new Map(),
      };
      all.set(to.keyOf(write), one);
      const before = write.replaces?.figures ?? {};
      const said = new Set([...one.given.values()].flatMap((g) => Object.keys(g)));
      const mine: Record<string, { before: string | null; after: string | null }> = {};
      for (const [field, after] of Object.entries(write.figures)) {
        if (one.figures !== null) one.figures[field] = after;
        if ((before[field] ?? null) !== after && !said.has(field))
          mine[field] = { before: before[field] ?? null, after };
      }
      const was = write.replaces?.currency ?? one.currency;
      if (was !== one.currency && one.given.size === 0)
        mine.currency = { before: was, after: one.currency };
      one.given.set(row, mine);
      if (to.isRow?.(row) === true) work.figures.set(row, one.id);
    }
  for (const one of all.values()) {
    const { figures } = one;
    if (figures !== null && ![...to.figures].some((field) => (figures[field] ?? null) !== null))
      one.figures = null;
  }
  return [...all.values()];
}

/** Writes every figure of one table that the approval gives, inside the system step. */
export async function writeRestated<W extends Restating>(
  work: Work,
  to: StatedTable<W>,
): Promise<void> {
  const { tx, principal, at, reason } = work.approval;
  const gathered = gather(work, to);
  const superseded = gathered.flatMap(({ write }) => write.replaces?.id ?? []);
  const changed = await updateEach(
    tx,
    (list) => sql`
      update ${to.table} s
         set status = 'record_status.superseded'
        from jsonb_to_recordset(${list}) as x(id uuid)
       where s.id = x.id and s.status = 'record_status.approved'
      returning s.id`,
    superseded.map((id) => ({ id })),
  );
  if (changed !== superseded.length) throw notWritten(to.called);

  const kept = gathered.flatMap((one) =>
    one.figures === null ? [] : [{ ...one, figures: one.figures }],
  );
  for (const batch of inChunks(kept))
    // The columns come from the table's own list above, so they are the table's.
    await tx.insert<PgTable>(to.table).values(
      batch.map(({ id, write, figures, currency, given }) => {
        const [first] = given.keys();
        return {
          ...figures,
          currency,
          ...to.columns(write),
          id,
          status: 'record_status.approved',
          approvedBy: principal.userId,
          approvedAt: at,
          approvalReason: reason,
          ...(first === undefined ? {} : work.lineage(first)),
        };
      }),
    );
  for (const { id, figures, write, given } of gathered)
    for (const [row, changes] of given)
      work.event(
        // What a form empties for good has nothing new: the event is on the one it ends.
        `${to.action}.${figures === null ? 'supersede' : 'create'}`,
        to.entity,
        figures === null ? (write.replaces?.id ?? id) : id,
        row,
        {
          ...to.about(write),
          ...changes,
          ...(write.replaces === null ? {} : { supersedes: write.replaces.id }),
        },
      );
}
