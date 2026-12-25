import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, screen, within } from '@testing-library/react';
import { failing, mockApi, ok } from '../test/api-mock.js';
import type { MockRoutes } from '../test/api-mock.js';
import {
  analyticsFixture,
  capitalNoticePageFixture,
  COVERAGE_LINE,
  dataHealthFixture,
  ID,
  noticeFixture,
  openPooledFixture,
  owedOnASaleFixture,
  pooledFixture,
  principalFixture,
  watchlistFixture,
  withoutFiguresFixture,
} from '../test/fixtures.js';
import { opportunityPageFixture } from '../test/fixtures-pipeline.js';
import { mockBookApi } from '../test/book-api.js';
import { renderWithQuery } from '../test/render.js';
import { homeChoice } from '../lib/home-cards.js';
import { ROLE_FOCUS } from '../lib/role-focus.js';
import { HomePage } from './Home.js';

vi.mock('@tanstack/react-router', async () =>
  (await import('../test/router-mock.js')).routerMock(),
);

const routes = (): MockRoutes => ({
  '/api/v1/auth/me': ok(principalFixture()),
  '/api/v1/analytics/summary': ok(analyticsFixture()),
  '/api/v1/monitoring/watchlist': ok(watchlistFixture()),
  '/api/v1/data-health': ok(dataHealthFixture()),
  '/api/v1/capital-notices?limit=200': failing(501, '/api/v1/capital-notices'),
});

