import { sql } from 'drizzle-orm';
import type { SQL } from 'drizzle-orm';
import type { Tx } from '@pb/db';
import type { Joined } from '../join/closed.js';
import { asArray, inTheBook, micros, named } from './catalog.js';
import type { ChangedRow } from './gather.js';
import { ofRecord, standsSince } from './stack.js';
import type { Correction, GoesBack, Step } from './stack.js';
import type { OutTableName } from './tables.js';

/*
 * What a file changed in the three tables that keep no history: a deal, a person and a document.
 * It is read from the audit trail, where each change of theirs stands with its value before and
 * after. A person's name and address are not on the trail (SEC-9.3): for them the event names the
 * staged row, which holds both.
 */

/** The column each field of an event is about; null for a name told beside the id it stands for. */
const COLUMNS: Readonly<Partial<Record<OutTableName, Readonly<Record<string, string | null>>>>> = {
  'deal.opportunity': {
    name: 'name',
    company: 'company_name',
    sponsor: 'sponsor_id',
    fund: 'sponsor_fund_id',
    dealType: 'deal_type',
    sector: 'sector',
    geography: 'geography',
    receivedDate: 'received_date',
    targetCommitment: 'target_commitment',
    currency: 'currency',
    source: 'source',
    answerBy: 'answer_by',
    expectedClose: 'expected_close',
    nextStep: 'next_step',
    parkedUntil: 'parked_until',
    strategy: 'strategy',
    roundSize: 'round_size',
    offeredAmount: 'offered_amount',
    offeredFee: 'offered_fee',
    offeredCarry: 'offered_carry',
    offeredCostShare: 'offered_cost_share',
    termsFrom: 'terms_from',
    termSources: 'term_sources',
    previousFund: 'previous_fund_id',
    owner: null,
    ownerId: 'owner_id',
    outcome: 'outcome',
    stage: 'stage',
    decidedOn: 'decided_on',
    passReason: 'pass_reason_code',
    // The team passes on a deal in words of its own (pipeline/pipeline.service.ts).
    passReasonCode: 'pass_reason_code',
    passNote: 'pass_note',
    askedAmount: 'asked_amount',
    receivedAmount: 'received_amount',
  },
  'rel.contact': { fullName: 'full_name', email: 'email', title: 'title' },
  'doc.document': {
    investmentId: 'investment_id',
    sponsorFundId: 'sponsor_fund_id',
    sponsorId: 'sponsor_id',
    opportunityId: 'opportunity_id',
    docType: 'doc_type',
    periodEnd: 'period_end',
    reviewStatus: 'review_status',
  },
};
const CHANGES = [
  'opportunity.update',
  'opportunity.pass',
  'opportunity.reopen',
  'contact.update',
  'document.link',
  'document.classify',
  'record.put_back',
] as const;

/** A deal's event names its sponsor and its funds, and their records are found by those names. */
const BY_NAME: Readonly<Record<string, string>> = {
  sponsor_id: 'core.sponsor',
  sponsor_fund_id: 'core.sponsor_fund',
  previous_fund_id: 'core.sponsor_fund',
};

interface Event extends Record<string, unknown> {
  table: OutTableName;
  id: string;
  at: string;
  action: string;
  details: Record<string, unknown>;
  /** The changes of the staged row the event is about. */
  staged: { field: string; before: string | null; after: string | null }[] | null;
}

const isPair = (value: unknown): value is { before: unknown; after: unknown } =>
  typeof value === 'object' && value !== null && 'before' in value && 'after' in value;
const isMap = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);
const json = (value: unknown): string => JSON.stringify(value ?? null);

/** The fields of an event with what each said before and after: one by one, or all before and all after. */
function pairsIn(details: Record<string, unknown>): [string, unknown, unknown][] {
  const { before, after } = details;
  if (isMap(before) && isMap(after))
    return Object.keys(after).map((field) => [field, before[field], after[field]]);
  return Object.entries(details).flatMap(([field, value]): [string, unknown, unknown][] =>
    isPair(value) ? [[field, value.before, value.after]] : [],
  );
}

