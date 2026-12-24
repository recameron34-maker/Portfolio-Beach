import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { BookKind, BookValues, DoubleKind, DoublePair, Doubles } from '@pb/contracts';
import { setCredential } from '../../app/session.js';
import { mockBookApi } from '../../test/book-api.js';
import type { BookApi } from '../../test/book-api.js';
import { sentPosts } from '../../test/fixtures-valuations.js';
import { renderWithQuery } from '../../test/render.js';
import { navigate, setSearch } from '../../test/router-mock.js';
import { DoublesPage } from './Doubles.js';
import { alsoCalled, foundBy, parseDoublesSearch } from './doubles.js';
import { RecordListPage } from './RecordList.js';
import { RecordPanel } from './RecordPanel.js';
import { RecordsPage } from './Records.js';

/* Records that were entered twice: the list of them, two chosen by hand, and the ways there (decision 0041 D39). */

vi.mock('@tanstack/react-router', async () => ({
  ...(await import('../../test/router-mock.js')).routerMockWithSearch(),
  useParams: () => ({ kind: 'sponsor' }),
}));

let api: BookApi;
type Roles = Parameters<BookApi['signIn']>[0];
beforeEach(() => {
  setCredential('ops.one');
  api = mockBookApi();
  navigate.mockClear();
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  window.sessionStorage.clear();
});

const SPONSOR = 'Example Growth Partners';
const AGAIN = 'Example Growth Partners LLC';
const idOf = (kind: DoubleKind, name: string): string => {
  const found = api.records(kind).find(({ title }) => title === name);
  if (found === undefined) throw new Error(`no ${kind} named ${name}`);
  return found.id;
};
const add = (kind: BookKind, values: BookValues): void => {
  api.signIn(['operations']);
  api.add(kind, values);
};
function done(method: string, path: string, body?: object): DoublePair {
  const answer = api.answer(method, path, body);
  if (answer === null || answer.status >= 300)
    throw new Error(`${method} ${path}: ${JSON.stringify(answer)}`);
  return answer.body as DoublePair;
}
const pathOf = (stays: string, leaves: string): string =>
  `/api/v1/book/doubles/sponsor/${idOf('sponsor', stays)}/${idOf('sponsor', leaves)}`;
const ask = (path: string): void => {
  api.signIn(['operations']);
  const { digest } = done('GET', path);
  done('POST', `${path}/commands`, { command: 'ask', reason: 'Typed twice', digest });
};
const approve = (path: string): void => {
  api.signIn(['approver']);
  done('POST', `${path}/commands`, { command: 'approve', digest: done('GET', path).digest });
};
async function open(as: Roles = ['operations']): Promise<void> {
  api.signIn(as);
  renderWithQuery(<DoublesPage />);
  await screen.findByRole('heading', { level: 1, name: 'Entered twice' });
}
const card = (name: 'waiting' | 'likely' | 'choose' | 'joined'): HTMLElement =>
  screen.getByTestId(`doubles-${name}`);

