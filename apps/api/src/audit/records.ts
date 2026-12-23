import { inArray, sql } from 'drizzle-orm';
import type { SQL } from 'drizzle-orm';
import { recordPair } from '@pb/contracts';
import type { AuditChange, AuditEventRow } from '@pb/contracts';
import type { Tx } from '@pb/db';
import { companiesPastWalls } from '../book/record.js';
import { standsNowFor } from '../join/closed.js';
import { FUND_STAND_IN_DESCRIPTION } from '../portfolio/commitment-position.js';
import { asArray } from '../take-back/catalog.js';

/*
 * What the record of an event is called, so the trail reads "Trial Cedar Holdings in Vehicle A"
 * and not an id. Every name is read from the record itself, as the person who asks: row-level
 * security leaves out what they may not open (SEC-5.3), and then the event says what was done and
 * by whom, never to what. An id is a record's own in the whole database, so one query answers a
 * page of events about anything.
 */

/** A position or a fund account by its id, with the name and the vehicle its page shows. */
const PLACES = sql`place as (
  select i.id, i.investment_number as number, c.name, v.name as vehicle
    from core.investment i
    join core.portfolio_company c on c.id = i.portfolio_company_id
    join core.vehicle v on v.id = i.vehicle_id
  union all
  select k.id, null, f.name, v.name
    from core.commitment k
    join core.sponsor_fund f on f.id = k.sponsor_fund_id
    join core.vehicle v on v.id = k.vehicle_id
)`;

/**
 * A fund and a company have no wall of their own, and their tables are open to everyone: a fund is
 * named to who reads its sponsor, and a company to who may know that it is held, as in the lists.
 * One that stands for a fund goes by that fund's name, and is told to who may read the fund.
 */
const OPEN_TO_READ = sql`fund as (
  select f.id, f.name from core.sponsor_fund f
   where exists (select 1 from core.sponsor s where s.id = f.sponsor_id)
), company as (
  select c.id, c.name from core.portfolio_company c
   where c.id not in (select id from hidden)
     and (c.description is distinct from ${FUND_STAND_IN_DESCRIPTION}
       or c.name in (select name from fund))
)`;

