import { inArray, sql } from 'drizzle-orm';
import type { SQL } from 'drizzle-orm';
import type { AuditChange, AuditEventRow } from '@pb/contracts';
import type { Tx } from '@pb/db';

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

/** What a record is called, and its day where records share a name, by the entity its events name. */
const NAMES: Readonly<Record<string, SQL>> = {
  'core.investment': sql`select id, concat_ws(' ', number, name) as name, null::date as day from place where number is not null`,
  'core.commitment': sql`select id, name || ' in ' || vehicle, null from place where number is null`,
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
  'mon.underwriting_case': sql`select x.id, p.name || ' in ' || p.vehicle, x.case_date
    from mon.underwriting_case x join place p on p.id = x.investment_id`,
  'deal.opportunity': sql`select id, name, null from deal.opportunity`,
  'rel.contact': sql`select id, full_name, null from rel.contact`,
  'rel.interaction': sql`select x.id, initcap(x.type) || ' with ' || s.name, (x.occurred_at at time zone 'UTC')::date
    from rel.interaction x join core.sponsor s on s.id = x.sponsor_id`,
  'doc.document': sql`select id, file_name, null from doc.document`,
  'stg.intake_file': sql`select id, file_name, null from stg.intake_file`,
  'rpt.package': sql`select p.id, c.name, p.period_end from rpt.package p join core.client c on c.id = p.client_id`,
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

const text = (value: unknown): string | null | undefined =>
  value === null
    ? null
    : typeof value === 'string'
      ? value
      : typeof value === 'number' || typeof value === 'boolean'
        ? String(value)
        : undefined;

/** The facts an event keeps with their old value and their new, `{ field: { before, after } }`. */
export function changesIn(details: unknown): AuditChange[] {
  if (typeof details !== 'object' || details === null) return [];
  const changes: AuditChange[] = [];
  for (const [field, kept] of Object.entries(details as Record<string, unknown>)) {
    if (typeof kept !== 'object' || kept === null) continue;
    const { before, after } = kept as { before?: unknown; after?: unknown };
    const [was, is] = [text(before), text(after)];
    if (was !== undefined && is !== undefined && was !== is)
      changes.push({ field, before: was, after: is });
  }
  return changes;
}
