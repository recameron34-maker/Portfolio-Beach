import { sql } from 'drizzle-orm';
import type { SQL } from 'drizzle-orm';
import type { Tx } from '@pb/db';
import { FIRST_ON_RECORD } from '../book/model.js';
import { everyJoin } from '../join/closed.js';
import type { Joined } from '../join/closed.js';
import {
  asArray,
  askEach,
  defaultsOf,
  goingById,
  inTheBook,
  micros,
  named,
  withHistory,
  writtenAt,
  writtenElsewhere,
} from './catalog.js';
import { asOnRecord, changedOnTrail, changesByEvents } from './events.js';
import { goesBackByEntry, goesBackTo, ofRecord, standsSince } from './stack.js';
import type { Correction, GoesBack, Step, TakenBack } from './stack.js';
import {
  BOOKKEEPING,
  FILLED,
  OUT_TABLE_NAMES,
  keyOf,
  mayBeTakenOut,
  partsOfKey,
} from './tables.js';
import type { OutTableName, RowKey } from './tables.js';
import { boundSince } from './together.js';
import type { Standing } from './together.js';

/*
 * What a file wrote (decision 0041 D39), found by when it was written. Everything one approval
 * writes stands in one transaction and has its time to the microsecond: a new row in created_at, a
 * change in the history of its table, the file itself in its events on the audit trail. So nothing
 * is missed that the staged rows do not name: another name of a company, the task for whoever
 * locked the value before, the paper kept. It is read in the step of a correction
 * (common/correction-step.ts), which sees the records of every client and wall.
 */

/** A row as its table holds it, without what is empty. A figure in it is for a person's eyes only. */
export type Image = Readonly<Record<string, unknown>>;

export interface Row {
  key: RowKey;
  table: OutTableName;
  id: string;
  image: Image;
}
export interface AddedRow extends Row {
  /** When something else gave it another value since, if anything did. */
  changedSince: number | null;
  /** What the file said of it where it says something else today. */
  was: Image;
}
export interface ChangedRow extends Row {
  columns: ReadonlyMap<string, GoesBack>;
  /** Since when something that goes with a value of the file says another one, if anything does (together.ts). */
  boundSince: number | null;
}
/** A row an approval took out of a draft, as it was: the years of a plan are written again whole. */
export interface LostRow {
  table: OutTableName;
  id: string;
  /** The record it was a part of. */
  parent: RowKey;
  image: string;
}

export interface Written {
  /** When the file was taken in and approved: everything it wrote has one of these times. */
  times: readonly number[];
  added: ReadonlyMap<RowKey, AddedRow>;
  changed: ReadonlyMap<RowKey, ChangedRow>;
  lost: readonly LostRow[];
  /** Tables of other parts of the app in which something was written at one of these times. */
  elsewhere: readonly string[];
  /** Which file or form wrote at a time, of all of them. */
  fileAt: ReadonlyMap<number, string>;
  corrections: readonly Correction[];
  /** The joins in force: what one of them closed or left out counts as in the book (catalog.ts). */
  joins: readonly Joined[];
}

type Times = Pick<Written, 'times' | 'fileAt' | 'corrections' | 'joins'> & {
  /** The joins that were undone. */
  undone: readonly Joined[];
};

