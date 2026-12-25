import { ROUTES } from '@pb/contracts';
import type { BookChange } from '@pb/contracts';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BookDesk, CHECK_MS, LONGEST_WAIT_MS, NAMES_WAIT_MS, PAUSE_MS, SEEN_MS } from './desk.js';
import type { Engine, EngineRequest, EngineResponse } from './engine.js';
import { jsonOf, withNewIds } from './replay.js';
import { RefusedError, UnreachableError } from './server.js';
import type { PrivateServer } from './server.js';
import { API, FORMS, names, SmallEngine, SmallStore } from './test-portal.js';
import { changesOf, noteOf, OTHER_SUBJECT, subjectOf, subjectWithRecord } from './what.js';

const ID = (n: number): string => `aaaaaaaa-0000-4000-8000-${String(n).padStart(12, '0')}`;

interface Portal {
  desk: BookDesk;
  store: SmallStore;
  /** The engines made so far; the last one is in use. */
  engines: SmallEngine[];
  onNewBook: ReturnType<typeof vi.fn>;
}
async function opened(
  prepare: (store: SmallStore) => void = () => undefined,
  engine: (made: number) => SmallEngine = () => new SmallEngine(),
): Promise<Portal> {
  const store = new SmallStore();
  prepare(store);
  const engines: SmallEngine[] = [];
  const onNewBook = vi.fn();
  const desk = await BookDesk.open({
    server: store as unknown as PrivateServer,
    makeEngine: (): Promise<Engine> => {
      engines.push(engine(engines.length));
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

  it('takes a file that is only looked at for no change: nothing to save, copy or do again', async () => {
    const { desk, engines, store } = await opened((kept) => {
      kept.saveAs('Robin Sample', [{ id: ID(1), name: 'one' }]);
    });
    await desk.request(ask('POST', '/api/v1/book/readings', { trial: true }));
    expect(desk.view.unsaved).toBe(0);
    store.saveAs('Robin Sample', [{ id: ID(1), name: 'one, corrected' }]);
    await desk.check();
    expect(desk.view.news).toMatchObject({ kept: 0, lost: [] });
    expect(engines[0]!.requests).toHaveLength(1);
    expect(engines[0]!.copies).toBe(0);
  });

  it('counts a change the engine still works on, and waits for it when asked to save', async () => {
    const { desk, store, engines } = await opened();
    let carryOn = (): void => undefined;
    engines[0]!.slow = new Promise((resolve) => {
      carryOn = resolve;
    });
    const adding = add(desk, 'one');
    expect(desk.waiting).toBe(1);
    const saving = desk.saveNow();
    carryOn();
    await Promise.all([adding, saving]);
    expect(saved(store)).toEqual(['one']);
    expect(desk.waiting).toBe(0);
  });

  it('ends the engine it made when the book does not open', async () => {
    const store = new SmallStore();
    store.reachable = false;
    const engine = new SmallEngine();
    const opening = BookDesk.open({
      server: store as unknown as PrivateServer,
      makeEngine: () => Promise.resolve(engine),
      onNewBook: () => undefined,
    });
    await expect(opening).rejects.toThrow('does not answer');
    await vi.advanceTimersByTimeAsync(0);
    expect(engine.dead).toBe(true);
  });

  it('keeps a person who may only read on the newest version, whatever they tried', async () => {
    const { desk, store, engines } = await opened((kept) => {
      kept.seat = { ...kept.seat, role: 'reader' };
      kept.saveAs('Robin Sample', [{ id: ID(1), name: 'one' }]);
    });
    await add(desk, 'not mine to add');
    store.saveAs('Robin Sample', [{ id: ID(1), name: 'one, corrected' }]);
    await desk.check();
    expect(names(engines[0]!)).toEqual(['one, corrected']);
    expect(store.saves).toBe(0);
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
        { what: 'Valuations (my first)', why: 'Someone changed the record first.' },
        { what: 'Valuations (my second)', why: 'It followed a change that was not kept.' },
      ],
    });
    expect(saved(store)).toEqual(['their word', 'my other']);
  });

  it('puts an addition that only names the record of a lost change on top all the same', async () => {
    const { desk, store } = await opened((kept) => {
      kept.saveAs('Robin Sample', [{ id: ID(1), name: 'shared' }]);
    });
    await desk.request(ask('PATCH', `${API}/${ID(1)}`, { name: 'mine' }, { 'if-match': '1' }));
    await add(desk, 'beside it', ID(1));
    store.saveAs('Robin Sample', [{ id: ID(1), name: 'theirs', version: 2 }]);
    await vi.advanceTimersByTimeAsync(PAUSE_MS);
    expect(saved(store)).toEqual(['theirs', 'beside it']);
    expect(desk.view.news).toMatchObject({ kept: 1, lost: [{ what: 'Valuations (mine)' }] });
  });

  it('puts no decision on a record that someone else changed meanwhile, and says so', async () => {
    const { desk, store } = await opened((kept) => {
      kept.saveAs('Robin Sample', [
        { id: ID(1), name: 'worth 100' },
        { id: ID(2), name: 'worth 50' },
      ]);
    });
    await desk.request(ask('POST', `${API}/${ID(1)}/commands`, { name: 'approved' }));
    await desk.request(ask('POST', `${API}/${ID(2)}/commands`, { name: 'approved' }));
    await add(desk, 'a note on it', ID(1));
    store.saveAs('Robin Sample', [
      { id: ID(1), name: 'worth 120', version: 2 },
      { id: ID(2), name: 'worth 50' },
    ]);
    await vi.advanceTimersByTimeAsync(PAUSE_MS);
    expect(saved(store)).toEqual(['worth 120', 'approved', 'a note on it']);
    expect(desk.view.news).toMatchObject({
      kept: 2,
      lost: [{ what: 'Valuations (approved)', why: 'Someone changed the record first.' }],
    });
  });

  it('sees that a record is another one although its row version is the same', async () => {
    const { desk, store } = await opened((kept) => {
      kept.saveAs('Robin Sample', [{ id: ID(1), name: 'worth 110', version: 2 }]);
    });
    await desk.request(ask('PATCH', `${API}/${ID(1)}`, { name: 'worth 115' }, { 'if-match': '2' }));
    // Someone went back to version 1 of it and corrected that one: version 2 again.
    store.saveAs('Robin Sample', [{ id: ID(1), name: 'worth 105', version: 2 }]);
    await vi.advanceTimersByTimeAsync(PAUSE_MS);
    expect(saved(store)).toEqual(['worth 105']);
    expect(desk.view.news).toMatchObject({
      kept: 0,
      lost: [{ what: 'Valuations (worth 115)' }],
    });
  });

  it('takes a decision about several records as one: none of them, when one was changed', async () => {
    const { desk, store } = await opened((kept) => {
      kept.saveAs('Robin Sample', [
        { id: ID(1), name: 'worth 100' },
        { id: ID(2), name: 'worth 50' },
      ]);
    });
    const ids = [ID(1), ID(2)];
    await desk.request(ask('POST', `${API}/batch-commands`, { ids, name: 'approved' }));
    store.saveAs('Robin Sample', [
      { id: ID(1), name: 'worth 120', version: 2 },
      { id: ID(2), name: 'worth 50' },
    ]);
    await vi.advanceTimersByTimeAsync(PAUSE_MS);
    expect(saved(store)).toEqual(['worth 120', 'worth 50']);
    expect(store.saves).toBe(1);
    expect(desk.view).toMatchObject({ unsaved: 0, news: { kept: 0, lost: [{}] } });
  });

  it('takes no decision for a person who had not seen the version it would fall on', async () => {
    const { desk, store, engines } = await opened((kept) => {
      kept.saveAs('Robin Sample', [{ id: ID(1), name: 'worth 100' }]);
    });
    store.saveAs('Robin Sample', [{ id: ID(1), name: 'worth 120', version: 2 }]);
    const [engine] = engines;
    const reopen = engine!.reopen.bind(engine);
    let clicked: Promise<[PromiseSettledResult<unknown>, PromiseSettledResult<unknown>]>;
    engine!.reopen = async (book) => {
      // Pressed while the newer version is on its way: the page still shows the old figure.
      clicked = Promise.allSettled([
        desk.request(ask('POST', `${API}/${ID(1)}/commands`, { name: 'approved' })),
        add(desk, 'a note', ID(1)),
      ]);
      await reopen(book);
    };
    await desk.check();
    const [decided, noted] = await clicked!;
    expect(decided).toMatchObject({
      status: 'rejected',
      reason: { message: expect.stringContaining('A newer version was opened') as string },
    });
    expect(noted.status).toBe('fulfilled');
    expect(names(engine!)).toEqual(['worth 120', 'a note']);
  });

  it('takes no decision before the page shows the newer version and it could be seen', async () => {
    const { desk, store, engines, onNewBook } = await opened((kept) => {
      kept.saveAs('Robin Sample', [{ id: ID(1), name: 'seen' }]);
    });
    let drawn = (): void => undefined;
    onNewBook.mockReturnValue(
      new Promise<void>((resolve) => {
        drawn = resolve;
      }),
    );
    store.saveAs('Robin Sample', [{ id: ID(1), name: 'not seen yet' }]);
    await desk.check();
    const decide = (): Promise<EngineResponse> =>
      desk.request(ask('POST', `${API}/${ID(1)}/commands`, { name: 'decided' }));
    // The page still shows the version before it.
    await expect(decide()).rejects.toThrow('this was not done. Look at it and do it again.');
    // What only adds something says nothing about a figure on the page.
    expect(statusOf(await desk.request(ask('POST', API, { name: 'added' })))).toBe(201);
    drawn();
    await vi.advanceTimersByTimeAsync(0);
    // The figures changed under the finger that was about to press.
    await expect(decide()).rejects.toThrow('this was not done');
    await vi.advanceTimersByTimeAsync(SEEN_MS);
    expect(statusOf(await decide())).toBe(200);
    expect(names(engines[0]!)).toEqual(['decided', 'added']);
  });

  it('shows a page no half-opened book: a read waits until the changes are on top', async () => {
    const { desk, store, engines } = await opened();
    const mine = await add(desk, 'mine');
    store.saveAs('Robin Sample', [{ id: ID(1), name: 'theirs' }]);
    const [engine] = engines;
    const reopen = engine!.reopen.bind(engine);
    const reads: Promise<EngineResponse>[] = [];
    engine!.reopen = async (book) => {
      reads.push(desk.request(ask('GET', API)), desk.request(ask('GET', `${API}/${mine}`)));
      await reopen(book);
    };
    await desk.saveNow();
    const [list, one] = await Promise.all(reads);
    expect(jsonOf(list!.body)).toMatchObject({ items: [{ name: 'theirs' }, { name: 'mine' }] });
    expect(jsonOf(one!.body)).toMatchObject({ name: 'mine' });
  });

  it('still finds a record whose id changed twice', async () => {
    const { desk, store, engines } = await opened();
    const mine = await add(desk, 'mine');
    store.meanwhile = () => {
      store.saveAs('Robin Sample', [{ id: ID(1), name: 'theirs' }]);
      store.meanwhile = () => {
        store.saveAs('Robin Sample', [{ id: ID(1), name: 'theirs again' }]);
      };
    };
    await vi.advanceTimersByTimeAsync(PAUSE_MS);
    expect(saved(store)).toEqual(['theirs again', 'mine']);
    await vi.advanceTimersByTimeAsync(SEEN_MS);
    const answer = await desk.request(ask('PATCH', `${API}/${mine}`, { name: 'mine, corrected' }));
    expect(answer.status).toBe(200);
    expect(names(engines[0]!)).toEqual(['theirs again', 'mine, corrected']);
  });

  it("shows the firm's logo as it is now, whoever changed it", async () => {
    const { store, desk } = await opened();
    expect(desk.view.logo).toBeNull();
    // The owner gives one from another computer: this page hears of it when it next asks.
    await store.changeLogo(new File(['png'], 'first.png'));
    await desk.check();
    expect(desk.view.logo?.sha).toBe('of first.png');
    await desk.changeLogo(new File(['png'], 'second.png'));
    expect(desk.view.logo?.sha).toBe('of second.png');
    await desk.changeLogo(null);
    expect(desk.view.logo).toBeNull();
  });

  it('does not go back to the logo before when an answer from then arrives late', async () => {
    const { store, desk } = await opened();
    let arrive = (): void => undefined;
    const then = await store.state();
    vi.spyOn(store, 'state').mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          arrive = () => {
            resolve(then);
          };
        }),
    );
    const asked = desk.check();
    await desk.changeLogo(new File(['png'], 'new.png'));
    arrive();
    await asked;
    expect(desk.view.logo?.sha).toBe('of new.png');
  });

  it('does not bring back a logo that was taken away while an answer was on its way', async () => {
    const { store, desk } = await opened();
    let arrive = (): void => undefined;
    vi.spyOn(store, 'state').mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          arrive = () => {
            resolve(between);
          };
        }),
    );
    const asked = desk.check();
    // There was none when this was asked, and there is none now: in between there was one.
    await desk.changeLogo(new File(['png'], 'wrong.png'));
    const between = await store.state();
    await desk.changeLogo(null);
    arrive();
    await asked;
    expect(desk.view.logo).toBeNull();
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

