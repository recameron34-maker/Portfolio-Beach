import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { CompanyDetail, CompanyList, Principal } from '@pb/contracts';
import { setCredential } from '../../app/session.js';
import { MISSING, registerTaxonomyLabels } from '../../lib/format.js';
import { failing, mockApi, ok } from '../../test/api-mock.js';
import type { MockRoutes } from '../../test/api-mock.js';
import { bookTaxonomy } from '../../test/book-api.js';
import {
  downloadOf,
  everyFile,
  exportRoute,
  otherButtons,
  shownTable,
} from '../../test/downloads.js';
import { pooledFixture } from '../../test/fixtures.js';
import { rolePrincipal, sentPosts } from '../../test/fixtures-valuations.js';
import { renderWithQuery } from '../../test/render.js';
import { searchNow, setSearch } from '../../test/router-mock.js';
import { differences } from '../../test/same-table.js';
import { standInBook } from '../book/test-api.js';
import { CompaniesPage } from './Companies.js';
import { CompanyPage } from './CompanyPage.js';
import {
  CO,
  cedarRow,
  companyDetailFixture,
  companyFundFixture,
  companyListFixture,
  companyPositionFixture,
  elmRow,
  fernRow,
  mossRow,
  oakRow,
} from './company-fixtures.js';

const params = vi.hoisted(() => ({ id: '' }));
vi.mock('@tanstack/react-router', async () => ({
  ...(await import('../../test/router-mock.js')).routerMockWithSearch(),
  useParams: () => ({ id: params.id }),
}));

const COMPANIES = '/api/v1/companies';

function mock(routes: MockRoutes, roles: Principal['roles'] = ['operations']): void {
  const book = standInBook();
  mockApi(
    {
      '/api/v1/auth/me': ok(rolePrincipal(roles)),
      '/api/v1/taxonomy': ok(bookTaxonomy()),
      '/api/v1/tasks': ok({ items: [], nextCursor: null }),
      '/api/v1/comments': ok({ items: [] }),
      '/api/v1/people': ok({ items: [] }),
      '/api/v1/exports': exportRoute,
      ...routes,
    },
    (url, method, body) => book.answer(method, url.pathname + url.search, body),
  );
}
const openList = (list: CompanyList = companyListFixture()): void => {
  mock({ [COMPANIES]: ok(list) });
  renderWithQuery(<CompaniesPage />);
};
const documents = (items: unknown[] = []) => ok({ items, nextCursor: null });
const openCompany = (
  over: Partial<CompanyDetail> = {},
  { routes = {}, roles }: { routes?: MockRoutes; roles?: Principal['roles'] } = {},
): void => {
  params.id = CO.cedar;
  mock(
    {
      [`${COMPANIES}/${CO.cedar}`]: ok(companyDetailFixture(over)),
      '/api/v1/documents': documents(),
      ...routes,
    },
    roles,
  );
  renderWithQuery(<CompanyPage />);
};

const table = (name: string): Promise<HTMLElement> => screen.findByRole('table', { name });
/** The rows of a table as they read. */
const rowsOf = (found: HTMLElement): string[] =>
  within(found)
    .getAllByRole('row')
    .slice(1)
    .map((row) =>
      [...row.querySelectorAll('th, td')].map((cell) => cell.textContent ?? '').join(' | '),
    );
const names = (found: HTMLElement): string[] =>
  rowsOf(found).map((row) => row.split(' ').slice(0, 2).join(' '));
const pick = async (combobox: string, option: string): Promise<void> => {
  await userEvent.click(screen.getByRole('combobox', { name: combobox }));
  await userEvent.click(await screen.findByRole('option', { name: option }));
};
const tile = (label: string): HTMLElement =>
  within(screen.getByTestId('company-tiles')).getByRole('group', { name: label });

