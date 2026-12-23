import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { PAGE_FILTERS } from '@pb/contracts';
import type { KeptView } from '@pb/contracts';
import { clearCredential, setCredential } from '../app/session.js';
import { useFirstView } from '../lib/kept-views.js';
import { useBookWrite } from '../pages/book/api.js';
import { mockApi, ok, problemFixture } from '../test/api-mock.js';
import type { MockResponse } from '../test/api-mock.js';
import { sentRequests } from '../test/fixtures-valuations.js';
import { renderWithQuery } from '../test/render.js';
import { searchNow, setPlace, setSearch } from '../test/router-mock.js';
import { ListBar } from './ListBar.js';

vi.mock('@tanstack/react-router', async () =>
  (await import('../test/router-mock.js')).routerMockWithSearch(),
);

const id = (n: number): string => `00000000-0000-4000-8000-00000000f${String(n).padStart(3, '0')}`;
const view = (n: number, over: Partial<KeptView> = {}): KeptView => ({
  id: id(n),
  page: '/portfolio',
  name: `View ${n}`,
  filters: { status: 'all' },
  leftOut: 0,
  shared: false,
  keptBy: null,
  first: false,
  ...over,
});
const OWN = view(1, { name: 'Ever held', filters: { status: 'all' } });
const SHARED = view(2, {
  name: 'Entered in 2021',
  filters: { vintage: '2021', sort: '-nav' },
  shared: true,
  keptBy: 'Avery Example',
});

let items: KeptView[];
/** What the next change is answered with. */
let answer: () => MockResponse;
beforeEach(() => {
  setCredential('deal.one');
  items = [];
  answer = () => ok({ items });
  setPlace({ pathname: '/portfolio' });
  mockApi({
    '/api/v1/views': (_url, method) => (method === 'GET' ? ok({ items }) : answer()),
    [`/api/v1/views/${id(1)}`]: () => answer(),
    [`/api/v1/views/${id(2)}`]: () => answer(),
  });
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  clearCredential();
});

function Page() {
  useFirstView();
  // Something is added to the book, as a form on the page does it.
  const { mutate } = useBookWrite(() => Promise.resolve('added'));
  return (
    <ListBar views="/portfolio" file={null} busy={false}>
      <button onClick={() => mutate(undefined)}>Add to the book</button>
    </ListBar>
  );
}
const open = async (): Promise<void> => {
  renderWithQuery(<Page />);
  await waitFor(() => expect(sentRequests().length).toBeGreaterThan(0));
  await new Promise((done) => setTimeout(done, 20));
};
const row = (): HTMLElement => screen.getByRole('navigation', { name: 'Views of this list' });
const links = (): [string, string | null, boolean][] =>
  within(row())
    .getAllByRole('link')
    .map((a) => [a.textContent, a.getAttribute('href'), a.getAttribute('aria-current') === 'page']);
const changes = () => sentRequests().filter(([, method]) => method !== 'GET');

