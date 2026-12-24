import { sql } from 'drizzle-orm';
import { canonicalJson } from '@pb/contracts';
import type { DoubleKind } from '@pb/contracts';
import type { Tx } from '@pb/db';
import { contentHashOf } from '../intake/stage.js';
import { named, namingOf } from '../take-back/catalog.js';
import type { Naming } from '../take-back/catalog.js';
import { keyOf, partsOfKey } from '../take-back/tables.js';
import type { RowKey } from '../take-back/tables.js';
import { linksIn, moved as movedShape, place, touchedBy } from './moved.js';
import type { Moved } from './moved.js';
import { isBefore, takenBy } from './plan.js';
import type { Moving } from './plan.js';
import { idList, leftOutOf, listOf, said, sidesOf, textOf, wallsOf } from './read.js';
import type { Side } from './read.js';
import { FIELDS, NAMES_IN, NEVER_EMPTY, RECORD_TABLE, linkName, linksOf } from './tables.js';

/*
 * What undoing a join would do (decision 0041 D39): each row it moved that still names the record
 * that stayed goes back to the one that was closed, what it took out of the book comes back, the
 * names it added leave, and a value it filled in goes back unless somebody gave another one since.
 * It is possible as long as nothing new names the record that stayed: of a row that came later
 * nobody can say which of the two it is about.
 */

export interface PartStop {
  because: 'walls' | 'name' | 'both' | 'newer' | 'joined' | 'crosses';
  /** The rows that say so. */
  rows: readonly { table: string; id: string }[];
}

export interface PartPlan {
  kind: DoubleKind;
  joinId: string;
  stays: Side;
  leaves: Side;
  moved: Moved;
  back: readonly Moving[];
  /** What the join took out of the book. */
  doubled: readonly { table: string; id: string }[];
  /** The other names it added that are still there. */
  names: readonly { table: string; id: string; alias: string }[];
  /** The columns that go back, each to the text of its JSON, or to nothing. */
  returns: ReadonlyMap<string, string | null>;
  /** The fields it filled in that were given another value since. */
  changedSince: readonly string[];
  /** The other addresses the person keeps; null when there is nothing to change. */
  addresses: readonly string[] | null;
  naming: ReadonlyMap<string, readonly Naming[]>;
  stops: readonly PartStop[];
  digest: string;
}

export interface JoinDone {
  id: string;
  kind: DoubleKind;
  staysId: string;
  leavesId: string;
  moved: unknown;
}

/** The other joins in force that were made later, each with what it did. */
async function joinedLater(
  tx: Tx,
  { id }: JoinDone,
): Promise<{ staysId: string; leavesKey: RowKey; moved: Moved }[]> {
  const found = await tx.execute<{
    kind: DoubleKind;
    staysId: string;
    leavesId: string;
    moved: unknown;
  }>(sql`
    select c.record_kind as kind, c.stays_id::text as "staysId", c.leaves_id::text as "leavesId", c.moved
      from core.book_correction c join core.book_correction mine on mine.id = ${id}::uuid
     where c.kind = 'join' and c.state = 'Done' and c.id <> mine.id and c.updated_at >= mine.updated_at
       and not exists (select 1 from core.book_correction u where u.undoes = c.id and u.state = 'Done')`);
  return found.rows.map((row) => ({
    staysId: row.staysId,
    leavesKey: keyOf(RECORD_TABLE[row.kind], row.leavesId),
    moved: movedShape.parse(row.moved),
  }));
}

/** Noted or said about the one that stayed since they were joined: it stays there, and takes no figure along. */
const MADE_ALONG = new Set([
  'ops.task',
  'ops.comment',
  'ops.schedule_entry',
  'ops.data_exception',
  'doc.expected_document',
  'doc.expected_reminder',
]);

/**
 * What the join filled in goes back; another value since is somebody's word, and stays. What was
 * chosen as one goes back as one: a size does not stay behind in another currency. Two days are each
 * a value by itself.
 */
function goesBack(
  kind: DoubleKind,
  { took }: Moved,
  stays: Side,
  leaves: Side,
): { returns: Map<string, string | null>; kept: string[] } {
  const returns = new Map<string, string | null>();
  const kept: string[] = [];
  const isAsFilled = (c: string): boolean => stays.values.get(c) === leaves.values.get(c);
  for (const { fields, inOrder } of FIELDS[kind]) {
    const taken = Object.entries(fields).filter(([, columns]) => columns.some((c) => c in took));
    const rest = Object.entries(fields).flatMap(([field, columns]) =>
      NEVER_EMPTY.has(field) ? columns : [],
    );
    for (const mine of inOrder === undefined ? [taken] : taken.map((one) => [one])) {
      if (mine.length === 0) continue;
      if ([...mine.flatMap(([, columns]) => columns), ...rest].every(isAsFilled))
        for (const c of mine.flatMap(([, columns]) => columns)) returns.set(c, took[c] ?? null);
      else kept.push(...mine.map(([field]) => field));
    }
  }
  return { returns, kept };
}

