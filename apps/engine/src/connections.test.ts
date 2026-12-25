import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { AdapterError, assertProductionSafe, FixedClock, healthOf } from '@pb/adapters';
import type { AdapterSet, AiModelClient, IdentityProvider } from '@pb/adapters';
import { ADAPTER_SLOTS } from '@pb/contracts';
import { connectionsOf, filesAt } from './connections.js';
import type { FilePort } from './connections.js';

const clock = new FixedClock('2026-01-15T12:00:00Z');
const identity: IdentityProvider = {
  info: { name: 'identity.private_area', kind: 'real', killSwitch: 'adapter.identity' },
  authenticate: () => Promise.resolve(null),
  healthCheck: () => Promise.resolve({ ok: true }),
};
const sha256 = (bytes: Uint8Array): string => createHash('sha256').update(bytes).digest('hex');

/** Kept files in memory, and what was asked of them. */
function memory(): FilePort & { kept: Map<string, Uint8Array>; asked: string[] } {
  const kept = new Map<string, Uint8Array>();
  const asked: string[] = [];
  return {
    kept,
    asked,
    get: (name) => {
      asked.push(name);
      const bytes = kept.get(name);
      return bytes === undefined ? Promise.reject(new Error('none')) : Promise.resolve(bytes);
    },
    put: (name, bytes) => {
      kept.set(name, bytes);
      return Promise.resolve();
    },
  };
}
const connections = (files: FilePort = memory(), reader?: AiModelClient): AdapterSet =>
  connectionsOf({ identity, files, clock, ...(reader === undefined ? {} : { reader }) });

describe("the private portal's connections", () => {
  it('fill every slot, and none is a stand-in: production starts with them', () => {
    const set = connections();
    for (const slot of ADAPTER_SLOTS) expect(set[slot].info.kind, slot).toBe('real');
    expect(() => {
      assertProductionSafe(set, { NODE_ENV: 'production', PB_MOCK_IDENTITY: 'false' });
    }).not.toThrow();
  });

  it('hold nothing where nothing is connected, and say so', async () => {
    const { mail, accounting, weeklyDrop, opsDrop, lookThrough, benchmarks } = connections();
    expect(await mail.listMessages('alex@beach.example', '2026-01-01T00:00:00Z')).toEqual([]);
    expect(await accounting.listExports()).toEqual([]);
    expect(await weeklyDrop.listFiles()).toEqual([]);
    expect(await opsDrop.listFiles()).toEqual([]);
    expect(await lookThrough.fetchExposures('2025-12-31')).toEqual([]);
    expect(await benchmarks.indexSeries('trial', '2025-01-01', '2025-12-31')).toEqual([]);
    for (const read of [
      () => accounting.readExport('a.csv'),
      () => accounting.writeUpload('a.csv', ''),
      () => weeklyDrop.readText('a.csv'),
      () => weeklyDrop.readBytes('a.csv'),
      () => opsDrop.readText('a.xlsx'),
      () => opsDrop.readBytes('a.xlsx'),
    ])
      await expect(read()).rejects.toThrow('is connected here');

    const health = await healthOf(connections());
    expect(Object.values(health).every((check) => check.ok)).toBe(true);
    // A check of something absent is not passed, it is skipped: the detail says which.
    const absent = Object.values(health).filter((c) => c.detail?.startsWith('Not connected: '));
    expect(absent).toHaveLength(7);
  });

  it('answer no prompt until a reader takes the one place for it', async () => {
    const request = { promptId: 'trial', promptVersion: '1', input: '' };
    const schema = { parse: (value: unknown) => value };
    await expect(connections().ai.complete(request, schema)).rejects.toThrow(
      'No reader is connected',
    );
    const reader = {
      ...connections().ai,
      info: { name: 'ai.trial', kind: 'real' as const, killSwitch: 'ai.extraction' },
    };
    expect(connections(memory(), reader).ai).toBe(reader);
  });
});

