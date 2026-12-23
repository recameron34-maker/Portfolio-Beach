import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { MissingData, PooledMetrics, Principal } from '@pb/contracts';
import { setCredential } from '../../app/session.js';
import { mockBookApi } from '../../test/book-api.js';
import type { BookApi } from '../../test/book-api.js';
import {
  analyticsFixture,
  capitalNoticePageFixture,
  dataHealthFixture,
  openPooledFixture,
  pooledFixture,
  watchlistFixture,
} from '../../test/fixtures.js';
import { LACKING, missingFixture } from '../../test/fixtures-missing.js';
import { sentRequests } from '../../test/fixtures-valuations.js';
import { renderWithQuery } from '../../test/render.js';
import { HomePage } from '../Home.js';
import { PositionGaps } from './PositionGaps.js';

/*
 * What is missing, where somebody meets it first (docs/04 M1, decision 0041 D17): on Home under
 * figures that do not cover every position, and on the page of the position that lacks it.
 */

vi.mock('@tanstack/react-router', async () =>
  (await import('../../test/router-mock.js')).routerMock(),
);

const AT = '/api/v1/data/missing';
const asked = (): number => sentRequests().filter(([url]) => url.startsWith(AT)).length;
const settled = (): Promise<void> => new Promise((done) => setTimeout(done, 20));

beforeEach(() => {
  setCredential('ops.one');
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  window.sessionStorage.clear();
});

