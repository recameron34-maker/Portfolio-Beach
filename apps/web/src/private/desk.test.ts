import { ROUTES } from '@pb/contracts';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BookDesk, CHECK_MS, LONGEST_WAIT_MS, PAUSE_MS } from './desk.js';
import type { Engine, EngineRequest, EngineResponse } from './engine.js';
import { jsonOf, withNewIds } from './replay.js';
import { RefusedError } from './server.js';
import type { PrivateServer } from './server.js';
import { API, names, SmallEngine, SmallStore } from './test-portal.js';
import { noteOf, OTHER_SUBJECT, subjectOf } from './what.js';

const ID = (n: number): string => `aaaaaaaa-0000-4000-8000-${String(n).padStart(12, '0')}`;

interface Portal {
  desk: BookDesk;
  store: SmallStore;
  /** The engines made so far; the last one is in use. */
  engines: SmallEngine[];
  onNewBook: ReturnType<typeof vi.fn>;
}
async function opened(prepare: (store: SmallStore) => void = () => undefined): Promise<Portal> {
  const store = new SmallStore();
  prepare(store);
  const engines: SmallEngine[] = [];
  const onNewBook = vi.fn();
  const desk = await BookDesk.open({
    server: store as unknown as PrivateServer,
    makeEngine: (): Promise<Engine> => {
      engines.push(new SmallEngine());
      return Promise.resolve(engines.at(-1)!);
    },
    onNewBook,
  });
  return { desk, store, engines, onNewBook };
}
const ask = (
  method: string,
  path: string,
  body?: unknown,
  headers: Record<string, string> = {},
): EngineRequest => ({
  method,
  path,
  headers,
  body: body === undefined ? null : JSON.stringify(body),
});
const add = async (desk: BookDesk, name: string, of?: string): Promise<string> => {
  const answer = await desk.request(
    ask('POST', API, { name, ...(of === undefined ? {} : { of }) }),
  );
  return (jsonOf(answer.body) as { id: string }).id;
};
const statusOf = (answer: EngineResponse): number => answer.status;
const saved = (store: SmallStore): string[] =>
  (JSON.parse(new TextDecoder().decode(store.kept.at(-1)!.bytes)) as { name: string }[]).map(
    (thing) => thing.name,
  );

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

describe('saving', () => {
  it('opens the newest book with the seat of the sign-in', async () => {
    const { desk, engines } = await opened((store) => {
      store.saveAs('Robin Sample', [{ id: ID(1), name: 'one' }]);
    });
    expect(engines[0]!.started).toMatchObject({
      seat: { name: 'Alex Example', role: 'editor' },
      organization: 'Example Capital',
      filesUrl: '/secret/team/files/',
    });
    expect(names(engines[0]!)).toEqual(['one']);
    expect(desk.view).toMatchObject({ book: { version: 1 }, unsaved: 0, trouble: null });
  });

  it('saves a change a moment later, and several quick ones once', async () => {
    const { desk, store } = await opened();
    await add(desk, 'one');
    await add(desk, 'two');
    expect(desk.view.unsaved).toBe(2);
    await vi.advanceTimersByTimeAsync(PAUSE_MS - 1);
    expect(store.saves).toBe(0);
    await vi.advanceTimersByTimeAsync(1);
    expect(store.saves).toBe(1);
    expect(saved(store)).toEqual(['one', 'two']);
    expect(store.newest).toMatchObject({ version: 1, note: 'Valuations (2)' });
    expect(desk.view).toMatchObject({ unsaved: 0, saving: false, book: { version: 1 } });
  });

  it('does not put a save off for ever while changes keep coming', async () => {
    const { desk, store } = await opened();
    for (let at = 0; at < LONGEST_WAIT_MS + PAUSE_MS; at += 1_000) {
      await add(desk, String(at));
      await vi.advanceTimersByTimeAsync(1_000);
    }
    expect(store.saves).toBeGreaterThan(0);
  });

  it('saves nothing for a read, a refusal, or a request that changed nothing', async () => {
    const { desk, store } = await opened((kept) => {
      kept.saveAs('Robin Sample', [{ id: ID(1), name: 'one' }]);
    });
    await desk.request(ask('GET', API));
    expect(statusOf(await desk.request(ask('POST', `${API}/${ID(9)}`, { name: 'x' })))).toBe(404);
    expect(desk.view.unsaved).toBe(0);
    await desk.request(ask('POST', API, { trial: true }));
    await vi.advanceTimersByTimeAsync(PAUSE_MS);
    expect(store.saves).toBe(0);
    expect(desk.view.unsaved).toBe(0);
  });

  it('never saves for a person who may only read', async () => {
    const { desk, store, engines } = await opened((kept) => {
      kept.seat = { ...kept.seat, role: 'reader' };
      kept.saveAs('Robin Sample', [{ id: ID(1), name: 'one' }]);
    });
    store.saveAs('Robin Sample', [{ id: ID(1), name: 'one, corrected' }]);
    await desk.check();
    expect(names(engines[0]!)).toEqual(['one, corrected']);
    await desk.saveNow();
    expect(store.saves).toBe(0);
  });
});

