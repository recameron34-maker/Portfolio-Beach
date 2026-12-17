import { describe, expect, it } from 'vitest';
import { absentDocumentStore } from './absent.js';
import { FixedClock } from './clock.js';
import { guard, unguarded } from './guarded.js';
import type { GuardResilience } from './guarded.js';
import { AdapterError } from './resilience.js';
import { DOCUMENT_STORE_METHODS } from './slots.js';
import type { DocumentRef, DocumentStore, HealthStatus, KillSwitchReader } from './types.js';

/*
 * The guard on a connection (decision 0028, D6; specification section 6, slice S8): off refuses
 * every method and never reaches the adapter; reads retry and writes do not; the breaker opens
 * and recovers on a fixed clock; the other system's own answers pass through as they are.
 */

const RESILIENCE: GuardResilience = {
  timeoutMs: 1000,
  retries: 2,
  breakerFailures: 3,
  breakerResetMs: 30_000,
};

const REF: DocumentRef = {
  id: 'inbox/a.pdf',
  name: 'a.pdf',
  folder: 'inbox',
  sizeBytes: 1,
  contentHash: 'h',
  modifiedAt: '2025-06-30T00:00:00.000Z',
};

/** A document store that counts its calls and fails as told, with a helper a stand-in might have. */
class CountingStore implements DocumentStore {
  readonly info = {
    name: 'documents.counting',
    kind: 'mock',
    killSwitch: 'adapter.documents',
  } as const;
  calls = { list: 0, read: 0, put: 0 };
  failWith: Error | null = null;
  helper(): string {
    return 'a stand-in helper';
  }
  private answer<T>(method: keyof CountingStore['calls'], value: T): Promise<T> {
    this.calls[method]++;
    return this.failWith === null ? Promise.resolve(value) : Promise.reject(this.failWith);
  }
  list(): Promise<DocumentRef[]> {
    return this.answer('list', [REF]);
  }
  read(): Promise<Uint8Array> {
    return this.answer('read', new Uint8Array([1]));
  }
  put(): Promise<DocumentRef> {
    return this.answer('put', REF);
  }
  healthCheck(): Promise<HealthStatus> {
    return Promise.resolve({ ok: true });
  }
}

class Switches implements KillSwitchReader {
  constructor(public on = true) {}
  reads = 0;
  isEnabled(): Promise<boolean> {
    this.reads++;
    return Promise.resolve(this.on);
  }
}

const transient = (): Error => Object.assign(new Error('connection reset'), { code: 'ECONNRESET' });

function guarded(
  store: DocumentStore,
  switches = new Switches(),
  clock = new FixedClock('2025-06-30T12:00:00Z'),
) {
  const sleeps: number[] = [];
  const g = guard(store, {
    switchKey: 'adapter.documents',
    reader: switches,
    resilience: RESILIENCE,
    methods: DOCUMENT_STORE_METHODS,
    connection: 'Document store',
    clock,
    sleep: (ms) => {
      sleeps.push(ms);
      return Promise.resolve();
    },
  });
  return { g, sleeps, clock, switches };
}

const failure = (p: Promise<unknown>): Promise<unknown> =>
  p.then(
    () => {
      throw new Error('expected a refusal');
    },
    (error: unknown) => error,
  );

