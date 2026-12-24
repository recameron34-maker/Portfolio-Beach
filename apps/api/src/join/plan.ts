import { sql } from 'drizzle-orm';
import { canonicalJson } from '@pb/contracts';
import type { DoubleKind } from '@pb/contracts';
import type { Tx } from '@pb/db';
import { normalizeName } from '@pb/validation';
import { keyOfName } from '../common/name-key.js';
import { contentHashOf } from '../intake/stage.js';
import { FUND_STAND_IN_DESCRIPTION } from '../portfolio/commitment-position.js';
import { named, namingOf } from '../take-back/catalog.js';
import type { Naming } from '../take-back/catalog.js';
import { keyOf, mayBeTakenOut, partsOfKey } from '../take-back/tables.js';
import type { RowKey } from '../take-back/tables.js';
import { idList, leftOutOf, listOf, said, wallsOf } from './read.js';
import type { Side } from './read.js';
import {
  FIELDS,
  MEETINGS,
  NAMES_IN,
  NEVER_EMPTY,
  RECORD_TABLE,
  SAYS,
  linkName,
  linksOf,
} from './tables.js';
import type { FieldGroup, Link, Meeting } from './tables.js';

/*
 * What joining two records would do (decision 0041 D39): every row that names the one is given the
 * other, what both have leaves once, the name of the one that closes becomes another name of the
 * one that stays, and what that one does not say it takes from the other. It is worked out by the
 * system, which sees every row, and shown as far as the person may read it (view.ts).
 */

/** A row given the other record, in one of its columns. */
export interface Moving {
  link: Link;
  id: string;
  /** Left out by an earlier join: it follows, so that undoing that one finds it where it belongs. */
  isOut: boolean;
}

/**
 * Values the two may differ in, chosen as one. fills: the one that stays says nothing of it and
 * takes what the other says. differs: both do, and a person may choose. keeps: only the one that
 * stays does, or it is not for a person to choose.
 */
export interface Choice {
  choice: string;
  fields: FieldGroup['fields'];
  what: 'fills' | 'differs' | 'keeps' | 'same';
}

/** Why the two cannot be joined, with the rows that say so: what a person is told of them is held against what they read. */
export interface Stop {
  because: 'walls' | 'sponsors' | 'both' | 'differ' | 'held' | 'name';
  table: string | null;
  /** The rows of the one that stays and of the one that closes; the same place in both lists is one pair. */
  stays: readonly string[];
  leaves: readonly string[];
}

/** The companies that stand for the two funds in the positions of our vehicles. */
export interface StandIn {
  /** Of the fund that stays; null when it has none yet, and one is written. */
  to: string | null;
  /** Of the one that closes: they close with it, and its positions in each go to the other. */
  closes: readonly { id: string; positions: readonly string[] }[];
}

export interface JoinPlan {
  kind: DoubleKind;
  stays: Side;
  leaves: Side;
  moves: readonly Moving[];
  /** What both have: these leave the book, one of each two. */
  doubled: readonly { table: string; id: string }[];
  /** The calls both people were on: that line stays with the record that closes. */
  leftBehind: readonly { table: string; id: string }[];
  /** The other names the one that stays is given. */
  names: readonly string[];
  /** The other addresses a person is given. */
  addresses: readonly string[];
  choices: readonly Choice[];
  standIn: StandIn | null;
  /** Every row that names either of the two today, by the record it names. */
  naming: ReadonlyMap<string, readonly Naming[]>;
  /** The investments one vehicle has in each of two companies: they stay two. */
  heldTwice: readonly { stays: string; leaves: string }[];
  stops: readonly Stop[];
  /** One short sum of all of it: an approval is for what was shown, and for nothing else. */
  digest: string;
}

/** Two rows that say one thing once both name one record. */
interface Met {
  meeting: Meeting;
  stays: string;
  leaves: string;
  alike: boolean;
  /** The row of the one that closes has the paper the other still waits for. */
  hasPaper: boolean;
}

