import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactElement } from 'react';
import { tracedFigure } from '@pb/contracts';
import { failing, mockApi, ok } from '../../test/api-mock.js';
import type { MockResponse, MockRoutes } from '../../test/api-mock.js';
import {
  analyticsFixture,
  dataHealthFixture,
  openPooledFixture,
  pooledFixture,
  principalFixture,
  watchlistFixture,
} from '../../test/fixtures.js';
import {
  creditDetailFixture,
  DEAL_ID,
  DEAL_PATHS,
  dealDetailFixture,
} from '../../test/fixtures-deal.js';
import { vehicleDetailFixture, VS_ID } from '../../test/fixtures-vehicles-sponsors.js';
import { renderWithQuery } from '../../test/render.js';
import { PerformanceAnalyticsTab } from '../analytics/PerformanceTab.js';
import { RealizationsTab } from '../analytics/RealizationsTab.js';
import { DealWorkspace } from '../deal/DealWorkspace.js';
import { HomePage } from '../Home.js';
import { VehicleDetailPage } from '../portfolio/Vehicles.js';
import { ofPool, ofPosition, traceFixture } from './test-support.js';

/*
 * Which figures of a page open, and what each of them asks for: one list for every page, so that a
 * tile that leads to another figure than its own is seen here (decision 0041, D28).
 */

const at = vi.hoisted(() => ({ id: '' }));
vi.mock('@tanstack/react-router', async () => ({
  ...(await import('../../test/router-mock.js')).routerMock(),
  useParams: () => ({ id: at.id }),
}));

const TRACE = '/api/v1/figures/trace';
/** Answers any figure, open: what is tested is what was asked. */
const anyTrace = (url: URL): MockResponse => {
  const figure = tracedFigure.parse(url.searchParams.get('figure'));
  const of = url.searchParams.get('of');
  return ok(
    traceFixture(figure, null, [], {
      of: of === 'position' ? ofPosition() : ofPool('portfolio', pooledFixture()),
    }),
  );
};

/** The figures of a page by the name of their tile, each with what it asked for. */
async function figuresOf(
  page: ReactElement,
  tiles: string,
  routes: MockRoutes,
): Promise<Record<string, string>> {
  const asked: string[] = [];
  mockApi({
    '/api/v1/auth/me': ok(principalFixture()),
    ...routes,
    [TRACE]: (url) => {
      asked.push(url.searchParams.toString());
      return anyTrace(url);
    },
  });
  renderWithQuery(page);
  const row = await screen.findByTestId(tiles);
  // A row of tiles can stand in a group of its own, by what they are about.
  const names = within(row)
    .getAllByRole('group')
    .filter((tile) => within(tile).queryAllByRole('group').length === 0)
    .filter((tile) => within(tile).queryByRole('button') !== null)
    .map((tile) => tile.getAttribute('aria-label') ?? '');
  const out: Record<string, string> = {};
  for (const name of names) {
    const tile = within(screen.getByTestId(tiles)).getByRole('group', { name });
    const before = asked.length;
    await userEvent.click(within(tile).getByRole('button'));
    const panel = await screen.findByRole('dialog');
    await waitFor(() => expect(asked.length).toBe(before + 1));
    out[name] = asked.at(-1) ?? '';
    await userEvent.click(within(panel).getByRole('button', { name: /^Close/ }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  }
  return out;
}

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('the figures of a page', () => {
  it('open on Home: those of the active positions, and the current NAV of all of them', async () => {
    const routes = {
      '/api/v1/analytics/summary': ok(analyticsFixture()),
      '/api/v1/monitoring/watchlist': ok(watchlistFixture()),
      '/api/v1/data-health': ok(dataHealthFixture()),
      '/api/v1/capital-notices?limit=200': failing(501, '/api/v1/capital-notices'),
    };
    const active = 'of=portfolio&positions=active&figure=';
    expect(await figuresOf(<HomePage />, 'home-tiles', routes)).toEqual({
      'Invested capital': `${active}invested`,
      'Current NAV': 'of=portfolio&figure=nav',
      'Gross MOIC': `${active}grossMoic`,
      DPI: `${active}dpi`,
      TVPI: `${active}tvpi`,
      'Gross IRR': `${active}grossIrr`,
    });
  });

  it('open on a vehicle, a figure that is left open as well', async () => {
    at.id = VS_ID.vehicleCv;
    const of = `of=vehicle&id=${VS_ID.vehicleCv}&figure=`;
    const detail = vehicleDetailFixture({ metrics: openPooledFixture() });
    const routes = { [`/api/v1/vehicles/${VS_ID.vehicleCv}`]: ok(detail) };
    expect(await figuresOf(<VehicleDetailPage />, 'vehicle-tiles', routes)).toEqual({
      Invested: `${of}invested`,
      Distributions: `${of}distributions`,
      NAV: `${of}nav`,
      'Gross MOIC': `${of}grossMoic`,
      DPI: `${of}dpi`,
      TVPI: `${of}tvpi`,
      'Gross IRR': `${of}grossIrr`,
    });
  });

  it('open on an investment, by the names it has for them', async () => {
    at.id = DEAL_ID;
    const of = `of=position&id=${DEAL_ID}&figure=`;
    expect(
      await figuresOf(<DealWorkspace />, 'deal-tiles', {
        [DEAL_PATHS.detail]: ok(dealDetailFixture()),
      }),
    ).toEqual({
      'Invested capital': `${of}invested`,
      'Current NAV': `${of}nav`,
      'Gross MOIC': `${of}grossMoic`,
      'Gross IRR': `${of}grossIrr`,
    });
    cleanup();
    expect(
      await figuresOf(<DealWorkspace />, 'deal-tiles', {
        [DEAL_PATHS.detail]: ok(creditDetailFixture()),
      }),
    ).toEqual({
      Funded: `${of}invested`,
      'Fair value': `${of}nav`,
      'Gross IRR': `${of}grossIrr`,
    });
  });

  it('open on Performance for all positions, and on Realizations for those that were sold', async () => {
    const summary = { '/api/v1/analytics/summary': ok(analyticsFixture()) };
    const all = 'of=portfolio&figure=';
    expect(await figuresOf(<PerformanceAnalyticsTab />, 'performance-tiles', summary)).toEqual({
      Invested: `${all}invested`,
      Distributions: `${all}distributions`,
      NAV: `${all}nav`,
      DPI: `${all}dpi`,
      RVPI: `${all}rvpi`,
      TVPI: `${all}tvpi`,
      'Gross MOIC': `${all}grossMoic`,
      'Gross IRR': `${all}grossIrr`,
    });
    cleanup();
    const sold = 'of=portfolio&positions=realized&figure=';
    const opened = await figuresOf(<RealizationsTab />, 'realizations-tiles', summary);
    expect(opened).toMatchObject({
      Invested: `${sold}invested`,
      Distributions: `${sold}distributions`,
      DPI: `${sold}dpi`,
      'Gross MOIC': `${sold}grossMoic`,
      'Gross IRR': `${sold}grossIrr`,
    });
    expect(Object.values(opened).every((asked) => asked.startsWith(sold))).toBe(true);
  });
});
