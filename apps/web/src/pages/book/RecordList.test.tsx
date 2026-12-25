import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { Principal } from '@pb/contracts';
import { setCredential } from '../../app/session.js';
import { mockBookApi } from '../../test/book-api.js';
import type { BookApi } from '../../test/book-api.js';
import { sentRequests } from '../../test/fixtures-valuations.js';
import { renderWithQuery } from '../../test/render.js';
import { RecordListPage } from './RecordList.js';

const at = vi.hoisted(() => ({ kind: 'holding' }));
vi.mock('@tanstack/react-router', async () => ({
  ...(await import('../../test/router-mock.js')).routerMock(),
  useParams: () => ({ kind: at.kind }),
}));

/** A list that fails is asked for once more, after a moment. */
const SLOW = { timeout: 4_000 };
/** The list under a name is labelled with it as well. */
const INPUT = { selector: 'input' };

function show(
  kind: string,
  { roles = ['operations'], empty = false }: { roles?: Principal['roles']; empty?: boolean } = {},
): BookApi {
  at.kind = kind;
  const api = mockBookApi({ roles, empty });
  renderWithQuery(<RecordListPage />);
  return api;
}
const lists = (): string[] =>
  sentRequests()
    .map(([url]) => url)
    .filter((url) => url.includes('/book/records/') && url.includes('limit=100'));
const names = (): (string | null)[] =>
  [...document.querySelectorAll('tbody .pb-book-row-name')].map((name) => name.textContent);
const status = (): HTMLElement => screen.getByTestId('record-status');

beforeEach(() => setCredential('ops.one'));
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  window.sessionStorage.clear();
});

describe('the records of one kind', () => {
  it('lists each with the figures it is told by, where it came from and when', async () => {
    const api = show('holding');
    const table = await screen.findByRole('table', { name: 'Holdings' });
    const [first] = [...api.records('holding')].sort((a, b) => a.title.localeCompare(b.title));
    if (first === undefined) throw new Error('there are holdings on record');
    expect(names()).toEqual(
      [...api.records('holding')].map((one) => one.title).sort((a, b) => a.localeCompare(b)),
    );
    const heads = within(table)
      .getAllByRole('columnheader')
      .map((head) => head.textContent);
    expect(heads[0]).toBe('Holding');
    expect(heads).toContain('As of');
    expect(heads).toContain('Cost');
    expect(heads.slice(-2)).toEqual(['Came from', 'Last changed']);
    const row = screen.getByRole('button', { name: first.title }).closest('tr');
    expect(row).toHaveTextContent('Jun 30, 2026');
    expect(row).toHaveTextContent('$4,500,000');
    expect(row).toHaveTextContent('holdings-q2.xlsx, row 5 of Holdings');
    expect(screen.getByText('3 holdings')).toBeInTheDocument();
  });

  it('opens one to change it, and says what became of it', async () => {
    const api = show('vehicle');
    const [vehicle] = api.records('vehicle');
    await userEvent.click(await screen.findByRole('button', { name: vehicle?.title ?? '' }));
    const dialog = await screen.findByRole('dialog', { name: vehicle?.title ?? '' });
    await userEvent.type(within(dialog).getByLabelText('Vintage'), '2024');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save changes' }));
    await waitFor(() => expect(status()).toHaveTextContent('Vintage from no value to 2024.'));
    await waitFor(() =>
      expect(
        screen.getByRole('button', { name: vehicle?.title ?? '' }).closest('tr'),
      ).toHaveTextContent('2024'),
    );
    expect(screen.getByRole('button', { name: vehicle?.title ?? '' })).toHaveFocus();
  });

  it('adds one, and lists it', async () => {
    show('client');
    await userEvent.click(await screen.findByRole('button', { name: 'Add client' }));
    await userEvent.type(await screen.findByLabelText(/^Name/, INPUT), 'Trial Foundation');
    const dialog = screen.getByRole('dialog', { name: 'Add client' });
    await userEvent.click(within(dialog).getByRole('button', { name: 'Add client' }));
    await waitFor(() => expect(status()).toHaveTextContent('Client added: Trial Foundation.'));
    expect(await screen.findByRole('button', { name: 'Trial Foundation' })).toBeInTheDocument();
    expect(screen.getByText('3 clients')).toBeInTheDocument();
  });

  it('shows a role that only reads them what one holds, with no way to change it', async () => {
    const api = show('holding', { roles: ['auditor'] });
    const [holding] = api.records('holding');
    await userEvent.click(await screen.findByRole('button', { name: holding?.title ?? '' }));
    const dialog = await screen.findByRole('dialog', { name: holding?.title ?? '' });
    expect(dialog).toHaveTextContent('Vehicle');
    expect(dialog).toHaveTextContent(holding?.values.vehicle ?? 'a vehicle');
    // What is not on record is a gap in the list of what it holds, and is said to be one.
    expect(
      within(dialog).getByRole('rowheader', { name: 'Exit date' }).parentElement,
    ).toHaveTextContent('-');
    expect(within(dialog).queryByRole('textbox')).toBeNull();
    expect(screen.queryByRole('button', { name: /^Add|^Save/ })).toBeNull();
  });

  it('offers a base case to the deal team, and lets operations read what is on record', async () => {
    const values = { company: 'Trial Cedar Holdings', vehicle: 'Sample Beach Co-Invest I' };
    const kase = {
      caseDate: '2022-05-31',
      plannedExit: '2027-05-31',
      exitMultiple: '12.5',
      moic: '2.4',
      irr: '0.19',
      currency: 'USD',
    };
    const [title, told] = [
      'Trial Cedar Holdings in Sample Beach Co-Invest I, May 31, 2022',
      '19.0%',
    ];
    show('base_case', { roles: ['operations'] }).add('base_case', { ...values, ...kase });
    await userEvent.click(await screen.findByRole('button', { name: title }));
    expect(screen.getByRole('button', { name: title }).closest('tr')).toHaveTextContent(told);
    const dialog = await screen.findByRole('dialog', { name: title });
    expect(within(dialog).queryByRole('textbox')).toBeNull();
    expect(screen.queryByRole('button', { name: /^Add|^Save/ })).toBeNull();
    cleanup();
    show('base_case', { roles: ['deal_team'] });
    expect(await screen.findByRole('button', { name: 'Add base case' })).toBeInTheDocument();
  });
});

