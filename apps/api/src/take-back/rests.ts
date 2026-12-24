import { sql } from 'drizzle-orm';
import { registeredStatistic } from '@pb/contracts';
import type { StatisticPosition } from '@pb/contracts';
import type { Tx } from '@pb/db';
import type { Joined } from '../join/closed.js';
import { asArray, named as identifier, micros, namingOf, withHistory } from './catalog.js';
import type { Naming } from './catalog.js';
import { UNTOLD } from './events.js';
import { idsOf, rowsOf, writtenWhen } from './gather.js';
import type { ChangedRow, Row, Written } from './gather.js';
import { keyOf, mayBeTakenOut, partsOfKey } from './tables.js';
import type { RowKey } from './tables.js';

/*
 * What later work rests on what a file wrote (decision 0041 D39): anything on record that names a
 * record of it, a record of it that was changed since, a row of another file or form that is about
 * one, a value the team prepared in the app from a figure of it, and a report made from it. It is
 * looked for in every table there is, under the step of a correction, and each thing found keeps
 * the row it rests on. What a person is told of it is held against what they may read (view.ts).
 */

/** One thing that rests on a row the file wrote. */
export interface Rest {
  /** The row of the file. */
  on: RowKey;
  /** What it is, by its table and id. */
  table: string;
  id: string;
  /** The file or form that wrote it, or null for work done in the app. */
  fileId: string | null;
}

export const PAPER_PAIR = 'doc.paper_pair';

export interface Resting {
  rests: readonly Rest[];
  /** Rows the app made about a record of the file, for nobody: they leave with it. */
  along: ReadonlyMap<RowKey, Row>;
  /** The papers of the file that something else on record names: they stay among the documents. */
  papersNamed: ReadonlySet<RowKey>;
  /** Papers that were expected and that one of the file answered: they are expected again. */
  expectedAgain: ReadonlyMap<string, RowKey>;
  /** Rows of the file that were joined with each other: while one of them stays, all of them do. */
  together: ReadonlyMap<RowKey, readonly RowKey[]>;
}

/**
 * Made by the app about a record, and nobody's word: a report that is expected of it, a suggested
 * value nobody has decided on, and what is open about its data. What a person said or planned about
 * it (a task, a comment, an entry of the schedule, that its manager was reminded) and how a paper
 * stands with another one say nothing once the record is gone, and nobody could read them then.
 */
const ALONG: ReadonlySet<string> = new Set([
  'doc.expected_document',
  'doc.expected_reminder',
  PAPER_PAIR,
  'ops.comment',
  'ops.data_exception',
  'ops.schedule_entry',
  'ops.task',
]);
const madeAlong = ({ table, image }: Row): boolean =>
  ALONG.has(table) ||
  (table === 'mon.valuation_suggestion' &&
    (image.state === 'Open' || image.state === 'Superseded'));

const textOf = (row: Row, column: string): string | null => {
  const value = row.image[column];
  return typeof value === 'string' ? value : null;
};

const PAPER = 'doc.document';
/** By this a payment names the notice it paid. */
const PAYS = 'source_notice_id';

/**
 * Whether a document on file names a record only because this file filed it there, or because it is
 * a copy of one that was: then it lets go of the record with it (write.ts). One that a person filed
 * under it since holds on to it.
 */
function letsGo(row: Row, column: string, { added, changed }: Written): boolean {
  if (row.table !== PAPER || column === 'duplicate_of_id') return false;
  const original = textOf(row, 'duplicate_of_id');
  const paper = original === null ? row.key : keyOf(PAPER, original);
  return (
    added.has(paper) ||
    (changed.has(paper) && changed.get(paper)?.columns.get(column)?.what !== 'keeps')
  );
}

/** The table of what a join is: what rests on a row because of one names it. */
export const CORRECTION = 'core.book_correction';
const byJoin = (on: RowKey, id: string): Rest => ({ on, table: CORRECTION, id, fileId: null });

/**
 * The joins of two records that the file added itself, as long as no other join holds on to one of
 * them: they leave with it, joined as they are. One for which a company was written that stands for
 * a fund is not among them: that company is nobody's but the join's.
 */
