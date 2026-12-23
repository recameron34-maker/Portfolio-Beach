import { sql } from 'drizzle-orm';
import type { Tx } from '@pb/db';
import { asArray, micros, named } from './catalog.js';
import type { ChangedRow } from './gather.js';
import type { GoesBack, Step } from './stack.js';
import type { OutTableName } from './tables.js';

/*
 * What a file changed in the three tables that keep no history: a deal, a person and a document.
 * It is read from the audit trail, where each change of theirs stands with its value before and
 * after. A person's name and address are not on the trail (SEC-9.3): for them the event names the
 * staged row, which holds both.
 */

/** The column each field of an event is about. */
const COLUMNS: Readonly<Partial<Record<OutTableName, Readonly<Record<string, string>>>>> = {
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
    source: 'source',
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
  'contact.update',
  'document.link',
  'document.classify',
  'record.put_back',
] as const;

/** A deal's event names its sponsor and its fund, and their records are found by those names. */
const BY_NAME: Readonly<Record<string, string>> = {
  sponsor_id: 'core.sponsor',
  sponsor_fund_id: 'core.sponsor_fund',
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
    return column === undefined || json(was) === json(is)
      ? []
      : [[column, { before: json(was), after: json(is) }]];
  });
}

/** Every change of every column of the deals, people and documents that something changed at one of these times. */
export async function changesByEvents(
  tx: Tx,
  times: readonly number[],
): Promise<Map<OutTableName, Map<string, Map<string, Step[]>>>> {
  const tables = sql`${asArray(Object.keys(COLUMNS))}::text[]`;
  const actions = sql`${asArray(CHANGES)}::text[]`;
  const events = await tx.execute<Event>(sql`
    select e.entity as "table", e.entity_id::text as id, ${micros('e.at')}::text as at, e.action,
        e.details, r.diff -> 'changes' as staged
      from audit.event e
      left join stg.intake_row r on e.entity = 'rel.contact'
        and r.id = (e.details ->> 'intakeRowId')::uuid
     where e.entity = any(${tables}) and e.action = any(${actions})
       and (e.entity, e.entity_id) in (
          select m.entity, m.entity_id from audit.event m
           where m.entity = any(${tables}) and m.action = any(${actions})
             and ${micros('m.at')} in (select unnest(${asArray(times.map(String))}::bigint[])))
     order by e.id`);
  const out = new Map<OutTableName, Map<string, Map<string, Step[]>>>();
  for (const event of events.rows) {
    const byId = out.get(event.table) ?? new Map<string, Map<string, Step[]>>();
    const columns = byId.get(event.id) ?? new Map<string, Step[]>();
    for (const [column, step] of saidOf(event))
      columns.set(column, [...(columns.get(column) ?? []), { ...step, at: Number(event.at) }]);
    byId.set(event.id, columns);
    out.set(event.table, byId);
  }
  return out;
}

/** The record of each name, as the JSON of its id; an empty name is no record. */
async function recordsNamed(
  tx: Tx,
  table: string,
  names: readonly string[],
): Promise<ReadonlyMap<string, string>> {
  const found = await tx.execute<{ name: string; id: string }>(sql`
    select n.name, min(t.id::text) as id from unnest(${asArray(names)}::text[]) as n (name)
      join ${named(table)} t on t.name = n.name and t.taken_out_by is null group by n.name`);
  return new Map([
    ['null', 'null'],
    ...found.rows.map(({ name, id }) => [json(name), json(id)] as const),
  ]);
}

/**
 * What an event says of a value is held against the record: a value that somebody gave it since
 * without a word on the trail stays, and so does one whose former value cannot be told any more.
 */
export async function asOnRecord(
  tx: Tx,
  table: OutTableName,
  rows: readonly ChangedRow[],
): Promise<ChangedRow[]> {
  const unknown: GoesBack = { what: 'keeps', since: 0 };
  const out = rows.map((row) => ({ ...row, columns: new Map(row.columns) }));
  if (table === 'deal.opportunity')
    for (const [column, party] of Object.entries(BY_NAME)) {
      const told = out.flatMap(({ columns }) => {
        const goes = columns.get(column);
        return goes?.what === 'back' ? [goes.from, goes.to] : [];
      });
      const names = told.flatMap((text) => {
        const name: unknown = JSON.parse(text);
        return typeof name === 'string' ? [name] : [];
      });
      if (names.length === 0) continue;
      const idOf = await recordsNamed(tx, party, names);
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
