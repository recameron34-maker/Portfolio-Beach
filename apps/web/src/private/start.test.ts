import { MutationObserver, onlineManager, QueryClient, QueryObserver } from '@tanstack/react-query';
import { act, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { clearCredential } from '../app/session.js';
import { useActionLog } from '../lib/workflow.js';
import type { BookDesk } from './desk.js';
import { PortalStart } from './start.js';
import { API, SmallEngine } from './test-portal.js';

const area = new URL('../', window.location.href).pathname;
const ID = 'aaaaaaaa-0000-4000-8000-000000000001';

/** The private area with what was saved last: things by name, each version made by a colleague. */
async function opened(names: string[]) {
  let version = 1;
  const things = () => JSON.stringify(names.map((name) => ({ id: ID, name, of: null, version })));
  const book = () => ({
    version,
    base: version - 1,
    at: 1,
    by: 'Robin Sample',
    note: '',
    bytes: things().length,
  });
  /** Takes a save made from the newest version, and answers any other with that version. */
  const save = (base: number): Response => {
    const takes = base === version;
    if (takes) version += 1;
    return Response.json(
      { saved: takes ? book() : null, newest: book() },
      { status: takes ? 200 : 409 },
    );
  };
  vi.stubGlobal('fetch', (input: string, init?: RequestInit) =>
    Promise.resolve(
      input !== `${area}book`
        ? Response.json({
            seat: { id: 's', name: 'Alex Example', role: 'editor' },
            organization: 'Example Capital',
            remaining: 3_600_000,
            book: book(),
          })
        : init?.method === 'POST'
          ? save(Number(new Headers(init.headers).get('x-pb-base')))
          : new Response(things(), {
              headers: { 'x-pb-book': encodeURIComponent(JSON.stringify(book())) },
            }),
    ),
  );
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: 1 } } });
  const history = { location: { href: '/' }, replace: vi.fn() };
  const start = new PortalStart({
    makeEngine: () => Promise.resolve(new SmallEngine()),
    queryClient,
    history,
  });
  start.begin();
  const desk = await vi.waitFor((): BookDesk => {
    if (start.view.phase !== 'open') throw new Error('not open yet');
    return start.view.desk;
  });
  const colleagueSaves = async (...now: string[]): Promise<void> => {
    names = now;
    version += 1;
    await desk.check();
  };
  return { desk, queryClient, history, colleagueSaves };
}
const ask =
  (path = API, init?: RequestInit) =>
  async (): Promise<unknown> =>
    (await window.fetch(path, init)).json();

afterEach(() => {
  onlineManager.setOnline(true);
  clearCredential();
  vi.unstubAllGlobals();
});

describe('the portal, once it is open', () => {
  it('goes on without a connection: what the page asks is answered in the tab', async () => {
    const { desk, queryClient } = await opened(['one']);
    onlineManager.setOnline(false);
    const adding = new MutationObserver(queryClient, {
      mutationFn: ask(API, { method: 'POST', body: '{"name":"two"}' }),
    });
    void adding.mutate();
    await vi.waitFor(() => {
      expect(desk.view.unsaved).toBe(1);
    });
    const read = queryClient.fetchQuery({ queryKey: ['things'], queryFn: ask() });
    expect(await read).toMatchObject({ items: [{ name: 'one' }, { name: 'two' }] });
    expect(queryClient.getDefaultOptions().queries).toMatchObject({ retry: 1 });
  });

  it('shows the newer version on the page, and nothing of the one before on any other', async () => {
    const { queryClient, colleagueSaves } = await opened(['worth 100']);
    const page = { queryKey: ['on the page'], queryFn: ask(`${API}/${ID}`) };
    const left = { queryKey: ['a page before'], queryFn: ask(`${API}/${ID}`) };
    const observer = new QueryObserver(queryClient, page);
    const leave = observer.subscribe(() => undefined);
    await queryClient.fetchQuery(left);
    await colleagueSaves('worth 120');
    await vi.waitFor(() => {
      expect(queryClient.getQueryData(page.queryKey)).toMatchObject({ name: 'worth 120' });
    });
    expect(queryClient.getQueryData(left.queryKey)).toBeUndefined();
    leave();
  });

  it('goes on with what the page shows when its record gets another id', async () => {
    const { queryClient, history, colleagueSaves } = await opened(['theirs']);
    const made = (await ask(API, { method: 'POST', body: '{"name":"mine"}' })()) as { id: string };
    const page = { queryKey: ['thing', made.id], queryFn: ask(`${API}/${made.id}`) };
    const leave = new QueryObserver(queryClient, page).subscribe(() => undefined);
    await queryClient.ensureQueryData(page);
    history.location.href = `/things/${made.id}`;
    let shown: unknown;
    history.replace.mockImplementation((href: string) => {
      shown = queryClient.getQueryData(['thing', href.slice('/things/'.length)]);
    });
    await colleagueSaves('theirs again');
    expect(history.replace).toHaveBeenCalledTimes(1);
    // Drawn from nothing, the page would lose what is typed on it.
    expect(shown).toMatchObject({ name: 'mine' });
    leave();
  });

  it.each([
    { title: 'goes on saying what was done when it was kept', path: API, method: 'POST', lost: 0 },
    {
      title: 'says no longer that something was done when it was not kept',
      path: `${API}/${ID}`,
      method: 'PUT',
      lost: 1,
    },
  ])('$title', async ({ path, method, lost }) => {
    const { desk, colleagueSaves } = await opened(['worth 100']);
    const { result: log } = renderHook(() => useActionLog());
    await ask(path, { method, body: '{"name":"worth 112"}' })();
    act(() => log.current.record('good', 'Done.'));
    await act(() => colleagueSaves('worth 125'));
    expect(desk.view.news?.lost).toHaveLength(lost);
    expect(log.current.entries).toHaveLength(1 - lost);
  });
});