describe('a search', () => {
  it('asks for the names that hold every word, once the typing stops, and says how many', async () => {
    show('company');
    await screen.findByRole('table', { name: 'Companies' });
    await userEvent.type(screen.getByLabelText('Search by name'), 'harbor');
    await waitFor(() => expect(lists()).toHaveLength(2));
    expect(lists()[1]).toContain('q=harbor');
    await waitFor(() => expect(screen.getByText('1 company matches "harbor"')).toBeInTheDocument());
    expect(names()).toHaveLength(1);
  });

  it('says when nothing matches, and goes back to all of them', async () => {
    show('company');
    await screen.findByRole('table', { name: 'Companies' });
    await userEvent.type(screen.getByLabelText('Search by name'), 'nowhere');
    expect(await screen.findByText('No company matches "nowhere"')).toBeInTheDocument();
    await userEvent.clear(screen.getByLabelText('Search by name'));
    // At once, and with nothing asked again: the whole list is still here.
    expect(names()).toHaveLength(3);
    expect(screen.getByText('3 companies')).toBeInTheDocument();
  });
});

describe('a long list', () => {
  it('shows a hundred, says so, and more when asked, going to the first of them', async () => {
    at.kind = 'client';
    const api = mockBookApi({ empty: true });
    for (let n = 1; n <= 130; n += 1)
      api.add('client', { client: `Trial Client ${String(n).padStart(3, '0')}` });
    renderWithQuery(<RecordListPage />);
    await waitFor(() => expect(names()).toHaveLength(100));
    expect(screen.getByText('The first 100 clients, by name')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Show more' }));
    await waitFor(() => expect(names()).toHaveLength(130));
    expect(screen.getByText('130 clients')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Show more' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Trial Client 101' })).toHaveFocus();
  });

  it('leaves the person where they went while the rest was on its way', async () => {
    at.kind = 'client';
    const api = mockBookApi({ empty: true });
    for (let n = 1; n <= 130; n += 1)
      api.add('client', { client: `Trial Client ${String(n).padStart(3, '0')}` });
    renderWithQuery(<RecordListPage />);
    await waitFor(() => expect(names()).toHaveLength(100));
    const arrive = api.hold(/cursor=/);
    await userEvent.click(screen.getByRole('button', { name: 'Show more' }));
    await userEvent.click(screen.getByRole('button', { name: 'Trial Client 002' }));
    const dialog = await screen.findByRole('dialog', { name: 'Trial Client 002' });
    const field = within(dialog).getByLabelText(/^Name/, INPUT);
    await userEvent.click(field);
    await act(arrive);
    await waitFor(() => expect(names()).toHaveLength(130));
    expect(field).toHaveFocus();
  });

  it('goes from record to record with the arrow keys, and gives Tab one of them to stop at', async () => {
    show('company');
    const table = await screen.findByRole('table', { name: 'Companies' });
    const all = within(table).getAllByRole('button');
    expect(all).toHaveLength(3);
    act(() => all[0]?.focus());
    await userEvent.keyboard('{ArrowDown}');
    expect(all[1]).toHaveFocus();
    expect(all.filter((name) => name.tabIndex === 0)).toEqual([all[1]]);
  });

  it('keeps what it shows when the rest cannot be loaded, and can be asked again', async () => {
    at.kind = 'client';
    const api = mockBookApi({ empty: true });
    for (let n = 1; n <= 130; n += 1)
      api.add('client', { client: `Trial Client ${String(n).padStart(3, '0')}` });
    renderWithQuery(<RecordListPage />);
    await waitFor(() => expect(names()).toHaveLength(100));
    api.fail(/cursor=/, 'The list stopped');
    await userEvent.click(screen.getByRole('button', { name: 'Show more' }));
    expect(
      await screen.findByText('The rest of the list could not load: The list stopped', {}, SLOW),
    ).toBeInTheDocument();
    expect(names()).toHaveLength(100);
    await userEvent.click(screen.getByRole('button', { name: 'Show more' }));
    await waitFor(() => expect(names()).toHaveLength(130));
  });
});

