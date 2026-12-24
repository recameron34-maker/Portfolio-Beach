import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, screen, within } from '@testing-library/react';
import type { InvestmentDetail } from '@pb/contracts';
import { capitalNoticePageFixture, ID, noticeFixture } from '../../test/fixtures.js';
import { failing, mockApi, ok } from '../../test/api-mock.js';
import { otherButtons } from '../../test/downloads.js';
import {
  creditDetailFixture,
  DEAL_IDS,
  DEAL_PATHS,
  dealDetailFixture,
  dealNoticePageFixture,
  FUND_COMMITMENT_ID,
  fundDetailFixture,
} from '../../test/fixtures-deal.js';
import { renderWithQuery } from '../../test/render.js';
import { CapitalTab } from './CapitalTab.js';

vi.mock('@tanstack/react-router', async () => {
  const { routerMock } = await import('../../test/router-mock.js');
  const { DEAL_ID: id } = await import('../../test/fixtures-deal.js');
  return { ...routerMock(), useParams: () => ({ id }) };
});

const EM_DASH = String.fromCharCode(0x2014);

describe('capital activity tab', () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('shows invested and distributions, then the notices with due-date urgency and a link to each', async () => {
    mockApi({
      [DEAL_PATHS.detail]: ok(dealDetailFixture()),
      [DEAL_PATHS.notices]: ok(dealNoticePageFixture()),
    });
    renderWithQuery(<CapitalTab />);
    const tiles = await screen.findByTestId('deal-capital-tiles');
    expect(within(tiles).getByRole('group', { name: 'Invested capital' })).toHaveTextContent(
      '$6.9M',
    );
    // Two figures: a compact strip, its cells as wide as they need.
    expect(tiles).toHaveClass('is-compact');
    expect(within(tiles).getByRole('group', { name: 'Distributions' })).toHaveTextContent('$2.2M');

    const table = await screen.findByRole('table', { name: 'Capital notices' });
    const rows = within(table).getAllByRole('row').slice(1);
    // Latest due date first.
    expect(rows.map((r) => within(r).getAllByRole('cell')[0]?.textContent)).toEqual([
      'Jul 2, 2025Due in 2 days',
      'Jun 28, 2025Overdue by 2 daysNo payment on record',
      'Jul 30, 2024',
    ]);
    expect(rows[0]).toHaveTextContent('Capital call$1.3M-Ticket approved');
    expect(rows[1]).toHaveTextContent('Reviewed');
    // Settled notices carry no due badge; the settled amount comes from the API.
    expect(rows[2]).toHaveTextContent('Distribution$2.2M$2.2MReconciled');
    expect(within(rows[1]!).getByText('Overdue by 2 days').closest('.pb-badge')).toHaveClass(
      'pb-badge-bad',
    );
    expect(within(rows[0]!).getByText('Due in 2 days').closest('.pb-badge')).toHaveClass(
      'pb-badge-watch',
    );
    const open = within(rows[1]!).getByRole('link', { name: 'Open Capital call due Jun 28, 2025' });
    expect(open).toHaveAttribute('href', `/capital-activity/${ID.notice1}`);
    expect(within(rows[2]!).getByRole('link', { name: /^Open Distribution/ })).toHaveAttribute(
      'href',
      `/capital-activity/${DEAL_IDS.notice2}`,
    );
    expect(screen.getByRole('link', { name: 'Open capital activity' })).toHaveAttribute(
      'href',
      '/capital-activity',
    );
    expect(otherButtons(document.body)).toEqual([]);
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
    expect(document.body.textContent).not.toContain(EM_DASH);
  });

  it('labels the first tile Funded for a credit position', async () => {
    mockApi({
      [DEAL_PATHS.detail]: ok(creditDetailFixture()),
      [DEAL_PATHS.notices]: ok(capitalNoticePageFixture([])),
    });
    renderWithQuery(<CapitalTab />);
    expect(await screen.findByRole('group', { name: 'Funded' })).toHaveTextContent('$9.9M');
    expect(await screen.findByText('No capital notices for this position')).toBeInTheDocument();
  });

  it('says what each figure rests on, and why an open one is open', async () => {
    const stated = {
      asOf: '2025-03-31',
      source: 'schedule',
      paidIn: '4000000',
      distributions: '1000000',
    } as const;
    const costAlone = { ...stated, distributions: null };
    const open = { invested: null, distributions: null } as const;
    const totals = { payments: 'stated', invested: '4000000', distributions: '1000000' } as const;
    // The two lines a reader sees, for each way the payments of a position can be known.
    const lines: [Partial<InvestmentDetail>, string, string][] = [
      [{}, 'Contributions to date', 'Received to date'],
      [{ ...totals, stated }, 'Stated for Mar 31, 2025', 'Stated for Mar 31, 2025'],
      [
        { ...totals, stated, invested: '4500000' },
        'Stated for Mar 31, 2025, with the payments since',
        'Stated for Mar 31, 2025, with the payments since',
      ],
      [
        { ...totals, stated: costAlone, distributions: null },
        'Stated for Mar 31, 2025',
        'What was received is not on record',
      ],
      [
        { ...open, payments: 'missing' },
        'Payments missing from the record',
        'Payments missing from the record',
      ],
      [open, 'No contribution on record', 'No contribution on record'],
    ];
    for (const [position, invested, distributions] of lines) {
      mockApi({
        [DEAL_PATHS.detail]: ok(dealDetailFixture(position)),
        [DEAL_PATHS.notices]: ok(capitalNoticePageFixture([])),
      });
      renderWithQuery(<CapitalTab />);
      const tiles = await screen.findByTestId('deal-capital-tiles');
      expect(within(tiles).getByRole('group', { name: 'Invested capital' })).toHaveTextContent(
        new RegExp(`${invested}$`),
      );
      expect(within(tiles).getByRole('group', { name: 'Distributions' })).toHaveTextContent(
        new RegExp(`${distributions}$`),
      );
      cleanup();
    }
  });

  it('a fund position: Called, not Invested capital, and the notices of its commitment', async () => {
    mockApi({
      [DEAL_PATHS.detail]: ok(fundDetailFixture()),
      [DEAL_PATHS.notices]: ok(
        capitalNoticePageFixture([
          noticeFixture({
            investmentId: null,
            investmentNumber: null,
            companyName: null,
            commitmentId: FUND_COMMITMENT_ID,
            sponsorFundName: 'Samphire Direct Lending Fund II',
          }),
        ]),
      ),
    });
    renderWithQuery(<CapitalTab />);
    const tiles = await screen.findByTestId('deal-capital-tiles');
    expect(
      within(tiles)
        .getAllByRole('group')
        .map((g) => g.getAttribute('aria-label')),
    ).toEqual(['Called', 'Distributions']);
    expect(within(tiles).getByRole('group', { name: 'Called' })).toHaveTextContent('$23.5M');
    const table = await screen.findByRole('table', { name: 'Capital notices' });
    expect(within(table).getAllByRole('row').slice(1)).toHaveLength(1);
    expect(screen.getByTestId('deal-notices')).toHaveTextContent('1 notice, latest due date first');
  });

  it('a fund position with no notice says whose notices are listed here', async () => {
    mockApi({
      [DEAL_PATHS.detail]: ok(fundDetailFixture()),
      [DEAL_PATHS.notices]: ok(capitalNoticePageFixture([])),
    });
    renderWithQuery(<CapitalTab />);
    expect(
      await screen.findByText("No capital notices on this fund's commitment"),
    ).toBeInTheDocument();
    expect(
      screen.getByText("Calls and distributions on the fund's commitment appear here."),
    ).toBeInTheDocument();
    expect(screen.queryByText('No capital notices for this position')).not.toBeInTheDocument();
  });

  it('falls back to the cash flows on record, newest first, while the notices list answers 501', async () => {
    mockApi({
      [DEAL_PATHS.detail]: ok(dealDetailFixture()),
      [DEAL_PATHS.notices]: failing(501, '/api/v1/capital-notices'),
    });
    renderWithQuery(<CapitalTab />);
    expect(await screen.findByText('Capital notices are not available yet')).toBeInTheDocument();
    // The notices list is built: the note points at what is shown, never at a list that is not built.
    expect(
      screen.getByText('The approved cash flows on record for this position are below.'),
    ).toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(/not built/);
    const flows = screen.getByRole('table', { name: 'Cash flows' });
    const rows = within(flows).getAllByRole('row').slice(1);
    expect(rows.map((r) => r.textContent)).toEqual([
      'Jul 30, 2024Distribution$2.2M',
      'Nov 15, 2018Contribution-$6.9M',
    ]);
    expect(screen.queryByTestId('error-state')).not.toBeInTheDocument();
    expect(screen.queryByRole('table', { name: 'Capital notices' })).not.toBeInTheDocument();
  });

  it('falls back the same way when the role may not read notices', async () => {
    mockApi({
      [DEAL_PATHS.detail]: ok(dealDetailFixture()),
      [DEAL_PATHS.notices]: failing(403, '/api/v1/capital-notices'),
    });
    renderWithQuery(<CapitalTab />);
    expect(
      await screen.findByText('Capital notices: not visible to your role'),
    ).toBeInTheDocument();
    expect(screen.getByRole('table', { name: 'Cash flows' })).toBeInTheDocument();
  });
});
