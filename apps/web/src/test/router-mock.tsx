import { useSyncExternalStore } from 'react';
import type { ComponentProps, ReactNode } from 'react';
import { afterEach, vi } from 'vitest';
import type { Mock } from 'vitest';

export const navigate: Mock = vi.fn();

type Search = Record<string, unknown>;

/**
 * Where the page is: its path, what the address says after its question mark, and the name of its
 * place in the browser's history.
 */
interface Place {
  pathname: string;
  search: Search;
  state: { __TSR_key?: string };
}
const START: Place = { pathname: '/', search: {}, state: {} };
let place = START;
const readers = new Set<() => void>();
export function setPlace(next: Partial<Place>): void {
  place = { ...place, ...next };
  for (const read of readers) read();
}
/** A page that keeps its filters in the address reads them there. */
export const setSearch = (search: Search): void => setPlace({ search });
export const searchNow = (): Search => place.search;
afterEach(() => setPlace(START));

const watch = (read: () => void): (() => void) => {
  readers.add(read);
  return () => readers.delete(read);
};

/** Records where a page goes; to the page it is on, it changes the address as the router would. */
const go = (options: { to?: string; search?: Search | ((was: Search) => Search) }): unknown => {
  if (options.to === '.' && options.search !== undefined)
    setSearch(typeof options.search === 'function' ? options.search(place.search) : options.search);
  return navigate(options);
};

function hrefOf(to: string, params: Record<string, string> | undefined): string {
  return to.replace(/\$(\w+)/g, (_match, key: string) => params?.[key] ?? '');
}

/**
 * A stand-in for @tanstack/react-router in page tests: links render as anchors with the resolved
 * path, the outlet renders nothing. Use it as the factory of vi.mock('@tanstack/react-router').
 */
export function routerMock(): Record<string, unknown> {
  return {
    useNavigate: () => go,
    useParams: () => ({}),
    useSearch: () => useSyncExternalStore(watch, searchNow),
    useLocation: () => useSyncExternalStore(watch, () => place),
    Outlet: () => null,
    Link: ({
      to,
      params,
      children,
    }: {
      to: string;
      params?: Record<string, string>;
      children?: ReactNode;
    }) => <a href={hrefOf(to, params)}>{children}</a>,
  };
}

/**
 * routerMock with each link's search in its address ("/valuations/suggestions?id=..."), for a
 * page whose links name a record by a search parameter. A link with no search reads as before.
 */
export function routerMockWithSearch(): Record<string, unknown> {
  return {
    ...routerMock(),
    Link: ({
      to,
      params,
      search,
      activeOptions: _options,
      activeProps: _props,
      resetScroll: _scroll,
      children,
      ...rest
    }: ComponentProps<'a'> & {
      to: string;
      params?: Record<string, string>;
      search?: Record<string, string>;
      activeOptions?: unknown;
      activeProps?: unknown;
      resetScroll?: unknown;
    }) => {
      const query = new URLSearchParams(search ?? {}).toString();
      const path = hrefOf(to, params);
      return (
        <a {...rest} href={query === '' ? path : `${path}?${query}`}>
          {children}
        </a>
      );
    },
  };
}
