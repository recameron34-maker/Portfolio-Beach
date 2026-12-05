/**
 * What the website's Worker on Cloudflare does (the entry module is index.ts; wrangler.toml at
 * the repository root names it in `main`, with `run_worker_first = true` so it sees every request
 * before the static files do).
 *
 * It does two things and nothing else:
 * - A request over plain http gets a redirect to the same host name, path and query on https:
 *   301 for GET and HEAD, 308 for any other method so the method and body are kept. The target
 *   is built from the request's own URL only, so it can never point at another host.
 * - A request over https goes to the static files unchanged, and their answer comes back with
 *   its status and headers as they are, plus Strict-Transport-Security.
 *
 * Why it exists: on 2026-12-04 the domain answered plain http with the page itself, and the
 * zone's "Always Use HTTPS" setting did not change that (decision 0015, amendment of that date).
 */

/** The one binding the Worker uses: the site's static files (`[assets] binding = "ASSETS"`). */
export interface Env {
  readonly ASSETS: { fetch(request: Request): Promise<Response> };
}

/**
 * 180 days. No includeSubDomains and no preload: the owner will change the domain later, and
 * other hosts may live under it.
 */
export const HSTS = 'max-age=15552000';

/** GET and HEAD may become GET on a 301; every other method is kept by a 308. */
const MOVED_PERMANENTLY = 301;
const PERMANENT_REDIRECT = 308;

/** The same request on https: same host name, path and query, on the standard https port. */
function httpsAddress(url: URL): string {
  const target = new URL(url.href);
  target.protocol = 'https:';
  target.port = '';
  return target.href;
}

/** Answers one request: a redirect for plain http, the static files with HSTS for https. */
export async function handleRequest(request: Request, env: Env): Promise<Response> {
  const url = new URL(request.url);
  if (url.protocol === 'http:') {
    const status =
      request.method === 'GET' || request.method === 'HEAD'
        ? MOVED_PERMANENTLY
        : PERMANENT_REDIRECT;
    return new Response(null, { status, headers: { location: httpsAddress(url) } });
  }

  const files = await env.ASSETS.fetch(request);
  // The static files' headers may be read-only, so the answer is copied with one header added.
  const headers = new Headers(files.headers);
  headers.set('strict-transport-security', HSTS);
  return new Response(files.body, {
    status: files.status,
    statusText: files.statusText,
    headers,
  });
}
