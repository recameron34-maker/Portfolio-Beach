import {
  LISTS,
  MOST_VIEWS,
  PAGE_FILTERS,
  capitalNoticePage,
  changeViewCommand,
  clientList,
  filterHolds,
  investmentPage,
  keepViewCommand,
  mayCall,
  opportunityPage,
  pageAddress,
  sponsorPage,
  vehicleList,
} from '@pb/contracts';
import type { KeptView, KeptViews, ListDefinition, ListFilter } from '@pb/contracts';
import { givenAway } from '@pb/workflows';
import { jsonResponse, problem } from '../problems.js';
import type { SimActor, SimView } from '../state.js';
import { byText, defineSimRoute, recordActivity, walledPosition } from './common.js';
import type { SimContext } from './common.js';
import { recordsOf } from './records.js';

/*
 * The views that are kept of a page's list (decision 0041, D31), for this session: a person's own
 * are theirs, a shared one is there for whoever the demo is seen as next. The refusals and what is
 * left out of a view follow the API (apps/api/src/views/views.service.ts).
 */

type Filters = Readonly<Record<string, string>>;

/** Who asks, and at which address, for the words of a refusal. */
interface Asked {
  actor: SimActor;
  credential: string;
  url: URL;
}

const filterOf = (page: string, key: string): ListFilter | undefined => {
  const known = PAGE_FILTERS[page] ?? {};
  return Object.hasOwn(known, key) ? known[key] : undefined;
};
const readsPage = ({ roles }: SimActor, path: string): boolean =>
  Object.values(LISTS).some(
    ({ page, route }: ListDefinition) => page === path && mayCall(roles, 'GET', route),
  );

const refuse = ({ url }: Asked, status: number, code: string, detail: string): Response =>
  problem(status, code, detail, { instance: url.pathname, simulated: true });

/** The ids of the records this reader's own lists show: a filter that names another is left out. */
async function recordsSeen(ctx: SimContext, credential: string): Promise<ReadonlySet<string>> {
  const { ask } = recordsOf(ctx, credential);
  const lists = await Promise.all([
    ask('/api/v1/vehicles', vehicleList),
    ask('/api/v1/clients', clientList),
    ask('/api/v1/sponsors?limit=200', sponsorPage),
    ask('/api/v1/investments?limit=200', investmentPage),
    ask('/api/v1/opportunities?limit=200', opportunityPage),
    ask('/api/v1/capital-notices?limit=200', capitalNoticePage),
  ]);
  const seen = new Set(lists.flatMap((list) => list?.items.map(({ id }) => id) ?? []));
  for (const id of ctx.state.intakeFiles.keys()) seen.add(id);
  return seen;
}

/** Every view the reader keeps or the team shares, by name. */
async function viewsNow(ctx: SimContext, { actor, credential }: Asked): Promise<KeptViews> {
  const seen = await recordsSeen(ctx, credential);
  const rows = [...ctx.state.views.values()]
    .filter((view) => view.shared || view.owner.userId === actor.userId)
    .filter((view) => readsPage(actor, view.page))
    .sort((a, b) => byText(a.name.toLowerCase(), b.name.toLowerCase()) || byText(a.id, b.id));
  return {
    items: rows.map(({ id, page, name, filters: kept, shared, owner, firstFor }): KeptView => {
      const filters = Object.entries(kept);
      const open = filters.filter(([key, value]) => {
        const filter = filterOf(page, key);
        return (
          filter !== undefined &&
          filterHolds(filter, value) &&
          (filter.kind !== 'record' || seen.has(value))
        );
      });
      return {
        id,
        page,
        name,
        filters: Object.fromEntries(open),
        leftOut: filters.length - open.length,
        shared,
        keptBy: owner.userId === actor.userId ? null : owner.displayName,
        first: firstFor.has(actor.userId),
      };
    }),
  };
}

