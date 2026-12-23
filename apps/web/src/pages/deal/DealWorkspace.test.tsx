import type { ReactElement, ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { InvestmentDetail } from '@pb/contracts';
import { investmentQuery } from '../../app/queries.js';
import { clearCredential, setCredential } from '../../app/session.js';
import { mockApi, ok, problemFixture } from '../../test/api-mock.js';
import type { MockResponse } from '../../test/api-mock.js';
import { mockBookApi } from '../../test/book-api.js';
import { commitmentFixture, commitmentListFixture } from '../../test/fixtures-capital.js';
import {
  creditDetailFixture,
  DEAL_ID,
  DEAL_PATHS,
  dealDetailFixture,
  FUND_COMMITMENT_ID,
  fundDetailFixture,
  statedFixture,
} from '../../test/fixtures-deal.js';
import { rolePrincipal } from '../../test/fixtures-valuations.js';
import { renderWithQuery } from '../../test/render.js';
import { InvestmentDetailPage } from '../InvestmentDetail.js';
import { DealWorkspace } from './DealWorkspace.js';
import { UnderwritingCard } from './UnderwritingCard.js';
import { readFixture, UW_INVESTMENT, UW_PATH } from './underwriting.fixtures.js';

/** The position in the address when it is not the one of the fixtures, and what the open tab shows. */
const page = vi.hoisted(() => ({ id: null as string | null, tab: (): ReactNode => null }));
vi.mock('@tanstack/react-router', async () => {
  const { routerMock } = await import('../../test/router-mock.js');
  const { DEAL_ID: id } = await import('../../test/fixtures-deal.js');
  return {
    ...routerMock(),
    useParams: () => ({ id: page.id ?? id }),
    Outlet: () => <page.tab />,
  };
});

const EM_DASH = String.fromCharCode(0x2014);

const COMMITMENTS = '/api/v1/commitments';

/** The commitments list with the fund position's own commitment in it: 40.0 committed, 23.5 called. */
const withFundCommitment = (row: Parameters<typeof commitmentFixture>[0] = {}) => {
  const list = commitmentListFixture();
  return {
    ...list,
    items: [
      ...list.items,
      commitmentFixture({
        id: FUND_COMMITMENT_ID,
        vehicleName: 'Beach Credit Partners I',
        vehicleType: 'vehicle_type.private_credit',
        sponsorName: 'Samphire Credit Advisers',
        sponsorFundName: 'Samphire Direct Lending Fund II',
        vintage: 2024,
        strategy: 'strategy.credit',
        amount: '40000000.00',
        called: '23500000',
        distributed: '3315000',
        recallable: '800000',
        unfunded: '17300000',
        commitmentDate: '2024-03-15',
        positionId: DEAL_ID,
        investmentNumber: 'INV-0021',
        nav: '22180000',
        navDate: '2025-06-30',
        markReason: null,
        ...row,
      }),
    ],
  };
};

/** The paths asked of the API so far. */
const requested = (): string[] =>
  vi.mocked(globalThis.fetch).mock.calls.map(([input]) => {
    const raw = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    return new URL(raw, 'http://test.local').pathname;
  });

/** The tabs of the workspace, by the words on them. */
const tabNames = (): (string | null)[] =>
  within(screen.getByRole('navigation', { name: 'Deal workspace' }))
    .getAllByRole('link')
    .map((link) => link.textContent);

const serverError = (): MockResponse => ({
  status: 500,
  body: { ...problemFixture(404, DEAL_PATHS.detail), status: 500, title: 'Server error' },
});

describe('deal workspace', () => {
  afterEach(() => {
    page.id = null;
    page.tab = () => null;
    cleanup();
    vi.restoreAllMocks();
  });

  it('gives no investment date where the record has only the first day it knows of', async () => {
    mockApi({
      [DEAL_PATHS.detail]: ok(
        dealDetailFixture({ entryDate: '2025-06-30', entryDateKnown: false }),
      ),
    });
    renderWithQuery(<DealWorkspace />);
    const banner = await screen.findByTestId('detail-banner');
    expect(banner).toHaveTextContent('No investment date on record');
    expect(banner).not.toHaveTextContent('Investment date June 2025');
  });

  it('shows the banner, the shared tiles and every tab of the workspace', async () => {
    mockApi({ [DEAL_PATHS.detail]: ok(dealDetailFixture()) });
    renderWithQuery(<DealWorkspace />);
    const banner = await screen.findByTestId('detail-banner');
    expect(
      within(banner).getByRole('heading', { level: 1, name: 'Meridian Data Partners' }),
    ).toBeInTheDocument();
    expect(banner).toHaveTextContent('Beach Co-Invest Fund I');
    expect(banner).toHaveTextContent('Co invest equity');
    expect(banner).toHaveTextContent('Investment date November 2018');
    expect(banner).toHaveTextContent('Last valued Jun 30, 2025');
    expect(within(banner).getByText('Active')).toBeInTheDocument();
    // The trail: the portfolio, then the position's vehicle.
    const trail = within(banner).getByRole('navigation', { name: 'Breadcrumb' });
    expect(within(trail).getByRole('link', { name: 'Portfolio' })).toHaveAttribute(
      'href',
      '/portfolio',
    );
    expect(within(trail).getByRole('link', { name: 'Beach Co-Invest Fund I' })).toHaveAttribute(
      'href',
      `/portfolio/vehicles/${dealDetailFixture().vehicleId}`,
    );
    // The investment number and the state sit on the title's line, outside the heading.
    const aside = banner.querySelector('.pb-banner-title-aside');
    expect(aside).toHaveTextContent('INV-0001Active');
    expect(aside?.closest('h1')).toBeNull();
    // The vehicle is named once, in the trail; the meta line holds the rest.
    expect(banner.querySelector('.pb-meta')).not.toHaveTextContent('Beach Co-Invest Fund I');

    const tiles = screen.getByTestId('deal-tiles');
    expect(within(tiles).getByRole('group', { name: 'Invested capital' })).toHaveTextContent(
      '$6.9M',
    );
    expect(within(tiles).getByRole('group', { name: 'Current NAV' })).toHaveTextContent(
      '$27.4MLocked Jun 30, 2025',
    );
    expect(within(tiles).getByRole('group', { name: 'Gross MOIC' })).toHaveTextContent('4.29x');
    // The IRR runs over the cash up to the value's own date, and the tile says which.
    expect(within(tiles).getByRole('group', { name: 'Gross IRR' })).toHaveTextContent(
      '25.0%Position cash flows to Jun 30, 2025, XIRR',
    );
    expect(within(tiles).queryByRole('group', { name: 'Par' })).not.toBeInTheDocument();

    const nav = screen.getByRole('navigation', { name: 'Deal workspace' });
    // Still the tabs' row (and so still out of the page's entrance), kept in view by the stylesheet.
    expect(nav).toHaveClass('pb-tabs', 'pb-deal-tabs');
    // All but the classes of shares, which wait for who is signed in.
    expect(tabNames()).toEqual([
      'Overview',
      'Performance',
      'Sponsor and contacts',
      'Diligence',
      'Closing',
      'Valuations',
      'Capital activity',
      'Documents',
      'Tasks',
      'Activity',
    ]);
    expect(within(nav).getByRole('link', { name: 'Overview' })).toHaveAttribute(
      'href',
      `/portfolio/${DEAL_ID}`,
    );
    expect(within(nav).getByRole('link', { name: 'Performance' })).toHaveAttribute(
      'href',
      `/portfolio/${DEAL_ID}/performance`,
    );
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
    expect(document.body.textContent).not.toContain(EM_DASH);
  });

  it('has the classes of shares between the closing and the valuations, for whoever reads them', async () => {
    mockApi({
      [DEAL_PATHS.detail]: ok(dealDetailFixture()),
      [DEAL_PATHS.me]: ok(rolePrincipal(['auditor'])),
    });
    renderWithQuery(<DealWorkspace />);
    expect(await screen.findByRole('link', { name: 'Securities' })).toHaveAttribute(
      'href',
      `/portfolio/${DEAL_ID}/securities`,
    );
    expect(tabNames().slice(4, 7)).toEqual(['Closing', 'Securities', 'Valuations']);
  });

  it('leaves the classes of shares out for a role that does not read them', async () => {
    mockApi({
      [DEAL_PATHS.detail]: ok(dealDetailFixture()),
      [DEAL_PATHS.me]: ok(rolePrincipal(['viewer'])),
    });
    renderWithQuery(<DealWorkspace />);
    await screen.findByTestId('detail-banner');
    await waitFor(() => expect(requested()).toContain(DEAL_PATHS.me));
    expect(tabNames()).toHaveLength(10);
    expect(tabNames()).not.toContain('Securities');
  });

  it('shows the private credit tiles from docs/06: funded, par, fair value, current yield and IRR', async () => {
    mockApi({ [DEAL_PATHS.detail]: ok(creditDetailFixture()) });
    renderWithQuery(<DealWorkspace />);
    const tiles = await screen.findByTestId('deal-tiles');
    const names = within(tiles)
      .getAllByRole('group')
      .map((g) => g.getAttribute('aria-label'));
    expect(names).toEqual(['Funded', 'Par', 'Fair value', 'Current yield', 'Gross IRR']);
    expect(within(tiles).getByRole('group', { name: 'Par' })).toHaveTextContent(
      '$9.9MAs of Jun 30, 2025',
    );
    expect(within(tiles).getByRole('group', { name: 'Current yield' })).toHaveTextContent('11.23%');
  });

  it('shows a fund position by its commitment: committed, called, unfunded and NAV, and no company or loan tile', async () => {
    mockApi({
      [DEAL_PATHS.detail]: ok(fundDetailFixture()),
      [DEAL_PATHS.me]: ok(rolePrincipal(['operations'])),
      [COMMITMENTS]: ok(withFundCommitment()),
    });
    renderWithQuery(<DealWorkspace />);
    const banner = await screen.findByTestId('detail-banner');
    expect(
      within(banner).getByRole('heading', { level: 1, name: 'Samphire Direct Lending Fund II' }),
    ).toBeInTheDocument();
    expect(banner).toHaveTextContent('INV-0021');
    expect(banner).toHaveTextContent('Last valued Jun 30, 2025');
    const tiles = screen.getByTestId('deal-tiles');
    const names = within(tiles)
      .getAllByRole('group')
      .map((g) => g.getAttribute('aria-label'));
    expect(names).toEqual(['Committed', 'Called', 'Unfunded', 'NAV']);
    // The three figures are the commitment's own row; the NAV is the position's Locked mark.
    expect(within(tiles).getByRole('group', { name: 'Committed' })).toHaveTextContent(
      '$40.0MCommitment of Mar 15, 2024',
    );
    expect(within(tiles).getByRole('group', { name: 'Called' })).toHaveTextContent(
      '$23.5MContributions to date',
    );
    expect(within(tiles).getByRole('group', { name: 'Unfunded' })).toHaveTextContent(
      '$17.3MCommitted less called, plus recallable',
    );
    expect(within(tiles).getByRole('group', { name: 'NAV' })).toHaveTextContent(
      '$22.2MLocked Jun 30, 2025',
    );
    expect(requested()).toContain(COMMITMENTS);
    // Every tab is there but the classes of shares: a fund position holds no company of its own.
    expect(tabNames()).toHaveLength(10);
    expect(tabNames()).not.toContain('Securities');
    expect(document.body.textContent).not.toContain(EM_DASH);
  });

  it('shows the placeholder, never a zero, when the commitment of a fund position cannot be read', async () => {
    // The list answers without the position's commitment. Whoever reads the position may read
    // its commitment, so the reason is not about access: the row is simply not on the list.
    mockApi({
      [DEAL_PATHS.detail]: ok(fundDetailFixture({ nav: null, navDate: null })),
      [COMMITMENTS]: ok(commitmentListFixture()),
    });
    renderWithQuery(<DealWorkspace />);
    const tiles = await screen.findByTestId('deal-tiles');
    for (const name of ['Committed', 'Called', 'Unfunded']) {
      const tile = within(tiles).getByRole('group', { name });
      expect(tile).toHaveTextContent(`${name}-Its commitment is not on the commitments list`);
      expect(tile).not.toHaveTextContent('$');
    }
    expect(tiles).not.toHaveTextContent('you can read');
    expect(within(tiles).getByRole('group', { name: 'NAV' })).toHaveTextContent(
      'NAV-No Locked valuation',
    );
    cleanup();
    // The list itself fails: the same placeholders, with the reason.
    mockApi({
      [DEAL_PATHS.detail]: ok(fundDetailFixture()),
      [COMMITMENTS]: serverError(),
    });
    renderWithQuery(<DealWorkspace />);
    const failed = await screen.findByTestId('deal-tiles');
    for (const name of ['Committed', 'Called', 'Unfunded'])
      expect(within(failed).getByRole('group', { name })).toHaveTextContent(
        `${name}-Commitments could not load`,
      );
    expect(within(failed).getByRole('group', { name: 'NAV' })).toHaveTextContent('$22.2M');
  });

  it('says so when no commitment is linked to a fund position, and does not ask for the list', async () => {
    mockApi({
      [DEAL_PATHS.detail]: ok(fundDetailFixture({ commitmentId: null })),
      [COMMITMENTS]: ok(withFundCommitment()),
    });
    renderWithQuery(<DealWorkspace />);
    const tiles = await screen.findByTestId('deal-tiles');
    for (const name of ['Committed', 'Called', 'Unfunded']) {
      const tile = within(tiles).getByRole('group', { name });
      expect(tile).toHaveTextContent(`${name}-No commitment is linked to this position`);
      expect(tile).not.toHaveTextContent('$');
    }
    expect(within(tiles).getByRole('group', { name: 'NAV' })).toHaveTextContent('$22.2M');
    expect(requested()).not.toContain(COMMITMENTS);
  });

  it('says why Called and Unfunded are empty on a commitment with no approved cash flow', async () => {
    const list = withFundCommitment();
    mockApi({
      [DEAL_PATHS.detail]: ok(fundDetailFixture({ invested: null, distributions: null })),
      [COMMITMENTS]: ok({
        ...list,
        items: list.items.map((c) =>
          c.id === FUND_COMMITMENT_ID
            ? { ...c, called: null, distributed: null, recallable: null, unfunded: null }
            : c,
        ),
      }),
    });
    renderWithQuery(<DealWorkspace />);
    const tiles = await screen.findByTestId('deal-tiles');
    expect(within(tiles).getByRole('group', { name: 'Committed' })).toHaveTextContent(
      '$40.0MCommitment of Mar 15, 2024',
    );
    for (const name of ['Called', 'Unfunded'])
      expect(within(tiles).getByRole('group', { name })).toHaveTextContent(
        `${name}-No approved cash flows on this commitment yet`,
      );
  });

  it('marks the Unfunded tile of a commitment called beyond its amount, as the Commitments board does', async () => {
    const list = withFundCommitment();
    mockApi({
      [DEAL_PATHS.detail]: ok(fundDetailFixture()),
      [COMMITMENTS]: ok({
        ...list,
        items: list.items.map((c) =>
          c.id === FUND_COMMITMENT_ID
            ? { ...c, called: '40427000', recallable: '0', unfunded: '-427000' }
            : c,
        ),
      }),
    });
    renderWithQuery(<DealWorkspace />);
    const unfunded = within(await screen.findByTestId('deal-tiles')).getByRole('group', {
      name: 'Unfunded',
    });
    expect(unfunded).toHaveTextContent('-$0.4MOver-called: called beyond the commitment amount');
    expect(unfunded).toHaveAttribute('data-tone', 'watch');
  });

  it('asks for the commitments only for a fund position', async () => {
    for (const detail of [dealDetailFixture(), creditDetailFixture()]) {
      mockApi({ [DEAL_PATHS.detail]: ok(detail) });
      renderWithQuery(<DealWorkspace />);
      await screen.findByTestId('deal-tiles');
      expect(requested()).not.toContain(COMMITMENTS);
      cleanup();
      vi.restoreAllMocks();
    }
  });

  it('says NM with the reason when the IRR is not meaningful, and when no valuation is Locked', async () => {
    mockApi({
      [DEAL_PATHS.detail]: ok(
        dealDetailFixture({ irrFlag: 'short_period', grossIrr: '0.32', nav: null, navDate: null }),
      ),
    });
    renderWithQuery(<DealWorkspace />);
    const tiles = await screen.findByTestId('deal-tiles');
    const irr = within(tiles).getByRole('group', { name: 'Gross IRR' });
    expect(irr).toHaveTextContent('NM');
    expect(irr).toHaveTextContent(
      'Not meaningful: the cash flows cover less than the minimum period',
    );
    expect(within(tiles).getByRole('group', { name: 'Current NAV' })).toHaveTextContent(
      '-No Locked valuation',
    );
  });

  it('says that nothing is on record of a position, and names no day it has none of', async () => {
    const nothing = {
      isActive: false,
      exitDate: '2024-09-30',
      entryDateKnown: false,
      invested: null,
      distributions: null,
      nav: '0',
      navDate: null,
      reported: null,
      grossMoic: null,
      grossIrr: null,
      irrFlag: 'insufficient_flows' as const,
      latestPeriodEnd: null,
      cashFlows: [],
      valuations: [],
    };
    mockApi({ [DEAL_PATHS.detail]: ok(dealDetailFixture(nothing)) });
    const { unmount } = renderWithQuery(<DealWorkspace />);
    const tiles = await screen.findByTestId('deal-tiles');
    for (const name of ['Invested capital', 'Gross MOIC'])
      expect(within(tiles).getByRole('group', { name })).toHaveTextContent(
        `${name}-No contribution on record`,
      );
    expect(screen.getByTestId('detail-banner')).toHaveTextContent(/No investment date on record$/);
    unmount();
    // A loan's tile says what it counts only where it counts something.
    mockApi({ [DEAL_PATHS.detail]: ok(creditDetailFixture(nothing)) });
    renderWithQuery(<DealWorkspace />);
    expect(
      within(await screen.findByTestId('deal-tiles')).getByRole('group', { name: 'Funded' }),
    ).toHaveTextContent('Funded-No contribution on record');
  });

  it('says what was Locked and what moved since, when cash came after the last valuation', async () => {
    mockApi({
      [DEAL_PATHS.detail]: ok(
        dealDetailFixture({
          nav: '25136145.89',
          navDate: '2025-03-31',
          reported: {
            amount: '26886145.89',
            date: '2025-03-31',
            countedFrom: '2025-03-31',
            paidInSince: '1250000',
            receivedSince: '3000000',
            usedUp: false,
          },
        }),
      ),
    });
    renderWithQuery(<DealWorkspace />);
    const tiles = await screen.findByTestId('deal-tiles');
    expect(within(tiles).getByRole('group', { name: 'Current NAV' })).toHaveTextContent(
      '$25.1M$26.9M Locked Mar 31, 2025, plus $1.3M paid in and less $3.0M received since',
    );
    expect(within(tiles).getByRole('group', { name: 'Gross IRR' })).toHaveTextContent(
      'Position cash flows to Mar 31, 2025, XIRR',
    );
    expect(screen.getByTestId('detail-banner')).toHaveTextContent('Last valued Mar 31, 2025');
  });

  it('says why a value is zero when more came back than it held', async () => {
    mockApi({
      [DEAL_PATHS.detail]: ok(
        dealDetailFixture({
          nav: '0',
          navDate: '2025-03-31',
          reported: {
            amount: '26886145.89',
            date: '2025-03-31',
            countedFrom: '2025-03-31',
            paidInSince: '0',
            receivedSince: '30000000',
            usedUp: true,
          },
        }),
      ),
    });
    renderWithQuery(<DealWorkspace />);
    const tiles = await screen.findByTestId('deal-tiles');
    expect(within(tiles).getByRole('group', { name: 'Current NAV' })).toHaveTextContent(
      '$0.0MNo value left: $30.0M received since the $26.9M Locked Mar 31, 2025',
    );
    // Nothing is held against the flows any more: every one of them counts.
    expect(within(tiles).getByRole('group', { name: 'Gross IRR' })).toHaveTextContent(
      'Position cash flows, XIRR',
    );
  });

  it('says where what was paid in comes from when it is known only as a total', async () => {
    const totals = {
      payments: 'stated' as const,
      stated: {
        asOf: '2025-03-31',
        source: 'schedule' as const,
        paidIn: '8000000',
        distributions: '0',
      },
      invested: '8000000',
      distributions: '0',
      nav: '9100000',
      grossMoic: '1.1375',
      grossIrr: null,
      irrFlag: 'undated_flows' as const,
    };
    mockApi({ [DEAL_PATHS.detail]: ok(dealDetailFixture(totals)) });
    const { unmount } = renderWithQuery(<DealWorkspace />);
    const tiles = await screen.findByTestId('deal-tiles');
    expect(within(tiles).getByRole('group', { name: 'Invested capital' })).toHaveTextContent(
      'Invested capital$8.0MStated for Mar 31, 2025',
    );
    expect(within(tiles).getByRole('group', { name: 'Gross MOIC' })).toHaveTextContent('1.14x');
    expect(within(tiles).getByRole('group', { name: 'Gross IRR' })).toHaveTextContent(
      'Gross IRR-Not calculable: payments are known only as totals, without their dates',
    );
    unmount();
    // A call recorded after the statement is added to what it said.
    mockApi({ [DEAL_PATHS.detail]: ok(dealDetailFixture({ ...totals, invested: '8500000' })) });
    renderWithQuery(<DealWorkspace />);
    expect(
      within(await screen.findByTestId('deal-tiles')).getByRole('group', {
        name: 'Invested capital',
      }),
    ).toHaveTextContent('$8.5MStated for Mar 31, 2025, with the payments since');
  });

  it('says that payments are missing in place of what was invested, its MOIC and its IRR', async () => {
    mockApi({
      [DEAL_PATHS.detail]: ok(
        dealDetailFixture({
          payments: 'missing',
          stated: null,
          invested: null,
          distributions: null,
          grossMoic: null,
          grossIrr: null,
          irrFlag: 'payments_missing',
        }),
      ),
    });
    renderWithQuery(<DealWorkspace />);
    const tiles = await screen.findByTestId('deal-tiles');
    for (const name of ['Invested capital', 'Gross MOIC'])
      expect(within(tiles).getByRole('group', { name })).toHaveTextContent(
        `${name}-Payments missing from the record`,
      );
    expect(within(tiles).getByRole('group', { name: 'Gross IRR' })).toHaveTextContent(
      'Not calculable: payments are missing from the record',
    );
    // The value stands on its own: it does not need the payments.
    expect(within(tiles).getByRole('group', { name: 'Current NAV' })).toHaveTextContent('$27.4M');
  });

  it('says the same of what was called from a fund commitment', async () => {
    const answers = (
      row: Parameters<typeof commitmentFixture>[0],
      detail: Parameters<typeof fundDetailFixture>[0] = {},
    ) => ({
      [DEAL_PATHS.detail]: ok(fundDetailFixture(detail)),
      [COMMITMENTS]: ok(withFundCommitment(row)),
    });
    mockApi(
      answers({
        payments: 'stated',
        stated: {
          asOf: '2025-06-30',
          source: 'capital_account',
          paidIn: '23500000',
          distributions: '3315000',
        },
      }),
    );
    const { unmount } = renderWithQuery(<DealWorkspace />);
    const tiles = await screen.findByTestId('deal-tiles');
    expect(within(tiles).getByRole('group', { name: 'Called' })).toHaveTextContent(
      'Called$23.5MStated for Jun 30, 2025',
    );
    unmount();
    // What may still be called is the statement's own word only where the statement says it.
    const total = {
      asOf: '2025-06-30',
      source: 'capital_account',
      paidIn: '23500000',
      distributions: '3315000',
    } as const;
    for (const [unfunded, said, words] of [
      ['9700000', '9700000', '$9.7MStated for Jun 30, 2025'],
      ['9200000', '9700000', '$9.2MStated for Jun 30, 2025, with the payments since'],
      ['1500000', null, '$1.5MCommitted less called, plus recallable'],
    ] as const) {
      const { asOf, source } = total;
      const statements = [
        statedFixture({ asOf, source: 'schedule', stated: { unfunded: '1' } }),
        statedFixture({ asOf, source, stated: { unfunded: said } }),
      ];
      mockApi(answers({ payments: 'stated', unfunded, stated: total }, { statements }));
      const { unmount: leave } = renderWithQuery(<DealWorkspace />);
      const tile = within(await screen.findByTestId('deal-tiles')).getByRole('group', {
        name: 'Unfunded',
      });
      expect(tile.textContent).toBe(`Unfunded${words}`);
      leave();
    }
    mockApi(
      answers({
        payments: 'missing',
        called: null,
        distributed: null,
        recallable: null,
        unfunded: null,
      }),
    );
    renderWithQuery(<DealWorkspace />);
    const missing = await screen.findByTestId('deal-tiles');
    for (const name of ['Called', 'Unfunded'])
      expect(within(missing).getByRole('group', { name })).toHaveTextContent(
        `${name}-Payments missing from the record`,
      );
    cleanup();
    // What may still be called stands all the same where a statement states it, and says so: the
    // latest one that gives it, not a later one that does not (docs/08 rule 18.7).
    const statements = [
      statedFixture({ asOf: '2025-06-30' }),
      statedFixture({ asOf: '2025-03-31', stated: { unfunded: '9700000' } }),
    ];
    const some = {
      payments: 'missing',
      called: null,
      distributed: null,
      recallable: null,
    } as const;
    const from = 'From the latest statement that gives it, Mar 31, 2025';
    for (const [unfunded, words] of [
      ['9700000', `$9.7M${from}. Payments missing from the record`],
      ['8200000', `$8.2M${from}, with the payments since. Payments missing from the record`],
    ] as const) {
      mockApi(answers({ ...some, unfunded }, { statements }));
      const { unmount: leave } = renderWithQuery(<DealWorkspace />);
      const tile = within(await screen.findByTestId('deal-tiles')).getByRole('group', {
        name: 'Unfunded',
      });
      expect(tile).toHaveTextContent(words);
      leave();
    }
    // Sold, and what it brought is not on record: what was called is known, and with it what may
    // still be called, from every payment or as a statement gives it.
    const sold = { ...some, called: '23500000' };
    for (const [unfunded, said, words] of [
      ['1500000', [], '$1.5MCommitted less called, plus recallable'],
      ['9700000', statements, `$9.7M${from}`],
    ] as const) {
      mockApi(answers({ ...sold, unfunded }, { statements: [...said] }));
      const { unmount: leave } = renderWithQuery(<DealWorkspace />);
      const tiles = within(await screen.findByTestId('deal-tiles'));
      const textOf = (name: string) => tiles.getByRole('group', { name }).textContent;
      expect(textOf('Called')).toBe('Called$23.5MContributions to date');
      expect(textOf('Unfunded')).toBe(`Unfunded${words}`);
      leave();
    }
  });

  it('gives no date to a fund commitment nobody dated', async () => {
    mockApi({
      [DEAL_PATHS.detail]: ok(fundDetailFixture()),
      [COMMITMENTS]: ok(withFundCommitment({ commitmentDateKnown: false })),
    });
    renderWithQuery(<DealWorkspace />);
    const tiles = await screen.findByTestId('deal-tiles');
    expect(within(tiles).getByRole('group', { name: 'Committed' })).toHaveTextContent(
      'Committed$40.0MNo commitment date on record',
    );
  });

  it('hints a realized position with its exit date, not a Locked mark', async () => {
    mockApi({
      [DEAL_PATHS.detail]: ok(
        dealDetailFixture({ isActive: false, exitDate: '2024-12-31', nav: '0', navDate: null }),
      ),
    });
    renderWithQuery(<DealWorkspace />);
    const tiles = await screen.findByTestId('deal-tiles');
    expect(within(tiles).getByRole('group', { name: 'Current NAV' })).toHaveTextContent(
      '$0.0MRealized Dec 31, 2024',
    );
    // It was never valued since: its banner dates the company figures, and every flow counts.
    expect(screen.getByTestId('detail-banner')).toHaveTextContent('As of Jun 30, 2025');
    expect(within(tiles).getByRole('group', { name: 'Gross IRR' })).toHaveTextContent(
      'Position cash flows, XIRR',
    );
  });

  it('says of a sold position what is still owed, what stands for it until it is paid, or what to add', async () => {
    const mark = (amount: string, date: string) => ({
      amount,
      date,
      countedFrom: date,
      paidInSince: '0',
      receivedSince: '0',
      usedUp: false,
    });
    const nav = async (sale: Parameters<typeof dealDetailFixture>[0]): Promise<HTMLElement> => {
      cleanup();
      mockApi({
        [DEAL_PATHS.detail]: ok(
          dealDetailFixture({ isActive: false, exitDate: '2023-09-28', navDate: null, ...sale }),
        ),
      });
      renderWithQuery(<DealWorkspace />);
      const tiles = await screen.findByTestId('deal-tiles');
      return within(tiles).getByRole('group', { name: 'Current NAV' });
    };
    expect(
      await nav({ nav: '1400000', navDate: '2023-12-31', reported: mark('1400000', '2023-12-31') }),
    ).toHaveTextContent(
      '$1.4MSold on Sep 28, 2023. $1,400,000 is still owed, valued on Dec 31, 2023.',
    );
    expect(
      await nav({
        nav: '14000000',
        navDate: '2023-06-30',
        reported: mark('14000000', '2023-06-30'),
      }),
    ).toHaveTextContent(
      '$14.0MSold on Sep 28, 2023. Its last value stands until the money is on record.',
    );
    // Ninety days later nobody has said what came: what was paid in is known, and no return is.
    expect(
      await nav({
        nav: '0',
        reported: null,
        payments: 'missing',
        distributions: null,
        grossMoic: null,
        grossIrr: null,
        irrFlag: 'payments_missing',
      }),
    ).toHaveTextContent(
      '$0.0MSold on Sep 28, 2023. What was received is not on record: add the payment, or a value of zero if nothing was.',
    );
    const tiles = screen.getByTestId('deal-tiles');
    // What was paid in is right as it stands: what is missing is said where it is missing.
    expect(within(tiles).getByRole('group', { name: 'Invested capital' })).toHaveTextContent(
      /^Invested capital\$[\d.]+M$/,
    );
    expect(within(tiles).getByRole('group', { name: 'Gross MOIC' })).toHaveTextContent(
      'What was received is not on record',
    );
    expect(within(tiles).getByRole('group', { name: 'Gross IRR' })).toHaveTextContent(
      'Not calculable: payments are missing from the record',
    );
  });

  it('says nothing of a date on a position that has no figure yet', async () => {
    mockApi({
      [DEAL_PATHS.detail]: ok(
        dealDetailFixture({ navDate: null, latestPeriodEnd: null, operating: null }),
      ),
    });
    renderWithQuery(<DealWorkspace />);
    const banner = await screen.findByTestId('detail-banner');
    expect(banner).toHaveTextContent(/Investment date \w+ \d{4}$/);
    expect(banner).not.toHaveTextContent('As of');
  });

  it('lets those who keep the records add a figure from its header, and says under it what came of it', async () => {
    setCredential('ops.one');
    mockBookApi({ others: { [DEAL_PATHS.detail]: dealDetailFixture() } });
    renderWithQuery(<DealWorkspace />);
    const banner = await screen.findByTestId('detail-banner');
    await userEvent.click(await within(banner).findByRole('button', { name: 'Add value' }));
    const dialog = await screen.findByRole('dialog');
    expect(dialog).toHaveTextContent('Meridian Data Partners in Beach Co-Invest Fund I');
    for (const [label, value] of [
      [/^As of/, '2026-12-31'],
      [/^Value/, '28,000,000'],
    ] as const)
      fireEvent.change(within(dialog).getByLabelText(label, { selector: 'input' }), {
        target: { value },
      });
    const reads = (): number => requested().filter((path) => path === DEAL_PATHS.detail).length;
    const before = reads();
    await userEvent.click(within(dialog).getByRole('button', { name: 'Add value' }));
    const status = screen.getByTestId('record-status');
    await waitFor(() => expect(status).toHaveTextContent(/^Value added: /));
    // Between the header and the tiles, so it is read where the button was pressed.
    expect(banner.compareDocumentPosition(status)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
    expect(status.compareDocumentPosition(screen.getByTestId('deal-tiles'))).toBe(
      Node.DOCUMENT_POSITION_FOLLOWING,
    );
    // The figures of the page are asked for again.
    await waitFor(() => expect(reads()).toBeGreaterThan(before));
    clearCredential();
  });

  it('offers nothing in its header to a role that keeps no records', async () => {
    setCredential('viewer.one');
    mockBookApi({ roles: ['viewer'], others: { [DEAL_PATHS.detail]: dealDetailFixture() } });
    renderWithQuery(<DealWorkspace />);
    const banner = await screen.findByTestId('detail-banner');
    await waitFor(() => expect(requested()).toContain('/api/v1/auth/me'));
    await new Promise((done) => setTimeout(done, 20));
    expect(within(banner).queryByRole('button')).toBeNull();
    clearCredential();
  });

  it.each([404, 403] as const)(
    'answers %s with the not-found state the journeys look for, and no banner',
    async (status) => {
      mockApi({ [DEAL_PATHS.detail]: { status, body: problemFixture(status, DEAL_PATHS.detail) } });
      renderWithQuery(<DealWorkspace />);
      const error = await screen.findByTestId('error-state');
      expect(error).toHaveTextContent('Position not found or not visible to you');
      expect(error).toHaveTextContent('Investment not found');
      expect(screen.queryByTestId('detail-banner')).not.toBeInTheDocument();
      expect(screen.queryByRole('navigation')).not.toBeInTheDocument();
    },
  );

  it('hides a position whose refetch answers 404, even with its data still cached', async () => {
    // The role switch case: the cache holds the previous user's position, the new user may not see it.
    let visible = true;
    mockApi({
      [DEAL_PATHS.detail]: () =>
        visible
          ? { status: 200, body: dealDetailFixture() }
          : { status: 404, body: problemFixture(404, DEAL_PATHS.detail) },
    });
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={client}>
        <DealWorkspace />
      </QueryClientProvider>,
    );
    expect(await screen.findByTestId('detail-banner')).toBeInTheDocument();
    visible = false;
    await act(() => client.invalidateQueries());
    const error = await screen.findByTestId('error-state');
    expect(error).toHaveTextContent('Position not found or not visible to you');
    expect(screen.queryByTestId('detail-banner')).not.toBeInTheDocument();
    expect(screen.queryByRole('navigation')).not.toBeInTheDocument();
  });

  it('leaves no figure of a position under the next one it is changed for', async () => {
    const next = 'b5d1c7a2-0000-4000-8000-00000000000b';
    mockApi({
      [DEAL_PATHS.detail]: ok(dealDetailFixture()),
      [UW_PATH.replace(UW_INVESTMENT, DEAL_ID)]: ok(readFixture()),
    });
    // The next position was looked at before, and its base case is not here yet.
    const answer = vi.mocked(globalThis.fetch).getMockImplementation();
    vi.mocked(globalThis.fetch).mockImplementation((input, init) =>
      JSON.stringify(input).includes(`${next}/underwriting`)
        ? new Promise(() => undefined)
        : (answer?.(input, init) ?? Promise.reject(new Error('no answer'))),
    );
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    client.setQueryData(
      investmentQuery(next).queryKey,
      dealDetailFixture({ id: next, companyName: 'Sample Harbor Foods' }),
    );
    page.tab = () => <UnderwritingCard id={page.id ?? DEAL_ID} company="the company" />;
    const workspace = (): ReactElement => (
      <QueryClientProvider client={client}>
        <DealWorkspace />
      </QueryClientProvider>
    );
    const { rerender } = render(workspace());
    expect(await screen.findByTestId('deal-underwriting-tiles')).toHaveTextContent('$65.0M');
    page.id = next;
    rerender(workspace());
    expect(
      await screen.findByRole('heading', { level: 1, name: 'Sample Harbor Foods' }),
    ).toBeInTheDocument();
    expect(screen.queryByTestId('deal-underwriting-tiles')).not.toBeInTheDocument();
  });

  it('shows any other failure as an error with its message', async () => {
    mockApi({ [DEAL_PATHS.detail]: serverError() });
    renderWithQuery(<DealWorkspace />);
    const error = await screen.findByTestId('error-state');
    expect(error).toHaveTextContent('Could not load this position');
    expect(error).not.toHaveTextContent('Investment not found');
  });
});

describe('overview tab (the one-pager body)', () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('keeps deal details, financial performance, the latest 8 valuations and cash flows, without its own banner', async () => {
    const many = Array.from({ length: 10 }, (_, i) => ({
      periodEnd: `20${String(16 + i).padStart(2, '0')}-12-31`,
      version: 1,
      state: 'Locked',
      fairValue: `${20 + i}000000.00`,
      method: 'valuation_method.sponsor_mark',
    }));
    mockApi({ [DEAL_PATHS.detail]: ok(dealDetailFixture({ valuations: many })) });
    renderWithQuery(<InvestmentDetailPage />);
    const details = await screen.findByRole('table', { name: 'Deal details' });
    expect(details).toHaveTextContent('Kelpwood Capital Partners');
    // The number as plain text; the state is the header's, so the details do not repeat it.
    expect(within(details).getByText('INV-0001')).not.toHaveClass('pb-key');
    expect(within(details).queryByText('Status')).not.toBeInTheDocument();
    const financials = screen.getByRole('table', { name: 'Financial performance' });
    expect(financials).toHaveTextContent('Prior year (Mar 31, 2024)');
    // Revenue: current, the prior year's own figure, then the growth between them.
    expect(within(financials).getAllByRole('row')[1]).toHaveTextContent(
      'Revenue (LTM)$13.9M$12.7M9.5%',
    );
    expect(within(financials).getAllByRole('row')[5]).toHaveTextContent('EV / EBITDA10.3x10.0x-');
    const valuations = screen.getByRole('table', { name: 'Valuations' });
    // Header plus the latest 8 of 10 versions, newest first.
    expect(within(valuations).getAllByRole('row')).toHaveLength(9);
    expect(within(valuations).getAllByRole('row')[1]).toHaveTextContent('Dec 31, 2025');
    expect(screen.getByText('latest 8')).toBeInTheDocument();
    expect(screen.getByRole('table', { name: 'Cash flows' })).toHaveTextContent('-$6.9M');
    expect(screen.queryByTestId('detail-banner')).not.toBeInTheDocument();
    expect(screen.queryByTestId('deal-tiles')).not.toBeInTheDocument();
  });

  it('says that no valuation and no cash flow is on record, never a table with nothing in it', async () => {
    mockApi({ [DEAL_PATHS.detail]: ok(dealDetailFixture({ valuations: [], cashFlows: [] })) });
    renderWithQuery(<InvestmentDetailPage />);
    expect(await screen.findByText('No cash flows on record')).toBeInTheDocument();
    expect(screen.queryByRole('table', { name: 'Cash flows' })).not.toBeInTheDocument();
    expect(screen.getByText('No valuation on record')).toBeInTheDocument();
    expect(screen.queryByRole('table', { name: 'Valuations' })).not.toBeInTheDocument();
  });

  it('shows a fund position with its fund, manager and strategy, and no company or loan section', async () => {
    mockApi({ [DEAL_PATHS.detail]: ok(fundDetailFixture()) });
    renderWithQuery(<InvestmentDetailPage />);
    const details = await screen.findByRole('table', { name: 'Deal details' });
    // Each label with the value beside it, in the order the page shows them.
    expect(
      within(details)
        .getAllByRole('rowheader')
        .map((th) => [th.textContent, th.nextElementSibling?.textContent]),
    ).toEqual([
      ['Fund', 'Samphire Direct Lending Fund II'],
      ['Manager', 'Samphire Credit Advisers'],
      ['Strategy', 'Credit'],
      ['Investment number', 'INV-0021'],
    ]);
    // Nothing of a company (sector, country, operating figures) and nothing of a loan.
    expect(within(details).queryByText('Sector')).not.toBeInTheDocument();
    expect(within(details).queryByText('Geography')).not.toBeInTheDocument();
    expect(screen.queryByRole('table', { name: 'Financial performance' })).not.toBeInTheDocument();
    expect(screen.queryByText('Financial performance')).not.toBeInTheDocument();
    expect(
      screen.queryByText('No approved quarterly financials for this position.'),
    ).not.toBeInTheDocument();
    expect(screen.queryByRole('table', { name: 'Credit terms' })).not.toBeInTheDocument();
    // Its marks and its commitment's cash flows read as for any position.
    const valuations = screen.getByRole('table', { name: 'Valuations' });
    expect(within(valuations).getAllByRole('row')[1]).toHaveTextContent('Jun 30, 2025');
    expect(within(valuations).getAllByRole('row')[1]).toHaveTextContent('$22.2M');
    expect(screen.getByRole('table', { name: 'Cash flows' })).toHaveTextContent('-$6.0M');
    expect(document.body.textContent).not.toContain(EM_DASH);
  });

  it('sets what a source states beside our record, between the company and the valuations', async () => {
    mockApi({ [DEAL_PATHS.detail]: ok(dealDetailFixture({ statements: [statedFixture()] })) });
    const { unmount } = renderWithQuery(<InvestmentDetailPage />);
    const card = await screen.findByTestId('as-stated');
    expect(within(card).getByRole('table')).toHaveAccessibleName(
      'Stated for Mar 31, 2025, holdings schedule',
    );
    expect(
      screen.getAllByRole('heading', { level: 2 }).map((heading) => heading.textContent),
    ).toEqual([
      'Deal details',
      'Financial performance',
      expect.stringMatching(/^As stated/),
      'Valuations',
      'Cash flows',
    ]);
    unmount();
    // Nobody stated anything of it: no card, and nothing said about that.
    mockApi({ [DEAL_PATHS.detail]: ok(dealDetailFixture()) });
    renderWithQuery(<InvestmentDetailPage />);
    await screen.findByRole('table', { name: 'Valuations' });
    expect(screen.queryByTestId('as-stated')).not.toBeInTheDocument();
  });

  it('keeps the company rows and the financial performance of an equity position', async () => {
    const hq = {
      city: 'Leeds',
      country: null,
      latitude: null,
      longitude: null,
      unplaced: 'no_country' as const,
    };
    mockApi({ [DEAL_PATHS.detail]: ok(dealDetailFixture({ hq })) });
    renderWithQuery(<InvestmentDetailPage />);
    const details = await screen.findByRole('table', { name: 'Deal details' });
    expect(
      within(details)
        .getAllByRole('rowheader')
        .map((th) => th.textContent),
    ).toEqual([
      'Sponsor',
      'Sponsor fund',
      'Sector',
      'Geography',
      'Head office',
      'Investment number',
    ]);
    expect(within(details).getByRole('row', { name: /Head office/ })).toHaveTextContent('Leeds');
    expect(screen.getByRole('table', { name: 'Financial performance' })).toBeInTheDocument();
    expect(screen.queryByRole('table', { name: 'Credit terms' })).not.toBeInTheDocument();
  });

  it('says what a position is held as, with the way to its classes', async () => {
    const cls = (shortName: string, securityType: string, held: string) => ({
      classId: '5ec00000-0000-4000-8000-000000000001',
      shortName,
      securityType,
      terms: null,
      held,
    });
    const show = async (heldAs: InvestmentDetail['heldAs']): Promise<HTMLElement> => {
      mockApi({ [DEAL_PATHS.detail]: ok(dealDetailFixture({ heldAs })) });
      renderWithQuery(<InvestmentDetailPage />);
      const details = await screen.findByRole('table', { name: 'Deal details' });
      return within(details).getByRole('rowheader', { name: 'Held as' })
        .nextElementSibling as HTMLElement;
    };
    const line = await show([
      cls('Common', 'security_type.common', '0'),
      cls('Series B Preferred', 'security_type.preferred', '1250000'),
    ]);
    expect(
      within(line).getByRole('link', { name: '1,250,000 Series B Preferred' }),
    ).toHaveAttribute('href', `/portfolio/${DEAL_ID}/securities`);
    cleanup();
    // None on record is said, and the same link leads to where one is added.
    expect(within(await show([])).getByRole('link')).toHaveTextContent('No class recorded yet');
  });

  it('says why growth is not calculable when the quarter a year earlier is not on record', async () => {
    const { operating } = dealDetailFixture();
    if (operating === null) throw new Error('the fixture has figures');
    const why =
      'Year on year growth is not calculable: the same quarter a year earlier is not on record.';
    mockApi({
      [DEAL_PATHS.detail]: ok(
        dealDetailFixture({
          operating: { ...operating, revenueYoy: null, ebitdaYoy: null, priorYear: null },
        }),
      ),
    });
    renderWithQuery(<InvestmentDetailPage />);
    const financials = await screen.findByRole('table', { name: 'Financial performance' });
    expect(financials).toHaveTextContent('Prior year (not on record)');
    expect(screen.getByText(why)).toBeInTheDocument();
    cleanup();
    vi.restoreAllMocks();
    mockApi({ [DEAL_PATHS.detail]: ok(dealDetailFixture()) });
    renderWithQuery(<InvestmentDetailPage />);
    await screen.findByRole('table', { name: 'Financial performance' });
    expect(screen.queryByText(why)).not.toBeInTheDocument();
  });

  it('shows the credit terms in place of financial performance for a credit position', async () => {
    mockApi({ [DEAL_PATHS.detail]: ok(creditDetailFixture()) });
    renderWithQuery(<InvestmentDetailPage />);
    const terms = await screen.findByRole('table', { name: 'Credit terms' });
    expect(terms).toHaveTextContent('Unitranche');
    expect(within(terms).getByText('Waiver')).toBeInTheDocument();
    expect(screen.queryByRole('table', { name: 'Financial performance' })).not.toBeInTheDocument();
  });
});
