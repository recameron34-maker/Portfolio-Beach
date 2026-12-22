import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { failing, mockApi, ok } from '../../test/api-mock.js';
import {
  commitmentListFixture,
  NOTICE_ID,
  noticePageFixture,
} from '../../test/fixtures-capital.js';
import { sentRequests } from '../../test/fixtures-valuations.js';
import { renderWithQuery } from '../../test/render.js';
import { CapitalActivityPage, CommitmentsPage } from './CapitalActivity.js';

vi.mock('@tanstack/react-router', async () =>
  (await import('../../test/router-mock.js')).routerMock(),
);

/* The notice page has its own tests beside it (NoticeDetail.test.tsx, NoticeDetail.preview.test.tsx). */

const NOTICES = '/api/v1/capital-notices?limit=200';
const COMMITMENTS = '/api/v1/commitments';

async function pick(combobox: string, option: string): Promise<void> {
  await userEvent.click(screen.getByRole('combobox', { name: combobox }));
  await userEvent.click(await screen.findByRole('option', { name: option }));
}

const tile = (testId: string, name: string): HTMLElement =>
  within(screen.getByTestId(testId)).getByRole('group', { name });

/** The text of the first cell of each body row of a table. */
function firstColumn(table: HTMLElement): string[] {
  return within(table)
    .getAllByRole('row')
    .slice(1)
    .map((r) => r.querySelector('td, th')?.textContent ?? '');
}