/** What an event says of each column: before and after, or that it was put back. */
function saidOf({ table, action, details, staged }: Event): [string, Omit<Step, 'at'>][] {
  const columns = COLUMNS[table] ?? {};
  const fields: readonly unknown[] = Array.isArray(details.fields) ? details.fields : [];
  if (action === 'record.put_back')
    return fields.flatMap((field): [string, Omit<Step, 'at'>][] =>
      typeof field === 'string' ? [[field, { before: 'null', after: null }]] : [],
    );
  const pairs: [field: string, before: unknown, after: unknown][] =
    table === 'rel.contact'
      ? (staged ?? [])
          .filter(({ field }) => fields.includes(field))
          .map(({ field, before, after }) => [field, before, after])
      : pairsIn(details);
  return pairs.flatMap(([field, was, is]): [string, Omit<Step, 'at'>][] => {
    const column = columns[field];
    return column === undefined || column === null || json(was) === json(is)
      ? []
      : [[column, { before: json(was), after: json(is) }]];
  });
}

/** Whether an event tells what it did as values of columns, so that putting them back undoes it. */
function isTold({ table, action, details }: Event): boolean {
  const columns = COLUMNS[table] ?? {};
  if (action === 'record.put_back') return true;
  if (!CHANGES.some((one) => one === action)) return false;
  const fields: readonly unknown[] = Array.isArray(details.fields)
    ? details.fields
    : pairsIn(details).map(([field]) => field);
  return (
    fields.length > 0 && fields.every((field) => typeof field === 'string' && field in columns)
  );
}

const eventsWhere = async (tx: Tx, which: SQL): Promise<Event[]> =>
  (
    await tx.execute<Event>(sql`
      select e.entity as "table", e.entity_id::text as id, ${micros('e.at')}::text as at, e.action,
          e.details, r.diff -> 'changes' as staged
        from audit.event e
        left join stg.intake_row r on e.entity = 'rel.contact'
          and r.id = (e.details ->> 'intakeRowId')::uuid
       where ${which}
       order by e.id`)
  ).rows;

type Changes = Map<string, Map<string, Step[]>>;

/** Every change of every column that these events tell, by table and record. */
function changesIn(events: readonly Event[]): Map<OutTableName, Changes> {
  const out = new Map<OutTableName, Changes>();
  for (const event of events) {
    const byId = out.get(event.table) ?? new Map<string, Map<string, Step[]>>();
    const columns = byId.get(event.id) ?? new Map<string, Step[]>();
    for (const [column, step] of saidOf(event))
      columns.set(column, [...(columns.get(column) ?? []), { ...step, at: Number(event.at) }]);
    byId.set(event.id, columns);
    out.set(event.table, byId);
  }
  return out;
}

const CHANGING = sql`${asArray(CHANGES)}::text[]`;

/** Every change of every column of the deals, people and documents that something changed at one of these times. */
export async function changesByEvents(
  tx: Tx,
  times: readonly number[],
): Promise<Map<OutTableName, Changes>> {
  const tables = sql`${asArray(Object.keys(COLUMNS))}::text[]`;
  return changesIn(
    await eventsWhere(
      tx,
      sql`e.entity = any(${tables}) and e.action = any(${CHANGING})
        and (e.entity, e.entity_id) in (
          select m.entity, m.entity_id from audit.event m
           where m.entity = any(${tables}) and m.action = any(${CHANGING})
             and ${micros('m.at')} in (select unnest(${asArray(times.map(String))}::bigint[])))`,
    ),
  );
}

/** The names in values of an event; none stands for a value that was empty. */
const namesIn = (values: readonly string[]): string[] =>
  values.flatMap((text) => {
    const name: unknown = JSON.parse(text);
    return typeof name === 'string' ? [name] : [];
  });

/** The record of each name, as the JSON of its id; an empty name is no record. */
async function recordsNamed(
  tx: Tx,
  table: string,
  names: readonly string[],
  joins: readonly Joined[],
): Promise<ReadonlyMap<string, string>> {
  const isThere = inTheBook(
    't',
    joins.map(({ id }) => id),
  );
  const found = await tx.execute<{ name: string; id: string }>(sql`
    select n.name, (array_agg(t.id::text order by t.taken_out_by is not null, t.id))[1] as id from unnest(${asArray(names)}::text[]) as n (name)
      join ${named(table)} t on t.name = n.name and ${isThere} group by n.name`);
  return new Map([
    ['null', 'null'],
    ...found.rows.map(({ name, id }) => [json(name), json(id)] as const),
  ]);
}

/**
 * Events of a record that left it as it was: somebody opened it, or took a list, a draft or a file
 * of it away. The shares asked for a deal are rows of their own, asked for by the deal they name for
 * as long as there are any (rests.ts).
 */
const LEFT_IT_AS_IT_WAS = ['%.read', '%\\_download', 'list.export', 'opportunity.allocations.%'];

/**
 * Of the deals and people a file added, those that somebody did something with since: when last, and
 * what the file said where the record says something else today. What a correction put back is as
 * if it had never been, and so is what a join did: that is held against the join itself.
 */
