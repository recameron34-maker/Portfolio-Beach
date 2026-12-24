import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, within } from '@testing-library/react';
import { clientList, weeklyReport } from '@pb/contracts';
import { ClientLookThrough } from '../../components/ClientLookThrough.js';
import {
  clientListFixture,
  mockApi,
  notice,
  uuid,
  weeklyReportFixture,
  withQueries,
} from '../assistants/test-support.js';
import { commitmentFixture } from '../../test/fixtures-capital.js';
import { ClientsPage, WeeklyReportPage } from './Reporting.js';

vi.mock('@tanstack/react-router', async () => ({
  ...(await import('../../test/router-mock.js')).routerMock(),
  Link: ({ children, to }: { children: unknown; to: string }) => (
    <a href={to}>{children as never}</a>
  ),
}));

describe('weekly report page', () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('parses its fixture with the contract', () => {
    expect(() => weeklyReport.parse(weeklyReportFixture())).not.toThrow();
  });

  it('says why the gross IRR is missing in the words of every other page', async () => {
    const report = weeklyReportFixture();
    mockApi({
      '/api/v1/reports/weekly': {
        body: {
          ...report,
          summary: { ...report.summary, grossIrr: null, irrFlag: 'undated_flows' },
        },
      },
    });
    render(withQueries(<WeeklyReportPage />));
    const tiles = await screen.findByTestId('weekly-tiles');
    expect(within(tiles).getByRole('group', { name: 'Gross IRR' })).toHaveTextContent(
      'Not calculable: payments are known only as totals, without their dates',
    );
  });

  it('lays out the report sections in order from the recorded figures', async () => {
    mockApi({ '/api/v1/reports/weekly': { body: weeklyReportFixture() } });
    render(withQueries(<WeeklyReportPage />));
    // The tiles arrive with the report; the header is there from the start.
    await screen.findByTestId('weekly-tiles');
    const header = screen.getByTestId('weekly-header');
    expect(header).toHaveTextContent('Weekly portfolio report');
    // The meta line is items with a dot between each, not one sentence; a period that ends on
    // the as-of date says the date once.
    expect(
      [...header.querySelectorAll('.pb-meta-list > span')].map((item) => item.textContent),
    ).toEqual(['Period and as-of date Jun 30, 2025', 'Prepared for Viewer One']);
    expect(within(header).getByRole('button', { name: 'Print' })).toBeVisible();
    // What output is built and what is not is said once, with the footnotes, and never printed.
    expect(header).not.toHaveTextContent('PowerPoint');

    const tiles = screen.getByTestId('weekly-tiles');
    // The value on the as-of date: the marks, and the cash since (docs/08 section 2).
    expect(within(tiles).getByRole('group', { name: 'NAV' })).toHaveTextContent(
      '$40.0MLocked marks, with cash since',
    );
    expect(within(tiles).getByRole('group', { name: 'Gross IRR' })).toHaveTextContent('14.2%');
    expect(within(tiles).getByRole('group', { name: 'DPI' })).toHaveTextContent('0.17x');

    const byVehicle = screen.getByRole('table', { name: 'By vehicle' });
    expect(byVehicle).toHaveTextContent('Beach Credit Partners');
    expect(within(byVehicle).getAllByText('-').length).toBeGreaterThan(0);
    // The vehicle's type is the second line of its name, not a column of its own.
    expect(
      within(byVehicle)
        .getAllByRole('columnheader')
        .map((th) => th.textContent),
    ).toEqual(['Vehicle', 'Positions', 'Invested', 'Distributions', 'NAV', 'Gross MOIC']);
    expect(within(byVehicle).getByText('Co invest fund')).toHaveClass('pb-cell-sub');
    // The total is the API's own row, in the table's foot under its row header.
    const foot = byVehicle.querySelector('tfoot')!;
    expect(within(foot).getByRole('rowheader', { name: 'Total' })).toBeInTheDocument();
    expect(foot).toHaveTextContent('$40.0M');
    expect(byVehicle.querySelector('tbody')).not.toHaveTextContent('Total');

    const movers = screen.getByRole('table', { name: 'Movers' });
    expect(movers).toHaveTextContent('12.0%');
    // A fund that called capital is worth more without a gain: the page says what the change counts.
    expect(screen.getByRole('heading', { name: /^Movers/ })).toHaveTextContent(
      'Locked fair value against the prior quarter end, cash paid in or received included',
    );
    // Up and Down in neutral words after a drawn mark: a fall is reported, not alarmed.
    for (const word of ['Up', 'Down']) {
      const direction = within(movers).getByText(word);
      expect(direction).toBeVisible();
      expect(direction).toHaveClass('pb-direction');
      expect(direction.className).not.toMatch(/pb-badge/);
      expect(direction.querySelector('.pb-direction-mark')).toHaveAttribute('aria-hidden', 'true');
    }

    // The footnote names the latest Locked date, so the line does not say it again.
    expect(screen.getByTestId('stale-list')).toHaveTextContent(
      'PB-0015 Tidewater Foods: Carried at the latest Locked valuation of Mar 31, 2025; no Locked mark for Jun 30, 2025.',
    );
    expect(screen.getByTestId('stale-list')).not.toHaveTextContent('Latest Locked');
    const capital = screen.getByRole('table', { name: 'Capital activity' });
    expect(capital).toHaveTextContent('Capital call');
    expect(within(capital).getByText('Reviewed')).toBeVisible();

    expect(screen.getByTestId('commentary')).toHaveTextContent('3 active positions');
    expect(screen.getByTestId('commentary-source')).toHaveTextContent(
      'Written by a fixed template from the figures above.',
    );
    expect(screen.queryByText('AI draft')).toBeNull();
    expect(screen.getByTestId('footnotes').querySelectorAll('li')).toHaveLength(2);
    expect(
      screen.getByText(
        /An issued report keeps a workbook and a PDF\. Word and PowerPoint files are made for a client package once it is approved\./,
      ),
    ).toHaveClass('pb-no-print');
    // The rules version reads as the other pages say it, not as a build number.
    expect(
      screen.getByText(
        /^Figures use calculation rules version 0\.1\.0 and cover the positions you are entitled to see\./,
      ),
    ).toHaveClass('pb-report-source');

    const order = [
      'By vehicle',
      'Movers',
      'Stale valuations',
      'Capital activity',
      'Pipeline',
      'Schedule of investments',
      'Commentary',
      'Footnotes',
    ].map((name) => screen.getByRole('heading', { name: new RegExp(`^${name}`) }));
    for (let i = 1; i < order.length; i++) {
      expect(
        order[i - 1]!.compareDocumentPosition(order[i]!) & Node.DOCUMENT_POSITION_FOLLOWING,
      ).toBeTruthy();
    }
  });

  it('gives the period end and the as-of date apart when they differ, and the latest Locked date when the footnote does not name it', async () => {
    const base = weeklyReportFixture();
    const stale = base.staleValuations[0]!;
    mockApi({
      '/api/v1/reports/weekly': {
        body: weeklyReportFixture({
          asOf: '2025-07-04',
          staleValuations: [{ ...stale, footnote: 'Carried at an earlier Locked valuation.' }],
        }),
      },
    });
    render(withQueries(<WeeklyReportPage />));
    await screen.findByTestId('weekly-tiles');
    expect(
      [...screen.getByTestId('weekly-header').querySelectorAll('.pb-meta-list > span')].map(
        (item) => item.textContent,
      ),
    ).toEqual(['Period Jun 30, 2025', 'As of Jul 4, 2025', 'Prepared for Viewer One']);
    expect(screen.getByTestId('stale-list')).toHaveTextContent(
      'PB-0015 Tidewater Foods: Carried at an earlier Locked valuation. Latest Locked Mar 31, 2025.',
    );
  });

  it('shows empty states for no movers and no capital activity, and the AI draft badge when flagged', async () => {
    mockApi({
      '/api/v1/reports/weekly': {
        body: weeklyReportFixture({
          movers: [],
          capitalActivity: [],
          staleValuations: [],
          commentary: { paragraphs: ['Drafted.'], source: 'mock_assistant', aiDraft: true },
        }),
      },
    });
    render(withQueries(<WeeklyReportPage />));
    expect(await screen.findByTestId('movers-empty')).toHaveTextContent('No movers');
    expect(screen.getByTestId('capital-empty')).toHaveTextContent('No capital activity');
    expect(screen.getByText('All current')).toBeVisible();
    expect(screen.getByText('AI draft')).toBeVisible();
    expect(screen.queryByTestId('commentary-source')).toBeNull();
  });

  it('does not call the values of an empty portfolio current', async () => {
    const full = weeklyReportFixture();
    mockApi({
      '/api/v1/reports/weekly': {
        body: weeklyReportFixture({
          summary: { ...full.summary, activeInvestments: 0 },
          staleValuations: [],
        }),
      },
    });
    render(withQueries(<WeeklyReportPage />));
    expect(await screen.findByTestId('stale-none')).toHaveTextContent('No active position');
    expect(screen.queryByText('All current')).toBeNull();
    expect(screen.queryByText(/Every active position/)).toBeNull();
  });

  it('says how far past due an open notice is, under its date, until the money moves', async () => {
    mockApi({
      '/api/v1/reports/weekly': {
        body: weeklyReportFixture({
          capitalActivity: [
            notice({ dueDate: '2025-06-20', daysToDue: -10 }),
            notice({ id: uuid(702), state: 'Reconciled', dueDate: '2025-05-31', daysToDue: -30 }),
          ],
        }),
      },
    });
    render(withQueries(<WeeklyReportPage />));
    const capital = await screen.findByRole('table', { name: 'Capital activity' });
    const overdue = within(capital).getByText('Overdue by 10 days');
    expect(overdue).toHaveClass('pb-badge-bad');
    expect(overdue.closest('td')).toHaveTextContent('Jun 20, 2025Overdue by 10 days');
    // A settled notice keeps its date and raises no alert.
    expect(within(capital).queryByText('Overdue by 30 days')).toBeNull();
    expect(within(capital).getByText('May 31, 2025')).toBeVisible();
  });

  it('keeps its title and tabs while the report loads and when it cannot be shown', async () => {
    mockApi({ '/api/v1/reports/weekly': { status: 403, title: 'Forbidden' } });
    render(withQueries(<WeeklyReportPage />));
    expect(
      screen.getByRole('heading', { level: 1, name: 'Weekly portfolio report' }),
    ).toBeVisible();
    expect(screen.getByRole('navigation', { name: 'Reporting' })).toBeVisible();
    expect(
      await screen.findByText('The weekly report is not available to your role'),
    ).toBeVisible();
    expect(
      screen.getByRole('heading', { level: 1, name: 'Weekly portfolio report' }),
    ).toBeVisible();
    expect(screen.getByRole('navigation', { name: 'Reporting' })).toBeVisible();
  });
});

