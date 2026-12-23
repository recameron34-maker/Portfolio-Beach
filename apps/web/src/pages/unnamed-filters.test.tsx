import type { ReactElement } from 'react';
import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, screen } from '@testing-library/react';
import { LISTS, filtersOf } from '@pb/contracts';
import type { ListAddress, ListName } from '@pb/contracts';
import { mockApi, ok } from '../test/api-mock.js';
import type { MockRoutes } from '../test/api-mock.js';
import { commitmentListFixture, noticePageFixture } from '../test/fixtures-capital.js';
import { packageListFixture } from '../test/fixtures-packages.js';
import { opportunityPageFixture } from '../test/fixtures-pipeline.js';
import {
  changeRequestPageFixture,
  rolePrincipal,
  valuationPageFixture,
  vehicleListFixture,
} from '../test/fixtures-valuations.js';
import { investmentFixture, investmentPageFixture } from '../test/fixtures.js';
import { renderWithQuery } from '../test/render.js';
import { setSearch } from '../test/router-mock.js';
import { PortfolioPage } from './Portfolio.js';
import { CapitalActivityPage } from './capital/CapitalActivity.js';
import { CashFlowsPage } from './capital/CashFlows.js';
import { cashFlowPageOf, contribution } from './capital/cash-flow-fixtures.js';
import { CommitmentsPage } from './capital/Commitments.js';
import { PipelinePage } from './pipeline/Pipeline.js';
import { CompaniesPage } from './portfolio/Companies.js';
import { companyListFixture } from './portfolio/company-fixtures.js';
import { PackagesPage } from './reporting/packages/Packages.js';
import { ChangeRequestsPage } from './valuations/ChangeRequests.js';
import { ValuationsPage } from './valuations/Valuations.js';

vi.mock('@tanstack/react-router', async () =>
  (await import('../test/router-mock.js')).routerMock(),
);

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

/** A record that no list of this reader has: one behind a wall, or one that is gone. */
const UNSEEN = '10000000-0000-4000-8000-0000000000ff';

interface Named {
  list: ListName;
  label: string;
  address: Readonly<Record<string, string>>;
  page: ReactElement;
  answer: unknown;
}
const named = <L extends ListName>(
  list: L,
  filter: keyof ListAddress<L> & string,
  page: ReactElement,
  answer: unknown,
): Named => ({
  list,
  label: filtersOf(list)[filter]?.label ?? filter,
  address: { [filter]: UNSEEN },
  page,
  answer,
});
const VEHICLES: MockRoutes = { '/api/v1/vehicles': ok(vehicleListFixture()) };

// An address or a kept view can hold a filter from somebody who sees more. The list under it is
// empty or short then, and a control that says "All vehicles" over it would tell the reader that
// this is everything there is.
it.each([
  named('positions', 'vehicle', <PortfolioPage />, investmentPageFixture([investmentFixture()])),
  named('deals', 'lead', <PipelinePage />, opportunityPageFixture()),
  named('passed', 'sponsor', <PipelinePage />, opportunityPageFixture()),
  named('notices', 'vehicle', <CapitalActivityPage />, noticePageFixture()),
  named('cash_flows', 'vehicle', <CashFlowsPage />, cashFlowPageOf([contribution()])),
  named('commitments', 'vehicle', <CommitmentsPage />, commitmentListFixture()),
  named('companies', 'vehicle', <CompaniesPage />, companyListFixture()),
  named('valuations', 'vehicle', <ValuationsPage />, valuationPageFixture()),
  named('change_requests', 'position', <ChangeRequestsPage />, changeRequestPageFixture()),
  named('packages', 'client', <PackagesPage />, packageListFixture()),
])(
  '$list: never says "All" while it is narrowed by a $label nobody can name',
  async ({ list, label, address, page, answer }) => {
    mockApi({
      '/api/v1/auth/me': ok(rolePrincipal(['operations'])),
      ...VEHICLES,
      [`/api/v1${LISTS[list].route}`]: ok(answer),
    });
    setSearch(address);
    renderWithQuery(page);
    const control = await screen.findByRole<HTMLInputElement>('combobox', { name: label });
    expect(control.value).not.toMatch(/^All /);
    expect(control.value).not.toContain(UNSEEN);
  },
);