const answer = async (ctx: SimContext, asked: Asked, status = 200): Promise<Response> =>
  jsonResponse(status, await viewsNow(ctx, asked), { simulated: true });

/** 400 for a filter the page does not have, or a value it cannot hold. */
function unknownFilters({ url }: Asked, page: string, filters: Filters): Response | null {
  const holds = pageAddress(page, filters);
  const errors = Object.keys(filters)
    .filter((key) => !Object.hasOwn(holds, key))
    .map((key) => ({ path: `filters.${key}`, message: 'The page has no such filter or value' }));
  return errors.length === 0
    ? null
    : problem(400, 'validation', 'The page has no such filter or value', {
        instance: url.pathname,
        simulated: true,
        errors,
      });
}

/** 409 for a name the person already keeps a view of the page under. */
function takenName(
  ctx: SimContext,
  asked: Asked,
  page: string,
  name: string,
  except?: string,
): Response | null {
  const isTaken = [...ctx.state.views.values()].some(
    (view) =>
      view.id !== except &&
      view.owner.userId === asked.actor.userId &&
      view.page === page &&
      view.name.toLowerCase() === name.toLowerCase(),
  );
  return isTaken
    ? refuse(
        asked,
        409,
        'conflict',
        'You keep a view of this page under that name already. Give this one another name.',
      )
    : null;
}

/** 422 for a shared view whose name or search names a record behind a wall: the whole team would read it. */
async function walledName(
  ctx: SimContext,
  asked: Asked,
  page: string,
  name: string,
  filters: Filters,
): Promise<Response | null> {
  const { ask } = recordsOf(ctx, asked.credential);
  const positions = (await ask('/api/v1/investments?limit=200', investmentPage))?.items ?? [];
  const deals = (await ask('/api/v1/opportunities?limit=200', opportunityPage))?.items ?? [];
  const sponsors = (await ask('/api/v1/sponsors?limit=200', sponsorPage))?.items ?? [];
  const isWalledDeal = (id: string): boolean =>
    ctx.recordings.users.some(
      ({ externalId }) =>
        ctx.recordings.status(externalId, `/api/v1/opportunities/${encodeURIComponent(id)}`) ===
        404,
    );
  const names = (isHidden: boolean): string[] => [
    ...positions
      .filter(({ id }) => walledPosition(ctx, id) === isHidden)
      .flatMap((p) => [p.companyName, p.investmentNumber]),
    ...deals
      .filter(({ id }) => isWalledDeal(id) === isHidden)
      .flatMap((d) => [d.name, d.companyName]),
  ];
  const [behindWalls, inTheOpen] = [
    names(true),
    [...names(false), ...sponsors.map((sponsor) => sponsor.name)],
  ];
  const typed = Object.entries(filters).flatMap(([key, value]) =>
    filterOf(page, key)?.kind === 'words' ? [value] : [],
  );
  const named = [name, ...typed].flatMap(
    (text) => givenAway(text, behindWalls, inTheOpen) ?? [],
  )[0];
  return named === undefined
    ? null
    : refuse(
        asked,
        422,
        'names-a-walled-record',
        `This view names ${named}, which is behind a wall, and the whole team would read it. Keep the view for yourself, or put it in other words.`,
      );
}

/** One page opens on one view for one person. */
function showFirst(ctx: SimContext, { userId }: SimActor, view: SimView, first: boolean): void {
  if (first)
    for (const other of ctx.state.views.values())
      if (other.page === view.page) other.firstFor.delete(userId);
  view.firstFor[first ? 'add' : 'delete'](userId);
}

/** The view, for someone who may read it, or the 404. */
function viewOf(ctx: SimContext, asked: Asked, id: string | undefined): SimView | Response {
  const view = ctx.state.views.get(id ?? '');
  return view !== undefined && (view.shared || view.owner.userId === asked.actor.userId)
    ? view
    : refuse(asked, 404, 'not-found', 'There is no such view.');
}
const isAnothers = (asked: Asked, view: SimView): Response | null =>
  view.owner.userId === asked.actor.userId
    ? null
    : refuse(asked, 403, 'forbidden', 'Only the person who keeps a view can change it.');