describe('clients page and client look-through', () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('parses its fixture with the contract', () => {
    expect(() => clientList.parse(clientListFixture())).not.toThrow();
  });

  it('names a prospect with the way to its page, and gives it no card of figures', async () => {
    const list = clientListFixture();
    const [client] = list.items;
    if (client === undefined) throw new Error('there is a client');
    const none = { ...client, vehicles: [], ownCommitments: [] };
    const items = [
      client,
      { ...none, id: '10000000-0000-4000-8000-000000000052', status: 'client_status.prospect' },
      // A client without a commitment yet is a client.
      { ...none, id: '10000000-0000-4000-8000-000000000053', status: 'client_status.client' },
    ];
    mockApi({ '/api/v1/clients': { body: { ...list, items } } });
    render(withQueries(<ClientsPage />));
    expect(await screen.findByTestId('clients-asof')).toHaveTextContent('2 entitled clients');
    expect(document.querySelectorAll('section[data-testid^="client-1000"]')).toHaveLength(2);
    const others = screen.getByTestId('clients-without-figures');
    expect(others).toHaveTextContent('Prospects and former clients: Client Alpha Pension.');
  });

  it('renders a card per client with tiles and the vehicle table', async () => {
    mockApi({ '/api/v1/clients': { body: clientListFixture() } });
    render(withQueries(<ClientsPage />));
    expect(screen.getByRole('navigation', { name: 'Reporting' })).toHaveTextContent('Clients');
    // The date and the count as two items of the row under the tabs, the scope under them.
    const asOf = await screen.findByTestId('clients-asof');
    expect(
      [...asOf.querySelectorAll('.pb-page-context-items > span')].map((s) => s.textContent),
    ).toEqual(['As of Jun 30, 2025', '1 entitled client']);
    const card = screen.getByTestId('client-10000000-0000-4000-8000-000000000051');
    expect(card).toHaveTextContent('Client Alpha Pension');
    expect(within(card).getByText('Quarterly reporting \u00B7 Gross, Net')).toBeVisible();
    expect(within(card).getByRole('group', { name: 'Commitment' })).toHaveTextContent('$35.0M');
    // Why the totals are missing is said once under the strip; each missing total points to it.
    const why = 'Totals not calculable. Beach Credit Partners: no ownership share on record.';
    expect(within(card).getAllByText(why)).toHaveLength(1);
    for (const name of ['Invested share', 'Distributions share', 'NAV share', 'Gross MOIC']) {
      const tile = within(card).getByRole('group', { name });
      expect(tile).toHaveTextContent(/^[^]*-$/);
      expect(tile).toHaveAccessibleDescription(why);
    }
    expect(within(card).getByRole('group', { name: 'Commitment' })).not.toHaveAttribute(
      'aria-describedby',
    );
    // No tile repeats the reason under its own figure.
    expect(card.querySelectorAll('.pb-stat-hint')).toHaveLength(0);
    expect(screen.getByTestId('clients-asof')).toHaveTextContent(
      'cover the positions visible to you',
    );
    const table = within(card).getByRole('table', { name: 'Client Alpha Pension vehicles' });
    expect(
      within(table)
        .getAllByRole('columnheader')
        .map((th) => th.textContent),
    ).toEqual([
      'Vehicle',
      'Commitment',
      'Closing no.',
      'Ownership',
      'Invested share',
      'Distributions share',
      'NAV share',
      'Gross MOIC',
    ]);
    const rows = within(table).getAllByRole('row');
    expect(rows[1]).toHaveTextContent('25.0%');
    expect(rows[1]).toHaveTextContent('$7.5M');
    expect(within(rows[1]!).getByText('Co invest fund')).toHaveClass('pb-cell-sub');
    // The credit vehicle has no ownership yet: every share shows the placeholder, never a zero,
    // and the row that leaves the totals out says why on each placeholder.
    const dashes = within(rows[2]!).getAllByText('-');
    expect(dashes).toHaveLength(5);
    for (const dash of dashes) {
      expect(dash).toHaveAttribute('title', 'Not calculable: no ownership share on record.');
      expect(dash).toHaveTextContent('- Not calculable: no ownership share on record.');
    }
    // How a share is worked out is said once, after the last client.
    const note = screen.getByText(
      "Shares are the vehicle's pooled figures times the client's ownership percentage.",
    );
    expect(card.compareDocumentPosition(note) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('is in US dollars, and says which vehicle is kept in another currency and what waits for a rate', async () => {
    const list = clientListFixture();
    const [client] = list.items;
    const [first, second] = client?.vehicles ?? [];
    if (client === undefined || first === undefined || second === undefined)
      throw new Error('the fixture has two vehicles');
    const day = [{ currency: 'EUR', days: ['2025-06-30'] }];
    const vehicles = [
      {
        ...first,
        commitment: null,
        converted: { from: 'EUR', open: ['committed' as const], ratesMissing: day },
      },
      second,
    ];
    const totals = { ...client.totals, commitment: null };
    mockApi({
      '/api/v1/clients': { body: { ...list, items: [{ ...client, vehicles, totals }] } },
    });
    render(withQueries(<ClientsPage />));
    expect(await screen.findByTestId('clients-asof')).toHaveTextContent('In US dollars');
    const card = screen.getByTestId('client-10000000-0000-4000-8000-000000000051');
    const [, row] = within(card).getAllByRole('row');
    expect(row).toHaveTextContent('Co invest fund. Kept in EUR');
    expect(within(row!).getAllByRole('cell')[1]).toHaveTextContent(
      '- No exchange rate for EUR on Jun 30, 2025',
    );
    const total = within(card).getByRole('group', { name: 'Commitment' });
    expect(total).toHaveTextContent(/-/);
    expect(total).toHaveTextContent('no exchange rate for EUR on Jun 30, 2025');
  });

  it('says which positions leave a share open, not that the client has none', async () => {
    const list = clientListFixture();
    const [client] = list.items;
    const [first, second] = client?.vehicles ?? [];
    if (client === undefined || first === undefined || second === undefined)
      throw new Error('the fixture has two vehicles');
    mockApi({
      '/api/v1/clients': {
        body: {
          ...list,
          items: [
            {
              ...client,
              // Every value is there, so the client has a NAV: only the others are open.
              totals: { ...client.totals, nav: '19860000' },
              vehicles: [
                {
                  ...first,
                  invested: null,
                  distributions: null,
                  grossMoic: null,
                  positions: 4,
                  coverage: {
                    withoutValue: 0,
                    withoutPayments: 1,
                    withoutDistributions: 0,
                    withoutDates: 2,
                    multiplesOver: {
                      count: 3,
                      invested: '14700000',
                      distributions: '780000',
                      nav: '18360000',
                      dpi: '0.0530612245',
                      rvpi: '1.2489795918',
                      tvpi: '1.3020408163',
                      grossMoic: '1.3020408163',
                    },
                    irrOver: { count: 1, grossIrr: '0.2', irrFlag: null },
                  },
                },
                // A share is set, and the vehicle holds nothing yet.
                { ...second, ownershipPct: '0.5' },
              ],
            },
          ],
        },
      },
    });
    render(withQueries(<ClientsPage />));
    const card = await screen.findByTestId('client-10000000-0000-4000-8000-000000000051');
    // No IRR is on the page, so none is said of the others.
    const reason =
      '1 of 4 positions has payments missing from the record. The other 3: $14.7M invested, $0.8M distributed, NAV of $18.4M and gross MOIC of 1.30x.';
    expect(within(card).getByRole('group', { name: 'Invested share' })).toHaveAccessibleDescription(
      `Invested share, distributions share and gross MOIC not calculable. Beach Co-Invest Fund I: ${reason} Beach Credit Partners: no position with figures on record.`,
    );
    const nav = within(card).getByRole('group', { name: 'NAV share' });
    expect(nav).toHaveTextContent('$19.9M');
    expect(nav).not.toHaveAccessibleDescription();
    const table = within(card).getByRole('table', { name: 'Client Alpha Pension vehicles' });
    const [, one, two] = within(table).getAllByRole('row');
    expect(
      within(one!)
        .getAllByRole('cell')
        .slice(3)
        .map((cell) => cell.textContent),
    ).toEqual([
      '25.0%',
      `- Not calculable: ${reason}`,
      `- Not calculable: ${reason}`,
      '$10.0M',
      `- Not calculable: ${reason}`,
    ]);
    expect(within(two!).getAllByRole('cell').at(-1)).toHaveTextContent(
      '- Not calculable: no position with figures on record.',
    );
  });
  it("lists a client's own commitments under its vehicles, and says that no figure counts them", async () => {
    const list = clientListFixture();
    const own = commitmentFixture({
      sponsorFundName: 'Sample Harvest Fund II',
      sponsorName: 'Kelpwood Capital Partners',
      vehicleName: 'Beach Primary Program',
      clientName: 'Client Alpha Pension',
      nav: '7000000',
      navDate: '2025-03-31',
      navSource: 'schedule',
      markReason: null,
    });
    list.items = list.items.map((client) => ({ ...client, ownCommitments: [own] }));
    expect(() => clientList.parse(list)).not.toThrow();
    mockApi({ '/api/v1/clients': { body: list } });
    const { unmount } = render(withQueries(<ClientLookThrough />));
    const table = await screen.findByRole('table', {
      name: "Client Alpha Pension's own commitments",
    });
    const cells = within(table).getAllByRole('cell');
    expect(cells[0]).toHaveTextContent(/^Sample Harvest Fund IIBeach Primary Program$/);
    expect(cells.slice(1, 6).map((cell) => cell.textContent)).toEqual([
      '$25.0MMar 31, 2015',
      '$22.8M',
      '$3.8M',
      '$2.2M',
      '$7.0MStated for Mar 31, 2025, holdings schedule',
    ]);
    // It has no share of a vehicle in them, so the strip above is not their total.
    expect(
      screen.getByText(
        'Made for this client alone. None of the figures above counts these commitments.',
      ),
    ).toBeInTheDocument();
    unmount();
    mockApi({ '/api/v1/clients': { body: clientListFixture() } });
    render(withQueries(<ClientLookThrough />));
    await screen.findByRole('table', { name: 'Client Alpha Pension vehicles' });
    expect(screen.queryByText('Own commitments')).not.toBeInTheDocument();
  });

  /** A client with one vehicle, whose figures are open but for its NAV where `nav` is given. */
  function mockOpenVehicle(
    nav: string | null,
    positions: number,
    open: { withoutValue?: number; withoutPayments?: number },
  ) {
    const list = clientListFixture();
    const [client] = list.items;
    const [first] = client?.vehicles ?? [];
    if (client === undefined || first === undefined) throw new Error('the fixture has a vehicle');
    const figures = { invested: null, distributions: null, nav, grossMoic: null };
    const coverage = {
      withoutValue: 0,
      withoutPayments: 0,
      withoutDistributions: 0,
      withoutDates: 0,
      multiplesOver: null,
      irrOver: null,
      ...open,
    };
    const vehicles = [{ ...first, ...figures, positions, coverage }];
    const totals = { ...client.totals, ...figures };
    mockApi({
      '/api/v1/clients': { body: { ...list, items: [{ ...client, totals, vehicles }] } },
    });
  }

  it('goes on in the same sentence where the one position of a vehicle leaves a share open', async () => {
    mockOpenVehicle('9930000', 1, { withoutPayments: 1 });
    render(withQueries(<ClientsPage />));
    const card = await screen.findByTestId('client-10000000-0000-4000-8000-000000000051');
    const [, row] = within(card).getAllByRole('row');
    expect(within(row!).getAllByRole('cell')[4]).toHaveTextContent(
      '- Not calculable: the one position has payments missing from the record.',
    );
    // Under the strip the reason begins its own sentence.
    expect(within(card).getByRole('group', { name: 'Invested share' })).toHaveAccessibleDescription(
      'Invested share, distributions share and gross MOIC not calculable. Beach Co-Invest Fund I: The one position has payments missing from the record.',
    );
  });

  it('says that no contribution is on record where nobody has paid into a vehicle yet', async () => {
    mockOpenVehicle(null, 2, { withoutValue: 2 });
    render(withQueries(<ClientsPage />));
    const card = await screen.findByTestId('client-10000000-0000-4000-8000-000000000051');
    expect(within(card).getByRole('group', { name: 'Invested share' })).toHaveAccessibleDescription(
      'Totals not calculable. Beach Co-Invest Fund I: 2 of 2 positions have no Locked valuation and 2 have no contribution on record.',
    );
  });

  it('says who can see client data when the list is empty', async () => {
    mockApi({ '/api/v1/clients': { body: clientListFixture({ items: [] }) } });
    render(withQueries(<ClientLookThrough />));
    const empty = await screen.findByTestId('clients-empty');
    expect(empty).toHaveTextContent('No entitled clients');
    expect(empty).toHaveTextContent(
      'Client data is visible to operations, the investment team (the deal team and approvers) and auditors, and to the investor relations users entitled to each client',
    );
  });

  it('degrades to a not-available state on 501 and to the entitlement state on 403', async () => {
    mockApi({ '/api/v1/clients': { status: 501, title: 'Not implemented' } });
    const first = render(withQueries(<ClientLookThrough />));
    expect(await screen.findByText('Client look-through is not available yet')).toBeVisible();
    first.unmount();
    vi.restoreAllMocks();
    mockApi({ '/api/v1/clients': { status: 403, title: 'Forbidden' } });
    render(withQueries(<ClientLookThrough />));
    expect(await screen.findByText('No entitled clients')).toBeVisible();
  });
});