describe('capital activity board', () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('shows the alert window, the tiles and what needs attention', async () => {
    mockApi({ [NOTICES]: ok(noticePageFixture()) });
    renderWithQuery(<CapitalActivityPage />);
    expect(
      await screen.findByText('As of Jun 30, 2025. Alerts at 3 days before the due date.'),
    ).toBeInTheDocument();
    expect(screen.getByRole('navigation', { name: 'Capital activity' })).toBeInTheDocument();
    expect(within(tile('notice-tiles', 'Overdue')).getByText('1')).toBeInTheDocument();
    expect(tile('notice-tiles', 'Overdue')).toHaveAttribute('data-tone', 'bad');
    expect(within(tile('notice-tiles', 'Due soon')).getByText('1')).toBeInTheDocument();
    expect(tile('notice-tiles', 'Due soon')).toHaveAttribute('data-tone', 'watch');
    expect(within(tile('notice-tiles', 'In flight')).getByText('5')).toBeInTheDocument();
    expect(within(tile('notice-tiles', 'Reconciled')).getByText('1')).toBeInTheDocument();

    const attention = screen.getByRole('table', { name: 'Notices in flight or due soon' });
    expect(firstColumn(attention)).toEqual([
      'Jun 25, 2025',
      'Jun 27, 2025Overdue by 3 days',
      'Jul 2, 2025Due in 2 days',
      'Jul 12, 2025Due in 12 days',
      'Jul 20, 2025Due in 20 days',
    ]);
    const call = within(attention).getByRole('link', { name: 'Silverline Staffing Holdings' });
    expect(call).toHaveAttribute('href', `/capital-activity/${NOTICE_ID.extracted}`);
    // The scenario is quiet words after a dot on the company's line, not a tag.
    expect(within(call.closest('tr')!).getByText('Wire change')).toHaveClass('pb-cap-scenario');
    expect(call.closest('td')).toHaveTextContent('Silverline Staffing HoldingsWire change');
    expect(within(call.closest('tr')!).getByText('Extracted')).toBeInTheDocument();
    expect(within(attention).getByText('Overdue by 3 days')).toHaveClass('pb-badge-bad');
    expect(within(attention).getByText('Due in 2 days')).toHaveClass('pb-badge-watch');
    expect(within(attention).getByText('Due in 12 days')).toHaveClass('pb-badge-neutral');
    expect(within(attention).getByRole('link', { name: 'Kelpwood Fund I' })).toBeInTheDocument();
  });

  it('lists every notice by due date, latest first, without a due alert once funded', async () => {
    mockApi({ [NOTICES]: ok(noticePageFixture()) });
    renderWithQuery(<CapitalActivityPage />);
    const table = await screen.findByRole('table', { name: 'Capital notices' });
    expect(firstColumn(table)).toEqual([
      'Jul 20, 2025Due in 20 days',
      'Jul 12, 2025Due in 12 days',
      'Jul 2, 2025Due in 2 days',
      'Jun 27, 2025Overdue by 3 days',
      'Jun 25, 2025',
      'Jan 15, 2025',
    ]);
    const funded = within(table).getByText('Funded').closest('tr')!;
    expect(within(funded).getAllByText('$0.2M')).toHaveLength(2);
    expect(screen.getByTestId('notice-count')).toHaveTextContent('6 notices shown');
  });

  it('filters the one unfiltered list in the browser', { timeout: 15_000 }, async () => {
    mockApi({ [NOTICES]: ok(noticePageFixture()) });
    renderWithQuery(<CapitalActivityPage />);
    await screen.findByRole('table', { name: 'Capital notices' });
    const firstCells = (): string[] =>
      firstColumn(screen.getByRole('table', { name: 'Capital notices' }));
    await userEvent.click(screen.getByRole('switch', { name: 'Include reconciled' }));
    expect(screen.getByTestId('notice-count')).toHaveTextContent('5 notices shown');
    await pick('Type', 'Capital call');
    expect(firstCells()).toHaveLength(2);
    await pick('Vehicle', 'Beach Credit Partners I');
    expect(firstCells()).toEqual(['Jul 2, 2025Due in 2 days']);
    await pick('State', 'Reviewed');
    expect(screen.getByText('No notices match these filters')).toBeInTheDocument();
    expect(screen.getByTestId('notice-count')).toHaveTextContent('0 notices shown');

    // The whole list, and who is signed in, whose role says what the header offers: nothing else.
    const urls = sentRequests().map(([url]) => url);
    expect([...new Set(urls)].sort()).toEqual(['/api/v1/auth/me', NOTICES]);
  });

  it('pages a long register 25 notices at a time and starts again when a filter changes', async () => {
    const base = noticePageFixture().items[0]!;
    const many = Array.from({ length: 30 }, (_, i) => ({
      ...base,
      id: `00000000-0000-4000-8000-${String(900 + i).padStart(12, '0')}`,
      dueDate: `2024-${String((i % 12) + 1).padStart(2, '0')}-${String((i % 27) + 1).padStart(2, '0')}`,
      state: 'Reconciled' as const,
    }));
    mockApi({ [NOTICES]: ok(noticePageFixture(many)) });
    renderWithQuery(<CapitalActivityPage />);
    const table = await screen.findByRole('table', { name: 'Capital notices' });
    expect(within(table).getAllByRole('row')).toHaveLength(26);
    expect(screen.getByTestId('notice-count')).toHaveTextContent('Notices 1 to 25 of 30');
    expect(screen.getByRole('button', { name: 'Previous' })).toBeDisabled();
    await userEvent.click(screen.getByRole('button', { name: 'Next' }));
    expect(screen.getByTestId('notice-count')).toHaveTextContent('Notices 26 to 30 of 30');
    expect(
      within(screen.getByRole('table', { name: 'Capital notices' })).getAllByRole('row'),
    ).toHaveLength(6);
    expect(screen.getByRole('button', { name: 'Next' })).toBeDisabled();
    // Hiding reconciled notices leaves none; the pager goes away and the count says so.
    await userEvent.click(screen.getByRole('switch', { name: 'Include reconciled' }));
    expect(screen.getByTestId('notice-count')).toHaveTextContent('0 notices shown');
    expect(screen.queryByRole('button', { name: 'Next' })).not.toBeInTheDocument();
  });

  it('says only the first 200 are shown when more exist, and counts nothing from a partial page', async () => {
    mockApi({ [NOTICES]: ok(noticePageFixture(undefined, 'next-page')) });
    renderWithQuery(<CapitalActivityPage />);
    expect(await screen.findByTestId('notice-count')).toHaveTextContent(
      '6 notices shown. Showing the first 200; more exist.',
    );
    for (const label of ['Overdue', 'Due soon', 'In flight', 'Reconciled']) {
      expect(within(tile('notice-tiles', label)).getByText('-'), label).toBeInTheDocument();
      expect(
        within(tile('notice-tiles', label)).getByText(
          'Not calculable: more rows than one page holds',
        ),
        label,
      ).toBeInTheDocument();
      expect(tile('notice-tiles', label), label).not.toHaveAttribute('data-tone');
    }
  });

  it('says when nothing needs attention', async () => {
    mockApi({ [NOTICES]: ok({ ...noticePageFixture(), attention: [] }) });
    renderWithQuery(<CapitalActivityPage />);
    expect(await screen.findByText('Nothing in flight or due soon')).toBeInTheDocument();
  });

  it('degrades while the endpoint answers 501, and names the role on a 403', async () => {
    mockApi({ [NOTICES]: failing(501, '/api/v1/capital-notices') });
    renderWithQuery(<CapitalActivityPage />);
    expect(await screen.findByText('Capital notices: not available yet')).toBeInTheDocument();
    expect(screen.getByRole('navigation', { name: 'Capital activity' })).toBeInTheDocument();
    expect(screen.queryByTestId('error-state')).not.toBeInTheDocument();
    cleanup();
    vi.restoreAllMocks();
    mockApi({ [NOTICES]: failing(403, '/api/v1/capital-notices') });
    renderWithQuery(<CapitalActivityPage />);
    expect(
      await screen.findByText('Capital notices: not visible to your role'),
    ).toBeInTheDocument();
  });
});

