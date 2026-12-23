import { describe, expect, it } from 'vitest';
import { APP_POLICY, namesPrivateFolder, servePortal } from './portal-routes.js';
import type { PortalRequest } from './portal-routes.js';

const SITE = 'https://site.example';

interface Asked {
  url: string;
  method: string;
  headers: Headers;
  body: string;
}

/** The store and the site's files as the Worker reaches them, remembering what was asked. */
function around(options: { signedIn?: boolean; status?: number } = {}): {
  ask: (method: string, route: string, init?: RequestInit) => Promise<Response | null>;
  store: Asked[];
  files: string[];
} {
  const store: Asked[] = [];
  const files: string[] = [];
  const ask = (method: string, route: string, init: RequestInit = {}): Promise<Response | null> => {
    const input: PortalRequest = {
      request: new Request(`${SITE}/secret/team${route}`, { method, ...init }),
      route: route.split('?')[0]!,
      session: 'the-session',
      adminDigest: 'the-digest',
      store: {
        async fetch(url, sent) {
          store.push({
            url,
            method: sent.method ?? 'GET',
            headers: new Headers(sent.headers),
            body: await new Response(sent.body).text(),
          });
          if (options.signedIn === false)
            return Response.json({ error: 'Your session ended.' }, { status: 401 });
          return new Response('stored', {
            status: options.status ?? 200,
            headers: { 'content-type': 'application/octet-stream', 'x-pb-book': '7' },
          });
        },
      },
      files: {
        fetch(request) {
          const { pathname } = new URL(request.url);
          files.push(pathname);
          return Promise.resolve(
            pathname.endsWith('missing.js')
              ? new Response('page not found', { status: 404 })
              : new Response(`file ${pathname}`, {
                  headers: { 'content-type': 'text/javascript' },
                }),
          );
        },
      },
      reply: (body, status = 200, type = 'text/html', extra = {}) =>
        new Response(body, {
          status,
          headers: {
            'content-type': type,
            'cache-control': 'private, no-store',
            'content-security-policy': "default-src 'none'",
            ...extra,
          },
        }),
      signIn: () => new Response('sign in here', { status: 401 }),
    };
    return servePortal(input);
  };
  return { ask, store, files };
}

describe('the private folder of the site', () => {
  it('is recognized however the address is written', () => {
    for (const path of [
      '/pb-private/',
      '/pb-private/engine/worker-abc.js',
      '/PB-Private/index.html',
      '/%70b-private/index.html',
      '/pb%2Dprivate/index.html',
      '/%2570b-private/x',
      '/demo/../pb-private/x',
      '//pb-private/x',
      '/pb-private%2findex.html',
    ])
      expect(namesPrivateFolder(path), path).toBe(true);
    expect(namesPrivateFolder('/pb%2Dprivat%'), 'a broken escape is refused').toBe(true);
  });

  it('leaves every ordinary address alone', () => {
    for (const path of [
      '/',
      '/demo/',
      '/demo/index.html',
      '/assets/a%20b.png',
      '/secret/team/app/',
    ])
      expect(namesPrivateFolder(path), path).toBe(false);
  });
});