async function meetingsOf(
  tx: Tx,
  kind: DoubleKind,
  stays: string,
  leaves: string,
  links: readonly Link[],
): Promise<Met[]> {
  const out: Met[] = [];
  for (const meeting of MEETINGS[kind]) {
    const { table, beside, where } = meeting;
    const column = links.find((link) => link.table === table)?.column;
    if (column === undefined) throw new Error(`no link of ${table} names a ${kind}`);
    const inBook = mayBeTakenOut(table)
      ? 'and s.taken_out_by is null and l.taken_out_by is null'
      : '';
    const alike = (SAYS[table] ?? [])
      .map((c) => ` and s.${c} is not distinct from l.${c}`)
      .join('');
    const holds = where === undefined ? '' : ` and s.${where} and l.${where}`;
    // Of two rows that wait for one paper, the one that has it stays.
    const paper =
      table === 'doc.expected_document'
        ? 'l.received_document_id is not null and s.received_document_id is null'
        : 'false';
    const found = await tx.execute<{
      stays: string;
      leaves: string;
      alike: boolean;
      paper: boolean;
    }>(
      sql`select s.id::text as stays, l.id::text as leaves, ${named(`true${alike}`)} as alike,
            ${named(paper)} as paper
          from ${named(table)} s join ${named(table)} l
            on ${named(beside.map((c) => `s.${c} is not distinct from l.${c}`).join(' and '))}
         where s.${named(column)} = ${stays}::uuid and l.${named(column)} = ${leaves}::uuid
           ${named(`${inBook}${holds}`)}`,
    );
    out.push(
      ...found.rows.map((row) => ({
        meeting,
        stays: row.stays,
        leaves: row.leaves,
        alike: row.alike,
        hasPaper: row.paper,
      })),
    );
  }
  return out;
}

const isSaid = (side: Side, column: string): boolean => side.values.has(column);

/** Whether both days are known and the first of them is the earlier one. */
export const isBefore = (day: string | null, other: string | null): boolean =>
  day !== null && other !== null && day < other;

function choicesOf(kind: DoubleKind, stays: Side, leaves: Side): Choice[] {
  // Two sizes in one currency are two figures; in two currencies they are chosen with it. So are two
  // days that would cross: a term does not end before the investment period of the other one does.
  const crosses = ([first, second]: readonly [string, string]): boolean =>
    isBefore(said(leaves, second), said(stays, first)) ||
    isBefore(said(stays, second), said(leaves, first));
  const apart = FIELDS[kind].flatMap((group): FieldGroup[] => {
    const [always] = Object.entries(group.fields).filter(([field]) => NEVER_EMPTY.has(field));
    if (always === undefined && group.inOrder === undefined) return [group];
    const isApart =
      group.inOrder === undefined
        ? always?.[1].every((c) => stays.values.get(c) === leaves.values.get(c))
        : !crosses(group.inOrder);
    return isApart
      ? Object.entries(group.fields).map(([field, columns]) => ({
          choice: field,
          fields: { [field]: columns },
        }))
      : [group];
  });
  return apart.map(({ choice, fields }) => {
    const all = Object.values(fields).flat();
    const telling = Object.entries(fields).flatMap(([field, columns]) =>
      NEVER_EMPTY.has(field) ? [] : columns,
    );
    const [here, there] = [stays, leaves].map((side) => telling.some((c) => isSaid(side, c)));
    const isSame = all.every((c) => stays.values.get(c) === leaves.values.get(c));
    const what: Choice['what'] = isSame
      ? 'same'
      : there !== true
        ? 'keeps'
        : here !== true
          ? 'fills'
          : // What a person says of themselves is never kept beside the record, so it is not swapped.
            kind === 'contact'
            ? 'keeps'
            : 'differs';
    return { choice, fields, what };
  });
}

/** The records of a kind, beside these two, that go by a name: their own or another one of theirs. */
export async function takenBy(
  tx: Tx,
  kind: DoubleKind,
  name: string,
  but: readonly string[],
): Promise<string[]> {
  const kept = NAMES_IN[kind];
  if (kept === null) return [];
  const asked = keyOfName(sql`${name}::text`);
  const column = named(`a.${kept.column}`);
  const found = await tx.execute<{ id: string }>(sql`
    select t.id::text as id from ${named(RECORD_TABLE[kind])} t
     where t.taken_out_by is null and t.id not in ${idList(but)}
       and ${keyOfName(sql`t.name`)} = ${asked}
    union
    select ${column}::text from ${named(kept.table)} a
     where a.taken_out_by is null and ${column} not in ${idList(but)}
       and ${keyOfName(sql`a.alias`)} = ${asked}`);
  return found.rows.map(({ id }) => id);
}

/** The other names the one that stays is given: its own of the other, unless it goes by it already. */
async function namesAdded(tx: Tx, kind: DoubleKind, stays: Side, leaves: Side): Promise<string[]> {
  const kept = NAMES_IN[kind];
  if (kept === null) return [];
  const held = await tx.execute<{ alias: string }>(sql`
    select a.alias from ${named(kept.table)} a
     where a.taken_out_by is null
       and ${named(`a.${kept.column}`)} in ${idList([stays.id, leaves.id])}`);
  const known = new Set([stays.name, ...held.rows.map(({ alias }) => alias)].map(normalizeName));
  return known.has(normalizeName(leaves.name)) ? [] : [leaves.name];
}