describe('two people at once', () => {
  it("puts the unsaved changes on top of the other person's version, with the new ids", async () => {
    const { desk, store, engines, onNewBook } = await opened();
    const first = await add(desk, 'mine');
    await add(desk, 'below mine', first);
    store.saveAs('Robin Sample', [{ id: ID(1), name: 'theirs' }]);
    await vi.advanceTimersByTimeAsync(PAUSE_MS);
    expect(names(engines[0]!)).toEqual(['theirs', 'mine', 'below mine']);
    const [, mine, below] = engines[0]!.things;
    expect(mine!.id).not.toBe(first);
    expect(below!.of).toBe(mine!.id);
    expect(saved(store)).toEqual(['theirs', 'mine', 'below mine']);
    expect(desk.view).toMatchObject({
      unsaved: 0,
      book: { version: 2 },
      news: { book: { by: 'Robin Sample', version: 1 }, kept: 2, lost: [] },
    });
    // A page that still names the old id reaches the record under its new one.
    expect(onNewBook).toHaveBeenCalledTimes(1);
    expect(withNewIds(first, onNewBook.mock.calls[0]![0] as Map<string, string>)).toBe(mine!.id);
    expect(statusOf(await desk.request(ask('POST', `${API}/${first}`, { name: 'again' })))).toBe(
      200,
    );
  });

  it('says which changes no longer apply, and does not put later ones on a record they followed', async () => {
    const { desk, store, engines } = await opened((kept) => {
      kept.saveAs('Robin Sample', [
        { id: ID(1), name: 'shared' },
        { id: ID(2), name: 'other' },
      ]);
    });
    await desk.request(ask('POST', `${API}/${ID(1)}`, { name: 'my first' }, { 'if-match': '1' }));
    await desk.request(ask('POST', `${API}/${ID(1)}`, { name: 'my second' }, { 'if-match': '2' }));
    await desk.request(ask('POST', `${API}/${ID(2)}`, { name: 'my other' }, { 'if-match': '1' }));
    store.saveAs('Robin Sample', [
      { id: ID(1), name: 'their word', version: 2 },
      { id: ID(2), name: 'other' },
    ]);
    await vi.advanceTimersByTimeAsync(PAUSE_MS);
    expect(names(engines[0]!)).toEqual(['their word', 'my other']);
    expect(desk.view.news).toMatchObject({
      kept: 1,
      lost: [
        { what: 'Valuations', why: 'Someone changed this valuation after you opened it.' },
        { what: 'Valuations', why: 'It followed a change that no longer applies.' },
      ],
    });
    expect(saved(store)).toEqual(['their word', 'my other']);
  });

  it('opens a newer version by itself when nothing is unsaved', async () => {
    const { desk, store, engines, onNewBook } = await opened();
    store.saveAs('Robin Sample', [{ id: ID(1), name: 'theirs' }]);
    await desk.check();
    expect(names(engines[0]!)).toEqual(['theirs']);
    expect(desk.view.news).toMatchObject({ kept: 0, lost: [] });
    expect(onNewBook).toHaveBeenCalledTimes(1);
    await desk.check();
    expect(onNewBook).toHaveBeenCalledTimes(1);
  });
});

describe('when the store does not answer', () => {
  it('keeps the changes in the tab and saves them when it answers again', async () => {
    const { desk, store } = await opened();
    store.reachable = false;
    await add(desk, 'one');
    await vi.advanceTimersByTimeAsync(PAUSE_MS);
    expect(desk.view).toMatchObject({
      unsaved: 1,
      saving: false,
      trouble: { kind: 'unreachable' },
    });
    await add(desk, 'two');
    store.reachable = true;
    await vi.advanceTimersByTimeAsync(CHECK_MS);
    expect(desk.view).toMatchObject({ unsaved: 0, trouble: null });
    expect(saved(store)).toEqual(['one', 'two']);
  });

  it('does not double a change whose save arrived but whose answer was lost', async () => {
    const { desk, store } = await opened();
    store.loseNextAnswer = true;
    await add(desk, 'one');
    await vi.advanceTimersByTimeAsync(PAUSE_MS);
    expect(desk.view.trouble).toEqual({ kind: 'unreachable' });
    await add(desk, 'two');
    store.saveAs('Robin Sample', [
      { id: ID(5), name: 'one' },
      { id: ID(6), name: 'theirs' },
    ]);
    await vi.advanceTimersByTimeAsync(CHECK_MS);
    expect(saved(store)).toEqual(['one', 'theirs', 'two']);
    expect(desk.view).toMatchObject({ unsaved: 0, trouble: null });
  });

  it('covers the page when the sign-in ended, and carries on after the next one', async () => {
    const { desk, store } = await opened();
    store.signedIn = false;
    await add(desk, 'one');
    await vi.advanceTimersByTimeAsync(PAUSE_MS);
    expect(desk.view).toMatchObject({ unsaved: 1, trouble: { kind: 'signed-out' } });
    store.signedIn = true;
    store.seat = { ...store.seat, id: 'seat-2', name: 'Kim Reader' };
    await desk.check();
    expect(desk.view.trouble).toEqual({ kind: 'someone-else', name: 'Kim Reader' });
    expect(store.saves).toBe(0);
    store.seat = { ...store.seat, id: 'seat-1', name: 'Alex Example' };
    await desk.check();
    expect(desk.view).toMatchObject({ unsaved: 0, trouble: null });
    expect(saved(store)).toEqual(['one']);
  });

  it('shows what the store refuses, and tries again only when asked', async () => {
    const { desk, store } = await opened();
    store.refusal = new RefusedError('The book is larger than the private store takes.');
    await add(desk, 'one');
    await vi.advanceTimersByTimeAsync(PAUSE_MS);
    const trouble = {
      kind: 'refused',
      message: 'The book is larger than the private store takes.',
    };
    expect(desk.view.trouble).toEqual(trouble);
    store.refusal = null;
    await desk.check();
    expect(desk.view).toMatchObject({ unsaved: 1, trouble });
    await desk.saveNow();
    expect(desk.view).toMatchObject({ unsaved: 0, trouble: null });
  });
});

