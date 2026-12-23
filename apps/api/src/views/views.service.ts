import { Injectable } from '@nestjs/common';
import { and, asc, count, eq, ne, sql } from 'drizzle-orm';
import type { Principal } from '@pb/adapters';
import { filterHolds, LISTS, MOST_VIEWS, mayCall, PAGE_FILTERS, pageAddress } from '@pb/contracts';
import type {
  changeViewCommand,
  KeptView,
  KeptViews,
  keepViewCommand,
  ListDefinition,
  ListFilter,
} from '@pb/contracts';
import { schema } from '@pb/db';
import type { Tx } from '@pb/db';
import { givenAway } from '@pb/workflows';
import type { z } from 'zod';
import { recordsOf } from '../audit/records.js';
import { ProblemError } from '../common/problem.js';
import { DbService } from '../db/db.service.js';

const { appUser, firstView, keptView } = schema;

export const NOT_THERE = 'There is no such view.';
const notThere = (): ProblemError => new ProblemError(404, 'not-found', NOT_THERE);

type Filters = Readonly<Record<string, string>>;
type Kept = typeof keptView.$inferSelect;

const filterOf = (page: string, key: string): ListFilter | undefined => {
  const known = PAGE_FILTERS[page] ?? {};
  return Object.hasOwn(known, key) ? known[key] : undefined;
};
/** Whether the person's roles read a list of the page: a view of any other is nothing to them. */
const readsPage = ({ roles }: Principal, path: string): boolean =>
  Object.values(LISTS).some(
    ({ page, route }: ListDefinition) => page === path && mayCall(roles, 'GET', route),
  );
/** The values a view has in filters of one kind. */
const valuesOf = (kind: ListFilter['kind'], page: string, filters: Filters): string[] =>
  Object.entries(filters).flatMap(([key, value]) =>
    filterOf(page, key)?.kind === kind ? [value] : [],
  );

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
 * The views that are kept of a page's list (decision 0041, D31). A view holds what an address says
 * and is read by its owner or, shared, by the team; row-level security keeps the rest away. What
 * it must never do is tell someone of a record behind a wall: a filter that names one its reader
 * may not see is left out and only counted, and what a person types in a shared one may not name
 * a record that is behind one.
 */
@Injectable()
export class ViewsService {
  constructor(private readonly db: DbService) {}

  list(principal: Principal, requestId: string): Promise<KeptViews> {
    return this.db.run(principal, requestId, (tx) => this.read(tx, principal));
  }

  keep(
    principal: Principal,
    requestId: string,
    { page, name, filters, shared, first }: z.output<typeof keepViewCommand>,
  ): Promise<KeptViews> {
    if (!readsPage(principal, page))
      throw new ProblemError(403, 'forbidden', 'This page needs a role you do not hold.');
    refuseUnknown(page, filters);
    return this.db.run(principal, requestId, async (tx, audit) => {
      if (shared) await this.refuseWalledNames(tx, page, name, filters);
      const [own] = await tx
        .select({ views: count() })
        .from(keptView)
        .where(eq(keptView.ownerId, principal.userId));
      if ((own?.views ?? 0) >= MOST_VIEWS)
        throw new ProblemError(
          422,
          'too-many-views',
          `You keep ${MOST_VIEWS} views, as many as one person can. Remove one you no longer use.`,
        );
      await this.refuseTakenName(tx, principal, page, name);
      const [kept] = await tx
        .insert(keptView)
        .values({ ownerId: principal.userId, page, name, filters, isShared: shared })
        .returning();
      if (kept === undefined) throw notThere();
      if (first) await this.showFirst(tx, principal, kept, true);
      await audit({
        action: 'view.keep',
        entity: 'ops.kept_view',
        entityId: kept.id,
        details: { page, shared },
      });
      return this.read(tx, principal);
    });
  }

  change(
    principal: Principal,
    requestId: string,
    id: string,
    { first, ...change }: z.output<typeof changeViewCommand>,
  ): Promise<KeptViews> {
    return this.db.run(principal, requestId, async (tx, audit) => {
      const was = await this.known(tx, id);
      // Which view a page shows first is each reader's own, and no change of the view.
      if (first !== undefined) await this.showFirst(tx, principal, was, first);
      if (Object.keys(change).length > 0) {
        refuseOthers(principal, was);
        const { page } = was;
        const { name = was.name, filters = was.filters, shared = was.isShared } = change;
        // Only what is new is held to the page: a filter it had once keeps nobody from the rest.
        if (change.filters !== undefined) refuseUnknown(page, change.filters);
        if (shared) await this.refuseWalledNames(tx, page, name, filters);
        await this.refuseTakenName(tx, principal, page, name, id);
        await tx
          .update(keptView)
          .set({ name, filters, isShared: shared })
          .where(eq(keptView.id, id));
        await audit({
          action: 'view.change',
          entity: 'ops.kept_view',
          entityId: id,
          details: {
            page,
            renamed: name !== was.name,
            refiltered: change.filters !== undefined,
            shared: { before: was.isShared, after: shared },
          },
        });
      }
      return this.read(tx, principal);
    });
  }

