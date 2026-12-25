import { inArray, sql } from 'drizzle-orm';
import type { SQL } from 'drizzle-orm';
import { recordPair } from '@pb/contracts';
import type { AuditChange, AuditEventRow } from '@pb/contracts';
import type { Tx } from '@pb/db';
import { companiesPastWalls } from '../book/record.js';
import { inChunks } from '../common/batch.js';
import { namesHold } from '../common/text-search.js';
import { standsNowFor } from '../join/closed.js';
import { FUND_STAND_IN_DESCRIPTION } from '../portfolio/commitment-position.js';
import { asArray } from '../take-back/catalog.js';

/*
 * What the record of an event is called, so the trail reads "Trial Cedar Holdings in Vehicle A"
 * and not an id. Every name is read from the record itself, as the person who asks: row-level
 * security leaves out what they may not open (SEC-5.3), and then the event says what was done and
 * by whom, never to what. An id is a record's own in the whole database, so it is looked for among
 * all of the kinds.
 */

/** What a value was and is, as an event of the trail tells it. */
export interface Change {
  before: unknown;
  after: unknown;
}

/**
 * What these say is about people, or the team's own words about a client. An event names such a
 * field, and the words stay in the record and its history (SEC-9.3, decision 0041 D40).
 */
const NAMED_ONLY: Readonly<Record<string, 'all' | ReadonlySet<string>>> = {
  'core.client': new Set([
    'lookedAfterBy',
    'standIn',
    'consultant',
    'howTheyDecide',
    'note',
    'source',
  ]),
  'rel.contact': 'all',
  'rel.client_person': 'all',
  'rel.client_record': 'all',
  'rel.client_answer': 'all',
};
/** The changes of a record as its event keeps them: what each was and is, or its name alone. */
export function forTheTrail(
  table: string,
  changes: Readonly<Record<string, Change>>,
): Record<string, Change | string[]> {
  const named = NAMED_ONLY[table];
  const isNamed = (field: string): boolean => named === 'all' || named?.has(field) === true;
  const all = Object.entries(changes);
  const fields = all.flatMap(([field]) => (isNamed(field) ? [field] : []));
  return {
    ...Object.fromEntries(all.filter(([field]) => !isNamed(field))),
    ...(fields.length === 0 ? {} : { fields }),
  };
}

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

