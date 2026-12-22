import { ExpressAdapter } from '@nestjs/platform-express';
import type { Server } from 'node:http';
import { RequestMethod, StreamableFile } from '@nestjs/common';
import { afterEach, describe, expect, it } from 'vitest';
import { PageAdapter } from './page-adapter.js';
import type { ErrorHandler, Handler } from './page-router.js';
import type { EngineRequest } from './protocol.js';
import { comparable, overHttp, textOf } from './test/over-http.js';

/*
 * The page adapter beside Nest's own Express adapter: the same handlers are given to both, the
 * same requests are sent to both, and the answers are the same.
 */

/** What the tests give to either adapter, in the page's own words for a handler. */
interface Adapter {
  use(handler: Handler): unknown;
  use(path: string, handler: Handler): unknown;
  use(handler: ErrorHandler): unknown;
  get(path: string, handler: Handler): unknown;
  post(path: string, handler: Handler): unknown;
  put(path: string, handler: Handler): unknown;
  patch(path: string, handler: Handler): unknown;
  delete(path: string, handler: Handler): unknown;
  all(path: string, handler: Handler): unknown;
  useBodyParser(type: 'json', rawBody: boolean, options: { limit: number }): unknown;
  createMiddlewareFactory(method: RequestMethod): (path: string, handler: Handler) => unknown;
  setHeader(response: unknown, name: string, value: string): unknown;
  appendHeader(response: unknown, name: string, value: string): unknown;
  reply(response: unknown, body: unknown, status?: number): unknown;
}

const open: ExpressAdapter[] = [];
afterEach(async () => {
  for (const adapter of open.splice(0)) await adapter.close();
});

/** Sends each request through both adapters, compares the answers and returns the page's. */
async function both(
  register: (adapter: Adapter) => void,
  requests: Partial<EngineRequest>[],
): Promise<{ status: number; headers: Record<string, string>; body: string }[]> {
  const express = new ExpressAdapter();
  express.initHttpServer({});
  open.push(express);
  register(express as unknown as Adapter);
  const page = new PageAdapter();
  register(page);
  const send = await overHttp(express.getHttpServer() as Server);
  const answers = [];
  for (const partial of requests) {
    const request: EngineRequest = {
      method: 'GET',
      path: '/',
      headers: {},
      body: null,
      ...partial,
    };
    const expected = comparable(await send(request));
    const answer = comparable(await page.handle(request));
    expect(answer, `${request.method} ${request.path}`).toEqual(expected);
    answers.push(answer);
  }
  return answers;
}

/** Answers with what the handler was given, so the two adapters' requests can be compared. */
const echo: Handler = (req, res) =>
  res.json({
    method: req.method,
    url: req.url,
    originalUrl: req.originalUrl,
    baseUrl: req.baseUrl,
    path: req.path,
    query: req.query,
    params: req.params,
    body: req.body === undefined ? 'no body' : req.body,
    tag: req.header('If-Match') ?? null,
  });

/** The last in line, as Nest's own is: what no route took. */
const noSuchRoute: Handler = (_req, res) => res.status(404).send('no such route');

const answerErrors: ErrorHandler = (error, _req, res, _next) => {
  const { status, message } = error as { status?: number; message?: string };
  res.status(status ?? 500).json({ failed: status === undefined ? message : 'refused' });
};