/** The times of a file, of what was taken back before and of the joins. */
async function timesOf(tx: Tx, fileId: string): Promise<Times> {
  const events = await tx.execute<{ file: string; at: string }>(sql`
    select distinct e.entity_id::text as file, ${micros('e.at')}::text as at from audit.event e
     where e.entity = 'stg.intake_file' and e.entity_id is not null
       and e.action in ('intake.import', 'intake.approve', 'intake.enter')`);
  const fileAt = new Map(events.rows.map(({ file, at }) => [Number(at), file]));
  const ofFile = (id: string): number[] =>
    [...fileAt].flatMap(([at, file]) => (file === id ? [at] : [])).sort((a, b) => a - b);
  const done = await tx.execute<{ file: string; at: string; kept: string[] | null }>(sql`
    select c.intake_file_id::text as file, ${micros('c.updated_at')}::text as at,
        c.result -> 'kept' as kept
      from core.book_correction c where c.state = 'Done' and c.kind = 'take_back'`);
  const joins = await everyJoin(tx);
  return {
    times: ofFile(fileId),
    fileAt,
    corrections: done.rows.map(({ file, at, kept }) => ({
      at: Number(at),
      of: new Set(ofFile(file)),
      kept: new Set(kept),
    })),
    joins: joins.filter(({ undoneAt }) => undoneAt === null),
    undone: joins.filter(({ undoneAt }) => undoneAt !== null),
  };
}

const timesList = (times: Iterable<number>): SQL =>
  sql`(select unnest(${asArray([...times].map(String))}::bigint[]))`;
const idList = (ids: Iterable<string>): SQL => sql`(select unnest(${asArray(ids)}::uuid[]))`;

/** What a document says is long, and no part of it is asked here. */
const imageOf = (alias: string): SQL =>
  sql`jsonb_strip_nulls(to_jsonb(${named(alias)}) - array['search_text', 'text_excerpt', 'classifier_evidence'])`;

export const idsOf = (joins: readonly Joined[]): string[] => joins.map(({ id }) => id);

/** Rows of one table that are in the book, by their ids. */
export async function rowsOf(
  tx: Tx,
  table: OutTableName,
  ids: readonly string[],
  joins: readonly Joined[] = [],
): Promise<Row[]> {
  if (ids.length === 0) return [];
  const found = await tx.execute<{ id: string; image: Image }>(sql`
    select t.id::text as id, ${imageOf('t')} as image from ${named(table)} t
     where t.id in ${idList(ids)} and ${inTheBook('t', idsOf(joins))}`);
  return found.rows.map(({ id, image }) => ({ key: keyOf(table, id), table, id, image }));
}

async function addedAt(tx: Tx, times: readonly number[], joins: readonly Joined[]): Promise<Row[]> {
  const each = OUT_TABLE_NAMES.map(
    (table) => sql`select ${table}::text as "table", t.id::text as id, ${imageOf('t')} as image
      from ${named(table)} t
     where ${inTheBook('t', idsOf(joins))} and ${micros(`t.${writtenAt(table)}`)} in ${timesList(times)}`,
  );
  const found = await askEach<{ table: OutTableName; id: string; image: Image }>(tx, each);
  return found.map(({ table, id, image }) => ({ key: keyOf(table, id), table, id, image }));
}

const CASE = 'mon.underwriting_case';
/** When a position or a commitment began, and how that is known: one fact in two columns (docs/03). */
export const BEGAN = {
  'core.investment': { day: 'entry_date', basis: 'entry_date_basis' },
  'core.commitment': { day: 'commitment_date', basis: 'date_basis' },
} as const satisfies Partial<Record<OutTableName, { day: string; basis: string }>>;
export const hasBegun = (table: string): table is keyof typeof BEGAN => table in BEGAN;

const list = (columns: readonly string[]): SQL =>
  sql.raw(columns.map((column) => `'${column}'`).join(', '));
const SAYS_NOTHING = list(BOOKKEEPING);
const FILLED_LATER = list(FILLED);
/**
 * What a person said since of a row `t` and of nothing else, by the column `e.key`: it leaves with
 * the row. A base case was confirmed, or withdrawn. A notice was reviewed, or somebody said
 * which payment is its own: that payment names the notice, and holds on to it from another file. A
 * payment names no notice any more, or one of the same file; any other counts on it. The first day
 * known of a position is said by nobody: it follows the figures there are (first-dates.ts).
 */