describe('home dashboard', () => {
  afterEach(() => {
    cleanup();
    homeChoice.forget();
    vi.restoreAllMocks();
  });

  it('shows the pooled tiles with a sparkline, the attention list, the charts and the links', async () => {
    mockApi(routes());
    renderWithQuery(<HomePage />);
    const tiles = await screen.findByTestId('home-tiles');
    expect(screen.getByRole('heading', { level: 1, name: 'Home' })).toBeInTheDocument();
    // The meta line says as of when, whose view it is and what it covers.
    expect(
      screen.getByText(
        'As of Jun 30, 2025. Emerson Marchetti, deal team. Figures cover the positions visible to you.',
      ),
    ).toBeInTheDocument();
    expect(within(tiles).getByRole('group', { name: 'Active positions' })).toHaveTextContent('2');
    expect(within(tiles).getByRole('group', { name: 'Invested capital' })).toHaveTextContent(
      '$390.7M',
    );
    expect(within(tiles).getByRole('group', { name: 'Current NAV' })).toHaveTextContent('$464.3M');
    expect(within(tiles).getByRole('group', { name: 'Gross MOIC' })).toHaveTextContent('1.29x');
    expect(within(tiles).getByRole('group', { name: 'DPI' })).toHaveTextContent('0.10x');
    expect(within(tiles).getByRole('group', { name: 'TVPI' })).toHaveTextContent('1.29x');
    expect(within(tiles).getByRole('group', { name: 'Gross IRR' })).toHaveTextContent('5.3%');
    expect(
      within(tiles).getByRole('img', { name: 'NAV trend over the last 3 quarters' }),
    ).toBeInTheDocument();
    // Each hint names the basis; how the figure is worked out moves to the cell's title.
    const moic = within(tiles).getByRole('group', { name: 'Gross MOIC' });
    expect(moic).toHaveTextContent('Pooled');
    expect(moic).toHaveAttribute('title', '(distributions + NAV) / invested');
    expect(within(tiles).getByRole('group', { name: 'Current NAV' })).toHaveTextContent(
      'Locked marks',
    );
    expect(within(tiles).getByRole('group', { name: 'Gross IRR' })).toHaveTextContent(
      'Pooled, XIRR',
    );

    const attention = await screen.findByRole('table', { name: 'Flagged positions' });
    expect(
      within(attention).getByRole('link', { name: 'Silverline Staffing Holdings' }),
    ).toHaveAttribute('href', `/portfolio/${ID.inv1}`);
    expect(within(attention).getByTitle(/at or below zero/)).toHaveTextContent('Negative EBITDA');
    const counts = within(screen.getByTestId('home-attention')).getByRole('heading', {
      name: /^Attention/,
    });
    expect(within(counts).getByText('1 needs action')).toBeInTheDocument();
    expect(within(counts).getByText('1 watch')).toBeInTheDocument();
    expect(within(counts).getByText('3 clear')).toBeInTheDocument();
    const watchlistLink = screen.getByRole('link', { name: 'Open the watchlist' });
    expect(watchlistLink).toHaveAttribute('href', '/portfolio/watchlist');
    // How many positions were looked at, on the line that leads to all of them.
    expect(watchlistLink.closest('p')).toHaveTextContent(
      '2 of 5 positions flagged as of Jun 30, 2025. Open the watchlist for the limits and every flag.',
    );
    // The limits have their page; here they are listed only when nothing is flagged.
    expect(screen.queryByRole('table', { name: 'Monitoring thresholds' })).not.toBeInTheDocument();

    expect(screen.getByRole('group', { name: 'Exposure by vehicle' })).toBeInTheDocument();
    expect(screen.getByRole('group', { name: 'NAV by quarter' })).toBeInTheDocument();
    expect(screen.getAllByText('Locked marks, with cash since').length).toBeGreaterThan(0);
    // A chart's title is its section's heading: no second heading over either chart.
    expect(screen.queryByRole('heading', { name: 'Exposure' })).not.toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: /^Trend/ })).not.toBeInTheDocument();
    expect(
      screen.getByRole('heading', { level: 2, name: 'Exposure by vehicle' }),
    ).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 2, name: 'NAV by quarter' })).toBeInTheDocument();

    // Data health: the first three checks, each with its count.
    const checks = await screen.findByRole('table', { name: 'Data checks' });
    const rows = within(checks).getAllByRole('row').slice(1);
    expect(rows.map((r) => within(r).getByRole('rowheader').textContent)).toEqual([
      'Orphan investments',
      'Open exceptions',
      'Positions without recent financials',
    ]);
    expect(rows[2]).toHaveTextContent('1');
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
  });

  it('says under exposure by vehicle which positions are in no bar', async () => {
    const summary = analyticsFixture();
    const [first, second] = summary.exposures.vehicle;
    if (first === undefined || second === undefined) throw new Error('the fixture has two');
    mockApi({
      ...routes(),
      '/api/v1/analytics/summary': ok({
        ...summary,
        exposures: {
          ...summary.exposures,
          vehicle: [first, { ...second, count: 2, withoutValue: 1, withoutPayments: 1 }],
        },
      }),
    });
    renderWithQuery(<HomePage />);
    // The chart is of values alone, so nothing is said of what was paid in.
    expect(await screen.findByTestId('home-exposure-left-out')).toHaveTextContent(
      /^1 active position has no Locked valuation, so it is in no NAV here\.$/,
    );
  });

  it('says at a glance that a clean book is clean, and what it was checked against', async () => {
    mockApi({
      ...routes(),
      '/api/v1/monitoring/watchlist': ok(
        watchlistFixture({ items: [], counts: { watch: 0, bad: 0, clear: 5, unknown: 0 } }),
      ),
    });
    renderWithQuery(<HomePage />);
    const card = await screen.findByTestId('home-attention');
    expect(await within(card).findByText('Nothing needs attention')).toBeInTheDocument();
    expect(
      within(card).getByText(
        'All 5 positions you can see that were held on Jun 30, 2025 were checked against the limits below and none is flagged.',
      ),
    ).toBeInTheDocument();
    // One count, not three of which two are zero.
    const heading = within(card).getByRole('heading', { name: /^Attention/ });
    expect(heading).toHaveTextContent(/^Attention\s*5 positions clear$/);
    const limits = within(card).getByRole('table', { name: 'Monitoring thresholds' });
    expect(limits).toHaveTextContent('Net debt / EBITDA, maximum');
    expect(limits).toHaveTextContent('Due now: Mar 31, 2025, since Jun 14, 2025');
    // A book with one quarter has nothing for a decline or a markdown to be tested on.
    expect(
      within(card).getByRole('link', { name: 'Open the watchlist' }).closest('p'),
    ).toHaveTextContent(
      /^A limit is tested where the figures for it are on record\. Open the watchlist for everything that raises a flag\.$/,
    );
  });

  it('calls no position clear whose company has reported nothing, flagged list or not', async () => {
    const heading = async (
      over: Parameters<typeof watchlistFixture>[0],
    ): Promise<[card: HTMLElement, heading: HTMLElement]> => {
      cleanup();
      mockApi({ ...routes(), '/api/v1/monitoring/watchlist': ok(watchlistFixture(over)) });
      renderWithQuery(<HomePage />);
      const card = await screen.findByTestId('home-attention');
      await within(card).findByRole('link', { name: 'Open the watchlist' });
      return [card, within(card).getByRole('heading', { name: /^Attention/ })];
    };
    const withoutFigures = withoutFiguresFixture();
    const [clean, cleanCounts] = await heading({
      items: [],
      withoutFigures,
      counts: { watch: 0, bad: 0, clear: 3, unknown: 2 },
    });
    expect(cleanCounts).toHaveTextContent(/^Attention\s*3 clear\s*2 without figures$/);
    expect(within(clean).getByText('No position is flagged')).toBeInTheDocument();
    expect(clean).not.toHaveTextContent('Nothing needs attention');
    expect(clean).toHaveTextContent(
      'none is flagged. 2 of them have no quarterly figures since entry, so what their companies report could not be checked.',
    );
    expect(clean).toHaveTextContent(
      'Open the watchlist for everything that raises a flag and the positions without figures.',
    );
    // Nothing is clear in a book without one quarter: no green count of any kind.
    const [none, noneCounts] = await heading({
      items: [],
      withoutFigures,
      counts: { watch: 0, bad: 0, clear: 0, unknown: 2 },
    });
    expect(noneCounts).toHaveTextContent(/^Attention\s*2 without figures$/);
    expect(none).toHaveTextContent('None of them has quarterly figures since entry');
    const [, flaggedCounts] = await heading({
      withoutFigures,
      counts: { watch: 1, bad: 1, clear: 1, unknown: 2 },
    });
    expect(flaggedCounts).toHaveTextContent(
      /^Attention\s*1 needs action\s*1 watch\s*1 clear\s*2 without figures$/,
    );
    expect(within(flaggedCounts).getByText('1 clear')).toHaveClass('pb-badge-good');
    const [, noneClear] = await heading({
      counts: { watch: 1, bad: 1, clear: 0, unknown: 0 },
    });
    expect(within(noneClear).getByText('0 clear')).toHaveClass('pb-badge-neutral');
  });

  it('never calls a portal with no position clean', async () => {
    mockApi({
      ...routes(),
      '/api/v1/monitoring/watchlist': ok(
        watchlistFixture({ items: [], counts: { watch: 0, bad: 0, clear: 0, unknown: 0 } }),
      ),
    });
    renderWithQuery(<HomePage />);
    const card = await screen.findByTestId('home-attention');
    expect(await within(card).findByText('No positions to check')).toBeInTheDocument();
    expect(card).not.toHaveTextContent(/clear|Nothing needs attention/);
  });

  it('calls no vehicle the largest while no position has a value', async () => {
    const summary = analyticsFixture();
    const vehicle = summary.exposures.vehicle.map((b) => ({
      ...b,
      nav: null,
      navShare: null,
      withoutValue: b.count,
    }));
    mockApi({
      ...routes(),
      '/api/v1/analytics/summary': ok({
        ...summary,
        exposures: { ...summary.exposures, vehicle },
      }),
    });
    renderWithQuery(<HomePage />);
    expect(await screen.findByTestId('home-exposure')).toHaveTextContent(
      `NAV by vehicle across ${vehicle.length} vehicles; no active position has a Locked valuation.`,
    );
  });

  it('leads with the work of the signed-in role: what it does, and a link to each place it does it', async () => {
    mockApi(routes());
    renderWithQuery(<HomePage />);
    const work = await screen.findByTestId('home-work');
    const focus = ROLE_FOCUS.roles.deal_team;
    if (focus === undefined) throw new Error('the deal team has a focus');
    expect(within(work).getByText('Your work')).toBeInTheDocument();
    expect(within(work).getByText('Deal team')).toBeInTheDocument();
    expect(screen.getByTestId('home-work-does')).toHaveTextContent(focus.does);
    const links = within(within(work).getByRole('list', { name: 'Your work' })).getAllByRole(
      'link',
    );
    expect(links.map((a) => [a.textContent, a.getAttribute('href')])).toEqual(
      focus.work.map((link) => [link.label, link.to]),
    );
    expect(links[0]).toHaveTextContent('Pipeline');
    for (const link of focus.work) expect(within(work).getByText(link.what)).toBeInTheDocument();
    // The work comes before the figures on the page.
    const tiles = screen.getByTestId('home-tiles');
    expect(work.compareDocumentPosition(tiles) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it.each([
    ['operations', ['home-work', 'home-capital', 'home-tiles', 'home-exposure', 'home-attention']],
    ['approver', ['home-work', 'home-tiles', 'home-attention', 'home-capital', 'home-exposure']],
  ] as const)('orders the page for %s as its focus says', async (role, order) => {
    mockApi({
      ...routes(),
      '/api/v1/auth/me': ok({ ...principalFixture(), roles: [role] }),
      '/api/v1/capital-notices?limit=200': ok(capitalNoticePageFixture([])),
    });
    renderWithQuery(<HomePage />);
    await screen.findByTestId('home-tiles');
    await screen.findByTestId('home-exposure');
    const found = order.map((id) => screen.getByTestId(id));
    for (let i = 1; i < found.length; i += 1) {
      const before = found[i - 1];
      const after = found[i];
      if (before === undefined || after === undefined) throw new Error('a section is missing');
      expect(
        before.compareDocumentPosition(after) & Node.DOCUMENT_POSITION_FOLLOWING,
        `${order[i - 1]} before ${order[i]}`,
      ).toBeTruthy();
    }
    expect(screen.getByTestId('home-work-does')).toHaveTextContent(
      ROLE_FOCUS.roles[role]?.does ?? 'no focus',
    );
  });

  it('leads with the figures for a person who works every desk, and names them in one word', async () => {
    mockApi({
      ...routes(),
      '/api/v1/auth/me': ok({
        ...principalFixture(),
        roles: ['operations', 'deal_team', 'investor_relations', 'approver', 'platform_admin'],
      }),
      '/api/v1/capital-notices?limit=200': ok(capitalNoticePageFixture([])),
    });
    renderWithQuery(<HomePage />);
    const tiles = await screen.findByTestId('home-tiles');
    expect(
      screen.getByText(
        'As of Jun 30, 2025. Emerson Marchetti, portfolio team. Figures cover the positions visible to you.',
      ),
    ).toBeInTheDocument();
    // Then the portfolio, and nothing that the menu says already.
    const attention = screen.getByTestId('home-attention');
    expect(
      tiles.compareDocumentPosition(attention) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(screen.getByTestId('home-capital')).toBeInTheDocument();
    expect(screen.getByTestId('home-exposure')).toBeInTheDocument();
    expect(screen.queryByTestId('home-work')).toBeNull();
    expect(screen.queryByText('Data health', { selector: 'h2' })).toBeNull();
  });

  it('shows a role only the sections it uses: investor relations has no capital activity or data health card', async () => {
    mockApi({
      ...routes(),
      '/api/v1/auth/me': ok({ ...principalFixture(), roles: ['investor_relations'] }),
    });
    renderWithQuery(<HomePage />);
    await screen.findByTestId('home-tiles');
    expect(screen.getByTestId('home-work')).toHaveTextContent('Investor relations');
    expect(screen.getByTestId('home-attention')).toBeInTheDocument();
    expect(screen.queryByTestId('home-capital')).not.toBeInTheDocument();
    expect(screen.queryByText(/late figures/i)).not.toBeInTheDocument();
  });

  it('shows the cards a person chose, in their order, whatever their role', async () => {
    homeChoice.set(['deals', 'tiles', 'sectors', 'sponsors']);
    mockApi({
      ...routes(),
      '/api/v1/opportunities?limit=200': ok(opportunityPageFixture()),
    });
    renderWithQuery(<HomePage />);
    const deals = await screen.findByTestId('home-deals');
    const tiles = screen.getByTestId('home-tiles');
    expect(deals.compareDocumentPosition(tiles) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(screen.getByRole('heading', { level: 2, name: 'Exposure by sector' })).toBeVisible();
    expect(screen.getByRole('heading', { level: 2, name: 'Exposure by sponsor' })).toBeVisible();
    for (const id of ['home-work', 'home-attention', 'home-exposure'])
      expect(screen.queryByTestId(id)).not.toBeInTheDocument();
  });

  it('says so when a person hid every card, and leads to where they are', async () => {
    homeChoice.set([]);
    mockApi(routes());
    renderWithQuery(<HomePage />);
    expect(await screen.findByTestId('home-empty')).toHaveTextContent(
      'You chose no card for this page',
    );
    expect(screen.getByRole('link', { name: 'Change this page' })).toHaveAttribute(
      'href',
      '/preferences',
    );
  });

  it('shows the deals of a team that holds nothing yet, when a person chose them', async () => {
    homeChoice.set(['deals', 'tiles', 'attention']);
    mockBookApi({
      roles: ['operations'],
      empty: true,
      others: {
        '/api/v1/analytics/summary': analyticsFixture({
          activeInvestments: 0,
          realizedInvestments: 0,
        }),
        '/api/v1/opportunities': opportunityPageFixture(),
      },
    });
    renderWithQuery(<HomePage />);
    expect(await screen.findByTestId('home-deals')).toBeInTheDocument();
    expect(screen.getByTestId('start-here')).toBeInTheDocument();
    // What rests on positions has nothing to show, and the way to fill the portal stands there.
    expect(screen.queryByTestId('home-tiles')).toBeNull();
    expect(screen.queryByTestId('home-attention')).toBeNull();
  });

  it('says once that the figures cannot be read, whichever of their cards a person chose', async () => {
    homeChoice.set(['deals', 'sectors', 'trend', 'exposure']);
    mockApi({
      ...routes(),
      '/api/v1/analytics/summary': failing(501, '/api/v1/analytics/summary'),
      '/api/v1/opportunities?limit=200': ok(opportunityPageFixture()),
    });
    renderWithQuery(<HomePage />);
    expect(await screen.findByTestId('home-deals')).toBeInTheDocument();
    expect(await screen.findAllByText(/^Portfolio analytics/)).toHaveLength(1);
  });

  it('draws the largest of many sponsors, and says how many there are', async () => {
    homeChoice.set(['sponsors']);
    const summary = analyticsFixture();
    const [bucket] = summary.exposures.sponsor;
    if (bucket === undefined) throw new Error('the fixture has one');
    mockApi({
      ...routes(),
      '/api/v1/analytics/summary': ok({
        ...summary,
        exposures: {
          ...summary.exposures,
          sponsor: Array.from({ length: 15 }, (_, i) => ({
            ...bucket,
            key: `sponsor ${String(i)}`,
            label: `Example Partners ${String(i + 1)}`,
            nav: `${String(i + 1)}000000.00`,
          })),
        },
      }),
    });
    renderWithQuery(<HomePage />);
    const chart = await screen.findByTestId('home-sponsors');
    expect(chart).toHaveTextContent('Example Partners 15');
    expect(chart).not.toHaveTextContent('Example Partners 3$');
    expect(screen.getByText(/^The 12 largest of 15 sponsors\./)).toBeInTheDocument();
  });

  it('degrades the capital activity card to an empty state when the endpoint is not implemented', async () => {
    mockApi(routes());
    renderWithQuery(<HomePage />);
    expect(await screen.findByTestId('home-capital-unavailable')).toHaveTextContent(
      'Capital activity: not available yet',
    );
    expect(screen.queryByTestId('error-state')).not.toBeInTheDocument();
  });

  it('says nothing is due when no notice needs attention, and lists overdue notices otherwise', async () => {
    mockApi({
      ...routes(),
      '/api/v1/capital-notices?limit=200': ok(capitalNoticePageFixture([])),
    });
    const first = renderWithQuery(<HomePage />);
    expect(await screen.findByText('Nothing due')).toBeInTheDocument();
    expect(
      screen.getByText('No notice waits for its payment as of Jun 30, 2025.'),
    ).toBeInTheDocument();
    first.unmount();
    vi.restoreAllMocks();

    mockApi({
      ...routes(),
      '/api/v1/capital-notices?limit=200': ok(capitalNoticePageFixture([noticeFixture()])),
    });
    renderWithQuery(<HomePage />);
    const table = await screen.findByRole('table', {
      name: 'Capital activity in flight or due soon',
    });
    expect(within(table).getByRole('link', { name: 'Capital call' })).toHaveAttribute(
      'href',
      `/capital-activity/${ID.notice1}`,
    );
    expect(within(table).getByText('Overdue')).toBeInTheDocument();
    // Overdue: the date itself in the bad ink, a dot and the word beside it.
    expect(within(table).getByText('Jun 28, 2025')).toHaveClass('pb-overdue-date');
    expect(within(table).getByText('Reviewed')).toBeInTheDocument();
    expect(within(table).getByText('$2.5M')).toBeInTheDocument();
    expect(within(table).getByText('Jun 28, 2025')).toBeInTheDocument();
    // It may be overdue, or paid with nobody having told the portal: it says which of the two it knows.
    expect(within(table).getByText('No payment on record')).toHaveClass('pb-cell-sub');
  });

  it('lists what is still to be paid, and nothing whose money has moved', async () => {
    const id = (n: number): string => `00000000-0000-4000-8000-0000000009${10 + n}`;
    const open = Array.from({ length: 7 }, (_, n) =>
      noticeFixture({ id: id(n), dueDate: `2025-07-0${n + 1}`, daysToDue: n + 1 }),
    );
    // Ahead of them by date: funded and settled notices, which are done.
    const done = [
      noticeFixture({ id: id(8), state: 'Funded', dueDate: '2025-06-20', daysToDue: -10 }),
      noticeFixture({ id: id(9), state: 'Reconciled', dueDate: '2025-06-21', daysToDue: -9 }),
    ];
    mockApi({
      ...routes(),
      '/api/v1/capital-notices?limit=200': ok({
        ...capitalNoticePageFixture([...done, ...open]),
        toConfirm: [id(0)],
      }),
    });
    renderWithQuery(<HomePage />);
    const table = await screen.findByRole('table', {
      name: 'Capital activity in flight or due soon',
    });
    const rows = within(table).getAllByRole('row').slice(1);
    expect(rows).toHaveLength(6);
    expect(rows[0]).toHaveTextContent('Jul 1, 2025Payment to confirm');
    expect(within(table).queryByText('Overdue')).not.toBeInTheDocument();
    expect(within(table).queryByText('Funded')).not.toBeInTheDocument();
    expect(screen.getByTestId('home-capital')).toHaveTextContent(
      'Open capital activity for all 7 notices in flight or due soon.',
    );
    cleanup();
    vi.restoreAllMocks();

    mockApi({
      ...routes(),
      '/api/v1/capital-notices?limit=200': ok(capitalNoticePageFixture(done)),
    });
    renderWithQuery(<HomePage />);
    expect(await screen.findByText('Nothing due')).toBeInTheDocument();
  });

  it('counts what is still owed after a sale in the current NAV, as the parts and the trend do, and says how much', async () => {
    mockApi({ ...routes(), '/api/v1/analytics/summary': ok(owedOnASaleFixture()) });
    renderWithQuery(<HomePage />);
    const nav = within(await screen.findByTestId('home-tiles')).getByRole('group', {
      name: 'Current NAV',
    });
    expect(nav).toHaveTextContent('$465.7M');
    expect(nav).toHaveTextContent('Includes $1.4M still owed on sales');
  });

  it('says that a sale has no value yet where that leaves the current NAV open', async () => {
    const { totals, realized } = analyticsFixture();
    mockApi({
      ...routes(),
      '/api/v1/analytics/summary': ok(
        analyticsFixture({
          totals: { ...totals, nav: null },
          realized: { ...realized, nav: null },
        }),
      ),
    });
    renderWithQuery(<HomePage />);
    const nav = within(await screen.findByTestId('home-tiles')).getByRole('group', {
      name: 'Current NAV',
    });
    expect(nav).not.toHaveTextContent('$');
    expect(nav).toHaveTextContent('Includes a sale with no value on record yet');
  });

  it('shows NM with the reason when the pooled IRR is flagged', async () => {
    mockApi({
      ...routes(),
      '/api/v1/analytics/summary': ok(
        analyticsFixture({ active: pooledFixture({ irrFlag: 'short_period', grossIrr: '0.5' }) }),
      ),
    });
    renderWithQuery(<HomePage />);
    const tiles = await screen.findByTestId('home-tiles');
    const irr = within(tiles).getByRole('group', { name: 'Gross IRR' });
    expect(irr).toHaveTextContent('NM');
    expect(irr).toHaveTextContent(
      'Not meaningful: the cash flows cover less than the minimum period',
    );
  });

  it('says which positions leave the figures open, and what the others come to', async () => {
    mockApi({
      ...routes(),
      '/api/v1/analytics/summary': ok(analyticsFixture({ active: openPooledFixture() })),
    });
    renderWithQuery(<HomePage />);
    const tiles = await screen.findByTestId('home-tiles');
    expect(within(tiles).getByRole('group', { name: 'Gross IRR' })).toHaveTextContent(
      'Not calculable: payments are missing from the record',
    );
    expect(screen.getByTestId('coverage-note')).toHaveTextContent(COVERAGE_LINE);
  });

  it('keeps the rest of the dashboard when analytics is not visible to the role', async () => {
    mockApi({
      ...routes(),
      '/api/v1/analytics/summary': failing(403, '/api/v1/analytics/summary'),
    });
    renderWithQuery(<HomePage />);
    expect(
      await screen.findByText('Portfolio analytics: not visible to your role'),
    ).toBeInTheDocument();
    expect(await screen.findByRole('table', { name: 'Flagged positions' })).toBeInTheDocument();
    expect(screen.queryByTestId('home-tiles')).not.toBeInTheDocument();
  });
});
