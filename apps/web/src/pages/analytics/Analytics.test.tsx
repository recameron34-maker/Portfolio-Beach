import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { InvestmentSummary } from '@pb/contracts';
import { failing, mockApi, ok } from '../../test/api-mock.js';
import {
  analyticsFixture,
  COVERAGE_LINE,
  CREDIT_BUCKET,
  CV_BUCKET,
  ID,
  investmentFixture,
  investmentPageFixture,
  coverageFixture,
  openPooledFixture,
  openPositions,
  owedOnASaleFixture,
  performanceFixture,
  reasonsIn,
} from '../../test/fixtures.js';
import { NO_RATE } from '../../test/fixtures-currency.js';
import { renderWithQuery } from '../../test/render.js';
import {
  ClientAnalyticsTab,
  CreditTab,
  ExposureTab,
  PerformanceAnalyticsTab,
  RealizationsTab,
} from './Analytics.js';

vi.mock('@tanstack/react-router', async () =>
  (await import('../../test/router-mock.js')).routerMock(),
);

const ANALYTICS = '/api/v1/analytics/summary';
const CREDIT = '/api/v1/investments?limit=100&dealType=deal_type.private_credit';
const REALIZED = '/api/v1/investments?limit=100&active=false';

const creditInvestment = () =>
  investmentFixture({
    id: ID.inv2,
    investmentNumber: 'INV-0013',
    companyName: 'Summit Services Co',
    sponsorFundName: 'Oysterbed Credit Fund I',
    vehicleName: 'Beach Credit Partners I',
    dealType: 'deal_type.private_credit',
    invested: '9937711.38',
    distributions: '2066965.86',
    nav: '9859053.48',
    grossMoic: '1.2000770483',
    grossIrr: '0.0310800657',
  });

/** What the realized positions show under a heading, one text a position. */
const realizedColumn = (head: string): (string | null | undefined)[] => {
  const table = screen.getByRole('table', { name: 'Realized positions' });
  const at = within(table)
    .getAllByRole('columnheader')
    .findIndex((h) => h.textContent === head);
  return within(table)
    .getAllByRole('row')
    .slice(1)
    .map((row) => within(row).getAllByRole('cell')[at]?.textContent);
};

