import { useEffect, useMemo, useRef } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { UseMutationResult } from '@tanstack/react-query';
import { useLocation, useNavigate, useSearch } from '@tanstack/react-router';
import { keptViews, PAGE_FILTERS, pageAddress } from '@pb/contracts';
import type { ChangeViewCommand, KeepViewCommand, KeptView, KeptViews } from '@pb/contracts';
import { api } from '../api/client.js';
import { privateMode } from '../app/env.js';
import { post } from '../app/mutations.js';
import { meQuery, viewsQuery } from '../app/queries.js';

/*
 * The views that are kept of a page (decision 0041, D31). A view is an address: to open one is to
 * go there, and the view that is open is the one that says what the address says.
 */

/** Says in an address which view was opened, where its filters alone would not. */
const VIEW = 'view';
/** The whole list, asked for by someone the page shows a view first. */
const WHOLE = 'all';

type Filters = Readonly<Record<string, string>>;
type Search = Record<string, string | number>;

const isSame = (a: Filters, b: Filters): boolean => {
  const keys = Object.keys(a);
  return keys.length === Object.keys(b).length && keys.every((key) => a[key] === b[key]);
};
const isEmpty = (filters: Filters): boolean => Object.keys(filters).length === 0;

/** What the address of a view says after its question mark. */
export function searchOfView({ page, filters, id, leftOut }: KeptView): Search {
  const known = PAGE_FILTERS[page] ?? {};
  const search: Search = Object.fromEntries(
    // A year as a number, as every list writes it (list-address.ts).
    Object.entries(filters).map(([key, value]) => [
      key,
      known[key]?.kind === 'year' ? Number(value) : value,
    ]),
  );
  // With a filter left out it says no more than another address does, so it says its name too.
  return leftOut > 0 || isEmpty(filters) ? { ...search, [VIEW]: id } : search;
}

export interface PageViews {
  /** The reader's own, then the ones the team shares, each by name; undefined until they are read. */
  views: readonly KeptView[] | undefined;
  /** The one the address says. */
  open: KeptView | undefined;
  /** What the address says of the page. */
  filters: Filters;
  /** Where the whole list is. */
  whole: Search;
}

/**
 * The views of one page. They are read by the shell (useFirstView), once for every page: here they
 * are only taken from what it keeps.
 */
export function usePageViews(page: string): PageViews {
  const search: Record<string, unknown> = useSearch({ strict: false });
  const { data } = useQuery({ ...viewsQuery, enabled: false });
  return useMemo(() => {
    const filters = pageAddress(page, search);
    const all = data?.items.filter((view) => view.page === page);
    const holds = (view: KeptView): boolean => isSame(view.filters, filters);
    return {
      views: all && [
        ...all.filter((view) => view.keptBy === null),
        ...all.filter((view) => view.keptBy !== null),
      ],
      open:
        all?.find((view) => view.id === search[VIEW] && holds(view)) ??
        all?.find((view) => view.leftOut === 0 && !isEmpty(view.filters) && holds(view)),
      filters,
      whole: all?.some((view) => view.first) === true ? { [VIEW]: WHOLE } : {},
    };
  }, [data, page, search]);
}

/**
 * Reads the views, and opens the one a person wants first when they come to its page and the
 * address asks for nothing else. It is settled once for each time they come: someone who takes a
 * filter away stays where that leads.
 */
export function useFirstView(): void {
  const { pathname, search } = useLocation();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  // Watched here on every page: when the book is changed, what nobody watches is forgotten.
  const { data } = useQuery(viewsQuery);
  const cameTo = useRef<string | null>(null);
  useEffect(() => {
    void queryClient.prefetchQuery(viewsQuery);
  }, [queryClient, pathname]);
  useEffect(() => {
    if (data === undefined || cameTo.current === pathname) return;
    cameTo.current = pathname;
    const asked: Record<string, unknown> = search;
    const first = data.items.find((view) => view.first && view.page === pathname);
    if (first === undefined || asked[VIEW] !== undefined || !isEmpty(pageAddress(pathname, asked)))
      return;
    void navigate({ to: '.', search: searchOfView(first) as never, replace: true });
  }, [data, navigate, pathname, search]);
}

/**
 * Whether a view this person keeps is there the next time. The private portal saves nothing that a
 * seat does which only reads, so its people open what the team shares and are offered no more.
 */
export function useKeepsViews(): boolean {
  const { data: me } = useQuery({ ...meQuery, enabled: privateMode });
  return !privateMode || me?.roles.some((role) => role !== 'viewer') === true;
}

export type ViewCommand =
  | ({ do: 'keep' } & KeepViewCommand)
  | ({ do: 'change'; id: string } & ChangeViewCommand)
  | { do: 'remove'; id: string };

const PATH = '/api/v1/views';
function send(command: ViewCommand): Promise<KeptViews> {
  if (command.do === 'keep') {
    const { do: _keep, ...view } = command;
    return post(PATH, keptViews, view);
  }
  const path = `${PATH}/${encodeURIComponent(command.id)}`;
  if (command.do === 'remove') return api(path, keptViews, { method: 'DELETE' });
  const { do: _change, id: _id, ...change } = command;
  return api(path, keptViews, { method: 'PATCH', body: JSON.stringify(change) });
}

/** Keeps, changes or removes a view; each answer is every view as it is now. */
export function useViewCommand(): UseMutationResult<KeptViews, Error, ViewCommand> {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: send,
    onSuccess: (now) => {
      queryClient.setQueryData(viewsQuery.queryKey, now);
    },
  });
}