function ownJoins({ added, joins }: Written): ReadonlySet<Joined> {
  const own = new Set(
    joins.filter(
      ({ stays, leaves, moved }) =>
        added.has(stays) && added.has(leaves) && moved.standIn?.isNew !== true,
    ),
  );
  for (let before = -1; before !== own.size;) {
    before = own.size;
    const held = new Set(joins.flatMap((join) => (own.has(join) ? [] : [join.stays, join.leaves])));
    for (const join of own) if (held.has(join.stays) || held.has(join.leaves)) own.delete(join);
  }
  return own;
}

/** The rows of the file that each of these joins is made of: the two records and what it left out. */
function madeOf(joins: Iterable<Joined>, { added }: Written): Map<RowKey, RowKey[]> {
  const out = new Map<RowKey, RowKey[]>();
  for (const { id, stays, touched } of joins) {
    const all = [...touched].filter(
      (key) => key === stays || added.get(key)?.image.taken_out_by === id,
    );
    for (const key of all) out.set(key, [...(out.get(key) ?? []), ...all]);
  }
  return out;
}

const idIn = (json: string): string => (json.startsWith('"') ? json.slice(1, -1) : '');

/**
 * What a join holds on to of a file: a record of the file that it gave another one's rows, the
 * record it closed and the rows it left out, and a value on file that it gave another record since,
 * or that would go back to one it closed. Undone, each of them is what it was, and then it can be
 * taken back. Any other value the file gave a record on file goes back, joined or not.
 */
function heldByJoins({ added, changed, joins }: Written, own: ReadonlySet<Joined>): Rest[] {
  const records = joins.flatMap((join) =>
    own.has(join)
      ? []
      : [...join.touched].flatMap((key) => {
          const row = added.get(key) ?? changed.get(key);
          const isHeld =
            (key === join.stays && added.has(key)) || row?.image.taken_out_by === join.id;
          return isHeld ? [byJoin(key, join.id)] : [];
        }),
  );
  const values = [...changed.values()].flatMap(({ key, table, id, columns }) =>
    [...columns].flatMap(([column, goes]) => {
      const join = joins.find(({ at, leaves, moved }) => {
        if (goes.what === 'back') return partsOfKey(leaves).id === idIn(goes.to);
        if (goes.what !== 'keeps') return false;
        const gave = moved.links[`${table}.${column}`] ?? [];
        return goes.since === at || (goes.since === UNTOLD && gave.includes(id));
      });
      return join === undefined ? [] : [byJoin(key, join.id)];
    }),
  );
  return [...records, ...values];
}

interface NamedBy extends Pick<Resting, 'papersNamed' | 'expectedAgain'> {
  hard: Naming[];
  along: Map<RowKey, Row>;
  /** Of the rows that name one, those that a join left out of the book. */
  outBy: ReadonlyMap<RowKey, string>;
}

/** The rows on record that name a record of the file, and those the app made along with one. */
async function named(tx: Tx, written: Written, own: ReadonlySet<Joined>): Promise<NamedBy> {
  const { added, changed, joins } = written;
  const along = new Map<RowKey, Row>();
  const outBy = new Map<RowKey, string>();
  const expectedAgain = new Map<string, RowKey>();
  const hard: Naming[] = [];
  // The names a join added to a record of the file are the ones the file gave the other.
  const kept = new Set(
    [...own].flatMap(({ moved }) =>
      Object.entries(moved.names).flatMap(([table, ids]) => ids.map((id) => keyOf(table, id))),
    ),
  );
  let asked = [...added.values()].map(({ id }) => id);
  while (asked.length > 0) {
    const others = (await namingOf(tx, asked, idsOf(joins))).filter(({ key, column, names }) => {
      if (added.has(key) || along.has(key)) return false;
      if (column === 'received_document_id') {
        expectedAgain.set(partsOfKey(key).id, keyOf(PAPER, names));
        return false;
      }
      // A record on file that names one the file added goes back to what it named before.
      return changed.get(key)?.columns.get(column)?.what !== 'back';
    });
    const byTable = new Map<string, Set<string>>();
    for (const { key, table } of others)
      byTable.set(table, (byTable.get(table) ?? new Set()).add(partsOfKey(key).id));
    const found = new Map<RowKey, Row>();
    for (const [table, ids] of byTable)
      if (mayBeTakenOut(table))
        for (const row of await rowsOf(tx, table, [...ids], joins)) found.set(row.key, row);
    for (const [key, { image }] of found)
      if (typeof image.taken_out_by === 'string') outBy.set(key, image.taken_out_by);
    // A reminder is about a fund or a position: whoever it was sent to only received it.
    const about = new Set(
      others.flatMap(({ key, table, column }) =>
        table === 'doc.expected_reminder' && column === 'contact_id' ? [] : [key],
      ),
    );
    const next = [...found.values()].filter(
      (row) => !outBy.has(row.key) && ((madeAlong(row) && about.has(row.key)) || kept.has(row.key)),
    );
    for (const row of next) along.set(row.key, row);
    hard.push(
      ...others.filter(({ key, column }) => {
        const row = found.get(key);
        return !along.has(key) && (row === undefined || !letsGo(row, column, written));
      }),
    );
    asked = next.map(({ id }) => id);
  }
  // A paper is where a figure was read, and no figure itself: it is kept for what names it, and
  // keeps nothing else (plan.ts).
  const papersNamed = new Set<RowKey>();
  const others = hard.filter(({ names }) => {
    const paper = keyOf(PAPER, names);
    if (added.has(paper)) papersNamed.add(paper);
    return !added.has(paper);
  });
  return { hard: others, along, outBy, papersNamed, expectedAgain };
}

