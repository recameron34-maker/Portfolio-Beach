import { inArray, sql } from 'drizzle-orm';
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

const RECORDS = sql`record as not materialized (
  select id, concat_ws(' ', number, name) as name, null::date as day from place where number is not null
  union all select id, name || ' in ' || vehicle, null from place where number is null
  union all select id, name, null from core.vehicle
  union all select id, name, null from core.sponsor
  union all select id, name, null from core.sponsor_fund
  union all select id, name, null from core.portfolio_company
  union all select id, name, null from core.client
  union all select l.id, c.name || ' in ' || v.name, l.commitment_date
    from core.lp_commitment l join core.client c on c.id = l.client_id join core.vehicle v on v.id = l.vehicle_id
  union all select h.id, c.name || ' in ' || f.name, null
    from core.fund_holding h
    join core.portfolio_company c on c.id = h.portfolio_company_id
    join core.sponsor_fund f on f.id = h.sponsor_fund_id
  union all select x.id, c.name || ' in ' || f.name, x.as_of
    from mon.fund_holding_value x
    join core.portfolio_company c on c.id = x.portfolio_company_id
    join core.sponsor_fund f on f.id = x.sponsor_fund_id
  union all select x.id, p.name || ' in ' || p.vehicle, x.flow_date
    from mon.cash_flow x join place p on p.id = coalesce(x.commitment_id, x.investment_id)
  union all select x.id, p.name || ' in ' || p.vehicle, x.as_of
    from mon.position_statement x join place p on p.id = coalesce(x.commitment_id, x.investment_id)
  union all select x.id, p.name || ' in ' || p.vehicle, x.due_date
    from mon.capital_notice x join place p on p.id = coalesce(x.commitment_id, x.investment_id)
  union all select x.id, p.name || ' in ' || p.vehicle, x.period_end
    from mon.valuation x join place p on p.id = x.investment_id
  union all select x.id, p.name || ' in ' || p.vehicle, x.period_end
    from mon.quarterly_performance x join place p on p.id = x.investment_id
  union all select x.id, p.name || ' in ' || p.vehicle, x.case_date
    from mon.underwriting_case x join place p on p.id = x.investment_id
  union all select x.id, v.name || ', ' || x.year, null
    from mon.pacing_plan x join core.vehicle v on v.id = x.vehicle_id
  union all select x.id, x.short_name || ' of ' || p.name || ' in ' || p.vehicle, null
    from mon.security_class x join place p on p.id = x.investment_id
  union all select x.id, c.short_name || ' of ' || p.name || ' in ' || p.vehicle, x.effective_from
    from mon.security_class_version x
    join mon.security_class c on c.id = x.class_id join place p on p.id = x.investment_id
  union all select x.id, c.short_name || ' of ' || p.name || ' in ' || p.vehicle, null
    from mon.security_right x
    join mon.security_class c on c.id = x.security_class_id join place p on p.id = x.investment_id
  union all select x.id, c.short_name || ' of ' || p.name || ' in ' || p.vehicle, x.movement_date
    from mon.holding_movement x
    join mon.security_class c on c.id = x.security_class_id join place p on p.id = x.investment_id
  union all select x.id, p.name || ' in ' || p.vehicle, x.as_of_date
    from mon.capital_table x join place p on p.id = x.investment_id
  union all select x.id, p.name || ' in ' || p.vehicle, null
    from mon.class_list_statement x join place p on p.id = x.investment_id
  union all select id, name, null from deal.opportunity
  union all select id, full_name, null from rel.contact
  union all select id, file_name, null from doc.document
  union all select id, file_name, null from stg.intake_file
  union all select p.id, c.name, p.period_end from rpt.package p join core.client c on c.id = p.client_id
  union all select id, 'Weekly report', as_of from rpt.weekly_issue
)`;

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
