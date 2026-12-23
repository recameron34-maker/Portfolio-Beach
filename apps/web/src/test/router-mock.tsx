import type { ReactNode } from 'react';
import { vi } from 'vitest';
import type { Mock } from 'vitest';

export const navigate: Mock = vi.fn();

function hrefOf(to: string, params: Record<string, string> | undefined): string {
  return to.replace(/\$(\w+)/g, (_match, key: string) => params?.[key] ?? '');
}

/**
 * A stand-in for @tanstack/react-router in page tests: links render as anchors with the resolved
 * path, the outlet renders nothing. Use it as the factory of vi.mock('@tanstack/react-router').
 */
export function routerMock(): Record<string, unknown> {
  return {
    useNavigate: () => navigate,
    useParams: () => ({}),
    useSearch: () => ({}),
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
      children,
      'aria-label': label,
    }: {
      to: string;
      params?: Record<string, string>;
      search?: Record<string, string>;
      children?: ReactNode;
      'aria-label'?: string;
    }) => {
      const query = new URLSearchParams(search ?? {}).toString();
      const path = hrefOf(to, params);
      return (
        <a href={query === '' ? path : `${path}?${query}`} aria-label={label}>
          {children}
        </a>
      );
    },
  };
}