beforeEach(() => {
  setCredential('ops.one');
  registerTaxonomyLabels(bookTaxonomy().domains.flatMap(({ terms }) => terms));
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('the list of companies', () => {
  it('gives each company one row, whoever holds it', async () => {
    openList();
    const list = await table('Companies');
    expect(rowsOf(list)).toEqual([
      `Trial Fern LogisticsIndustrialsNorth America | Sample Beach Co-Invest I and Sample Beach Co-Invest II | $13.0M | 37.7% | $10.0M | ${MISSING} No commitment you can see is to a fund that holds it | ${MISSING} No quarter of its own figures is on record | ${MISSING} No quarter of its own figures is on record | ${MISSING} No quarter of its own figures is on record | ${MISSING} | `,
      'Trial Cedar HoldingsSoftwareNorth America | Sample Beach Co-Invest I | $12.0M | 34.8% | $10.0M | $3.0M1 fund | $100.0M+25.0% YoY | $20.0M-10.0% YoY | 3.5x | Q1 2025 | 1 needs action2 to watch',
      `Trial Oak GroupSoftware | Example Growth Partners IVA fund we are in | ${MISSING} No position you can see is in it | ${MISSING} No position you can see is in it | ${MISSING} No position you can see is in it | $0.8M1 fund | ${MISSING} Its quarters are kept with a position, and you can see none in it | ${MISSING} Its quarters are kept with a position, and you can see none in it | ${MISSING} Its quarters are kept with a position, and you can see none in it | ${MISSING} | `,
    ]);
    expect(within(list).getByRole('link', { name: 'Trial Cedar Holdings' })).toHaveAttribute(
      'href',
      `/portfolio/companies/${CO.cedar}`,
    );
    expect(tile('Companies held')).toHaveTextContent('21 more only through funds');
    expect(tile('Held directly')).toHaveTextContent('$25.0M72.5% of the NAV');
    expect(tile('Remaining cost')).toHaveTextContent('$20.0M');
    expect(tile('Through funds, estimated')).toHaveTextContent('$3.8M2 of 2 holdings, in no NAV');
    expect(screen.getByTestId('companies-tie')).toHaveTextContent(
      'Held directly $25.0M and our position in a fund $9.5M make the NAV of $34.5M on Home.',
    );
    expect(screen.getByTestId('companies')).toHaveTextContent('3 of 5 companies');
    expect(screen.getByRole('navigation', { name: 'Portfolio' })).toHaveTextContent('Companies');
  });

  it('says of what the reader can see that no fund of ours holds one', async () => {
    const none = { companies: 0, funds: 0, estimated: 0, holdings: 0, value: null };
    openList(companyListFixture([fernRow()], { through: none }));
    await table('Companies');
    expect(tile('Through funds, estimated')).toHaveTextContent(
      'No commitment you can see is to a fund that holds one',
    );
  });

  it('keeps what it is narrowed by in the address', async () => {
    openList();
    await table('Companies');
    await pick('Show', 'Sold');
    expect(names(await table('Companies'))).toEqual(['Trial Moss']);
    expect(searchNow()).toEqual({ show: 'sold' });
    await pick('Show', 'Every company');
    await pick('Vehicle', 'Sample Beach Co-Invest II');
    expect(searchNow()).toEqual({ show: 'all', vehicle: CO.coInvestTwo });
    expect(names(await table('Companies'))).toEqual(['Trial Fern', 'Trial Moss']);
    // The figures of a row are the company's, not the vehicle's.
    expect(screen.getByTestId('companies')).toHaveTextContent(
      'Each row is the whole company, in every vehicle that holds it.',
    );
    await userEvent.click(screen.getByRole('button', { name: 'Clear filters' }));
    expect(searchNow()).toEqual({});
    await pick('Sector', 'Industrials');
    expect(names(await table('Companies'))).toEqual(['Trial Fern']);
  });

  it('opens on what a link asks for, and finds by a name', async () => {
    setSearch({ show: 'all', q: 'harvest' });
    openList();
    expect(names(await table('Companies'))).toEqual(['Trial Elm']);
    expect(screen.getByRole('searchbox', { name: 'Search' })).toHaveValue('harvest');
    const search = screen.getByRole('searchbox', { name: 'Search' });
    await userEvent.clear(search);
    await userEvent.type(search, 'oak');
    await waitFor(() => expect(searchNow()).toEqual({ show: 'all', q: 'oak' }));
    expect(names(await table('Companies'))).toEqual(['Trial Oak']);
    await userEvent.clear(search);
    await userEvent.type(search, 'nobody');
    expect(await screen.findByText('No company like that')).toBeInTheDocument();
  });

  it('is taken away as it stands, with how the companies on it are held', async () => {
    openList();
    await table('Companies');
    const held = await downloadOf('Companies');
    expect(held.name).toBe('companies-2025-08-15.xlsx');
    expect(held.file.about.get('Filter: Show')).toBe('Held now');
    expect(differences(shownTable('Companies'), held.file)).toEqual([]);
    await pick('Show', 'Every company');
    const every = await downloadOf('Companies');
    expect(every.file.about.get('Filter: Show')).toBe('Every company');
    expect(every.file.rows).toHaveLength(5);
    expect(differences(shownTable('Companies'), every.file)).toEqual([]);
  });

  it('says how much of a sum has no value, and what one that is still owed for is', async () => {
    const owed = mossRow({ direct: { ...mossRow().direct, value: '400000', share: '0.0115' } });
    const half = fernRow({
      direct: { ...fernRow().direct, withoutValue: 1, withoutCost: 2, cost: null },
    });
    openList(companyListFixture([half, owed], { withoutValue: 1 }));
    const [first, second] = rowsOf(await table('Companies'));
    expect(first).toContain('$13.0M1 of 2 without a value');
    expect(first).toContain(`${MISSING} What was invested is not on record`);
    expect(second).toContain('Sold, money still to comeBy Sample Beach Co-Invest II | $0.4M');
    expect(screen.getByTestId('companies-tie')).toHaveTextContent('so Home shows no NAV yet');
  });

  it('says what will stand here while nothing is on record, and offers the ways in', async () => {
    const none = { value: null, share: null, cost: null, withoutValue: 0, withoutCost: 0 };
    openList(
      companyListFixture([], {
        nav: null,
        inFunds: { positions: 0, value: null },
        direct: { companies: 0, ...none },
        through: { companies: 0, funds: 0, estimated: 0, holdings: 0, value: null },
      }),
    );
    expect(await screen.findByText('No companies on record')).toBeInTheDocument();
    expect(screen.queryByTestId('company-tiles')).toBeNull();
    expect(await screen.findByRole('button', { name: 'Add company' })).toBeInTheDocument();
    expect(await screen.findByRole('link', { name: 'Add files' })).toBeInTheDocument();
  });

  it('says so when only sold ones are left, and when the list cannot be read', async () => {
    openList(companyListFixture([mossRow()]));
    expect(await screen.findByText('No company is held now')).toBeInTheDocument();
    cleanup();
    mock({ [COMPANIES]: failing(501, COMPANIES) });
    renderWithQuery(<CompaniesPage />);
    expect(await screen.findByTestId('companies-unavailable')).toBeInTheDocument();
  });
});

describe('the page of a company', () => {
  it('shows who holds it: each position with its figures, and each fund with our part', async () => {
    openCompany();
    expect(await screen.findByRole('heading', { level: 1 })).toHaveTextContent(
      'Trial Cedar Holdings',
    );
    expect(tile('Held directly')).toHaveTextContent('$12.0M');
    expect(tile('Share of NAV')).toHaveTextContent('34.8%');
    expect(tile('Remaining cost')).toHaveTextContent('$10.0M');
    expect(tile('Gross MOIC')).toHaveTextContent('1.20x');
    expect(tile('Gross IRR')).toHaveTextContent('8.5%');
    expect(tile('Through funds, estimated')).toHaveTextContent('$3.0M1 fund, in no NAV');
    const ours = await table('Our positions');
    expect(rowsOf(ours)[0]).toMatch(/^CB-001 \| Sample Beach Co-Invest I/);
    expect(within(ours).getByRole('link', { name: 'CB-001' })).toHaveAttribute(
      'href',
      `/portfolio/${companyPositionFixture().id}`,
    );
    expect(rowsOf(await table('Funds that hold it'))).toEqual([
      'Example Growth Partners IVExample Growth Partners | Mar 31, 2025 | $100.0M | $150.0M | 40.0% | 2.0%$20.0M of $1,000.0M | $3.0M',
    ]);
    expect(rowsOf(await table('Its quarters'))).toEqual([
      'Mar 31, 2025 | $100.0M+25.0% YoY | $20.0M-10.0% YoY | 20.0% | $240.0M | 12.0x | $70.0M | 3.5x',
    ]);
    expect(screen.getByRole('group', { name: 'NAV by quarter' })).toBeInTheDocument();
    expect(await screen.findByRole('button', { name: 'Edit' })).toBeInTheDocument();
    expect(screen.queryByRole('table', { name: 'Deals about it' })).toBeNull();
  });

  it('has a file for each of its tables, which names the company', async () => {
    const deal = { id: CO.fund, name: 'Project Larch', stage: 'Screening' } as const;
    const second = companyPositionFixture({ id: CO.coInvestTwo, investmentNumber: 'CB-003' });
    openCompany({
      ...fernRow({ id: CO.cedar }),
      positions: [
        companyPositionFixture(),
        {
          ...second,
          flags: [
            {
              code: 'leverage_above_max',
              severity: 'bad',
              message: 'Net debt / EBITDA is 7.2x.',
              value: '7.2',
              threshold: '7',
            },
          ],
        },
      ],
      metrics: pooledFixture({ count: 2, nav: '13000000' }),
      funds: [
        companyFundFixture(),
        companyFundFixture(
          { id: CO.elm, name: 'Sample Harvest Fund II', finalSize: null },
          { reason: 'no_final_size', share: null, value: null, cost: null },
        ),
      ],
      deals: [{ ...deal, receivedDate: '2025-06-02' }],
    });
    await table('Our positions');
    const { titles, wrong } = await everyFile();
    expect(titles).toEqual([
      'Our positions',
      'On the watchlist',
      'Funds that hold it',
      'Deals about it',
      'Its quarters',
    ]);
    expect(wrong).toEqual([]);
    const { name, file } = await downloadOf('Our positions');
    expect(name).toBe('our-positions-trial-fern-logistics-2025-08-15.xlsx');
    expect(file.about.get('Record')).toBe('Trial Fern Logistics');
  });

  it('adds up two positions, says which quarter each gave, and why each is flagged', async () => {
    const second = companyPositionFixture({
      id: CO.coInvestTwo,
      investmentNumber: 'CB-003',
      vehicleId: CO.coInvestTwo,
      vehicleName: 'Sample Beach Co-Invest II',
      cost: null,
      flags: [
        {
          code: 'leverage_above_max',
          severity: 'bad',
          message: 'Net debt / EBITDA is 7.2x.',
          value: '7.2',
          threshold: '7',
        },
      ],
    });
    const [quarter] = companyDetailFixture().quarters;
    openCompany({
      ...fernRow({ id: CO.cedar }),
      metrics: pooledFixture({ count: 2, nav: '13000000' }),
      positions: [companyPositionFixture(), second],
      funds: [],
      quarters: [
        quarter!,
        {
          ...quarter!,
          ebitdaLtm: '25000000.00',
          investment: { id: second.id, investmentNumber: 'CB-003' },
        },
      ],
    });
    const ours = await table('Our positions');
    expect(within(ours).getAllByRole('row')).toHaveLength(4);
    expect(rowsOf(ours).at(-1)).toMatch(/^Total \| .*\$13\.0M/);
    expect(rowsOf(await table('Its quarters')).map((row) => row.split(' | ').at(-1))).toEqual([
      'CB-001',
      'CB-003',
    ]);
    const flagged = await table('On the watchlist');
    expect(flagged).toHaveTextContent('CB-003');
    expect(flagged).toHaveTextContent('Net debt / EBITDA is 7.2x.');
    expect(flagged).not.toHaveTextContent('CB-001');
    expect(screen.queryByRole('table', { name: 'Funds that hold it' })).toBeNull();
  });

  it('says why our part through a fund is open, and offers what closes it', async () => {
    openCompany({
      ...oakRow({ id: CO.cedar, through: { ...oakRow().through, estimated: 0, value: null } }),
      metrics: pooledFixture({ count: 0, nav: null }),
      positions: [],
      quarters: [],
      values: [],
      funds: [
        companyFundFixture(
          { finalSize: null },
          { reason: 'no_final_size', share: null, value: null, cost: null },
        ),
      ],
    });
    const funds = await table('Funds that hold it');
    expect(funds).toHaveTextContent("The fund's final size is not on record");
    expect(
      await within(funds).findByRole('button', { name: /Add its final size/ }),
    ).toBeInTheDocument();
    // With no position of ours there is nothing to show of returns, of values or of quarters.
    expect(screen.queryByRole('table', { name: 'Our positions' })).toBeNull();
    expect(screen.queryByTestId('company-tiles')).toBeNull();
    expect(screen.queryByText('NAV by quarter')).toBeNull();
    expect(screen.getByTestId('company-not-held')).toHaveTextContent(
      'No position you can see is in this company.',
    );
  });

  it('takes what a fund states of it from the line that lacks it, for this fund and this company', async () => {
    openCompany({
      funds: [
        companyFundFixture(
          { asOf: null, cost: null, value: null, ownership: null },
          { reason: 'not_stated', value: null, cost: null },
        ),
      ],
    });
    const funds = await table('Funds that hold it');
    const add = await within(funds).findByRole('button', {
      name: 'Add what Example Growth Partners IV states of Trial Cedar Holdings',
    });
    await userEvent.click(add);
    const panel = await screen.findByRole('dialog', { name: 'Add what the fund states' });
    // The page knows whose figures they are, so the form asks for the figures alone.
    expect(
      within(panel).queryByRole('combobox', { name: /Fund|Company|Sponsor|Sector/ }),
    ).toBeNull();
    expect(within(panel).getAllByRole('textbox')).toHaveLength(3);
    fireEvent.change(within(panel).getByLabelText('As of'), { target: { value: '2025-06-30' } });
    await userEvent.type(
      within(panel).getByRole('textbox', { name: "Fund's value" }),
      '80,000,000',
    );
    await userEvent.click(within(panel).getByRole('button', { name: 'Add what the fund states' }));
    await waitFor(() => expect(sentPosts()).toHaveLength(1));
    expect(sentPosts()).toEqual([
      [
        '/api/v1/book/entries',
        {
          kind: 'fund_holding',
          values: {
            fund: 'Example Growth Partners IV',
            company: 'Trial Cedar Holdings',
            asOf: '2025-06-30',
            value: '80000000',
          },
        },
      ],
    ]);
  });

  it('lists the deals about it, and opens for a company nobody holds yet', async () => {
    openCompany({
      ...elmRow({ id: CO.cedar, through: { ...elmRow().through, otherFunds: [] } }),
      metrics: pooledFixture({ count: 0, nav: null }),
      positions: [],
      funds: [],
      quarters: [],
      values: [],
      deals: [
        { id: CO.fund, name: 'Project Larch', stage: 'Screening', receivedDate: '2025-06-02' },
      ],
    });
    expect(rowsOf(await table('Deals about it'))).toEqual([
      'Project Larch | Screening | Jun 2, 2025',
    ]);
    expect(screen.getByTestId('company-not-held')).toHaveTextContent(
      'No position you can see is in this company, and no fund you can see holds it.',
    );
  });

  it('shows the documents of all of its positions and deals, with whose each is', async () => {
    const asked: string[] = [];
    openCompany(
      {},
      {
        routes: {
          '/api/v1/documents': (url) => {
            asked.push(url.search);
            return documents();
          },
        },
      },
    );
    expect(await screen.findByTestId('company-documents-empty')).toBeInTheDocument();
    expect(asked).toEqual([`?limit=200&companyId=${CO.cedar}`]);
    // A paper is kept with a position or a deal: there is no adding one to a company.
    expect(otherButtons(screen.getByTestId('company-documents'))).toEqual([]);
  });

  it('says that a company is not there, whoever may not know of it', async () => {
    params.id = CO.moss;
    mock({ [`${COMPANIES}/${CO.moss}`]: failing(404, COMPANIES) });
    renderWithQuery(<CompanyPage />);
    expect(await screen.findByText('Company not found or not visible to you')).toBeInTheDocument();
    expect(cedarRow().name).toBe('Trial Cedar Holdings');
  });
});