describe('routes', () => {
  it('reads params, the query and headers the same way', async () => {
    const [plain, repeated] = await both(
      (a) => {
        a.get('/things/:id/parts/:part', echo);
        a.get('/things/:id', echo);
        a.use(noSuchRoute);
      },
      [
        { path: '/things/a%20b/parts/7?x=1', headers: { 'if-match': '"3"' } },
        { path: '/things/1?q=a&q=b&empty=&bare&q=c+d%2B' },
        { path: '/things/1?__proto__=x&constructor=y' },
        { path: '/things/caf%C3%A9?name=caf%C3%A9' },
        { path: '/THINGS/Mixed/Parts/Case' },
        { path: '/things/1/' },
        { path: '/things/1//' },
        { path: '/things//parts/7' },
        { path: '/things/1/parts/7/more' },
        { path: '/things' },
        { path: '/things/%74?bad=%ZZ&worse=%FF' },
      ],
    );
    expect(JSON.parse(plain!.body)).toMatchObject({
      params: { id: 'a b', part: '7' },
      query: { x: '1' },
      tag: '"3"',
    });
    expect(JSON.parse(repeated!.body)).toMatchObject({
      query: { q: ['a', 'b', 'c d+'], empty: '', bare: '' },
    });
  });

  it('answers by method, HEAD through GET, and leaves an unknown route unanswered with a 404', async () => {
    const page = new PageAdapter();
    page.get('/things', echo);
    const missing = await page.handle({ method: 'GET', path: '/none', headers: {}, body: null });
    expect(missing.status).toBe(404);
    expect(missing.body).toHaveLength(0);
    const answers = await both(
      (a) => {
        a.get('/things', echo);
        a.post('/things', (_req, res) => res.status(201).send('made'));
        a.put('/things', (_req, res) => res.send('put'));
        a.patch('/things', (_req, res) => res.send('patched'));
        a.delete('/things', (_req, res) => res.status(204).send());
        a.all('/any', (req, res) => res.send(req.method));
        a.use(noSuchRoute);
      },
      [
        { path: '/things' },
        { method: 'HEAD', path: '/things' },
        { method: 'POST', path: '/things' },
        { method: 'PUT', path: '/things' },
        { method: 'PATCH', path: '/things' },
        { method: 'DELETE', path: '/things' },
        { method: 'DELETE', path: '/any' },
        { method: 'POST', path: '/none' },
      ],
    );
    expect(answers.map((a) => a.status)).toEqual([200, 200, 201, 200, 200, 204, 200, 404]);
    expect(answers[1]!.body).toBe('');
  });

  it('refuses a path that does not start at the root, and a pattern it does not know', async () => {
    const page = new PageAdapter();
    await expect(
      page.handle({ method: 'GET', path: 'things', headers: {}, body: null }),
    ).rejects.toThrow('must start with /');
    for (const pattern of ['/a{/:b}', '/a/:b-:c', '/a(b)', '/*rest/more', '/a/*'])
      expect(() => page.get(pattern, echo), pattern).toThrow('does not know');
  });
});

describe('middleware', () => {
  it('runs in order, for a path and everything below it, with the path taken off the address', async () => {
    const [below] = await both(
      (a) => {
        a.use((req, res, next) => {
          res.setHeader('x-first', req.path);
          next();
        });
        a.use('/area', (req, res, next) => {
          res.setHeader('x-area', `${req.baseUrl}|${req.url}|${req.path}`);
          next();
        });
        a.use('/area/shut', echo);
        a.use('/whole/*rest', echo);
        a.get('/area/:id', echo);
        a.get('/areas', echo);
      },
      [
        { path: '/area/1?x=2' },
        { path: '/Area/1' },
        { path: '/areas' },
        { path: '/area/shut' },
        { path: '/area/shut/deep/er?x=1' },
        { path: '/whole/deep/er?x=1' },
      ],
    );
    expect(below!.headers['x-area']).toBe('/area|/1?x=2|/1');
    expect(JSON.parse(below!.body)).toMatchObject({ path: '/area/1', baseUrl: '' });
  });

  it('gives Nest a wildcard, one method and an exact path', async () => {
    const mark =
      (name: string): Handler =>
      (req, res, next) => {
        res.setHeader(`x-${name}`, JSON.stringify(req.params));
        next();
      };
    await both(
      (a) => {
        a.createMiddlewareFactory(RequestMethod.ALL)('/*path', mark('every'));
        a.createMiddlewareFactory(RequestMethod.ALL)('/exact$', mark('exact'));
        a.createMiddlewareFactory(RequestMethod.POST)('/exact', mark('post'));
        a.get('/exact', echo);
        a.post('/exact', echo);
        a.get('/exact/below', echo);
        a.get('/', echo);
      },
      [
        { path: '/exact' },
        { method: 'POST', path: '/exact' },
        { path: '/exact/below' },
        { path: '/' },
      ],
    );
  });
});

