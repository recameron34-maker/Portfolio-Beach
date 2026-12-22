import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import type { EngineRequest, EngineResponse } from '../protocol.js';

/*
 * The other half of the parity tests: the same request sent to a real server over HTTP, and the
 * parts of an answer the two halves are compared by.
 */

export type Send = (request: EngineRequest) => Promise<EngineResponse>;

/** Listens on a free local port and sends requests to it. */
export async function overHttp(server: Server): Promise<Send> {
  // Both ends run in this process: while the page works out its answer the server's own limit on an
  // idle connection runs out, and the next request would go out on one that is being closed.
  server.keepAliveTimeout = 0;
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as AddressInfo;
  return async ({ method, path, headers, body }) => {
    const answer = await fetch(`http://127.0.0.1:${port}${path}`, {
      method,
      headers,
      ...(body === null ? {} : { body }),
    });
    return {
      status: answer.status,
      headers: Object.fromEntries(answer.headers),
      body: new Uint8Array(await answer.arrayBuffer()),
    };
  };
}

/**
 * Headers that belong to the server, its connection or a document opened in a browser, and say
 * nothing of the answer itself.
 */
const CARRIER_HEADERS = new Set([
  'connection',
  'date',
  'keep-alive',
  'transfer-encoding',
  'x-powered-by',
  // helmet's (apps/api/src/app.ts): rules for a page the server would show.
  'content-security-policy',
  'cross-origin-opener-policy',
  'cross-origin-resource-policy',
  'origin-agent-cluster',
  'referrer-policy',
  'strict-transport-security',
  'x-content-type-options',
  'x-dns-prefetch-control',
  'x-download-options',
  'x-frame-options',
  'x-permitted-cross-domain-policies',
  'x-xss-protection',
]);

/** The headers that carry meaning. Express's own weak tag of every body is a cache validator, and no answer is cached. */
export function meaningfulHeaders(headers: Record<string, string>): Record<string, string> {
  return Object.fromEntries(
    Object.entries(headers)
      .filter(
        ([name, value]) =>
          !CARRIER_HEADERS.has(name) && !(name === 'etag' && value.startsWith('W/')),
      )
      .sort(([a], [b]) => (a < b ? -1 : 1)),
  );
}

export const textOf = (answer: EngineResponse): string => new TextDecoder().decode(answer.body);

export const jsonOf = (answer: EngineResponse): unknown => JSON.parse(textOf(answer));

/** What two answers are compared by: the status, the meaningful headers and the body. */
export function comparable(answer: EngineResponse): {
  status: number;
  headers: Record<string, string>;
  body: string;
} {
  return {
    status: answer.status,
    headers: meaningfulHeaders(answer.headers),
    body: textOf(answer),
  };
}
