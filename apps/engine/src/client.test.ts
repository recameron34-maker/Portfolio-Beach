import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createLogger } from '@pb/api/dist/common/logging.js';
import { loadMigrations } from '@pb/db';
import { openBook } from './book-file.js';
import { EngineClient, EngineError } from './client.js';
import { Engine } from './engine.js';
import type { EngineAsk, EngineStart, EngineStep, EngineWord } from './protocol.js';
import { makeReadyMade, readyMadeOr } from './ready-made.js';
import { serveEngine } from './serve.js';
import type { StartEngine } from './serve.js';
import { configFolder } from './test/configured.js';
import { jsonOf } from './test/over-http.js';

/*
 * The page's end and the worker's end of one conversation, with a message channel between them:
 * what is said is copied on its way, as it is to a worker. The built worker itself is started in
 * a browser by scripts/check-browser.mjs.
 */

/** A worker that runs in this thread. */
class HereWorker extends EventTarget {
  readonly #port: MessagePort;
  stopped = false;

  constructor(start: StartEngine) {
    super();
    const { port1, port2 } = new MessageChannel();
    this.#port = port1;
    port1.onmessage = ({ data }: MessageEvent<EngineWord>) =>
      this.dispatchEvent(new MessageEvent('message', { data }));
    serveEngine(port2, start);
  }

  postMessage(message: EngineAsk, transfer: Transferable[] = []): void {
    this.#port.postMessage(message, transfer);
  }

  /** What a browser tells the page when the worker's program fails. */
  fail(message: string): void {
    this.dispatchEvent(Object.assign(new Event('error', { cancelable: true }), { message }));
  }

  terminate(): void {
    this.stopped = true;
    this.#port.close();
  }
}
const clientOf = (worker: HereWorker, onStep?: (step: EngineStep) => void): EngineClient =>
  new EngineClient(worker as unknown as Worker, onStep);

const input: EngineStart = {
  seat: { id: 'trial-owner', name: 'Alex Example', role: 'owner' },
  organization: 'Example Capital',
  book: null,
  filesUrl: '/files',
};
const me = {
  method: 'GET',
  path: '/api/v1/auth/me',
  headers: { authorization: 'Bearer seat' },
  body: null,
};