/** What a record is called, and its day where records share a name, by the entity its events name. */
const NAMES: Readonly<Record<string, SQL>> = {
  'core.investment': sql`select id, concat_ws(' ', number, name) as name, null::date as day from place where number is not null`,
  'core.commitment': sql`select id, name || ' in ' || vehicle, null from place where number is null`,
  'core.vehicle': sql`select id, name, null from core.vehicle`,
  'core.sponsor': sql`select id, name, null from core.sponsor`,
  'core.sponsor_fund': sql`select id, name, null from fund`,
  'core.portfolio_company': sql`select id, name, null from company`,
  'core.company_alias': sql`select a.id, a.alias || ' for ' || c.name, null
    from core.company_alias a join company c on c.id = a.portfolio_company_id`,
  'core.fund_alias': sql`select a.id, a.alias || ' for ' || f.name, null
    from core.fund_alias a join fund f on f.id = a.sponsor_fund_id`,
  'core.record_alias': sql`select a.id, a.alias || ' for ' || r.name, null
    from core.record_alias a join (
      select id, name from core.vehicle union all select id, name from core.sponsor
      union all select id, name from core.client) r on r.id in (a.vehicle_id, a.sponsor_id, a.client_id)`,
  'core.client': sql`select id, name, null from core.client`,
  'core.lp_commitment': sql`select l.id, c.name || ' in ' || v.name, l.commitment_date
    from core.lp_commitment l join core.client c on c.id = l.client_id join core.vehicle v on v.id = l.vehicle_id`,
  'core.fund_holding': sql`select h.id, c.name || ' in ' || f.name, null
    from core.fund_holding h
    join company c on c.id = h.portfolio_company_id
    join fund f on f.id = h.sponsor_fund_id`,
  'mon.fund_holding_value': sql`select x.id, c.name || ' in ' || f.name, x.as_of
    from mon.fund_holding_value x
    join company c on c.id = x.portfolio_company_id
    join fund f on f.id = x.sponsor_fund_id`,
  'mon.cash_flow': sql`select x.id, p.name || ' in ' || p.vehicle, x.flow_date
    from mon.cash_flow x join place p on p.id = coalesce(x.commitment_id, x.investment_id)`,
  'mon.position_statement': sql`select x.id, p.name || ' in ' || p.vehicle, x.as_of
    from mon.position_statement x join place p on p.id = coalesce(x.commitment_id, x.investment_id)`,
  'mon.capital_notice': sql`select x.id, p.name || ' in ' || p.vehicle, x.due_date
    from mon.capital_notice x join place p on p.id = coalesce(x.commitment_id, x.investment_id)`,
  'mon.trade_ticket': sql`select x.id, p.name || ' in ' || p.vehicle, n.due_date
    from mon.trade_ticket x join mon.capital_notice n on n.id = x.capital_notice_id
    join place p on p.id = coalesce(n.commitment_id, n.investment_id)`,
  'mon.valuation': sql`select x.id, p.name || ' in ' || p.vehicle, x.period_end
    from mon.valuation x join place p on p.id = x.investment_id`,
  'mon.valuation_approval': sql`select x.id, p.name || ' in ' || p.vehicle, v.period_end
    from mon.valuation_approval x
    join mon.valuation v on v.id = x.valuation_id join place p on p.id = v.investment_id`,
  'mon.valuation_suggestion': sql`select x.id, p.name || ' in ' || p.vehicle, x.period_end
    from mon.valuation_suggestion x join place p on p.id = x.investment_id`,
  'mon.quarterly_performance': sql`select x.id, p.name || ' in ' || p.vehicle, x.period_end
    from mon.quarterly_performance x join place p on p.id = x.investment_id`,
  'mon.underwriting_case': sql`select x.id, p.name || ' in ' || p.vehicle, x.case_date
    from mon.underwriting_case x join place p on p.id = x.investment_id`,
  'mon.underwriting_case_point': sql`select x.id, p.name || ' in ' || p.vehicle, x.period_end
    from mon.underwriting_case_point x
    join mon.underwriting_case u on u.id = x.case_id join place p on p.id = u.investment_id`,
  'mon.pacing_plan': sql`select x.id, v.name || ', ' || x.year, null
    from mon.pacing_plan x join core.vehicle v on v.id = x.vehicle_id`,
  'mon.security_class': sql`select x.id, x.short_name || ' of ' || p.name || ' in ' || p.vehicle, null
    from mon.security_class x join place p on p.id = x.investment_id`,
  'mon.security_class_version': sql`select x.id, c.short_name || ' of ' || p.name || ' in ' || p.vehicle, x.effective_from
    from mon.security_class_version x
    join mon.security_class c on c.id = x.class_id join place p on p.id = x.investment_id`,
  'mon.security_right': sql`select x.id, c.short_name || ' of ' || p.name || ' in ' || p.vehicle, null
    from mon.security_right x
    join mon.security_class c on c.id = x.security_class_id join place p on p.id = x.investment_id`,
  'mon.holding_movement': sql`select x.id, c.short_name || ' of ' || p.name || ' in ' || p.vehicle, x.movement_date
    from mon.holding_movement x
    join mon.security_class c on c.id = x.security_class_id join place p on p.id = x.investment_id`,
  'mon.capital_table': sql`select x.id, p.name || ' in ' || p.vehicle, x.as_of_date
    from mon.capital_table x join place p on p.id = x.investment_id`,
  'mon.capital_table_line': sql`select x.id, c.short_name || ' of ' || p.name || ' in ' || p.vehicle, t.as_of_date
    from mon.capital_table_line x join mon.capital_table t on t.id = x.capital_table_id
    join mon.security_class c on c.id = x.security_class_id join place p on p.id = t.investment_id`,
  'mon.class_list_statement': sql`select x.id, p.name || ' in ' || p.vehicle, null
    from mon.class_list_statement x join place p on p.id = x.investment_id`,
  'mon.capital_event': sql`select x.id, concat_ws(' of ', c.short_name, p.name || ' in ' || p.vehicle), x.event_date
    from mon.capital_event x
    left join mon.security_class c on c.id = x.security_class_id join place p on p.id = x.investment_id`,
  'mon.vehicle_interest': sql`select x.id, p.name || ' in ' || p.vehicle, x.as_of_date
    from mon.vehicle_interest x join place p on p.id = x.investment_id`,
  'deal.opportunity': sql`select id, name, null from deal.opportunity`,
  'deal.opportunity_stage_history': sql`select x.id, o.name, null
    from deal.opportunity_stage_history x join deal.opportunity o on o.id = x.opportunity_id`,
  'deal.diligence_task': sql`select x.id, x.title || ', ' || o.name, x.due_date
    from deal.diligence_task x join deal.opportunity o on o.id = x.opportunity_id`,
  // A share is of a deal, or of the position it became.
  'deal.allocation': sql`select x.id, v.name || ' in ' || coalesce(o.name, p.name), null
    from deal.allocation x join core.vehicle v on v.id = x.vehicle_id
    left join deal.opportunity o on o.id = x.opportunity_id
    left join place p on p.id = x.investment_id where coalesce(o.name, p.name) is not null`,
  'rel.contact': sql`select id, full_name, null from rel.contact`,
  'rel.interaction': sql`select x.id, initcap(x.type) || ' with ' || s.name, (x.occurred_at at time zone 'UTC')::date
    from rel.interaction x join core.sponsor s on s.id = x.sponsor_id`,
  // By the call they were on: who they are stands on its page.
  'rel.interaction_attendee': sql`select x.id, initcap(i.type) || ' with ' || s.name, (i.occurred_at at time zone 'UTC')::date
    from rel.interaction_attendee x
    join rel.interaction i on i.id = x.interaction_id join core.sponsor s on s.id = i.sponsor_id`,
  'doc.document': sql`select id, file_name, null from doc.document`,
  'doc.expected_document': sql`select x.id, w.name, x.period_end
    from doc.expected_document x join (
      select id, name || ' in ' || vehicle as name from place
      union all select id, name from fund) w on w.id in (x.investment_id, x.sponsor_fund_id)`,
  'doc.paper_pair': sql`select x.id, a.file_name || ' and ' || b.file_name, null
    from doc.paper_pair x join doc.document a on a.id = x.later_id join doc.document b on b.id = x.earlier_id`,
  'ops.task': sql`select id, title, due_date from ops.task`,
  'ops.data_exception': sql`select id, 'Rule ' || rule_id, (created_at at time zone 'UTC')::date from ops.data_exception`,
  'stg.intake_file': sql`select id, file_name, null from stg.intake_file`,
  'rpt.package': sql`select p.id, c.name, p.period_end from rpt.package p join core.client c on c.id = p.client_id`,
  weekly_issue: sql`select id, 'Weekly report', as_of from rpt.weekly_issue`,
};