const saidOfItself = (table: OutTableName, times: readonly number[]): SQL => {
  if (hasBegun(table)) {
    const { day, basis } = BEGAN[table];
    return sql`e.key = ${day}::text and t.${named(basis)} = ${FIRST_ON_RECORD}::text`;
  }
  if (table === CASE)
    return sql`e.key in ('state', 'confirmed_by', 'confirmed_at', 'withdrawn_reason')
      and t.state in ('Confirmed', 'Withdrawn')`;
  if (table === 'mon.capital_notice')
    return sql`e.key in ('state', 'funded_by') and t.funded_at is null
      and t.state in ('Extracted', 'Reviewed', 'Reconciled')`;
  if (table === 'mon.cash_flow')
    return sql`e.key = 'source_notice_id' and (t.source_notice_id is null or exists (
      select 1 from mon.capital_notice n
       where n.id = t.source_notice_id and ${micros('n.created_at')} in ${timesList(times)}))`;
  return sql`false`;
};

interface Known {
  times: readonly number[];
  corrections: readonly Correction[];
  defaults: ReadonlyMap<string, string>;
}
const defaultOf = ({ defaults }: Known, table: string): string => defaults.get(table) ?? '{}';

/** The two records that people change and that keep no history: what was done to one is on the audit trail. */
const ON_THE_TRAIL: ReadonlySet<OutTableName> = new Set(['deal.opportunity', 'rel.contact']);

/** When a row that says something else today was changed last, and what the file said there. */
type Change = Pick<AddedRow, 'was'> & { at: number };

/** Of the rows a file added to a table that keeps a history, those that say something else today. */
async function changedSince(
  tx: Tx,
  table: OutTableName,
  ids: readonly string[],
  known: Known,
): Promise<Map<string, Change>> {
  const others = timesList([...known.times, ...known.corrections.map(({ at }) => at)]);
  const last = Math.max(...known.times);
  const found = await tx.execute<{ id: string; at: string; was: Image }>(sql`
    select t.id::text as id, coalesce((
        select max(${micros('h.at')}) from ${named(`${table}_history`)} h
         where h.row_id = t.id and ${micros('h.at')} not in ${others}), ${last})::text as at,
        differs.was
      from ${named(table)} t
      cross join lateral (
        select h.row_image from ${named(`${table}_history`)} h
         where h.row_id = t.id and ${micros('h.at')} in ${timesList(known.times)}
         order by h.history_id desc limit 1) as mine
      cross join lateral (
        select jsonb_object_agg(e.key, said.was) as was from jsonb_each(to_jsonb(t)) as e
          cross join lateral (
            select coalesce(mine.row_image -> e.key,
              ${defaultOf(known, table)}::jsonb -> e.key, 'null'::jsonb) as was) as said
         where e.key not in (${SAYS_NOTHING}, ${FILLED_LATER})
           and not (${saidOfItself(table, known.times)})
           and e.value is distinct from said.was) as differs
     where t.id in ${idList(ids)} and differs.was is not null`);
  return new Map(found.rows.map(({ id, at, was }) => [id, { at: Number(at), was }]));
}

/**
 * When somebody gave a row another value since, the joins aside: a join gives it the same record
 * under its other id, and takes that back when it is undone. Null when nobody did.
 */
export function changedBesides(
  columns: ReadonlyMap<string, readonly Step[]>,
  { times, corrections }: Pick<Known, 'times' | 'corrections'>,
  joinedAt: ReadonlySet<number>,
): number | null {
  const last = Math.max(...times);
  const putBack = new Set(corrections.map(({ at }) => at));
  const since = [...columns].flatMap(([column, steps]) => {
    const later = steps.filter(({ at }) => at > last && !joinedAt.has(at));
    if (FILLED.includes(column) || later[0]?.before === later.at(-1)?.after) return [];
    const by = later.flatMap(({ at }) => (putBack.has(at) ? [] : [at]));
    return by.length === 0 ? [last] : by;
  });
  return since.length === 0 ? null : Math.max(...since);
}