describe('commitments and unfunded', () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('takes the tiles and the total row from the API totals and charts unfunded honestly', async () => {
    mockApi({ [COMMITMENTS]: ok(commitmentListFixture()) });
    renderWithQuery(<CommitmentsPage />);
    expect(await screen.findByText('As of Jun 30, 2025')).toBeInTheDocument();
    expect(within(tile('commitment-tiles', 'Committed')).getByText('$120.0M')).toBeInTheDocument();
    expect(within(tile('commitment-tiles', 'Called')).getByText('$108.9M')).toBeInTheDocument();
    expect(within(tile('commitment-tiles', 'Distributed')).getByText('$4.8M')).toBeInTheDocument();
    expect(within(tile('commitment-tiles', 'Unfunded')).getByText('$6.1M')).toBeInTheDocument();
    // One of the five commitments has no recorded cash flow: it counts in Committed only, and the
    // tiles that leave it out say so, so Committed less Called is not read as Unfunded.
    expect(tile('commitment-tiles', 'Committed')).toHaveTextContent('5 commitments');
    expect(tile('commitment-tiles', 'Called')).toHaveTextContent(
      'Contributions to date, 4 of 5 commitments',
    );
    expect(tile('commitment-tiles', 'Distributed')).toHaveTextContent(
      'Distributions to date, 4 of 5 commitments',
    );
    expect(tile('commitment-tiles', 'Unfunded')).toHaveTextContent(
      'Committed less called, plus recallable, 4 of 5 commitments',
    );
    expect(screen.getByTestId('commitment-tiles-basis')).toHaveTextContent(
      '1 commitment has no recorded cash flow: it counts in Committed, not in Called, Distributed or Unfunded.',
    );

    const chart = screen.getByRole('group', { name: 'Unfunded by sponsor fund' });
    expect(
      within(chart).getByRole('img', { name: 'Oysterbed Credit Fund I: -$0.4M' }),
    ).toBeInTheDocument();
    expect(within(chart).getByRole('img', { name: 'Skerry Fund I: $3.8M' })).toBeInTheDocument();
    expect(within(chart).getAllByRole('img')).toHaveLength(4);
    expect(
      screen.getByText(
        /Unfunded by sponsor fund across 4 commitments; the largest is Skerry Fund I at \$3\.8M\. 1 commitment has no recorded cash flow/,
      ),
    ).toHaveClass('pb-visually-hidden');
    // The note under the tiles already says which commitments are left out, so the chart's visible
    // caveat does not repeat it; the chart's summary for a screen reader, read on its own, keeps it.
    expect(screen.getByTestId('unfunded-caveats')).toHaveTextContent(
      /^Oysterbed Credit Fund I is called beyond its commitment, so its unfunded reads below zero\.$/,
    );

    const table = screen.getByRole('table', { name: 'Commitments' });
    // Folded to its figures: the descriptive columns are second lines of the fund and the vehicle.
    expect(
      within(table)
        .getAllByRole('columnheader')
        .map((h) => h.textContent),
    ).toEqual([
      'Sponsor fund',
      'Vehicle',
      'Committed',
      'Called',
      'Distributed',
      'Recallable',
      'Unfunded',
      'NAV',
      'Committed on',
    ]);
    const kelpwood = within(table).getByText('Kelpwood Fund I').closest('td')!;
    expect(kelpwood).toHaveTextContent(/^Kelpwood Fund I.+2015Buyout$/);
    const client = within(table).getByText('Client Gamma Insurance').closest('tr')!;
    expect(within(client).getByText('Client Gamma Insurance')).toHaveClass('pb-cell-sub');
    expect(within(client).getAllByText('-').length).toBeGreaterThanOrEqual(4);
    const over = within(table).getByText('Oysterbed Credit Fund I').closest('tr')!;
    // The over-called word sits on the figure's line, before it.
    expect(within(over).getByText('Over-called').closest('td')).toHaveTextContent(
      'Over-called-$0.4M',
    );
    const total = within(table).getByRole('rowheader', { name: 'Total' }).closest('tr')!;
    expect(total.closest('tfoot')).not.toBeNull();
    expect(within(total).getByText('$120.0M')).toBeInTheDocument();
    expect(within(total).getByText('$6.1M')).toBeInTheDocument();
    expect(screen.getByTestId('commitments-note')).toHaveTextContent(
      'Totals add the commitments whose figures are known; one with no recorded cash flow shows -. Figures use calculation rules version 0.1.0.',
    );
  });

  it('shows the NAV of a commitment with a Locked mark and its date, and says why another has none', async () => {
    mockApi({ [COMMITMENTS]: ok(commitmentListFixture()) });
    renderWithQuery(<CommitmentsPage />);
    const table = await screen.findByRole('table', { name: 'Commitments' });
    const navCell = (fund: string, vehicle?: string): HTMLElement => {
      const rows = within(table)
        .getAllByText(fund)
        .map((cell) => cell.closest('tr')!)
        .filter((row) => vehicle === undefined || row.textContent.includes(vehicle));
      expect(rows).toHaveLength(1);
      // Sponsor fund, vehicle, committed, called, distributed, recallable, unfunded, then NAV.
      return within(rows[0]!).getAllByRole('cell')[7]!;
    };
    // The latest Locked mark of the commitment's position, with the date it is for under it.
    const marked = navCell('Oysterbed Credit Fund I');
    expect(marked).toHaveClass('num');
    expect(marked).toHaveTextContent(/^\$30\.1MLocked Mar 31, 2025$/);
    expect(within(marked).getByText('Locked Mar 31, 2025')).toHaveClass('pb-cell-sub');
    // No value: the placeholder, never a zero, with the reason for a pointer and a screen reader.
    for (const [cell, why] of [
      [navCell('Kelpwood Fund I'), 'This commitment has no position yet.'],
      [navCell('Skerry Fund I'), 'This commitment has no position yet.'],
      [navCell('Seagrass Growth Fund II', 'Beach Primary Program'), 'No Locked mark yet.'],
      [
        navCell('Seagrass Growth Fund II', 'Client Gamma Separate Account'),
        'No mark is kept for a client-directed commitment yet.',
      ],
    ] as const) {
      const hidden = within(cell).getByText(why);
      expect(hidden).toHaveClass('pb-visually-hidden');
      expect(hidden.parentElement).toHaveAttribute('title', why);
      expect(hidden.previousElementSibling).toHaveTextContent(/^-$/);
      expect(hidden.previousElementSibling).toHaveAttribute('aria-hidden', 'true');
      expect(cell).toHaveClass('num');
    }
    // The API totals no NAV, and the page never sums money: the total row leaves the cell empty.
    const total = within(table).getByRole('rowheader', { name: 'Total' }).closest('tr')!;
    expect(within(total).getAllByRole('cell')[6]).toBeEmptyDOMElement();
    expect(total).not.toHaveTextContent('$30.1M');
  });

  it('says under the NAV what was Locked and what was called and received since', async () => {
    const list = commitmentListFixture();
    list.items = list.items.map((row) =>
      row.sponsorFundName === 'Oysterbed Credit Fund I'
        ? {
            ...row,
            nav: '33300000',
            reported: {
              amount: '30100000',
              date: '2025-03-31',
              countedFrom: '2025-03-31',
              paidInSince: '5000000',
              receivedSince: '1800000',
              usedUp: false,
            },
          }
        : row,
    );
    mockApi({ [COMMITMENTS]: ok(list) });
    renderWithQuery(<CommitmentsPage />);
    const table = await screen.findByRole('table', { name: 'Commitments' });
    const row = within(table).getByText('Oysterbed Credit Fund I').closest('tr')!;
    expect(within(row).getAllByRole('cell')[7]).toHaveTextContent(
      /^\$33\.3M\$30\.1M Locked Mar 31, 2025, plus \$5\.0M paid in and less \$1\.8M received since$/,
    );
  });

  it('says that a commitment whose position is realized holds nothing, not that a valuation is missing', async () => {
    // As the API answers one: 0, with no mark behind it and no reason for a missing one.
    const list = commitmentListFixture();
    list.items = list.items.map((row) =>
      row.sponsorFundName === 'Oysterbed Credit Fund I'
        ? { ...row, nav: '0', navDate: null, reported: null, markReason: null }
        : row,
    );
    mockApi({ [COMMITMENTS]: ok(list) });
    renderWithQuery(<CommitmentsPage />);
    const table = await screen.findByRole('table', { name: 'Commitments' });
    const row = within(table).getByText('Oysterbed Credit Fund I').closest('tr')!;
    expect(within(row).getAllByRole('cell')[7]).toHaveTextContent(/^\$0\.0MRealized$/);
  });

  it('shows the missing placeholder for a vintage or strategy the record lacks, and no client line for a pooled vehicle', async () => {
    const list = commitmentListFixture();
    const first = list.items[0];
    if (first === undefined) throw new Error('fixture has no commitment');
    list.items[0] = { ...first, vintage: null, strategy: null, clientName: null };
    mockApi({ [COMMITMENTS]: ok(list) });
    renderWithQuery(<CommitmentsPage />);
    const table = await screen.findByRole('table', { name: 'Commitments' });
    const fund = within(table).getByText(first.sponsorFundName).closest('td')!;
    const detail = fund.querySelector<HTMLElement>('.pb-cap-fund-detail')!;
    // The sponsor, then the placeholder for each missing fact, never a word in its place.
    expect([...detail.children].map((part) => part.textContent)).toEqual([
      first.sponsorName,
      '-Vintage not recorded',
      '-Strategy not recorded',
    ]);
    for (const what of ['Vintage', 'Strategy']) {
      const hidden = within(detail).getByText(`${what} not recorded`);
      expect(hidden).toHaveClass('pb-visually-hidden');
      expect(hidden.parentElement).toHaveAttribute('title', `${what} not recorded`);
      expect(hidden.previousElementSibling).toHaveTextContent('-');
      expect(hidden.previousElementSibling).toHaveAttribute('aria-hidden', 'true');
    }
    // A null client is a pooled vehicle's commitment (or one the reader may not see named): the
    // vehicle stands alone, with no second line.
    const vehicle = within(fund.closest('tr')!).getByText(first.vehicleName).closest('td')!;
    expect(vehicle.querySelector('.pb-cell-sub')).toBeNull();
  });

  it('filters by vehicle, dropping the client column and the all-vehicle total', async () => {
    mockApi({ [COMMITMENTS]: ok(commitmentListFixture()) });
    renderWithQuery(<CommitmentsPage />);
    await screen.findByRole('table', { name: 'Commitments' });
    await pick('Vehicle', 'Beach Primary Program');
    const table = screen.getByRole('table', { name: 'Commitments' });
    expect(within(table).getAllByRole('row')).toHaveLength(5);
    expect(within(table).queryByRole('columnheader', { name: 'Client' })).not.toBeInTheDocument();
    expect(within(table).queryByRole('rowheader', { name: 'Total' })).not.toBeInTheDocument();
    expect(
      screen.getByText(
        'The total covers every vehicle, so it shows only with All vehicles selected.',
      ),
    ).toBeInTheDocument();
  });

  it('degrades when commitments are hidden from the role', async () => {
    mockApi({ [COMMITMENTS]: failing(403, '/api/v1/commitments') });
    renderWithQuery(<CommitmentsPage />);
    expect(await screen.findByText('Commitments: not visible to your role')).toBeInTheDocument();
  });
});
