import type { ComponentType } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { CompanyHq, FundCommitmentRow, InvestmentSummary } from '@pb/contracts';
import { clearTaxonomyLabels } from '../lib/format.js';
import { mockApi, ok } from '../test/api-mock.js';
import type { MockRoutes } from '../test/api-mock.js';
import { downloadOf, exportRoute, shownTable, tablesTaken } from '../test/downloads.js';
import {
  analyticsFixture,
  ID,
  investmentFixture,
  investmentPageFixture,
  performanceFixture,
} from '../test/fixtures.js';
import { commitmentListFixture, noticeRows } from '../test/fixtures-capital.js';
import { euroRow, NO_RATE, waitingRow } from '../test/fixtures-currency.js';
import {
  clientListFixture,
  opportunityBoardRows,
  opportunityPageFixture,
} from '../test/fixtures-pipeline.js';
import {
  activePositions,
  rolePrincipal,
  valuationPageFixture,
  valuationRows,
  vehicleListFixture,
} from '../test/fixtures-valuations.js';
import {
  sponsorDetailFixture,
  vehicleDetailFixture,
  vehicleListFixture as vehicles,
  VS_ID,
} from '../test/fixtures-vehicles-sponsors.js';
import { WEEKLY_FILE_ID, weeklyFileDetailFixture } from '../test/fixtures-weekly.js';
import { renderWithQuery } from '../test/render.js';
import { differences } from '../test/same-table.js';
import type { TableFileRead } from '../test/same-table.js';
import {
  CreditTab,
  ExposureTab,
  PerformanceAnalyticsTab,
  RealizationsTab,
} from './analytics/Analytics.js';
import {
  saltmarshInEuros,
  kelp,
  valueCreationFixture,
} from './analytics/value-creation.fixtures.js';
import { MapTab } from './analytics/map/MapTab.js';
import { ValueCreationTab } from './analytics/ValueCreationTab.js';
import { weeklyReportFixture } from './assistants/test-support.js';
import { CommitmentsPage } from './capital/Commitments.js';
import { PipelinePage } from './pipeline/Pipeline.js';
import { VehicleDetailPage, VehiclesPage } from './portfolio/Vehicles.js';
import { ClientsPage, WeeklyReportPage } from './reporting/Reporting.js';
import { SponsorDetailPage } from './sponsors/Sponsors.js';
import { ValuationsPage } from './valuations/Valuations.js';
import { WeeklyFilePage } from './weekly/WeeklyFile.js';

/*
 * What a person takes away of a book in more than one currency (decision 0041, D26 and D31). Away
 * from its page a figure has no sign, so the file says which currency each one is in: its first
 * sheet, a column beside the amounts or a heading. `tablesTaken` holds every figure of a page to
 * that, and what the page says is kept in another currency to a column of its own.
 */

const route = vi.hoisted(() => ({ id: '' }));
vi.mock('@tanstack/react-router', async () => ({
  ...(await import('../test/router-mock.js')).routerMock(),
  useParams: () => ({ id: route.id }),
}));

const EACH = 'The one beside each amount, amounts in full';
const converted = (currency: string): string =>
  `${currency}, amounts in full. What is kept in another currency is converted at the exchange rates on record`;
const inOne = (currency: string): string =>
  `${currency} unless a column says otherwise, amounts in full`;
const DOLLARS = inOne('USD');
const CONVERTED = converted('USD');
const RATE = 'No exchange rate for EUR on Jun 30, 2022';

/** The first of some rows in euros, the others as they are. */
const firstInEuros = <Row extends object>([first, ...others]: readonly Row[]): Row[] =>
  first === undefined ? [] : [{ ...first, currency: 'EUR' }, ...others];