export async function planPart(tx: Tx, join: JoinDone): Promise<PartPlan> {
  const { kind, staysId, leavesId } = join;
  const moved = movedShape.parse(join.moved);
  const sides = await sidesOf(tx, kind, [staysId, leavesId]);
  const [stays, leaves] = [sides.get(staysId), sides.get(leavesId)];
  if (stays === undefined || leaves === undefined) throw new Error('a joined record is not there');

  const stops: PartStop[] = [];
  // A later join that touched what this one moved is undone before it.
  const later = await joinedLater(tx, join);
  const mine = new Set([...touchedBy(moved), keyOf(RECORD_TABLE[kind], leavesId)]);
  if (
    stays.values.has('taken_out_by') ||
    later.some(
      (one) => mine.has(one.leavesKey) || touchedBy(one.moved).some((key) => mine.has(key)),
    )
  )
    stops.push({ because: 'joined', rows: [] });
  const walls = await wallsOf(tx, kind, [staysId, leavesId]);
  // A company that closed is held by nobody, so nothing is known of its wall but that of the other.
  if (kind === 'sponsor' && walls.get(staysId) !== walls.get(leavesId))
    stops.push({ because: 'walls', rows: [] });
  if ((await takenBy(tx, kind, leaves.name, [staysId, leavesId])).length > 0)
    stops.push({ because: 'name', rows: [] });

  const isMoved = new Set(linksOf(kind).map(linkName));
  const naming = (await namingOf(tx, [staysId])).filter(({ inside }) => !inside);
  const inBook = new Set(naming.map(({ key }) => key));
  const everyRow = [...naming, ...(await leftOutOf(tx, kind, staysId))];
  const now = new Map(
    everyRow.map(({ key, table, column }) => [place({ table, column }, partsOfKey(key).id), key]),
  );
  const back = linksIn(moved.links).flatMap(([link, of]) =>
    of.flatMap((id): Moving[] => {
      const key = now.get(place(link, id));
      return key === undefined || !isMoved.has(linkName(link))
        ? []
        : [{ link, id, isOut: !inBook.has(key) }];
    }),
  );
  // What named it before the join, what the join gave it, and what a later join into it did.
  const known = new Set([
    ...linksIn(moved.before).flatMap(([link, of]) => of.map((id) => place(link, id))),
    ...[moved, ...later.flatMap((one) => (one.staysId === staysId ? [one.moved] : []))].flatMap(
      ({ links, names: named }) => [
        ...linksIn(links).flatMap(([link, of]) => of.map((id) => place(link, id))),
        ...Object.entries(named).flatMap(([table, of]) => of.map((id) => keyOf(table, id))),
      ],
    ),
  ]);
  const added = new Set(Object.values(moved.names).flat());
  const newer = naming.filter(
    ({ key, table, column }) =>
      !known.has(place({ table, column }, partsOfKey(key).id)) &&
      !known.has(key) &&
      !MADE_ALONG.has(table),
  );
  if (newer.length > 0)
    stops.push({
      because: 'newer',
      rows: newer.map(({ key }) => partsOfKey(key)),
    });

  const kept = NAMES_IN[kind];
  const names =
    kept === null || added.size === 0
      ? []
      : (
          await tx.execute<{ id: string; alias: string }>(sql`
            select a.id::text as id, a.alias from ${named(kept.table)} a
             where a.id in ${idList(added)} and a.taken_out_by is null order by a.alias`)
        ).rows.map((row) => ({ table: kept.table, ...row }));
  const { returns, kept: changedSince } = goesBack(kind, moved, stays, leaves);
  const after = (column: string): string | null =>
    returns.has(column) ? textOf(returns.get(column) ?? undefined) : said(stays, column);
  for (const { inOrder: [first, second] = ['', ''] } of FIELDS[kind])
    if (isBefore(after(second), after(first))) stops.push({ because: 'crosses', rows: [] });
  const others = listOf(stays, 'other_emails');
  const gave = new Set([said(leaves, 'email'), ...listOf(leaves, 'other_emails')]);
  // The one that stays goes by now what the other comes back with: its name, or a person's address.
  const [here, there] = [stays, leaves].map((side) => said(side, 'canonical_name') ?? side.name);
  if (kind === 'contact' ? gave.has(said(stays, 'email')) : here === there)
    stops.push({ because: 'both', rows: [] });
  const addresses = others.filter((one, i) => i < moved.addresses || !gave.has(one));
  // Whatever else stands in the way may be what the later join did: that is undone first, by itself.
  const inTheWay = stops.filter(({ because }) => because === 'joined');
  const plan = {
    kind,
    joinId: join.id,
    stays,
    leaves,
    moved,
    back,
    doubled: Object.entries(moved.doubled).flatMap(([table, of]) =>
      of.map((id) => ({ table, id })),
    ),
    names,
    returns,
    changedSince,
    addresses: addresses.length === others.length ? null : addresses,
    naming: new Map([[staysId, naming]]),
    stops: inTheWay.length > 0 ? inTheWay : stops,
  };
  return {
    ...plan,
    digest: contentHashOf(
      canonicalJson({
        joinId: join.id,
        back: plan.back.map(({ link, id }) => place(link, id)).sort(),
        doubled: plan.doubled.map(({ table, id }) => keyOf(table, id)).sort(),
        names: names.map(({ id }) => id),
        returns: [...returns].map(([column, to]) => [column, to]),
        addresses: plan.addresses?.length ?? null,
        stops: plan.stops.map(({ because, rows }) => [
          because,
          ...rows.map(({ table, id }) => keyOf(table, id)).sort(),
        ]),
      }),
    ),
  };
}