/** Whether an event about this entity can be said to be of a record by its name. */
export const isNamed = (entity: string): boolean => Object.hasOwn(NAMES, entity);

/** The records to be named, each with the entity its event names it by; null where nothing says it. */
export type Asked = ReadonlyMap<string, string | null>;
type Named = Map<string, NonNullable<AuditEventRow['record']>>;

/** An id is a record's own in the whole database: a table that has no name here has none to look for. */
const canBeNamed = (entity: string | null): boolean =>
  entity === null || isNamed(entity) || !entity.includes('.');

/**
 * The records of these entities, or of every one where an id comes without. A page is about a few,
 * and a statement over all tables of the book takes longer to plan than the rest of the page to make.
 */
function recordsAmong(entities: readonly (string | null)[]): SQL {
  const known = [...new Set(entities)].map((entity) => NAMES[entity ?? '']);
  const from = known.some((one) => one === undefined) ? Object.values(NAMES) : known;
  return sql`record (id, name, day) as (select null::uuid, null::text, null::date where false
    union all ${sql.join(from, sql` union all `)})`;
}

async function namesNow(tx: Tx, asked: Asked, hidden: ReadonlySet<string>): Promise<Named> {
  if (asked.size === 0) return new Map();
  const id = sql`record.id`;
  const { rows } = await tx.execute<{ id: string; name: string; day: string | null }>(
    sql`with hidden as materialized (select unnest(${asArray(hidden)}::uuid[]) as id),
      ${OPEN_TO_READ}, ${PLACES}, ${recordsAmong([...asked.values()])}
      select id::text, name, day::text from record where ${inArray(id, [...asked.keys()])}`,
  );
  return new Map(rows.map(({ id: of, name, day }) => [of, { name, date: day }]));
}