describe('a list with nothing in it', () => {
  it('says so, and leads to the form and to Add files', async () => {
    show('notice');
    expect(await screen.findByText(/No capital notices on record yet/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Add capital notice' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Add files' })).toHaveAttribute('href', '/data/add');
    expect(screen.queryByLabelText('Search by name')).toBeNull();
  });

  it('offers a role that only reads the records neither', async () => {
    show('notice', { roles: ['auditor'] });
    expect(await screen.findByText(/No capital notices on record yet/)).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Add files' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Add capital notice' })).toBeNull();
  });
});

describe('what the page cannot show', () => {
  it('says when a list could not be loaded', async () => {
    at.kind = 'client';
    mockBookApi().fail(/\/book\/records\/client\?/, 'The list stopped');
    renderWithQuery(<RecordListPage />);
    expect(
      await screen.findByText('Clients could not load: The list stopped', {}, SLOW),
    ).toBeInTheDocument();
    expect(screen.queryByText(/on record yet/)).toBeNull();
  });

  it('leads back to all of them from an address that names no kind', async () => {
    show('spaceship');
    expect(await screen.findByText(/There is no such kind of record/)).toBeInTheDocument();
    const links = screen.getAllByRole('link').map((link) => link.getAttribute('href'));
    expect(links).toContain('/data/records');
    expect(lists()).toEqual([]);
  });

  it('tells a role that does not read them who does', async () => {
    show('holding', { roles: ['investor_relations'] });
    expect(await screen.findByText(/Records are kept by operations/)).toBeInTheDocument();
    expect(lists()).toEqual([]);
  });

  it('asks for no restricted name for a role that does not read them, and says who does', async () => {
    show('restricted_name', { roles: ['operations', 'deal_team'] });
    expect(
      await screen.findByText(/Approvers and auditors read the restricted names/),
    ).toBeInTheDocument();
    expect(lists()).toEqual([]);
  });

  it('lets an approver open the restricted names and add one', async () => {
    show('restricted_name', { roles: ['approver'] });
    expect(await screen.findByText(/No restricted names on record yet/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Add restricted name' })).toBeInTheDocument();
    expect(lists()).toHaveLength(1);
  });
});