/** The companies that stand for a fund: those its positions are in, else the one under its name. */
async function standInsOf(tx: Tx, fund: Side): Promise<{ id: string; positions: string[] }[]> {
  const found = await tx.execute<{ id: string; positions: string[] }>(sql`
    select c.id::text as id, array(
        select i.id::text from core.investment i
         where i.portfolio_company_id = c.id and i.sponsor_fund_id = ${fund.id}::uuid
           and i.taken_out_by is null order by 1) as positions
      from core.portfolio_company c
     where c.taken_out_by is null and c.description = ${FUND_STAND_IN_DESCRIPTION}
       and (c.canonical_name = ${said(fund, 'canonical_name')} or exists (
         select 1 from core.investment i
          where i.portfolio_company_id = c.id and i.sponsor_fund_id = ${fund.id}::uuid
            and i.taken_out_by is null))
     order by 1`);
  return found.rows.sort((a, b) => b.positions.length - a.positions.length);
}

/** The investments of a vehicle that has one in each of the two companies. */
async function heldTwice(tx: Tx, stays: string, leaves: string): Promise<JoinPlan['heldTwice']> {
  const found = await tx.execute<{ stays: string; leaves: string }>(sql`
    select a.id::text as stays, b.id::text as leaves from core.investment a
      join core.investment b on b.vehicle_id = a.vehicle_id
     where a.portfolio_company_id = ${stays}::uuid and b.portfolio_company_id = ${leaves}::uuid
       and a.taken_out_by is null and b.taken_out_by is null order by 1, 2`);
  return found.rows;
}

/** Whether a company of its own goes by the name of a fund: then none is written to stand for it. */
async function isACompany(tx: Tx, fund: Side): Promise<boolean> {
  const found = await tx.execute(sql`
    select 1 from core.portfolio_company c
     where c.taken_out_by is null and c.canonical_name = ${said(fund, 'canonical_name')}
       and c.description is distinct from ${FUND_STAND_IN_DESCRIPTION}`);
  return found.rows.length > 0;
}

const byTable = <T extends { table: string }>(rows: Iterable<T>): Map<string, T[]> => {
  const out = new Map<string, T[]>();
  for (const row of rows) out.set(row.table, [...(out.get(row.table) ?? []), row]);
  return out;
};

/** What of a meeting leaves, moves or stops the join. */
interface Settled {
  doubled: Map<RowKey, { table: string; id: string }>;
  leftBehind: Map<RowKey, { table: string; id: string }>;
  stops: Stop[];
}
function settle(met: readonly Met[]): Settled {
  const doubled: Settled['doubled'] = new Map();
  const leftBehind: Settled['leftBehind'] = new Map();
  const wrong = new Map<string, Stop & { stays: string[]; leaves: string[] }>();
  for (const { meeting, stays, leaves, alike, hasPaper } of met) {
    const { table, then } = meeting;
    if (then === 'stays') leftBehind.set(keyOf(table, leaves), { table, id: leaves });
    else if (then === 'one' || (then === 'alike' && alike)) {
      const id = hasPaper ? stays : leaves;
      doubled.set(keyOf(table, id), { table, id });
    } else {
      const because = then === 'never' ? 'both' : 'differ';
      const stop = wrong.get(table) ?? { because, table, stays: [], leaves: [] };
      if (stop.stays.some((id, i) => id === stays && stop.leaves[i] === leaves)) continue;
      stop.stays.push(stays);
      stop.leaves.push(leaves);
      wrong.set(table, stop);
    }
  }
  return { doubled, leftBehind, stops: [...wrong.values()] };
}

/** The rows that name a record where a join cannot reach: with one, that record stays. */
const heldBy = (naming: readonly Naming[], isMoved: ReadonlySet<string>): Map<string, Naming[]> =>
  byTable(naming.filter(({ table, column }) => !isMoved.has(linkName({ table, column }))));