describe('errors', () => {
  it('takes one from a throw, a rejected promise or next to the error handler, past the routes between', async () => {
    const answers = await both(
      (a) => {
        a.get('/throws', () => {
          throw new Error('thrown');
        });
        a.get('/rejects', () => Promise.reject(new Error('rejected')));
        a.get('/late', async () => {
          await new Promise((resolve) => setTimeout(resolve, 5));
          throw new Error('late');
        });
        a.get('/next', (_req, _res, next) => {
          next(new Error('passed on'));
        });
        a.use((_req, res) => res.status(404).send('not here'));
        a.use(answerErrors);
      },
      [{ path: '/throws' }, { path: '/rejects' }, { path: '/late' }, { path: '/next' }],
    );
    expect(answers.map((a) => a.body)).toEqual([
      '{"failed":"thrown"}',
      '{"failed":"rejected"}',
      '{"failed":"late"}',
      '{"failed":"passed on"}',
    ]);
  });

  it('refuses a param that cannot be decoded', async () => {
    const [bad] = await both(
      (a) => {
        a.get('/things/:id', echo);
        a.use(answerErrors);
      },
      [{ path: '/things/%FF' }, { path: '/things/%ZZ' }],
    );
    expect(bad!.status).toBe(400);
  });

  it('reaches the caller when no handler takes it', async () => {
    const page = new PageAdapter();
    page.get('/throws', () => {
      throw new Error('nobody took this');
    });
    await expect(
      page.handle({ method: 'GET', path: '/throws', headers: {}, body: null }),
    ).rejects.toThrow('nobody took this');
  });
});

describe('the body of a request', () => {
  const json = { 'content-type': 'application/json' };
  const parse = (a: Adapter): void => {
    a.useBodyParser('json', false, { limit: 64 });
    a.post('/things', echo);
    a.patch('/things', echo);
    a.use(answerErrors);
  };

  it('is read as JSON when it says it is, and refused when it is not', async () => {
    const answers = await both(parse, [
      { method: 'POST', path: '/things', headers: json, body: '{"a":[1,null,"é"]}' },
      { method: 'POST', path: '/things', headers: json, body: '  [1]' },
      { method: 'POST', path: '/things', headers: json, body: '\ufeff{"a":1}' },
      {
        method: 'POST',
        path: '/things',
        headers: { 'content-type': 'Application/JSON; charset=utf-8' },
        body: '{}',
      },
      { method: 'POST', path: '/things', headers: json, body: null },
      { method: 'PATCH', path: '/things', headers: json, body: '' },
      { method: 'POST', path: '/things', body: null },
      { method: 'POST', path: '/things', headers: { 'content-type': 'text/plain' }, body: '{}' },
      { method: 'POST', path: '/things', headers: json, body: '{"a":' },
      { method: 'POST', path: '/things', headers: json, body: '"text"' },
      { method: 'POST', path: '/things', headers: json, body: '42' },
      { method: 'POST', path: '/things', headers: json, body: '   ' },
    ]);
    expect(answers.map((a) => a.status)).toEqual([
      200, 200, 200, 200, 200, 200, 200, 200, 400, 400, 400, 400,
    ]);
    expect(JSON.parse(answers[4]!.body)).toMatchObject({ body: {} });
    expect(JSON.parse(answers[7]!.body)).toMatchObject({ body: 'no body' });
  });

  it('is measured in bytes against the limit', async () => {
    // 64 bytes is the limit: 28 letters of two bytes, the quotes, the braces and the name.
    const fits = `{"a":"${'é'.repeat(28)}"}`;
    expect(new TextEncoder().encode(fits)).toHaveLength(64);
    const answers = await both(parse, [
      { method: 'POST', path: '/things', headers: json, body: fits },
      { method: 'POST', path: '/things', headers: json, body: `${fits} ` },
      { method: 'POST', path: '/things', headers: json, body: 'x'.repeat(500) },
    ]);
    expect(answers.map((a) => a.status)).toEqual([200, 413, 413]);
  });

  it('knows no other kind of body', () => {
    expect(() => new PageAdapter().useBodyParser('text', false, {})).toThrow('JSON');
  });
});

