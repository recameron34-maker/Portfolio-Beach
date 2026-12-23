import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { CashFlowPage, Principal } from '@pb/contracts';
import { setCredential } from '../../app/session.js';
import { MISSING, registerTaxonomyLabels } from '../../lib/format.js';
import { failing, mockApi, ok } from '../../test/api-mock.js';
import type { MockResponse, MockRoutes } from '../../test/api-mock.js';
import { bookTaxonomy } from '../../test/book-api.js';
import { downloadOf, everyFile, exportRoute, shownTable } from '../../test/downloads.js';
import { investmentFixture, investmentPageFixture } from '../../test/fixtures.js';
import { rolePrincipal, sentPosts, sentRequests } from '../../test/fixtures-valuations.js';
import {
  sponsorPageFixture,
  vehicleListFixture,
  vehicleSummaryFixture,
} from '../../test/fixtures-vehicles-sponsors.js';
import { renderWithQuery } from '../../test/render.js';
import { searchNow, setSearch } from '../../test/router-mock.js';
import { differences } from '../../test/same-table.js';
import { standInBook } from '../book/test-api.js';
import {
  cashFlowPageOf,
  contribution,
  distribution,
  fundCall,
  ID,
  totalsOf,
} from './cash-flow-fixtures.js';
import { CashFlowsPage } from './CashFlows.js';

vi.mock('@tanstack/react-router', async () =>
  (await import('../../test/router-mock.js')).routerMockWithSearch(),
);

const FLOWS = '/api/v1/cash-flows';
const VEHICLES = [
  { id: ID.vehicle, name: 'Sample Beach Co-Invest I' },
  { id: ID.secondVehicle, name: 'Sample Beach Fund II' },
];

/** What GET /cash-flows answers, by its question. */
type Answer = (asked: URLSearchParams) => CashFlowPage | MockResponse;
const all: Answer = () => cashFlowPageOf([distribution(), contribution()]);

function open(
  answer: Answer = all,
  { roles = ['operations'], routes = {} }: { roles?: Principal['roles']; routes?: MockRoutes } = {},
): void {
  const book = standInBook();
  mockApi(
    {
      '/api/v1/auth/me': ok(rolePrincipal(roles)),
      '/api/v1/taxonomy': ok(bookTaxonomy()),
      '/api/v1/vehicles': ok(vehicleListFixture(VEHICLES.map((one) => vehicleSummaryFixture(one)))),
      [FLOWS]: (url) => {
        const answered = answer(url.searchParams);
        return 'status' in answered ? answered : ok(answered);
      },
      '/api/v1/exports': exportRoute,
      ...routes,
    },
    (url, method, body) => book.answer(method, url.pathname + url.search, body),
  );
  renderWithQuery(<CashFlowsPage />);
}

const table = (name: string): Promise<HTMLElement> => screen.findByRole('table', { name });
/** The rows of a table as they read, or their first columns alone. */
const rowsOf = (found: HTMLElement, columns?: number): string[] =>
  within(found)
    .getAllByRole('row')
    .slice(1)
    .map((row) =>
      [...row.querySelectorAll('th, td')]
        .slice(0, columns)
        .map((cell) => cell.textContent ?? '')
        .join(' | '),
    );
const tile = (label: string): HTMLElement =>
  within(screen.getByTestId('cash-flow-tiles')).getByRole('group', { name: label });
/** What the ledger was asked for, newest last. */
const asked = (): URLSearchParams[] =>
  sentRequests()
    .map(([url]) => new URL(url, 'http://test.local'))
    .filter(({ pathname }) => pathname === FLOWS)
    .map(({ searchParams }) => searchParams);
/** Opens what they come to by type, which stands folded under the four sums. */
const unfold = async (words: string): Promise<void> => {
  const totals = await screen.findByTestId('cash-flow-totals');
  const summary = within(totals).getByText(words);
  expect(summary.closest('details')).not.toHaveAttribute('open');
  await userEvent.click(summary);
};
const pick = async (combobox: string, option: string): Promise<void> => {
  await userEvent.click(screen.getByRole('combobox', { name: combobox }));
  await userEvent.click(await screen.findByRole('option', { name: option }));
};

