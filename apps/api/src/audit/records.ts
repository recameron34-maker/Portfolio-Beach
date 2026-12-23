import { inArray, sql } from 'drizzle-orm';
import type { SQL } from 'drizzle-orm';
import type { AuditChange, AuditEventRow } from '@pb/contracts';
import type { Tx } from '@pb/db';
import { inChunks } from '../common/batch.js';
import { namesHold } from '../common/text-search.js';

/*
 * What the record of an event is called, so the trail reads "Trial Cedar Holdings in Vehicle A"
 * and not an id. Every name is read from the record itself, as the person who asks: row-level
 * security leaves out what they may not open (SEC-5.3), and then the event says what was done and
 * by whom, never to what. An id is a record's own in the whole database, so it is looked for among
 * all of the kinds.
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

/** A closing by the deal it is of, or by the position where it is of none, as its own read rule goes. */
const CLOSINGS = sql`closed as not materialized (
  select x.id, o.name from deal.closing x join deal.opportunity o on o.id = x.opportunity_id
  union all
  select x.id, p.name || ' in ' || p.vehicle from deal.closing x join place p on p.id = x.investment_id
   where x.opportunity_id is null
)`;

/**
 * What a record is called, and its day where records share a name, by the entity its events name.
 * The day of a moment is that of UTC, in which the trail tells every time.
 */