describe("the full portal's files", () => {
  it('are given to someone signed in, under the app policy', async () => {
    const { ask, files, store } = around();
    const page = await ask('GET', '/app/');
    expect(page?.status).toBe(200);
    expect(page?.headers.get('content-security-policy')).toBe(APP_POLICY);
    expect(page?.headers.get('cache-control')).toBe('private, no-store');
    const script = await ask('GET', '/app/assets/index-B1x_9zQk.js');
    expect(script?.headers.get('cache-control')).toBe('private, max-age=31536000, immutable');
    const engine = await ask('GET', '/app/engine/0123456789abcdef/pglite.wasm');
    expect(engine?.headers.get('cache-control')).toBe('private, max-age=31536000, immutable');
    const list = await ask('GET', '/app/engine/manifest.json');
    expect(list?.headers.get('cache-control')).toBe('private, no-store');
    expect(files.slice(0, 2)).toEqual(['/pb-private/', '/pb-private/assets/index-B1x_9zQk.js']);
    expect(new Set(store.map((asked) => `${asked.method} ${asked.url}`))).toEqual(
      new Set(['GET https://book.internal/state']),
    );
    expect(store).toHaveLength(4);
    expect(store[0]?.headers.get('x-pb-session-token')).toBe('the-session');
    expect(store[0]?.headers.get('x-pb-admin')).toBe('the-digest');
  });

  it('include what a phone needs to keep the app on its home screen, from this site alone', async () => {
    const { ask } = around();
    expect(APP_POLICY.split('; ')).toContain("manifest-src 'self'");
    for (const kept of ['/app/app.webmanifest', '/app/icon-192.png'])
      expect((await ask('GET', kept))?.status, kept).toBe(200);
  });

  it('let the page show a PDF from its own memory in every browser, and no other site show the page', () => {
    const rules = new Map(
      APP_POLICY.split('; ').map((rule) => [
        rule.split(' ')[0],
        rule.split(' ').slice(1).join(' '),
      ]),
    );
    // Safari holds the frame of the paper to the rules of the page: who may frame it, and objects.
    expect(rules.get('frame-src')).toBe('blob:');
    expect(rules.get('object-src')).toBe('blob:');
    expect(rules.get('frame-ancestors')).toBe("'self'");
  });

  it('are kept from everyone else: the page asks to sign in, a file is refused', async () => {
    const { ask, files } = around({ signedIn: false });
    expect(await (await ask('GET', '/app/'))?.text()).toBe('sign in here');
    const script = await ask('GET', '/app/engine/worker-abcdefgh.js');
    expect(script?.status).toBe(401);
    expect(files).toEqual([]);
  });

  it('say that the store does not answer when that is so, not that a sign-in would help', async () => {
    const { ask, files } = around({ status: 503 });
    for (const name of ['', 'assets/index-B1x_9zQk.js']) {
      const answer = await ask('GET', `/app/${name}`);
      expect(answer?.status).toBe(503);
      expect(await answer?.text()).toMatch(/does not answer just now/);
    }
    expect(files).toEqual([]);
  });

  it('answer 404 for one that is not there and never look outside the folder', async () => {
    const { ask, files } = around();
    expect((await ask('GET', '/app/assets/missing.js'))?.status).toBe(404);
    for (const name of ['%2e%2e/index.html', 'a//b.js', '.env', 'assets/..%2f..%2findex.html'])
      expect((await ask('GET', `/app/${name}`))?.status, name).toBe(404);
    expect(files).toEqual(['/pb-private/assets/missing.js']);
  });

  it('send the short address to the one with the slash', async () => {
    const { ask } = around();
    expect((await ask('GET', '/app'))?.headers.get('location')).toBe('/secret/team/app/');
  });
});

describe('the book and the files', () => {
  it('pass through to the store with the sign-in and nothing else of the browser', async () => {
    const { ask, store } = around();
    const saved = await ask('POST', '/book', {
      body: 'the book',
      headers: {
        'x-pb-base': '6',
        'x-pb-note': 'Added%20a%20file',
        'x-pb-seat': 'seat-1',
        'x-pb-admin': 'forged',
        'x-pb-session-token': 'forged',
        cookie: 'a=b',
      },
    });
    expect(saved?.status).toBe(200);
    expect(saved?.headers.get('x-pb-book')).toBe('7');
    const [asked] = store;
    expect(asked).toMatchObject({
      url: 'https://book.internal/book',
      method: 'POST',
      body: 'the book',
    });
    expect(Object.fromEntries(asked!.headers)).toMatchObject({
      'x-pb-base': '6',
      'x-pb-note': 'Added%20a%20file',
      'x-pb-seat': 'seat-1',
      'x-pb-session-token': 'the-session',
      'x-pb-admin': 'the-digest',
    });
    expect(asked!.headers.has('cookie')).toBe(false);
  });

  it('hand the sign-in over under a name the host leaves out of its logs', async () => {
    // The host can log the headers of every request, also of those to the store. It blanks a value
    // only when the name says what it is (Cloudflare's page on Workers Logs, read 2026-12-22).
    const { ask, store } = around();
    await ask('GET', '/book/state');
    await ask('GET', '/app/');
    const names = store.flatMap(({ headers }) =>
      [...headers].filter(([, value]) => value.includes('the-session')).map(([name]) => name),
    );
    expect(names).toHaveLength(2);
    for (const name of names) expect(name).toMatch(/^cookie$|auth|jwt|key|secret|token/);
  });

  it('keep the query of a version and the status of a refusal', async () => {
    const { ask, store } = around({ status: 409 });
    expect(
      (await ask('POST', '/book/restore?version=3', { headers: { 'x-pb-base': '9' } }))?.status,
    ).toBe(409);
    await ask('GET', '/book?version=3');
    const sha = 'a'.repeat(64);
    await ask('PUT', `/files/${sha}`, { body: 'pdf' });
    await ask('GET', `/logo?v=${sha}`);
    await ask('POST', '/logo/remove');
    expect(store.map((asked) => asked.url)).toEqual([
      'https://book.internal/restore?version=3',
      'https://book.internal/book?version=3',
      `https://book.internal/files/${sha}`,
      `https://book.internal/logo?v=${sha}`,
      'https://book.internal/logo/remove',
    ]);
  });

  it('leave every other address to the routes that were there', async () => {
    const { ask, store } = around();
    for (const route of [
      '',
      '/',
      '/state',
      '/members',
      '/portal',
      '/files/short',
      '/books',
      '/toString',
    ])
      expect(await ask('GET', route), route).toBeNull();
    expect(store).toEqual([]);
  });
});