describe('when the engine stops', () => {
  it('starts another one and puts the unsaved changes on the saved book', async () => {
    const { desk, store, engines } = await opened((kept) => {
      kept.saveAs('Robin Sample', [{ id: ID(1), name: 'saved' }]);
    });
    await add(desk, 'mine');
    engines[0]!.dead = true;
    await expect(desk.request(ask('GET', API))).rejects.toThrow('The worker stopped.');
    await vi.advanceTimersByTimeAsync(PAUSE_MS);
    expect(engines).toHaveLength(2);
    expect(names(engines[1]!)).toEqual(['saved', 'mine']);
    expect(saved(store)).toEqual(['saved', 'mine']);
    expect(desk.view).toMatchObject({ unsaved: 0, trouble: null, news: null });
    expect(statusOf(await desk.request(ask('GET', API)))).toBe(200);
  });

  it('says so, keeping the changes, when the saved book cannot be opened by this version', async () => {
    const { desk, store, engines } = await opened();
    await add(desk, 'mine');
    store.saveAs('Robin Sample', [{ id: ID(1), name: 'theirs' }]);
    const newer = 'This book was saved by a newer version of the portal. Reload the page.';
    engines[0]!.cannotOpen = newer;
    const make = vi.spyOn(SmallEngine.prototype, 'start').mockRejectedValue(new Error(newer));
    await vi.advanceTimersByTimeAsync(PAUSE_MS);
    make.mockRestore();
    expect(desk.view).toMatchObject({ unsaved: 1, trouble: { kind: 'stopped', message: newer } });
    await expect(desk.request(ask('GET', API))).rejects.toThrow('stopped working in this tab');
  });
});

describe('versions and copies', () => {
  it('goes back to an earlier version, saving what was not saved first', async () => {
    const { desk, store, engines } = await opened((kept) => {
      kept.seat = { ...kept.seat, role: 'owner' };
      kept.saveAs('Robin Sample', [{ id: ID(1), name: 'first' }]);
    });
    await add(desk, 'second');
    await desk.goBack(1);
    expect(store.kept.map(({ book }) => book.version)).toEqual([1, 2, 3]);
    expect(names(engines[0]!)).toEqual(['first']);
    expect(desk.view).toMatchObject({ book: { version: 3 }, news: null });
  });

  it('opens a downloaded copy as the newest version, and leaves the book when it is not one', async () => {
    const { desk, store, engines } = await opened((kept) => {
      kept.seat = { ...kept.seat, role: 'owner' };
      kept.saveAs('Robin Sample', [{ id: ID(1), name: 'first' }]);
    });
    const copy = await desk.copy();
    await add(desk, 'second');
    await desk.bringCopy(copy, 'copy.pbbook');
    expect(names(engines[0]!)).toEqual(['first']);
    expect(store.newest).toMatchObject({ version: 3, note: 'Opened the copy copy.pbbook' });
    await expect(desk.bringCopy(new TextEncoder().encode('not one'), 'x.pbbook')).rejects.toThrow();
    expect(names(engines[0]!)).toEqual(['first']);
    expect(store.newest).toMatchObject({ version: 3 });
  });
});

describe('the words for a change', () => {
  it('has them for every route of the contract that writes', () => {
    const unnamed = ROUTES.filter((route) => route.method !== 'GET')
      .filter((route) => subjectOf(route.path) === OTHER_SUBJECT)
      .map((route) => `${route.method} ${route.path}`);
    expect(unnamed).toEqual([]);
    expect(subjectOf('/api/v1/book/files/1/commands?x=1')).toBe('Files and records');
    expect(noteOf(['Pipeline', 'Valuations', 'Pipeline'])).toBe('Pipeline (2), Valuations');
  });
});
