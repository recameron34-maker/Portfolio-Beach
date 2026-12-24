import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { cleanup, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactNode } from 'react';
import type { ICellRendererParams } from 'ag-grid-community';
import type { InvestmentSummary } from '@pb/contracts';
import { SponsorDetailPage, SponsorsPage } from '../pages/sponsors/Sponsors.js';
import { columnsFor } from '../pages/Portfolio.js';
import { RecordListPage } from '../pages/book/RecordList.js';
import { CommitmentsPage } from '../pages/capital/Commitments.js';
import { DealWorkspace } from '../pages/deal/DealWorkspace.js';
import { PipelinePage } from '../pages/pipeline/Pipeline.js';
import { VehicleDetailPage } from '../pages/portfolio/Vehicles.js';
import { mockApi, ok } from '../test/api-mock.js';
import { mockBookApi } from '../test/book-api.js';
import { investmentFixture } from '../test/fixtures.js';
import { commitmentListFixture } from '../test/fixtures-capital.js';
import { DEAL_PATHS, dealDetailFixture } from '../test/fixtures-deal.js';
import { opportunityPageFixture, PIPE_PATHS } from '../test/fixtures-pipeline.js';
import { rolePrincipal } from '../test/fixtures-valuations.js';
import {
  sponsorDetailFixture,
  sponsorPageFixture,
  vehicleDetailFixture,
} from '../test/fixtures-vehicles-sponsors.js';
import { renderWithQuery } from '../test/render.js';
import { LogoContext } from './record-logos.js';
import type { RecordLogos } from './record-logos.js';

const params = vi.hoisted(() => ({ id: '', kind: '' }));
vi.mock('@tanstack/react-router', async () => ({
  ...(await import('../test/router-mock.js')).routerMock(),
  useParams: () => params,
}));

/** Every name has a picture here; what a page asked for stands in `wanted`. */
let wanted: string[] = [];
const PICTURE = { src: 'blob:logo', isForDark: false };
const LOGOS: RecordLogos = {
  hasAny: true,
  subscribe: () => () => undefined,
  picture: () => PICTURE,
  want: (kind, name) => void wanted.push(`${kind} ${name}`),
};
const show = (page: ReactNode, logos = LOGOS): void => {
  renderWithQuery(<LogoContext value={logos}>{page}</LogoContext>);
};
beforeEach(() => {
  wanted = [];
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});
/** The logo stands in the same cell or heading as the name it belongs to. */
const beside = (name: string): boolean =>
  screen
    .getAllByText(name)
    .some((one) =>
      Boolean(one.closest('td, li, .pb-banner')?.querySelector('.pb-record-logo img')),
    );

it('stands beside the company, or the manager of a fund, in the list of positions', () => {
  const Company = columnsFor(false, false, true).find(({ colId }) => colId === 'company')
    ?.cellRenderer as (cell: Partial<ICellRendererParams<InvestmentSummary>>) => ReactNode;
  const held = investmentFixture();
  const fund = investmentFixture({ dealType: 'deal_type.primary_fund' });
  show(
    <>
      <Company data={held} value={held.companyName} />
      <Company data={fund} value={fund.companyName} />
    </>,
  );
  expect(screen.getAllByText('Meridian Data Partners')).toHaveLength(2);
  expect(wanted).toEqual(['company Meridian Data Partners', 'sponsor Kelpwood Capital Partners']);
});

it('leaves the list as it is where a portal has no logos, and on a phone', () => {
  for (const columns of [columnsFor(false), columnsFor(true, false, true)])
    expect(columns.find(({ colId }) => colId === 'company')?.cellRenderer).toBeUndefined();
});

it('stands at the head of an investment and of a sponsor', async () => {
  mockApi({ [DEAL_PATHS.detail]: ok(dealDetailFixture()) });
  params.id = dealDetailFixture().id;
  show(<DealWorkspace />);
  await screen.findByTestId('detail-banner');
  expect(beside(dealDetailFixture().companyName)).toBe(true);
  cleanup();
  const sponsor = sponsorDetailFixture();
  params.id = sponsor.id;
  mockApi({ [`/api/v1/sponsors/${sponsor.id}`]: ok(sponsor) });
  show(<SponsorDetailPage />);
  await screen.findByTestId('sponsor-banner');
  expect(beside(sponsor.name)).toBe(true);
});

it('is changed from the page of an investment and of a sponsor', async () => {
  const change = vi.fn();
  mockApi({ [DEAL_PATHS.detail]: ok(dealDetailFixture()) });
  params.id = dealDetailFixture().id;
  show(<DealWorkspace />, { ...LOGOS, change });
  await userEvent.click(await screen.findByRole('button', { name: 'Change the logo' }));
  expect(change).toHaveBeenLastCalledWith('company', dealDetailFixture().companyName);
  cleanup();
  const sponsor = sponsorDetailFixture();
  params.id = sponsor.id;
  mockApi({ [`/api/v1/sponsors/${sponsor.id}`]: ok(sponsor) });
  show(<SponsorDetailPage />, { ...LOGOS, change });
  await userEvent.click(await screen.findByRole('button', { name: 'Change the logo' }));
  expect(change).toHaveBeenLastCalledWith('sponsor', sponsor.name);
});

it('stands beside every sponsor in their list', async () => {
  mockApi({ '/api/v1/sponsors?limit=200': ok(sponsorPageFixture()) });
  show(<SponsorsPage />);
  const names = sponsorPageFixture().items.map(({ name }) => name);
  await screen.findByText(names[0]!);
  expect(names.every(beside)).toBe(true);
});

it('stands beside a fund, as the logo of its manager', async () => {
  const { items } = commitmentListFixture();
  mockApi({ '/api/v1/commitments': ok(commitmentListFixture()) });
  show(<CommitmentsPage />);
  await screen.findAllByText(items[0]!.sponsorFundName);
  expect(new Set(wanted)).toEqual(new Set(items.map((row) => `sponsor ${row.sponsorName}`)));
});

it('stands beside what a vehicle holds', async () => {
  const vehicle = vehicleDetailFixture();
  params.id = vehicle.id;
  mockApi({ [`/api/v1/vehicles/${vehicle.id}`]: ok(vehicle) });
  show(<VehicleDetailPage />);
  const { companyName } = vehicle.positions[0]!;
  await screen.findAllByText(companyName);
  expect(beside(companyName)).toBe(true);
});

it('stands on a deal of the pipeline, as the logo of its sponsor', async () => {
  mockApi({
    [PIPE_PATHS.me]: ok(rolePrincipal(['viewer'])),
    [PIPE_PATHS.board]: ok(opportunityPageFixture()),
  });
  show(<PipelinePage />);
  const deal = opportunityPageFixture().items[0]!;
  await screen.findAllByText(deal.name);
  expect(wanted).toContain(`sponsor ${deal.sponsor.name}`);
  expect(beside(deal.name)).toBe(true);
});

it.each([
  ['sponsor', 'sponsor'],
  ['fund', 'sponsor'],
  ['company', 'company'],
] as const)('stands beside the records of the list %s', async (kind, of) => {
  params.kind = kind;
  mockBookApi({ roles: ['operations'] });
  show(<RecordListPage />);
  await waitFor(() => {
    expect(wanted.length).toBeGreaterThan(0);
  });
  expect(wanted.every((one) => one.startsWith(`${of} `))).toBe(true);
});

it('stands nowhere in the lists of other records', async () => {
  params.kind = 'vehicle';
  mockBookApi({ roles: ['operations'] });
  show(<RecordListPage />);
  await screen.findByRole('table');
  expect(wanted).toEqual([]);
});