describe('the engine as the page has it', () => {
  let start: StartEngine;
  let removeConfig: () => void;
  const engines: Engine[] = [];
  const clients: EngineClient[] = [];
  const begin = (over: Partial<EngineStart> = {}, onStep?: (step: EngineStep) => void) => {
    const worker = new HereWorker(start);
    const client = clientOf(worker, onStep);
    clients.push(client);
    return { worker, client, started: client.start({ ...input, ...over }) };
  };

  beforeAll(async () => {
    const migrations = loadMigrations();
    const createDatabase = readyMadeOr(await makeReadyMade(migrations), migrations);
    const config = configFolder();
    removeConfig = config.remove;
    start = async (given, opening) => {
      await Promise.resolve();
      opening();
      const engine = await Engine.start(given, {
        configDir: config.path,
        migrations,
        createDatabase,
        logger: createLogger('silent'),
      });
      engines.push(engine);
      return engine;
    };
  });
  afterAll(async () => {
    for (const client of clients) client.stop();
    for (const engine of engines) await engine.close();
    removeConfig();
  });

  it('starts, says how far it is, and answers', async () => {
    const steps: EngineStep[] = [];
    const { client, started } = begin({}, (step) => steps.push(step));
    // At once, before the worker's own program is there to say anything.
    expect(steps).toEqual(['starting']);
    // Asked before it has started, so it waits for that.
    const early = client.request(me);
    const { milliseconds, migration } = await started;
    expect(steps).toEqual(['starting', 'opening', 'ready']);
    expect(milliseconds).toBeGreaterThan(0);
    expect(migration).toBe(loadMigrations().at(-1)?.id);
    for (const { status, headers, body } of [await early, await client.request(me)]) {
      expect(status).toBe(200);
      expect(headers['content-type']).toContain('application/json');
      expect(body).toBeInstanceOf(Uint8Array);
      expect(jsonOf({ status, headers, body })).toMatchObject({ displayName: 'Alex Example' });
    }
  });

  it('gives the book, and opens another in its place', async () => {
    const { client, started } = begin();
    await started;
    const book = await client.book();
    expect(book).toBeInstanceOf(Uint8Array);
    await client.reopen(book);
    // The page keeps the book it handed over, and tells by the bytes that nothing has changed.
    expect(book.byteLength).toBeGreaterThan(1000);
    expect(Buffer.compare(await client.book(), book)).toBe(0);
    await client.reopen(null);
    expect((await client.request(me)).status).toBe(200);
  });

  it('hands over who is on the team, with a book and while one is open', async () => {
    const team = (...names: string[]) => ({
      names: names.map((name) => ({ id: name.toLowerCase(), name })),
      current: true,
    });
    const people = async (client: EngineClient): Promise<string[]> => {
      const db = await openBook(await client.book(), { migrations: loadMigrations() });
      const rows = await db.query<{ name: string }>(
        `select display_name as name from core.app_user where external_id like 'seat:%' and is_active order by 1`,
      );
      await db.close();
      return rows.map(({ name }) => name);
    };
    const { client, started } = begin({ team: team('Kim') });
    await started;
    expect(await people(client)).toEqual(['Alex Example', 'Kim']);
    await client.team(team('Kim', 'Lee'));
    expect(await people(client)).toEqual(['Alex Example', 'Kim', 'Lee']);
    await client.reopen(null, team('Lee'));
    expect(await people(client)).toEqual(['Alex Example', 'Lee']);
    await client.reopen(null);
    expect(await people(client)).toEqual(['Alex Example']);
  });

  it("gives what went wrong in the worker's words, with the reason a book was refused for", async () => {
    const { client, started } = begin({ book: new Uint8Array([1, 2, 3]) });
    const early = client.request(me);
    const refusal = (await started.catch((error: unknown) => error)) as EngineError;
    expect(refusal).toBeInstanceOf(EngineError);
    expect(refusal.reason).toBe('damaged');
    expect(refusal.message).toBe(
      'This book cannot be read: the file is damaged or incomplete. Open an earlier version of it.',
    );
    await expect(early).rejects.toThrow('This book cannot be read');
    // The person picks an earlier version, and the same worker opens it.
    await client.start(input);
    expect((await client.request(me)).status).toBe(200);
    await expect(client.reopen(new Uint8Array(9))).rejects.toMatchObject({ reason: 'damaged' });
    expect((await client.request(me)).status).toBe(200);
    await expect(client.start(input)).rejects.toThrow('already');
  });

  /** A page whose engine gives these answers, one after another. */
  const answeredWith = async (...answers: unknown[]): Promise<EngineClient> => {
    const engine = { request: () => Promise.resolve(answers.shift()) } as unknown as Engine;
    const client = clientOf(new HereWorker(() => Promise.resolve(engine)));
    clients.push(client);
    await client.start(input);
    return client;
  };

  it('hands over an answer without the memory it lies in', async () => {
    // Two answers in one piece of memory, as Node's small buffers are and a file's parts can be.
    const both = Buffer.from('first second');
    const client = await answeredWith(
      { status: 200, headers: {}, body: both.subarray(0, 5) },
      { status: 200, headers: {}, body: both.subarray(6) },
    );
    for (const expected of ['first', 'second'])
      expect(new TextDecoder().decode((await client.request(me)).body)).toBe(expected);
    expect(both.toString()).toBe('first second');
  });

  it('says so when an answer cannot be handed over, so nobody waits for it', async () => {
    const client = await answeredWith({
      status: 200,
      headers: { made: () => 'by mistake' },
      body: new Uint8Array(1),
    });
    await expect(client.request(me)).rejects.toBeInstanceOf(EngineError);
  });

  it('says so when it is asked before it was started', async () => {
    const client = clientOf(new HereWorker(start));
    clients.push(client);
    await expect(client.request(me)).rejects.toThrow('has not been started');
    await expect(client.book()).rejects.toThrow('has not been started');
  });

  it('lets nobody wait for a worker that failed', async () => {
    const { worker, client, started } = begin();
    await started;
    const waiting = [client.request(me), client.book(), client.reopen(null)];
    worker.fail('out of memory');
    for (const one of waiting) await expect(one).rejects.toThrow('out of memory');
    await expect(client.request(me)).rejects.toThrow('Reload the page');
    expect(worker.stopped).toBe(true);
  });

  it('stops, and lets nobody wait for it', async () => {
    const { worker, client, started } = begin();
    client.stop();
    await expect(started).rejects.toThrow('stopped');
    await expect(client.request(me)).rejects.toThrow('stopped');
    expect(worker.stopped).toBe(true);
  });
});
