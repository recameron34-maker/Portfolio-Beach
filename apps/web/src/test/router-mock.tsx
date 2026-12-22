import { useSyncExternalStore } from 'react';
import type { ComponentProps, ReactNode } from 'react';
import { afterEach, vi } from 'vitest';
import type { Mock } from 'vitest';

export const navigate: Mock = vi.fn();

type Search = Record<string, unknown>;

/** What the address says after its question mark: a page that keeps its filters there reads it. */
let search: Search = {};
const readers = new Set<() => void>();
export function setSearch(next: Search): void {
  search = next;
  for (const read of readers) read();
}
export const searchNow = (): Search => search;
afterEach(() => setSearch({}));

/** Records where a page goes; to the page it is on, it changes the address as the router would. */
const go = (options: { to?: string; search?: Search | ((was: Search) => Search) }): unknown => {
  if (options.to === '.' && options.search !== undefined)
    setSearch(typeof options.search === 'function' ? options.search(search) : options.search);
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
    useSearch: () =>
      useSyncExternalStore((read) => {
        readers.add(read);
        return () => readers.delete(read);
      }, searchNow),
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
      children,
      ...rest
    }: ComponentProps<'a'> & {
      to: string;
      params?: Record<string, string>;
      search?: Record<string, string>;
      activeOptions?: unknown;
      activeProps?: unknown;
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
