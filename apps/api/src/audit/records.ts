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
  union all select id, name, null from deal.opportunity
  union all select id, full_name, null from rel.contact
  union all select id, file_name, null from doc.document
  union all select x.id, d.file_name, x.period_end
    from doc.extraction_run x join doc.document d on d.id = x.document_id
  union all select x.id, p.name || ' in ' || p.vehicle, x.period_end
    from mon.valuation_suggestion x join place p on p.id = x.investment_id
  union all select id, counterparty_name, null from mon.wire_instruction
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

/** Of a list that was taken away: which one, how many rows, and the hash of an evidence file. */
export function takenIn(action: string, details: unknown): AuditEventRow['taken'] {
  if (action !== 'list.export' || typeof details !== 'object' || details === null) return null;
  const { list, rows, sha256 } = details as Record<string, unknown>;
  return typeof list === 'string' && typeof rows === 'number'
    ? { list, rows, sha256: typeof sha256 === 'string' ? sha256 : null }
    : null;
}