  remove(principal: Principal, requestId: string, id: string): Promise<KeptViews> {
    return this.db.run(principal, requestId, async (tx, audit) => {
      const was = await this.known(tx, id);
      refuseOthers(principal, was);
      await tx.delete(keptView).where(eq(keptView.id, id));
      await audit({
        action: 'view.remove',
        entity: 'ops.kept_view',
        entityId: id,
        details: { page: was.page, shared: was.isShared },
      });
      return this.read(tx, principal);
    });
  }

  private async known(tx: Tx, id: string): Promise<Kept> {
    const [view] = await tx.select().from(keptView).where(eq(keptView.id, id));
    if (view === undefined) throw notThere();
    return view;
  }

  private async showFirst(
    tx: Tx,
    { userId }: Principal,
    { id: viewId, page }: Kept,
    first: boolean,
  ): Promise<void> {
    if (first)
      await tx
        .insert(firstView)
        .values({ userId, page, viewId })
        .onConflictDoUpdate({ target: [firstView.userId, firstView.page], set: { viewId } });
    else
      await tx
        .delete(firstView)
        .where(and(eq(firstView.userId, userId), eq(firstView.viewId, viewId)));
  }

  private async read(tx: Tx, principal: Principal): Promise<KeptViews> {
    const { userId } = principal;
    const all = await tx
      .select({ view: keptView, owner: appUser.displayName, firstFor: firstView.userId })
      .from(keptView)
      .innerJoin(appUser, eq(appUser.id, keptView.ownerId))
      .leftJoin(firstView, and(eq(firstView.viewId, keptView.id), eq(firstView.userId, userId)))
      .orderBy(asc(sql`lower(${keptView.name})`), asc(keptView.id));
    const rows = all.filter(({ view }) => readsPage(principal, view.page));
    const asked = rows.flatMap(({ view }) => valuesOf('record', view.page, view.filters));
    const known = await recordsOf(tx, [...new Set(asked)]);
    return {
      items: rows.map(({ view, owner, firstFor }): KeptView => {
        const filters = Object.entries(view.filters);
        const open = filters.filter(([key, value]) => {
          const filter = filterOf(view.page, key);
          return (
            filter !== undefined &&
            filterHolds(filter, value) &&
            (filter.kind !== 'record' || known.has(value))
          );
        });
        return {
          id: view.id,
          page: view.page,
          name: view.name,
          filters: Object.fromEntries(open),
          leftOut: filters.length - open.length,
          shared: view.isShared,
          keptBy: view.ownerId === userId ? null : owner,
          first: firstFor !== null,
        };
      }),
    };
  }

  private async refuseTakenName(
    tx: Tx,
    { userId }: Principal,
    page: string,
    name: string,
    except?: string,
  ): Promise<void> {
    const [taken] = await tx
      .select({ id: keptView.id })
      .from(keptView)
      .where(
        and(
          eq(keptView.ownerId, userId),
          eq(keptView.page, page),
          sql`lower(${keptView.name}) = lower(${name})`,
          except === undefined ? undefined : ne(keptView.id, except),
        ),
      );
    if (taken !== undefined)
      throw new ProblemError(
        409,
        'conflict',
        'You keep a view of this page under that name already. Give this one another name.',
      );
  }

  /**
   * What a person types into a view reaches the whole team as they typed it, so a shared one may
   * not name a record behind a wall: not in its name and not in the words of its search.
   */
  private async refuseWalledNames(
    tx: Tx,
    page: string,
    name: string,
    filters: Filters,
  ): Promise<void> {
    const { rows } = await tx.execute<{ name: string; hidden: boolean }>(NAMES_ON_RECORD);
    const namesThat = (isHidden: boolean): string[] =>
      rows.filter(({ hidden }) => hidden === isHidden).map((row) => row.name);
    const [behindWalls, inTheOpen] = [namesThat(true), namesThat(false)];
    for (const text of [name, ...valuesOf('words', page, filters)]) {
      const named = givenAway(text, behindWalls, inTheOpen);
      if (named !== undefined)
        throw new ProblemError(
          422,
          'names-a-walled-record',
          `This view names ${named}, which is behind a wall, and the whole team would read it. Keep the view for yourself, or put it in other words.`,
        );
    }
  }
}

/** A view is of what its page has in its address, and of nothing else. */
function refuseUnknown(page: string, filters: Filters): void {
  const holds = pageAddress(page, filters);
  const errors = Object.keys(filters)
    .filter((key) => !Object.hasOwn(holds, key))
    .map((key) => ({ path: `filters.${key}`, message: 'The page has no such filter or value' }));
  if (errors.length > 0)
    throw new ProblemError(400, 'validation', 'The page has no such filter or value', errors);
}

function refuseOthers({ userId }: Principal, { ownerId }: Kept): void {
  if (ownerId !== userId)
    throw new ProblemError(403, 'forbidden', 'Only the person who keeps a view can change it.');
}