/** One in euros, one in euros that waits for the rate of a day, and one in dollars. */
const positions = (): InvestmentSummary[] => [
  euroRow(),
  waitingRow({ id: ID.inv2, investmentNumber: 'FX-002' }),
  investmentFixture({ id: ID.inv3 }),
];
const AUSTIN: CompanyHq = {
  city: 'Austin',
  country: 'US',
  latitude: 30.2672,
  longitude: -97.7431,
  unplaced: null,
};
const commitments = (): FundCommitmentRow[] => {
  const [first, second, ...others] = commitmentListFixture().items;
  return [
    { ...first!, converted: { from: 'EUR' } },
    {
      ...second!,
      called: null,
      unfunded: null,
      nav: null,
      tvpi: null,
      dpi: null,
      irr: null,
      irrFlag: 'rate_missing',
      reported: null,
      converted: {
        from: 'EUR',
        open: ['paid_in', 'unfunded', 'value', 'irr'],
        ratesMissing: NO_RATE,
      },
    },
    ...others,
  ];
};

const report = weeklyReportFixture();
const schedule: typeof report.schedule = report.byVehicle.map((vehicle, v) => ({
  vehicleId: vehicle.vehicleId,
  vehicleName: vehicle.vehicleName,
  lines: report.movers.slice(v, v + 1).map((mover) => ({
    investmentId: mover.investmentId,
    investmentNumber: mover.investmentNumber,
    companyName: mover.companyName,
    invested: '8000000',
    distributions: v === 0 ? '0' : null,
    nav: mover.fairValue,
    grossMoic: v === 0 ? '1.4' : null,
    grossIrr: v === 0 ? '0.11' : null,
    irrFlag: v === 0 ? null : ('rate_missing' as const),
    ...(v === 0
      ? {}
      : {
          converted: {
            from: 'EUR',
            open: ['received' as const, 'irr' as const],
            ratesMissing: NO_RATE,
          },
        }),
  })),
}));