const note = (ctx: SimContext, { actor }: Asked, action: string, { id, page }: SimView): void => {
  recordActivity(ctx, actor, {
    action,
    entity: 'kept_view',
    entityId: id,
    reason: null,
    from: null,
    to: null,
    details: { page },
  });
};

/** GET /api/v1/views. */
export const viewsRoute = defineSimRoute({
  method: 'GET',
  path: '/api/v1/views',
  what: 'query',
  body: null,
  handle: (req, ctx) => answer(ctx, req),
});

/** POST /api/v1/views: keeps what the address of a page says under a name. */
export const keepViewRoute = defineSimRoute({
  method: 'POST',
  path: '/api/v1/views',
  what: 'body',
  body: keepViewCommand,
  handle: async (req, ctx) => {
    const { page, name, filters, shared = false, first = false } = req.body;
    if (!readsPage(req.actor, page))
      return refuse(req, 403, 'forbidden', 'This page needs a role you do not hold.');
    const own = [...ctx.state.views.values()].filter((v) => v.owner.userId === req.actor.userId);
    const refused =
      unknownFilters(req, page, filters) ??
      (shared ? await walledName(ctx, req, page, name, filters) : null) ??
      (own.length >= MOST_VIEWS
        ? refuse(
            req,
            422,
            'too-many-views',
            `You keep ${MOST_VIEWS} views, as many as one person can. Remove one you no longer use.`,
          )
        : null) ??
      takenName(ctx, req, page, name);
    if (refused !== null) return refused;
    const { actor } = req;
    const view: SimView = {
      id: ctx.env.newId(),
      owner: { userId: actor.userId, displayName: actor.displayName },
      page,
      name,
      filters,
      shared,
      firstFor: new Set(),
    };
    ctx.state.views.set(view.id, view);
    if (first) showFirst(ctx, actor, view, true);
    note(ctx, req, 'view.keep', view);
    return answer(ctx, req, 201);
  },
});

/** PATCH /api/v1/views/{id}: which view a page opens on is each reader's own to say, the rest its owner's. */
export const changeViewRoute = defineSimRoute({
  method: 'PATCH',
  path: '/api/v1/views/{id}',
  what: 'body',
  body: changeViewCommand,
  handle: async (req, ctx) => {
    const view = viewOf(ctx, req, req.params.id);
    if (view instanceof Response) return view;
    const { first, ...change } = req.body;
    const changes = Object.keys(change).length > 0;
    if (changes) {
      const { page } = view;
      const { name = view.name, filters = view.filters, shared = view.shared } = change;
      const refused =
        isAnothers(req, view) ??
        unknownFilters(req, page, change.filters ?? {}) ??
        (shared ? await walledName(ctx, req, page, name, filters) : null) ??
        takenName(ctx, req, page, name, view.id);
      if (refused !== null) return refused;
      Object.assign(view, { name, filters, shared });
      note(ctx, req, 'view.change', view);
    }
    if (first !== undefined) showFirst(ctx, req.actor, view, first);
    return answer(ctx, req);
  },
});

/** DELETE /api/v1/views/{id}: for everyone who has it, by the person who keeps it. */
export const removeViewRoute = defineSimRoute({
  method: 'DELETE',
  path: '/api/v1/views/{id}',
  what: 'query',
  body: null,
  handle: (req, ctx) => {
    const view = viewOf(ctx, req, req.params.id);
    if (view instanceof Response) return view;
    const refused = isAnothers(req, view);
    if (refused !== null) return refused;
    ctx.state.views.delete(view.id);
    note(ctx, req, 'view.remove', view);
    return answer(ctx, req);
  },
});