/** The records that were closed for each one, also those that were closed for one of them before. */
function closedInto(joins: readonly Joined[]): ReadonlyMap<string, readonly string[]> {
  const pairs = joins.map(
    ({ stays, leaves }) => [partsOfKey(leaves).id, partsOfKey(stays).id] as const,
  );
  const standsFor = new Map(pairs);
  const out = new Map<string, string[]>();
  for (const [closed] of pairs)
    for (let at = standsFor.get(closed); at !== undefined; at = standsFor.get(at))
      out.set(at, [...(out.get(at) ?? []), closed]);
  return out;
}

/**
 * When a row came to name a record of the file: the day it was written, or the day its column was
 * given that value for one that was there before the record was and for a payment, which may be named
 * for a notice on the page of that. It named one that was joined with the record from the day it
 * named that one.
 */
async function namedWhen(
  tx: Tx,
  hard: readonly Naming[],
  written: Written,
): Promise<(naming: Naming) => number> {
  const when = await writtenWhen(
    tx,
    hard.map(({ key }) => partsOfKey(key)),
  );
  const first = Math.min(...written.times);
  const histories: ReadonlySet<string> = await withHistory(tx);
  const closed = closedInto(written.joins);
  const byColumn = new Map<string, Naming[]>();
  /** By the row, its column and the record it names; nothing where its history does not say. */
  const later = new Map<string, number>();
  for (const naming of hard) {
    const { key, table, column, names } = naming;
    if (!histories.has(table)) continue;
    if ((when.get(key) ?? 0) >= first && column !== PAYS) continue;
    const at = `${table}|${column}`;
    byColumn.set(at, [...(byColumn.get(at) ?? []), naming]);
    later.set(`${key}|${column}|${names}`, 0);
  }
  for (const [at, all] of byColumn) {
    const [table = '', column = ''] = at.split('|');
    const asked = all.map(({ key, names }) => ({
      id: partsOfKey(key).id,
      record: names,
      any_of: [names, ...(closed.get(names) ?? [])],
    }));
    const found = await tx.execute<{ id: string; record: string; at: string }>(sql`
      select x.id::text as id, x.record, min(${micros('h.at')})::text as at
        from jsonb_to_recordset(${JSON.stringify(asked)}::jsonb)
          as x (id uuid, record text, any_of text[])
        join ${identifier(`${table}_history`)} h on h.row_id = x.id
       where ${micros('h.at')} > ${first} and exists (
          select 1 from unnest(x.any_of) as n (id)
           where position(n.id in h.row_image ->> ${column}) > 0)
       group by x.id, x.record`);
    for (const { id, record, at: since } of found.rows)
      later.set(`${keyOf(table, id)}|${column}|${record}`, Number(since));
  }
  return ({ key, column, names }) => later.get(`${key}|${column}|${names}`) ?? when.get(key) ?? 0;
}

/** What a row of the file is about, as reports and later values name it: a position on a day. */
interface About {
  positionId: string;
  day: string | null;
}
const DAY = ['period_end', 'as_of', 'flow_date', 'due_date'] as const;