describe('the kept files', () => {
  const bytes = new TextEncoder().encode('A made-up statement');
  const name = sha256(bytes);

  it('are kept and found by the hash of their content', async () => {
    const files = memory();
    const { documents } = connections(files);
    const ref = await documents.put('inbox', 'Trial statement.pdf', bytes);
    expect(ref).toEqual({
      id: name,
      name: 'Trial statement.pdf',
      folder: 'inbox',
      sizeBytes: bytes.byteLength,
      contentHash: name,
      modifiedAt: '2026-01-15T12:00:00.000Z',
    });
    expect([...files.kept.keys()]).toEqual([name]);
    expect(await documents.read(ref.id)).toEqual(bytes);
    // No folder is watched: a document comes in by being added.
    expect(await documents.list('inbox')).toEqual([]);
  });

  it('are never asked for by anything but a hash', async () => {
    const files = memory();
    const { documents } = connections(files);
    for (const id of ['', '../book', 'inbox/trial.pdf', name.toUpperCase(), `${name}0`])
      await expect(documents.read(id), id).rejects.toThrow('is not kept here');
    expect(files.asked).toEqual([]);
  });

  it('are refused when they are not what was put there', async () => {
    const files = memory();
    files.kept.set(name, new TextEncoder().encode('Something else'));
    const refused: unknown = await connections(files)
      .documents.read(name)
      .catch((error: unknown) => error);
    // Not a file that is gone: the API shows the person the words of this one.
    expect(refused).toBeInstanceOf(AdapterError);
    expect(refused).toMatchObject({
      code: 'unreachable',
      message: 'This file did not come whole from the store, so it is not shown. Try again.',
    });
  });
});

