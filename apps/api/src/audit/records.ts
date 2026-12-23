import { inArray, sql } from 'drizzle-orm';
import type { AnyColumn, SQL } from 'drizzle-orm';
import type { AuditChange, AuditEventRow } from '@pb/contracts';
import type { Tx } from '@pb/db';
import { namesHold } from '../common/text-search.js';

/*
 * What the record of an event is called, so the trail reads "Trial Cedar Holdings in Vehicle A"
 * and not an id. Every name is read from the record itself, as the person who asks: row-level
 * security leaves out what they may not open (SEC-5.3), and then the event says what was done and
 * by whom, never to what. An id is a record's own in the whole database, so one query answers a
 * page of events about anything.
 */

/** A position or a fund account by its id, with the name and the vehicle its page shows. */
const PLACES = sql`place as not materialized (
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
 * What a record is called, and its day where records share a name, by the entity its events name.
 * The day of a moment is that of UTC, in which the trail tells every time.
 */
const NAMES: Readonly<Record<string, SQL>> = {
  'core.investment': sql`select id, concat_ws(' ', number, name) as name, null::date as day from place where number is not null`,
  'core.commitment': sql`select id, name || ' in ' || vehicle, null from place where number is null`,
  'core.app_user': sql`select id, display_name, null from core.app_user`,
  'core.vehicle': sql`select id, name, null from core.vehicle`,
  'core.sponsor': sql`select id, name, null from core.sponsor`,
  'core.sponsor_fund': sql`select id, name, null from core.sponsor_fund`,
  'core.portfolio_company': sql`select id, name, null from core.portfolio_company`,
  'core.client': sql`select id, name, null from core.client`,
  'core.lp_commitment': sql`select l.id, c.name || ' in ' || v.name, l.commitment_date
    from core.lp_commitment l join core.client c on c.id = l.client_id join core.vehicle v on v.id = l.vehicle_id`,
  'core.fund_holding': sql`select h.id, c.name || ' in ' || f.name, null
    from core.fund_holding h
    join core.portfolio_company c on c.id = h.portfolio_company_id
    join core.sponsor_fund f on f.id = h.sponsor_fund_id`,
  'mon.fund_holding_value': sql`select x.id, c.name || ' in ' || f.name, x.as_of
    from mon.fund_holding_value x
    join core.portfolio_company c on c.id = x.portfolio_company_id
    join core.sponsor_fund f on f.id = x.sponsor_fund_id`,
  'mon.cash_flow': sql`select x.id, p.name || ' in ' || p.vehicle, x.flow_date
    from mon.cash_flow x join place p on p.id = coalesce(x.commitment_id, x.investment_id)`,
  'mon.position_statement': sql`select x.id, p.name || ' in ' || p.vehicle, x.as_of
    from mon.position_statement x join place p on p.id = coalesce(x.commitment_id, x.investment_id)`,
  'mon.capital_notice': sql`select x.id, p.name || ' in ' || p.vehicle, x.due_date
    from mon.capital_notice x join place p on p.id = coalesce(x.commitment_id, x.investment_id)`,
  'mon.valuation': sql`select x.id, p.name || ' in ' || p.vehicle, x.period_end
    from mon.valuation x join place p on p.id = x.investment_id`,
  'mon.quarterly_performance': sql`select x.id, p.name || ' in ' || p.vehicle, x.period_end
    from mon.quarterly_performance x join place p on p.id = x.investment_id`,
  'mon.valuation_suggestion': sql`select x.id, p.name || ' in ' || p.vehicle, x.period_end
    from mon.valuation_suggestion x join place p on p.id = x.investment_id`,
  'mon.wire_instruction': sql`select id, counterparty_name, null from mon.wire_instruction`,
  'mon.underwriting_case': sql`select x.id, p.name || ' in ' || p.vehicle, x.case_date
    from mon.underwriting_case x join place p on p.id = x.investment_id`,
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
  'mon.class_list_statement': sql`select x.id, p.name || ' in ' || p.vehicle, null
    from mon.class_list_statement x join place p on p.id = x.investment_id`,
  'deal.opportunity': sql`select id, name, null from deal.opportunity`,
  'rel.contact': sql`select id, full_name, null from rel.contact`,
  'rel.interaction': sql`select x.id, initcap(x.type) || ' with ' || s.name, (x.occurred_at at time zone 'UTC')::date
    from rel.interaction x join core.sponsor s on s.id = x.sponsor_id`,
  'doc.document': sql`select id, file_name, null from doc.document`,
  'doc.extraction_run': sql`select x.id, d.file_name, x.period_end
    from doc.extraction_run x join doc.document d on d.id = x.document_id`,
  'stg.intake_file': sql`select id, file_name, null from stg.intake_file`,
  'rpt.package': sql`select p.id, c.name, p.period_end from rpt.package p join core.client c on c.id = p.client_id`,
  'ops.task': sql`select id, title, due_date from ops.task`,
  'ops.schedule_entry': sql`select id, coalesce(title, 'Time away'), first_day from ops.schedule_entry`,
  weekly_issue: sql`select id, 'Weekly report', as_of from rpt.weekly_issue`,
};

const RECORDS = sql`record as not materialized (${sql.join(Object.values(NAMES), sql` union all `)})`;

/** Whether an event about this entity can be said to be of a record by its name. */
export const isNamed = (entity: string): boolean => Object.hasOwn(NAMES, entity);

export async function recordsOf(
  tx: Tx,
  ids: readonly string[],
): Promise<Map<string, NonNullable<AuditEventRow['record']>>> {
  const named = new Map<string, NonNullable<AuditEventRow['record']>>();
  if (ids.length === 0) return named;
  const id = sql`record.id`;
  const { rows } = await tx.execute<{ id: string; name: string; day: string | null }>(
    sql`with ${PLACES}, ${RECORDS} select id::text, name, day::text from record where ${inArray(id, [...ids])}`,
  );
  for (const { id: of, name, day } of rows) named.set(of, { name, date: day });
  return named;
}

/** Whether there is a record of this kind by this id, for the person who asks. */
export async function isOnRecord(tx: Tx, entity: string, id: string): Promise<boolean> {
  const named = NAMES[entity];
  if (named === undefined) throw new Error(`a record of ${entity} has no name here`);
  const { rows } = await tx.execute(
    sql`with ${PLACES} select 1 from (${named}) as record (id, name, day) where record.id = ${id}`,
  );
  return rows.length > 0;
}

/** Whether the record of an event has every word of a search in its name, for the person who asks. */
export const recordHolds = (entityId: AnyColumn, search: string): SQL =>
  sql`${entityId} in (with ${PLACES}, ${RECORDS} select id from record where ${namesHold([sql`record.name`], search)})`;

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

/** Of a list that was taken away: which one, how many rows, and the hash of an evidence file. */
export function takenIn(action: string, details: unknown): AuditEventRow['taken'] {
  if (action !== 'list.export' || typeof details !== 'object' || details === null) return null;
  const { list, rows, sha256 } = details as Record<string, unknown>;
  return typeof list === 'string' && typeof rows === 'number'
    ? { list, rows, sha256: typeof sha256 === 'string' ? sha256 : null }
    : null;
}
