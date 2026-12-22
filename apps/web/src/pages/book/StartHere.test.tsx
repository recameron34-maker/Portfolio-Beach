import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { Principal } from '@pb/contracts';
import { BOOK_KIND_ORDER, BOOK_KIND_SPECS } from '@pb/validation';
import { readWorkbook } from '@pb/xlsx';
import { nodeInflateRaw } from '@pb/xlsx/node';
import { setCredential } from '../../app/session.js';
import type * as Download from '../../lib/download.js';
import { mockBookApi } from '../../test/book-api.js';
import {
  analyticsFixture,
  capitalNoticePageFixture,
  dataHealthFixture,
  watchlistFixture,
} from '../../test/fixtures.js';
import { sentRequests } from '../../test/fixtures-valuations.js';
import { renderWithQuery } from '../../test/render.js';
import { navigate } from '../../test/router-mock.js';
import { HomePage } from '../Home.js';

vi.mock('@tanstack/react-router', async () =>
  (await import('../../test/router-mock.js')).routerMock(),
);

const downloads = vi.hoisted(() => [] as { name: string; bytes: Uint8Array }[]);
vi.mock('../../lib/download.js', async (original) => ({
  ...(await original<typeof Download>()),
  downloadBytes: (name: string, bytes: Uint8Array) => downloads.push({ name, bytes }),
}));

/** Home as it opens for someone, with no position in sight unless said otherwise. */
function show({
  roles = ['operations'],
  empty = true,
  active = 0,
  realized = 0,
  fail,
}: {
  roles?: Principal['roles'];
  empty?: boolean;
  active?: number;
  realized?: number;
  fail?: RegExp;
} = {}): void {
  const api = mockBookApi({
    roles,
    empty,
    others: {
      '/api/v1/analytics/summary': analyticsFixture({
        activeInvestments: active,
        realizedInvestments: realized,
      }),
      '/api/v1/monitoring/watchlist': watchlistFixture(),
      '/api/v1/data-health': dataHealthFixture(),
      '/api/v1/capital-notices': capitalNoticePageFixture([]),
    },
  });
  if (fail !== undefined) api.fail(fail, 'The list stopped');
  renderWithQuery(<HomePage />);
}
const start = (): Promise<HTMLElement> => screen.findByTestId('start-here');
const askedForRecords = (): string[] =>
  sentRequests()
    .map(([url]) => url)
    .filter((url) => url.includes('/book/records/'));

beforeEach(() => {
  setCredential('ops.one');
  downloads.length = 0;
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  navigate.mockReset();
  window.sessionStorage.clear();
});

describe('Home with nothing on record', () => {
  it('says so, leads to Add files, and lists what helps most in its order', async () => {
    show();
    const card = await start();
    expect(card).toHaveTextContent(
      'The portfolio is empty: no holding and no fund commitment is on record yet.',
    );
    expect(card).toHaveTextContent(
      'Add the workbooks your team keeps and the PDFs its managers send, as they are.',
    );
    await userEvent.click(within(card).getByRole('button', { name: 'Add files' }));
    expect(navigate).toHaveBeenCalledWith({ to: '/data/add' });
    const list = within(card).getByRole('list', { name: 'What helps most, in this order' });
    expect(
      within(list)
        .getAllByRole('listitem')
        .map((item) => item.firstElementChild?.textContent),
    ).toEqual([
      'Holdings schedule',
      'Fund commitments',
      'Cash flows',
      'Quarterly figures',
      'Statements',
    ]);
    expect(within(card).getByRole('link', { name: 'Records' })).toHaveAttribute(
      'href',
      '/data/records',
    );
    // The guide is the private portal's own.
    expect(within(card).queryByRole('link', { name: 'Guide' })).toBeNull();
  });

  it('leaves out the figures there are none of, and keeps the work of the role', async () => {
    show();
    await start();
    expect(screen.getByTestId('home-work')).toBeInTheDocument();
    for (const section of ['home-tiles', 'home-attention', 'home-capital', 'home-nav-series'])
      expect(screen.queryByTestId(section)).toBeNull();
    expect(screen.queryByText('Data health', { selector: 'h2' })).toBeNull();
  });

  it('hands over a blank workbook with a sheet for each kind of record, and says so', async () => {
    show();
    const card = await start();
    await userEvent.click(within(card).getByRole('button', { name: 'Download a blank workbook' }));
    await waitFor(() => expect(downloads).toHaveLength(1));
    const { sheets } = await readWorkbook(downloads[0]?.bytes ?? new Uint8Array(), {
      inflateRaw: nodeInflateRaw,
    });
    expect(sheets.map(({ name, rows }) => [name, rows.length])).toEqual(
      // A line on what goes in it and the headings, with nothing under them.
      BOOK_KIND_ORDER.map((kind) => [BOOK_KIND_SPECS[kind].plural, 2]),
    );
    await waitFor(() =>
      expect(screen.getByTestId('start-status')).toHaveTextContent(
        'Download started: blank-workbook.xlsx.',
      ),
    );
  });

  it('tells an approver who adds the files, and that a record can be added by hand', async () => {
    show({ roles: ['approver'] });
    const card = await start();
    expect(card).toHaveTextContent('Operations adds the files the team keeps.');
    expect(within(card).queryByRole('button')).toBeNull();
    expect(within(card).getByRole('link', { name: 'Records' })).toBeInTheDocument();
  });

  it('tells an auditor only that nothing is there yet', async () => {
    show({ roles: ['auditor'] });
    const card = await start();
    expect(card).toHaveTextContent('Operations adds the files the team keeps.');
    expect(within(card).queryByRole('button')).toBeNull();
    expect(within(card).queryByRole('link')).toBeNull();
  });
});

describe('Home with something on record', () => {
  it('shows the usual page when a holding or a commitment is there and no position yet', async () => {
    show({ empty: false });
    expect(await screen.findByTestId('home-tiles')).toBeInTheDocument();
    expect(screen.queryByTestId('start-here')).toBeNull();
  });

  it.each([{ active: 2 }, { realized: 1 }])(
    'asks for no records when there is a position, %o',
    async (positions) => {
      show({ empty: false, ...positions });
      expect(await screen.findByTestId('home-tiles')).toBeInTheDocument();
      expect(askedForRecords()).toEqual([]);
    },
  );

  it('shows a role that does not read the records the usual page, and asks for none', async () => {
    show({ roles: ['viewer'] });
    expect(await screen.findByTestId('home-tiles')).toBeInTheDocument();
    expect(screen.queryByTestId('start-here')).toBeNull();
    expect(askedForRecords()).toEqual([]);
  });

  it('does not call the portfolio empty when the records could not be read', async () => {
    show({ fail: /\/book\/records\/holding\?/ });
    expect(await screen.findByTestId('home-tiles', {}, { timeout: 4_000 })).toBeInTheDocument();
    expect(screen.queryByTestId('start-here')).toBeNull();
  });
});