describe('the answer', () => {
  it('has the type, the length and the body Express gives it', async () => {
    const bytes = new Uint8Array([0, 255, 7]);
    await both(
      (a) => {
        a.get('/text', (_req, res) => res.send('é'));
        a.get('/csv', (_req, res) => {
          a.setHeader(res, 'Content-Type', 'text/csv');
          return res.send('a,b');
        });
        a.get('/bytes', (_req, res) => res.send(bytes));
        a.get('/problem', (_req, res) =>
          res.status(409).type('application/problem+json').send({ detail: 'no' }),
        );
        a.get('/nothing', (_req, res) => res.send());
        a.get('/null', (_req, res) => res.send(null));
        a.get('/none', (_req, res) => res.status(204).send({ a: 1 }));
        a.get('/reset', (_req, res) => res.status(205).send('gone'));
        a.get('/latin', (_req, res) => res.type('text/plain; charset=latin1').send('é'));
        a.get('/headers', (_req, res) => {
          res.setHeader('X-Many', ['a', 'b']);
          res.setHeader('X-Number', 7);
          res.setHeader('X-Gone', '1');
          res.removeHeader('x-gone');
          a.appendHeader(res, 'X-Added', 'one');
          a.appendHeader(res, 'X-Added', 'two');
          return res.json({ number: res.getHeader('x-number'), gone: res.hasHeader('X-Gone') });
        });
      },
      [
        '/text',
        '/csv',
        '/bytes',
        '/problem',
        '/nothing',
        '/null',
        '/none',
        '/reset',
        '/latin',
        '/headers',
      ].map((path) => ({ path })),
    );
  });

  it("answers Nest's replies the same way: values, nothing, and a file", async () => {
    const bytes = new TextEncoder().encode('a made-up file');
    const replies: [string, unknown, number | undefined][] = [
      ['/object', { a: 1 }, undefined],
      ['/array', [], 201],
      ['/string', 'plain', undefined],
      ['/number', 7, undefined],
      ['/nothing', undefined, 202],
      ['/truth', false, undefined],
      ['/empty', '', undefined],
      ['/bytes', bytes, undefined],
      ['/file', 'file', undefined],
      ['/named', 'named', undefined],
    ];
    const answers = await both(
      (a) => {
        for (const [path, value, status] of replies)
          a.get(path, (_req, res) => {
            const file =
              value === 'file'
                ? new StreamableFile(bytes)
                : value === 'named'
                  ? new StreamableFile(bytes, {
                      type: 'text/plain',
                      disposition: 'attachment; filename="made-up.txt"',
                    })
                  : value;
            return a.reply(res, file, status);
          });
      },
      replies.map(([path]) => ({ path })),
    );
    expect(answers.at(-1)).toEqual({
      status: 200,
      headers: {
        'content-disposition': 'attachment; filename="made-up.txt"',
        'content-length': '14',
        'content-type': 'text/plain',
      },
      body: 'a made-up file',
    });
  });

  it('tells its listeners once it is finished, and is sent only once', async () => {
    const page = new PageAdapter();
    const heard: string[] = [];
    let second: unknown;
    page.get('/things', (_req, res) => {
      const twice = (): void => void heard.push(`finish ${res.statusCode}`);
      res.on('finish', twice).once('close', () => heard.push('close'));
      res.status(201).send('made');
      expect(page.isHeadersSent(res)).toBe(true);
      try {
        res.send('again');
      } catch (error) {
        second = error;
      }
    });
    const answer = await page.handle({ method: 'GET', path: '/things', headers: {}, body: null });
    expect(textOf(answer)).toBe('made');
    expect(heard).toEqual(['finish 201', 'close']);
    expect((second as Error).message).toContain('already sent');
  });

  it('is not sent by what a page has no use for', () => {
    const page = new PageAdapter();
    expect(() => page.enableCors()).toThrow('page');
    expect(() => page.useStaticAssets()).toThrow('page');
    expect(() => page.setViewEngine()).toThrow('page');
    expect(() => page.render()).toThrow('page');
    expect(() => page.redirect()).toThrow('page');
  });
});
