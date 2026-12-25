import { describe, expect, it, vi } from 'vitest';
import {
  ANSWER_MS,
  PrivateServer,
  RefusedError,
  saveWithin,
  SignedOutError,
  UnreachableError,
} from './server.js';

const book = { version: 3, base: 2, at: 1_000, by: 'Zoë Sample', note: 'Société', bytes: 4 };
const area = 'https://site.example/secret/team/';

function answering(answer: () => Response | Promise<Response>) {
  const send = vi.fn((_url: string, _init?: RequestInit) => Promise.resolve(answer()));
  return { send, server: new PrivateServer(area, send as unknown as typeof fetch) };
}
const json = (status: number, body: unknown, headers: Record<string, string> = {}): Response =>
  Response.json(body, { status, headers });

describe('the private store as the page speaks to it', () => {
  it('opens the newest book with its description, and says when there is none', async () => {
    const { server, send } = answering(
      () =>
        new Response(new Uint8Array([1, 2, 3, 4]), {
          headers: { 'x-pb-book': encodeURIComponent(JSON.stringify(book)) },
        }),
    );
    expect(await server.open()).toEqual({ book, bytes: new Uint8Array([1, 2, 3, 4]) });
    await server.open(3);
    expect(send.mock.calls.map(([url]) => url)).toEqual([`${area}book`, `${area}book?version=3`]);
    expect(send.mock.calls[0]?.[1]).toMatchObject({ cache: 'no-store' });
    expect(await answering(() => new Response(null, { status: 204 })).server.open()).toBeNull();
  });

  it('sends a save with the version it was made from, and reads both kinds of answer', async () => {
    const { server, send } = answering(() => json(409, { saved: null, newest: book }));
    const answer = await server.save(2, new Uint8Array([9]), 'Société, 2 rows');
    expect(answer).toEqual({ saved: null, newest: book });
    const init = send.mock.calls[0]?.[1];
    expect(init?.method).toBe('POST');
    expect(init?.headers).toMatchObject({
      'x-pb-base': '2',
      'x-pb-note': encodeURIComponent('Société, 2 rows'),
    });
  });

  it('gives the store a logo as the person whose page it is, and takes it away again', async () => {
    const logo = { sha: 'ab', at: 1_000, by: 'Zoë Sample', bytes: 3 };
    const { server, send } = answering(() => json(200, { logo }));
    send.mockResolvedValueOnce(
      json(200, {
        seat: { id: 'seat-1', name: 'Zoë Sample', role: 'owner' },
        organization: 'Example Capital',
        remaining: 1_000,
        book: null,
      }),
    );
    // For a moment after a release the store can still be the version that knows of no logo.
    expect((await server.state()).logo).toBeNull();
    const picture = new File(['png'], 'logo.png');
    expect(await server.changeLogo(picture)).toEqual(logo);
    expect(send.mock.lastCall).toMatchObject([
      `${area}logo`,
      { method: 'POST', body: picture, headers: { 'x-pb-seat': 'seat-1' } },
    ]);
    // The address changes with the picture, so that a page shows the new one at once.
    expect(server.logoUrl(logo)).toBe(`${area}logo?v=ab`);
    send.mockResolvedValueOnce(json(200, { logo: null }));
    expect(await server.changeLogo(null)).toBeNull();
    expect(send.mock.lastCall?.[0]).toBe(`${area}logo/remove`);
  });

  it('keeps a file of logos under its own name, and only then says that logos come from it', async () => {
    const logos = {
      library: { sha: 'ab', bytes: 3, at: 1_000, by: 'Zoë Sample' },
      picks: [{ record: 'company:kelp', picture: null, at: 1_000, by: 'Zoë Sample' }],
      changed: 2,
    };
    const { server, send } = answering(() => json(200, logos));
    expect(await server.logos()).toEqual(logos);
    const sha = 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad';
    const kept = json(200, { sha, bytes: 3 });
    send.mockResolvedValueOnce(kept);
    expect(await server.giveLogos(new TextEncoder().encode('abc'))).toEqual(logos);
    // Read to its end: a browser ends a request as cut off when nobody reads the answer.
    expect(kept.bodyUsed).toBe(true);
    expect(send.mock.calls.map(([url, init]) => [url, init?.method, init?.body])).toEqual([
      [`${area}logos`, undefined, undefined],
      [`${area}files/${sha}`, 'PUT', new TextEncoder().encode('abc')],
      [`${area}logos/library`, 'POST', JSON.stringify({ sha })],
    ]);
  });

  it('takes a file for kept only when the store says so, and not a page of a network in between', async () => {
    const page = new Response('<h1>Uploads are blocked</h1>', {
      headers: { 'content-type': 'text/html' },
    });
    const { server, send } = answering(() => page);
    await expect(server.giveLogos(new TextEncoder().encode('abc'))).rejects.toThrow(
      'answered in its place',
    );
    expect(send).toHaveBeenCalledTimes(1);
  });

  it('asks for pieces of files together, and cuts the answer where each ends', async () => {
    const sha = 'a'.repeat(64);
    const pieces = [`${sha}.10.2.l`, `${sha}.90.3.d`];
    const { server, send } = answering(() => new Response(new Uint8Array([1, 2, 3, 4, 5])));
    expect(await server.pieces(pieces)).toEqual([
      new Uint8Array([1, 2]),
      new Uint8Array([3, 4, 5]),
    ]);
    expect(send.mock.lastCall?.[0]).toBe(`${area}logos/pieces`);
    expect(send.mock.lastCall?.[1]?.body).toBe(JSON.stringify({ pieces }));
    const cut = answering(() => new Response(new Uint8Array([1, 2, 3])));
    await expect(cut.server.pieces(pieces)).rejects.toThrow(UnreachableError);
  });

  it('says of names which logo is theirs', async () => {
    const { server, send } = answering(() => json(200, { library: null, picks: [], changed: 1 }));
    const picks = [{ record: 'company:kelp', picture: null }, { record: 'sponsor:marram' }];
    expect((await server.pickLogos(picks)).changed).toBe(1);
    expect(send.mock.lastCall?.[0]).toBe(`${area}logos/picks`);
    expect(send.mock.lastCall?.[1]?.body).toBe(JSON.stringify({ picks }));
  });

  it('takes a book that arrived short for no answer, never for the book', async () => {
    const { server } = answering(
      () =>
        new Response(new Uint8Array([1, 2, 3]), {
          headers: { 'x-pb-book': encodeURIComponent(JSON.stringify(book)) },
        }),
    );
    await expect(server.open()).rejects.toBeInstanceOf(UnreachableError);
  });

  it('cuts a long note between two characters, never through one', async () => {
    const { server, send } = answering(() => json(200, { saved: book, newest: book }));
    const start = 'Opened the copy '.padEnd(199, 'x');
    await server.save(2, new Uint8Array([9]), `${start}\u{1f4d8} of March`);
    // A name with half a character in it, as an old file system can hold one.
    await server.save(2, new Uint8Array([9]), 'Opened the copy \ud83d.pbbook');
    const notes = send.mock.calls.map(([, init]) =>
      decodeURIComponent((init?.headers as Record<string, string>)['x-pb-note'] ?? ''),
    );
    expect(notes).toEqual([start, 'Opened the copy .pbbook']);
  });

  it('tells an ended sign-in, a refusal and a silence apart', async () => {
    const failure = (answer: () => Response): Promise<unknown> =>
      answering(answer)
        .server.state()
        .then(
          () => 'no error',
          (error: unknown) => error,
        );
    expect(await failure(() => json(401, { error: 'Sign in first.' }))).toBeInstanceOf(
      SignedOutError,
    );
    const full = await failure(() => json(507, { error: 'There is no room left.' }));
    expect(full).toBeInstanceOf(RefusedError);
    expect((full as Error).message).toBe('There is no room left.');
    for (const answer of [
      () => new Response('<html>', { status: 502 }),
      () => json(429, { error: 'Too many requests.' }),
      () => json(200, { unexpected: true }),
      () => {
        throw new TypeError('Failed to fetch');
      },
    ])
      expect(await failure(answer)).toBeInstanceOf(UnreachableError);
  });

  it('says when something else answered in the place of the store, as a network that stops uploads does', async () => {
    const page = (status: number): Response =>
      new Response('<html>Upload blocked</html>', {
        status,
        headers: { 'content-type': 'text/html' },
      });
    const saving = (answer: () => Response): Promise<unknown> =>
      answering(answer)
        .server.save(2, new Uint8Array([9]), '1 row')
        .catch((error: unknown) => error);
    // The store never saw it, so it is no refusal of the store: it is tried again. The same page
    // with the status of a good answer is no save either.
    for (const status of [403, 200]) {
      const failed = await saving(() => page(status));
      expect(failed).toBeInstanceOf(UnreachableError);
      expect((failed as Error).message).toBe(
        `Something between this browser and the private store answered in its place (status ${String(status)}).`,
      );
    }
    // What the store itself says stays its own sentence.
    expect(
      await saving(() => json(413, { error: 'The book is larger than the store takes.' })),
    ).toMatchObject({ message: 'The book is larger than the store takes.' });
  });

  it('does not wait for ever for an answer, and longer for a large book than for a small one', async () => {
    vi.useFakeTimers();
    // The browser's own clock for it cannot be moved by a test.
    vi.spyOn(AbortSignal, 'timeout').mockImplementation((ms) => {
      const late = new AbortController();
      setTimeout(() => {
        late.abort(new DOMException('Too late', 'TimeoutError'));
      }, ms);
      return late.signal;
    });
    try {
      // As a browser does: a request ends when its signal says so, and only then.
      const server = new PrivateServer(
        area,
        ((_url: string, init?: RequestInit) =>
          new Promise((_resolve, reject) => {
            const signal = init?.signal;
            signal?.addEventListener('abort', () => {
              reject(signal.reason as Error);
            });
          })) as unknown as typeof fetch,
      );
      const said: unknown[] = [];
      const asking = server.state().catch((error: unknown) => said.push(error));
      await vi.advanceTimersByTimeAsync(ANSWER_MS);
      await asking;
      expect(said[0]).toBeInstanceOf(UnreachableError);
      expect((said[0] as Error).message).toBe('The private store did not answer in time.');
      const bytes = new Uint8Array(5_000_000);
      expect(saveWithin(bytes.length)).toBeGreaterThan(ANSWER_MS);
      const saving = server
        .save(2, bytes, '5,000 rows')
        .catch((error: unknown) => said.push(error));
      await vi.advanceTimersByTimeAsync(ANSWER_MS);
      expect(said).toHaveLength(1);
      await vi.advanceTimersByTimeAsync(saveWithin(bytes.length) - ANSWER_MS);
      await saving;
      expect(said[1]).toBeInstanceOf(UnreachableError);
    } finally {
      vi.restoreAllMocks();
      vi.useRealTimers();
    }
  });

  it('ends the sign-in without following where the answer leads, and says when that did not work', async () => {
    const { server, send } = answering(() => new Response(null, { status: 303 }));
    await expect(server.signOut()).resolves.toBe(true);
    expect(send).toHaveBeenCalledWith(`${area}logout`, { method: 'POST', redirect: 'manual' });
    // How a browser gives a redirect that is not followed.
    const browser = answering(() => ({ type: 'opaqueredirect', status: 0 }) as Response);
    await expect(browser.server.signOut()).resolves.toBe(true);
    const silent = answering(() => {
      throw new TypeError('Failed to fetch');
    });
    await expect(silent.server.signOut()).resolves.toBe(false);
    const broken = answering(() => new Response('Bad gateway', { status: 502 }));
    await expect(broken.server.signOut()).resolves.toBe(false);
  });
});
