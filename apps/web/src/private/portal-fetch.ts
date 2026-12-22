import { isApiPath } from '../preview/keys.js';
import type { BookDesk } from './desk.js';
import type { EngineRequest } from './engine.js';

/** Statuses whose answer has no body at all, by the Fetch standard. */
const EMPTY = new Set([204, 205, 304]);

async function requestOf(
  url: URL,
  input: RequestInfo | URL,
  init: RequestInit | undefined,
): Promise<EngineRequest> {
  const request = input instanceof Request ? input : undefined;
  const headers: Record<string, string> = {};
  new Headers(init?.headers ?? request?.headers).forEach((value, name) => {
    headers[name] = value;
  });
  const body = init?.body;
  return {
    method: (init?.method ?? request?.method ?? 'GET').toUpperCase(),
    path: url.pathname + url.search,
    headers,
    // Every write of the app sends JSON text; anything else is read as text the way fetch would.
    body:
      typeof body === 'string'
        ? body
        : body !== undefined && body !== null
          ? await new Response(body).text()
          : request !== undefined && request.body !== null
            ? await request.text()
            : null,
  };
}

/**
 * The page's fetch in the private portal: a request to the API is answered by the engine in this
 * browser and never leaves it; anything else (the app's own files, the private store) goes out
 * as it is.
 */
export function createPortalFetch(desk: BookDesk, realFetch: typeof fetch): typeof fetch {
  return async (input, init) => {
    const url = new URL(
      typeof input === 'string' ? input : input instanceof URL ? input.href : input.url,
      window.location.href,
    );
    if (url.origin !== window.location.origin || !isApiPath(url.pathname))
      return realFetch(input, init);
    init?.signal?.throwIfAborted();
    const answer = await desk.request(await requestOf(url, input, init));
    init?.signal?.throwIfAborted();
    return new Response(EMPTY.has(answer.status) ? null : (answer.body as BodyInit), {
      status: answer.status,
      headers: answer.headers,
    });
  };
}
