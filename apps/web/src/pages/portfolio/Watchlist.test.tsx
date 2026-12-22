import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { failing, mockApi, ok } from '../../test/api-mock.js';
import { ID, watchlistFixture } from '../../test/fixtures.js';
import { renderWithQuery } from '../../test/render.js';
import { WatchlistPage } from './Watchlist.js';

vi.mock('@tanstack/react-router', async () =>
  (await import('../../test/router-mock.js')).routerMock(),
);

const WATCHLIST = '/api/v1/monitoring/watchlist';

/** What stands under the three counts: needs action, watch and clear. */
const tileWords = (): (string | null | undefined)[] =>
  ['Needs action', 'Watch', 'Clear'].map(
    (name) =>
      within(screen.getByTestId('watchlist-tiles'))
        .getByRole('group', { name })
        .querySelector('.pb-stat-hint')?.textContent,
  );

describe('watchlist page', () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('counts what was checked, lists every flagged position with its messages and shows the thresholds', async () => {
    mockApi({ [WATCHLIST]: ok(watchlistFixture()) });
    renderWithQuery(<WatchlistPage />);
    const tiles = await screen.findByTestId('watchlist-tiles');
    // How many positions were looked at comes first, and the three counts after it add up to it.
    expect(
      within(tiles)
        .getAllByRole('group')
        .map((tile) => [
          tile.getAttribute('aria-label') ?? '',
          tile.querySelector('.pb-stat-value')?.textContent,
        ]),
    ).toEqual([
      ['Positions checked', '5'],
      ['Needs action', '1'],
      ['Watch', '1'],
      ['Clear', '3'],
    ]);
    expect(within(tiles).getByRole('group', { name: 'Positions checked' })).toHaveTextContent(
      'Held on Jun 30, 2025',
    );
    expect(tileWords()).toEqual([
      'At least one flag needs action',
      'Watch-level flags only',
      'No flags',
    ]);
    expect(screen.getByText('2 of 2 flagged')).toBeInTheDocument();
    expect(screen.getByRole('navigation', { name: 'Portfolio' })).toHaveTextContent('Watchlist');

    const table = screen.getByRole('table', { name: 'Flagged positions' });
    expect(within(table).getAllByRole('row')).toHaveLength(3);
    // Two columns: the position (its number, vehicle and deal type under the company) and its flags.
    expect(
      within(table)
        .getAllByRole('columnheader')
        .map((h) => h.textContent),
    ).toEqual(['Position', 'Flags']);
    expect(within(table).getByRole('link', { name: 'Cobalt Energy Group' })).toHaveAttribute(
      'href',
      `/portfolio/${ID.inv2}`,
    );
    const sub = within(table).getByText(/^INV-0004 · /);
    expect(sub).toHaveClass('pb-cell-sub');
    expect(sub.closest('td')).toHaveTextContent('Silverline Staffing Holdings');
    expect(within(table).getByText('Negative EBITDA')).toBeInTheDocument();
    expect(
      within(table).getByText('EBITDA LTM of -3484738.35 for 2025-06-30 is at or below zero'),
    ).toHaveClass('pb-flag-message');

    // The thresholds in the reader's units, named in words; no key and no file.
    expect(screen.getByRole('heading', { name: 'Monitoring thresholds' })).toBeInTheDocument();
    const thresholds = screen.getByRole('table', { name: 'Monitoring thresholds' });
    const valueOf = (label: string): string | null | undefined =>
      within(thresholds).getByText(label).nextElementSibling?.textContent;
    expect(valueOf('Net debt / EBITDA, maximum')).toBe('6.0x');
    expect(valueOf('EBITDA decline year on year')).toBe('15.0%');
    expect(valueOf('Markdown against the prior Locked mark')).toBe('20.0%');
    // What is late is judged by a quarter: the days allowed, and the quarter that is due by them.
    for (const label of ['Quarterly figures due', 'Valuations due'])
      expect(within(thresholds).getByText(label).nextElementSibling).toHaveTextContent(
        /^75 days after a quarter ends\s*Due now: Mar 31, 2025, since Jun 14, 2025$/,
      );
    expect(valueOf('Maturity within')).toBe('12 months');
    expect(thresholds).not.toHaveTextContent('netDebtToEbitdaMax');
    expect(thresholds).not.toHaveTextContent('0.15');
    expect(thresholds.querySelector('.pb-key')).toBeNull();
    expect(
      screen.getByText(/^Each flag above names the limit it was tested against\./),
    ).toBeInTheDocument();
    expect(document.body).not.toHaveTextContent('config/');
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
  });

  it('shows a limit with the decimals it was configured with, never a rounded one', async () => {
    // A flag is tested against the limit as configured: 6.25 shown as "6.3x", or 12.75% as
    // "12.8%", would be a different number from the one the flags above were tested against.
    mockApi({
      [WATCHLIST]: ok({
        ...watchlistFixture(),
        thresholds: {
          netDebtToEbitdaMax: 6.25,
          ebitdaYoYDeclinePct: 0.1275,
          markdownPct: 0.125,
          missingFinancialsDays: 60,
          maturityWithinMonths: 12,
        },
        due: {
          ...watchlistFixture().due,
          financials: { quarterEnd: '2025-03-31', since: '2025-05-30', days: 60 },
        },
      }),
    });
    renderWithQuery(<WatchlistPage />);
    const thresholds = await screen.findByRole('table', { name: 'Monitoring thresholds' });
    const valueOf = (label: string): string | null | undefined =>
      within(thresholds).getByText(label).nextElementSibling?.textContent;
    expect(valueOf('Net debt / EBITDA, maximum')).toBe('6.25x');
    expect(valueOf('EBITDA decline year on year')).toBe('12.75%');
    expect(valueOf('Markdown against the prior Locked mark')).toBe('12.5%');
    expect(
      within(thresholds).getByText('Quarterly figures due').nextElementSibling,
    ).toHaveTextContent(
      /^60 days after a quarter ends\s*Due now: Mar 31, 2025, since May 30, 2025$/,
    );
    // A limit the answer does not carry is not made up.
    expect(within(thresholds).queryByText('Valuations due')).not.toBeInTheDocument();
  });

  it('puts the flags under the position on a phone, in the same table', async () => {
    const original = globalThis.matchMedia;
    globalThis.matchMedia = ((query: string) => ({
      matches: query === '(max-width: 760px)',
      media: query,
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
    })) as unknown as typeof globalThis.matchMedia;
    try {
      mockApi({ [WATCHLIST]: ok(watchlistFixture()) });
      renderWithQuery(<WatchlistPage />);
      const table = await screen.findByRole('table', { name: 'Flagged positions' });
      expect(
        within(table)
          .getAllByRole('columnheader')
          .map((h) => h.textContent),
      ).toEqual(['Position and flags']);
      const row = within(table).getByRole('link', { name: 'Cobalt Energy Group' }).closest('tr');
      expect(row?.querySelectorAll('td')).toHaveLength(1);
      expect(row).toHaveTextContent('Stale valuation');
    } finally {
      globalThis.matchMedia = original;
    }
  });

  it('filters to the positions that need action', async () => {
    mockApi({ [WATCHLIST]: ok(watchlistFixture()) });
    renderWithQuery(<WatchlistPage />);
    await screen.findByRole('table', { name: 'Flagged positions' });
    await userEvent.click(screen.getByRole('combobox'));
    await userEvent.click(await screen.findByRole('option', { name: 'Needs action' }));
    const table = screen.getByRole('table', { name: 'Flagged positions' });
    expect(within(table).getAllByRole('row')).toHaveLength(2);
    expect(within(table).queryByText('Cobalt Energy Group')).not.toBeInTheDocument();
    expect(screen.getByText('1 of 2 flagged')).toBeInTheDocument();
  });

  const clean = (clear: number): void => {
    mockApi({
      [WATCHLIST]: ok(watchlistFixture({ items: [], counts: { watch: 0, bad: 0, clear } })),
    });
    renderWithQuery(<WatchlistPage />);
  };

  it('says that a clean book is clean: how many positions were checked, and against which limits', async () => {
    clean(5);
    expect(await screen.findByText('Nothing needs attention')).toBeInTheDocument();
    expect(
      screen.getByText(
        'All 5 positions held on Jun 30, 2025 were checked against the limits below and none is flagged.',
      ),
    ).toBeInTheDocument();
    expect(screen.getByText('None of 5 positions')).toBeInTheDocument();
    // Under a zero, what the tile counts would read as something it found.
    expect(tileWords()).toEqual([
      'No position needs action',
      'No position at watch level',
      'No flags',
    ]);
    const thresholds = screen.getByRole('table', { name: 'Monitoring thresholds' });
    expect(thresholds).toHaveTextContent('Due now: Mar 31, 2025, since Jun 14, 2025');
    // What raises a flag without a limit to set, and what a limit cannot say, are said as well.
    expect(
      screen.getByText(/^A limit is tested where the figures for it are on record\./),
    ).toHaveTextContent('Also flagged: no value on record or none left, payments missing');
    // Nothing above to filter or to compare with a limit.
    expect(screen.queryByRole('combobox')).not.toBeInTheDocument();
    expect(screen.queryByText(/Each flag above/)).not.toBeInTheDocument();
    expect(screen.queryByRole('table', { name: 'Flagged positions' })).not.toBeInTheDocument();
  });

  it.each([
    [
      1,
      'The one position held on Jun 30, 2025 was checked against the limits below and is not flagged.',
    ],
    [
      2,
      'Both positions held on Jun 30, 2025 were checked against the limits below and none is flagged.',
    ],
  ])('counts a small book in words: %i', async (positions, words) => {
    clean(positions);
    expect(await screen.findByText(words)).toBeInTheDocument();
  });

  it('does not say "No flags" when every position has one', async () => {
    mockApi({ [WATCHLIST]: ok(watchlistFixture({ counts: { watch: 1, bad: 1, clear: 0 } })) });
    renderWithQuery(<WatchlistPage />);
    await screen.findByTestId('watchlist-tiles');
    expect(tileWords().at(-1)).toBe('Every position has a flag');
  });

  it('never calls a portal with no position clean', async () => {
    clean(0);
    expect(await screen.findByText('No positions to check')).toBeInTheDocument();
    expect(screen.getByText('No position was held on Jun 30, 2025.')).toBeInTheDocument();
    expect(screen.queryByText('Nothing needs attention')).not.toBeInTheDocument();
  });

  it('degrades to an empty state when the watchlist is not available', async () => {
    mockApi({ [WATCHLIST]: failing(501, WATCHLIST) });
    renderWithQuery(<WatchlistPage />);
    expect(await screen.findByText('The watchlist: not available yet')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Watchlist' })).toBeInTheDocument();
    expect(screen.queryByTestId('error-state')).not.toBeInTheDocument();
  });
});