/**
 * The base cases that went out of force when a second person confirmed one of the file, each with
 * when: that is what the file did as well, though at a later time than it was written.
 */
async function outOfForce(tx: Tx, added: Iterable<Row>): Promise<ReadonlyMap<string, number>> {
  const cases = [...added].flatMap(({ table, id }) => (table === CASE ? [id] : []));
  if (cases.length === 0) return new Map();
  const found = await tx.execute<{ id: string; at: string }>(sql`
    select before.row_id::text as id, ${micros('before.at')}::text as at
      from mon.underwriting_case_history mine
      join mon.underwriting_case_history before
        on before.at = mine.at and before.row_id <> mine.row_id and before.op = 'UPDATE'
       and before.row_image ->> 'state' = 'Superseded'
       and before.row_image ->> 'investment_id' = mine.row_image ->> 'investment_id'
       and before.row_image ->> 'case_date' = mine.row_image ->> 'case_date'
     where mine.op = 'UPDATE' and mine.row_image ->> 'state' = 'Confirmed'
       and mine.row_id in ${idList(cases)}`);
  return new Map(found.rows.map(({ id, at }) => [id, Number(at)]));
}

/**
 * Every change of every column of the rows of one table that the file changed, and of those named
 * beside them, oldest first.
 */
async function stepsOf(
  tx: Tx,
  table: OutTableName,
  known: Known,
  beside: Iterable<string>,
): Promise<Map<string, Map<string, Step[]>>> {
  const history = named(`${table}_history`);
  const found = await tx.execute<{
    id: string;
    at: string;
    column: string;
    before: string;
    after: string;
  }>(sql`
    with images as (
      select h.row_id, h.history_id, ${micros('h.at')} as at, h.row_image,
          lag(h.row_image) over (partition by h.row_id order by h.history_id) as before
        from ${history} h
       where h.op <> 'DELETE' and (h.row_id in ${idList(beside)} or h.row_id in (
          select m.row_id from ${history} m
           where m.op = 'UPDATE' and ${micros('m.at')} in ${timesList(known.times)})))
    select i.row_id::text as id, i.at::text as at, e.key as "column",
        coalesce(i.before -> e.key, d.said -> e.key, 'null'::jsonb)::text as before,
        e.value::text as after
      from images i
      cross join (select ${defaultOf(known, table)}::jsonb as said) as d
      cross join lateral jsonb_each(i.row_image) as e
     where i.before is not null and e.key not in (${SAYS_NOTHING})
       and e.value is distinct from coalesce(i.before -> e.key, d.said -> e.key, 'null'::jsonb)
       and exists (
          select 1 from pg_attribute a
           where a.attrelid = ${table}::regclass and a.attname = e.key
             and a.attgenerated = '' and not a.attisdropped)
     order by i.history_id`);
  const out = new Map<string, Map<string, Step[]>>();
  for (const { id, at, column, before, after } of found.rows) {
    const columns = out.get(id) ?? new Map<string, Step[]>();
    columns.set(column, [...(columns.get(column) ?? []), { at: Number(at), before, after }]);
    out.set(id, columns);
  }
  return out;
}

/** The columns that keep one thing for each of several, by which each of them goes back. */
const BY_ENTRY: ReadonlySet<string> = new Set(['term_sources']);

/** What the changed columns of a record go back to; nothing is left of one that needs no change. */
export function outcomeOf(
  steps: ReadonlyMap<string, readonly Step[]>,
  { times, corrections }: { times: readonly number[]; corrections: readonly TakenBack[] },
): Map<string, GoesBack> {
  const mine = new Set(times);
  const out = new Map<string, GoesBack>();
  for (const [column, all] of steps) {
    const goes = (BY_ENTRY.has(column) ? goesBackByEntry : goesBackTo)(all, mine, corrections);
    if (goes.what !== 'nothing') out.set(column, goes);
  }
  return out;
}