describe('analytics tabs', () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('exposure: bars and a table for the chosen dimension, plus NAV by vehicle and deal type', async () => {
    mockApi({ [ANALYTICS]: ok(analyticsFixture()) });
    renderWithQuery(<ExposureTab />);
    expect(await screen.findByRole('group', { name: 'NAV by sector' })).toBeInTheDocument();
    expect(screen.getByRole('group', { name: 'Invested by sector' })).toBeInTheDocument();
    const table = screen.getByRole('table', { name: 'Exposure by sector' });
    expect(within(table).getByText('Energy transition')).toBeInTheDocument();
    expect(within(table).getByText('27.0%')).toBeInTheDocument();
    expect(within(table).getByText('$125.1M')).toBeInTheDocument();

    // Drawn from the summary's own breakdown: the browser fetches no positions to sum.
    const stacked = await screen.findByRole('group', { name: 'NAV by vehicle and deal type' });
    expect(
      within(stacked).getByRole('img', {
        name: 'Beach CV Opportunities I: Continuation vehicle (single asset) $105.9M',
      }),
    ).toBeInTheDocument();
    expect(
      within(stacked).getByRole('img', { name: 'Beach Credit Partners I: Direct loan $18.8M' }),
    ).toBeInTheDocument();
    expect(screen.getByRole('list', { name: 'Legend' })).toHaveTextContent('Direct loan');
    expect(screen.queryByText(/no Locked valuation and/)).not.toBeInTheDocument();
    const requested = vi
      .mocked(fetch)
      .mock.calls.map(([input]) =>
        typeof input === 'string' ? input : input instanceof URL ? input.href : input.url,
      );
    expect(requested.some((url) => url.includes('/api/v1/investments'))).toBe(false);

    // The grouping is one choice of six, side by side, in the row under the tabs.
    const groupBy = screen.getByRole('group', { name: 'Group by' });
    expect(
      within(groupBy)
        .getAllByRole('button')
        .map((b) => b.textContent),
    ).toEqual(['Sector', 'Geography', 'Deal type', 'Vehicle', 'Sponsor', 'Vintage']);
    expect(within(groupBy).getByRole('button', { name: 'Sector' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await userEvent.click(within(groupBy).getByRole('button', { name: 'Vehicle' }));
    expect(within(groupBy).getByRole('button', { name: 'Vehicle' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    expect(await screen.findByRole('group', { name: 'NAV by vehicle' })).toBeInTheDocument();
    expect(screen.getByRole('table', { name: 'Exposure by vehicle' })).toHaveTextContent(
      'Beach CV Opportunities I',
    );
  });

  it('exposure: is in US dollars throughout, with a cut by currency where a position is kept in another', async () => {
    const summary = analyticsFixture();
    const cut = (key: string, nav: string, more = {}) => ({
      ...CV_BUCKET,
      key,
      label: key,
      nav,
      ...more,
    });
    const currency = [
      cut('USD', '105893922.44'),
      cut('EUR', '13310000', { count: 2, withoutRate: 1 }),
    ];
    mockApi({
      [ANALYTICS]: ok({ ...summary, exposures: { ...summary.exposures, currency } }),
    });
    renderWithQuery(<ExposureTab />);
    const groupBy = await screen.findByRole('group', { name: 'Group by' });
    expect(document.querySelector('.pb-page-context')).toHaveTextContent('In US dollars');
    await userEvent.click(within(groupBy).getByRole('button', { name: 'Currency' }));
    const table = await screen.findByRole('table', { name: 'Exposure by currency' });
    const euros = within(table).getByText('EUR').closest('tr')!;
    // The value of one of the two waits for a rate, so that sum says how many it is over; what
    // was paid in is known for both, and the sum beside it says nothing.
    expect(euros).toHaveTextContent('EUR2$75.4M$13.3M1 of 2 positions');
    expect(within(table).getByText('USD').closest('tr')).toHaveTextContent('$105.9M');
    // Without a position in another currency there is no such cut, and no word of dollars.
    cleanup();
    vi.restoreAllMocks();
    mockApi({ [ANALYTICS]: ok(summary) });
    renderWithQuery(<ExposureTab />);
    await screen.findByRole('group', { name: 'Group by' });
    expect(screen.queryByRole('button', { name: 'Currency' })).not.toBeInTheDocument();
    expect(document.querySelector('.pb-page-context')).not.toHaveTextContent('In US dollars');
  });

  it('exposure: says why a sum is open that every position waits for a rate in, and what the bars leave out', async () => {
    const summary = analyticsFixture();
    const open = {
      ...CV_BUCKET,
      invested: null,
      nav: null,
      navShare: null,
      withoutRate: 1,
      investedWithoutRate: 1,
    };
    mockApi({
      [ANALYTICS]: ok({
        ...summary,
        exposures: {
          ...summary.exposures,
          currency: [open],
          sector: [{ ...open, label: 'Software' }],
          vehicle: [{ ...open, key: ID.vehicle1, label: 'Beach CV Opportunities I' }],
          vehicleByDealType: [
            { key: ID.vehicle1, label: 'Beach CV Opportunities I', segments: [open] },
          ],
        },
      }),
    });
    renderWithQuery(<ExposureTab />);
    const table = await screen.findByRole('table', { name: 'Exposure by sector' });
    const why = 'No exchange rate on record for these amounts';
    expect(reasonsIn(table, 'Software')).toEqual({
      Invested: why,
      NAV: why,
      'Share of NAV': why,
    });
  });

  it('exposure: says what the figures are over once, under the tabs, and titles the one-chart section with its chart', async () => {
    mockApi({ [ANALYTICS]: ok(analyticsFixture()) });
    const { container } = renderWithQuery(<ExposureTab />);
    await screen.findByRole('group', { name: 'NAV by sector' });
    const context = container.querySelector('.pb-page-context');
    expect(context).not.toBeNull();
    expect(
      [...context!.querySelectorAll('.pb-page-context-items > span')].map((s) => s.textContent),
    ).toEqual(['As of Jun 30, 2025', '2 active positions', 'Locked marks, with cash since']);
    expect(context).toContainElement(screen.getByRole('group', { name: 'Group by' }));
    // No section title on the page repeats the tab's name; the tab is still a heading for a
    // reader who moves by headings, so the charts and the table under it have an entry.
    const tabHeading = screen.getByRole('heading', { level: 2, name: 'Exposure' });
    expect(tabHeading).toHaveClass('pb-visually-hidden');
    expect(context).toContainElement(tabHeading);
    // The date is said only there.
    expect(screen.getAllByText(/As of Jun 30, 2025/)).toHaveLength(1);
    // The section that holds only the vehicles chart takes the chart's title as its own.
    expect(
      screen.getByRole('heading', { level: 2, name: 'NAV by vehicle and deal type' }),
    ).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Vehicles' })).toBeNull();
  });

  it('exposure: says what of the NAV is still owed on sales, which add no position and nothing invested', async () => {
    mockApi({ [ANALYTICS]: ok(owedOnASaleFixture()) });
    const { container } = renderWithQuery(<ExposureTab />);
    await screen.findByRole('group', { name: 'NAV by sector' });
    expect(container.querySelector('.pb-page-context-note')).toHaveTextContent(
      'NAV includes $1.4M still owed on sales. Positions and invested capital are of the active positions.',
    );
  });

  it('exposure: on a phone the grouping is a list named Group by', async () => {
    vi.stubGlobal('matchMedia', (query: string) => ({
      matches: query === '(max-width: 760px)',
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
    }));
    try {
      mockApi({ [ANALYTICS]: ok(analyticsFixture()) });
      renderWithQuery(<ExposureTab />);
      const list = await screen.findByRole('combobox', { name: 'Group by' });
      expect(screen.queryByRole('group', { name: 'Group by' })).toBeNull();
      await userEvent.click(list);
      await userEvent.click(await screen.findByRole('option', { name: 'Vehicle' }));
      expect(await screen.findByRole('group', { name: 'NAV by vehicle' })).toBeInTheDocument();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('exposure: stacks each vehicle in the API order and notes positions without a Locked valuation', async () => {
    const coInvest = {
      key: 'deal_type.co_invest_equity',
      label: 'Co-investment (equity)',
      count: 1,
      invested: '6900000.00',
      nav: '27400000.00',
      navShare: '0.06',
      withoutValue: 0,
      withoutPayments: 0,
    };
    const cv = { ...CV_BUCKET, invested: '68453708.54', nav: '78493922.44', navShare: '0.17' };
    const base = analyticsFixture();
    mockApi({
      [ANALYTICS]: ok(
        analyticsFixture({
          activeInvestments: 4,
          exposures: {
            ...base.exposures,
            dealType: [CV_BUCKET, coInvest, CREDIT_BUCKET],
            vehicleByDealType: [
              { key: ID.vehicle1, label: 'Beach CV Opportunities I', segments: [cv, coInvest] },
              { key: ID.vehicle2, label: 'Beach Credit Partners I', segments: [CREDIT_BUCKET] },
            ],
          },
        }),
      ),
    });
    renderWithQuery(<ExposureTab />);
    const stacked = await screen.findByRole('group', { name: 'NAV by vehicle and deal type' });
    expect(
      within(stacked).getByRole('img', {
        name: 'Beach CV Opportunities I: $105.9M in total, Continuation vehicle (single asset) $78.5M, Co-investment (equity) $27.4M',
      }),
    ).toBeInTheDocument();
    const legend = within(screen.getByRole('list', { name: 'Legend' })).getAllByRole('listitem');
    expect(legend.map((item) => item.textContent)).toEqual([
      'Continuation vehicle (single asset)',
      'Co-investment (equity)',
      'Direct loan',
    ]);
    // Four active positions, three with a Locked valuation in the breakdown.
    expect(
      screen.getByText('1 active position has no Locked valuation and is not included.'),
    ).toBeInTheDocument();
  });

  it('exposure: says of a position left out of the bars that its value has no exchange rate', async () => {
    const base = analyticsFixture();
    const [first, ...others] = base.exposures.vehicle;
    const waiting = (withoutRate: number, withoutValue = 0) =>
      ok(
        analyticsFixture({
          activeInvestments: base.activeInvestments + withoutRate + withoutValue,
          exposures: {
            ...base.exposures,
            vehicle: [{ ...first!, withoutRate, withoutValue }, ...others],
          },
        }),
      );
    const said = async (answer: ReturnType<typeof waiting>): Promise<string | null> => {
      cleanup();
      vi.restoreAllMocks();
      mockApi({ [ANALYTICS]: answer });
      renderWithQuery(<ExposureTab />);
      return (await screen.findByText(/not included\.$/)).textContent;
    };
    expect(await said(waiting(1))).toBe(
      '1 active position has no exchange rate for its value and is not included.',
    );
    expect(await said(waiting(2))).toBe(
      '2 active positions have no exchange rate for their value and are not included.',
    );
    expect(await said(waiting(1, 1))).toBe(
      '2 active positions have no Locked valuation or exchange rate and are not included.',
    );
  });

  it('exposure: says beside a sum how many of its positions it is over, and what the page leaves out', async () => {
    const base = analyticsFixture();
    const open = { withoutValue: 0, withoutPayments: 0 };
    mockApi({
      [ANALYTICS]: ok(
        analyticsFixture({
          activeInvestments: 9,
          exposures: {
            ...base.exposures,
            sector: [
              {
                key: 'unknown',
                label: 'Not recorded',
                count: 6,
                invested: '18500000',
                nav: '26700000',
                navShare: '0.6',
                withoutValue: 1,
                withoutPayments: 2,
              },
              // Nobody gives the cost of the one, nor a value of the other.
              {
                ...open,
                key: 'sector.healthcare',
                label: 'Healthcare',
                count: 1,
                invested: null,
                nav: '17800000',
                navShare: '0.4',
                withoutPayments: 1,
              },
              {
                ...open,
                key: 'sector.consumer',
                label: 'Consumer',
                count: 1,
                invested: '7000000',
                nav: null,
                navShare: null,
                withoutValue: 1,
              },
              // Signed, and nothing paid in yet.
              {
                ...open,
                key: 'sector.industrials',
                label: 'Industrials',
                count: 1,
                invested: null,
                nav: null,
                navShare: null,
                withoutValue: 1,
              },
            ],
          },
        }),
      ),
    });
    renderWithQuery(<ExposureTab />);
    const table = await screen.findByRole('table', { name: 'Exposure by sector' });
    const cellsOf = (name: string) =>
      within(within(table).getByText(name).closest('tr')!).getAllByRole('cell').slice(2);
    expect(cellsOf('Not recorded').map((c) => c.textContent)).toEqual([
      '$18.5M4 of 6 positions',
      '$26.7M5 of 6 positions',
      '60.0%',
    ]);
    expect(cellsOf('Healthcare').map((c) => c.textContent)).toEqual([
      '- Payments missing from the record',
      '$17.8M',
      '40.0%',
    ]);
    expect(cellsOf('Consumer').map((c) => c.textContent)).toEqual([
      '$7.0M',
      '- No Locked valuation',
      '- No Locked valuation',
    ]);
    expect(cellsOf('Industrials').map((c) => c.textContent)).toEqual([
      '- No contribution on record',
      '- No Locked valuation',
      '- No Locked valuation',
    ]);
    expect(screen.getByTestId('exposure-left-out')).toHaveTextContent(
      '3 active positions have no Locked valuation, so they are in no NAV here. 3 active positions have payments missing from the record, so they are in no invested figure here.',
    );
    // With every position in every sum there is nothing to say.
    cleanup();
    vi.restoreAllMocks();
    mockApi({ [ANALYTICS]: ok(base) });
    renderWithQuery(<ExposureTab />);
    await screen.findByRole('table', { name: 'Exposure by sector' });
    expect(screen.queryByTestId('exposure-left-out')).toBeNull();
  });

  it('exposure: says so when no active position has a Locked valuation', async () => {
    const base = analyticsFixture();
    const sector = base.exposures.sector
      .slice(0, 1)
      .map((b) => ({ ...b, nav: null, navShare: null, withoutValue: b.count }));
    mockApi({
      [ANALYTICS]: ok(
        analyticsFixture({ exposures: { ...base.exposures, sector, vehicleByDealType: [] } }),
      ),
    });
    renderWithQuery(<ExposureTab />);
    expect(await screen.findByText('No Locked valuations')).toBeInTheDocument();
    expect(
      screen.queryByRole('group', { name: 'NAV by vehicle and deal type' }),
    ).not.toBeInTheDocument();
    // No group is the largest of groups that have no value.
    expect(screen.getByTestId('exposure-nav')).toHaveTextContent(
      'NAV by sector across 1 bucket; no active position has a Locked valuation.',
    );
    expect(screen.getByTestId('exposure-invested')).toHaveTextContent(
      'Invested capital by sector across 1 bucket.',
    );
  });

  it('performance: says which positions have no payments in the flows by year', async () => {
    const summary = analyticsFixture();
    const coverage = coverageFixture({ withoutDates: 30, withoutPayments: 3 });
    mockApi({
      [ANALYTICS]: ok({ ...summary, totals: openPooledFixture({ count: 40, coverage }) }),
    });
    renderWithQuery(<PerformanceAnalyticsTab />);
    expect(await screen.findByTestId('flows-left-out')).toHaveTextContent(
      'Only dated payments are in these figures. 30 positions have payments known only as totals, without their dates, and 3 positions have payments missing from the record.',
    );
    // A sale whose money is not on record: what was paid in is there, what came back is not.
    cleanup();
    vi.restoreAllMocks();
    const sale = coverageFixture({ withoutPayments: 0, withoutDistributions: 1 });
    mockApi({
      [ANALYTICS]: ok({ ...summary, totals: openPooledFixture({ count: 40, coverage: sale }) }),
    });
    renderWithQuery(<PerformanceAnalyticsTab />);
    expect(await screen.findByTestId('flows-left-out')).toHaveTextContent(
      'Only dated payments are in these figures. 1 position has no figure for what was received.',
    );
    // With every payment on record there is nothing to say.
    cleanup();
    vi.restoreAllMocks();
    mockApi({ [ANALYTICS]: ok(summary) });
    renderWithQuery(<PerformanceAnalyticsTab />);
    expect(await screen.findByTestId('performance-contributions')).toBeInTheDocument();
    expect(screen.queryByTestId('flows-left-out')).not.toBeInTheDocument();
  });

  it('performance: leaves a year open for want of a rate, and the running total from then on, and names it', async () => {
    const summary = analyticsFixture();
    const years = [
      {
        period: '2021',
        contributions: '12000000',
        distributions: '0',
        net: '-12000000',
        cumulativeNet: '-12000000',
      },
      {
        period: '2022',
        contributions: '0',
        distributions: null,
        net: null,
        cumulativeNet: null,
        ratesMissing: NO_RATE,
      },
      {
        period: '2023',
        contributions: '0',
        distributions: '5000000',
        net: '5000000',
        cumulativeNet: null,
      },
    ];
    mockApi({ [ANALYTICS]: ok({ ...summary, flowsByYear: years }) });
    renderWithQuery(<PerformanceAnalyticsTab />);
    const table = await screen.findByRole('table', { name: 'Cash flows by year' });
    const rate = 'No exchange rate for EUR on Jun 30, 2022';
    expect(reasonsIn(table, '2021')).toEqual({});
    expect(reasonsIn(table, '2022')).toEqual({
      Distributions: rate,
      Net: rate,
      'Cumulative net': rate,
    });
    expect(reasonsIn(table, '2023')).toEqual({ 'Cumulative net': rate });
    expect(screen.getByTestId('flows-wait-for-rates')).toHaveTextContent(
      `${rate}. See what is missing.`,
    );
    expect(document.body.textContent).toContain(
      'Cumulative net cash flow is not calculable from 2022 on: no exchange rate for EUR on Jun 30, 2022.',
    );
  });

  it('performance: says which currency a large position is kept in, and what its figures wait for', async () => {
    const summary = analyticsFixture();
    const [first, second] = summary.topPositions;
    mockApi({
      [ANALYTICS]: ok({
        ...summary,
        topPositions: [
          { ...first!, converted: { from: 'EUR' } },
          {
            ...second!,
            grossMoic: null,
            distributions: null,
            converted: { from: 'GBP', open: ['received', 'irr'], ratesMissing: NO_RATE },
          },
        ],
      }),
    });
    renderWithQuery(<PerformanceAnalyticsTab />);
    const top = await screen.findByRole('table', { name: 'Largest positions' });
    expect(within(top).getByText('Ashby Renewables Group').closest('tr')).toHaveTextContent(
      'Kept in EUR',
    );
    expect(reasonsIn(top, 'Meridian Data Partners')).toEqual({
      'Gross MOIC': 'No exchange rate for EUR on Jun 30, 2022',
    });
  });

  it('performance: totals, the NAV series, flows by year and the largest positions', async () => {
    mockApi({ [ANALYTICS]: ok(analyticsFixture()) });
    renderWithQuery(<PerformanceAnalyticsTab />);
    const tiles = await screen.findByTestId('performance-tiles');
    expect(within(tiles).getByRole('group', { name: 'Invested' })).toHaveTextContent('$474.1M');
    expect(within(tiles).getByRole('group', { name: 'RVPI' })).toHaveTextContent('0.98x');
    expect(within(tiles).getByRole('group', { name: 'Gross IRR' })).toHaveTextContent('7.6%');
    expect(screen.getByRole('group', { name: 'NAV by quarter' })).toBeInTheDocument();
    expect(screen.getByRole('group', { name: 'Contributions by year' })).toBeInTheDocument();
    expect(screen.getByRole('group', { name: 'Distributions by year' })).toBeInTheDocument();
    expect(screen.getByRole('group', { name: 'Cumulative net cash flow' })).toBeInTheDocument();
    const flows = screen.getByRole('table', { name: 'Cash flows by year' });
    expect(within(flows).getByText('-$279.6M')).toBeInTheDocument();
    // So the years do not come to the Invested above: that has no fees in it.
    expect(screen.getByTestId('flows-count-fees')).toHaveTextContent(
      'The contributions of a year count fees and expenses too. Invested leaves them out.',
    );
    const top = screen.getByRole('table', { name: 'Largest positions' });
    // The section's title names its chart: the chart keeps its own title for its name and its
    // table view only, so the page does not say "Largest positions" twice over the bars.
    const largest = screen.getByTestId('performance-top-positions');
    expect(largest.querySelector('.pb-chart-title')).toHaveClass('pb-visually-hidden');
    expect(screen.getByRole('group', { name: 'NAV of the largest positions' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 2, name: /^Largest positions/ })).toHaveClass(
      'pb-section-header',
    );
    expect(within(top).getByRole('link', { name: 'Ashby Renewables Group' })).toHaveAttribute(
      'href',
      `/portfolio/${ID.inv3}`,
    );
    expect(within(top).getByText('17.0%')).toBeInTheDocument();
    expect(screen.getByRole('img', { name: 'Ashby Renewables Group: $79.1M' })).toBeInTheDocument();
  });

  it('performance: says what of the NAV is still owed on sales, and names the largest by their share of the NAV', async () => {
    mockApi({ [ANALYTICS]: ok(owedOnASaleFixture()) });
    renderWithQuery(<PerformanceAnalyticsTab />);
    const tiles = await screen.findByTestId('performance-tiles');
    const nav = within(tiles).getByRole('group', { name: 'NAV' });
    expect(nav).toHaveTextContent('$465.7M');
    expect(nav).toHaveTextContent('Includes $1.4M still owed on sales');
    expect(screen.getByTestId('performance-top-positions')).toHaveTextContent(/of NAV\./);
    expect(screen.getByTestId('performance-top-positions')).not.toHaveTextContent('active NAV');
  });

  it('performance: says which positions leave the figures open, and what the others come to', async () => {
    mockApi({ [ANALYTICS]: ok(analyticsFixture({ totals: openPooledFixture() })) });
    renderWithQuery(<PerformanceAnalyticsTab />);
    await screen.findByTestId('performance-tiles');
    expect(screen.getByTestId('coverage-note')).toHaveTextContent(COVERAGE_LINE);
  });

  it('performance: says why a large position has no multiple, and how many positions are in no share', async () => {
    const [valueAlone, costAlone, neverValued] = openPositions();
    // As the API gives it: a share is of the NAV of the positions that have a value.
    const half = (p: InvestmentSummary) => ({ ...p, navShare: '0.5' });
    mockApi({
      [ANALYTICS]: ok(
        analyticsFixture({
          active: openPooledFixture({ count: 5, coverage: coverageFixture({ withoutValue: 3 }) }),
          topPositions: [half(valueAlone!), half(costAlone!), { ...neverValued!, navShare: null }],
        }),
      ),
    });
    renderWithQuery(<PerformanceAnalyticsTab />);
    const top = await screen.findByRole('table', { name: 'Largest positions' });
    expect(reasonsIn(top, 'Trial Elm Software')).toEqual({
      'Gross MOIC': 'Payments missing from the record',
    });
    expect(reasonsIn(top, 'Trial Dune Foods')).toEqual({
      'Gross MOIC': 'What was received is not on record',
    });
    expect(reasonsIn(top, 'Trial Iris Tools')).toEqual({
      NAV: 'No Locked valuation',
      'Share of NAV': 'No Locked valuation',
      'Gross MOIC': 'No Locked valuation',
    });
    expect(
      screen.getByText('The largest position is Trial Elm Software at $27.4M, 50.0% of NAV.'),
    ).toBeVisible();
    expect(screen.getByTestId('largest-left-out')).toHaveTextContent(
      '3 active positions have no Locked valuation, so they are in no NAV here.',
    );
    // With a value of every position none is left out; of a NAV of zero there is no share.
    cleanup();
    vi.restoreAllMocks();
    const zero = { ...valueAlone!, nav: '0', navShare: null };
    mockApi({ [ANALYTICS]: ok(analyticsFixture({ topPositions: [zero] })) });
    renderWithQuery(<PerformanceAnalyticsTab />);
    const only = await screen.findByRole('table', { name: 'Largest positions' });
    expect(reasonsIn(only, 'Trial Elm Software')).toMatchObject({
      'Share of NAV': 'Not calculable: the NAV is zero',
    });
    expect(screen.queryByTestId('largest-left-out')).toBeNull();
  });

  it('performance: counts out of the shares only the positions whose value waits for a rate', async () => {
    const base = analyticsFixture();
    // Five positions wait for some rate or other, two of them for that of their value.
    const coverage = { ...coverageFixture({ withoutPayments: 0 }), withoutRate: 5 };
    const [first, ...others] = base.exposures.sector;
    const sector = [{ ...first!, withoutRate: 2 }, ...others];
    mockApi({
      [ANALYTICS]: ok(
        analyticsFixture({
          active: openPooledFixture({ count: 9, coverage: { ...coverage, ratesMissing: NO_RATE } }),
          exposures: { ...base.exposures, sector },
        }),
      ),
    });
    renderWithQuery(<PerformanceAnalyticsTab />);
    expect(await screen.findByTestId('largest-left-out')).toHaveTextContent(
      '2 active positions have a value in another currency with no exchange rate, so they are in no NAV here.',
    );
  });

  it('performance: says nothing of a top none of an empty portfolio', async () => {
    mockApi({ [ANALYTICS]: ok(analyticsFixture({ topPositions: [] })) });
    renderWithQuery(<PerformanceAnalyticsTab />);
    expect(await screen.findByText('No active positions')).toBeVisible();
    expect(screen.queryByText(/^Top 0/)).toBeNull();
  });

  it('performance: on a phone the largest positions hold the company, with its number under it', async () => {
    vi.stubGlobal('matchMedia', (query: string) => ({
      matches: query === '(max-width: 760px)',
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
    }));
    try {
      mockApi({ [ANALYTICS]: ok(analyticsFixture()) });
      renderWithQuery(<PerformanceAnalyticsTab />);
      const top = await screen.findByRole('table', { name: 'Largest positions' });
      expect(
        within(top)
          .getAllByRole('columnheader')
          .map((h) => h.textContent),
      ).toEqual(['Company', 'Vehicle', 'NAV', 'Share of NAV', 'Gross MOIC']);
      const row = within(top).getByRole('link', { name: 'Ashby Renewables Group' }).closest('tr');
      const identity = within(row!).getAllByRole('cell')[0]!;
      // The held first cell names the company; the number is its sub-line, not a column.
      expect(identity).toContainElement(
        within(top).getByRole('link', { name: 'Ashby Renewables Group' }),
      );
      expect(identity.querySelector('.pb-cell-sub')).toHaveTextContent(/^INV-\d{4}$/);
      expect(identity).toHaveClass('pb-col-text');
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('credit book: the positions table, and an empty state per position while performance is not implemented', async () => {
    mockApi({
      [CREDIT]: ok(investmentPageFixture([creditInvestment()])),
      [`/api/v1/investments/${ID.inv2}/performance`]: failing(
        501,
        `/api/v1/investments/${ID.inv2}/performance`,
      ),
    });
    renderWithQuery(<CreditTab />);
    const book = await screen.findByRole('table', { name: 'Credit positions' });
    // The book's table comes before the first section title: the tab's own heading leads to it.
    const tabHeading = screen.getByRole('heading', { level: 2, name: 'Credit book' });
    expect(tabHeading).toHaveClass('pb-visually-hidden');
    expect(
      tabHeading.compareDocumentPosition(book) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(within(book).getByRole('link', { name: 'Summit Services Co' })).toHaveAttribute(
      'href',
      `/portfolio/${ID.inv2}`,
    );
    // Funded and fair value are both $9.9M for this position.
    expect(within(book).getAllByText('$9.9M').length).toBeGreaterThan(0);
    expect(within(book).getByText('3.1%')).toBeInTheDocument();
    const card = await screen.findByTestId('credit-INV-0013');
    expect(
      await within(card).findByText('The performance series: not available yet'),
    ).toBeInTheDocument();
    expect(screen.queryByTestId('error-state')).not.toBeInTheDocument();
  });

  it('credit book: says why a figure of a loan is open', async () => {
    const loans = openPositions();
    const noTerms = ok(performanceFixture({ credit: null }));
    mockApi({
      [CREDIT]: ok(investmentPageFixture(loans)),
      ...Object.fromEntries(
        loans.map(({ id }) => [`/api/v1/investments/${id}/performance`, noTerms]),
      ),
    });
    renderWithQuery(<CreditTab />);
    const book = await screen.findByRole('table', { name: 'Credit positions' });
    const missing = 'Payments missing from the record';
    expect(reasonsIn(book, 'Trial Elm Software')).toEqual({
      Funded: missing,
      Distributions: missing,
      'Gross MOIC': missing,
      'Gross IRR': 'Not calculable: payments are missing from the record',
    });
    expect(reasonsIn(book, 'Trial Dune Foods')).toEqual({
      Distributions: 'What was received is not on record',
      'Gross MOIC': 'What was received is not on record',
      'Gross IRR': 'Not calculable: payments are known only as totals, without their dates',
    });
    expect(reasonsIn(book, 'Trial Iris Tools')).toEqual({
      'Fair value': 'No Locked valuation',
      'Gross MOIC': 'No Locked valuation',
      'Gross IRR': 'Not calculable: a position has no Locked valuation',
    });
  });

  it('credit book: terms, latest quarter metrics, the value series and the amortization schedule', async () => {
    mockApi({
      [CREDIT]: ok(investmentPageFixture([creditInvestment()])),
      [`/api/v1/investments/${ID.inv2}/performance`]: ok(performanceFixture()),
    });
    renderWithQuery(<CreditTab />);
    const card = await screen.findByTestId('credit-INV-0013');
    const terms = await within(card).findByRole('table', { name: 'Credit terms' });
    expect(within(terms).getByText('Past maturity')).toBeInTheDocument();
    expect(within(terms).getByText('9.00% / 2.00%')).toBeInTheDocument();
    expect(within(terms).getByText('Oct 22, 2024', { exact: false })).toBeInTheDocument();
    expect(within(terms).getByText('Maximum net leverage 6.0x (quarterly)')).toBeInTheDocument();
    expect(within(card).getByRole('group', { name: 'Current yield' })).toHaveTextContent('11.23%');
    expect(within(card).getByRole('group', { name: 'Interest coverage' })).toHaveTextContent(
      '1.8x',
    );
    expect(within(card).getByRole('group', { name: 'LTV' })).toHaveTextContent('55.0%');
    expect(within(card).getByText('Covenants: Waiver')).toBeInTheDocument();
    expect(within(card).getByText('Payments: Current')).toBeInTheDocument();
    expect(within(card).getByRole('group', { name: 'Fair value and par' })).toBeInTheDocument();
    expect(within(card).getByRole('list', { name: 'Legend' })).toHaveTextContent('Par');
    const schedule = within(card).getByRole('table', { name: 'Amortization schedule' });
    expect(within(schedule).getByText('May 22, 2020')).toBeInTheDocument();
    expect(within(schedule).getByText('$0.5M')).toBeInTheDocument();
  });

  it('credit book: describes a loan in its own currency, under a book in one', async () => {
    mockApi({
      [CREDIT]: ok(investmentPageFixture([{ ...creditInvestment(), converted: { from: 'EUR' } }])),
      [`/api/v1/investments/${ID.inv2}/performance`]: ok(performanceFixture()),
    });
    renderWithQuery(<CreditTab />);
    const card = await screen.findByTestId('credit-INV-0013');
    // The ticks of its chart have no sign, so the line under the title says what they are in.
    expect(await within(card).findByText('Approved quarters, in EUR')).toBeInTheDocument();
    expect(within(card).getByRole('group', { name: 'Par' })).toHaveTextContent(/^ParEUR /);
    expect(card.textContent).not.toContain('$');
    const book = screen.getByRole('table', { name: 'Credit positions' });
    expect(book).toHaveTextContent('Kept in EUR');
    expect(book.textContent).not.toMatch(/EUR \d/);
  });

  it('credit book: says so when there are no direct loans', async () => {
    mockApi({ [CREDIT]: ok(investmentPageFixture([])) });
    renderWithQuery(<CreditTab />);
    expect(await screen.findByText('No direct loans')).toBeInTheDocument();
    expect(
      screen.getByText(
        'A loan made directly to a borrower appears here with its terms and quarterly figures.',
      ),
    ).toBeInTheDocument();
    expect(document.body).not.toHaveTextContent(/private credit/i);
  });

  it('credit book: a direct loan with no terms on record says so in its card', async () => {
    mockApi({
      [CREDIT]: ok(investmentPageFixture([creditInvestment()])),
      [`/api/v1/investments/${ID.inv2}/performance`]: ok(performanceFixture({ credit: null })),
    });
    renderWithQuery(<CreditTab />);
    const card = await screen.findByTestId('credit-INV-0013');
    expect(await within(card).findByText('No credit terms recorded')).toBeInTheDocument();
    expect(
      within(card).getByText('This direct loan has no facility terms on record.'),
    ).toBeInTheDocument();
    expect(card).not.toHaveTextContent(/private credit/i);
  });

  it('realizations: says which positions leave the figures open, and what the others come to', async () => {
    mockApi({
      [ANALYTICS]: ok(analyticsFixture({ realized: openPooledFixture() })),
      [REALIZED]: ok(investmentPageFixture([])),
    });
    renderWithQuery(<RealizationsTab />);
    await screen.findByTestId('realizations-tiles');
    expect(screen.getByTestId('coverage-note')).toHaveTextContent(COVERAGE_LINE);
  });

  it('realizations: shows what is still owed, for all sales and for each, once anything is', async () => {
    const sold = (id: string, investmentNumber: string, nav: string | null) =>
      investmentFixture({ id, investmentNumber, isActive: false, exitDate: '2025-05-30', nav });
    mockApi({
      [ANALYTICS]: ok(owedOnASaleFixture()),
      [REALIZED]: ok(
        investmentPageFixture([
          sold(ID.inv1, 'INV-0101', '1400000'),
          sold(ID.inv2, 'INV-0102', '0'),
          sold(ID.inv3, 'INV-0103', null),
        ]),
      ),
    });
    renderWithQuery(<RealizationsTab />);
    const tiles = await screen.findByTestId('realizations-tiles');
    expect(within(tiles).getByRole('group', { name: 'Still owed' })).toHaveTextContent('$1.4M');
    expect(realizedColumn('Still owed')).toEqual([
      '$1.4M',
      '$0.0M',
      '- Sold on May 30, 2025. No value is on record: add the payment, or a value for what is still owed.',
    ]);
  });

  it('realizations: lists every sale, however many pages of them there are', async () => {
    const sold = (id: string, investmentNumber: string) =>
      investmentFixture({ id, investmentNumber, isActive: false, exitDate: '2025-05-30' });
    mockApi({
      [ANALYTICS]: ok(analyticsFixture()),
      [REALIZED]: ok({
        ...investmentPageFixture([sold(ID.inv1, 'INV-0101')]),
        nextCursor: 'more',
      }),
      [`${REALIZED}&cursor=more`]: ok(investmentPageFixture([sold(ID.inv2, 'INV-0102')])),
    });
    renderWithQuery(<RealizationsTab />);
    await screen.findByTestId('realizations-tiles');
    expect(realizedColumn('Exit')).toHaveLength(2);
  });

  it('realizations: leaves open what a sale brought and owes when nobody says, and says what to add', async () => {
    const sale = { isActive: false, exitDate: '2024-06-14', navDate: null, nav: '0' } as const;
    mockApi({
      [ANALYTICS]: ok(owedOnASaleFixture()),
      [REALIZED]: ok(
        investmentPageFixture([
          investmentFixture({ ...sale, id: ID.inv1, investmentNumber: 'INV-0101', nav: '1400000' }),
          investmentFixture({
            ...sale,
            id: ID.inv2,
            investmentNumber: 'INV-0102',
            payments: 'missing',
            reported: null,
            distributions: null,
            grossMoic: null,
            grossIrr: null,
            irrFlag: 'payments_missing',
          }),
        ]),
      ),
    });
    renderWithQuery(<RealizationsTab />);
    await screen.findByTestId('realizations-tiles');
    // Zero would say that nothing is owed, which nobody knows.
    expect(realizedColumn('Still owed')).toEqual([
      '$1.4M',
      '- Sold on Jun 14, 2024. What was received is not on record: add the payment, or a value of zero if nothing was.',
    ]);
    for (const head of ['Distributions', 'Gross MOIC'])
      expect(realizedColumn(head)[1], head).toBe('- What was received is not on record');
    expect(realizedColumn('Gross IRR')[1]).toBe(
      '- Not calculable: payments are missing from the record',
    );
    // What was paid in is known, and stands with nothing beside it.
    expect(realizedColumn('Invested')[1]).toMatch(/^\$[\d.]+M$/);
  });

  it('realizations: with nothing realized there is no figure to explain, only the reason', async () => {
    mockApi({
      [ANALYTICS]: ok(analyticsFixture({ realizedInvestments: 0 })),
      [REALIZED]: ok(investmentPageFixture([])),
    });
    renderWithQuery(<RealizationsTab />);
    expect(await screen.findByText('No realized positions')).toBeInTheDocument();
    expect(screen.queryByTestId('realizations-tiles')).not.toBeInTheDocument();
    expect(screen.queryByText(/cash flows/i)).not.toBeInTheDocument();
  });

  it('realizations: says why a figure is open, and where a holding period starts', async () => {
    const [valueAlone, costAlone] = openPositions();
    const sold = { isActive: false, exitDate: '2024-09-30', nav: '0' };
    mockApi({
      [ANALYTICS]: ok(analyticsFixture()),
      [REALIZED]: ok(
        investmentPageFixture([
          { ...valueAlone!, ...sold },
          { ...costAlone!, ...sold },
        ]),
      ),
    });
    renderWithQuery(<RealizationsTab />);
    const table = await screen.findByRole('table', { name: 'Realized positions' });
    const missing = 'Payments missing from the record';
    expect(reasonsIn(table, 'Trial Elm Software')).toEqual({
      Entry: 'No investment date on record',
      'Holding period': 'Not all payments are on record, and no investment date was given',
      Invested: missing,
      Distributions: missing,
      'Gross MOIC': missing,
      'Gross IRR': 'Not calculable: payments are missing from the record',
    });
    expect(reasonsIn(table, 'Trial Dune Foods')).toEqual({
      Distributions: 'What was received is not on record',
      'Gross MOIC': 'What was received is not on record',
      'Gross IRR': 'Not calculable: payments are known only as totals, without their dates',
    });
    // A position known by its totals has no first contribution to count from (docs/08 rule 18.8).
    expect(
      screen.getByText(/^A holding period runs to the exit from the first contribution/),
    ).toHaveTextContent(
      'A holding period runs to the exit from the first contribution, or from the investment date where payments are not all on record, in 365-day years.',
    );
  });

  it('realizations: realized tiles and the table with holding period and NM', async () => {
    mockApi({
      [ANALYTICS]: ok(analyticsFixture()),
      [REALIZED]: ok(
        investmentPageFixture([
          investmentFixture({
            id: ID.inv3,
            investmentNumber: 'INV-0017',
            companyName: 'Penrose Foods Holdings',
            isActive: false,
            entryDate: '2018-09-01',
            exitDate: '2020-09-01',
            holdingPeriodYears: '2.0027397260',
            invested: '23200000',
            distributions: '23000000',
            nav: '0',
            grossMoic: '0.9913793103',
            grossIrr: null,
            irrFlag: 'multiple_irr',
          }),
        ]),
      ),
    });
    renderWithQuery(<RealizationsTab />);
    const tiles = await screen.findByTestId('realizations-tiles');
    expect(within(tiles).getByRole('group', { name: 'Realized positions' })).toHaveTextContent('1');
    expect(within(tiles).getByRole('group', { name: 'Gross MOIC' })).toHaveTextContent('1.87x');
    const table = await screen.findByRole('table', { name: 'Realized positions' });
    // Every sale is paid in full: nothing is owed, and nothing is said of it.
    expect(within(tiles).queryByRole('group', { name: 'Still owed' })).toBeNull();
    expect(within(table).queryByRole('columnheader', { name: 'Still owed' })).toBeNull();
    // This tab has no section title of its own: the tab's name is its one heading under the
    // page title, kept for a reader who moves by headings and not shown.
    const tabHeading = screen.getByRole('heading', { level: 2, name: 'Realized positions' });
    expect(tabHeading).toHaveClass('pb-visually-hidden');
    expect(
      tabHeading.compareDocumentPosition(tiles) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    const row = within(table).getByRole('link', { name: 'Penrose Foods Holdings' }).closest('tr');
    expect(row).not.toBeNull();
    expect(row).toHaveTextContent('2.0 years');
    expect(row).toHaveTextContent('Sep 1, 2018');
    expect(row).toHaveTextContent('NM');
    expect(row).toHaveTextContent('0.99x');
  });

  it('realizations: degrades each half on its own when a read is not visible to the role', async () => {
    mockApi({
      [ANALYTICS]: failing(403, ANALYTICS),
      [REALIZED]: ok(investmentPageFixture([])),
    });
    renderWithQuery(<RealizationsTab />);
    expect(
      await screen.findByText('Portfolio analytics: not visible to your role'),
    ).toBeInTheDocument();
    expect(await screen.findByText('No realized positions')).toBeInTheDocument();
  });

  it('clients: renders the shared client look-through, which degrades while clients are unavailable', async () => {
    mockApi({ '/api/v1/clients': failing(501, '/api/v1/clients') });
    renderWithQuery(<ClientAnalyticsTab />);
    expect(await screen.findByText('Client look-through is not available yet')).toBeInTheDocument();
  });
});
