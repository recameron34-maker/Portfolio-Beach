import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { CapitalNoticePage, Principal } from '@pb/contracts';
import { failing, mockApi, ok } from '../../test/api-mock.js';
import type { MockRoutes } from '../../test/api-mock.js';
import {
  analyticsFixture,
  dataHealthFixture,
  noticeFixture,
  watchlistFixture,
} from '../../test/fixtures.js';
import { NOTICE_ID, noticePageFixture } from '../../test/fixtures-capital.js';
import { DEAL_PATHS, dealDetailFixture, valuationPageFixture } from '../../test/fixtures-deal.js';
import { suggestionPageFixture } from '../../test/fixtures-suggestions.js';
import { changeRequestPageFixture, rolePrincipal } from '../../test/fixtures-valuations.js';
import { renderWithQuery } from '../../test/render.js';
import { CapitalTab } from '../deal/CapitalTab.js';
import { TasksTab } from '../deal/TasksTab.js';
import { HomePage } from '../Home.js';
import { CapitalActivityPage } from './CapitalActivity.js';

// A notice of the private portal is received, reviewed and paid (decision 0041, D11), in the same
// words on every page that lists one; its own page has its tests in NoticeDetail.private.test.tsx.
vi.mock('../../app/env.js', () => ({ previewMode: false, privateMode: true }));
vi.mock('@tanstack/react-router', async () => {
  const { routerMock } = await import('../../test/router-mock.js');
  const { DEAL_ID } = await import('../../test/fixtures-deal.js');
  return { ...routerMock(), useParams: () => ({ id: DEAL_ID }) };
});

const EDITOR: Principal['roles'] = ['operations', 'deal_team', 'investor_relations'];
const PAGE = '/api/v1/capital-notices?limit=200';

const routes = (page: CapitalNoticePage, roles = EDITOR): MockRoutes => ({
  '/api/v1/auth/me': ok(rolePrincipal(roles)),
  [PAGE]: ok(page),
  [DEAL_PATHS.notices]: ok(page),
  [DEAL_PATHS.detail]: ok({ ...dealDetailFixture(), opportunityId: null }),
  [DEAL_PATHS.valuations]: ok(valuationPageFixture([])),
  '/api/v1/analytics/summary': ok(analyticsFixture()),
  '/api/v1/monitoring/watchlist': ok(watchlistFixture()),
  '/api/v1/data-health': ok(dataHealthFixture()),
  '/api/v1/valuation-suggestions': ok(suggestionPageFixture([])),
  '/api/v1/change-requests': ok(changeRequestPageFixture([])),
  '/api/v1/book': failing(501, '/api/v1/book'),
});

/** The words of the last cell of each row but the first: the state, wherever the page puts it. */
const statesIn = (table: HTMLElement): (string | null)[] =>
  within(table)
    .getAllByRole('row')
    .slice(1)
    .map((row) => row.querySelector('td:last-of-type')?.textContent ?? null);

/** No word of the steps the private portal does not take. */
function saysNothingOfTickets(within_: HTMLElement): void {
  for (const word of [/ticket/i, /funded/i, /reconcil/i, /extracted/i, /wire/i])
    expect(within_.textContent).not.toMatch(word);
}

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('capital notices in the private portal', () => {
  it('are received, reviewed or paid in the list, its tiles and its filter', async () => {
    mockApi(routes(noticePageFixture()));
    renderWithQuery(<CapitalActivityPage />);
    const table = await screen.findByRole('table', { name: 'Capital notices' });
    expect(statesIn(table)).toEqual([
      'Received',
      'Received',
      'Reviewed',
      'Reviewed',
      'Paid',
      'Paid',
    ]);
    const tiles = screen.getByTestId('notice-tiles');
    expect(within(tiles).getByRole('group', { name: 'Paid' })).toHaveTextContent(
      'Paid1The payment is on record',
    );
    expect(within(tiles).getByRole('group', { name: 'Overdue' })).toHaveTextContent(
      'Past the due date, not yet shown as paid',
    );
    for (const card of [tiles, screen.getByTestId('notice-board')]) saysNothingOfTickets(card);

    // One choice for each word, and it finds every notice the word stands for.
    await userEvent.click(screen.getByRole('combobox', { name: 'State' }));
    const choices = (await screen.findAllByRole('option')).map((option) => option.textContent);
    expect(choices).toEqual(['All states', 'Received', 'Reviewed', 'Paid']);
    await userEvent.click(screen.getByRole('option', { name: 'Reviewed' }));
    expect(statesIn(screen.getByRole('table', { name: 'Capital notices' }))).toEqual([
      'Reviewed',
      'Reviewed',
    ]);
  });

  it('are due on Home until they are paid', async () => {
    mockApi(routes(noticePageFixture()));
    renderWithQuery(<HomePage />);
    const table = await screen.findByRole('table', {
      name: 'Capital activity in flight or due soon',
    });
    expect(statesIn(table).sort()).toEqual(['Received', 'Received', 'Reviewed', 'Reviewed']);
    saysNothingOfTickets(screen.getByTestId('home-capital'));
  });

  it("are paid in the position's own list, which says where a payment is recorded", async () => {
    mockApi(routes(noticePageFixture()));
    renderWithQuery(<CapitalTab />);
    const table = await screen.findByRole('table', { name: 'Capital notices' });
    expect(within(table).getByRole('columnheader', { name: 'Paid' })).toBeInTheDocument();
    const card = screen.getByTestId('deal-notices');
    expect(card).toHaveTextContent(
      'Open capital activity to review a notice or to record its payment.',
    );
    saysNothingOfTickets(card);
  });

  it('stay open work until they are paid, with whoever can put the payment on record', async () => {
    const page = noticePageFixture([
      noticeFixture({ id: NOTICE_ID.reviewed, state: 'Reviewed' }),
      noticeFixture({ id: NOTICE_ID.reconciled, state: 'Reconciled' }),
    ]);
    mockApi(routes(page));
    renderWithQuery(<TasksTab />);
    const table = await screen.findByRole('table', { name: 'Open work on this position' });
    const rows = within(table).getAllByRole('row').slice(1);
    expect(
      rows.map((row) =>
        within(row)
          .getAllByRole('cell')
          .map((c) => c.textContent),
      ),
    ).toEqual([
      [
        'Capital call of $2.5M',
        'Capital notice',
        'Jun 28, 2025Overdue by 2 daysNo payment on record',
        'Reviewed',
        'Operations or deal team or approver (your role)',
      ],
    ]);
    const card = screen.getByTestId('deal-tasks');
    expect(card).toHaveTextContent('capital notices not yet shown as paid');
    saysNothingOfTickets(card);
  });
});