describe('Records entered twice', () => {
  it('lists the ones whose names are alike, and leads to both', async () => {
    add('sponsor', { sponsor: AGAIN });
    await open();
    const [, line] = within(card('likely')).getAllByRole('row');
    expect(line).toHaveTextContent(
      /^Sponsor.*Example Growth Partners.*Example Growth Partners LLC/,
    );
    expect(
      within(card('likely')).getByRole('link', { name: `Look at both: ${SPONSOR} and ${AGAIN}` }),
    ).toHaveAttribute(
      'href',
      `/data/doubles/sponsor/${idOf('sponsor', SPONSOR)}/${idOf('sponsor', AGAIN)}`,
    );
    expect(screen.queryByTestId('doubles-waiting')).toBeNull();
    expect(screen.queryByTestId('doubles-joined')).toBeNull();
  });

  it('keeps that two are two from the list, and does not name them again', async () => {
    add('sponsor', { sponsor: AGAIN });
    await open();
    await userEvent.click(
      screen.getByRole('button', { name: `They are two: ${SPONSOR} and ${AGAIN}` }),
    );
    expect(
      await screen.findByText(
        `${SPONSOR} and ${AGAIN} are two: that is kept, and they are not shown as a likely pair again.`,
      ),
    ).toBeVisible();
    expect(await screen.findByTestId('no-likely')).toHaveTextContent(
      'No two records look like one',
    );
    await waitFor(() => expect(screen.getByTestId('doubles-status')).toHaveFocus());
    expect(sentPosts().map(([, body]) => body)).toContainEqual({ command: 'apart' });
  });

  it('names what waits for a decision and what was joined before', async () => {
    add('sponsor', { sponsor: AGAIN });
    ask(pathOf(SPONSOR, AGAIN));
    await open(['approver']);
    expect(within(card('waiting')).getByRole('listitem')).toHaveTextContent(
      `Operations One asked on Dec 21, 2026 to join ${AGAIN} with ${SPONSOR}: "Typed twice" Look at both`,
    );
    // What somebody asked about is no likely pair any more.
    expect(screen.getByTestId('no-likely')).toBeVisible();
    cleanup();
    approve(pathOf(SPONSOR, AGAIN));
    await open(['approver']);
    expect(screen.queryByTestId('doubles-waiting')).toBeNull();
    expect(within(card('joined')).getByRole('listitem')).toHaveTextContent(
      `${AGAIN} is now ${SPONSOR}, since Dec 21, 2026, approved by Head One. Open the two`,
    );
  });

  it('says how many there are when there are more than it lists', async () => {
    const record = (n: number) => ({
      id: `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`,
      name: `Trial Company ${String(n)}`,
      sponsor: null,
    });
    const pairs = Array.from({ length: 200 }, (_one, n) => ({
      kind: 'company' as const,
      stays: record(2 * n),
      leaves: record(2 * n + 1),
    }));
    const body: Doubles = {
      likely: pairs,
      likelyInAll: 1_250,
      waiting: [],
      joined: pairs.map((pair) => ({ ...pair, at: '2025-07-01T12:00:00Z', by: null })),
      joinedInAll: 312,
    };
    api.once(/\/book\/doubles$/, () => ({ status: 200, body }));
    await open();
    expect(card('likely')).toHaveTextContent(
      'The first 200 of 1,250 are shown. The rest follow as these are settled.',
    );
    expect(card('joined')).toHaveTextContent(
      'The last 200 of 312 are shown. The audit trail names every one.',
    );
  });

  const choose = async (label: string, name: string): Promise<void> => {
    const field = within(card('choose')).getByRole('combobox', { name: label });
    await userEvent.clear(field);
    await userEvent.type(field, name);
  };
  const look = (): Promise<void> =>
    userEvent.click(within(card('choose')).getByRole('button', { name: 'Look at both' }));

  it('takes any two chosen by their names', async () => {
    add('sponsor', { sponsor: 'Another Name Altogether' });
    await open();
    await look();
    expect(within(card('choose')).getAllByText('Choose one from the list.')).toHaveLength(2);
    await choose('One of them', SPONSOR);
    await choose('The other', SPONSOR);
    expect(within(card('choose')).getByText('Choose two different ones.')).toBeVisible();
    expect(navigate).not.toHaveBeenCalled();
    await choose('The other', 'Another Name Altogether');
    await look();
    expect(navigate).toHaveBeenCalledWith({
      to: '/data/doubles/$kind/$stays/$leaves',
      params: {
        kind: 'sponsor',
        stays: idOf('sponsor', SPONSOR),
        leaves: idOf('sponsor', 'Another Name Altogether'),
      },
    });
  });

  it('begins with the record it was opened from', async () => {
    const client = 'Sample Endowment';
    setSearch({ kind: 'client', record: idOf('client', client) });
    await open();
    await waitFor(() =>
      expect(within(card('choose')).getByRole('combobox', { name: 'One of them' })).toHaveValue(
        client,
      ),
    );
    expect(within(card('choose')).getByRole('combobox', { name: 'Kind' })).toHaveTextContent(
      'Client',
    );
    // An address that names no kind of which two can be one is read as the list.
    expect(parseDoublesSearch({ kind: 'vehicle', record: 'x' })).toEqual({});
    expect(parseDoublesSearch({ kind: 'fund' })).toEqual({ kind: 'fund' });
  });

  it('is read by an auditor without a way to say what they are', async () => {
    add('sponsor', { sponsor: AGAIN });
    await open(['auditor']);
    expect(
      within(card('likely')).getByRole('link', { name: `Look at both: ${SPONSOR} and ${AGAIN}` }),
    ).toBeVisible();
    expect(screen.queryByRole('button', { name: /^They are two/ })).toBeNull();
    cleanup();
    await open(['viewer']);
    expect(
      screen.getByText('Records are kept by operations, the deal team and approvers'),
    ).toBeVisible();
  });

  it('says so when it could not be worked out, with a way to ask again', async () => {
    api.fail(/\/book\/doubles$/, 'The list stopped');
    await open();
    expect(await screen.findByText(/The list stopped/, {}, { timeout: 4_000 })).toBeVisible();
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByTestId('no-likely')).toBeVisible();
  });
});