describe('kept files over HTTP', () => {
  const bytes = new Uint8Array([1, 2, 3, 255]);
  const name = sha256(bytes);
  const answering = (
    ...answers: (Response | Error)[]
  ): { calls: { url: string; init: RequestInit | undefined }[]; send: typeof fetch } => {
    const calls: { url: string; init: RequestInit | undefined }[] = [];
    return {
      calls,
      send: (url, init) => {
        calls.push({ url: url as string, init });
        const answer = answers.shift() ?? new Error('nothing left to answer');
        return answer instanceof Error ? Promise.reject(answer) : Promise.resolve(answer);
      },
    };
  };

  it('are read and written at their address', async () => {
    const { calls, send } = answering(new Response(bytes), new Response(null, { status: 201 }));
    const files = filesAt('/pe/files/', 'seat-1', send);
    expect(await files.get(name)).toEqual(bytes);
    await files.put(name, bytes);
    expect(calls.map((c) => [c.init?.method, c.url])).toEqual([
      ['GET', `/pe/files/${name}`],
      ['PUT', `/pe/files/${name}`],
    ]);
    expect(calls[1]?.init?.body).toBe(bytes);
    // A browser holds one sign-in for all its tabs: the store is told whose page asks, and refuses
    // it once somebody else is signed in.
    expect(calls.map((c) => new Headers(c.init?.headers).get('x-pb-seat'))).toEqual([
      'seat-1',
      'seat-1',
    ]);
  });

  it('leave no request open: what the store says of a file that was sent is read', async () => {
    const cut = new ReadableStream<Uint8Array>({
      start: (stream) => stream.error(new TypeError('terminated')),
    });
    const answers = [Response.json({ kept: name }), new Response(cut, { status: 201 })];
    const files = filesAt('/pe/files', 'seat-1', answering(...answers).send);
    // Its status has said that the file is kept, whatever becomes of the rest.
    await files.put(name, bytes);
    await files.put(name, bytes);
    expect(answers.map((answer) => answer.bodyUsed)).toEqual([true, true]);
  });

  it('say in plain words what went wrong', async () => {
    const { send } = answering(
      new Response(null, { status: 404 }),
      new Response(null, { status: 401 }),
      new Response(null, { status: 503 }),
      new TypeError('Failed to fetch'),
      new Response(null, { status: 413 }),
    );
    const files = filesAt('/pe/files', 'seat-1', send);
    await expect(files.get(name)).rejects.toThrow('is not kept here');
    await expect(files.get(name)).rejects.toThrow('Sign in again');
    await expect(files.get(name)).rejects.toThrow('could not be read (503). Try again');
    await expect(files.get(name)).rejects.toThrow('could not be reached');
    await expect(files.put(name, bytes)).rejects.toThrow('too large');
  });

  it('are given up on when the store does not answer, so nothing waits for it for ever', async () => {
    const silent: typeof fetch = (_url, init) =>
      new Promise((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => reject(init.signal?.reason as Error));
      });
    const files = filesAt('/pe/files', 'seat-1', silent, 10);
    await expect(files.get(name)).rejects.toThrow('could not be reached');
    await expect(files.put(name, bytes)).rejects.toThrow('could not be reached');
  });

  it('have the longer to go out the larger they are, so a slow line can send any of them', async () => {
    // A store that has a file after 100 ms, and gives up when it is told to.
    const slow: typeof fetch = (_url, init) =>
      new Promise((resolve, reject) => {
        init?.signal?.addEventListener('abort', () => reject(init.signal?.reason as Error));
        setTimeout(() => resolve(new Response(null, { status: 201 })), 100);
      });
    const files = filesAt('/pe/files', 'seat-1', slow, 10);
    await expect(files.put(name, bytes)).rejects.toThrow('could not be reached');
    await files.put(name, new Uint8Array(100_000));
  });

  it('take in the answer to a file that was sent, which ends the request', async () => {
    const whole = Response.json({ kept: true }, { status: 201 });
    const cut = new ReadableStream<Uint8Array>({
      start: (stream) => {
        stream.error(new TypeError('terminated'));
      },
    });
    const { send } = answering(whole, new Response(cut, { status: 201 }));
    const files = filesAt('/pe/files', 'seat-1', send);
    await files.put(name, bytes);
    expect(whole.bodyUsed).toBe(true);
    // The store said the file is kept: words that break off after that change nothing.
    await files.put(name, bytes);
  });

  it('take no page of a network in between for the word of the store', async () => {
    const headers = { 'content-type': 'text/html; charset=utf-8' };
    const { send } = answering(new Response('<h1>Uploads are blocked</h1>', { headers }));
    await expect(filesAt('/pe/files', 'seat-1', send).put(name, bytes)).rejects.toThrow(
      'answered in its place, so the file is not kept',
    );
  });

  it("give the store's own sentence when it has one", async () => {
    const said = (status: number, error: unknown): Response => Response.json({ error }, { status });
    const { send } = answering(
      said(507, 'There is no room for more files.'),
      said(403, 'Your access is to read only.'),
      said(401, 'Someone else is signed in now.'),
      said(500, { stack: 'at worker.js' }),
      new Response('<h1>Bad gateway</h1>', { status: 502 }),
    );
    const files = filesAt('/pe/files', 'seat-1', send);
    await expect(files.put(name, bytes)).rejects.toThrow(/^There is no room for more files\.$/);
    await expect(files.put(name, bytes)).rejects.toThrow(/^Your access is to read only\.$/);
    await expect(files.get(name)).rejects.toThrow(/^Someone else is signed in now\.$/);
    await expect(files.get(name)).rejects.toThrow('could not be read (500). Try again');
    await expect(files.get(name)).rejects.toThrow('could not be read (502). Try again');
  });

  it('tell a file that is not there from a store that gave no file', async () => {
    const cut = new ReadableStream<Uint8Array>({
      start: (stream) => {
        stream.enqueue(bytes);
        stream.error(new TypeError('terminated'));
      },
    });
    const { send } = answering(
      new Response(null, { status: 404 }),
      new Response(cut),
      new Response(null, { status: 401 }),
      new Response(null, { status: 404 }),
      new TypeError('Failed to fetch'),
    );
    const files = filesAt('/pe/files', 'seat-1', send);
    // The API says of the first that the document is gone, and of the others what they say.
    const failure = (work: Promise<unknown>): Promise<unknown> =>
      work.then(
        () => 'nothing failed',
        (error: unknown) => (error instanceof AdapterError ? error.code : 'not there'),
      );
    expect(await failure(files.get(name))).toBe('not there');
    expect(await failure(files.get(name))).toBe('unreachable');
    expect(await failure(files.get(name))).toBe('unreachable');
    expect(await failure(files.put(name, bytes))).toBe('unreachable');
    expect(await failure(files.put(name, bytes))).toBe('unreachable');
  });
});
