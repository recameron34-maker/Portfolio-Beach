import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { namesHold } from '@pb/workflows';
import { failing, mockApi, narrowing, ok } from '../../test/api-mock.js';
import { downloadOf, exportRoute, shownTable } from '../../test/downloads.js';
import {
  commitmentListFixture,
  NOTICE_ID,
  noticePageFixture,
  noticeRows,
} from '../../test/fixtures-capital.js';
import { sentPosts, sentRequests } from '../../test/fixtures-valuations.js';
import { vehicleListFixture } from '../../test/fixtures-vehicles-sponsors.js';
import { renderWithQuery } from '../../test/render.js';
import { searchNow, setSearch } from '../../test/router-mock.js';
import { differences } from '../../test/same-table.js';
import { CapitalActivityPage, CommitmentsPage } from './CapitalActivity.js';
import { noticeCounts, noticeSubject } from './notices.js';

vi.mock('@tanstack/react-router', async () =>
  (await import('../../test/router-mock.js')).routerMock(),
);

/* The notice page has its own tests beside it (NoticeDetail.test.tsx, NoticeDetail.preview.test.tsx). */

const NOTICES = '/api/v1/capital-notices?limit=200';
const COMMITMENTS = '/api/v1/commitments';
const byFilters = narrowing((items) => noticePageFixture(items), noticeRows(), {
  state: (n, state) => n.state === state,
  noticeType: (n, type) => n.noticeType === type,
  vehicleId: (n, vehicle) => n.vehicleId === vehicle,
  q: (n, words) => namesHold([noticeSubject(n), n.vehicleName], words),
});
const creditVehicle =
  noticeRows().find((n) => n.vehicleName === 'Beach Credit Partners I')?.vehicleId ?? 'none';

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
      'Jun 27, 2025Overdue by 3 daysNo payment on record',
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
      'Jun 27, 2025Overdue by 3 daysNo payment on record',
      'Jun 25, 2025',
      'Jan 15, 2025',
    ]);
    const funded = within(table).getByText('Funded').closest('tr')!;
    expect(within(funded).getAllByText('$0.2M')).toHaveLength(2);
    expect(screen.getByTestId('notice-count')).toHaveTextContent('6 notices shown');
  });

  it('says beside the due date what is on record of the payment', async () => {
    // One overdue, one not due yet: a payment on record may answer each, and a person says so.
    const toConfirm = [NOTICE_ID.reviewed, NOTICE_ID.extracted];
    const page = noticePageFixture();
    const soon = page.items.find(({ dueDate }) => dueDate === '2025-07-02');
    const otherAmounts = soon === undefined ? [] : [soon.id];
    mockApi({ [NOTICES]: ok({ ...page, toConfirm, otherAmounts }) });
    renderWithQuery(<CapitalActivityPage />);
    const table = await screen.findByRole('table', { name: 'Capital notices' });
    expect(firstColumn(table)).toEqual([
      'Jul 20, 2025Due in 20 days',
      'Jul 12, 2025Due in 12 daysPayment to confirm',
      'Jul 2, 2025Due in 2 daysAnother amount on record',
      'Jun 27, 2025Overdue by 3 daysPayment to confirm',
      'Jun 25, 2025',
      'Jan 15, 2025',
    ]);
    // Quiet words, not a second mark: the overdue date stays the one thing in red.
    const said = within(table).getAllByText('Payment to confirm');
    for (const words of said) expect(words).toHaveClass('pb-meta');
  });

  it(
    'keeps its filters in the address and asks the API for what they leave',
    { timeout: 15_000 },
    async () => {
      mockApi({ '/api/v1/capital-notices': byFilters });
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
      expect(searchNow()).toEqual({
        settled: 'no',
        type: 'notice_type.capital_call',
        vehicle: creditVehicle,
        state: 'Reviewed',
      });
      // Asked of the API, a filter counts past the first page of the register.
      await waitFor(() =>
        expect(sentRequests().map(([url]) => url)).toContain(
          `${NOTICES}&state=Reviewed&vehicleId=${creditVehicle}&noticeType=notice_type.capital_call`,
        ),
      );
    },
  );

  it('takes away the notices its filters leave, those behind the page on screen included', async () => {
    setSearch({ vehicle: creditVehicle, settled: 'no' });
    mockApi({ '/api/v1/capital-notices': byFilters, '/api/v1/exports': exportRoute });
    renderWithQuery(<CapitalActivityPage />);
    await screen.findByRole('table', { name: 'Capital notices' });
    const { file } = await downloadOf('Capital notices');
    expect(differences(shownTable('Capital notices'), file)).toEqual([]);
    expect(file.rows.length).toBeGreaterThan(0);
    expect(file.about.get('Filter: Vehicle')).toBe('Beach Credit Partners I');
    expect(file.about.get('Filter: Settled notices')).toBe('Left out');
    expect(file.about.get('As of')).toBe('2025-06-30');
    expect(sentPosts()).toEqual([
      [
        '/api/v1/exports',
        {
          list: 'notices',
          filters: { vehicle: creditVehicle, settled: 'no' },
          rows: file.rows.length,
        },
      ],
    ]);
    const attention = await downloadOf('Notices in flight or due soon');
    expect(differences(shownTable('Notices in flight or due soon'), attention.file)).toEqual([]);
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

  it('says only the first 200 are shown when more exist, and counts what waits all the same', async () => {
    // Every notice that waits comes with each page of the register, however long that is.
    const { items } = noticePageFixture();
    const waiting = items.filter((n) => n.state !== 'Reconciled');
    const paid = items.filter((n) => n.state === 'Reconciled');
    mockApi({ [NOTICES]: ok({ ...noticePageFixture(paid, 'next-page'), attention: waiting }) });
    renderWithQuery(<CapitalActivityPage />);
    expect(await screen.findByTestId('notice-count')).toHaveTextContent(
      `${paid.length} notice shown. Showing the first 200; more exist.`,
    );
    const counted = noticeCounts(waiting, 3);
    expect(tile('notice-tiles', 'Overdue')).toHaveTextContent(String(counted.overdue));
    expect(tile('notice-tiles', 'Overdue')).toHaveAttribute('data-tone', 'bad');
    expect(tile('notice-tiles', 'Due soon')).toHaveTextContent(String(counted.dueSoon));
    expect(tile('notice-tiles', 'In flight')).toHaveTextContent(String(waiting.length));
    // The paid ones are on the pages that are not here: their count is not guessed.
    const label = 'Reconciled';
    expect(within(tile('notice-tiles', label)).getByText('-')).toBeInTheDocument();
    expect(
      within(tile('notice-tiles', label)).getByText(
        'Not calculable: more rows than one page holds',
      ),
    ).toBeInTheDocument();
  });

  it('offers a vehicle and a type whose notices are older than what is read, and asks for theirs', async () => {
    const { items } = noticePageFixture();
    const older = { ...vehicleListFixture().items[2]!, name: 'Sample Beach Direct I' };
    mockApi({
      [NOTICES]: ok(noticePageFixture(items, 'next-page')),
      '/api/v1/capital-notices': ok(noticePageFixture([])),
      '/api/v1/vehicles': ok(vehicleListFixture([older])),
      '/api/v1/taxonomy': ok({
        domains: [
          {
            domain: 'notice_type',
            terms: [
              {
                code: 'notice_type.fee_notice',
                label: 'Fee notice',
                parentCode: null,
                active: true,
                sortOrder: 1,
              },
            ],
          },
        ],
      }),
    });
    renderWithQuery(<CapitalActivityPage />);
    await screen.findByRole('table', { name: 'Capital notices' });
    await waitFor(() => expect(sentRequests().map(([url]) => url)).toContain('/api/v1/taxonomy'));
    await pick('Vehicle', older.name);
    await pick('Type', 'Fee notice');
    await waitFor(() =>
      expect(sentRequests().at(-1)?.[0]).toBe(
        `${NOTICES}&vehicleId=${older.id}&noticeType=notice_type.fee_notice`,
      ),
    );
  });

  it('says when nothing needs attention', async () => {
    mockApi({ [NOTICES]: ok({ ...noticePageFixture(), attention: [] }) });
    renderWithQuery(<CapitalActivityPage />);
    expect(await screen.findByText('Nothing in flight or due soon')).toBeInTheDocument();
    expect(screen.getByText('Every notice is reconciled as of Jun 30, 2025.')).toBeInTheDocument();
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
    expect(screen.queryByText('In US dollars')).not.toBeInTheDocument();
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
      'Unfunded',
      'NAV',
      'TVPI',
      'IRR',
    ]);
    // What may be called again reads under what came back, and the date under the commitment.
    const oysterbed = within(table).getByText('Oysterbed Credit Fund I').closest('tr')!;
    const cell = (i: number): HTMLElement => within(oysterbed).getAllByRole('cell')[i]!;
    expect(cell(2)).toHaveTextContent(/^\$31\.0MMar 31, 2016$/);
    expect(cell(4)).toHaveTextContent(/^\$1\.0M\$1\.0M recallable$/);
    expect(
      within(within(table).getByText('Skerry Fund I').closest('tr')!).getAllByRole('cell')[4],
    ).toHaveTextContent(/^\$0\.0M$/);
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
      "Totals add the commitments whose figures are known; one with no cash flow and no statement on record shows -. TVPI and IRR are our own account in each fund, after its manager's fees and carry. Figures use calculation rules version 0.1.0.",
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
      // Sponsor fund, vehicle, committed, called, distributed, unfunded, then NAV.
      return within(rows[0]!).getAllByRole('cell')[6]!;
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
        'No statement of this client-directed commitment gives a value yet.',
      ],
    ] as const) {
      const hidden = within(cell).getByText(why);
      expect(hidden).toHaveClass('pb-visually-hidden');
      expect(cell).toHaveAttribute('title', why);
      expect(cell.textContent).toBe(`- ${why}`);
      expect(cell).toHaveClass('num', 'is-missing');
    }
    // The API totals no NAV, and the page never sums money: the total row leaves the cell empty.
    const total = within(table).getByRole('rowheader', { name: 'Total' }).closest('tr')!;
    expect(within(total).getAllByRole('cell')[5]).toBeEmptyDOMElement();
    expect(total).not.toHaveTextContent('$30.1M');
  });

  it('shows a commitment in euros in dollars and says so, and names the rate its other figures wait for', async () => {
    const list = commitmentListFixture();
    const [first, second, ...others] = list.items;
    const waits = {
      ...second!,
      sponsorFundName: 'Example Dune Partners II',
      amount: '21800000',
      called: null,
      distributed: '0',
      recallable: '0',
      unfunded: null,
      nav: null,
      navDate: null,
      navSource: null,
      reported: null,
      markReason: null,
      irrFlag: 'rate_missing' as const,
      converted: {
        from: 'EUR',
        open: ['paid_in' as const, 'unfunded' as const, 'value' as const, 'irr' as const],
        ratesMissing: [{ currency: 'EUR', days: ['2022-06-30'] }],
      },
    };
    const items = [
      { ...first!, sponsorFundName: 'Trial Elbow Fund', converted: { from: 'EUR' } },
      waits,
      ...others,
    ];
    const totals = { ...list.totals, called: null, unfunded: null };
    mockApi({ [COMMITMENTS]: ok({ ...list, items, totals }) });
    renderWithQuery(<CommitmentsPage />);
    const table = await screen.findByRole('table', { name: 'Commitments' });
    const row = (fund: string): HTMLElement[] =>
      within(within(table).getByText(fund).closest('tr')!).getAllByRole('cell');
    // Committed, with the day it was made and the currency it is kept in under it; what the list is
    // in, once at the top.
    expect(row('Trial Elbow Fund')[2]).toHaveTextContent(/^\$\d+\.\dM.*\. Kept in EUR$/);
    expect(screen.getByText('In US dollars')).toBeInTheDocument();
    const rate = 'No exchange rate for EUR on Jun 30, 2022';
    const [, , committed, called, distributed, unfunded, nav] = row('Example Dune Partners II');
    expect(committed).toHaveTextContent(/^\$21\.8M/);
    expect(distributed).toHaveTextContent('$0.0M');
    for (const cell of [called, unfunded, nav]) expect(cell).toHaveAttribute('title', rate);
    // The totals that need it are open and say why; the ones that do not stand.
    const why = 'Not calculable: 1 of 5 commitments has no exchange rate for EUR on Jun 30, 2022';
    expect(tile('commitment-tiles', 'Called')).toHaveTextContent(`-${why}`);
    expect(tile('commitment-tiles', 'Unfunded')).toHaveTextContent(`-${why}`);
    expect(tile('commitment-tiles', 'Committed')).toHaveTextContent('$120.0M5 commitments');
    const total = within(table).getByRole('rowheader', { name: 'Total' }).closest('tr')!;
    expect(within(total).getAllByRole('cell')[2]).toHaveAttribute('title', why);
    expect(screen.getByTestId('unfunded-caveats')).toHaveTextContent(
      '1 commitment has no exchange rate for its currency, so its unfunded is not known and it is left out.',
    );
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
    expect(within(row).getAllByRole('cell')[6]).toHaveTextContent(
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
    expect(within(row).getAllByRole('cell')[6]).toHaveTextContent(/^\$0\.0MRealized$/);
  });

  it('keeps what was called on a commitment whose position was sold, and says that what came back is not on record', async () => {
    // As the API answers one sold for over 90 days with no payment for the sale (docs/08 rule 18.4).
    const list = commitmentListFixture();
    list.items = list.items.map((row) =>
      row.sponsorFundName === 'Oysterbed Credit Fund I'
        ? {
            ...row,
            payments: 'missing' as const,
            called: '32427000',
            distributed: null,
            recallable: null,
            unfunded: null,
            nav: '0',
            navDate: null,
            reported: null,
            markReason: null,
            irrFlag: 'payments_missing' as const,
          }
        : row,
    );
    mockApi({ [COMMITMENTS]: ok(list) });
    renderWithQuery(<CommitmentsPage />);
    const table = await screen.findByRole('table', { name: 'Commitments' });
    const cells = within(
      within(table).getByText('Oysterbed Credit Fund I').closest('tr')!,
    ).getAllByRole('cell');
    expect(cells[3]).toHaveTextContent(/^\$32\.4M$/);
    expect(cells[4]).toHaveTextContent(/^- What was received is not on record$/);
    // What may be called again came back first, so what is left to call is open for the same reason.
    expect(cells[5]).toHaveTextContent(/^- What was received is not on record$/);
    expect(cells[6]).toHaveTextContent(/^\$0\.0MRealized$/);
    expect(cells[7]).toHaveTextContent(/^- What was received is not on record$/);
    expect(cells[8]).toHaveTextContent('Not calculable: payments are missing from the record');
  });

  it('shows what each commitment has returned: the multiple with what came back under it, and the IRR', async () => {
    const list = commitmentListFixture();
    list.items = list.items.map((row) =>
      row.sponsorFundName === 'Oysterbed Credit Fund I'
        ? { ...row, dpi: '0.0308384988', tvpi: '0.9590772', irr: '-0.0081', irrFlag: null }
        : row,
    );
    mockApi({ [COMMITMENTS]: ok(list) });
    renderWithQuery(<CommitmentsPage />);
    const table = await screen.findByRole('table', { name: 'Commitments' });
    const cells = (fund: string): HTMLElement[] =>
      within(within(table).getByText(fund).closest('tr')!).getAllByRole('cell');
    const [tvpi, irr] = cells('Oysterbed Credit Fund I').slice(7);
    expect(tvpi).toHaveTextContent(/^0\.96x0\.03x DPI$/);
    expect(irr).toHaveTextContent(/^-0\.8%$/);
    // No value: no multiple and no IRR, for the reason the NAV gives.
    const [noTvpi, noIrr] = cells('Kelpwood Fund I').slice(7);
    expect(noTvpi).toHaveTextContent(/^- This commitment has no position yet\.$/);
    expect(noIrr).toHaveTextContent(/^- This commitment has no position yet\.$/);
    // Net of the manager, and before the vehicle's own costs: the note says what the two are.
    expect(screen.getByTestId('commitments-note')).toHaveTextContent(
      "TVPI and IRR are our own account in each fund, after its manager's fees and carry.",
    );
  });

  it('says what a statement states of the calls, and that no IRR comes of totals without dates', async () => {
    const list = commitmentListFixture();
    list.items = list.items.map((row) =>
      row.sponsorFundName === 'Oysterbed Credit Fund I'
        ? {
            ...row,
            payments: 'stated' as const,
            stated: {
              asOf: '2025-03-31',
              source: 'capital_account' as const,
              paidIn: '32427000',
              distributions: '1000000',
            },
            dpi: '0.0308384988',
            tvpi: '0.9590772',
            irrFlag: 'undated_flows' as const,
          }
        : row.sponsorFundName === 'Skerry Fund I'
          ? {
              ...row,
              payments: 'missing' as const,
              called: null,
              distributed: null,
              recallable: null,
              unfunded: null,
              nav: '40000000',
              navDate: '2025-03-31',
              reported: {
                amount: '40000000',
                date: '2025-03-31',
                countedFrom: '2025-03-31',
                paidInSince: '0',
                receivedSince: '0',
                usedUp: false,
              },
              markReason: null,
              irrFlag: 'payments_missing' as const,
            }
          : row,
    );
    mockApi({ [COMMITMENTS]: ok(list) });
    renderWithQuery(<CommitmentsPage />);
    const table = await screen.findByRole('table', { name: 'Commitments' });
    const cells = (fund: string): HTMLElement[] =>
      within(within(table).getByText(fund).closest('tr')!).getAllByRole('cell');
    const stated = cells('Oysterbed Credit Fund I');
    expect(stated[3]).toHaveTextContent(/^\$32\.4MStated for Mar 31, 2025$/);
    expect(stated[7]).toHaveTextContent(/^0\.96x/);
    expect(stated[8]).toHaveTextContent(
      /^- Not calculable: payments are known only as totals, without their dates$/,
    );
    const missing = cells('Skerry Fund I');
    for (const i of [3, 4, 5, 7])
      expect(missing[i]).toHaveTextContent(/^- Payments missing from the record$/);
    expect(missing[6]).toHaveTextContent('$40.0M');
    expect(missing[8]).toHaveTextContent('Not calculable: payments are missing from the record');
    // Under the tiles, apart from the commitment nothing was called on yet.
    expect(screen.getByTestId('commitment-tiles-basis')).toHaveTextContent(
      '1 commitment has no recorded cash flow and 1 has payments missing from the record: they count in Committed, not in Called, Distributed or Unfunded.',
    );
  });

  it("shows what a statement says a client's own commitment is worth, with its date and source", async () => {
    const answer = (nav: string, paidInSince: string): void => {
      const list = commitmentListFixture();
      list.items = list.items.map((row) =>
        row.clientName === 'Client Gamma Insurance'
          ? {
              ...row,
              nav,
              navDate: '2025-03-31',
              navSource: 'capital_account' as const,
              reported: {
                amount: '7000000',
                date: '2025-03-31',
                countedFrom: '2025-03-31',
                paidInSince,
                receivedSince: '0',
                usedUp: false,
              },
              markReason: null,
            }
          : row,
      );
      mockApi({ [COMMITMENTS]: ok(list) });
    };
    const value = async (): Promise<HTMLElement> => {
      const table = await screen.findByRole('table', { name: 'Commitments' });
      const row = within(table).getByText('Client Gamma Insurance').closest('tr')!;
      return within(row).getAllByRole('cell')[6]!;
    };
    answer('7000000', '0');
    const { unmount } = renderWithQuery(<CommitmentsPage />);
    expect(await value()).toHaveTextContent(
      /^\$7\.0MStated for Mar 31, 2025, capital account statement$/,
    );
    unmount();
    // No Locked mark stands behind it, so the words never say one does, also once cash has moved.
    answer('7500000', '500000');
    renderWithQuery(<CommitmentsPage />);
    expect(await value()).toHaveTextContent(
      /^\$7\.5M\$7\.0M stated for Mar 31, 2025, capital account statement, with the payments since$/,
    );
  });

  it('says that what came back is not on record where a statement gives only what was paid in', async () => {
    const list = commitmentListFixture();
    const paidIn = '20000000';
    list.items = list.items.map((row) => ({
      ...row,
      payments: 'stated' as const,
      stated: {
        asOf: '2025-03-31',
        source: 'capital_account' as const,
        paidIn,
        distributions: null,
      },
      called: paidIn,
      distributed: null,
      recallable: null,
      unfunded: '11000000',
      tvpi: null,
      irrFlag: 'undated_flows' as const,
    }));
    mockApi({ [COMMITMENTS]: ok(list) });
    renderWithQuery(<CommitmentsPage />);
    const table = await screen.findByRole('table', { name: 'Commitments' });
    const oysterbed = within(table).getByText('Oysterbed Credit Fund I').closest('tr')!;
    const open = /^- What was received is not on record$/;
    const cells = within(oysterbed).getAllByRole('cell');
    expect(cells[3]).toHaveTextContent(/^\$20\.0MStated for Mar 31, 2025$/);
    expect(cells[4]).toHaveTextContent(open);
    expect(cells[7]).toHaveTextContent(open);
  });

  it('says what an unfunded figure needs while no commitment has one, whatever else is on record', async () => {
    // A statement may give a value and nothing of what was called.
    const list = commitmentListFixture();
    list.items = list.items.map((row) => ({
      ...row,
      payments: 'missing' as const,
      called: null,
      distributed: null,
      recallable: null,
      unfunded: null,
    }));
    mockApi({ [COMMITMENTS]: ok(list) });
    renderWithQuery(<CommitmentsPage />);
    expect(await screen.findByTestId('unfunded-card')).toHaveTextContent(
      'No unfunded figures yet. Unfunded is known once what was called from a commitment is on record: each call by its date, or the total its capital account statement gives.',
    );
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

  it('says of a commitment nobody dated that no date is on record, not the first day there is', async () => {
    const list = commitmentListFixture();
    const items = list.items.map((c) => ({
      ...c,
      commitmentDateKnown: c.sponsorFundName !== 'Oysterbed Credit Fund I',
    }));
    mockApi({ [COMMITMENTS]: ok({ ...list, items }) });
    renderWithQuery(<CommitmentsPage />);
    const table = await screen.findByRole('table', { name: 'Commitments' });
    const committed = (fund: string): HTMLElement =>
      within(within(table).getByText(fund).closest('tr')!).getAllByRole('cell')[2]!;
    expect(committed('Oysterbed Credit Fund I')).toHaveTextContent(
      /^\$31\.0MNo commitment date on record$/,
    );
    expect(committed('Kelpwood Fund I')).toHaveTextContent(/^\$25\.0MMar 31, 2015$/);
  });

  it('says under each fund what it charges and when it ends, and nothing where that is not on record', async () => {
    const list = commitmentListFixture();
    const [first, second] = list.items;
    if (first === undefined || second === undefined) throw new Error('fixture has no commitments');
    list.items[0] = {
      ...first,
      terms: { ...first.terms, managementFee: '0.0175', investmentPeriodEnd: '2024-12-31' },
    };
    mockApi({ [COMMITMENTS]: ok(list) });
    renderWithQuery(<CommitmentsPage />);
    const table = await screen.findByRole('table', { name: 'Commitments' });
    const lines = (name: string): (string | null)[] =>
      [...within(table).getByText(name).closest('td')!.querySelectorAll('.pb-cell-sub')]
        .slice(1)
        .map((line) => line.textContent);
    expect(lines(first.sponsorFundName)).toEqual([
      '1.75% fee',
      'Investment period ended Dec 31, 2024',
    ]);
    expect(lines(second.sponsorFundName)).toEqual([]);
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
