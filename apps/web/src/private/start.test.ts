import { MutationObserver, onlineManager, QueryClient, QueryObserver } from '@tanstack/react-query';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { clearCredential } from '../app/session.js';
import type { BookDesk } from './desk.js';
import { PortalStart } from './start.js';
import { API, SmallEngine } from './test-portal.js';

/** The parts of the page that were loaded, by their names. */
const loaded = vi.hoisted(() => [] as string[]);
vi.mock('./leave.js', () => {
  loaded.push('leave');
  return {};
});
vi.mock('./TeamPage.js', () => {
  loaded.push('TeamPage');
  return {};
});

const area = new URL('../', window.location.href).pathname;
const ID = 'aaaaaaaa-0000-4000-8000-000000000001';

/** The private area with what was saved last: things by name, each version made by a colleague. */
async function opened(names: string[]) {
  let version = 1;
  const book = () => ({
    version,
    base: version - 1,
    at: 1,
    by: 'Robin Sample',
    note: '',
    bytes: 1,
  });
  const things = () => names.map((name) => ({ id: ID, name, of: null, version }));
  vi.stubGlobal('fetch', (input: string) =>
    Promise.resolve(
      input === `${area}book`
        ? new Response(JSON.stringify(things()), {
            headers: { 'x-pb-book': encodeURIComponent(JSON.stringify(book())) },
          })
        : Response.json({
            seat: { id: 's', name: 'Alex Example', role: 'editor' },
            organization: 'Example Capital',
            remaining: 3_600_000,
            book: book(),
          }),
    ),
  );
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: 1 } } });
  const start = new PortalStart({
    makeEngine: () => Promise.resolve(new SmallEngine()),
    queryClient,
    history: { location: { href: '/' }, replace: () => undefined },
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
  return { desk, queryClient, colleagueSaves };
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
  it('has every part of the page, also those that are used later', async () => {
    // Later the sign-in may have ended, and the private area gives its files to nobody else.
    await opened([]);
    await vi.waitFor(() => {
      expect(loaded.sort()).toEqual(['TeamPage', 'leave']);
    });
  });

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
});