export async function planJoin(
  tx: Tx,
  kind: DoubleKind,
  stays: Side,
  leaves: Side,
): Promise<JoinPlan> {
  const pair = [stays.id, leaves.id];
  const links = linksOf(kind);
  const isMoved = new Set(links.map(linkName));
  const all = (await namingOf(tx, pair)).filter(({ inside }) => !inside);
  const naming = new Map(pair.map((id) => [id, all.filter(({ names }) => names === id)]));
  const theirs = naming.get(leaves.id) ?? [];
  const inBook = new Set(theirs.map(({ key }) => key));
  const out = await leftOutOf(tx, kind, leaves.id);

  const stops: Stop[] = [];
  const stop = (because: Stop['because'], more: Partial<Stop> = {}): void => {
    stops.push({ because, table: null, stays: [], leaves: [], ...more });
  };
  const walls = await wallsOf(tx, kind, pair);
  if (walls.get(stays.id) !== walls.get(leaves.id)) stop('walls');
  if (
    (kind === 'fund' || kind === 'contact') &&
    said(stays, 'sponsor_id') !== said(leaves, 'sponsor_id')
  )
    stop('sponsors');
  const names = await namesAdded(tx, kind, stays, leaves);
  for (const name of names) {
    const others = await takenBy(tx, kind, name, pair);
    if (others.length > 0) stop('name', { table: RECORD_TABLE[kind], stays: others });
  }

  const settled = settle(await meetingsOf(tx, kind, stays.id, leaves.id, links));
  stops.push(...settled.stops);
  const heldHere = heldBy(naming.get(stays.id) ?? [], isMoved);
  for (const [table, rows] of heldBy(theirs, isMoved))
    stop('held', {
      table,
      stays: (heldHere.get(table) ?? []).map(({ key }) => partsOfKey(key).id),
      leaves: rows.map(({ key }) => partsOfKey(key).id),
    });

  const moves = [...theirs, ...out].flatMap(({ key, table, column }): Moving[] =>
    isMoved.has(linkName({ table, column })) &&
    !settled.doubled.has(key) &&
    !settled.leftBehind.has(key)
      ? [{ link: { table, column }, id: partsOfKey(key).id, isOut: !inBook.has(key) }]
      : [],
  );

  let standIn: StandIn | null = null;
  if (kind === 'fund') {
    const [here, there] = [await standInsOf(tx, stays), await standInsOf(tx, leaves)];
    const closes = there.filter(({ id }) => !here.some((one) => one.id === id));
    // Where nothing can stand for the fund under its name, its positions stay where they are.
    if (closes.length > 0 && (here.length > 0 || !(await isACompany(tx, stays)))) {
      standIn = { to: here[0]?.id ?? null, closes };
      const its = new Set(
        closes.flatMap(({ positions }) => positions.map((id) => keyOf('core.investment', id))),
      );
      const others = await namingOf(
        tx,
        closes.map(({ id }) => id),
      );
      for (const [table, rows] of byTable(
        others.filter(({ key, inside }) => !inside && !its.has(key)),
      ))
        stop('held', { table, leaves: rows.map(({ key }) => partsOfKey(key).id) });
    }
  }

  const own = new Set([said(stays, 'email'), ...listOf(stays, 'other_emails')]);
  const addresses =
    kind === 'contact'
      ? [said(leaves, 'email'), ...listOf(leaves, 'other_emails')].flatMap((one) =>
          one === null || own.has(one) ? [] : [one],
        )
      : [];
  const choices = choicesOf(kind, stays, leaves);
  const plan = {
    kind,
    stays,
    leaves,
    moves,
    doubled: [...settled.doubled.values()],
    leftBehind: [...settled.leftBehind.values()],
    names,
    addresses,
    choices,
    standIn,
    naming,
    heldTwice: kind === 'company' ? await heldTwice(tx, stays.id, leaves.id) : [],
    stops,
  };
  return { ...plan, digest: digestOf(plan) };
}

const keysOf = (rows: readonly { table: string; id: string }[]): string[] =>
  rows.map(({ table, id }) => keyOf(table, id)).sort();

/** What is said of the two and of every row the join touches, in one short sum. */
function digestOf(plan: Omit<JoinPlan, 'digest'>): string {
  const { kind, stays, leaves, moves, choices, standIn, stops } = plan;
  const values = choices.flatMap(({ choice, what, fields }) =>
    what === 'fills' || what === 'differs'
      ? [
          [
            choice,
            what,
            ...Object.values(fields)
              .flat()
              .flatMap((c) => [c, stays.values.get(c) ?? null, leaves.values.get(c) ?? null]),
          ],
        ]
      : [],
  );
  return contentHashOf(
    canonicalJson({
      kind,
      stays: [stays.id, stays.name],
      leaves: [leaves.id, leaves.name],
      moves: moves.map(({ link, id }) => `${linkName(link)}|${id}`).sort(),
      doubled: keysOf(plan.doubled),
      leftBehind: keysOf(plan.leftBehind),
      names: plan.names,
      addresses: plan.addresses,
      values,
      standIn:
        standIn === null
          ? null
          : [standIn.to, ...standIn.closes.flatMap(({ id, positions }) => [id, ...positions])],
      stops: stops.map((one) => [one.because, one.table, ...one.stays, '', ...one.leaves]),
    }),
  );
}
