import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { NO_FUND_TERMS, sponsorDetail, sponsorPage } from '@pb/contracts';
import { namesHold } from '@pb/workflows';
import { failing, mockApi, narrowing, ok } from '../../test/api-mock.js';
import { downloadOf, exportRoute, shownTable } from '../../test/downloads.js';
import {
  COVERAGE_LINE,
  ID,
  openPooledFixture,
  openPositions,
  reasonsIn,
} from '../../test/fixtures.js';
import { NO_RATE } from '../../test/fixtures-currency.js';
import {
  fundCommitmentFixture,
  NOT_CALCULABLE,
  sponsorDetailFixture,
  sponsorPageFixture,
  VS_ID,
} from '../../test/fixtures-vehicles-sponsors.js';
import { comingBackFixture, DEAL_PATHS, offerLogFixture } from '../../test/fixtures-dossier.js';
import { sentPosts } from '../../test/fixtures-valuations.js';
import { pageOfNotes } from '../../test/notes-api.js';
import { renderWithQuery } from '../../test/render.js';
import { searchNow, setSearch } from '../../test/router-mock.js';
import { differences } from '../../test/same-table.js';
import { SponsorDetailPage, SponsorsPage } from './Sponsors.js';

const params = vi.hoisted(() => ({ id: '' }));

vi.mock('@tanstack/react-router', async () => ({
  ...(await import('../../test/router-mock.js')).routerMock(),
  useParams: () => ({ id: params.id }),
}));

const SPONSORS = '/api/v1/sponsors?limit=200';
const bySearch = narrowing((items) => sponsorPageFixture(items), sponsorPageFixture().items, {
  q: (sponsor, words) => namesHold([sponsor.name], words),
});
const sponsorPath = (id: string): string => `/api/v1/sponsors/${id}`;
const EM_DASH = String.fromCharCode(0x2014);

function rowWith(table: HTMLElement, text: string): HTMLElement {
  const row = within(table).getByText(text).closest('tr');
  if (row === null) throw new Error(`no row holds ${text}`);
  return row;
}

describe('sponsor fixtures', () => {
  it('parse through the contract schemas', () => {
    expect(() => sponsorPage.parse(sponsorPageFixture())).not.toThrow();
    expect(() => sponsorDetail.parse(sponsorDetailFixture())).not.toThrow();
  });
});

