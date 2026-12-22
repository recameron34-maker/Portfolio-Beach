import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, screen, waitFor } from '@testing-library/react';
import type { Principal, Watchlist } from '@pb/contracts';
import { setCredential } from '../../app/session.js';
import { mockBookApi } from '../../test/book-api.js';
import {
  analyticsFixture,
  investmentPageFixture,
  watchlistFixture,
  withoutFiguresFixture,
} from '../../test/fixtures.js';
import { commitmentListFixture, noticePageFixture } from '../../test/fixtures-capital.js';
import {
  DEAL_ID,
  dealDetailFixture,
  equityPerformanceFixture,
  sponsorDetailFixture,
} from '../../test/fixtures-deal.js';
import { opportunityPageFixture } from '../../test/fixtures-pipeline.js';
import { sentRequests, valuationPageFixture } from '../../test/fixtures-valuations.js';
import { sponsorPageFixture, vehicleDetailFixture } from '../../test/fixtures-vehicles-sponsors.js';
import { renderWithQuery } from '../../test/render.js';
import {
  ClientAnalyticsTab,
  ExposureTab,
  PacingTab,
  PerformanceAnalyticsTab,
  RealizationsTab,
} from '../analytics/Analytics.js';
import { EntryMetricsTab } from '../analytics/EntryMetricsTab.js';
import { MapTab } from '../analytics/map/MapTab.js';
import { pacingFixture } from '../analytics/pacing.fixtures.js';
import { valueCreationFixture } from '../analytics/value-creation.fixtures.js';
import { ValueCreationTab } from '../analytics/ValueCreationTab.js';
import { weeklyReportFixture } from '../assistants/test-support.js';
import { CapitalActivityPage, CommitmentsPage } from '../capital/CapitalActivity.js';
import { CapitalTab } from '../deal/CapitalTab.js';
import { PerformanceTab } from '../deal/PerformanceTab.js';
import { ValuationsTab } from '../deal/ValuationsTab.js';
import { boardFixture } from '../monitoring/fixtures.js';
import { MonitoringPage } from '../monitoring/Monitoring.js';
import { PipelinePage } from '../pipeline/Pipeline.js';
import { PortfolioPage } from '../Portfolio.js';
import { VehicleDetailPage, VehiclesPage } from '../portfolio/Vehicles.js';
import { WatchlistPage } from '../portfolio/Watchlist.js';
import { ClientsPage, WeeklyReportPage } from '../reporting/Reporting.js';
import { SponsorDetailPage, SponsorsPage } from '../sponsors/Sponsors.js';
import { ValuationsPage } from '../valuations/Valuations.js';

/* A page with nothing on it leads to the files that fill it, in one line (decision 0041). */

vi.mock('@tanstack/react-router', async () => {
  const { DEAL_ID: id } = await import('../../test/fixtures-deal.js');
  return {
    ...(await import('../../test/router-mock.js')).routerMock(),
    useParams: () => ({ id }),
    useSearch: () => ({}),
  };
});

interface EmptyPage {
  Page: () => ReactNode;
  /** What the API answers when nothing is there, by path. */
  others: Record<string, unknown>;
  says: RegExp;
}

const noPositions = { '/api/v1/investments': investmentPageFixture([]) };
const emptyAnalytics = {
  '/api/v1/analytics/summary': analyticsFixture({
    activeInvestments: 0,
    realizedInvestments: 0,
    exposures: {
      sector: [],
      geography: [],
      dealType: [],
      vehicle: [],
      sponsor: [],
      vintage: [],
      vehicleByDealType: [],
    },
    navSeries: [],
    flowsByYear: [],
    topPositions: [],
  }),
};
const pacing = pacingFixture({ vehicles: [] });
const performance = equityPerformanceFixture();
const report = weeklyReportFixture();
const deal = `/api/v1/investments/${DEAL_ID}`;
const noClients = { items: [], asOf: '2026-09-30', calcVersion: '0.1.0' };