/** A closing by the deal it is of, or by the position where it is of none, as its own read rule goes. */
const CLOSINGS = sql`closed as not materialized (
  select x.id, o.name from deal.closing x join deal.opportunity o on o.id = x.opportunity_id
  union all
  select x.id, p.name || ' in ' || p.vehicle from deal.closing x join place p on p.id = x.investment_id
   where x.opportunity_id is null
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
  'core.restricted_name': sql`select id, name, null from core.restricted_name`,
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
  'core.exchange_rate': sql`select id, currency || ' in US dollars', rate_date from core.exchange_rate`,
  'mon.cash_flow': sql`select x.id, p.name || ' in ' || p.vehicle, x.flow_date
    from mon.cash_flow x join place p on p.id = coalesce(x.commitment_id, x.investment_id)`,
  'mon.position_statement': sql`select x.id, p.name || ' in ' || p.vehicle, x.as_of
    from mon.position_statement x join place p on p.id = coalesce(x.commitment_id, x.investment_id)`,
  'mon.capital_notice': sql`select x.id, p.name || ' in ' || p.vehicle, x.due_date
    from mon.capital_notice x join place p on p.id = coalesce(x.commitment_id, x.investment_id)`,
  'mon.valuation': sql`select x.id, p.name || ' in ' || p.vehicle, x.period_end
    from mon.valuation x join place p on p.id = x.investment_id`,
  'mon.valuation_approval': sql`select x.id, p.name || ' in ' || p.vehicle, v.period_end
    from mon.valuation_approval x
    join mon.valuation v on v.id = x.valuation_id join place p on p.id = v.investment_id`,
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
  'mon.trade_ticket': sql`select x.id, p.name || ' in ' || p.vehicle, x.funding_date
    from mon.trade_ticket x
    join mon.capital_notice n on n.id = x.capital_notice_id
    join place p on p.id = coalesce(n.commitment_id, n.investment_id)`,
  'mon.realization_outlook': sql`select x.id, p.name || ' in ' || p.vehicle, null
    from mon.realization_outlook x join place p on p.id = x.investment_id`,
  'mon.deal_change_request': sql`select x.id, p.name || ' in ' || p.vehicle, x.effective_date
    from mon.deal_change_request x join place p on p.id = x.investment_id`,
  'deal.opportunity': sql`select id, name, null from deal.opportunity`,
  'deal.opportunity_stage_history': sql`select x.id, o.name, null
    from deal.opportunity_stage_history x join deal.opportunity o on o.id = x.opportunity_id`,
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
  // A share is of a deal, or of the position it became.
  'deal.allocation': sql`select x.id, v.name || ' in ' || coalesce(o.name, p.name), null
    from deal.allocation x join core.vehicle v on v.id = x.vehicle_id
    left join deal.opportunity o on o.id = x.opportunity_id
    left join place p on p.id = x.investment_id where coalesce(o.name, p.name) is not null`,
  'deal.closing': sql`select id, name, null from closed`,
  'deal.closing_item': sql`select x.id, x.label || ', ' || c.name, null
    from deal.closing_item x join closed c on c.id = x.closing_id`,
  'deal.closing_confirmation': sql`select x.id, c.name, x.closed_on
    from deal.closing_confirmation x join closed c on c.id = x.closing_id`,
  'deal.legal_term': sql`select x.id, t.label || ', ' || c.name, null
    from deal.legal_term x
    join closed c on c.id = x.closing_id join core.taxonomy_term t on t.code = x.term_type`,
  'rel.contact': sql`select id, full_name, null from rel.contact`,
  'rel.client_person': sql`select id, full_name, null from rel.client_person`,
  'rel.client_record': sql`select r.id, concat_ws(', ', coalesce(r.subject, r.about, t.label), c.name), r.on_date
    from rel.client_record r join core.client c on c.id = r.client_id
    left join core.taxonomy_term t on t.code = r.type_code`,
  'rel.client_answer': sql`select id, question, null from rel.client_answer`,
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
      union all select id, name from fund) w on w.id in (x.investment_id, x.commitment_id, x.sponsor_fund_id)`,
  'doc.extraction_run': sql`select x.id, d.file_name, x.period_end
    from doc.extraction_run x join doc.document d on d.id = x.document_id`,
  // One reminder asks for many papers: its own event is about the sending, and each paper has a row.
  'doc.expected_reminder': sql`select x.id, s.name, x.sent_on
    from doc.expected_reminder x join core.sponsor s on s.id = x.sponsor_id
    union all select distinct x.sending_id, s.name, x.sent_on
    from doc.expected_reminder x join core.sponsor s on s.id = x.sponsor_id`,
  'doc.paper_pair': sql`select x.id, a.file_name || ' and ' || b.file_name, null
    from doc.paper_pair x join doc.document a on a.id = x.later_id join doc.document b on b.id = x.earlier_id`,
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
const KINDS = Object.keys(NAMES) as NamedKind[];

/** Whether an event about this entity can be said to be of a record by its name. */
export const isNamed = (entity: string): entity is NamedKind => Object.hasOwn(NAMES, entity);

/** The table of a row that was read from the database, for an event about that row. */
export function namedKind(table: string): NamedKind {
  if (isNamed(table)) return table;
  throw new Error(`the audit trail has no name for a record of ${table}`);
}

/** The records to be named, each with the entity its event names it by; null where nothing says it. */
export type Asked = ReadonlyMap<string, string | null>;
type Named = Map<string, NonNullable<AuditEventRow['record']>>;

/** An id is a record's own in the whole database: a table that has no name here has none to look for. */
const canBeNamed = (entity: string | null): boolean =>
  entity === null || isNamed(entity) || !entity.includes('.');

/** The kinds to look among: those the events name, and every other one where an id comes without. */
function kindsOf(asked: Asked): NamedKind[] {
  const said = [...new Set(asked.values())];
  const known = said.filter((kind) => kind !== null).filter(isNamed);
  return known.length === said.length ? known : [...new Set([...known, ...KINDS])];
}

/** The kinds that keep amounts: each says beside them which currency they are in (docs/08 rule 19.1). */
export const KEEPS_AMOUNTS = [
  'core.investment',
  'core.commitment',
  'core.lp_commitment',
  'core.sponsor_fund',
  'mon.fund_holding_value',
  'mon.cash_flow',
  'mon.position_statement',
  'mon.capital_notice',
  'mon.capital_event',
  'mon.trade_ticket',
  'mon.valuation',
  'mon.quarterly_performance',
  'mon.underwriting_case',
  'mon.pacing_plan',
  'mon.security_class_version',
  'mon.holding_movement',
  'deal.opportunity',
  'deal.ic_decision',
  'deal.split',
  'deal.allocation',
  'deal.closing',
] as const satisfies readonly NamedKind[];
const KEPT_IN = sql.join(
  [
    ...KEEPS_AMOUNTS.map((table) => sql`select id, currency from ${sql.raw(table)}`),
    // The years of a base case are in the currency of the case.
    sql`select x.id, c.currency from mon.underwriting_case_point x
      join mon.underwriting_case c on c.id = x.case_id`,
  ],
  sql` union all `,
);