describe('A record another one was joined with', () => {
  it('is found by the name of the other, and says so in the list and in its panel', async () => {
    add('sponsor', { sponsor: 'Sample Bay Managers' });
    const path = pathOf(SPONSOR, 'Sample Bay Managers');
    ask(path);
    approve(path);
    api.signIn(['operations']);
    renderWithQuery(<RecordListPage />);
    const row = async (): Promise<HTMLElement | null> =>
      (await screen.findByRole('button', { name: SPONSOR })).closest('tr');
    expect(await row()).not.toHaveTextContent('Sample Bay Managers');
    await userEvent.type(screen.getByLabelText('Search by name'), 'bay');
    expect(await screen.findByText('1 sponsor matches "bay"')).toBeVisible();
    expect(await row()).toHaveTextContent(`${SPONSOR}Also called Sample Bay Managers`);
    await userEvent.click(screen.getByRole('button', { name: SPONSOR }));
    expect(await screen.findByRole('dialog', { name: SPONSOR })).toHaveTextContent(
      'Also called Sample Bay Managers',
    );
  });

  it('is told by a few of its names, and a person by addresses', () => {
    expect(alsoCalled('fund', ['Fund One'])).toBe('Also called Fund One');
    expect(alsoCalled('contact', ['ada@one.example', 'ada@two.example'])).toBe(
      'Also reached at ada@one.example and ada@two.example',
    );
    expect(alsoCalled('company', ['A', 'B', 'C', 'D', 'E', 'F'])).toBe(
      'Also called A, B, C, D and 2 more',
    );
  });

  it('names what a search found it by, and nothing where its own name says it', () => {
    const [record] = api.records('sponsor').filter(({ title }) => title === SPONSOR);
    if (record === undefined) throw new Error('the stand-in has this sponsor');
    const known = { ...record, otherNames: ['Sample Bay Managers', 'EGP'] };
    expect(foundBy(known, 'egp')).toEqual(['EGP']);
    expect(foundBy(known, ' example  BAY ')).toEqual(['Sample Bay Managers']);
    expect(foundBy(known, 'growth example')).toEqual([]);
    expect(foundBy(known, '')).toEqual([]);
    expect(foundBy(record, 'egp')).toEqual([]);
  });
});

describe('The ways there', () => {
  it('stands over the kinds of record, and says when something looks like one record twice', async () => {
    renderWithQuery(<RecordsPage />);
    expect(await screen.findByTestId('doubles-line')).toHaveTextContent(
      'The same one twice? Join two records that are one',
    );
    cleanup();
    add('sponsor', { sponsor: AGAIN });
    renderWithQuery(<RecordsPage />);
    await waitFor(() =>
      expect(screen.getByTestId('doubles-line')).toHaveTextContent(
        'Two records may be one and the same. Look at them',
      ),
    );
    cleanup();
    ask(pathOf(SPONSOR, AGAIN));
    renderWithQuery(<RecordsPage />);
    await waitFor(() =>
      expect(screen.getByTestId('doubles-line')).toHaveTextContent(
        '1 request to join two records or part them waits for a decision. Look at them',
      ),
    );
    expect(within(screen.getByTestId('doubles-line')).getByRole('link')).toHaveAttribute(
      'href',
      '/data/doubles',
    );
  });

  const panel = (kind: BookKind, name: string): void => {
    const record = api.records(kind).find(({ title }) => title === name);
    if (record === undefined) throw new Error(`no ${kind} named ${name}`);
    renderWithQuery(
      <RecordPanel
        kind={kind}
        record={record}
        onSaid={() => undefined}
        onClosed={() => undefined}
      />,
    );
  };

  it('stands on the panel of a record of which there can be two, and of no other', async () => {
    panel('sponsor', SPONSOR);
    expect(await screen.findByRole('link', { name: 'Entered twice?' })).toHaveAttribute(
      'href',
      `/data/doubles?kind=sponsor&record=${idOf('sponsor', SPONSOR)}`,
    );
    cleanup();
    const [vehicle] = api.records('vehicle');
    panel('vehicle', vehicle?.title ?? '');
    await screen.findByRole('button', { name: 'Save changes' });
    expect(screen.queryByRole('link', { name: 'Entered twice?' })).toBeNull();
  });
});