const NAMES = {
  'core.investment': sql`select id, concat_ws(' ', number, name), null from place where number is not null`,
  'core.commitment': sql`select id, name || ' in ' || vehicle, null from place where number is null`,
  'core.app_user': sql`select id, display_name, null from core.app_user`,
  'core.vehicle': sql`select id, name, null from core.vehicle`,
  'core.sponsor': sql`select id, name, null from core.sponsor`,
  'core.sponsor_fund': sql`select id, name, null from core.sponsor_fund`,
  'core.portfolio_company': sql`select id, name, null from core.portfolio_company`,
  'core.client': sql`select id, name, null from core.client`,
  'core.restricted_name': sql`select id, name, null from core.restricted_name`,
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
  'mon.underwriting_case_point': sql`select x.id, p.name || ' in ' || p.vehicle, x.period_end
    from mon.underwriting_case_point x
    join mon.underwriting_case c on c.id = x.case_id join place p on p.id = c.investment_id`,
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
  'mon.trade_ticket': sql`select x.id, p.name || ' in ' || p.vehicle, x.funding_date
    from mon.trade_ticket x
    join mon.capital_notice n on n.id = x.capital_notice_id
    join place p on p.id = coalesce(n.commitment_id, n.investment_id)`,
  'mon.realization_outlook': sql`select x.id, p.name || ' in ' || p.vehicle, null
    from mon.realization_outlook x join place p on p.id = x.investment_id`,
  'mon.deal_change_request': sql`select x.id, p.name || ' in ' || p.vehicle, x.effective_date
    from mon.deal_change_request x join place p on p.id = x.investment_id`,
  'deal.opportunity': sql`select id, name, null from deal.opportunity`,
  'deal.diligence_task': sql`select x.id, x.title || ', ' || o.name, x.due_date
    from deal.diligence_task x join deal.opportunity o on o.id = x.opportunity_id`,
  'deal.pass_follow_up': sql`select x.id, o.name, x.known_on
    from deal.pass_follow_up x join deal.opportunity o on o.id = x.opportunity_id`,
  'deal.conflict_check': sql`select x.id, o.name, (x.created_at at time zone 'UTC')::date
    from deal.conflict_check x join deal.opportunity o on o.id = x.opportunity_id`,
  'deal.background_check': sql`select x.id, o.name || ', ' || case x.subject_kind
      when 'company' then x.company_name when 'sponsor' then s.name
      else coalesce(k.full_name, 'a contact of ' || s.name) end, x.made_on
    from deal.background_check x join deal.opportunity o on o.id = x.opportunity_id
    join core.sponsor s on s.id = o.sponsor_id left join rel.contact k on k.id = x.contact_id`,
  'deal.paper_part': sql`select x.id, o.name || ', ' || replace(x.part, '_', ' '), null
    from deal.paper_part x join deal.opportunity o on o.id = x.opportunity_id`,
  'deal.paper': sql`select x.id, o.name || ', version ' || x.version, (x.created_at at time zone 'UTC')::date
    from deal.paper x join deal.opportunity o on o.id = x.opportunity_id`,
  // Who sat on it from then on.
  'deal.committee': sql`select x.id, coalesce((select string_agg(u.display_name, ', ' order by u.display_name)
      from core.app_user u where u.id = any (x.members)), 'No members'), (x.created_at at time zone 'UTC')::date
    from deal.committee x`,
  'deal.ic_vote': sql`select x.id, o.name, (x.created_at at time zone 'UTC')::date
    from deal.ic_vote x join deal.opportunity o on o.id = x.opportunity_id`,
  'deal.ic_decision': sql`select x.id, o.name, x.decision_date
    from deal.ic_decision x join deal.opportunity o on o.id = x.opportunity_id`,
  'deal.split': sql`select x.id, o.name || ', version ' || x.version, null
    from deal.split x join deal.opportunity o on o.id = x.opportunity_id`,
  'deal.closing': sql`select id, name, null from closed`,
  'deal.closing_item': sql`select x.id, x.label || ', ' || c.name, null
    from deal.closing_item x join closed c on c.id = x.closing_id`,
  'deal.closing_confirmation': sql`select x.id, c.name, x.closed_on
    from deal.closing_confirmation x join closed c on c.id = x.closing_id`,
  'deal.legal_term': sql`select x.id, t.label || ', ' || c.name, null
    from deal.legal_term x
    join closed c on c.id = x.closing_id join core.taxonomy_term t on t.code = x.term_type`,
  'rel.contact': sql`select id, full_name, null from rel.contact`,
  'rel.interaction': sql`select x.id, initcap(x.type) || ' with ' || s.name, (x.occurred_at at time zone 'UTC')::date
    from rel.interaction x join core.sponsor s on s.id = x.sponsor_id`,
  'doc.document': sql`select id, file_name, null from doc.document`,
  'doc.extraction_run': sql`select x.id, d.file_name, x.period_end
    from doc.extraction_run x join doc.document d on d.id = x.document_id`,
  // One reminder asks for many papers, and its event is about the sending.
  'doc.expected_reminder': sql`select distinct x.sending_id, s.name, x.sent_on
    from doc.expected_reminder x join core.sponsor s on s.id = x.sponsor_id`,
  'stg.intake_file': sql`select id, file_name, null from stg.intake_file`,
  'stg.extracted_value': sql`select x.id, x.field || ' in ' || d.file_name, r.period_end
    from stg.extracted_value x
    join doc.extraction_run r on r.id = x.run_id join doc.document d on d.id = r.document_id`,
  'rpt.package': sql`select p.id, c.name, p.period_end from rpt.package p join core.client c on c.id = p.client_id`,
  // Never to whom it was sent: a recipient is personal data, and the trail keeps none (docs/03).
  'rpt.distribution_log': sql`select x.id, c.name, x.sent_on
    from rpt.distribution_log x
    join rpt.package p on p.id = x.package_id join core.client c on c.id = p.client_id`,
  'rpt.approved_statistic': sql`select id, name, as_of from rpt.approved_statistic`,
  'rpt.disclosure': sql`select id, code || ', version ' || version, null from rpt.disclosure`,
  'ops.task': sql`select id, title, due_date from ops.task`,
  'ops.schedule_entry': sql`select id, coalesce(title, 'Time away'), first_day from ops.schedule_entry`,
  'ops.comment': sql`select x.id, 'Comment by ' || u.display_name, (x.created_at at time zone 'UTC')::date
    from ops.comment x join core.app_user u on u.id = x.created_by`,
  'ops.data_exception': sql`select id, 'Rule ' || rule_id, (created_at at time zone 'UTC')::date from ops.data_exception`,
  'ops.job': sql`select id, 'Batch of documents', (created_at at time zone 'UTC')::date from ops.job`,
  'ops.kept_view': sql`select id, name, null from ops.kept_view`,
  weekly_issue: sql`select id, 'Weekly report', as_of from rpt.weekly_issue`,
} satisfies Readonly<Record<string, SQL>>;

/** What an event can be about by its id. The type of an event asks for one of these (db.service.ts). */
export type NamedKind = keyof typeof NAMES;