/** Of no kind: it gives the names and the types of what the queries of NAMES answer. */
const NO_RECORD = sql`select null::uuid as id, null as name, null::date as day where false`;

/**
 * Every record of these kinds with its name, some kinds at a time. The database takes ten times as
 * long to plan one question over all of the kinds as to plan one for each part, so each part is
 * asked by itself. `hidden`: the companies the reader may not know are held.
 */
const KINDS_AT_ONCE = 12;
const partsOf = (kinds: readonly NamedKind[], hidden: ReadonlySet<string>): SQL[] =>
  inChunks(kinds, KINDS_AT_ONCE).map(
    (some) =>
      sql`with hidden as materialized (select unnest(${asArray(hidden)}::uuid[]) as id),
        ${OPEN_TO_READ}, ${PLACES}, ${CLOSINGS},
        record as not materialized (${sql.join([NO_RECORD, ...some.map((kind) => NAMES[kind])], sql` union all `)})`,
  );

async function namesNow(tx: Tx, asked: Asked, hidden: ReadonlySet<string>): Promise<Named> {
  const named: Named = new Map();
  for (const part of partsOf(kindsOf(asked), hidden)) {
    if (named.size === asked.size) break;
    const { rows } = await tx.execute<{ id: string; name: string; day: string | null }>(
      sql`${part} select id::text, name, day::text from record
        where ${inArray(sql`record.id`, [...asked.keys()])}`,
    );
    for (const { id, name, day } of rows) named.set(id, { name, date: day });
  }
  if (named.size === 0) return named;
  const { rows: others } = await tx.execute<{ id: string; currency: string }>(
    sql`select id::text, currency from (${KEPT_IN}) as kept
      where ${inArray(sql`kept.id`, [...named.keys()])} and currency <> 'USD'`,
  );
  for (const { id, currency } of others) {
    const record = named.get(id);
    if (record !== undefined) named.set(id, { ...record, currency });
  }
  return named;
}

/**
 * Asks once more, now also of what an approved correction took out of the book: the trail is the
 * one place that says what it was (decision 0041 D39). It is told to whoever could read it while it
 * was in the book, since every other rule of its table still asks (pb.reads_what_left, migration 0092).
 */
async function withWhatLeft<T>(
  tx: Tx,
  hidden: ReadonlySet<string>,
  ask: (hidden: ReadonlySet<string>) => Promise<T>,
): Promise<T> {
  const read = (setting: 'on' | ''): Promise<unknown> =>
    tx.execute(sql`select set_config('app.what_left', ${setting}, true)`);
  await read('on');
  const answer = await ask(new Set([...hidden, ...(await companiesPastWalls(tx))]));
  await read('');
  return answer;
}

/** The records of these ids as the reader may read them. One that left the book is named too, and marked. */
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
  const left = await withWhatLeft(tx, hidden, (past) =>
    namesNow(tx, new Map([...stands, ...unnamed]), past),
  );
  for (const id of unnamed.keys()) {
    const record = left.get(id);
    if (record !== undefined && left.has(now.get(id) ?? id))
      named.set(id, { ...record, takenOut: true });
  }
  return named;
}

/** Whether there is a record of this kind by this id, for the person who asks. */
export async function isOnRecord(tx: Tx, entity: NamedKind, id: string): Promise<boolean> {
  const found = await namesNow(tx, new Map([[id, entity]]), await companiesPastWalls(tx));
  return found.size > 0;
}

/**
 * The records whose name has every word of a search, for the person who asks: those in the book, and
 * those that left it, which are looked for by the name they had.
 */
export async function recordsHolding(tx: Tx, search: string): Promise<string[]> {
  const holds = namesHold([sql`record.name`], search);
  const among = async (hidden: ReadonlySet<string>): Promise<string[]> => {
    const found: string[] = [];
    for (const part of partsOf(KINDS, hidden)) {
      const { rows } = await tx.execute<{ id: string }>(
        sql`${part} select id::text from record where ${holds}`,
      );
      for (const { id } of rows) found.push(id);
    }
    return found;
  };
  const hidden = await companiesPastWalls(tx);
  const inBook = new Set(await among(hidden));
  const others = (await withWhatLeft(tx, hidden, among)).filter((id) => !inBook.has(id));
  // Which of those the person is told by name is settled where the trail names them.
  const left = await recordsOf(tx, new Map(others.map((id) => [id, null])));
  return [...inBook, ...left.keys()];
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
