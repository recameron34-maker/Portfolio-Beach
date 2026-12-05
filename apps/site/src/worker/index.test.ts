import { describe, expect, it } from 'vitest';
import { HSTS, handleRequest } from './handler.js';
import type { Env } from './handler.js';
import * as entry from './index.js';
import worker from './index.js';

/** A stand-in for the static files: answers every request with the response it was given. */
function assets(answer: () => Response): { env: Env; seen: Request[] } {
  const seen: Request[] = [];
  return {
    seen,
    env: {
      ASSETS: {
        fetch(request: Request): Promise<Response> {
          seen.push(request);
          return Promise.resolve(answer());
        },
      },
    },
  };
}

const page = (): Response =>
  new Response('<!doctype html><title>Portfolio Beach</title>', {
    status: 200,
    headers: {
      'content-type': 'text/html; charset=utf-8',
      'cache-control': 'public, max-age=0, must-revalidate',
      etag: '"abc123"',
    },
  });

describe('the site Worker, plain http', () => {
  it('redirects a GET with 301 to https, keeping host, path and query', async () => {
    const { env, seen } = assets(page);
    const response = await handleRequest(
      new Request('http://site.example/demo/index.html?tab=2&q=a%20b'),
      env,
    );
    expect(response.status).toBe(301);
    expect(response.headers.get('location')).toBe(
      'https://site.example/demo/index.html?tab=2&q=a%20b',
    );
    expect(seen).toHaveLength(0);
  });

  it('redirects a HEAD with 301 too', async () => {
    const { env } = assets(page);
    const response = await handleRequest(
      new Request('http://site.example/', { method: 'HEAD' }),
      env,
    );
    expect(response.status).toBe(301);
    expect(response.headers.get('location')).toBe('https://site.example/');
  });

  it.each(['POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'])(
    'redirects a %s with 308, so the method and body are kept',
    async (method) => {
      const { env, seen } = assets(page);
      const response = await handleRequest(
        new Request('http://site.example/form?x=1', {
          method,
          ...(method === 'OPTIONS' ? {} : { body: 'a=1' }),
        }),
        env,
      );
      expect(response.status).toBe(308);
      expect(response.headers.get('location')).toBe('https://site.example/form?x=1');
      expect(seen).toHaveLength(0);
    },
  );

  it('sends the redirect with no body worth reading', async () => {
    const { env } = assets(page);
    const response = await handleRequest(new Request('http://site.example/'), env);
    expect(await response.text()).toBe('');
  });

  it('redirects a request for another host to that same host, never elsewhere', async () => {
    const { env } = assets(page);
    const other = await handleRequest(new Request('http://other.example/a/b?c=d'), env);
    expect(other.headers.get('location')).toBe('https://other.example/a/b?c=d');

    // A path that looks like another address stays a path on the request's own host.
    const tricky = await handleRequest(new Request('http://site.example//evil.example/x'), env);
    const target = new URL(tricky.headers.get('location') ?? '');
    expect(target.protocol).toBe('https:');
    expect(target.host).toBe('site.example');
    expect(target.pathname).toBe('//evil.example/x');

    const encoded = await handleRequest(
      new Request('http://site.example/%2F%2Fevil.example?next=https://evil.example/'),
      env,
    );
    const target2 = new URL(encoded.headers.get('location') ?? '');
    expect(target2.host).toBe('site.example');
    expect(target2.search).toBe('?next=https://evil.example/');
  });

  it('sends a plain http request on another port to the standard https port', async () => {
    const { env } = assets(page);
    const response = await handleRequest(new Request('http://site.example:8080/a?b=1'), env);
    expect(response.status).toBe(301);
    expect(response.headers.get('location')).toBe('https://site.example/a?b=1');
  });

  it('is the Worker entry point (default export)', async () => {
    const { env } = assets(page);
    const response = await worker.fetch(new Request('http://site.example/x'), env);
    expect(response.status).toBe(301);
    expect(response.headers.get('location')).toBe('https://site.example/x');
  });
});

describe('the site Worker, entry module', () => {
  it('exports the handler object and nothing else, or the runtime refuses to start it', () => {
    // workerd reads every export of the entry module as a handler: an exported constant stopped
    // a local run with "Incorrect type for map entry" (2026-12-04).
    expect(Object.keys(entry)).toEqual(['default']);
    expect(Object.keys(worker)).toEqual(['fetch']);
  });
});

describe('the site Worker, https', () => {
  it('is 180 days of HSTS for this host only, with no subdomains and no preload', () => {
    expect(HSTS).toBe('max-age=15552000');
    expect(15552000).toBe(180 * 24 * 60 * 60);
  });

  it('passes the request to the static files and adds HSTS, keeping everything else', async () => {
    const { env, seen } = assets(page);
    const request = new Request('https://site.example/demo/?tab=2');
    const response = await handleRequest(request, env);

    expect(seen).toEqual([request]);
    expect(response.status).toBe(200);
    expect(response.headers.get('strict-transport-security')).toBe('max-age=15552000');
    expect(response.headers.get('content-type')).toBe('text/html; charset=utf-8');
    expect(response.headers.get('cache-control')).toBe('public, max-age=0, must-revalidate');
    expect(response.headers.get('etag')).toBe('"abc123"');
    expect(await response.text()).toBe('<!doctype html><title>Portfolio Beach</title>');
  });

  it('keeps a 404 from the static files a 404, with its page and the HSTS header', async () => {
    const { env } = assets(
      () =>
        new Response('<!doctype html><title>Not found</title>', {
          status: 404,
          statusText: 'Not Found',
          headers: { 'content-type': 'text/html; charset=utf-8' },
        }),
    );
    const response = await handleRequest(new Request('https://site.example/no-such-page'), env);
    expect(response.status).toBe(404);
    expect(response.statusText).toBe('Not Found');
    expect(response.headers.get('strict-transport-security')).toBe('max-age=15552000');
    expect(response.headers.get('content-type')).toBe('text/html; charset=utf-8');
    expect(await response.text()).toBe('<!doctype html><title>Not found</title>');
  });

  it('keeps a 304 from the static files a 304 with no body', async () => {
    const { env } = assets(
      () => new Response(null, { status: 304, headers: { etag: '"abc123"' } }),
    );
    const response = await handleRequest(
      new Request('https://site.example/', { headers: { 'if-none-match': '"abc123"' } }),
      env,
    );
    expect(response.status).toBe(304);
    expect(response.body).toBeNull();
    expect(response.headers.get('etag')).toBe('"abc123"');
    expect(response.headers.get('strict-transport-security')).toBe('max-age=15552000');
  });

  it('passes an https POST to the static files as it is, without a redirect', async () => {
    const { env, seen } = assets(page);
    const response = await handleRequest(
      new Request('https://site.example/', { method: 'POST', body: 'a=1' }),
      env,
    );
    expect(seen).toHaveLength(1);
    expect(response.status).toBe(200);
    expect(response.headers.get('location')).toBeNull();
  });
});
