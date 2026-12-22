import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/*
 * How the page gets its engine: the build names the worker's file by its content, and says which
 * one it is in a small file that is asked for fresh.
 */

const started: { url: string; options: WorkerOptions | undefined }[] = [];
class TestWorker extends EventTarget {
  constructor(url: URL, options?: WorkerOptions) {
    super();
    started.push({ url: url.href, options });
  }
}
const manifest = (worker = '0123456789abcdef/worker.a1.js'): Response => Response.json({ worker });
const answers = (...given: (Response | Error)[]) => {
  const fetching = vi.fn((_url: URL, _init?: RequestInit): Promise<Response> => {
    const next = given.shift() ?? manifest();
    return next instanceof Error ? Promise.reject(next) : Promise.resolve(next);
  });
  vi.stubGlobal('fetch', fetching);
  return fetching;
};
/** The module as a page that was just opened has it. */
const page = async () => {
  vi.resetModules();
  const [{ createEngine }, { SignedOutError }] = await Promise.all([
    import('./engine.js'),
    import('./server.js'),
  ]);
  return { createEngine, SignedOutError };
};

beforeEach(() => {
  started.length = 0;
  vi.stubGlobal('Worker', TestWorker);
});
afterEach(() => {
  vi.unstubAllGlobals();
});

describe('the engine of the page', () => {
  it('starts the worker that the build names, beside the page', async () => {
    const fetching = answers(manifest());
    const { createEngine } = await page();
    await createEngine();
    expect(fetching.mock.calls.map(([url, init]) => [url.href, init])).toEqual([
      ['http://localhost:3000/engine/manifest.json', { cache: 'no-store' }],
    ]);
    expect(started).toEqual([
      {
        url: 'http://localhost:3000/engine/0123456789abcdef/worker.a1.js',
        options: { type: 'module' },
      },
    ]);
  });

  it('starts the same one again, never one of a later release under older pages', async () => {
    const fetching = answers(manifest(), manifest('ffffffffffffffff/worker.b2.js'));
    const { createEngine } = await page();
    await createEngine();
    await createEngine();
    expect(fetching).toHaveBeenCalledTimes(1);
    expect(new Set(started.map(({ url }) => url)).size).toBe(1);
  });

  it('says that the sign-in ended, and works once the person signed in again', async () => {
    answers(new Response(null, { status: 401 }), manifest());
    const { createEngine, SignedOutError } = await page();
    await expect(createEngine()).rejects.toBeInstanceOf(SignedOutError);
    expect(started).toEqual([]);
    await createEngine();
    expect(started).toHaveLength(1);
  });

  it.each([
    ['no answer', new TypeError('Failed to fetch')],
    ['a site that does not answer', new Response('Try again.', { status: 503 })],
    ['a page in its place', new Response('<!doctype html>')],
    ['a file that names nothing', Response.json({ files: [] })],
  ])('says in plain words that it could not be loaded: %s', async (_, answer) => {
    answers(answer);
    const { createEngine } = await page();
    await expect(createEngine()).rejects.toThrow(
      'The portal could not be loaded. Check your connection, then try again.',
    );
    expect(started).toEqual([]);
  });
});