/** The position each figure of the file is of, over the commitment that carries it where it names one. */
async function positionsOf(tx: Tx, rows: readonly Row[]): Promise<Map<RowKey, About>> {
  const commitments = [...new Set(rows.flatMap((row) => textOf(row, 'commitment_id') ?? []))];
  const carried = await rowsOf(tx, 'core.commitment', commitments);
  const positionOf = new Map(carried.map((row) => [row.id, textOf(row, 'position_id')]));
  const out = new Map<RowKey, About>();
  for (const row of rows) {
    const positionId =
      row.table === 'core.investment'
        ? row.id
        : (textOf(row, 'investment_id') ??
          textOf(row, 'position_id') ??
          positionOf.get(textOf(row, 'commitment_id') ?? '') ??
          null);
    if (positionId === null) continue;
    const day = DAY.flatMap((column) => textOf(row, column) ?? [])[0] ?? null;
    out.set(row.key, { positionId, day });
  }
  return out;
}

/** The figures a value of a position is prepared from in the app: those of the same day. */
const FIGURES: ReadonlySet<string> = new Set([
  'mon.quarterly_performance',
  'mon.position_statement',
  'mon.valuation',
]);

/**
 * Values the team made in the app for a position and a day after the file gave a figure of it. One
 * that a file states says so by its own row, and is that file's.
 */
async function preparedValues(
  tx: Tx,
  about: ReadonlyMap<RowKey, About>,
  written: Written,
): Promise<Rest[]> {
  const figures = [...about].flatMap(([key, { positionId, day }]) =>
    FIGURES.has(partsOfKey(key).table) && day !== null
      ? [{ key, slot: `${positionId}|${day}` }]
      : [],
  );
  if (figures.length === 0) return [];
  const slots = new Set(figures.map(({ slot }) => slot));
  const found = await tx.execute<{ id: string; slot: string }>(sql`
    select v.id::text as id, v.investment_id || '|' || v.period_end as slot from mon.valuation v
     where v.taken_out_by is null
       and v.investment_id || '|' || v.period_end = any(${asArray(slots)}::text[])`);
  const values = found.rows.map(({ id }) => ({ table: 'mon.valuation', id }));
  const when = await writtenWhen(tx, values);
  const first = Math.min(...written.times);
  return found.rows.flatMap(({ id, slot }): Rest[] => {
    const at = when.get(keyOf('mon.valuation', id)) ?? 0;
    if (at < first || written.fileAt.has(at)) return [];
    return figures
      .filter((figure) => figure.slot === slot)
      .map(({ key: on }) => ({ on, table: 'mon.valuation', id, fileId: null }));
  });
}

/** A package is made as often as it takes: what it says is of the day it was generated last. */
const PACKAGES_MADE = sql`made as (
  select e.entity_id as id, max(e.at) as at from audit.event e
   where e.action in ('report_package.generate', 'report_package.regenerate')
   group by e.entity_id)`;

/**
 * Client packages and weekly reports made after the file came in, with a position it is about, and
 * the packages of a client whose commitment to a vehicle the file gave: what they show follows it.
 */