/** The rows a file took out of a table that keeps a history, as each was. */
async function lostAt(tx: Tx, table: OutTableName, times: readonly number[]): Promise<LostRow[]> {
  if (table !== 'mon.underwriting_case_point') return [];
  const found = await tx.execute<{ id: string; parent: string; image: string }>(sql`
    select h.row_id::text as id, h.row_image ->> 'case_id' as parent, h.row_image::text as image
      from ${named(`${table}_history`)} h
     where h.op = 'DELETE' and ${micros('h.at')} in ${timesList(times)}
       and not exists (select 1 from ${named(table)} t where t.id = h.row_id)`);
  return found.rows.map(({ id, parent, image }) => ({
    table,
    id,
    parent: keyOf(CASE, parent),
    image,
  }));
}

/** The rows a file added, each with what it said where it says something else today, and since when. */
async function addedBy(
  tx: Tx,
  known: Known,
  { joins, undone }: Pick<Times, 'joins' | 'undone'>,
  histories: ReadonlySet<OutTableName>,
): Promise<Map<RowKey, AddedRow>> {
  const added = new Map<RowKey, AddedRow>();
  for (const row of await addedAt(tx, known.times, joins))
    added.set(row.key, { ...row, changedSince: null, was: {} });
  const all = [...joins, ...undone];
  const joinedAt = new Set(all.flatMap(({ at, undoneAt }) => [at, undoneAt ?? at]));
  const touched = new Set(all.flatMap((join) => [...join.touched]));
  for (const table of OUT_TABLE_NAMES) {
    const ids = [...added.values()].flatMap((row) => (row.table === table ? [row.id] : []));
    const keepsHistory = histories.has(table);
    if (ids.length === 0 || !(keepsHistory || ON_THE_TRAIL.has(table))) continue;
    const changes = keepsHistory
      ? await changedSince(tx, table, ids, known)
      : await changedOnTrail(tx, table, ids, { ...known, joins });
    const joined = [...changes.keys()].filter((id) => touched.has(keyOf(table, id)));
    const steps =
      keepsHistory && joined.length > 0 ? await stepsOf(tx, table, known, joined) : undefined;
    for (const [id, { at, was }] of changes) {
      const row = added.get(keyOf(table, id));
      const columns = joined.includes(id) ? steps?.get(id) : undefined;
      const since = columns === undefined ? at : changedBesides(columns, known, joinedAt);
      if (row !== undefined) added.set(row.key, { ...row, changedSince: since, was });
    }
  }
  return added;
}

