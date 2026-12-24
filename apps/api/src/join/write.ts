import { randomUUID } from 'node:crypto';
import { sql } from 'drizzle-orm';
import type { DoubleKind } from '@pb/contracts';
import { schema } from '@pb/db';
import type { Tx } from '@pb/db';
import { namedKind } from '../audit/records.js';
import { inChunks } from '../common/batch.js';
import { correctionStep } from '../common/correction-step.js';
import type { AuditEntry, AuditWriter } from '../db/db.service.js';
import { companiesFor } from '../portfolio/commitment-position.js';
import { named, namingOf } from '../take-back/catalog.js';
import { keyOf, partsOfKey } from '../take-back/tables.js';
import { changedMeanwhile, factsOf } from '../take-back/write.js';
import { put } from './moved.js';
import type { Moved } from './moved.js';
import type { PartPlan } from './part.js';
import type { Choice, JoinPlan, Moving } from './plan.js';
import { idList, listOf, said } from './read.js';
import { NAMES_IN, RECORD_TABLE, linkName } from './tables.js';

/*
 * Carrying a join out, or undoing one (decision 0041 D39, docs/18 section 28), in the one
 * transaction in which it was approved. Nothing is deleted: a link goes from the one record to the
 * other, what both had and the record that closes keep their rows with the mark of the join, and
 * what was done is kept by the ids of the rows, so that it can be undone. At the end every table is
 * asked again whether a row in the book names the record that closed: with one, none of it is done.
 */

const COMPANY = 'core.portfolio_company';
const POSITION = 'core.investment';

/** Rows given a mark, or freed of one, each of them once. */
async function mark(
  tx: Tx,
  rows: readonly { table: string; id: string }[],
  from: string | null,
  to: string | null,
): Promise<void> {
  const byTable = new Map<string, string[]>();
  for (const { table, id } of rows) byTable.set(table, [...(byTable.get(table) ?? []), id]);
  for (const [table, of] of byTable)
    for (const ids of inChunks(of)) {
      const done = await tx.execute(sql`
        update ${named(table)} t set taken_out_by = ${to}::uuid
         where t.id in ${idList(ids)} and t.taken_out_by is not distinct from ${from}::uuid
        returning t.id`);
      if (done.rows.length !== ids.length) throw changedMeanwhile();
    }
}

/** Rows given the other record. Positions first: what is recorded of a company's securities is held against theirs. */
async function give(tx: Tx, moves: readonly Moving[], from: string, to: string): Promise<void> {
  const byLink = new Map<string, { link: Moving['link']; ids: string[] }>();
  for (const { link, id } of moves) {
    const of = byLink.get(linkName(link)) ?? { link, ids: [] };
    of.ids.push(id);
    byLink.set(linkName(link), of);
  }
  const first = ({ link }: { link: Moving['link'] }): number => (link.table === POSITION ? 0 : 1);
  for (const { link, ids } of [...byLink.values()].sort((a, b) => first(a) - first(b)))
    for (const batch of inChunks(ids)) {
      const column = named(link.column);
      const done = await tx.execute(sql`
        update ${named(link.table)} t set ${column} = ${to}::uuid
         where t.id in ${idList(batch)} and t.${column} = ${from}::uuid returning t.id`);
      if (done.rows.length !== batch.length) throw changedMeanwhile();
    }
}

/** The values of a record, each as the text of its JSON: a figure keeps every decimal it has. */
async function setValues(
  tx: Tx,
  kind: DoubleKind,
  id: string,
  values: ReadonlyMap<string, string | null>,
): Promise<void> {
  if (values.size === 0) return;
  const table = named(RECORD_TABLE[kind]);
  const patch = `{${[...values].map(([c, to]) => `${JSON.stringify(c)}:${to ?? 'null'}`).join(',')}}`;
  const done = await tx.execute(sql`
    update ${table} t set ${sql.join(
      [...values.keys()].map((c) => sql`${named(c)} = p.${named(c)}`),
      sql`, `,
    )}
      from jsonb_populate_record(null::${table}, ${patch}::jsonb) as p
     where t.id = ${id}::uuid returning t.id`);
  if (done.rows.length !== 1) throw changedMeanwhile();
}

/** A person and a call name their sponsor together with who was on the call: asked once all of them say the same. */
const AT_ONCE = sql.raw(
  'rel.interaction_attendee_contact_id_sponsor_id_fkey, rel.interaction_attendee_interaction_id_sponsor_id_fkey',
);
async function together(tx: Tx, fn: () => Promise<void>): Promise<void> {
  await tx.execute(sql`set constraints ${AT_ONCE} deferred`);
  await fn();
  await tx.execute(sql`set constraints ${AT_ONCE} immediate`);
}

/** Nothing in the book names a record that is not in it. */
async function refuseNaming(
  tx: Tx,
  ids: readonly string[],
  but: ReadonlySet<string>,
): Promise<void> {
  const left = (await namingOf(tx, ids)).find(({ key, inside }) => !inside && !but.has(key));
  if (left !== undefined)
    throw new Error(`a row of ${left.table} still names a record that was closed`);
}