interface Taken {
  page: ComponentType;
  answers: MockRoutes;
  id?: string;
  /** Each table of the page, with what the first sheet of its file says of its currency. */
  says: Readonly<Record<string, string>>;
  /** The tables with a row whose figures wait for the exchange rate of a day. */
  waits?: readonly string[];
}
const PAGES: Readonly<Record<string, Taken>> = {
  'the board of valuations': {
    page: ValuationsPage,
    answers: {
      '/api/v1/valuations': ok(valuationPageFixture(firstInEuros(valuationRows()))),
      '/api/v1/investments': ok(investmentPageFixture(activePositions())),
      '/api/v1/vehicles': ok(vehicleListFixture()),
    },
    says: { Valuations: EACH },
  },
  'the weekly report': {
    page: WeeklyReportPage,
    answers: {
      '/api/v1/reports/weekly': ok({
        ...report,
        schedule,
        capitalActivity: firstInEuros([...report.capitalActivity, ...noticeRows().slice(0, 1)]),
      }),
    },
    says: {
      'By vehicle': DOLLARS,
      'Schedule of investments': CONVERTED,
      Movers: CONVERTED,
      'Pipeline by stage': EACH,
      'Live deals': EACH,
      'Capital activity': EACH,
    },
    waits: ['Schedule of investments'],
  },
  'a file of weekly values': {
    page: WeeklyFilePage,
    id: WEEKLY_FILE_ID.update,
    answers: {
      [`/api/v1/intake/weekly/files/${WEEKLY_FILE_ID.update}`]: ok({
        ...weeklyFileDetailFixture(),
        rows: firstInEuros(weeklyFileDetailFixture().rows),
      }),
    },
    says: { 'Staged weekly values': EACH },
  },
  'the vehicles': {
    page: VehiclesPage,
    answers: { '/api/v1/vehicles': ok(vehicles(firstInEuros(vehicles().items))) },
    says: { Vehicles: EACH },
  },
  'a vehicle that is kept in euros': {
    page: VehicleDetailPage,
    id: VS_ID.vehicleCv,
    answers: {
      [`/api/v1/vehicles/${VS_ID.vehicleCv}`]: ok(
        vehicleDetailFixture({
          currency: 'EUR',
          positions: [
            investmentFixture({ converted: { from: 'USD' } }),
            waitingRow({
              id: ID.inv2,
              converted: { from: 'GBP', open: ['received', 'irr'], ratesMissing: NO_RATE },
            }),
            euroRow({ id: ID.inv3, converted: undefined }),
          ],
          fundCommitments: commitments().map((row, i) =>
            i === 0 ? { ...row, converted: { from: 'USD' } } : row,
          ),
        }),
      ),
    },
    says: {
      'Schedule of investments': converted('EUR'),
      'Fund commitments': converted('EUR'),
      'Client commitments': inOne('EUR'),
    },
    waits: ['Schedule of investments', 'Fund commitments'],
  },
  'a manager': {
    page: SponsorDetailPage,
    id: VS_ID.sponsorKelpwood,
    answers: {
      [`/api/v1/sponsors/${VS_ID.sponsorKelpwood}`]: ok(
        sponsorDetailFixture({
          funds: firstInEuros(sponsorDetailFixture().funds),
          positions: positions(),
          commitments: commitments(),
        }),
      ),
      [`/api/v1/sponsors/${VS_ID.sponsorKelpwood}/contacts`]: ok({ items: [] }),
      [`/api/v1/sponsors/${VS_ID.sponsorKelpwood}/interactions`]: ok({
        items: [],
        nextCursor: null,
      }),
    },
    says: { Funds: DOLLARS, 'Our positions': CONVERTED, Commitments: CONVERTED },
    waits: ['Our positions', 'Commitments'],
  },
  'the commitments': {
    page: CommitmentsPage,
    answers: { '/api/v1/commitments': ok({ ...commitmentListFixture(), items: commitments() }) },
    says: { Commitments: CONVERTED },
    waits: ['Commitments'],
  },
  'the performance': {
    page: PerformanceAnalyticsTab,
    answers: {
      '/api/v1/analytics/summary': ok({
        ...analyticsFixture(),
        flowsByYear: [
          {
            period: '2022',
            contributions: '4000000',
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
        ],
        topPositions: analyticsFixture().topPositions.map((position, i) =>
          i === 0
            ? { ...position, converted: { from: 'EUR' } }
            : {
                ...position,
                grossMoic: null,
                distributions: null,
                converted: {
                  from: 'EUR',
                  open: ['received' as const, 'irr' as const],
                  ratesMissing: NO_RATE,
                },
              },
        ),
      }),
    },
    says: { 'Cash flows by year': DOLLARS, 'Largest positions': CONVERTED },
    waits: ['Cash flows by year', 'Largest positions'],
  },
  'what was sold': {
    page: RealizationsTab,
    answers: {
      '/api/v1/analytics/summary': ok(analyticsFixture()),
      '/api/v1/investments': ok(
        investmentPageFixture(
          positions().map((p) => ({ ...p, isActive: false, exitDate: '2024-12-31', nav: '0' })),
        ),
      ),
    },
    says: { 'Realized positions': CONVERTED },
    waits: ['Realized positions'],
  },
  'the loans': {
    page: CreditTab,
    answers: {
      '/api/v1/investments': ok(
        investmentPageFixture(
          positions().map((p) => ({ ...p, dealType: 'deal_type.private_credit' })),
        ),
      ),
      ...Object.fromEntries(
        positions().map(({ id }) => [
          `/api/v1/investments/${id}/performance`,
          ok(performanceFixture()),
        ]),
      ),
    },
    says: { 'Credit positions': CONVERTED },
    waits: ['Credit positions'],
  },
  'the map': {
    page: MapTab,
    answers: {
      '/api/v1/investments': ok(
        investmentPageFixture(positions().map((p, i) => ({ ...p, hq: i === 0 ? null : AUSTIN }))),
      ),
    },
    says: { 'Positions on the map': CONVERTED, 'Positions not on the map': CONVERTED },
    waits: ['Positions on the map'],
  },
  'the value created': {
    page: ValueCreationTab,
    answers: {
      '/api/v1/analytics/value-creation': ok(
        valueCreationFixture({ positions: [saltmarshInEuros(), kelp()] }),
      ),
    },
    says: { 'Value creation by position': CONVERTED },
  },
};

const open = (Page: ComponentType, answers: MockRoutes, id = ''): void => {
  route.id = id;
  mockApi({
    '/api/v1/auth/me': ok(rolePrincipal(['operations'])),
    '/api/v1/exports': exportRoute,
    ...answers,
  });
  renderWithQuery(<Page />);
};
/** What a column of a file says, row by row. */
const under = ({ headings, rows }: TableFileRead, heading: string): (string | undefined)[] =>
  rows.map((row) => row[headings.indexOf(heading)]?.text);

describe('what is taken away of a book in more than one currency', () => {
  afterEach(() => {
    cleanup();
    clearTaxonomyLabels();
    vi.restoreAllMocks();
  });

  it.each(Object.keys(PAGES))('says which currency each amount of %s is in', async (name) => {
    const { page, answers, id, says, waits = [] } = PAGES[name]!;
    open(page, answers, id);
    await screen.findAllByRole('button', { name: /^Download: / });
    const taken = await tablesTaken();
    expect(taken.flatMap(({ wrong }) => wrong)).toEqual([]);
    expect(
      Object.fromEntries(taken.map(({ title, file }) => [title, file.about.get('Currency')])),
    ).toEqual(says);
    // An empty figure of such a row says which rate it waits for.
    for (const title of waits) {
      const { file } = taken.find((one) => one.title === title)!;
      expect(under(file, 'Not calculable because'), title).toContain(RATE);
    }
  });

  it('has the currency of each deal beside its amounts, though the board shows most of them as cards', async () => {
    const deals = firstInEuros(opportunityBoardRows().filter(({ stage }) => stage !== 'Passed'));
    open(PipelinePage, { '/api/v1/opportunities': ok(opportunityPageFixture(deals)) });
    await screen.findByRole('button', { name: 'Download: Pipeline' });
    const { file } = await downloadOf('Pipeline');
    expect(file.about.get('Currency')).toBe(EACH);
    expect(under(file, 'Currency')).toEqual(deals.map(({ currency }) => currency));
  });

  it('says which vehicle of a client is kept in euros, and what its commitment waits for', async () => {
    const [client] = clientListFixture().items;
    const vehicles = client!.vehicles.map((vehicle) => ({
      ...vehicle,
      commitment: null,
      converted: { from: 'EUR', open: ['committed' as const], ratesMissing: NO_RATE },
    }));
    open(ClientsPage, {
      '/api/v1/clients': ok({ ...clientListFixture(), items: [{ ...client!, vehicles }] }),
    });
    const table = `${client!.name} vehicles`;
    await screen.findByRole('table', { name: table });
    const { file } = await downloadOf('Share of each vehicle');
    expect(differences(shownTable(table), file)).toEqual([]);
    expect(file.about.get('Currency')).toBe(CONVERTED);
    expect(under(file, 'Kept in')).toEqual(['EUR']);
    expect(under(file, 'Not calculable because')).toEqual([RATE]);
  });

  it('gives the exposure by currency in dollars, with how many positions a sum leaves out for want of a rate', async () => {
    const summary = analyticsFixture();
    const [first] = summary.exposures.vehicle;
    const currency = [
      { ...first!, key: 'USD', label: 'USD', nav: '105893922.44' },
      { ...first!, key: 'EUR', label: 'EUR', nav: '13310000', count: 2, withoutRate: 1 },
    ];
    open(ExposureTab, {
      '/api/v1/analytics/summary': ok({
        ...summary,
        exposures: { ...summary.exposures, currency },
      }),
    });
    await userEvent.click(await screen.findByRole('button', { name: 'Currency' }));
    const title = 'Exposure by currency';
    await screen.findByRole('table', { name: title });
    const { file } = await downloadOf(title);
    expect(differences(shownTable(title), file)).toEqual([]);
    expect(file.about.get('Currency')).toBe(CONVERTED);
    expect(under(file, 'Kept in')).toEqual(['USD', 'EUR']);
    expect(under(file, 'Without an exchange rate for the value')).toEqual(['0', '1']);
  });
});
