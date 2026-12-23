import { sql } from 'drizzle-orm';
import type { Tx } from '@pb/db';
import { givenAway } from '@pb/workflows';

/**
 * Every name on record that the person who asks may read, and whether a wall keeps it from others.
 * A wall around a sponsor hides its funds, its people and what is held with it; a company has no
 * wall of its own and is hidden while nothing in the open is about it.
 */
const NAMES_ON_RECORD = sql`
  with walled as (select entity_id as id from core.walled_record),
  sponsor as (select id, name, id in (select id from walled) as hidden from core.sponsor),
  fund as (select f.id, f.name, s.hidden from core.sponsor_fund f join sponsor s on s.id = f.sponsor_id),
  position as (
    select i.investment_number as name, i.portfolio_company_id as company, s.hidden or i.id in (select id from walled) as hidden
      from core.investment i join sponsor s on s.id = i.sponsor_id),
  deal as (
    select name, company_name, portfolio_company_id as company, id in (select id from walled) as hidden
      from deal.opportunity),
  company as (
    select c.id, c.name, coalesce(bool_and(about.hidden), false) as hidden
      from core.portfolio_company c
      left join (select company, hidden from position union all select company, hidden from deal) about
        on about.company = c.id
     group by c.id)
  select name, hidden from sponsor
  union all select a.alias, s.hidden from core.record_alias a join sponsor s on s.id = a.sponsor_id
  union all select name, hidden from fund
  union all select a.alias, f.hidden from core.fund_alias a join fund f on f.id = a.sponsor_fund_id
  union all select p.full_name, s.hidden from rel.contact p join sponsor s on s.id = p.sponsor_id
  union all select name, hidden from position
  union all select unnest(array[name, company_name]), hidden from deal
  union all select name, hidden from company
  union all select a.alias, c.hidden from core.company_alias a join company c on c.id = a.portfolio_company_id
  union all select unnest(array[title, file_name]),
    exists (select 1 from walled w where w.id in (d.id, d.investment_id, d.opportunity_id)) from doc.document d
  union all select name, false from core.vehicle
  union all select name, false from core.client
  union all select label, false from core.taxonomy_term`;

/**
 * The record behind a wall that one of these texts names, or gives away by a word of its name, as
 * the person who asks may read it. To somebody outside the wall their own words are only words, so
 * they are told of no record. For what somebody types that reaches people on both sides of a wall
 * as it was typed (SEC-5.3).
 */
export async function walledNameIn(tx: Tx, texts: readonly string[]): Promise<string | undefined> {
  const { rows } = await tx.execute<{ name: string; hidden: boolean }>(NAMES_ON_RECORD);
  const namesThat = (isHidden: boolean): string[] =>
    rows.filter(({ hidden }) => hidden === isHidden).map(({ name }) => name);
  const [behindWalls, inTheOpen] = [namesThat(true), namesThat(false)];
  for (const text of texts) {
    const named = givenAway(text, behindWalls, inTheOpen);
    if (named !== undefined) return named;
  }
  return undefined;
}