describe('the guard on a connection', () => {
  it('passes info and healthCheck through and keeps nothing else of the adapter', async () => {
    const store = new CountingStore();
    const { g } = guarded(store);
    expect(g.info).toBe(store.info);
    expect(await g.healthCheck()).toEqual({ ok: true });
    expect(Object.keys(g).sort()).toEqual(['healthCheck', 'info', 'list', 'put', 'read']);
    expect((g as unknown as { helper?: unknown }).helper).toBeUndefined();
    expect(unguarded(g)).toBe(store);
    expect(unguarded(store)).toBeUndefined();
  });

  it('answers as the adapter does while the switch is on, reading the switch on every call', async () => {
    const store = new CountingStore();
    const { g, switches } = guarded(store);
    expect(await g.list('inbox')).toEqual([REF]);
    expect(await g.read('inbox/a.pdf')).toEqual(new Uint8Array([1]));
    expect(await g.put('inbox', 'a.pdf', new Uint8Array([1]))).toEqual(REF);
    expect(switches.reads).toBe(3);
  });

  it('off refuses every method of the slot and never reaches the adapter', async () => {
    const store = new CountingStore();
    const { g } = guarded(store, new Switches(false));
    for (const call of [
      () => g.list('inbox'),
      () => g.read('inbox/a.pdf'),
      () => g.put('inbox', 'a.pdf', new Uint8Array([1])),
    ]) {
      const error = (await failure(call())) as AdapterError;
      expect(error).toBeInstanceOf(AdapterError);
      expect(error.code).toBe('kill_switch');
      expect(error.connection).toBe('Document store');
      expect(error.retryAfterSeconds).toBeUndefined();
    }
    expect(store.calls).toEqual({ list: 0, read: 0, put: 0 });
  });

  it('tells its caller the code of every refusal it gives, and nothing for an answer or an own error', async () => {
    const store = new CountingStore();
    const refused: string[] = [];
    const switches = new Switches(false);
    const g = guard<DocumentStore>(store, {
      switchKey: 'adapter.documents',
      reader: switches,
      resilience: RESILIENCE,
      methods: DOCUMENT_STORE_METHODS,
      connection: 'Document store',
      clock: new FixedClock('2025-06-30T12:00:00Z'),
      sleep: () => Promise.resolve(),
      onRefused: (code) => refused.push(code),
    });
    await failure(g.list('inbox'));
    switches.on = true;
    await g.list('inbox');
    store.failWith = new Error('no such file');
    await failure(g.read('inbox/a.pdf'));
    store.failWith = transient();
    await failure(g.read('inbox/a.pdf'));
    expect(refused).toEqual(['kill_switch', 'exhausted']);
  });

  it('retries a read that could not reach the other system, and never a write', async () => {
    const store = new CountingStore();
    store.failWith = transient();
    const { g, sleeps } = guarded(store);
    const read = (await failure(g.read('inbox/a.pdf'))) as AdapterError;
    expect(store.calls.read).toBe(1 + RESILIENCE.retries);
    expect(sleeps).toHaveLength(RESILIENCE.retries);
    expect(read.code).toBe('exhausted');
    expect(read.connection).toBe('Document store');
    expect(read.retryAfterSeconds).toBe(30);
    // Three failed attempts opened the breaker; a fresh guard shows the write on its own.
    const writer = new CountingStore();
    writer.failWith = transient();
    const fresh = guarded(writer);
    const put = (await failure(fresh.g.put('inbox', 'a.pdf', new Uint8Array([1])))) as AdapterError;
    expect(writer.calls.put).toBe(1);
    expect(fresh.sleeps).toEqual([]);
    expect(put.code).toBe('exhausted');
  });

  it("passes the other system's own answer back as it is: not retried, not counted, not wrapped", async () => {
    const store = new CountingStore();
    const missing = Object.assign(new Error('no such file'), { code: 'ENOENT' });
    store.failWith = missing;
    const { g, sleeps } = guarded(store);
    for (let i = 0; i < RESILIENCE.breakerFailures + 2; i++)
      expect(await failure(g.read('inbox/gone.pdf'))).toBe(missing);
    expect(store.calls.read).toBe(RESILIENCE.breakerFailures + 2);
    expect(sleeps).toEqual([]);
    // The breaker never opened: the store answered every time.
    store.failWith = null;
    expect(await g.list('inbox')).toEqual([REF]);
  });

  it('opens the breaker after the failures the registry allows, and recovers after its reset on a fixed clock', async () => {
    const store = new CountingStore();
    store.failWith = transient();
    const { g, clock } = guarded(store);
    // One write counts one failure; three open the breaker.
    for (let i = 0; i < RESILIENCE.breakerFailures; i++)
      await failure(g.put('inbox', 'a.pdf', new Uint8Array([1])));
    const open = (await failure(g.list('inbox'))) as AdapterError;
    expect(open.code).toBe('circuit_open');
    expect(open.retryAfterSeconds).toBe(30);
    expect(store.calls.list).toBe(0);
    // Still open a moment before the reset.
    clock.advance(RESILIENCE.breakerResetMs - 1);
    expect(((await failure(g.list('inbox'))) as AdapterError).code).toBe('circuit_open');
    // After the reset one trial goes through; it succeeds, and the breaker closes.
    clock.advance(1);
    store.failWith = null;
    expect(await g.list('inbox')).toEqual([REF]);
    expect(await g.read('inbox/a.pdf')).toEqual(new Uint8Array([1]));
    expect(store.calls.list).toBe(1);
  });

  it('times a call out, and counts the timeout against the breaker', async () => {
    const store = new CountingStore();
    store.list = () => new Promise<DocumentRef[]>(() => undefined);
    const g = guard<DocumentStore>(store, {
      switchKey: 'adapter.documents',
      reader: new Switches(),
      resilience: { ...RESILIENCE, timeoutMs: 5, retries: 0, breakerFailures: 1 },
      methods: DOCUMENT_STORE_METHODS,
      connection: 'Document store',
      clock: new FixedClock('2025-06-30T12:00:00Z'),
    });
    const timedOut = (await failure(g.list('inbox'))) as AdapterError;
    expect(timedOut.code).toBe('timeout');
    expect(timedOut.retryAfterSeconds).toBe(30);
    expect(((await failure(g.list('inbox'))) as AdapterError).code).toBe('circuit_open');
  });

  it('nothing connected: every method answers not_connected, named, and the breaker never opens', async () => {
    const { g } = guarded(absentDocumentStore());
    for (let i = 0; i < RESILIENCE.breakerFailures + 1; i++) {
      const error = (await failure(g.list('inbox'))) as AdapterError;
      expect(error.code).toBe('not_connected');
      expect(error.connection).toBe('Document store');
      expect(error.retryAfterSeconds).toBeUndefined();
    }
    expect(((await failure(g.put('inbox', 'a', new Uint8Array()))) as AdapterError).code).toBe(
      'not_connected',
    );
  });

  it('guards an adapter without a listed method, and a call to it fails as it is, never counted', async () => {
    const store = new CountingStore() as unknown as DocumentStore & { read?: unknown };
    Object.defineProperty(store, 'read', { value: undefined });
    const { g } = guarded(store);
    for (let i = 0; i < RESILIENCE.breakerFailures + 1; i++) {
      const error = await failure(g.read('inbox/a.pdf'));
      expect(error).toBeInstanceOf(TypeError);
      expect((error as Error).message).toBe('documents.counting has no method read');
    }
    expect(await g.list('inbox')).toEqual([REF]);
  });
});