async function reports(
  tx: Tx,
  about: ReadonlyMap<RowKey, About>,
  written: Written,
): Promise<Rest[]> {
  const shares = [...written.added.values(), ...written.changed.values()].filter(
    ({ table }) => table === 'core.lp_commitment',
  );
  if (about.size + shares.length === 0) return [];
  const positions = asArray(new Set([...about.values()].map(({ positionId }) => positionId)));
  const first = Math.min(...written.times);
  // A report names a position by the number it had on that day, so each it ever had is asked for.
  const numbers = await tx.execute<{ id: string; number: string }>(sql`
    with asked as materialized (select unnest(${positions}::uuid[]) as id)
    select i.id::text as id, i.investment_number as number from core.investment i
     where i.id in (select id from asked)
    union
    select h.row_id::text, h.row_image ->> 'investment_number' from core.investment_history h
     where h.row_id in (select id from asked) and h.row_image ->> 'investment_number' is not null`);
  const found = await tx.execute<{
    table: string;
    id: string;
    client: string | null;
    refs: unknown;
  }>(sql`
    with ${PACKAGES_MADE},
    reports as (
      select 'rpt.package' as "table", p.id, p.client_id, p.content
        from rpt.package p join made on made.id = p.id
       where p.content is not null and ${micros('made.at')} > ${first}
      union all
      select 'rpt.weekly_issue', w.id, null, w.content from rpt.weekly_issue w
       where ${micros('w.created_at')} > ${first})
    select r."table", r.id::text as id, r.client_id::text as client, (
        select jsonb_agg(distinct line ->> 'ref')
          from jsonb_array_elements(case jsonb_typeof(r.content -> 'lines') when 'array'
            then r.content -> 'lines' else '[]'::jsonb end) as line) as refs
      from reports r`);
  const onPosition = new Map<string, RowKey[]>();
  for (const [key, { positionId }] of about)
    onPosition.set(positionId, [...(onPosition.get(positionId) ?? []), key]);
  const byNumber = new Map<string, RowKey[]>();
  for (const { id, number } of numbers.rows)
    byNumber.set(number, [...(byNumber.get(number) ?? []), ...(onPosition.get(id) ?? [])]);
  return found.rows.flatMap(({ table, id, client, refs }) => {
    const shown = new Set([
      ...(Array.isArray(refs) ? refs : []).flatMap((ref) => byNumber.get(String(ref)) ?? []),
      ...shares.flatMap((row) =>
        client !== null && textOf(row, 'client_id') === client ? [row.key] : [],
      ),
    ]);
    return [...shown].map((on): Rest => ({ on, table, id, fileId: null }));
  });
}

/**
 * The same reports, where a figure of theirs stands on an exchange rate of the file. A line of a
 * package names each rate it took. A weekly report names none, so the latest one with a position
 * that is kept in a currency holds every rate of that currency up to its day.
 */
async function reportsAtRates(tx: Tx, { added, changed, times }: Written): Promise<Rest[]> {
  const byDay = new Map<string, { currency: string; day: string; keys: RowKey[] }>();
  for (const row of [...added.values(), ...changed.values()]) {
    if (row.table !== 'core.exchange_rate') continue;
    const [currency, day] = [textOf(row, 'currency') ?? '', textOf(row, 'rate_date') ?? ''];
    const same = byDay.get(`${currency}|${day}`)?.keys ?? [];
    byDay.set(`${currency}|${day}`, { currency, day, keys: [...same, row.key] });
  }
  if (byDay.size === 0) return [];
  const first = Math.min(...times);
  const found = await tx.execute<{ table: string; id: string; currency: string; day: string }>(sql`
    with ${PACKAGES_MADE},
    kept as (
      select investment_number as number, currency from core.investment
      union
      select row_image ->> 'investment_number', row_image ->> 'currency'
        from core.investment_history)
    select distinct 'rpt.package' as "table", p.id::text as id,
        rate ->> 'currency' as currency, rate ->> 'date' as day
      from made join rpt.package p on p.id = made.id
        cross join jsonb_path_query(p.content, 'lax $.lines[*].exchange.rates[*]') as rate
     where ${micros('made.at')} > ${first}
    union all (
    select distinct on (kept.currency) 'rpt.weekly_issue', w.id::text,
        kept.currency, w.as_of::text
      from rpt.weekly_issue w
        cross join jsonb_path_query(w.content, 'lax $.lines[*].ref') as ref
        join kept on kept.number = ref #>> '{}'
     where ${micros('w.created_at')} > ${first}
     order by kept.currency, w.as_of desc, w.id)`);
  const at = (table: string, id: string, keys: readonly RowKey[]): Rest[] =>
    keys.map((on) => ({ on, table, id, fileId: null }));
  return found.rows.flatMap(({ table, id, currency, day }) =>
    table === 'rpt.package'
      ? at(table, id, byDay.get(`${currency}|${day}`)?.keys ?? [])
      : [...byDay.values()].flatMap((rate) =>
          rate.currency === currency && rate.day <= day ? at(table, id, rate.keys) : [],
        ),
  );
}

/**
 * Figures about the firm that were worked out since and would be another number without what the
 * file wrote (docs/18 section 21), each worked out again over its positions alone. As the register
 * counts them: a position behind a wall, or of a manager behind one, is in none.
 */
