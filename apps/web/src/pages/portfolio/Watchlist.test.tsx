import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { LimitList, Watchlist } from '@pb/contracts';
import { failing, mockApi, ok } from '../../test/api-mock.js';
import { ID, watchlistFixture, withoutFiguresFixture } from '../../test/fixtures.js';
import { rolePrincipal } from '../../test/fixtures-valuations.js';
import { renderWithQuery } from '../../test/render.js';
import { limitListOf } from './limit-fixtures.js';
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
      screen.getByText(/^Each flag above names the threshold it was tested against\./),
    ).toBeInTheDocument();
    expect(document.body).not.toHaveTextContent('config/');
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
  });

  it('has the limits near or over after the positions that need a look, for who may know of them', async () => {
    const open = async (roles: Parameters<typeof rolePrincipal>[0], limits: LimitList) => {
      mockApi({
        '/api/v1/auth/me': ok(rolePrincipal(roles)),
        [WATCHLIST]: ok(watchlistFixture()),
        '/api/v1/limits': ok(limits),
      });
      renderWithQuery(<WatchlistPage />);
      await screen.findByRole('table', { name: 'Flagged positions' });
    };
    await open(['deal_team'], limitListOf());
    await screen.findByRole('table', { name: 'Limits near or over' });
    expect(
      screen.getAllByRole('heading', { level: 2 }).map((title) => title.firstChild?.textContent),
    ).toEqual(['Flagged positions', 'Limits near or over', 'Monitoring thresholds']);
    cleanup();
    await open(['viewer'], limitListOf([]));
    expect(screen.queryByTestId('watchlist-limits')).not.toBeInTheDocument();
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

  /** A list with no flag: so many positions clear, and these without figures. */
  const clean = (clear: number, withoutFigures: Watchlist['withoutFigures'] = []): void => {
    const counts = { watch: 0, bad: 0, clear, unknown: withoutFigures.length };
    mockApi({ [WATCHLIST]: ok(watchlistFixture({ items: [], counts, withoutFigures })) });
    renderWithQuery(<WatchlistPage />);
  };

  it('says that a clean book is clean: how many positions were checked, and against which limits', async () => {
    clean(5);
    expect(await screen.findByText('Nothing needs attention')).toBeInTheDocument();
    expect(
      screen.getByText(
        'All 5 positions you can see that were held on Jun 30, 2025 were checked against the thresholds below and none is flagged.',
      ),
    ).toBeInTheDocument();
    expect(screen.getByText('None of 5 positions')).toBeInTheDocument();
    expect(screen.queryByText('Positions without figures')).not.toBeInTheDocument();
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
      screen.getByText(/^A threshold is tested where the figures for it are on record\./),
    ).toHaveTextContent('Also flagged: no value on record or none left, payments missing');
    // Nothing above to filter or to compare with a limit.
    expect(screen.queryByRole('combobox')).not.toBeInTheDocument();
    expect(screen.queryByText(/Each flag above/)).not.toBeInTheDocument();
    expect(screen.queryByRole('table', { name: 'Flagged positions' })).not.toBeInTheDocument();
  });

  it.each([
    [
      1,
      'The one position you can see that was held on Jun 30, 2025 was checked against the thresholds below and is not flagged.',
    ],
    [
      2,
      'Both positions you can see that were held on Jun 30, 2025 were checked against the thresholds below and none is flagged.',
    ],
  ])('counts a small book in words: %i', async (positions, words) => {
    clean(positions);
    expect(await screen.findByText(words)).toBeInTheDocument();
  });

  it('does not say "No flags" when no position is clear', async () => {
    mockApi({
      [WATCHLIST]: ok(watchlistFixture({ counts: { watch: 1, bad: 1, clear: 0, unknown: 0 } })),
    });
    renderWithQuery(<WatchlistPage />);
    await screen.findByTestId('watchlist-tiles');
    expect(tileWords().at(-1)).toBe('No position is clear');
  });

  it('never calls a portal with no position clean', async () => {
    clean(0);
    expect(await screen.findByText('No positions to check')).toBeInTheDocument();
    expect(screen.getByText('No position you can see was held on Jun 30, 2025.')).toBeVisible();
    expect(screen.queryByText('Nothing needs attention')).not.toBeInTheDocument();
  });

  it('never calls a position clear whose company has reported nothing, and names it', async () => {
    clean(3, withoutFiguresFixture());
    expect(await screen.findByText('No position is flagged')).toBeInTheDocument();
    expect(screen.queryByText('Nothing needs attention')).not.toBeInTheDocument();
    expect(
      screen.getByText(
        'All 5 positions you can see that were held on Jun 30, 2025 were checked against the thresholds below and none is flagged. 2 of them have no quarterly figures since entry, so what their companies report could not be checked.',
      ),
    ).toBeInTheDocument();
    // The counts still add up to the positions checked.
    const tiles = within(screen.getByTestId('watchlist-tiles')).getAllByRole('group');
    expect(tiles.map((tile) => tile.querySelector('.pb-stat-value')?.textContent)).toEqual([
      '5',
      '0',
      '0',
      '3',
      '2',
    ]);
    expect(tiles.at(-1)).toHaveAccessibleName('No figures');
    expect(tiles.at(-1)).toHaveTextContent('No flags, and no quarterly figures to check');

    const table = screen.getByRole('table', { name: 'Positions without figures' });
    expect(within(table).getByRole('link', { name: 'Sample Juniper Clinics' })).toHaveAttribute(
      'href',
      `/portfolio/${ID.inv3}`,
    );
    expect(within(table).getByText(/^INV-0015 · Beach Private Credit I/)).toBeInTheDocument();
    const card = table.closest('section');
    expect(card).toHaveTextContent(/^Positions without figures\s*2 positions/);
    expect(card).toHaveTextContent('The figures due now are those for Mar 31, 2025.');
    // One of the two is a loan, whose quarters no file and no form takes in.
    expect(card).toHaveTextContent('The quarters of a loan cannot be put in from a file or a form');
  });

  it('counts a position without figures once, under its flag, and says that it is flagged', async () => {
    const [flagged] = watchlistFixture().items;
    if (flagged === undefined) throw new Error('the fixture has a flagged position');
    const { flags: _flags, ...position } = flagged;
    const [company] = withoutFiguresFixture();
    if (company === undefined) throw new Error('the fixture has a company without figures');
    mockApi({
      [WATCHLIST]: ok(
        watchlistFixture({
          counts: { watch: 1, bad: 1, clear: 2, unknown: 1 },
          withoutFigures: [position, company],
        }),
      ),
    });
    renderWithQuery(<WatchlistPage />);
    const table = await screen.findByRole('table', { name: 'Positions without figures' });
    expect(within(table).getAllByRole('row')).toHaveLength(3);
    const card = table.closest('section');
    expect(card).toHaveTextContent(
      /^Positions without figures\s*2 positions, 1 of them flagged above/,
    );
    expect(card).not.toHaveTextContent('loan');
    expect(
      within(screen.getByTestId('watchlist-tiles')).getByRole('group', { name: 'No figures' }),
    ).toHaveTextContent('1');
  });

  it('degrades to an empty state when the watchlist is not available', async () => {
    mockApi({ [WATCHLIST]: failing(501, WATCHLIST) });
    renderWithQuery(<WatchlistPage />);
    expect(await screen.findByText('The watchlist: not available yet')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Watchlist' })).toBeInTheDocument();
    expect(screen.queryByTestId('error-state')).not.toBeInTheDocument();
  });
});