beforeEach(() => {
  setCredential('ops.one');
  registerTaxonomyLabels(bookTaxonomy().domains.flatMap(({ terms }) => terms));
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('the ledger', () => {
  it('lists every payment with which way it went and where it came from', async () => {
    open(() => cashFlowPageOf([distribution(), contribution(), fundCall()]));
    const list = await table('Cash flows');
    expect(rowsOf(list, 7)).toEqual([
      'Jun 20, 2025 | Trial Cedar HoldingsINV-0001Example Growth Partners III | Sample Beach Co-Invest I | DistributionFirst dividend |  | $250,000.50 | Distribution notice, page 2',
      'May 15, 2025 | Trial Cedar HoldingsINV-0001Example Growth Partners III | Sample Beach Co-Invest I | Contribution | $1,800,000.00 |  | holdings.xlsx, sheet Cash flows, row 12Capital call due May 14, 2025',
      'Apr 1, 2025 | Trial Buyout Fund VTrial Partners | Sample Beach Fund II | Contribution | $400,000.00 |  | Cash flow form',
    ]);
    // The document opens at the page, the notice and the investment on pages of their own.
    const goes = (name: string): (string | null)[] =>
      within(list)
        .getAllByRole('link', { name })
        .map((link) => link.getAttribute('href'));
    expect(goes('Distribution notice, page 2')).toEqual([`/documents/${ID.document}?page=2`]);
    expect(goes('Capital call due May 14, 2025')).toEqual([`/capital-activity/${ID.notice}`]);
    expect(goes('Trial Cedar Holdings')).toEqual([
      `/portfolio/${ID.investment}`,
      `/portfolio/${ID.investment}`,
    ]);
    // A commitment without a value has no page of its own, so its fund is no link.
    expect(within(list).queryByRole('link', { name: 'Trial Buyout Fund V' })).toBeNull();
    expect(goes('Sample Beach Fund II')).toEqual([`/portfolio/vehicles/${ID.secondVehicle}`]);
  });

  it('names the notice alone for a payment it booked, and nothing where nobody knows', async () => {
    const booked = { ...contribution(), source: null };
    const unknown = { ...fundCall(), source: null };
    open(() => cashFlowPageOf([booked, unknown]));
    const rows = within(await table('Cash flows'))
      .getAllByRole('row')
      .slice(1);
    expect(rows.map((row) => row.querySelectorAll('td')[6]?.textContent)).toEqual([
      'Capital call due May 14, 2025',
      MISSING,
    ]);
  });

  it('says what they come to, by type to the cent and as net', async () => {
    open();
    await unfold('Totals by type');
    expect(rowsOf(await table('Totals by type'))).toEqual([
      'Contribution | 1 | $1,800,000.00 | $0.00',
      'Distribution | 1 | $0.00 | $250,000.50',
      'Together | 2 | $1,800,000.00 | $250,000.50',
      'Net | -$1,549,999.50',
    ]);
    expect(within(tile('Invested')).getByText('$1.8M')).toBeInTheDocument();
    expect(within(tile('Fees and expenses')).getByText('$0.0M')).toBeInTheDocument();
    expect(within(tile('Distributions')).getByText('$0.3M')).toBeInTheDocument();
    expect(within(tile('Net')).getByText('-$1.5M')).toBeInTheDocument();
    // No page has a figure of just these, so nothing is said of any.
    expect(screen.queryByText(/The pages show/)).toBeNull();
  });

  it('says how they come to what the other pages show', async () => {
    const totals = totalsOf({
      apart: [
        {
          why: 'no_investment',
          count: 1,
          paidIn: '400000',
          received: '0',
          feesAndExpenses: '0',
          paidOut: '400000',
          net: '-400000',
        },
      ],
      shown: {
        asOf: '2025-06-30',
        investments: 1,
        paidIn: '1400000',
        received: '250000.5',
        stated: null,
        missing: 0,
      },
    });
    open(() => cashFlowPageOf([contribution()], { totals }));
    expect(
      await screen.findByText(
        'The pages show $1,400,000 invested and $250,000.50 distributed for 1 investment on Jun 30, 2025.',
      ),
    ).toBeVisible();
    await unfold('Totals by type, and each step to what the pages show');
    const steps = await table('From payments to the pages');
    expect(rowsOf(steps)).toEqual([
      'The payments listed | 2 payments | $1,800,000.00 | $250,000.50',
      'Less those of commitments with no value on record yet | 1 payment | -$400,000.00 | $0.00',
      'What the pages show | 1 investment | $1,400,000.00 | $250,000.50',
    ]);
    // Each of the tables is taken away as it stands.
    const { titles, wrong } = await everyFile();
    expect(titles).toEqual(['Totals by type', 'From payments to the pages', 'Cash flows']);
    expect(wrong).toEqual([]);
  });

  it('is empty on the first day, and says what fills it', async () => {
    open(() => cashFlowPageOf([], { totals: totalsOf({ count: 0, types: [] }) }));
    expect(await screen.findByText('No cash flows on record')).toBeInTheDocument();
    expect(await screen.findByRole('link', { name: 'Add files' })).toHaveAttribute(
      'href',
      '/data/add',
    );
    // There is nothing to look for, to add up or to take away yet.
    expect(screen.queryByRole('searchbox')).toBeNull();
    expect(screen.queryByTestId('cash-flow-tiles')).toBeNull();
    expect(screen.queryByRole('button', { name: /^Download/ })).toBeNull();
    expect(await screen.findByRole('button', { name: 'Add cash flow' })).toBeVisible();
  });

  it('says why when it cannot be read, and keeps the filters that led there', async () => {
    setSearch({ vehicle: ID.vehicle });
    open(() => failing(403, FLOWS));
    expect(await screen.findByTestId('cash-flows-unavailable')).toHaveTextContent('Cash flows');
    expect(screen.getByRole('combobox', { name: 'Vehicle' })).toBeInTheDocument();
  });
});

describe('the filters of the ledger', () => {
  it('narrow the list and what it comes to, and stand in the address', async () => {
    open();
    await table('Cash flows');
    expect(asked()[0]?.toString()).toBe('limit=100');
    await pick('Vehicle', 'Sample Beach Fund II');
    await pick('Type', 'Fee');
    fireEvent.change(screen.getByLabelText('From'), { target: { value: '2025-01-01' } });
    fireEvent.blur(screen.getByLabelText('From'));
    const now = { vehicle: ID.secondVehicle, type: 'flow_type.fee', from: '2025-01-01' };
    await waitFor(() => expect(searchNow()).toEqual(now));
    await waitFor(() =>
      expect(asked().at(-1)?.toString()).toBe(
        `limit=100&vehicleId=${ID.secondVehicle}&flowType=flow_type.fee&from=2025-01-01`,
      ),
    );
    await userEvent.click(screen.getByRole('button', { name: 'Clear filters' }));
    expect(searchNow()).toEqual({});
    expect(screen.queryByRole('button', { name: 'Clear filters' })).toBeNull();
  });

  it('look for words once they stand still', async () => {
    open();
    await table('Cash flows');
    await userEvent.type(screen.getByRole('searchbox', { name: 'Search' }), 'cedar ');
    await waitFor(() => expect(searchNow()).toEqual({ q: 'cedar' }));
    expect(asked().map((one) => one.get('q'))).toEqual([null, 'cedar']);
  });

  it('find an investment, a fund or a sponsor by its name, one in place of another', async () => {
    const investment = investmentFixture({
      id: ID.investment,
      companyName: 'Trial Cedar Holdings',
      vehicleName: 'Sample Beach Co-Invest I',
      sponsorFundId: ID.fund,
      sponsorFundName: 'Example Growth Partners III',
    });
    open(all, {
      routes: {
        '/api/v1/investments': ok(investmentPageFixture([investment])),
        '/api/v1/commitments': failing(403, '/api/v1/commitments'),
        '/api/v1/sponsors': ok(sponsorPageFixture()),
      },
    });
    await table('Cash flows');
    const lists = (): string[] =>
      sentRequests().flatMap(([url]) => (/\/(investments|sponsors)\?/.test(url) ? [url] : []));
    // Nobody waits for lists that nobody has looked in.
    expect(lists()).toEqual([]);
    const field = screen.getByRole('combobox', { name: 'Investment, fund or sponsor' });
    await userEvent.type(field, 'cedar');
    await userEvent.click(await screen.findByRole('option', { name: /Trial Cedar Holdings/ }));
    expect(searchNow()).toEqual({ investment: ID.investment });
    expect(field).toHaveValue('Trial Cedar Holdings, Sample Beach Co-Invest I');
    await userEvent.clear(field);
    await userEvent.type(field, 'marram');
    await userEvent.click(await screen.findByRole('option', { name: /Marram Equity Partners/ }));
    expect(Object.keys(searchNow())).toEqual(['sponsor']);
    await userEvent.clear(field);
    await userEvent.tab();
    expect(searchNow()).toEqual({});
  });

  it('say whose payments these are when a link names it', async () => {
    setSearch({ fund: ID.fund });
    open();
    await table('Cash flows');
    expect(screen.getByRole('combobox', { name: 'Investment, fund or sponsor' })).toHaveValue(
      'Example Growth Partners III',
    );
    expect(asked()[0]?.get('sponsorFundId')).toBe(ID.fund);
  });

  it('say that nothing is found under them, and stay', async () => {
    setSearch({ q: 'nobody' });
    open(() => cashFlowPageOf([], { totals: totalsOf({ count: 0, types: [], net: '0' }) }));
    expect(await screen.findByText('No payment is found under these filters')).toBeInTheDocument();
    expect(screen.getByRole('searchbox', { name: 'Search' })).toHaveValue('nobody');
    expect(screen.queryByRole('table')).toBeNull();
    expect(screen.queryByRole('button', { name: /^Download/ })).toBeNull();
    // Nothing was added up, which is not a sum of nothing.
    expect(within(tile('Net')).getByText(MISSING)).toBeInTheDocument();
  });
});

describe('a long ledger', () => {
  /** Two pages of it, the second by the cursor of the first; it fails the first time it is asked. */
  const long = (): Answer => {
    let failed = false;
    return (query) => {
      if (query.get('cursor') === null)
        return cashFlowPageOf([distribution(), contribution()], {
          nextCursor: 'next',
          totals: totalsOf({ count: 3 }),
        });
      if (!failed) {
        failed = true;
        return failing(501, FLOWS);
      }
      return cashFlowPageOf([fundCall()], { totals: null });
    };
  };

  it('is read on by its cursor, and keeps its rows and totals when that fails', async () => {
    open(long());
    const list = await table('Cash flows');
    expect(screen.getByText('2 of 3 payments')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Show more' }));
    expect(await screen.findByText(/The rest of the list/)).toBeInTheDocument();
    expect(rowsOf(list)).toHaveLength(2);
    await userEvent.click(screen.getByRole('button', { name: 'Show more' }));
    expect(await screen.findByText('3 payments')).toBeInTheDocument();
    expect(rowsOf(list)).toHaveLength(3);
    expect(within(tile('Invested')).getByText('$1.8M')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Show more' })).toBeNull();
  });

  it('is taken away whole, under the filters that stand', async () => {
    setSearch({ vehicle: ID.vehicle, sponsor: ID.sponsor, from: '2025-01-01' });
    open((query) =>
      query.get('cursor') === null
        ? cashFlowPageOf([distribution()], {
            nextCursor: 'next',
            totals: totalsOf({ count: 2 }),
          })
        : cashFlowPageOf([contribution()], { totals: null }),
    );
    await table('Cash flows');
    await screen.findByRole('combobox', { name: 'Vehicle' });
    const { name, file } = await downloadOf('Cash flows');
    expect(name).toBe('cash-flows-2025-08-15.xlsx');
    expect(asked().at(-1)?.toString()).toBe(
      `limit=200&vehicleId=${ID.vehicle}&sponsorId=${ID.sponsor}&from=2025-01-01&cursor=next`,
    );
    expect(['Vehicle', 'Sponsor', 'From'].map((of) => file.about.get(`Filter: ${of}`))).toEqual([
      'Sample Beach Co-Invest I',
      'Example Growth Partners',
      'Jan 1, 2025',
    ]);
    // The page itself shows no more than it did: the first row of the file is its only one.
    const shown = shownTable('Cash flows');
    expect(shown.rows).toHaveLength(1);
    expect(file.rows).toHaveLength(2);
    expect(differences(shown, { ...file, rows: file.rows.slice(0, 1) })).toEqual([]);
  });
});

describe('a payment of the ledger', () => {
  const PAYMENT =
    'Contribution of $1,800,000 on May 15, 2025, Trial Cedar Holdings in Sample Beach Co-Invest I';

  it('is added in the form of the book, which begins with what the list is narrowed to', async () => {
    setSearch({ vehicle: ID.vehicle, investment: ID.investment });
    open(() => cashFlowPageOf([contribution()]));
    await table('Cash flows');
    await userEvent.click(await screen.findByRole('button', { name: 'Add cash flow' }));
    const form = await screen.findByRole('dialog', { name: 'Add cash flow' });
    expect(within(form).getByRole('textbox', { name: 'Investment number' })).toHaveValue(
      'INV-0001',
    );
    expect(within(form).getByRole('combobox', { name: 'Vehicle' })).toHaveValue(
      'Sample Beach Co-Invest I',
    );
  });

  it('is taken out with a reason, by the correction its form would send', async () => {
    const taken = standInBook()
      .records('cash_flow')
      .find(({ values }) => values.amount !== null)!;
    const row = { ...contribution(), id: taken.id };
    open(() => cashFlowPageOf([row]));
    await userEvent.click(await screen.findByRole('button', { name: `Take out: ${PAYMENT}` }));
    const dialog = await screen.findByRole('dialog', { name: 'Take this payment out' });
    expect(dialog).toHaveTextContent('It will count nowhere any more, and its history is kept.');
    // Nothing is taken out without a reason.
    await userEvent.click(within(dialog).getByRole('button', { name: 'Take this payment out' }));
    expect(sentPosts()).toEqual([]);
    await userEvent.type(within(dialog).getByRole('textbox'), 'Entered twice from the same notice');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Take this payment out' }));
    await waitFor(() => expect(sentPosts()).toHaveLength(1));
    expect(sentPosts()).toEqual([
      [
        '/api/v1/book/entries',
        {
          kind: 'cash_flow',
          recordId: taken.id,
          shown: { amount: '1800000.00' },
          values: { amount: '0' },
          reason: 'Entered twice from the same notice',
        },
      ],
    ]);
    await waitFor(() =>
      expect(screen.getByTestId('record-status')).toHaveTextContent(
        'Taken out: contribution of $1,800,000 on May 15, 2025, Trial Cedar Holdings in Sample Beach Co-Invest I. It counts nowhere any more, and its history is kept.',
      ),
    );
  });

  it('stays when the record says otherwise by now, and the page says so', async () => {
    open(all, {
      routes: {
        '/api/v1/book/entries': () => ({
          status: 412,
          body: {
            type: 'about:blank',
            title: 'Changed since',
            status: 412,
            request_id: 'test',
          },
        }),
      },
    });
    await userEvent.click(await screen.findByRole('button', { name: `Take out: ${PAYMENT}` }));
    const dialog = await screen.findByRole('dialog');
    await userEvent.type(within(dialog).getByRole('textbox'), 'Entered twice');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Take this payment out' }));
    await waitFor(() =>
      expect(screen.getByTestId('record-status')).toHaveTextContent(
        'Take this payment out: nothing was saved. Someone changed this record first. Reload and try again.',
      ),
    );
  });

  it('is changed and taken out by nobody whose role enters no records', async () => {
    open(all, { roles: ['viewer'] });
    const list = await table('Cash flows');
    expect(within(list).queryByRole('button')).toBeNull();
    expect(within(list).getAllByRole('columnheader').at(-1)).toHaveTextContent('Came from');
    expect(screen.queryByRole('button', { name: 'Add cash flow' })).toBeNull();
  });
});