/** The fields the record that stays takes: where it says nothing, and where a person chose the other's. */
export const isTaken = ({ choice, what }: Choice, takes: ReadonlySet<string>): boolean =>
  what === 'fills' || (what === 'differs' && takes.has(choice));

export interface JoinRequest {
  id: string;
  reason: string;
  takes: readonly string[];
}

const finish = (tx: Tx, id: string, set: Record<string, unknown>): Promise<unknown> =>
  tx
    .update(schema.bookCorrection)
    .set({ state: 'Done', result: {}, ...set })
    .where(sql`${schema.bookCorrection.id} = ${id}::uuid`);

/** The two records in every event of the trail about them, by their ids alone (SEC-9.3). */
const between = ({ kind, stays, leaves }: Pick<JoinPlan, 'kind' | 'stays' | 'leaves'>): object => ({
  kind,
  staysId: stays.id,
  leavesId: leaves.id,
});

const moveEvents = (
  moves: readonly Moving[],
  from: string,
  to: string,
  said: { reason: string; details: object },
): AuditEntry[] =>
  moves.map(({ link: { table, column }, id }) => ({
    action: 'record.move',
    entity: namedKind(table),
    entityId: id,
    reason: said.reason,
    details: { ...said.details, ...factsOf([[column, from, to]]) },
  }));

export async function carryOutJoin(
  tx: Tx,
  audit: AuditWriter,
  { id, reason, takes }: JoinRequest,
  plan: JoinPlan,
): Promise<void> {
  const { kind, stays, leaves, moves, doubled, standIn } = plan;
  const table = RECORD_TABLE[kind];
  const chosen = new Set(takes);
  const columns = plan.choices
    .filter((choice) => isTaken(choice, chosen))
    .flatMap(({ fields }) => Object.values(fields).flat());
  const taken = new Map(columns.map((c) => [c, leaves.values.get(c) ?? null]));
  const moved: Moved = {
    links: {},
    doubled: {},
    names: {},
    addresses: listOf(stays, 'other_emails').length,
    took: Object.fromEntries(columns.map((c) => [c, stays.values.get(c) ?? null])),
    standIn: null,
    before: {},
  };
  for (const { link, id: row } of moves) put(moved.links, linkName(link), row);
  for (const one of doubled) put(moved.doubled, one.table, one.id);
  const gone = new Set(doubled.map((one) => keyOf(one.table, one.id)));
  for (const { key, table: of, column } of plan.naming.get(stays.id) ?? [])
    if (!gone.has(key)) put(moved.before, linkName({ table: of, column }), partsOfKey(key).id);

  await correctionStep(
    tx,
    async () => {
      await together(tx, async () => {
        await mark(tx, doubled, null, id);
        await give(tx, moves, leaves.id, stays.id);
      });
      if (standIn !== null) moved.standIn = await standFor(tx, id, plan, standIn);
      await mark(tx, [{ table, id: leaves.id }], null, id);
      await setValues(tx, kind, stays.id, taken);
      for (const name of plan.names) await addName(tx, kind, stays.id, name, moved);
      if (plan.addresses.length > 0)
        await tx.execute(sql`
          update rel.contact set other_emails = other_emails || ${sql.param([...plan.addresses])}::text[]
           where id = ${stays.id}::uuid`);
      await refuseNaming(
        tx,
        [leaves.id, ...(standIn?.closes ?? []).map((one) => one.id)],
        new Set(plan.leftBehind.map((one) => keyOf(one.table, one.id))),
      );
      await finish(tx, id, { moved });
    },
    id,
  );

  const from = { correctionId: id };
  const told = kind === 'contact' ? { fields: columns } : factsOf(valuesOf(taken, moved.took));
  await audit([
    {
      action: 'record.join',
      entity: table,
      entityId: stays.id,
      reason,
      details: {
        ...from,
        ...between(plan),
        moved: moves.length,
        doubled: doubled.length,
        ...(plan.names.length === 0 ? {} : { alias: { before: null, after: plan.names[0] } }),
        ...told,
      },
    },
    {
      action: 'record.close',
      entity: table,
      entityId: leaves.id,
      reason,
      details: { ...from, ...between(plan) },
    },
    ...moveEvents(moves, leaves.id, stays.id, { reason, details: from }),
    ...[...doubled, ...(standIn?.closes ?? []).map((of) => ({ table: COMPANY, id: of.id }))].map(
      (one): AuditEntry => ({
        action: 'record.take_out',
        entity: namedKind(one.table),
        entityId: one.id,
        reason,
        details: from,
      }),
    ),
  ]);
}

/** Facts for the trail: what each value was and is, from the texts of their JSON. */
const valuesOf = (
  now: ReadonlyMap<string, string | null>,
  before: Readonly<Record<string, string | null>>,
): [string, unknown, unknown][] =>
  [...now].map(([c, to]) => [c, plain(before[c] ?? null), plain(to)]);