describe('Home, for a book with gaps', () => {
  async function home({
    roles = ['operations'],
    pooled = openPooledFixture(),
    missing = missingFixture(),
  }: {
    roles?: Principal['roles'];
    pooled?: PooledMetrics;
    missing?: MissingData;
  } = {}): Promise<BookApi> {
    const api = mockBookApi({
      roles,
      others: {
        '/api/v1/analytics/summary': analyticsFixture({ active: pooled }),
        '/api/v1/monitoring/watchlist': watchlistFixture(),
        '/api/v1/data-health': dataHealthFixture(),
        '/api/v1/capital-notices': capitalNoticePageFixture([]),
        [AT]: missing,
      },
    });
    renderWithQuery(<HomePage />);
    await screen.findByTestId('home-tiles');
    return api;
  }

  it('says what to add next under the figures it holds back: the first three, and where', async () => {
    await home();
    const card = await screen.findByTestId('next-to-add');
    const list = await within(card).findByRole('list', { name: 'What to add next' });
    expect(
      within(list)
        .getAllByRole('listitem')
        .map((line) => [...line.children].map((part) => part.textContent).join(' | ')),
    ).toEqual([
      'Every payment with its date3 positions | No total paid in, total received, multiple, IRR or holding period',
      'Value2 positions and 1 commitment | No value, multiple or IRR',
      'Date of the investment2 positions | No holding period, vintage not known, not counted before the first date on record',
    ]);
    expect(within(card).getByRole('link', { name: 'What is missing' })).toHaveAttribute(
      'href',
      '/data/missing',
    );
    // It stands with the figures: after them, and before whatever comes next.
    const tiles = screen.getByTestId('home-tiles');
    const attention = screen.getByTestId('home-attention');
    expect(tiles.compareDocumentPosition(card)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
    expect(card.compareDocumentPosition(attention)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
  });

  it('leaves out what is useful and not needed, and says nothing when that alone is left', async () => {
    await home({ missing: missingFixture(['value', 'base_case', 'fund_terms', 'securities']) });
    const card = await screen.findByTestId('next-to-add');
    await waitFor(() => expect(within(card).getAllByRole('listitem')).toHaveLength(1));
    expect(card).toHaveTextContent('Value');
    cleanup();
    vi.restoreAllMocks();
    await home({ missing: missingFixture(['base_case', 'fund_terms', 'securities']) });
    await waitFor(() => expect(asked()).toBe(1));
    await waitFor(() => expect(screen.queryByTestId('next-to-add')).toBeNull());
  });

  it.each([['deal_team' as const], ['approver' as const]])(
    'says it to %s as well',
    async (role) => {
      await home({ roles: [role] });
      expect(await screen.findByTestId('next-to-add')).toBeInTheDocument();
    },
  );

  it.each([['investor_relations' as const], ['auditor' as const], ['viewer' as const]])(
    'leaves a role that enters no records with the note and its link: %s',
    async (role) => {
      await home({ roles: [role] });
      expect(
        within(screen.getByTestId('coverage-note')).getByRole('link', {
          name: 'See what is missing',
        }),
      ).toHaveAttribute('href', '/data/missing');
      await settled();
      expect(screen.queryByTestId('next-to-add')).toBeNull();
      expect(asked()).toBe(0);
    },
  );

  it('says and asks nothing once the figures cover every position', async () => {
    await home({ pooled: pooledFixture() });
    await settled();
    expect(screen.queryByTestId('coverage-note')).toBeNull();
    expect(screen.queryByTestId('next-to-add')).toBeNull();
    expect(asked()).toBe(0);
  });

  it('leaves the page as it is when the answer cannot be had', async () => {
    const api = mockBookApi({
      others: {
        '/api/v1/analytics/summary': analyticsFixture({ active: openPooledFixture() }),
        '/api/v1/monitoring/watchlist': watchlistFixture(),
        '/api/v1/data-health': dataHealthFixture(),
        '/api/v1/capital-notices': capitalNoticePageFixture([]),
      },
    });
    api.fail(/data\/missing/, 'The service is down.');
    renderWithQuery(<HomePage />);
    await screen.findByTestId('coverage-note');
    await waitFor(() => expect(screen.queryByTestId('next-to-add')).toBeNull());
    expect(screen.getByTestId('home-tiles')).toBeInTheDocument();
  });
});

describe('the page of a position', () => {
  async function position(
    investmentId: string,
    {
      roles = ['operations'],
      missing = missingFixture(),
    }: {
      roles?: Principal['roles'];
      missing?: MissingData;
    } = {},
  ): Promise<BookApi> {
    const api = mockBookApi({ roles, others: { [AT]: missing } });
    renderWithQuery(<PositionGaps investmentId={investmentId} />);
    await waitFor(() => expect(asked()).toBe(1));
    return api;
  }
  const lines = (): string[] =>
    within(screen.getByRole('list', { name: 'What is missing' }))
      .getAllByRole('listitem')
      .map((line) => [...line.children].map((part) => part.textContent).join(' | '));

  it('has what that position lacks, what each holds back, and one action for each', async () => {
    await position(LACKING.maple);
    await screen.findByRole('button', { name: 'Add cash flow for Trial Maple Foods, MI-002' });
    expect(lines()).toEqual([
      'Every payment with its date | What was paid in is known as a total only, from the schedule of Jun 30, 2026.No IRR or holding period | Add',
      'Date of the investment | The first date on record for it is Jun 30, 2026.No holding period, vintage not known, not counted before the first date on record | Edit',
      'What was received | The schedule of Jun 30, 2026 does not say what was received.No total received or multiple | Add',
    ]);
  });

  it('says it to everyone who reads the position, and offers an action to those who enter records', async () => {
    await position(LACKING.birch, { roles: ['viewer'] });
    await screen.findByTestId('position-gaps');
    await settled();
    expect(lines()).toHaveLength(3);
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('is not there for a position that lacks nothing, nor when the answer cannot be had', async () => {
    await position('00000000-0000-4000-8000-000000000999');
    await settled();
    expect(screen.queryByTestId('position-gaps')).toBeNull();
    cleanup();
    vi.restoreAllMocks();
    // Its facts say already that no class is on record, and lead to where one is added.
    await position(LACKING.alder, { missing: missingFixture(['securities']) });
    await settled();
    expect(screen.queryByTestId('position-gaps')).toBeNull();
    cleanup();
    vi.restoreAllMocks();
    const api = mockBookApi();
    api.fail(/data\/missing/, 'The service is down.');
    renderWithQuery(<PositionGaps investmentId={LACKING.maple} />);
    await settled();
    expect(screen.queryByTestId('position-gaps')).toBeNull();
    expect(screen.queryByText(/could not load/)).toBeNull();
  });

  it('says what came of a record, keeps the keyboard there, and says when nothing is left', async () => {
    const api = await position(LACKING.alder, { missing: missingFixture(['payments']) });
    const name = 'Add cash flow for Trial Alder Systems, MI-001';
    await userEvent.click(await screen.findByRole('button', { name }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText(/^Date/), { target: { value: '2023-04-28' } });
    fireEvent.change(within(dialog).getByLabelText(/^Amount/), { target: { value: '6,000,000' } });
    api.once(/data\/missing/, () => ({ status: 200, body: missingFixture([]) }));
    await userEvent.click(within(dialog).getByRole('button', { name: 'Add cash flow' }));
    await waitFor(() => expect(screen.queryByRole('list')).toBeNull());
    const card = screen.getByTestId('position-gaps');
    expect(within(card).getByRole('status')).toHaveTextContent(/^Cash flow added: /);
    expect(card).toHaveTextContent('Nothing is missing for this position now.');
    await waitFor(() => expect(within(card).getByRole('status')).toHaveFocus());
  });
});
