import { sql } from 'drizzle-orm';
import type { SQL } from 'drizzle-orm';
import type { DoubleKind } from '@pb/contracts';
import { asSystemActor } from '@pb/db';
import type { Tx } from '@pb/db';
import { asArray, micros } from '../take-back/catalog.js';
import { keyOf } from '../take-back/tables.js';
import type { RowKey } from '../take-back/tables.js';
import { moved as movedShape, touchedBy } from './moved.js';
import type { Moved } from './moved.js';
import { RECORD_TABLE } from './tables.js';

/*
 * What became of a record that a join closed (decision 0041 D39): old files, forms and links still
 * name it, and so does the audit trail. Whoever follows one of them is led to the record that
 * stays. Read as the system: an id it gives is asked for like any other, as the person may read it.
 */

/** The joins in force, each as the record it closed and the one it was joined with. */
const JOINS = sql.raw(`joins as not materialized (
  select c.leaves_id as closed, c.stays_id as stays from core.book_correction c
   where c.kind = 'join' and c.state = 'Done' and not exists (
     select 1 from core.book_correction u where u.undoes = c.id and u.state = 'Done'))`);

const pairsOf = (tx: Tx, walk: SQL): Promise<readonly { asked: string; found: string }[]> =>
  asSystemActor(
    tx,
    async (stx) =>
      (await stx.execute<{ asked: string; found: string }>(sql`with recursive ${JOINS}, ${walk}`))
        .rows,
  );

/**
 * The record that stands for each of these now. One that is still in the book, or left it another
 * way, is not in the answer; one that was joined with a record that was joined later leads to the last.
 */
export async function standsNowFor(
  tx: Tx,
  ids: Iterable<string>,
): Promise<ReadonlyMap<string, string>> {
  const asked = [...new Set(ids)];
  if (asked.length === 0) return new Map();
  const pairs = await pairsOf(
    tx,
    sql`led (asked, found, far) as (
        select j.closed, j.stays, 1 from joins j where j.closed = any(${asArray(asked)}::uuid[])
        union all select l.asked, j.stays, l.far + 1 from led l join joins j on j.closed = l.found)
      select distinct on (asked) asked::text as asked, found::text as found from led order by asked, far desc`,
  );
  return new Map(pairs.map(({ asked: id, found }) => [id, found]));
}

/** The records that were closed for each of these, also the ones that were closed for one of those before. */
export async function closedFor(
  tx: Tx,
  ids: Iterable<string>,
): Promise<ReadonlyMap<string, readonly string[]>> {
  const asked = [...new Set(ids)];
  const out = new Map<string, string[]>();
  if (asked.length === 0) return out;
  const pairs = await pairsOf(
    tx,
    sql`led (asked, found) as (
        select j.stays, j.closed from joins j where j.stays = any(${asArray(asked)}::uuid[])
        union all select l.asked, j.closed from led l join joins j on j.stays = l.found)
      select asked::text as asked, found::text as found from led`,
  );
  for (const { asked: id, found } of pairs) out.set(id, [...(out.get(id) ?? []), found]);
  return out;
}

/** A join that was carried out, as the taking back of a file has to know it (take-back/gather.ts). */
export interface Joined {
  id: string;
  /** Everything it wrote has this one time, and what undid it the other. */
  at: number;
  undoneAt: number | null;
  stays: RowKey;
  leaves: RowKey;
  moved: Moved;
  /** The two records and every row it gave the other one, left out, added or closed. */
  touched: ReadonlySet<RowKey>;
}

/** Every join that was carried out, also those that were undone. Read in the step of a correction. */
export async function everyJoin(tx: Tx): Promise<Joined[]> {
  const found = await tx.execute<{
    id: string;
    kind: DoubleKind;
    at: string;
    undone: string | null;
    stays: string;
    leaves: string;
    moved: unknown;
  }>(sql`
    select c.id::text as id, c.record_kind as kind, ${micros('c.updated_at')}::text as at,
        (select ${micros('u.updated_at')}::text from core.book_correction u
          where u.undoes = c.id and u.state = 'Done') as undone,
        c.stays_id::text as stays, c.leaves_id::text as leaves, c.moved
      from core.book_correction c where c.kind = 'join' and c.state = 'Done'`);
  return found.rows.map(
    ({ id, kind, at, undone, stays: staysId, leaves: leavesId, moved: did }) => {
      const [stays, leaves] = [staysId, leavesId].map((of) => keyOf(RECORD_TABLE[kind], of));
      if (stays === undefined || leaves === undefined) throw new Error('a join has two records');
      const moved = movedShape.parse(did);
      return {
        id,
        at: Number(at),
        undoneAt: undone === null ? null : Number(undone),
        stays,
        leaves,
        moved,
        touched: new Set([
          stays,
          leaves,
          ...touchedBy(moved),
          ...Object.values(moved.standIn?.closed ?? {}).flatMap((of) =>
            of.map((position) => keyOf('core.investment', position)),
          ),
        ]),
      };
    },
  );
}