/** The pages one kind of record fills: with none of it, files are the way whatever else is there. */
const FILLED: Record<string, EmptyPage> = {
  Vehicles: {
    Page: VehiclesPage,
    others: { '/api/v1/vehicles': { items: [] } },
    says: /No vehicles visible/,
  },
  Sponsors: {
    Page: SponsorsPage,
    others: { '/api/v1/sponsors': sponsorPageFixture([]) },
    says: /No sponsors visible/,
  },
  Commitments: {
    Page: CommitmentsPage,
    others: {
      '/api/v1/commitments': {
        ...commitmentListFixture(),
        items: [],
        totals: { amount: null, called: null, distributed: null, recallable: null, unfunded: null },
      },
    },
    says: /No commitments to show/,
  },
  'Capital activity': {
    Page: CapitalActivityPage,
    others: { '/api/v1/capital-notices': noticePageFixture([]) },
    says: /No notices to show/,
  },
  Valuations: {
    Page: ValuationsPage,
    others: {
      ...noPositions,
      '/api/v1/valuations': { ...valuationPageFixture([]), periods: [] },
      '/api/v1/vehicles': { items: [] },
    },
    says: /No valuations yet/,
  },
  Pipeline: {
    Page: PipelinePage,
    others: { '/api/v1/opportunities': opportunityPageFixture([]) },
    says: /No opportunities yet/,
  },
  'Analytics, Performance': {
    Page: PerformanceAnalyticsTab,
    others: emptyAnalytics,
    says: /No cash flows/,
  },
  'Analytics, Pacing': {
    Page: PacingTab,
    others: {
      '/api/v1/analytics/pacing': {
        ...pacing,
        exposure: { ...pacing.exposure, heldNav: null, activePositions: 0, dimensions: [] },
      },
    },
    says: /No fund commitments to show/,
  },
  "a vehicle's page": {
    Page: VehicleDetailPage,
    others: {
      [`/api/v1/vehicles/${DEAL_ID}`]: vehicleDetailFixture({ positions: [], fundCommitments: [] }),
    },
    says: /No positions in this vehicle/,
  },
  "a sponsor's page": {
    Page: SponsorDetailPage,
    others: { [`/api/v1/sponsors/${DEAL_ID}`]: sponsorDetailFixture({ funds: [] }) },
    says: /No funds recorded/,
  },
  "an investment's Capital activity": {
    Page: CapitalTab,
    others: { [deal]: dealDetailFixture(), '/api/v1/capital-notices': noticePageFixture([]) },
    says: /No capital notices for this position/,
  },
  "an investment's Performance": {
    Page: PerformanceTab,
    others: {
      [deal]: dealDetailFixture(),
      [`${deal}/performance`]: { ...performance, entry: null, sinceEntry: null, quarters: [] },
    },
    says: /No quarterly financials/,
  },
  "an investment's Valuations": {
    Page: ValuationsTab,
    others: {
      [deal]: dealDetailFixture({ valuations: [] }),
      '/api/v1/valuations': valuationPageFixture([]),
    },
    says: /No valuation versions/,
  },
};

/** The pages drawn from the positions, each of which can be empty with positions on record. */
const DRAWN: Record<string, EmptyPage> = {
  Watchlist: {
    Page: WatchlistPage,
    others: {
      '/api/v1/monitoring/watchlist': watchlistFixture({
        items: [],
        counts: { watch: 0, bad: 0, clear: 0, unknown: 0 },
      }),
    },
    says: /No positions to check/,
  },
  Monitoring: {
    Page: MonitoringPage,
    others: { ...noPositions, '/api/v1/monitoring/board': boardFixture([]) },
    says: /No positions on the board/,
  },
  'Analytics, Exposure': { Page: ExposureTab, others: emptyAnalytics, says: /No active positions/ },
  'Analytics, Realizations': {
    Page: RealizationsTab,
    others: { ...emptyAnalytics, ...noPositions },
    says: /No realized positions/,
  },
  'Analytics, Value creation': {
    Page: ValueCreationTab,
    others: {
      '/api/v1/analytics/value-creation': valueCreationFixture({ positions: [], leftOut: [] }),
    },
    says: /No equity or continuation vehicle positions/,
  },
  'Analytics, Entry metrics': {
    Page: EntryMetricsTab,
    others: {
      '/api/v1/analytics/value-creation': valueCreationFixture({ positions: [], leftOut: [] }),
    },
    says: /No equity or continuation vehicle positions/,
  },
  'Analytics, Map': { Page: MapTab, others: noPositions, says: /No positions to place/ },
  'Analytics, Clients': {
    Page: ClientAnalyticsTab,
    others: { '/api/v1/clients': noClients },
    says: /No entitled clients/,
  },
  'Reporting, Clients': {
    Page: ClientsPage,
    others: { '/api/v1/clients': noClients },
    says: /No entitled clients/,
  },
  'Weekly report': {
    Page: WeeklyReportPage,
    others: {
      '/api/v1/reports/weekly': {
        ...report,
        summary: { ...report.summary, activeInvestments: 0 },
        byVehicle: [],
      },
    },
    says: /No active positions/,
  },
};