async function firmFigures(tx: Tx, { added, changed, times }: Written): Promise<Rest[]> {
  const written: (Row | ChangedRow)[] = [...added.values(), ...changed.values()].filter(
    ({ table }) => table === 'core.investment',
  );
  if (written.length === 0) return [];
  const table = 'rpt.approved_statistic';
  const found = await tx.execute<{ id: string; name: string; asOf: string }>(sql`
    select s.id::text as id, s.name, s.as_of::text as "asOf" from rpt.approved_statistic s
     where s.state in ('Proposed', 'Approved') and ${micros('s.created_at')} > ${Math.min(...times)}`);
  if (found.rows.length === 0) return [];
  const walls = await tx.execute<{ id: string }>(sql`
    select w.entity_id::text as id from core.walled_record w
     where w.entity in ('investment', 'sponsor')`);
  const walled = new Set(walls.rows.map(({ id }) => id));
  const counted = (row: Row | ChangedRow, before: boolean): StatisticPosition[] => {
    const said = (column: string): string | null => {
      const goes = before && 'columns' in row ? row.columns.get(column) : undefined;
      const value: unknown = goes?.what === 'back' ? JSON.parse(goes.to) : row.image[column];
      return typeof value === 'string' ? value : null;
    };
    const [dealType, entryDate] = [said('deal_type'), said('entry_date')];
    if ((before && added.has(row.key)) || dealType === null || entryDate === null) return [];
    return [
      { dealType, entryDate, walled: walled.has(row.id) || walled.has(said('sponsor_id') ?? '') },
    ];
  };
  return found.rows.flatMap(({ id, name, asOf }) => {
    const figure = registeredStatistic(name);
    return written.flatMap((row): Rest[] =>
      figure === null ||
      figure.valueAt(counted(row, false), asOf) === figure.valueAt(counted(row, true), asOf)
        ? []
        : [{ on: row.key, table, id, fileId: null }],
    );
  });
}

interface TakenInRow extends Record<string, unknown> {
  id: string;
  file: string;
  target: string | null;
  payload: {
    kind: string;
    recordId: string | null;
    given: string[];
    values: Record<string, string | null>;
    links: { recordId: string | null }[];
  };
  changes: { field: string; after: string | null }[];
}

/** The records a staged row is about, by their ids. */
const recordsIn = ({ target, payload }: TakenInRow): string[] =>
  [target, payload.recordId, ...payload.links.map(({ recordId }) => recordId)].flatMap(
    (id) => id ?? [],
  );

/**
 * Rows of other files and forms that are in the book and are about a record of this one, whatever
 * they did: one that found everything as it stood wrote nothing, and says it all the same.
 */
async function saidByOthers(tx: Tx, fileId: string, written: Written): Promise<Rest[]> {
  const { added, changed } = written;
  const ids = [...added.values(), ...changed.values()].map(({ id }) => id);
  if (ids.length === 0) return [];
  const found = await tx.execute<TakenInRow>(sql`
    with asked as materialized (select unnest(${asArray(ids)}::uuid[])::text as id)
    select r.id::text as id, r.intake_file_id::text as file, r.target_id::text as target,
        r.payload - array['cells', 'words', 'names', 'read', 'about'] as payload,
        coalesce(r.diff -> 'changes', '[]'::jsonb) as changes
      from stg.intake_row r join stg.intake_file f on f.id = r.intake_file_id
     where f.source in ('book', 'entry') and r.status = 'promoted' and r.taken_out_by is null
       and (r.intake_file_id = ${fileId}::uuid
         or r.target_id::text in (select id from asked)
         or r.payload ->> 'recordId' in (select id from asked)
         or exists (select 1 from jsonb_array_elements(r.payload -> 'links') as link
                     where link ->> 'recordId' in (select id from asked)))`);
  const byId = new Map(
    [...added.keys(), ...changed.keys()].map((key) => [partsOfKey(key).id, key]),
  );
  const own = found.rows.filter(({ file }) => file === fileId);
  // What this file changed of a record on file, by its fields: another row may say the same of it.
  const gave = new Map<string, Map<string, string | null>>();
  for (const row of own)
    for (const id of recordsIn(row)) {
      const fields = gave.get(id) ?? new Map<string, string | null>();
      for (const { field, after } of row.changes) fields.set(`${row.payload.kind}|${field}`, after);
      gave.set(id, fields);
    }
  const saysTheSame = (row: TakenInRow, id: string): boolean => {
    const fields = gave.get(id);
    const { kind, given, values } = row.payload;
    return given.some((field) => {
      const after = fields?.get(`${kind}|${field}`) ?? null;
      return (
        after !== null &&
        values[field] === after &&
        !row.changes.some((change) => change.field === field)
      );
    });
  };
  return found.rows.flatMap((row): Rest[] =>
    row.file === fileId
      ? []
      : [...new Set(recordsIn(row))].flatMap((id): Rest[] => {
          const on = byId.get(id);
          if (on === undefined || (changed.has(on) && !saysTheSame(row, id))) return [];
          return [{ on, table: 'stg.intake_row', id: row.id, fileId: row.file }];
        }),
  );
}