describe('sponsors directory', () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('lists each sponsor with a link, a tier chip, HQ, funds and active positions', async () => {
    mockApi({ [SPONSORS]: ok(sponsorPageFixture()) });
    renderWithQuery(<SponsorsPage />);
    const table = await screen.findByRole('table', { name: 'Sponsors' });
    expect(within(table).getAllByRole('row')).toHaveLength(4);
    expect(
      screen.getByText("Contacts and interactions on each sponsor's page"),
    ).toBeInTheDocument();
    expect(document.body.textContent).not.toContain('not built yet');
    expect(within(table).getByRole('link', { name: 'Kelpwood Capital Partners' })).toHaveAttribute(
      'href',
      `/sponsors/${VS_ID.sponsorKelpwood}`,
    );
    const kelpwood = rowWith(table, 'Kelpwood Capital Partners');
    expect(within(kelpwood).getByText('Active')).toHaveClass('pb-badge-plain');
    expect(within(kelpwood).getByText('North america')).toBeInTheDocument();
    expect(within(kelpwood).getByText('2')).toHaveClass('num');
    expect(within(kelpwood).getByText('7')).toHaveClass('num');
    expect(within(rowWith(table, 'Marram Equity Partners')).getByText('Core')).toHaveClass(
      'pb-badge-brand',
    );
    // A missing HQ shows the placeholder, muted; a sponsor on watch gets the watch tone and the word.
    const cliffside = rowWith(table, 'Cliffside Equity Partners');
    expect(within(cliffside).getByText('-')).toHaveClass('is-missing');
    expect(within(cliffside).getByText('Watch')).toHaveClass('pb-badge-watch');
    expect(screen.getByTestId('sponsors-count')).toHaveTextContent('3 sponsors');
    expect(screen.getByRole('heading', { name: 'Sponsors' })).toBeInTheDocument();
    // The count is the header's meta; what narrows the table and takes it away stands over it,
    // and the table has no section title of its own.
    const header = screen
      .getByRole('heading', { level: 1, name: 'Sponsors' })
      .closest('.pb-banner');
    expect(header).toContainElement(screen.getByTestId('sponsors-count'));
    expect(screen.getByRole('searchbox', { name: 'Search' })).toHaveAttribute(
      'placeholder',
      'Search sponsors',
    );
    expect(screen.queryByRole('heading', { name: 'Directory' })).toBeNull();
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
    expect(document.body.textContent).not.toContain(EM_DASH);
  });

  it('asks the API for the words once typing stops, keeps them in the address and says when nothing matches', async () => {
    mockApi({ '/api/v1/sponsors': bySearch });
    renderWithQuery(<SponsorsPage />);
    const search = await screen.findByRole('searchbox', { name: 'Search' });
    await userEvent.type(search, 'KELP');
    await waitFor(() =>
      expect(screen.getByTestId('sponsors-count')).toHaveTextContent('1 of 3 sponsors'),
    );
    expect(searchNow()).toEqual({ q: 'KELP' });
    const table = screen.getByRole('table', { name: 'Sponsors' });
    expect(within(table).getAllByRole('row')).toHaveLength(2);
    await userEvent.clear(search);
    await userEvent.type(search, 'harbour');
    expect(await screen.findByTestId('sponsors-no-match')).toHaveTextContent(
      'No sponsor matches "harbour"',
    );
    expect(screen.queryByRole('table', { name: 'Sponsors' })).not.toBeInTheDocument();
    expect(screen.getByTestId('sponsors-count')).toHaveTextContent('0 of 3 sponsors');
    expect(screen.queryByRole('button', { name: 'Download: Sponsors' })).toBeNull();
    await userEvent.clear(search);
    await waitFor(() =>
      expect(
        within(screen.getByRole('table', { name: 'Sponsors' })).getAllByRole('row'),
      ).toHaveLength(4),
    );
    expect(searchNow()).toEqual({});
  });

  it('takes away the sponsors the search leaves, as the table shows them', async () => {
    setSearch({ q: 'equity' });
    mockApi({ '/api/v1/sponsors': bySearch, '/api/v1/exports': exportRoute });
    renderWithQuery(<SponsorsPage />);
    await screen.findByRole('table', { name: 'Sponsors' });
    const { name, file } = await downloadOf('Sponsors');
    expect(name).toBe('sponsors-2025-08-15.xlsx');
    expect(differences(shownTable('Sponsors'), file)).toEqual([]);
    expect(file.rows).toHaveLength(2);
    expect(file.about.get('Filter: Search')).toBe('equity');
    expect(sentPosts()).toEqual([
      ['/api/v1/exports', { list: 'sponsors', filters: { q: 'equity' }, rows: 2 }],
    ]);
  });

  it('lists every sponsor, however many pages of them there are', async () => {
    const [first, ...rest] = sponsorPageFixture().items;
    mockApi({
      [SPONSORS]: ok(sponsorPageFixture([first!], 'next-page')),
      [`${SPONSORS}&cursor=next-page`]: ok(sponsorPageFixture(rest)),
    });
    renderWithQuery(<SponsorsPage />);
    expect((await screen.findByTestId('sponsors-count')).textContent).toBe('3 sponsors');
  });

  it('says no sponsor is visible when the directory is empty', async () => {
    mockApi({ [SPONSORS]: ok(sponsorPageFixture([])) });
    renderWithQuery(<SponsorsPage />);
    expect(await screen.findByTestId('sponsors-empty')).toHaveTextContent('No sponsors visible');
    expect(screen.queryByRole('searchbox', { name: 'Search' })).not.toBeInTheDocument();
  });

  it('degrades a 403 or a 501 to an empty state that names the reason', async () => {
    mockApi({ [SPONSORS]: failing(403, '/api/v1/sponsors') });
    renderWithQuery(<SponsorsPage />);
    expect(await screen.findByTestId('sponsors-unavailable')).toHaveTextContent(
      'Sponsors: not visible to your role',
    );
    cleanup();
    vi.restoreAllMocks();

    mockApi({ [SPONSORS]: failing(501, '/api/v1/sponsors') });
    renderWithQuery(<SponsorsPage />);
    expect(await screen.findByTestId('sponsors-unavailable')).toHaveTextContent(
      'Sponsors: not available yet',
    );
    expect(screen.queryByTestId('error-state')).not.toBeInTheDocument();
  });
});