export async function changedOnTrail(
  tx: Tx,
  table: OutTableName,
  ids: readonly string[],
  since: { times: readonly number[]; corrections: readonly Correction[]; joins: readonly Joined[] },
): Promise<Map<string, { at: number; was: Readonly<Record<string, unknown>> }>> {
  const last = Math.max(...since.times);
  const events = await eventsWhere(
    tx,
    sql`e.entity = ${table} and e.entity_id = any(${asArray(ids)}::uuid[])
      and not (e.action like any(${asArray(LEFT_IT_AS_IT_WAS)}::text[]))
      and (e.action not like 'record.%' or e.action = any(${CHANGING}))`,
  );
  const later = events.filter(({ at }) => Number(at) > last);
  const at = new Map<string, number>();
  const put = (id: string, time: number): void => {
    at.set(id, Math.max(at.get(id) ?? 0, time));
  };
  for (const event of later) if (!isTold(event)) put(event.id, Number(event.at));
  const named: { id: string; column: string; name: string }[] = [];
  for (const [id, columns] of changesIn(later).get(table) ?? [])
    for (const [column, steps] of columns) {
      const stands = standsSince(steps, ofRecord(since.corrections, id));
      if (stands === null) continue;
      put(id, stands);
      const name = steps[0]?.before;
      if (table === 'deal.opportunity' && column in BY_NAME && name !== undefined)
        named.push({ id, column, name });
    }
  const was = new Map<string, Record<string, unknown>>();
  for (const [column, party] of Object.entries(BY_NAME)) {
    const asked = named.filter((one) => one.column === column);
    if (asked.length === 0) continue;
    const idOf = await recordsNamed(tx, party, namesIn(asked.map(({ name }) => name)), since.joins);
    for (const { id, name } of asked) {
      const record: unknown = JSON.parse(idOf.get(name) ?? 'null');
      if (record !== null) was.set(id, { ...was.get(id), [column]: record });
    }
  }
  return new Map([...at].map(([id, time]) => [id, { at: time, was: was.get(id) ?? {} }]));
}

/** Since when a value stays whose change no event tells of. */
export const UNTOLD = 0;

/**
 * What an event says of a value is held against the record: a value that somebody gave it since
 * without a word on the trail stays, and so does one whose former value cannot be told any more.
 */
export async function asOnRecord(
  tx: Tx,
  table: OutTableName,
  rows: readonly ChangedRow[],
  joins: readonly Joined[],
): Promise<ChangedRow[]> {
  const unknown: GoesBack = { what: 'keeps', since: UNTOLD, gave: 'null', until: UNTOLD };
  const out = rows.map((row) => ({ ...row, columns: new Map(row.columns) }));
  if (table === 'deal.opportunity')
    for (const [column, party] of Object.entries(BY_NAME)) {
      const told = out.flatMap(({ columns }) => {
        const goes = columns.get(column);
        return goes?.what === 'back' ? [goes.from, goes.to] : [];
      });
      const names = namesIn(told);
      if (names.length === 0) continue;
      const idOf = await recordsNamed(tx, party, names, joins);
      for (const { columns } of out) {
        const goes = columns.get(column);
        if (goes?.what !== 'back') continue;
        const from = idOf.get(goes.from);
        const to = idOf.get(goes.to);
        columns.set(
          column,
          from === undefined || to === undefined ? unknown : { what: 'back', from, to },
        );
      }
    }
  const asked = out.flatMap(({ id, columns }) => {
    const said = [...columns].flatMap(([column, goes]) =>
      goes.what === 'back' ? [`${json(column)}:${goes.from}`] : [],
    );
    return said.length === 0 ? [] : [`{"id":${json(id)},"said":{${said.join(',')}}}`];
  });
  if (asked.length === 0) return out;
  const found = await tx.execute<{ id: string; column: string }>(sql`
    select t.id::text as id, e.key as "column"
      from jsonb_to_recordset(${`[${asked.join(',')}]`}::jsonb) as x (id uuid, said jsonb)
      join ${named(table)} t on t.id = x.id
      cross join lateral jsonb_each(x.said) as e
      cross join lateral (
        select to_jsonb(jsonb_populate_record(null::${named(table)}, x.said)) as said) as typed
     where to_jsonb(t) -> e.key is distinct from typed.said -> e.key`);
  const byId = new Map(out.map((row) => [row.id, row]));
  for (const { id, column } of found.rows) byId.get(id)?.columns.set(column, unknown);
  return out;
}