describe('the views kept of a page', () => {
  it('stand nowhere until one is kept, and one is offered once the address says something', async () => {
    const user = userEvent.setup();
    await open();
    expect(screen.queryByRole('navigation')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Keep this view' })).toBeNull();
    setSearch({ status: 'all', other: 'kept out' });
    await user.click(await screen.findByRole('button', { name: 'Keep this view' }));
    const dialog = screen.getByRole('dialog', { name: 'Keep this view' });
    await user.click(within(dialog).getByRole('button', { name: 'Keep' }));
    expect(dialog).toHaveTextContent('Give the view a name.');
    expect(changes()).toEqual([]);
    await user.type(within(dialog).getByRole('textbox', { name: 'Name' }), ' Ever held ');
    items = [OWN];
    await user.click(within(dialog).getByRole('button', { name: 'Keep' }));
    await waitFor(() => expect(links()).toHaveLength(2));
    expect(changes()).toEqual([
      [
        '/api/v1/views',
        'POST',
        {
          page: '/portfolio',
          name: 'Ever held',
          filters: { status: 'all' },
          shared: false,
          first: false,
        },
      ],
    ]);
    expect(links()).toEqual([
      ['All', '/portfolio', false],
      ['Ever held', '/portfolio?status=all', true],
    ]);
    // What the address says is kept now, so nothing is offered.
    expect(screen.queryByRole('button', { name: 'Keep this view' })).toBeNull();
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it("are the reader's own, then the team's with who keeps each, and mark the one the address says", async () => {
    items = [SHARED, OWN, view(3, { page: '/sponsors', filters: {} })];
    setSearch({ vintage: 2021, sort: '-nav' });
    await open();
    expect(links()).toEqual([
      ['All', '/portfolio', false],
      ['Ever held', '/portfolio?status=all', false],
      ['Entered in 2021 by Avery Example', '/portfolio?vintage=2021&sort=-nav', true],
    ]);
    setSearch({});
    await waitFor(() => expect(links()[0]?.[2]).toBe(true));
    expect(links().filter(([, , isOpen]) => isOpen)).toHaveLength(1);
  });

  it('stay over the list when something is added to the book, and are asked for again', async () => {
    const user = userEvent.setup();
    items = [OWN];
    await open();
    expect(links().map(([name]) => name)).toEqual(['All', 'Ever held']);
    items = [OWN, SHARED];
    await user.click(screen.getByRole('button', { name: 'Add to the book' }));
    expect(links().map(([name]) => name)).toContain('Ever held');
    await waitFor(() => expect(links()).toHaveLength(3));
  });

  it('fold away what is more than a row, and never the open one', async () => {
    const user = userEvent.setup();
    items = Array.from({ length: 11 }, (_, n) => view(n + 1, { filters: { q: `word${n + 1}` } }));
    setSearch({ q: 'word10' });
    await open();
    expect(links().map(([name]) => name)).toEqual([
      'All',
      ...[1, 2, 3, 4, 5, 6, 7, 8, 10].map((n) => `View ${n}`),
    ]);
    await user.click(screen.getByRole('button', { name: '2 more' }));
    expect(links()).toHaveLength(12);
  });

  it('open the first of them when a person comes to the page, and leave them alone after that', async () => {
    items = [{ ...SHARED, first: true }, OWN];
    await open();
    await waitFor(() => expect(searchNow()).toEqual({ vintage: 2021, sort: '-nav' }));
    // The whole list says so in its address, so going back to it does not open the first view.
    expect(links()[0]).toEqual(['All', '/portfolio?view=all', false]);
    // Someone who takes the filters away stays with the whole list.
    setSearch({});
    await new Promise((done) => setTimeout(done, 20));
    expect(searchNow()).toEqual({});
    // Coming to it again opens it again, unless the address asks for something.
    setPlace({ pathname: '/sponsors' });
    setPlace({ pathname: '/portfolio', search: { view: 'all' } });
    await new Promise((done) => setTimeout(done, 20));
    expect(searchNow()).toEqual({ view: 'all' });
    setPlace({ pathname: '/sponsors' });
    await new Promise((done) => setTimeout(done, 20));
    setPlace({ pathname: '/portfolio', search: { status: 'all' } });
    await new Promise((done) => setTimeout(done, 20));
    expect(searchNow()).toEqual({ status: 'all' });
    setPlace({ pathname: '/sponsors', search: {} });
    await new Promise((done) => setTimeout(done, 20));
    setPlace({ pathname: '/portfolio' });
    await waitFor(() => expect(searchNow()).toEqual({ vintage: 2021, sort: '-nav' }));
  });

  it('say that a filter was left out of the open one, and never which', async () => {
    items = [{ ...SHARED, filters: {}, leftOut: 1 }];
    await open();
    expect(links()).toEqual([
      ['All', '/portfolio', true],
      ['Entered in 2021 by Avery Example', `/portfolio?view=${id(2)}`, false],
    ]);
    setSearch({ view: id(2) });
    expect(
      await screen.findByText(
        'One filter of this view names a record you may not see, so the list is shown without it.',
      ),
    ).toBeInTheDocument();
    expect(links().map(([, , isOpen]) => isOpen)).toEqual([false, true]);
  });
});

describe('changing a view', () => {
  const change = async (user: ReturnType<typeof userEvent.setup>): Promise<HTMLElement> => {
    await user.click(await screen.findByRole('button', { name: 'Change this view' }));
    return screen.getByRole('dialog');
  };

  it('renames, shares or puts first the view a person keeps, and removes it', async () => {
    const user = userEvent.setup();
    items = [OWN];
    setSearch({ status: 'all' });
    await open();
    const dialog = await change(user);
    const name = within(dialog).getByRole('textbox', { name: 'Name' });
    expect(name).toHaveValue('Ever held');
    await user.clear(name);
    await user.type(name, 'Held and sold');
    await user.click(within(dialog).getByRole('checkbox', { name: 'Share it with the team' }));
    expect(dialog).toHaveTextContent('Everyone sees its name and what it filters by');
    await user.click(
      within(dialog).getByRole('checkbox', { name: 'Show it first when I open this page' }),
    );
    items = [{ ...OWN, name: 'Held and sold', shared: true, first: true }];
    await user.click(within(dialog).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(links()[1]?.[0]).toBe('Held and sold'));
    const again = await change(user);
    items = [];
    await user.click(within(again).getByRole('button', { name: 'Remove for everyone' }));
    await waitFor(() => expect(screen.queryByRole('navigation')).toBeNull());
    expect(changes()).toEqual([
      [`/api/v1/views/${id(1)}`, 'PATCH', { name: 'Held and sold', shared: true, first: true }],
      [`/api/v1/views/${id(1)}`, 'DELETE', undefined],
    ]);
  });

  it('leaves of a view someone else shares only whether it comes first', async () => {
    const user = userEvent.setup();
    items = [SHARED];
    setSearch({ vintage: 2021, sort: '-nav' });
    await open();
    const dialog = await change(user);
    expect(dialog).toHaveTextContent('Avery Example keeps this view for the team.');
    expect(within(dialog).queryByRole('textbox')).toBeNull();
    expect(within(dialog).getAllByRole('checkbox')).toHaveLength(1);
    expect(within(dialog).queryByRole('button', { name: /Remove/ })).toBeNull();
    await user.click(within(dialog).getByRole('checkbox'));
    await user.click(within(dialog).getByRole('button', { name: 'Save' }));
    await waitFor(() =>
      expect(changes()).toEqual([[`/api/v1/views/${id(2)}`, 'PATCH', { first: true }]]),
    );
  });

  it('puts what the address says in the place of a view of the same name', async () => {
    const user = userEvent.setup();
    items = [OWN];
    setSearch({ status: 'all', sort: '-nav' });
    await open();
    await user.click(await screen.findByRole('button', { name: 'Keep this view' }));
    const dialog = screen.getByRole('dialog');
    await user.type(within(dialog).getByRole('textbox', { name: 'Name' }), 'EVER held');
    expect(dialog).toHaveTextContent('You keep a view under this name. This one takes its place.');
    await user.click(within(dialog).getByRole('button', { name: 'Replace' }));
    await waitFor(() =>
      expect(changes()).toEqual([
        [
          `/api/v1/views/${id(1)}`,
          'PATCH',
          {
            name: 'EVER held',
            filters: { status: 'all', sort: '-nav' },
            shared: false,
            first: false,
          },
        ],
      ]),
    );
  });

  it('leaves a view that takes new filters with the team and first, unless its person says otherwise', async () => {
    const user = userEvent.setup();
    items = [{ ...OWN, shared: true, first: true }];
    setSearch({ status: 'all', sort: '-nav' });
    await open();
    await user.click(await screen.findByRole('button', { name: 'Keep this view' }));
    const dialog = screen.getByRole('dialog');
    const shared = within(dialog).getByRole('checkbox', { name: 'Share it with the team' });
    expect(shared).not.toBeChecked();
    await user.type(within(dialog).getByRole('textbox', { name: 'Name' }), 'Ever held');
    expect(shared).toBeChecked();
    await user.click(
      within(dialog).getByRole('checkbox', { name: 'Show it first when I open this page' }),
    );
    await user.click(within(dialog).getByRole('button', { name: 'Replace' }));
    await waitFor(() =>
      expect(changes()).toEqual([
        [
          `/api/v1/views/${id(1)}`,
          'PATCH',
          {
            name: 'Ever held',
            filters: { status: 'all', sort: '-nav' },
            shared: true,
            first: false,
          },
        ],
      ]),
    );
  });

  it('says in the dialog why a view was not kept, and keeps what was typed', async () => {
    const user = userEvent.setup();
    setSearch({ q: 'cedar' });
    await open();
    await user.click(await screen.findByRole('button', { name: 'Keep this view' }));
    const dialog = screen.getByRole('dialog');
    await user.type(within(dialog).getByRole('textbox', { name: 'Name' }), 'Cedar');
    answer = () => ({
      status: 422,
      body: {
        ...problemFixture(403, '/api/v1/views'),
        status: 422,
        detail: 'The search of this view names a record behind a wall.',
      },
    });
    await user.click(within(dialog).getByRole('button', { name: 'Keep' }));
    expect(await within(dialog).findByRole('alert')).toHaveTextContent(
      'The search of this view names a record behind a wall.',
    );
    expect(within(dialog).getByRole('textbox', { name: 'Name' })).toHaveValue('Cedar');
  });
});

it('have their place on every page whose address narrows a list', () => {
  const src = join(import.meta.dirname, '..');
  const pages = readdirSync(src, { recursive: true, encoding: 'utf8' })
    .filter((file) => file.endsWith('.tsx') && !file.includes('.test.'))
    .map((file) => readFileSync(join(src, file), 'utf8'))
    .join('\n');
  const without = Object.keys(PAGE_FILTERS).filter(
    (page) => !pages.includes(`views="${page}"`) && !pages.includes(`page="${page}"`),
  );
  expect(without).toEqual([]);
});