describe('sponsor 360', () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('shows the banner, description, tiles, NAV by position, funds, positions and commitments', async () => {
    params.id = VS_ID.sponsorKelpwood;
    mockApi({
      [sponsorPath(VS_ID.sponsorKelpwood)]: ok(sponsorDetailFixture()),
      [`${sponsorPath(VS_ID.sponsorKelpwood)}/contacts`]: ok({ items: [] }),
      [`${sponsorPath(VS_ID.sponsorKelpwood)}/interactions`]: ok(pageOfNotes([])),
      [DEAL_PATHS.offers]: ok(offerLogFixture()),
      [DEAL_PATHS.comingBack]: ok(comingBackFixture({ items: [] })),
    });
    renderWithQuery(<SponsorDetailPage />);
    const banner = await screen.findByTestId('sponsor-banner');
    expect(
      within(banner).getByRole('heading', { name: 'Kelpwood Capital Partners' }),
    ).toBeInTheDocument();
    for (const item of ['Active tier', 'HQ North america', '2 funds']) {
      expect(within(banner).getByText(item)).toBeInTheDocument();
    }
    expect(screen.getByTestId('sponsor-description')).toHaveTextContent(
      'Control buyouts and growth investments in the middle market.',
    );
    expect(
      within(screen.getByRole('navigation', { name: 'Breadcrumb' })).getByRole('link', {
        name: 'Sponsors',
      }),
    ).toHaveAttribute('href', '/sponsors');

    const tiles = screen.getByTestId('sponsor-tiles');
    const tile = (label: string): HTMLElement => within(tiles).getByRole('group', { name: label });
    expect(tile('Positions')).toHaveTextContent('21 active');
    expect(tile('Invested')).toHaveTextContent('$35.5M');
    expect(tile('NAV')).toHaveTextContent('$8.7MLocked marks, with cash since');
    expect(tile('Gross MOIC')).toHaveTextContent('1.15x');
    expect(tile('Gross IRR')).toHaveTextContent('2.3%Pooled cash flows to each Locked mark, XIRR');
    expect(tile('Committed')).toHaveTextContent('$33.0M2 commitments');

    // Only the active position with a NAV is charted; the realized one carries no NAV.
    const chart = screen.getByRole('group', { name: 'NAV by position' });
    expect(
      within(chart)
        .getAllByRole('img')
        .map((b) => b.getAttribute('aria-label')),
    ).toEqual(['Meridian Data Partners: $8.7M']);

    const funds = screen.getByRole('table', { name: 'Funds' });
    const fundOne = rowWith(funds, 'Kelpwood Fund I');
    // Aliases as a comma list, not chips.
    expect(within(fundOne).getByText('KF I, Kelpwood I')).toBeInTheDocument();
    expect(fundOne.querySelector('.pb-badge')).toBeNull();
    expect(within(fundOne).getByText('$4,000.0M')).toHaveClass('num');
    expect(within(fundOne).getByText('$3,916.7M')).toBeInTheDocument();
    expect(within(fundOne).getByText('$25.0M')).toBeInTheDocument();
    // A fund in another currency shows its code, never a dollar sign; no final size yet is missing.
    const fundThree = rowWith(funds, 'Kelpwood Fund III');
    expect(within(fundThree).getByText('EUR 500.0M')).toBeInTheDocument();
    expect(within(fundThree).getByText('-')).toHaveClass('is-missing');
    expect(within(fundThree).getByText('None')).toBeInTheDocument();
    expect(within(fundThree).getByText('Growth')).toBeInTheDocument();
    // What each fund charges, to the last decimal, and when it stops investing and ends.
    for (const text of [
      '1.75% fee, 20% carry, 8% preferred return',
      'Investment period ended Mar 31, 2020',
      'Term ends Nov 30, 2025, in 5 months',
    ])
      expect(within(fundOne).getByText(text)).toBeInTheDocument();
    expect(within(fundThree).getByText('2% fee')).toBeInTheDocument();

    const positions = screen.getByRole('table', { name: 'Our positions' });
    expect(within(positions).getByRole('link', { name: 'Meridian Data Partners' })).toHaveAttribute(
      'href',
      `/portfolio/${ID.inv1}`,
    );
    const meridian = rowWith(positions, 'Meridian Data Partners');
    expect(within(meridian).getByText('Beach Co-Invest Fund I')).toBeInTheDocument();
    expect(within(meridian).getByText('Co invest equity')).toBeInTheDocument();
    expect(within(meridian).getByText('1.57x')).toBeInTheDocument();
    expect(within(meridian).getByText('Active')).toBeInTheDocument();
    expect(
      within(rowWith(positions, 'Cobalt Components Corp')).getByText('Realized'),
    ).toBeVisible();
    expect(
      within(positions).getByRole('rowheader', { name: 'Total' }).closest('tr'),
    ).toHaveTextContent('$35.5M$8.7M1.15x2.3%');

    const commitments = screen.getByRole('table', { name: 'Commitments' });
    expect(within(commitments).getByRole('columnheader', { name: 'Client' })).toBeInTheDocument();
    expect(
      within(commitments).getByRole('link', { name: 'Client Gamma Separate Account' }),
    ).toHaveAttribute('href', `/portfolio/vehicles/${VS_ID.vehicleSma}`);
    const smaRow = rowWith(commitments, 'Client Gamma Insurance');
    expect(within(smaRow).getByText('$8.0M')).toBeInTheDocument();
    // The figures of a commitment read as on the commitments page.
    expect(
      within(commitments)
        .getAllByRole('columnheader')
        .map((h) => h.textContent),
    ).toEqual([
      'Vehicle',
      'Sponsor fund',
      'Client',
      'Committed',
      'Called',
      'Distributed',
      'Unfunded',
      'NAV',
      'TVPI',
      'IRR',
    ]);
    // No cash flow and no value yet: placeholders, never a zero.
    for (const cell of within(smaRow).getAllByRole('cell').slice(4))
      expect(cell).toHaveClass('is-missing');
    const primaryRow = rowWith(commitments, 'Kelpwood Fund I');
    expect(within(primaryRow).getAllByRole('cell')[2]).toHaveClass('is-missing');
    expect(
      within(commitments).getByRole('rowheader', { name: 'Total' }).closest('tr'),
    ).toHaveTextContent('$33.0M');
    expect(screen.getByText(/no cash flow and no statement on record .* shows -/)).toBeVisible();

    // Contacts and interactions are sections of their own (Relationships.test.tsx); what M6 still
    // owes is one line under them, and no section is titled by what is missing.
    expect(await screen.findByTestId('sponsor-contacts-empty')).toBeInTheDocument();
    expect(screen.getByTestId('sponsor-relationship-later')).toHaveTextContent(
      'The relationship score, warm paths, cooling alerts and coverage are not built in this version.',
    );
    expect(document.body.textContent).not.toContain('Not built yet');
    expect(screen.getByTestId('sponsor-calc-version')).toHaveTextContent(
      'Figures use calculation rules version 0.1.0.',
    );
    // Funds first, then our positions and the NAV of each, the commitments, what it offered us, what
    // the funds hold and the contacts. It is expected to raise nothing: no section speaks of that.
    expect(await screen.findByRole('table', { name: 'Offers and answers' })).toBeVisible();
    expect(
      screen.getAllByRole('heading', { level: 2 }).map((h) => h.firstChild?.textContent),
    ).toEqual([
      'Funds',
      'Our positions',
      'Exposure',
      'Commitments',
      'Offers and answers',
      'What its funds hold',
      'Contacts',
      'Interactions',
    ]);
    expect(screen.getByRole('status')).toBeEmptyDOMElement();
    expect(document.body.textContent).not.toContain(EM_DASH);
  });

  it('shows the placeholder where nobody has given the terms of a fund', async () => {
    params.id = VS_ID.sponsorKelpwood;
    const sponsor = sponsorDetailFixture();
    mockApi({
      [sponsorPath(VS_ID.sponsorKelpwood)]: ok({
        ...sponsor,
        funds: sponsor.funds.map((f) => ({ ...f, terms: NO_FUND_TERMS })),
      }),
      [`${sponsorPath(VS_ID.sponsorKelpwood)}/contacts`]: ok({ items: [] }),
      [`${sponsorPath(VS_ID.sponsorKelpwood)}/interactions`]: ok({ items: [], nextCursor: null }),
    });
    renderWithQuery(<SponsorDetailPage />);
    const funds = await screen.findByRole('table', { name: 'Funds' });
    const heads = within(funds).getAllByRole('columnheader');
    const at = heads.findIndex((head) => head.textContent === 'Terms');
    const cell = within(rowWith(funds, 'Kelpwood Fund I')).getAllByRole('cell')[at];
    expect(cell).toHaveTextContent(/^-$/);
    expect(cell).toHaveClass('is-missing');
  });

  it('shows a sponsor with no positions as counts and commitments, without blank figures', async () => {
    params.id = VS_ID.sponsorCliffside;
    mockApi({
      [sponsorPath(VS_ID.sponsorCliffside)]: ok(
        sponsorDetailFixture({
          id: VS_ID.sponsorCliffside,
          name: 'Cliffside Equity Partners',
          hqGeography: null,
          description: null,
          fundCount: 0,
          activeInvestments: 0,
          funds: [],
          positions: [],
          commitments: [fundCommitmentFixture()],
          metrics: NOT_CALCULABLE,
          totalCommitted: '25000000.00',
        }),
      ),
    });
    renderWithQuery(<SponsorDetailPage />);
    const banner = await screen.findByTestId('sponsor-banner');
    expect(within(banner).getByText('HQ not recorded')).toBeInTheDocument();
    expect(within(banner).getByText('0 funds')).toBeInTheDocument();
    expect(screen.queryByTestId('sponsor-description')).not.toBeInTheDocument();
    const tiles = screen.getByTestId('sponsor-tiles');
    expect(
      within(tiles)
        .getAllByRole('group')
        .map((g) => g.getAttribute('aria-label')),
    ).toEqual(['Positions', 'Committed']);
    expect(within(tiles).getByRole('group', { name: 'Committed' })).toHaveTextContent(
      '$25.0M1 commitment',
    );
    // No zero NAV is shown for a sponsor with nothing to pool.
    expect(within(tiles).queryByText('$0.0M')).not.toBeInTheDocument();
    expect(screen.queryByRole('group', { name: 'NAV by position' })).not.toBeInTheDocument();
    // Two figures make a short strip whose cells are as wide as they need.
    expect(tiles).toHaveClass('is-compact');
    // An empty section is one muted line.
    expect(screen.getByTestId('sponsor-funds-empty')).toHaveTextContent('No funds recorded');
    expect(screen.getByTestId('sponsor-funds-empty').tagName).toBe('P');
    expect(screen.getByTestId('sponsor-positions-empty')).toHaveTextContent(
      'No positions with this sponsor',
    );
    const commitments = screen.getByRole('table', { name: 'Commitments' });
    expect(
      within(commitments).queryByRole('columnheader', { name: 'Client' }),
    ).not.toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(/no (recorded )?cash flow/);
  });

  it('does not say of a commitment whose payments are missing that nothing was called', async () => {
    params.id = VS_ID.sponsorCliffside;
    const open = { called: null, distributed: null, recallable: null, unfunded: null } as const;
    mockApi({
      [sponsorPath(VS_ID.sponsorCliffside)]: ok(
        sponsorDetailFixture({
          id: VS_ID.sponsorCliffside,
          commitments: [fundCommitmentFixture({ ...open, payments: 'missing' })],
        }),
      ),
    });
    renderWithQuery(<SponsorDetailPage />);
    const commitments = await screen.findByRole('table', { name: 'Commitments' });
    expect(rowWith(commitments, 'Kelpwood Fund I')).toHaveTextContent(
      'Payments missing from the record',
    );
    expect(document.body.textContent).not.toMatch(/no (recorded )?cash flow/);
  });

  it('counts what is still owed on a sale in the NAV and its bars, and calls it no active position', async () => {
    params.id = VS_ID.sponsorKelpwood;
    const fixture = sponsorDetailFixture();
    mockApi({
      [sponsorPath(VS_ID.sponsorKelpwood)]: ok({
        ...fixture,
        metrics: { ...fixture.metrics, nav: '10146412.16' },
        positions: fixture.positions.map((p) => (p.isActive ? p : { ...p, nav: '1400000.00' })),
      }),
      [`${sponsorPath(VS_ID.sponsorKelpwood)}/contacts`]: ok({ items: [] }),
      [`${sponsorPath(VS_ID.sponsorKelpwood)}/interactions`]: ok({ items: [], nextCursor: null }),
    });
    renderWithQuery(<SponsorDetailPage />);
    const tiles = await screen.findByTestId('sponsor-tiles');
    expect(within(tiles).getByRole('group', { name: 'NAV' })).toHaveTextContent(
      '$10.1MIncludes $1.4M still owed on sales',
    );
    const exposure = screen
      .getByRole('group', { name: 'NAV by position' })
      .closest<HTMLElement>('.pb-card')!;
    expect(exposure).toHaveTextContent('Active positions, and sales with money still owed');
    expect(exposure).toHaveTextContent(
      'NAV by position across 2 positions, 1 of them sold; the largest is Meridian Data Partners at $8.7M.',
    );
  });

  it('says which positions leave the figures open, and what the others come to', async () => {
    params.id = VS_ID.sponsorKelpwood;
    mockApi({
      [sponsorPath(VS_ID.sponsorKelpwood)]: ok(
        sponsorDetailFixture({ metrics: openPooledFixture() }),
      ),
      [`${sponsorPath(VS_ID.sponsorKelpwood)}/contacts`]: ok({ items: [] }),
      [`${sponsorPath(VS_ID.sponsorKelpwood)}/interactions`]: ok(pageOfNotes([])),
    });
    renderWithQuery(<SponsorDetailPage />);
    expect(await screen.findByTestId('coverage-note')).toHaveTextContent(COVERAGE_LINE);
  });

  it('is in US dollars, and says what is kept in another currency and what waits for a rate', async () => {
    params.id = VS_ID.sponsorKelpwood;
    const fixture = sponsorDetailFixture();
    const [first, ...others] = fixture.positions;
    const [promised, ...also] = fixture.commitments;
    if (first === undefined || promised === undefined)
      throw new Error('the fixture has a position and a commitment');
    const waits = { from: 'EUR', ratesMissing: NO_RATE };
    mockApi({
      [sponsorPath(VS_ID.sponsorKelpwood)]: ok(
        sponsorDetailFixture({
          positions: [
            { ...first, nav: null, grossMoic: null, converted: { ...waits, open: ['value'] } },
            ...others,
          ],
          commitments: [
            { ...promised, amount: null, converted: { ...waits, open: ['committed'] } },
            ...also,
          ],
          totalCommitted: null,
        }),
      ),
      [`${sponsorPath(VS_ID.sponsorKelpwood)}/contacts`]: ok({ items: [] }),
      [`${sponsorPath(VS_ID.sponsorKelpwood)}/interactions`]: ok(pageOfNotes([])),
    });
    renderWithQuery(<SponsorDetailPage />);
    const banner = await screen.findByTestId('sponsor-banner');
    expect(within(banner).getByText('In US dollars')).toBeInTheDocument();
    const tiles = screen.getByTestId('sponsor-tiles');
    expect(within(tiles).getByRole('group', { name: 'Committed' })).toHaveTextContent(
      /exchange rate/,
    );
    const table = screen.getByRole('table', { name: 'Our positions' });
    expect(rowWith(table, first.companyName)).toHaveTextContent('Kept in EUR');
    expect(reasonsIn(table, first.companyName)).toMatchObject({
      NAV: 'No exchange rate for EUR on Jun 30, 2022',
    });
    // The chart leaves it out and says why: never that it has no value.
    expect(
      screen.getByText(/1 active position has no exchange rate for its value and is not shown/),
    ).toBeInTheDocument();
  });

  it('says in its positions why each open figure is open, and in their total', async () => {
    params.id = VS_ID.sponsorKelpwood;
    mockApi({
      [sponsorPath(VS_ID.sponsorKelpwood)]: ok(
        sponsorDetailFixture({ positions: openPositions(), metrics: openPooledFixture() }),
      ),
      [`${sponsorPath(VS_ID.sponsorKelpwood)}/contacts`]: ok({ items: [] }),
      [`${sponsorPath(VS_ID.sponsorKelpwood)}/interactions`]: ok(pageOfNotes([])),
    });
    renderWithQuery(<SponsorDetailPage />);
    const table = await screen.findByRole('table', { name: 'Our positions' });
    expect(reasonsIn(table, 'Trial Elm Software')).toMatchObject({
      Entry: 'No investment date on record',
      Invested: 'Payments missing from the record',
      'Gross MOIC': 'Payments missing from the record',
    });
    expect(reasonsIn(table, 'Trial Dune Foods')['Gross MOIC']).toBe(
      'What was received is not on record',
    );
    expect(reasonsIn(table, 'Trial Iris Tools')).toMatchObject({
      NAV: 'No Locked valuation',
      'Gross MOIC': 'No Locked valuation',
    });
    expect(table.querySelector('tfoot td')).toHaveAttribute(
      'title',
      'Not calculable: 1 of 2 positions has payments missing from the record',
    );
  });

  it('says when no active position has a NAV yet', async () => {
    params.id = VS_ID.sponsorKelpwood;
    const fixture = sponsorDetailFixture();
    mockApi({
      [sponsorPath(VS_ID.sponsorKelpwood)]: ok({
        ...fixture,
        positions: fixture.positions.map((p) => (p.isActive ? { ...p, nav: null } : p)),
        commitments: [],
        totalCommitted: null,
      }),
    });
    renderWithQuery(<SponsorDetailPage />);
    expect(await screen.findByTestId('sponsor-nav-empty')).toHaveTextContent(
      'No active position with a NAV',
    );
    expect(
      screen.getByText('1 active position has no Locked valuation and is not shown.'),
    ).toBeInTheDocument();
    expect(screen.getByTestId('sponsor-commitments-empty')).toBeInTheDocument();
    expect(
      within(screen.getByTestId('sponsor-tiles')).getByRole('group', { name: 'Committed' }),
    ).toHaveTextContent('-No commitments to its funds');
  });

  it('says not found or not visible for a 404 and for a 403', async () => {
    for (const status of [404, 403] as const) {
      params.id = VS_ID.sponsorKelpwood;
      mockApi({
        [sponsorPath(VS_ID.sponsorKelpwood)]: failing(status, sponsorPath(VS_ID.sponsorKelpwood)),
      });
      renderWithQuery(<SponsorDetailPage />);
      expect(await screen.findByTestId('error-state')).toHaveTextContent(
        'Sponsor not found or not visible to you',
      );
      expect(
        within(screen.getByRole('navigation', { name: 'Breadcrumb' })).getByRole('link', {
          name: 'Sponsors',
        }),
      ).toHaveAttribute('href', '/sponsors');
      cleanup();
      vi.restoreAllMocks();
    }
  });

  it('degrades a 501 to an empty state rather than an error', async () => {
    params.id = VS_ID.sponsorKelpwood;
    mockApi({
      [sponsorPath(VS_ID.sponsorKelpwood)]: failing(501, sponsorPath(VS_ID.sponsorKelpwood)),
    });
    renderWithQuery(<SponsorDetailPage />);
    expect(await screen.findByText('This sponsor: not available yet')).toBeInTheDocument();
    expect(screen.queryByTestId('error-state')).not.toBeInTheDocument();
  });
});
