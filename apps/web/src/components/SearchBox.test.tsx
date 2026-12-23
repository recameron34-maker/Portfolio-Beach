import { afterEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import { cleanup, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { SearchAnswer } from '@pb/contracts';
import { mockApi, ok } from '../test/api-mock.js';
import { FocusManagerHost } from '../test/focus-manager.js';
import { renderWithQuery } from '../test/render.js';
import { SearchBox } from './SearchBox.js';

vi.mock('@tanstack/react-router', async () =>
  (await import('../test/router-mock.js')).routerMockWithSearch(),
);

const SEARCH = '/api/v1/search';
const id = (n: number): string => `00000000-0000-4000-8000-00000000000${n}`;
const FOUND: SearchAnswer = {
  q: 'trial',
  groups: [
    {
      kind: 'vehicle',
      total: 1,
      items: [
        {
          id: id(1),
          name: 'Trial Beach Co-Invest I',
          vehicleType: 'vehicle_type.co_invest',
          vintage: 2021,
        },
      ],
    },
    {
      kind: 'document',
      total: 23,
      items: [
        { id: id(2), title: 'Q2 letter', fileName: 'letter.pdf', foundIn: 'text', page: 3 },
        { id: id(3), title: 'Trial notice', fileName: 'notice.pdf', foundIn: 'name', page: null },
      ],
    },
  ],
};

// jsdom draws nothing, so it has nowhere to scroll to, and takes every field for one out of sight:
// a dialog, which gives the focus to the first field in sight, would find none.
Element.prototype.scrollIntoView = () => undefined;
Object.defineProperty(HTMLElement.prototype, 'offsetParent', {
  configurable: true,
  get(this: HTMLElement) {
    return this.parentElement;
  },
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const show = (narrow = false): void => {
  renderWithQuery(
    <FocusManagerHost>
      <input aria-label="A field of the page" />
      <SearchBox roles={['operations']} narrow={narrow} />
    </FocusManagerHost>,
  );
};

describe('the search of the shell', () => {
  it('opens with "/", with Ctrl K and from its button, and not while something is typed', async () => {
    mockApi({ [SEARCH]: ok(FOUND) });
    show();
    const user = userEvent.setup();
    await user.click(screen.getByLabelText('A field of the page'));
    await user.keyboard('/');
    expect(screen.getByLabelText<HTMLInputElement>('A field of the page').value).toBe('/');
    expect(screen.queryByRole('dialog')).toBeNull();

    await user.keyboard('{Control>}k{/Control}');
    const first = await screen.findByRole('combobox', { name: 'Search' });
    await waitFor(() => expect(first).toHaveFocus());
    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());

    (document.activeElement as HTMLElement | null)?.blur();
    await user.keyboard('/');
    const box = await screen.findByRole<HTMLInputElement>('combobox', { name: 'Search' });
    await waitFor(() => expect(box).toHaveFocus());
    // The key that opened it is not typed into it.
    expect(box.value).toBe('');
    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());

    await user.click(screen.getByRole('button', { name: 'Search' }));
    expect(await screen.findByRole('dialog', { name: 'Search' })).toBeTruthy();
  });

  it('sets no hidden stop for the Tab key before it is opened, and gives the focus back', async () => {
    mockApi({ [SEARCH]: ok(FOUND) });
    show();
    expect(document.querySelectorAll('[data-tabster-dummy]')).toHaveLength(0);
    const user = userEvent.setup();
    const button = screen.getByRole('button', { name: 'Search' });
    await user.click(button);
    await screen.findByRole('combobox', { name: 'Search' });
    await user.click(screen.getByRole('button', { name: 'Close the search' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(button).toHaveFocus();
  });

  it('shows what was found by type, and the arrow keys and Enter open one', async () => {
    mockApi({ [SEARCH]: ok(FOUND) });
    show();
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'Search' }));
    const box = await screen.findByRole('combobox', { name: 'Search' });
    await user.type(box, 'trial');
    const list = await screen.findByRole('listbox', { name: 'Results' });
    expect(screen.getByRole('status').textContent).toBe('24 results');
    const vehicles = within(list).getByRole('group', { name: 'vehicle' });
    expect(within(vehicles).getByRole('option').getAttribute('href')).toBe(
      `/portfolio/vehicles/${id(1)}`,
    );
    const documents = within(list).getByRole('group', { name: 'documents' });
    const lines = within(documents).getAllByRole('option');
    expect(lines.map((line) => line.textContent)).toEqual([
      'Q2 letterletter.pdf, In its text, page 3',
      'Trial noticenotice.pdf',
      'All 23 documents',
    ]);
    expect(lines[2]?.getAttribute('href')).toBe('/documents?q=trial');

    // The first line is the one Enter opens; the keys go round.
    const active = (): string | null | undefined =>
      document.getElementById(box.getAttribute('aria-activedescendant') ?? '')?.textContent;
    expect(active()).toContain('Trial Beach');
    await user.keyboard('{ArrowUp}');
    expect(active()).toBe('All 23 documents');
    await user.keyboard('{ArrowDown}{ArrowDown}');
    expect(active()).toContain('Q2 letter');
    const opened = vi.fn((event: Event) => event.preventDefault());
    lines[0]?.addEventListener('click', opened);
    await user.keyboard('{Enter}');
    expect(opened).toHaveBeenCalledOnce();
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });

  it('opens nothing of the words before while those that stand there are being looked for', async () => {
    const second = {
      id: id(9),
      name: 'Trial Beach Co-Invest II',
      vehicleType: 'vehicle_type.co_invest',
      vintage: 2024,
    };
    const LATER = { q: 'trial ii', groups: [{ kind: 'vehicle', total: 1, items: [second] }] };
    mockApi({ [SEARCH]: (url) => ok(url.searchParams.get('q') === 'trial' ? FOUND : LATER) });
    let answer = (): void => undefined;
    const portal = vi.mocked(globalThis.fetch);
    const answered = portal.getMockImplementation();
    portal.mockImplementation(async (input, init) => {
      if (typeof input === 'string' && input.endsWith('ii'))
        await new Promise<void>((done) => (answer = done));
      return answered?.(input, init) ?? Response.error();
    });
    show();
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'Search' }));
    const box = await screen.findByRole('combobox', { name: 'Search' });
    await user.type(box, 'trial');
    await screen.findByRole('listbox', { name: 'Results' });
    const opened: string[] = [];
    const onClick = (event: Event): void => {
      const link = (event.target as HTMLElement).closest('a');
      if (link !== null) opened.push(link.textContent ?? '');
      event.preventDefault();
    };
    document.addEventListener('click', onClick);
    onTestFinished(() => document.removeEventListener('click', onClick));

    await user.type(box, ' ii{Enter}');
    expect(screen.getByRole('status').textContent).toBe('Searching');
    await new Promise((done) => setTimeout(done, 300));
    await user.keyboard('{Enter}');
    expect(opened).toEqual([]);
    expect(screen.getByRole('dialog', { name: 'Search' })).toBeTruthy();

    answer();
    await waitFor(() => expect(screen.getByRole('status').textContent).toBe('1 result'));
    await user.keyboard('{Enter}');
    expect(opened).toEqual([expect.stringContaining('Trial Beach Co-Invest II')]);
  });

  it('asks once typing stops, from the second character on, and says when nothing is there', async () => {
    mockApi({ [SEARCH]: ok({ q: 'zz', groups: [] }) });
    show();
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'Search' }));
    const box = await screen.findByRole('combobox', { name: 'Search' });
    await user.type(box, 'z');
    await new Promise((done) => setTimeout(done, 300));
    expect(globalThis.fetch).not.toHaveBeenCalled();
    await user.type(box, 'z');
    await waitFor(() =>
      expect(screen.getByRole('status').textContent).toBe('Nothing starts with "zz"'),
    );
    expect(vi.mocked(globalThis.fetch).mock.calls.map(([input]) => input)).toEqual([
      `${SEARCH}?q=zz`,
    ]);
    expect(screen.queryByRole('listbox')).toBeNull();
  });

  it('says that it could not search, and asks again', async () => {
    let calls = 0;
    mockApi({
      [SEARCH]: () => {
        calls += 1;
        return calls === 1 ? { status: 500, body: {} } : ok(FOUND);
      },
    });
    show(true);
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'Search' }));
    await user.type(await screen.findByRole('combobox', { name: 'Search' }), 'trial');
    await user.click(await screen.findByRole('button', { name: 'Search again' }));
    expect(await screen.findByRole('listbox', { name: 'Results' })).toBeTruthy();
  });
});