/**
 * The records of these ids as the reader may read them. One that an approved correction took out of
 * the book is named too, and marked: the trail is the one place that says what it was (decision 0041
 * D39). It is told to whoever could read it while it was in the book, since every other rule of its
 * table still asks (pb.reads_what_left, migration 0092).
 */
export async function recordsOf(tx: Tx, ids: Asked): Promise<Named> {
  const asked: Asked = new Map([...ids].filter(([, entity]) => canBeNamed(entity)));
  if (asked.size === 0) return new Map();
  const hidden = await companiesPastWalls(tx);
  const named = await namesNow(tx, asked, hidden);
  const unnamed = new Map([...asked].filter(([id]) => !named.has(id)));
  if (unnamed.size === 0) return named;
  // One that a join closed is told to whoever may read the one it was joined with.
  const now = await standsNowFor(tx, unnamed.keys());
  const stands = [...now].map(([closed, stays]) => [stays, asked.get(closed) ?? null] as const);
  const ask = (setting: 'on' | ''): Promise<unknown> =>
    tx.execute(sql`select set_config('app.what_left', ${setting}, true)`);
  await ask('on');
  const past = new Set([...hidden, ...(await companiesPastWalls(tx))]);
  const left = await namesNow(tx, new Map([...stands, ...unnamed]), past);
  await ask('');
  for (const id of unnamed.keys()) {
    const record = left.get(id);
    if (record !== undefined && left.has(now.get(id) ?? id))
      named.set(id, { ...record, takenOut: true });
  }
  return named;
}

const text = (value: unknown): string | null | undefined =>
  value === null
    ? null
    : typeof value === 'string'
      ? value
      : typeof value === 'number' || typeof value === 'boolean'
        ? String(value)
        : undefined;

type Facts = Record<string, unknown>;
const isFacts = (value: unknown): value is Facts =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** One fact, when both of its values can be said and they differ. */
function changeOf(
  about: Pick<AuditChange, 'field' | 'on'>,
  before: unknown,
  after: unknown,
): AuditChange[] {
  const [was, is] = [text(before), text(after)];
  return was === undefined || is === undefined || was === is
    ? []
    : [{ ...about, before: was, after: is }];
}

/** What differs between two images kept under one name, each fact as `ticket.state`. */
const between = (name: string, before: Facts, after: Facts, on: { on?: string }): AuditChange[] =>
  [...new Set([...Object.keys(before), ...Object.keys(after)])].flatMap((fact) =>
    changeOf({ field: `${name}.${fact}`, ...on }, before[fact] ?? null, after[fact] ?? null),
  );

/** The figures of a plan by the date each line is for. */
const byDate = (lines: readonly unknown[]): Map<string, Facts> =>
  new Map(
    lines
      .filter(isFacts)
      .flatMap(({ periodEnd, ...figures }) =>
        typeof periodEnd === 'string' ? [[periodEnd, figures] as const] : [],
      ),
  );

/**
 * The facts an event keeps with their old value and their new: one by one, `{ field: { before,
 * after } }`, or as two images under one name, as a notice keeps its ticket and a base case its
 * terms and the lines of its plan.
 */
export function changesIn(details: unknown): AuditChange[] {
  if (!isFacts(details)) return [];
  return Object.entries(details).flatMap(([field, kept]) => {
    if (!isFacts(kept)) return [];
    const { before, after } = kept;
    if (isFacts(before) && isFacts(after)) return between(field, before, after, {});
    if (!Array.isArray(before) || !Array.isArray(after)) return changeOf({ field }, before, after);
    const [was, is] = [byDate(before), byDate(after)];
    return [...new Set([...was.keys(), ...is.keys()])]
      .sort()
      .flatMap((on) => between(field, was.get(on) ?? {}, is.get(on) ?? {}, { on }));
  });
}

const A_UUID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
export const isAnId = (value: string | null): value is string =>
  value !== null && A_UUID.test(value);

/** The two records an event about a join names (join/write.ts), for the way to their page. */
export function pairIn(action: string, details: unknown): Pick<AuditEventRow, 'pair'> {
  if (!action.startsWith('record.') || !isFacts(details)) return {};
  const { kind, staysId: stays, leavesId: leaves } = details;
  const pair = recordPair.safeParse({ kind, stays, leaves });
  return pair.success ? { pair: pair.data } : {};
}