const LINK = { name: 'Add files' } as const;
const open = (
  { Page, others }: EmptyPage,
  { roles = ['operations'], empty }: { roles?: Principal['roles']; empty: boolean },
): void => {
  mockBookApi({ roles, empty, others });
  renderWithQuery(<Page />);
};
const table = (pages: Record<string, EmptyPage>): [string, EmptyPage][] => Object.entries(pages);
/** Until who is signed in, and whatever a page asks after that, has been answered. */
const answered = async (page: EmptyPage): Promise<void> => {
  expect((await screen.findAllByText(page.says)).length).toBeGreaterThan(0);
  await waitFor(() => expect(sentRequests().map(([url]) => url)).toContain('/api/v1/auth/me'));
  await new Promise((done) => setTimeout(done, 30));
};

beforeEach(() => setCredential('ops.one'));
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  window.sessionStorage.clear();
});

describe('a page with nothing on it', () => {
  it.each(table({ ...FILLED, ...DRAWN }))(
    'leads to the files that fill it, in one line: %s',
    async (_name, page) => {
      open(page, { empty: true });
      expect((await screen.findAllByText(page.says)).length).toBeGreaterThan(0);
      const link = await screen.findByRole('link', LINK);
      expect(link).toHaveAttribute('href', '/data/add');
      expect(link.parentElement).toHaveTextContent(
        'Add files to fill this page from the workbooks your team keeps.',
      );
    },
  );

  it.each(table({ ...FILLED, ...DRAWN }))(
    'offers no files to those who add none: %s',
    async (_name, page) => {
      open(page, { empty: true, roles: ['viewer'] });
      await answered(page);
      expect(screen.queryByRole('link', LINK)).toBeNull();
    },
  );

  it.each(table(DRAWN))(
    'says nothing of files when what it is drawn from is on record: %s',
    async (_name, page) => {
      open(page, { empty: false });
      await answered(page);
      expect(screen.queryByRole('link', LINK)).toBeNull();
    },
  );
});

describe('the positions without figures', () => {
  const without = (withoutFigures: Watchlist['withoutFigures']): EmptyPage => ({
    Page: WatchlistPage,
    others: {
      '/api/v1/monitoring/watchlist': watchlistFixture({
        items: [],
        counts: { watch: 0, bad: 0, clear: 0, unknown: withoutFigures.length },
        withoutFigures,
      }),
    },
    says: /^Positions without figures$/,
  });

  it('lead to the files with their quarters, but for a loan, whose quarters no file takes in', async () => {
    const both = withoutFiguresFixture();
    open(without(both), { empty: false });
    const link = await screen.findByRole('link', LINK);
    expect(link).toHaveAttribute('href', '/data/add');
    expect(link.parentElement).toHaveTextContent(
      'Add files with their quarters from the workbooks your team keeps.',
    );
    cleanup();
    const loans = without(both.filter((p) => p.dealType === 'deal_type.private_credit'));
    open(loans, { empty: false });
    await answered(loans);
    expect(screen.getByText(/The quarters of a loan cannot be put in/)).toBeInTheDocument();
    expect(screen.queryByRole('link', LINK)).toBeNull();
  });
});

describe('the portfolio with nothing on it', () => {
  const page: EmptyPage = { Page: PortfolioPage, others: noPositions, says: /No positions/ };

  it('says so in place of the grid and its controls, and leads to the files', async () => {
    open(page, { empty: true });
    expect(await screen.findByText('No positions on record yet')).toBeInTheDocument();
    expect(await screen.findByRole('link', LINK)).toHaveAttribute('href', '/data/add');
    expect(screen.queryByTestId('portfolio-grid')).toBeNull();
    expect(screen.queryByRole('switch', { name: 'Active only' })).toBeNull();
    // There is no row to open.
    expect(screen.getByText(/^As of/)).not.toHaveTextContent('Open a row');
  });

  it('keeps both when only realized positions are on record', async () => {
    open(page, { empty: false });
    await waitFor(() =>
      expect(sentRequests().some(([url]) => url.includes('/book/records/holding'))).toBe(true),
    );
    await new Promise((done) => setTimeout(done, 30));
    expect(screen.getByRole('switch', { name: 'Active only' })).toBeInTheDocument();
    expect(screen.getByTestId('portfolio-grid')).toBeInTheDocument();
    expect(screen.queryByRole('link', LINK)).toBeNull();
  });
});