/** A figure stays the text it is. */
const plain = (json: string | null): unknown =>
  json === null ? null : /^-?\d/.test(json) ? json : (JSON.parse(json) as unknown);

/** The positions of the fund that closes go to the company that stands for the other fund. */
async function standFor(
  tx: Tx,
  id: string,
  { stays }: JoinPlan,
  { to: known, closes }: NonNullable<JoinPlan['standIn']>,
): Promise<NonNullable<Moved['standIn']>> {
  let to = known;
  if (to === null && closes.some(({ positions }) => positions.length > 0)) {
    const canonicalName = said(stays, 'canonical_name') ?? '';
    const { companies } = await companiesFor(tx, [{ name: stays.name, canonicalName }]);
    to = companies.get(canonicalName) ?? null;
    if (to === null) throw new Error('no company stands for the fund that stays');
  }
  for (const { id: from, positions } of closes)
    if (to !== null && positions.length > 0) await standsIn(tx, positions, from, to);
  await mark(
    tx,
    closes.map((one) => ({ table: COMPANY, id: one.id })),
    null,
    id,
  );
  return {
    to,
    isNew: known === null && to !== null,
    closed: Object.fromEntries(closes.map((one) => [one.id, [...one.positions]])),
  };
}

/** Positions of a fund, from the company that stood for it to another that does. */
async function standsIn(
  tx: Tx,
  positions: readonly string[],
  from: string,
  to: string,
): Promise<void> {
  await tx.execute(sql`
    update core.investment t set portfolio_company_id = ${to}::uuid
     where t.id in ${idList(positions)} and t.portfolio_company_id = ${from}::uuid`);
}

async function addName(
  tx: Tx,
  kind: DoubleKind,
  of: string,
  alias: string,
  moved: Moved,
): Promise<void> {
  const kept = NAMES_IN[kind];
  if (kept === null) return;
  const id = randomUUID();
  await tx.execute(sql`
    insert into ${named(kept.table)} (id, ${named(kept.column)}, alias)
    values (${id}::uuid, ${of}::uuid, ${alias})`);
  put(moved.names, kept.table, id);
}

/** Undoes a join, as planPart worked it out. */
export async function carryOutPart(
  tx: Tx,
  audit: AuditWriter,
  { id, reason }: Pick<JoinRequest, 'id' | 'reason'>,
  plan: PartPlan,
): Promise<void> {
  const { kind, joinId, stays, leaves, back, doubled, names, returns, addresses, moved } = plan;
  const table = RECORD_TABLE[kind];
  const { standIn } = moved;
  await correctionStep(
    tx,
    async () => {
      // The names the join added make room for the record that had them.
      await mark(tx, names, null, id);
      await mark(tx, [{ table, id: leaves.id }], joinId, null);
      if (standIn !== null) await standForAgain(tx, id, joinId, standIn);
      await together(tx, async () => {
        await give(tx, back, stays.id, leaves.id);
        await mark(tx, doubled, joinId, null);
      });
      await setValues(tx, kind, stays.id, returns);
      if (addresses !== null)
        await tx.execute(sql`
          update rel.contact set other_emails = ${sql.param([...addresses])}::text[]
           where id = ${stays.id}::uuid`);
      await finish(tx, id, {});
    },
    id,
  );
  const from = { correctionId: id };
  const now = new Map([...returns.keys()].map((c) => [c, stays.values.get(c) ?? null]));
  const told =
    kind === 'contact'
      ? { fields: [...returns.keys()] }
      : factsOf(valuesOf(returns, Object.fromEntries(now)));
  await audit([
    {
      action: 'record.part',
      entity: table,
      entityId: stays.id,
      reason,
      details: {
        ...from,
        joinId,
        ...between(plan),
        moved: back.length,
        doubled: doubled.length,
        ...told,
      },
    },
    {
      action: 'record.reopen',
      entity: table,
      entityId: leaves.id,
      reason,
      details: { ...from, joinId, ...between(plan) },
    },
    ...moveEvents(back, stays.id, leaves.id, { reason, details: from }),
    ...doubled.map((one): AuditEntry => ({
      action: 'record.put_back',
      entity: namedKind(one.table),
      entityId: one.id,
      reason,
      details: from,
    })),
  ]);
}

async function standForAgain(
  tx: Tx,
  id: string,
  joinId: string,
  { to, isNew, closed }: NonNullable<Moved['standIn']>,
): Promise<void> {
  await mark(
    tx,
    Object.keys(closed).map((of) => ({ table: COMPANY, id: of })),
    joinId,
    null,
  );
  if (to === null) return;
  for (const [of, positions] of Object.entries(closed)) await standsIn(tx, positions, to, of);
  if (isNew && (await namingOf(tx, [to])).every(({ inside }) => inside))
    await mark(tx, [{ table: COMPANY, id: to }], null, id);
}