/** Everything a file wrote and what became of it. Read in the step of a correction. */
export async function gather(tx: Tx, fileId: string): Promise<Written> {
  const { times, fileAt, corrections, joins, undone } = await timesOf(tx, fileId);
  if (times.length === 0)
    return {
      times,
      added: new Map(),
      changed: new Map(),
      lost: [],
      elsewhere: [],
      fileAt,
      corrections,
      joins,
    };
  const known: Known = { times, corrections, defaults: await defaultsOf(tx) };
  const histories = await withHistory(tx);
  const added = await addedBy(tx, known, { joins, undone }, histories);

  const changed = new Map<RowKey, ChangedRow>();
  const lost: LostRow[] = [];
  const steps = new Map<OutTableName, ReadonlyMap<string, ReadonlyMap<string, readonly Step[]>>>();
  const later = await outOfForce(tx, added.values());
  for (const table of histories) {
    steps.set(table, await stepsOf(tx, table, known, table === CASE ? later.keys() : []));
    lost.push(...(await lostAt(tx, table, times)));
  }
  const byEvents = await changesByEvents(tx, times);
  for (const [table, byId] of byEvents) steps.set(table, byId);
  // A join that was undone left nothing behind: what it changed, undoing it changed back.
  const leftNothing = new Set(undone.flatMap(({ at, undoneAt }) => [at, undoneAt ?? at]));
  for (const [table, byId] of steps) {
    const ids = [...byId.keys()].filter((id) => !added.has(keyOf(table, id)));
    const standing = new Map<string, Standing>();
    const rows = (await rowsOf(tx, table, ids, joins)).map((row) => {
      const at = table === CASE ? later.get(row.id) : undefined;
      const mine = at === undefined ? times : [...times, at];
      const said = new Map(
        [...(byId.get(row.id) ?? [])].map(([column, all]) => [
          column,
          all.filter((step) => !leftNothing.has(step.at)),
        ]),
      );
      const own = ofRecord(corrections, row.id);
      standing.set(row.id, (column) => standsSince(said.get(column) ?? [], own));
      const columns = outcomeOf(said, { times: mine, corrections: own });
      return { ...row, columns, boundSince: null };
    });
    for (const row of byEvents.has(table) ? await asOnRecord(tx, table, rows, joins) : rows) {
      const since = boundSince(table, row.columns, standing.get(row.id) ?? (() => null));
      if (row.columns.size > 0) changed.set(row.key, { ...row, boundSince: since });
    }
  }
  return {
    times,
    added,
    changed,
    lost,
    elsewhere: await writtenElsewhere(tx, times),
    fileAt,
    corrections,
    joins,
  };
}

/** The file or form that wrote at a time, or null for what a person did in the app. */
export const fileOf = ({ fileAt }: Pick<Written, 'fileAt'>, at: number): string | null =>
  fileAt.get(at) ?? null;

/** Which rows were written when; one that goes by no id is left out. */
export async function writtenWhen(
  tx: Tx,
  keys: readonly { table: string; id: string }[],
): Promise<Map<RowKey, number>> {
  const byTable = new Map<string, string[]>();
  for (const { table, id } of keys) byTable.set(table, [...(byTable.get(table) ?? []), id]);
  const known = await goingById(tx, byTable.keys());
  const out = new Map<RowKey, number>();
  for (const [table, ids] of byTable) {
    if (!known.has(table)) continue;
    const column = mayBeTakenOut(table) ? writtenAt(table) : 'created_at';
    const found = await tx.execute<{ id: string; at: string }>(sql`
      select t.id::text as id, ${micros(`t.${column}`)}::text as at from ${named(table)} t
       where t.id in ${idList(ids)}`);
    for (const { id, at } of found.rows) out.set(keyOf(table, id), Number(at));
  }
  return out;
}

/**
 * Since when a row says what it says today in all of some of its columns, for rows of these tables:
 * since a file or a join gave it the last of them, or since it was written.
 */
export async function sayingSince(
  tx: Tx,
  { times, fileAt, corrections, joins }: Written,
  keys: Iterable<RowKey>,
): Promise<(key: RowKey, columns: readonly string[]) => number> {
  const asked = [...new Set(keys)].map(partsOfKey);
  const when = await writtenWhen(tx, asked);
  const known: Known = { times, corrections, defaults: await defaultsOf(tx) };
  const giving = new Set([...fileAt.keys(), ...joins.map(({ at }) => at)]);
  const steps = new Map<RowKey, ReadonlyMap<string, readonly Step[]>>();
  for (const table of await withHistory(tx)) {
    const ids = asked.flatMap((row) => (row.table === table ? [row.id] : []));
    if (ids.length === 0) continue;
    for (const [id, own] of await stepsOf(tx, table, known, ids)) steps.set(keyOf(table, id), own);
  }
  return (key, columns) => {
    const own = ofRecord(corrections, partsOfKey(key).id);
    const given = columns.flatMap((column) => {
      const at = standsSince(steps.get(key)?.get(column) ?? [], own);
      return at !== null && giving.has(at) ? [at] : [];
    });
    return Math.max(when.get(key) ?? 0, ...given);
  };
}