/** What the queries of NAMES read from. */
const SHARED = sql`${PLACES}, ${CLOSINGS}`;
/** Of no kind: it gives the names and the types of what the queries of NAMES answer. */
const NO_RECORD = sql`select null::uuid as id, null as name, null::date as day where false`;

/**
 * Every record with its name, some kinds at a time. The database takes ten times as long to plan
 * one question over all of the kinds as to plan one for each part, so each part is asked by itself.
 */
const KINDS_AT_ONCE = 12;
const PARTS = inChunks(Object.values(NAMES), KINDS_AT_ONCE).map(
  (names) =>
    sql`with ${SHARED}, record as not materialized (${sql.join([NO_RECORD, ...names], sql` union all `)})`,
);

export const isNamed = (entity: string): entity is NamedKind => Object.hasOwn(NAMES, entity);

export async function recordsOf(
  tx: Tx,
  ids: readonly string[],
): Promise<Map<string, NonNullable<AuditEventRow['record']>>> {
  const named = new Map<string, NonNullable<AuditEventRow['record']>>();
  const asked = new Set(ids);
  for (const part of PARTS) {
    if (named.size === asked.size) break;
    const { rows } = await tx.execute<{ id: string; name: string; day: string | null }>(
      sql`${part} select id::text, name, day::text from record where ${inArray(sql`record.id`, [...asked])}`,
    );
    for (const { id, name, day } of rows) named.set(id, { name, date: day });
  }
  return named;
}

/** Whether there is a record of this kind by this id, for the person who asks. */
export async function isOnRecord(tx: Tx, entity: NamedKind, id: string): Promise<boolean> {
  const { rows } = await tx.execute(
    sql`with ${SHARED} select 1 from (${NAMES[entity]}) as record (id, name, day) where record.id = ${id}`,
  );
  return rows.length > 0;
}

/** The records whose name has every word of a search, for the person who asks. */
export async function recordsHolding(tx: Tx, search: string): Promise<string[]> {
  const holds = namesHold([sql`record.name`], search);
  const found: string[] = [];
  for (const part of PARTS) {
    const { rows } = await tx.execute<{ id: string }>(
      sql`${part} select id::text from record where ${holds}`,
    );
    for (const { id } of rows) found.push(id);
  }
  return found;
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

/** A record, or a part of one, as it was or is; null where it was not there. */
type Image = Facts | null;
const isImage = (value: unknown): value is Image => value === null || isFacts(value);

/** What differs between two images. A part of a record has its name before each fact: `ticket.state`. */
const between = (part: string, before: Image, after: Image, on: { on?: string }): AuditChange[] =>
  [...new Set([before, after].flatMap((image) => Object.keys(image ?? {})))].flatMap((fact) =>
    changeOf({ field: `${part}${fact}`, ...on }, before?.[fact] ?? null, after?.[fact] ?? null),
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
 * The facts an event keeps with their old value and their new, in each way a writer keeps them: two
 * images of the record itself, as a promoted quarter does; one by one, `{ field: { before, after }
 * }`; or two images under one name, as a notice keeps its ticket and a base case its terms and the
 * lines of its plan.
 */
export function changesIn(details: unknown): AuditChange[] {
  if (!isFacts(details)) return [];
  const own =
    isImage(details.before) && isImage(details.after)
      ? between('', details.before, details.after, {})
      : [];
  const named = Object.entries(details).flatMap(([field, kept]) => {
    if (!isFacts(kept)) return [];
    const { before, after } = kept;
    if (isImage(before) && isImage(after)) return between(`${field}.`, before, after, {});
    if (!Array.isArray(before) || !Array.isArray(after)) return changeOf({ field }, before, after);
    const [was, is] = [byDate(before), byDate(after)];
    return [...new Set([...was.keys(), ...is.keys()])]
      .sort()
      .flatMap((on) => between(`${field}.`, was.get(on) ?? null, is.get(on) ?? null, { on }));
  });
  return [...own, ...named];
}

/** Of a list that was taken away: which one, how many rows, and the hash of an evidence file. */
export function takenIn(action: string, details: unknown): AuditEventRow['taken'] {
  if (action !== 'list.export' || typeof details !== 'object' || details === null) return null;
  const { list, rows, sha256 } = details as Record<string, unknown>;
  return typeof list === 'string' && typeof rows === 'number'
    ? { list, rows, sha256: typeof sha256 === 'string' ? sha256 : null }
    : null;
}