describe('two people with a form about one record', () => {
  const FACTS = {
    asOf: '2026-09-30',
    currency: 'USD',
    cost: '100.25',
    value: '110.50',
    sector: 'sector.software',
  };
  const holding = (facts: Record<string, string> = {}) => ({
    id: ID(1),
    name: 'Trial Cedar Holdings',
    facts: { ...FACTS, ...facts },
  });
  const enter = (
    desk: BookDesk,
    values: Record<string, string>,
    recordId?: string,
  ): Promise<EngineResponse> =>
    desk.request(
      ask('POST', FORMS, {
        kind: 'holding',
        ...(recordId === undefined ? {} : { recordId }),
        values,
      }),
    );
  const factsIn = (store: SmallStore): unknown[] =>
    (JSON.parse(new TextDecoder().decode(store.kept.at(-1)!.bytes)) as { facts?: unknown }[]).map(
      (thing) => thing.facts,
    );
  const onHolding = (): Promise<Portal> =>
    opened((kept) => {
      kept.saveAs('Robin Sample', [holding()]);
    });

  it('leaves the figure someone else entered first, and says what this person had entered', async () => {
    const { desk, store, engines } = await onHolding();
    await add(desk, 'before it');
    await enter(desk, { value: '112.25' }, ID(1));
    await add(desk, 'after it', ID(1));
    store.saveAs('Robin Sample', [holding({ value: '125.75' })]);
    await vi.advanceTimersByTimeAsync(PAUSE_MS);
    expect(factsIn(store)[0]).toEqual(holding({ value: '125.75' }).facts);
    expect(names(engines[0]!)).toEqual(['Trial Cedar Holdings', 'before it', 'after it']);
    expect(desk.view).toMatchObject({
      unsaved: 0,
      news: {
        kept: 2,
        lost: [
          {
            what: 'Files and records (Trial Cedar Holdings)',
            why: 'Someone changed the record first. You had changed Value at Sep 30, 2026 from $110.50 to $112.25.',
          },
        ],
      },
    });
  });

  it('never puts a figure meant for one quarter over the next one', async () => {
    const { desk, store } = await onHolding();
    await enter(desk, { value: '113.25' }, ID(1));
    store.saveAs('Robin Sample', [holding({ asOf: '2026-12-31', value: '140.50' })]);
    await vi.advanceTimersByTimeAsync(PAUSE_MS);
    expect(factsIn(store)).toEqual([holding({ asOf: '2026-12-31', value: '140.50' }).facts]);
    expect(desk.view.news?.lost.map(({ why }) => why)).toEqual([
      'Someone changed the record first. You had changed Value at Sep 30, 2026 from $110.50 to $113.25.',
    ]);
  });

  it('keeps both when they changed different facts, or the same one alike', async () => {
    const { desk, store } = await onHolding();
    await enter(desk, { sector: 'sector.healthcare' }, ID(1));
    await enter(desk, { cost: '101.50' }, ID(1));
    store.saveAs('Robin Sample', [holding({ value: '125.75', cost: '101.50' })]);
    await vi.advanceTimersByTimeAsync(PAUSE_MS);
    expect(factsIn(store)).toEqual([
      holding({ value: '125.75', cost: '101.50', sector: 'sector.healthcare' }).facts,
    ]);
    expect(desk.view.news).toMatchObject({ kept: 2, lost: [] });
  });

  it('leaves what followed a figure that is not there, and keeps what did not', async () => {
    const { desk, store } = await onHolding();
    await enter(desk, { value: '112.25' }, ID(1));
    await enter(desk, { value: '113.25' }, ID(1));
    await enter(desk, { cost: '101.50' }, ID(1));
    store.saveAs('Robin Sample', [holding({ value: '125.75' })]);
    await vi.advanceTimersByTimeAsync(PAUSE_MS);
    expect(factsIn(store)).toEqual([holding({ value: '125.75', cost: '101.50' }).facts]);
    expect(desk.view.news).toMatchObject({ kept: 1, lost: [{}, {}] });
  });

  it('adds nothing over a record that someone else added first with another figure', async () => {
    const { desk, store } = await opened();
    const NEW = { company: 'Sample Orchard Foods', asOf: '2026-09-30', currency: 'USD' };
    await enter(desk, { ...NEW, cost: '106.25', value: '110.50' });
    store.saveAs('Robin Sample', [
      { id: ID(3), name: NEW.company, facts: { asOf: NEW.asOf, currency: 'USD', cost: '105.75' } },
    ]);
    await vi.advanceTimersByTimeAsync(PAUSE_MS);
    expect(factsIn(store)).toEqual([{ asOf: NEW.asOf, currency: 'USD', cost: '105.75' }]);
    expect(desk.view.news?.lost).toEqual([
      {
        what: 'Files and records (Sample Orchard Foods)',
        why: 'Someone added the same record first. Yours would change Cost at Sep 30, 2026 from $105.75 to $106.25 and Value at Sep 30, 2026 from no value to $110.50.',
      },
    ]);
  });

  it('puts what only fills a gap on a record that someone else added first', async () => {
    const { desk, store } = await opened();
    await enter(desk, { company: 'Sample Orchard Foods', cost: '105.75', value: '110.50' });
    store.saveAs('Robin Sample', [
      { id: ID(3), name: 'Sample Orchard Foods', facts: { cost: '105.75' } },
    ]);
    await vi.advanceTimersByTimeAsync(PAUSE_MS);
    expect(factsIn(store)).toEqual([{ cost: '105.75', value: '110.50' }]);
    expect(desk.view.news).toMatchObject({ kept: 1, lost: [] });
  });

  it('puts a correction on the record that this person had just added, whatever its id is now', async () => {
    const { desk, store } = await opened();
    const added = await enter(desk, { company: 'Sample Orchard Foods', cost: '100.25' });
    const { rows } = jsonOf(added.body) as { rows: { recordId: string }[] };
    await enter(desk, { cost: '101.50' }, rows[0]!.recordId);
    store.saveAs('Robin Sample', [{ id: ID(3), name: 'theirs' }]);
    await vi.advanceTimersByTimeAsync(PAUSE_MS);
    expect(factsIn(store)).toEqual([undefined, { cost: '101.50' }]);
    expect(desk.view.news).toMatchObject({ kept: 2, lost: [] });
    // The page still names the record by the id it had.
    await vi.advanceTimersByTimeAsync(SEEN_MS);
    expect(statusOf(await enter(desk, { cost: '102.50' }, rows[0]!.recordId))).toBe(201);
  });

  it('leaves the correction of a record it did not add', async () => {
    const { desk, store } = await opened();
    const added = await enter(desk, { company: 'Sample Orchard Foods', cost: '100.25' });
    const { rows } = jsonOf(added.body) as { rows: { recordId: string }[] };
    await enter(desk, { cost: '101.50' }, rows[0]!.recordId);
    store.saveAs('Robin Sample', [
      { id: ID(3), name: 'Sample Orchard Foods', facts: { cost: '105.75' } },
    ]);
    await vi.advanceTimersByTimeAsync(PAUSE_MS);
    expect(factsIn(store)).toEqual([{ cost: '105.75' }]);
    expect(desk.view.news?.lost.map(({ why }) => why)).toEqual([
      expect.stringContaining('Someone added the same record first.'),
      expect.stringContaining('It followed a change that was not kept.'),
    ]);
  });

  it('keeps both when only what follows from them differs, such as the day a position began', async () => {
    const { desk, store } = await onHolding();
    await enter(desk, { cost: '101.50', began: '2025-03-01' }, ID(1));
    store.saveAs('Robin Sample', [holding({ began: '2025-04-15' })]);
    await vi.advanceTimersByTimeAsync(PAUSE_MS);
    expect(factsIn(store)).toEqual([holding({ cost: '101.50', began: '2025-03-01' }).facts]);
    expect(desk.view.news).toMatchObject({ kept: 1, lost: [] });
  });

  it('puts a form back after the engine stopped, as it was entered', async () => {
    const { desk, store, engines } = await onHolding();
    await enter(desk, { value: '112.25' }, ID(1));
    engines[0]!.dead = true;
    await expect(desk.request(ask('GET', API))).rejects.toThrow('starts again by itself');
    await vi.advanceTimersByTimeAsync(PAUSE_MS);
    expect(factsIn(store)).toEqual([holding({ value: '112.25' }).facts]);
    expect(desk.view).toMatchObject({ unsaved: 0, news: null });
  });

  it('corrects no record before the page shows the newer version, and adds one at any time', async () => {
    const { desk, store, onNewBook } = await onHolding();
    onNewBook.mockReturnValue(new Promise<void>(() => undefined));
    store.saveAs('Robin Sample', [holding({ value: '125.75' })]);
    await desk.check();
    await expect(enter(desk, { value: '112.25' }, ID(1))).rejects.toThrow('this was not done');
    expect(statusOf(await enter(desk, { company: 'Sample Orchard Foods' }))).toBe(201);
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

  it('counts how often a save did not get through, and tells it from a store that is silent', async () => {
    const { desk, store } = await opened();
    // The store is asked first who is signed in: that answer comes, and the save does not arrive.
    store.takesSaves = false;
    await add(desk, 'one');
    await vi.advanceTimersByTimeAsync(PAUSE_MS);
    expect(desk.view.trouble).toEqual({
      kind: 'unreachable',
      why: 'The private store does not answer.',
      tries: 1,
      isSave: true,
    });
    await vi.advanceTimersByTimeAsync(5_000);
    expect(desk.view.trouble).toMatchObject({ tries: 2, isSave: true });
    store.reachable = false;
    await vi.advanceTimersByTimeAsync(10_000);
    expect(desk.view.trouble).toMatchObject({ tries: 3, isSave: false });
    store.takesSaves = store.reachable = true;
    await desk.tryAgain();
    expect(desk.view).toMatchObject({ unsaved: 0, trouble: null });
    expect(saved(store)).toEqual(['one']);
    // The next silence is counted from the start again.
    store.reachable = false;
    await add(desk, 'two');
    await vi.advanceTimersByTimeAsync(PAUSE_MS);
    expect(desk.view.trouble).toMatchObject({ tries: 1 });
  });

  it('does not double a change whose save arrived but whose answer was lost', async () => {
    const { desk, store } = await opened();
    store.loseNextAnswer = true;
    await add(desk, 'one');
    await vi.advanceTimersByTimeAsync(PAUSE_MS);
    expect(desk.view.trouble).toMatchObject({ kind: 'unreachable' });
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

  it('stays covered while the store does not answer, until the sign-in is seen again', async () => {
    const { desk, store } = await opened();
    store.signedIn = false;
    await desk.check();
    expect(desk.view.trouble).toEqual({ kind: 'signed-out' });
    store.reachable = false;
    await desk.check();
    expect(desk.view.trouble).toEqual({ kind: 'signed-out', away: true });
    store.reachable = true;
    await desk.check();
    expect(desk.view.trouble).toEqual({ kind: 'signed-out' });
    store.signedIn = true;
    await desk.check();
    expect(desk.view.trouble).toBeNull();
  });

  it('stays covered when there is nothing to save', async () => {
    const { desk, store } = await opened();
    store.signedIn = false;
    await desk.check();
    // The tab is hidden while the person signs in again in another one.
    await desk.saveNow();
    expect(desk.view.trouble).toEqual({ kind: 'signed-out' });
  });

  it('covers the page once the sign-in has run out, answer or not', async () => {
    const { desk, store } = await opened();
    store.reachable = false;
    await desk.check();
    expect(desk.view.trouble).toMatchObject({ kind: 'unreachable' });
    await vi.advanceTimersByTimeAsync(3_600_000);
    await desk.check();
    expect(desk.view.trouble).toEqual({ kind: 'signed-out', away: true });
  });

  it('never saves the changes of one person under the sign-in of another', async () => {
    const { desk, store } = await opened();
    await add(desk, 'one');
    store.seat = { ...store.seat, id: 'seat-2', name: 'Kim Reader' };
    await desk.saveNow();
    expect(store.kept).toEqual([]);
    expect(desk.view).toMatchObject({
      unsaved: 1,
      trouble: { kind: 'someone-else', name: 'Kim Reader' },
    });
    await vi.advanceTimersByTimeAsync(LONGEST_WAIT_MS);
    expect(store.kept).toEqual([]);
    store.seat = { ...store.seat, id: 'seat-1', name: 'Alex Example' };
    await desk.check();
    expect(store.newest).toMatchObject({ version: 1, by: 'Alex Example' });
  });

  it('puts later changes in the next try after the store refused a save', async () => {
    const { desk, store } = await opened();
    store.refusal = new RefusedError('The book is larger than the private store takes.');
    await add(desk, 'one');
    await vi.advanceTimersByTimeAsync(PAUSE_MS);
    await add(desk, 'two');
    store.refusal = null;
    await desk.saveNow();
    expect(store.saves).toBe(1);
    expect(saved(store)).toEqual(['one', 'two']);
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
  const STOPS = 'The portal stopped in this tab and starts again by itself.';
  const TOO_MUCH = ask('GET', `${API}?everything`);
  /** Stops when it is asked for everything, as an engine does whose answer is too large for the tab. */
  class FragileEngine extends SmallEngine {
    override request(input: EngineRequest): Promise<EngineResponse> {
      if (input.path === TOO_MUCH.path) this.dead = true;
      return super.request(input);
    }
  }
  /** Over such engines, a page that asks for everything again as soon as the next one is there. */
  const openedTooMuch = async (): Promise<Portal> => {
    const portal = await opened(undefined, () => new FragileEngine());
    portal.onNewBook.mockImplementation(() => {
      portal.desk.request(TOO_MUCH).catch(() => undefined);
    });
    return portal;
  };

  it('starts another one and puts the unsaved changes on the saved book', async () => {
    const { desk, store, engines } = await opened((kept) => {
      kept.saveAs('Robin Sample', [{ id: ID(1), name: 'saved' }]);
    });
    await add(desk, 'mine');
    engines[0]!.dead = true;
    await expect(desk.request(ask('GET', API))).rejects.toThrow(STOPS);
    await vi.advanceTimersByTimeAsync(PAUSE_MS);
    expect(engines).toHaveLength(2);
    expect(names(engines[1]!)).toEqual(['saved', 'mine']);
    expect(saved(store)).toEqual(['saved', 'mine']);
    expect(desk.view).toMatchObject({ unsaved: 0, trouble: null, news: null });
    expect(statusOf(await desk.request(ask('GET', API)))).toBe(200);
  });

  it('does not double a change whose save arrived while its answer was lost', async () => {
    const { desk, store, engines } = await opened();
    store.loseNextAnswer = true;
    await add(desk, 'one');
    await vi.advanceTimersByTimeAsync(PAUSE_MS);
    expect(saved(store)).toEqual(['one']);
    engines[0]!.dead = true;
    await expect(desk.request(ask('GET', API))).rejects.toThrow(STOPS);
    await vi.advanceTimersByTimeAsync(CHECK_MS);
    expect(names(engines[1]!)).toEqual(['one']);
    expect(saved(store)).toEqual(['one']);
    expect(desk.view).toMatchObject({ unsaved: 0, trouble: null });
  });

  it('is started again when the store answers again, with nothing waiting to be saved', async () => {
    const { desk, store, engines } = await opened((kept) => {
      kept.saveAs('Robin Sample', [{ id: ID(1), name: 'saved' }]);
    });
    store.reachable = false;
    engines[0]!.dead = true;
    await expect(desk.request(ask('GET', API))).rejects.toThrow(STOPS);
    await vi.advanceTimersByTimeAsync(0);
    expect(desk.view.trouble).toMatchObject({ kind: 'unreachable' });
    store.reachable = true;
    await desk.check();
    expect(desk.view.trouble).toBeNull();
    expect(statusOf(await desk.request(ask('GET', API)))).toBe(200);
  });

  it('is started again under the same person only', async () => {
    const { desk, store, engines } = await opened();
    await add(desk, 'mine');
    engines[0]!.dead = true;
    store.seat = { ...store.seat, id: 'seat-2', name: 'Kim Reader' };
    await expect(desk.request(ask('GET', API))).rejects.toThrow(STOPS);
    await vi.advanceTimersByTimeAsync(PAUSE_MS);
    expect(store.kept).toEqual([]);
    expect(desk.view.trouble).toEqual({ kind: 'someone-else', name: 'Kim Reader' });
    store.seat = { ...store.seat, id: 'seat-1', name: 'Alex Example' };
    await desk.check();
    expect(saved(store)).toEqual(['mine']);
    expect(store.newest).toMatchObject({ by: 'Alex Example' });
  });

  it('is started again by the page that asked for a copy of the book', async () => {
    const { desk, engines } = await opened((kept) => {
      kept.saveAs('Robin Sample', [{ id: ID(1), name: 'saved' }]);
    });
    engines[0]!.dead = true;
    await expect(desk.copy()).rejects.toThrow(STOPS);
    await vi.advanceTimersByTimeAsync(0);
    expect(engines).toHaveLength(2);
    expect(JSON.parse(new TextDecoder().decode(await desk.copy()))).toMatchObject([
      { name: 'saved' },
    ]);
  });

  it('tells the page plainly, and lets what is asked meanwhile wait for the next one', async () => {
    const { desk, engines } = await opened((kept) => {
      kept.saveAs('Robin Sample', [{ id: ID(1), name: 'saved' }]);
    });
    engines[0]!.dead = true;
    await expect(desk.request(ask('POST', API, { name: 'lost' }))).rejects.toThrow(
      `${STOPS} This was not done: try it again in a moment.`,
    );
    const [read, written] = await Promise.all([
      desk.request(ask('GET', API)),
      desk.request(ask('POST', API, { name: 'meanwhile' })),
    ]);
    expect([read, written].map(statusOf)).toEqual([200, 201]);
    expect(engines).toHaveLength(2);
    expect(names(engines[1]!)).toEqual(['saved', 'meanwhile']);
  });

  it('is asked nothing more once it left a question without an answer', async () => {
    const { desk, store, engines } = await opened();
    let arrived = (): void => undefined;
    const save = store.save.bind(store);
    store.save = async (...given) => {
      const answer = await save(...given);
      await new Promise<void>((resolve) => {
        arrived = resolve;
      });
      return answer;
    };
    await add(desk, 'one');
    await vi.advanceTimersByTimeAsync(PAUSE_MS);
    await add(desk, 'two');
    // It lives on and has made the record, but its answer could not be handed over.
    const request = engines[0]!.request.bind(engines[0]);
    engines[0]!.request = async (input) => {
      await request(input);
      throw new Error('Array buffer allocation failed');
    };
    await expect(desk.request(ask('POST', API, { name: 'not done' }))).rejects.toThrow(STOPS);
    store.save = save;
    arrived();
    await vi.advanceTimersByTimeAsync(PAUSE_MS);
    expect(saved(store)).toEqual(['one', 'two']);
  });

  it('saves what was asked while it was started again, when the page leaves', async () => {
    const { desk, store, engines } = await opened();
    await add(desk, 'before');
    engines[0]!.dead = true;
    await expect(desk.request(ask('GET', API))).rejects.toThrow(STOPS);
    const adding = add(desk, 'meanwhile');
    await desk.saveNow();
    await adding;
    expect(saved(store)).toEqual(['before', 'meanwhile']);
    expect(desk.waiting).toBe(0);
  });

  it('saves what was waiting before the page asks again for what stopped it', async () => {
    const { desk, store } = await openedTooMuch();
    await add(desk, 'mine');
    await expect(desk.request(TOO_MUCH)).rejects.toThrow(STOPS);
    await vi.advanceTimersByTimeAsync(PAUSE_MS);
    expect(saved(store)).toEqual(['mine']);
  });

  it('is not started again without end: the person is told, and may ask for another try', async () => {
    const { desk, engines, onNewBook } = await openedTooMuch();
    await expect(desk.request(TOO_MUCH)).rejects.toThrow(STOPS);
    await vi.advanceTimersByTimeAsync(20 * CHECK_MS);
    expect(engines.length).toBeLessThan(5);
    expect(desk.view.trouble).toMatchObject({
      kind: 'stopped',
      message: expect.stringContaining('keeps stopping') as string,
    });
    onNewBook.mockReset();
    await desk.tryAgain();
    expect(desk.view.trouble).toBeNull();
    expect(statusOf(await desk.request(ask('GET', API)))).toBe(200);
  });

  it('is started again as often as it takes when it ran well in between', async () => {
    const { desk, engines } = await opened();
    for (let n = 1; n <= 6; n += 1) {
      engines.at(-1)!.dead = true;
      await expect(desk.request(ask('GET', API))).rejects.toThrow(STOPS);
      await vi.advanceTimersByTimeAsync(4 * CHECK_MS);
      expect(desk.view.trouble).toBeNull();
      expect(engines).toHaveLength(n + 1);
    }
  });

  it('says which changes did not come back, although nobody saved', async () => {
    class RefusingEngine extends SmallEngine {
      override request(): Promise<EngineResponse> {
        return Promise.resolve({ status: 409, headers: {}, body: new Uint8Array() });
      }
    }
    const { desk, engines } = await opened(undefined, (made) =>
      made === 0 ? new SmallEngine() : new RefusingEngine(),
    );
    await add(desk, 'mine');
    engines[0]!.dead = true;
    await expect(desk.request(ask('GET', API))).rejects.toThrow(STOPS);
    await vi.advanceTimersByTimeAsync(PAUSE_MS);
    expect(desk.view).toMatchObject({
      unsaved: 0,
      news: {
        book: null,
        kept: 0,
        lost: [{ what: 'Valuations (mine)', why: 'The portal refused it.' }],
      },
    });
  });

  it('is not started again once the page has left', async () => {
    const { desk, engines } = await opened();
    await add(desk, 'one');
    const saving = desk.saveNow();
    desk.close();
    await saving;
    expect(engines).toHaveLength(1);
    expect(desk.view.trouble).toBeNull();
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
    await expect(desk.request(ask('GET', API))).rejects.toThrow('has stopped in this tab');
    // A page that stopped is covered like any other when the sign-in ends.
    store.signedIn = false;
    await desk.check();
    expect(desk.view.trouble).toEqual({ kind: 'signed-out' });
    store.signedIn = true;
    await desk.check();
    expect(desk.view).toMatchObject({ unsaved: 0, trouble: null });
    expect(saved(store)).toEqual(['theirs', 'mine']);
  });
});

describe('the team by name', () => {
  const me = { id: 'seat-1', name: 'Alex Example' };
  const kim = { id: 'seat-kim', name: 'Kim Trial' };
  const withKim = (store: SmallStore): void => {
    store.team = [me, kim];
  };

  it('goes in with the book, asked for after it, and is nothing to save by itself', async () => {
    const { desk, store, engines } = await opened((kept) => {
      kept.saveAs('Robin Sample', [{ id: ID(1), name: 'one' }]);
      withKim(kept);
    });
    // Names from before the book could be without somebody it holds.
    expect(store.asked).toEqual(['book', 'names']);
    expect(engines[0]!.started?.team).toEqual({ names: [me, kim], current: true });
    await vi.advanceTimersByTimeAsync(LONGEST_WAIT_MS);
    await desk.saveNow();
    expect(store.saves).toBe(0);
    expect(desk.view).toMatchObject({ unsaved: 0, book: { version: 1 } });
  });

  it('does not keep the book from opening when the store does not say it', async () => {
    const { desk, engines } = await opened((kept) => {
      kept.saveAs('Robin Sample', [{ id: ID(1), name: 'one' }]);
      kept.team = null;
    });
    expect(engines[0]!.started?.team).toBeNull();
    expect(names(engines[0]!)).toEqual(['one']);
    expect(desk.view.trouble).toBeNull();
  });

  it('is not waited for without end', async () => {
    let done = false;
    const opening = opened((kept) => {
      vi.spyOn(kept, 'names').mockReturnValue(new Promise(() => undefined));
    }).then((portal) => {
      done = true;
      return portal;
    });
    await vi.advanceTimersByTimeAsync(NAMES_WAIT_MS - 1);
    expect(done).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect((await opening).engines[0]!.started?.team).toBeNull();
  });

  it("goes in with a colleague's version too, before what is not saved is put on it", async () => {
    const { desk, store, engines } = await opened(withKim);
    await add(desk, 'for Kim');
    const pat = { id: 'seat-pat', name: 'Pat Sample' };
    store.team = [me, kim, pat];
    store.saveAs('Robin Sample', [{ id: ID(1), name: 'theirs' }]);
    store.asked = [];
    await vi.advanceTimersByTimeAsync(PAUSE_MS);
    expect(names(engines[0]!)).toEqual(['theirs', 'for Kim']);
    expect(store.asked).toEqual(['book', 'names']);
    expect(engines[0]!.teams.at(-1)).toEqual({ names: [me, kim, pat], current: true });

    // The store does not say it now: whom it named last can still be named, and nobody is gone.
    store.team = null;
    store.saveAs('Robin Sample', [{ id: ID(1), name: 'theirs again' }]);
    await desk.check();
    expect(engines[0]!.teams.at(-1)).toEqual({ names: [me, kim, pat], current: false });
  });

  it('is told to the open book when it changed here, and to an engine that starts again', async () => {
    const { desk, store, engines } = await opened();
    withKim(store);
    await desk.teamChanged();
    expect(engines[0]!.teams).toEqual([
      { names: [me], current: true },
      { names: [me, kim], current: true },
    ]);
    await vi.advanceTimersByTimeAsync(LONGEST_WAIT_MS);
    expect(store.saves).toBe(0);
    // What the store does not say changes nobody, and is no trouble of the page.
    store.team = null;
    await desk.teamChanged();
    expect(engines[0]!.teams.at(-1)).toEqual({ names: [me, kim], current: false });
    expect(desk.view.trouble).toBeNull();

    withKim(store);
    engines[0]!.dead = true;
    await desk.teamChanged();
    expect(engines).toHaveLength(2);
    expect(engines[1]!.started?.team).toEqual({ names: [me, kim], current: true });
    expect(desk.view.trouble).toBeNull();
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

describe('what an owner does with the versions', () => {
  const COPY = new TextEncoder().encode(
    JSON.stringify([{ id: ID(9), name: 'from the copy', of: null, version: 1 }]),
  );
  const owned = (): Promise<Portal> =>
    opened((kept) => {
      kept.seat = { ...kept.seat, role: 'owner' };
      kept.saveAs('Robin Sample', [{ id: ID(1), name: 'first' }]);
    });

  it.each([
    ['refuses it', new RefusedError('The private store is full.')],
    ['does not answer', new UnreachableError()],
  ])('stays on the book when the store %s, a copy or not', async (_how, refusal) => {
    const { desk, store, engines } = await owned();
    store.refusal = refusal;
    await expect(desk.bringCopy(COPY, 'copy.pbbook')).rejects.toThrow(refusal.message);
    expect(names(engines[0]!)).toEqual(['first']);
    store.refusal = null;
    await add(desk, 'second');
    await vi.advanceTimersByTimeAsync(PAUSE_MS);
    expect(saved(store)).toEqual(['first', 'second']);
    expect(desk.view).toMatchObject({ unsaved: 0, trouble: null });
  });

  it('is told of a refusal where they asked, and the bar goes on as before', async () => {
    const { desk, store } = await owned();
    store.refusal = new RefusedError('The private store is full.');
    await expect(desk.bringCopy(COPY, 'copy.pbbook')).rejects.toThrow('is full');
    expect(desk.view.trouble).toBeNull();
  });

  it('never leaves a copy open in place of the book while the store has not taken it', async () => {
    const { desk, store, engines } = await owned();
    let seen: string[] = [];
    store.meanwhile = () => {
      seen = names(engines[0]!);
    };
    await desk.bringCopy(COPY, 'copy.pbbook');
    expect(seen).toEqual(['first']);
    expect(names(engines[0]!)).toEqual(['from the copy']);
  });

  it('puts a change made while a copy is saved on top of the copy', async () => {
    const { desk, store } = await owned();
    const adding: Promise<string>[] = [];
    store.meanwhile = () => {
      adding.push(add(desk, 'meanwhile'));
    };
    await desk.bringCopy(COPY, 'copy.pbbook');
    await Promise.all(adding);
    await vi.advanceTimersByTimeAsync(PAUSE_MS);
    expect(saved(store)).toEqual(['from the copy', 'meanwhile']);
  });

  it('is told plainly when the portal stopped on the way, and finds a whole book again', async () => {
    const { desk, store, engines } = await owned();
    const stopsOnOpening = (): void => {
      const engine = engines.at(-1)!;
      engine.reopen = () => {
        engine.dead = true;
        return Promise.reject(new Error('It ran out of memory. Reload the page to go on.'));
      };
    };
    const PLAINLY =
      'The portal stopped in this tab and starts again by itself. Look at the saved versions before you do this again.';
    stopsOnOpening();
    await expect(desk.bringCopy(COPY, 'copy.pbbook')).rejects.toThrow(PLAINLY);
    expect(store.newest).toMatchObject({ version: 1 });
    expect(names(engines.at(-1)!)).toEqual(['first']);
    expect(desk.view.trouble).toBeNull();

    await add(desk, 'second');
    await vi.advanceTimersByTimeAsync(PAUSE_MS);
    stopsOnOpening();
    await expect(desk.goBack(1)).rejects.toThrow(PLAINLY);
    // The store had taken it by then, so that is what the page shows.
    expect(desk.view).toMatchObject({ book: { version: 3 }, trouble: null });
    expect(names(engines.at(-1)!)).toEqual(['first']);
  });

  it('opens a good copy also after the portal had stopped and could not start again', async () => {
    let gone = true;
    const { desk, store, engines } = await opened(
      (kept) => {
        kept.seat = { ...kept.seat, role: 'owner' };
        kept.saveAs('Robin Sample', [{ id: ID(1), name: 'first' }]);
      },
      (made) => {
        if (made > 0 && gone) throw new Error('');
        return new SmallEngine();
      },
    );
    engines[0]!.dead = true;
    await expect(desk.request(ask('GET', API))).rejects.toThrow('starts again by itself');
    await vi.advanceTimersByTimeAsync(0);
    expect(desk.view.trouble).toEqual({
      kind: 'stopped',
      message: 'Try again, or reload the page.',
    });
    gone = false;
    await desk.bringCopy(COPY, 'copy.pbbook');
    expect(saved(store)).toEqual(['from the copy']);
    expect(desk.view.trouble).toBeNull();
  });

  it('keeps the changes that no longer applied on the page until they are read', async () => {
    const { desk, store } = await owned();
    await desk.request(ask('PATCH', `${API}/${ID(1)}`, { name: 'mine' }, { 'if-match': '1' }));
    store.saveAs('Robin Sample', [{ id: ID(1), name: 'theirs', version: 2 }]);
    await desk.goBack(1);
    expect(desk.view.news).toMatchObject({ lost: [{ what: 'Valuations (mine)' }] });
  });

  it('sees what someone saved in the moment they went back', async () => {
    const { desk, store, engines } = await owned();
    const restore = store.restore.bind(store);
    store.restore = (version, base) => {
      store.saveAs('Robin Sample', [{ id: ID(1), name: 'theirs' }]);
      return restore(version, base);
    };
    await expect(desk.goBack(1)).rejects.toThrow('Someone saved a moment ago');
    expect(names(engines[0]!)).toEqual(['theirs']);
    expect(desk.view).toMatchObject({ book: { version: 2 }, trouble: null });
  });
});

describe('the words for a change', () => {
  it('has them for every route of the contract that writes', () => {
    const unnamed = ROUTES.filter((route) => route.method !== 'GET')
      .filter((route) => subjectOf(route.path) === OTHER_SUBJECT)
      .map((route) => `${route.method} ${route.path}`);
    expect(unnamed).toEqual([]);
    expect(subjectOf('/api/v1/book/files/1/commands?x=1')).toBe('Files and records');
    // A note is a note, whichever record it was written on.
    for (const record of ['sponsors/1', 'opportunities/1', 'investments/1'])
      expect(subjectOf(`/api/v1/${record}/interactions`), record).toBe('Calls, meetings and notes');
    expect(subjectOf('/api/v1/interactions/1')).toBe('Calls, meetings and notes');
    expect(subjectOf('/api/v1/next-steps/1/commands')).toBe('Next steps');
    expect(subjectOf('/api/v1/schedule-entries/1/commands')).toBe('Team schedule');
    expect(noteOf(['Pipeline', 'Valuations', 'Pipeline'])).toBe('Pipeline (2), Valuations');
  });

  it('say which record, as far as the answer names it', () => {
    const named = (answer: unknown): string => subjectWithRecord('Valuations', answer);
    expect(
      named({
        id: ID(1),
        companyName: 'Trial Cedar Holdings',
        vehicleName: 'Sample Beach Co-Invest I',
        periodEnd: '2025-06-30',
      }),
    ).toBe('Valuations (Trial Cedar Holdings, Sample Beach Co-Invest I, Jun 30, 2025)');
    expect(named({ client: { id: ID(2), name: 'Example Client' }, periodEnd: '2025-06-30' })).toBe(
      'Valuations (Example Client, Jun 30, 2025)',
    );
    // What stands beside a deal answers with all of it, and names the deal.
    expect(
      subjectWithRecord('Pipeline', { opportunityId: ID(3), dealName: 'Project Sample' }),
    ).toBe('Pipeline (Project Sample)');
    expect(named({ results: [{ id: ID(1) }], name: null })).toBe('Valuations');
    expect(named(undefined)).toBe('Valuations');
  });

  it('say what a form changed, figure by figure as the pages show them', () => {
    const change = (field: string, before: string | null, after: string | null): BookChange => ({
      label: field.toUpperCase(),
      field,
      before,
      after,
    });
    const said = (currency: string | null, ...changes: BookChange[]): string =>
      changesOf({ kind: 'holding', values: { currency }, changes });
    const cost = change('cost', '100.25', '1101.5');
    expect(said('USD', cost)).toBe('COST from $100.25 to $1,101.50');
    expect(said('EUR', cost)).toBe('COST from EUR 100.25 to EUR 1,101.50');
    expect(said(null, cost)).toBe('COST from 100.25 to 1,101.50');
    const date = change('exitDate', null, '2026-09-30');
    expect(said('USD', date, change('sector', 'sector.software', null))).toBe(
      'EXITDATE from no value to Sep 30, 2026 and SECTOR from Software to no value',
    );
    expect(said('USD', cost, cost, cost, cost, cost, cost)).toMatch(/\$1,101\.50 and 2 more$/);
  });
});
