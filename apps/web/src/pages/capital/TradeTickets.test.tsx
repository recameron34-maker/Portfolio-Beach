import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { failing, mockApi, ok } from '../../test/api-mock.js';
import type { MockRoutes } from '../../test/api-mock.js';
import { downloadOf, exportRoute } from '../../test/downloads.js';
import {
  NOTICE_ID,
  noticePageFixture,
  noticeRows,
  ticketPageFixture,
  ticketRows,
} from '../../test/fixtures-capital.js';
import { renderWithQuery } from '../../test/render.js';
import { TradeTicketsPage } from './TradeTickets.js';

vi.mock('@tanstack/react-router', async () =>
  (await import('../../test/router-mock.js')).routerMock(),
);

const TICKETS = '/api/v1/trade-tickets?limit=200';
const NOTICES = '/api/v1/capital-notices?limit=200';

function open(extra: MockRoutes = {}): void {
  mockApi({
    [TICKETS]: ok(ticketPageFixture()),
    [NOTICES]: ok(noticePageFixture()),
    ...extra,
  });
  renderWithQuery(<TradeTicketsPage />);
}

const rowsOf = (table: HTMLElement): HTMLElement[] => within(table).getAllByRole('row').slice(1);

describe('trade tickets', () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('lists every ticket with its notice, the people, the instruction version and the release check', async () => {
    open();
    const table = await screen.findByRole('table', { name: 'Trade tickets' });
    expect(screen.getByRole('navigation', { name: 'Capital activity' })).toHaveTextContent(
      'Trade tickets',
    );
    const rows = rowsOf(table);
    expect(rows).toHaveLength(3);
    const drafted = rows[0]!;
    const notice = within(drafted).getByRole('link', {
      name: 'Capital call: Silverline Staffing Holdings',
    });
    expect(notice).toHaveAttribute('href', `/capital-activity/${NOTICE_ID.extracted}`);
    // The company is the link; the notice type is its second line, heard once through the link.
    expect(notice.closest('td')).toHaveTextContent(
      'Capital call: Silverline Staffing HoldingsCapital call',
    );
    expect(within(notice.closest('td')!).getByText('Capital call')).toHaveClass('pb-cell-sub');
    expect(within(drafted).getByText('$2.5M')).toBeInTheDocument();
    expect(within(drafted).getByText('Jul 12, 2025')).toBeInTheDocument();
    expect(within(drafted).getByText('Priya Lindqvist')).toBeInTheDocument();
    expect(within(drafted).getAllByText('-')).toHaveLength(2);
    expect(within(drafted).getByText('Drafted')).toHaveClass('pb-badge-watch');
    const blockers = within(drafted).getAllByText(/Changed within hold|Same person/);
    expect(blockers.map((b) => b.textContent)).toEqual(['Changed within hold', 'Same person']);
    expect(blockers[0]!.closest('span[title]')).toHaveAttribute(
      'title',
      "The wire instructions changed within the hold window and wait for a second person's callback.",
    );

    const approved = rows[1]!;
    expect(
      within(approved).getByRole('link', { name: 'Capital call: Summit Services Co' }),
    ).toBeInTheDocument();
    expect(within(approved).getByText('Mina Halvorsen')).toBeInTheDocument();
    expect(within(approved).getByText('Version 1: Meridian Clearing ****2204')).toBeInTheDocument();
    expect(within(approved).getByText('Approved')).toHaveClass('pb-badge-brand');
    expect(within(approved).getByText('Allowed')).toHaveClass('pb-badge-good');

    const funded = rows[2]!;
    expect(
      within(funded).getByRole('link', { name: 'Interest payment: Summit Services Co' }),
    ).toBeInTheDocument();
    expect(within(funded).getByText('Funded')).toHaveClass('pb-badge-good');
    expect(within(funded).getByText('Nothing to release')).toBeInTheDocument();
    expect(screen.getByTestId('ticket-count')).toHaveTextContent('3 tickets shown.');
  });

  it('says the instruction version is restricted when the reader is outside the wire register (D1-05)', async () => {
    // What the API answers the deal team: the approved and the funded ticket name no version.
    open({
      [TICKETS]: ok(ticketPageFixture(ticketRows().map((t) => ({ ...t, wireInstruction: null })))),
    });
    const rows = rowsOf(await screen.findByRole('table', { name: 'Trade tickets' }));
    const [drafted, approved, funded] = rows;
    // A Drafted ticket has no version yet: the missing placeholder stands (no approver either).
    expect(within(drafted!).getAllByText('-')).toHaveLength(2);
    for (const row of [approved!, funded!]) {
      expect(within(row).getByText('Restricted to the wire register')).toBeInTheDocument();
      expect(within(row).queryByText('-')).not.toBeInTheDocument();
    }
  });

  it('falls back to the notice id when the notice list is not at hand', async () => {
    open({ [NOTICES]: failing(403, '/api/v1/capital-notices') });
    const table = await screen.findByRole('table', { name: 'Trade tickets' });
    expect(within(table).getAllByRole('link', { name: 'Notice 00000000' })).toHaveLength(3);
  });

  it('names the notice of every ticket in the file, past the first page of either list', async () => {
    const [ticket, ...tickets] = ticketRows();
    const [notice, ...notices] = noticeRows();
    open({
      [TICKETS]: ok(ticketPageFixture([ticket!], 't2')),
      [`${TICKETS}&cursor=t2`]: ok(ticketPageFixture(tickets)),
      [NOTICES]: ok(noticePageFixture([notice!], 'n2')),
      [`${NOTICES}&cursor=n2`]: ok(noticePageFixture(notices)),
      '/api/v1/exports': exportRoute,
    });
    await screen.findByRole('link', { name: 'Capital call: Silverline Staffing Holdings' });
    const { file } = await downloadOf('Trade tickets');
    const [subject, type] = ['Notice', 'Notice type'].map((name) => file.headings.indexOf(name));
    expect(file.rows.map((row) => [row[subject!]?.text, row[type!]?.text])).toEqual([
      ['Silverline Staffing Holdings', 'Capital call'],
      ['Summit Services Co', 'Capital call'],
      ['Summit Services Co', 'Interest payment'],
    ]);
  });

  it('filters by state in the browser', async () => {
    open();
    await screen.findByRole('table', { name: 'Trade tickets' });
    await userEvent.click(screen.getByRole('combobox', { name: 'State' }));
    await userEvent.click(await screen.findByRole('option', { name: 'Funded' }));
    expect(rowsOf(screen.getByRole('table', { name: 'Trade tickets' }))).toHaveLength(1);
    expect(screen.getByTestId('ticket-count')).toHaveTextContent('1 ticket shown.');
    await userEvent.click(screen.getByRole('combobox', { name: 'State' }));
    await userEvent.click(await screen.findByRole('option', { name: 'Withdrawn' }));
    expect(screen.getByText('No tickets in this state')).toBeInTheDocument();
  });

  it('says when there are no tickets and when more than one page exists', async () => {
    open({ [TICKETS]: ok(ticketPageFixture([])) });
    expect(await screen.findByText('No trade tickets yet')).toBeInTheDocument();
    cleanup();
    vi.restoreAllMocks();
    open({ [TICKETS]: ok(ticketPageFixture(ticketRows(), 'next')) });
    expect(await screen.findByTestId('ticket-count')).toHaveTextContent(
      'Showing the first 200; more exist.',
    );
  });

  it('shows the unavailable state to a role outside the ticket readers, and degrades on a 501', async () => {
    open({ [TICKETS]: failing(403, '/api/v1/trade-tickets') });
    expect(await screen.findByText('Trade tickets: not visible to your role')).toBeInTheDocument();
    expect(screen.getByRole('navigation', { name: 'Capital activity' })).toBeInTheDocument();
    expect(screen.queryByTestId('error-state')).not.toBeInTheDocument();
    cleanup();
    vi.restoreAllMocks();
    open({ [TICKETS]: failing(501, '/api/v1/trade-tickets') });
    expect(await screen.findByText('Trade tickets: not available yet')).toBeInTheDocument();
  });
});
