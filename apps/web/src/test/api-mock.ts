import { vi } from 'vitest';
import type { ProblemDetails } from '@pb/contracts';

export interface MockResponse {
  status: number;
  body: unknown;
  /** A body that is not JSON (a kept file): answered as these bytes, under this media type. */
  file?: { bytes: Uint8Array; mediaType: string };
}

/**
 * Fixtures keyed by path, or by path plus query string when a route needs to tell them apart. A
 * route given as a function also gets the method, for a path that is read and written at one
 * address (a list and the POST that adds to it), and what was sent.
 */
export type MockRoutes = Record<
  string,
  MockResponse | ((url: URL, method: string, body: unknown) => MockResponse)
>;

/** Something that keeps what is sent to it: asked for what the routes do not name, null when it is not its own. */
export type StandIn = (url: URL, method: string, body: unknown) => MockResponse | null;

export const ok = (body: unknown): MockResponse => ({ status: 200, body });

/** A 200 whose body is a file's bytes, as the file routes answer. */
export const okBytes = (bytes: Uint8Array, mediaType: string): MockResponse => ({
  status: 200,
  body: null,
  file: { bytes, mediaType },
});

/**
 * A list that answers what is asked of it, as the API does: its rows under each parameter it knows,
 * `page` around them.
 */
export const narrowing =
  <Row>(
    page: (items: Row[]) => unknown,
    rows: readonly Row[],
    by: Readonly<Record<string, (row: Row, value: string) => boolean>>,
  ) =>
  (url: URL): MockResponse =>
    ok(
      page(
        rows.filter((row) =>
          Object.entries(by).every(([key, holds]) => {
            const value = url.searchParams.get(key);
            return value === null || holds(row, value);
          }),
        ),
      ),
    );

const CODES: Record<number, string> = {
  403: 'forbidden',
  404: 'not-found',
  501: 'not-implemented',
};
const TITLES: Record<number, string> = {
  403: 'Forbidden',
  404: 'Not found',
  501: 'Not implemented',
};

/** An RFC 9457 problem as the API sends it (docs/17 section 3). */
export function problemFixture(status: 403 | 404 | 501, instance: string): ProblemDetails {
  return {
    type: `https://portfolio-beach.example/problems/${CODES[status] ?? 'http'}`,
    title: TITLES[status] ?? 'Error',
    status,
    detail:
      status === 501
        ? 'This endpoint is not implemented yet'
        : status === 403
          ? 'Your role may not read this'
          : 'Not found',
    instance,
    request_id: 'test',
  };
}

export const failing = (status: 403 | 404 | 501, instance: string): MockResponse => ({
  status,
  body: problemFixture(status, instance),
});

/**
 * Answers fetch from the fixtures, and from a stand-in where one is given; a path neither names
 * answers 404. Restore with vi.restoreAllMocks().
 */
export function mockApi(routes: MockRoutes, standIn?: StandIn): void {
  vi.spyOn(globalThis, 'fetch').mockImplementation(
    (input: RequestInfo | URL, init?: RequestInit) => {
      const raw = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
      const url = new URL(raw, 'http://test.local');
      const route = routes[url.pathname + url.search] ?? routes[url.pathname];
      const method = (init?.method ?? 'GET').toUpperCase();
      const sent: unknown = typeof init?.body === 'string' ? JSON.parse(init.body) : undefined;
      const { status, body, file } =
        route === undefined
          ? (standIn?.(url, method, sent) ?? failing(404, url.pathname))
          : typeof route === 'function'
            ? route(url, method, sent)
            : route;
      if (file !== undefined)
        return Promise.resolve(
          // The bytes are handed over as they are; the cast is for the typed-array generics alone.
          new Response(file.bytes as BodyInit, {
            status,
            headers: { 'content-type': file.mediaType },
          }),
        );
      return Promise.resolve(
        new Response(JSON.stringify(body), {
          status,
          headers: {
            'content-type': status >= 400 ? 'application/problem+json' : 'application/json',
          },
        }),
      );
    },
  );
}