/**
 * A plan on file whose years the file wrote again, and that something was done to since: the years
 * stay with it. The years name it, and nothing says it of them.
 */
async function plansSince(tx: Tx, written: Written): Promise<Rest[]> {
  const years = [...written.added.values()].filter(
    (row) => row.table === 'mon.underwriting_case_point',
  );
  const cases = [...new Set(years.flatMap((row) => textOf(row, 'case_id') ?? []))].filter(
    (id) => !written.added.has(keyOf('mon.underwriting_case', id)),
  );
  if (cases.length === 0) return [];
  const others = [...written.times, ...written.corrections.map(({ at }) => at)].map(String);
  const last = Math.max(...written.times);
  const found = await tx.execute<{ id: string; at: string }>(sql`
    select h.row_id::text as id, max(${micros('h.at')})::text as at
      from mon.underwriting_case_history h
     where h.row_id in (select unnest(${asArray(cases)}::uuid[]))
       and ${micros('h.at')} > ${last}
       and ${micros('h.at')} not in (select unnest(${asArray(others)}::bigint[]))
     group by h.row_id`);
  return found.rows.flatMap(({ id, at }) =>
    years
      .filter((row) => textOf(row, 'case_id') === id)
      .map(({ key }) => ({
        on: key,
        table: 'mon.underwriting_case',
        id,
        fileId: written.fileAt.get(Number(at)) ?? null,
      })),
  );
}

/** Everything that rests on what a file wrote. Read in the step of a correction. */
export async function whatRests(tx: Tx, fileId: string, all: Written): Promise<Resting> {
  const own = ownJoins(all);
  const joined = heldByJoins(all, own);
  // A record the file changed and something else changed again has nothing to go back to, so
  // nothing can rest on that either.
  const goingBack = [...all.changed].filter(([, { columns }]) =>
    [...columns.values()].some(({ what }) => what === 'back'),
  );
  const written: Written = { ...all, changed: new Map(goingBack) };
  const { added, changed, fileAt } = written;
  const together = madeOf(own, written);
  if (added.size + changed.size === 0)
    return {
      rests: joined,
      along: new Map(),
      papersNamed: new Set(),
      expectedAgain: new Map(),
      together,
    };
  const { hard, along, outBy, papersNamed, expectedAgain } = await named(tx, all, own);
  const when = await namedWhen(tx, hard, written);
  const onRow = new Map([...added.values(), ...along.values()].map((row) => [row.id, row.key]));
  const naming = hard.flatMap((one): Rest[] => {
    const on = onRow.get(one.names);
    const { table, id } = partsOfKey(one.key);
    const join = outBy.get(one.key);
    if (on === undefined) return [];
    if (join !== undefined) return [byJoin(on, join)];
    return [{ on, table, id, fileId: fileAt.get(when(one)) ?? null }];
  });
  const since = [...added.values()].flatMap((row): Rest[] =>
    row.changedSince === null || row.table === PAPER || row.table === PAPER_PAIR
      ? []
      : [
          {
            on: row.key,
            table: row.table,
            id: row.id,
            fileId: fileAt.get(row.changedSince) ?? null,
          },
        ],
  );
  const everyRow: (Row | ChangedRow)[] = [...added.values(), ...changed.values()];
  const about = await positionsOf(tx, everyRow);
  return {
    along,
    papersNamed,
    expectedAgain,
    together,
    rests: [
      ...joined,
      ...naming,
      ...since,
      ...(await saidByOthers(tx, fileId, written)),
      ...(await plansSince(tx, written)),
      ...(await preparedValues(tx, about, written)),
      ...(await reports(tx, about, written)),
      ...(await reportsAtRates(tx, written)),
      ...(await firmFigures(tx, written)),
    ],
  };
}
