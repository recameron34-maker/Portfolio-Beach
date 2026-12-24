import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { failing, mockApi, ok } from '../../test/api-mock.js';
import type { MockRoutes } from '../../test/api-mock.js';
import { investmentPageFixture, openPositions } from '../../test/fixtures.js';
import {
  activePositions,
  POSITION_ID,
  PRIOR_PERIOD,
  rolePrincipal,
  sentPosts,
  sentRequests,
  VAL_ID,
  valuationMethodTaxonomyFixture,
  valuationPageFixture,
  valuationRowFixture,
  valuationRows,
  vehicleListFixture,
} from '../../test/fixtures-valuations.js';
import {
  notCalculableFixture,
  reportSuggestionFixture,
  SUGGESTION_ID,
  suggestionFixture,
  suggestionPageFixture,
} from '../../test/fixtures-suggestions.js';
import { renderWithQuery } from '../../test/render.js';
import { searchNow } from '../../test/router-mock.js';
import { clearTaxonomyLabels, registerTaxonomyLabels } from '../../lib/format.js';
import { ValuationsPage } from './Valuations.js';

vi.mock('@tanstack/react-router', async () =>
  (await import('../../test/router-mock.js')).routerMockWithSearch(),
);

const ME = '/api/v1/auth/me';
const BOARD = '/api/v1/valuations?limit=200';
const ACTIVE = '/api/v1/investments?limit=200&active=true';
/** For the form alone: operations may start a version for what is owed on one that was sold. */
const SOLD = '/api/v1/investments?limit=200&active=false';
const VEHICLES = '/api/v1/vehicles';
const BATCH = '/api/v1/valuations/batch-commands';
/** The open suggestions of the quarter the board shows: the latest by default. */
const SUGGESTIONS = '/api/v1/valuation-suggestions?limit=200&periodEnd=2025-06-30';
const SUGGESTIONS_PRIOR = `/api/v1/valuation-suggestions?limit=200&periodEnd=${PRIOR_PERIOD}`;
/** Known from a value of June alone: nobody says when it was bought. */
const undated = { ...openPositions()[0]!, id: '00000000-0000-4000-8000-000000000997' };
/** Dialog and checkbox journeys drive Fluent controls; give them room on a loaded test runner. */
const TIMEOUT = { timeout: 15_000 };

function routes(overrides: MockRoutes = {}): MockRoutes {
  return {
    [ME]: ok(rolePrincipal(['operations'])),
    [BOARD]: ok(valuationPageFixture()),
    [ACTIVE]: ok(investmentPageFixture(activePositions())),
    [VEHICLES]: ok(vehicleListFixture()),
    ...overrides,
  };
}

const tile = (name: string): HTMLElement =>
  within(screen.getByTestId('valuation-tiles')).getByRole('group', { name });

async function pick(combobox: string, option: string): Promise<void> {
  await userEvent.click(screen.getByRole('combobox', { name: combobox }));
  await userEvent.click(await screen.findByRole('option', { name: option }));
}

const button = (name: string): HTMLElement => screen.getByRole('button', { name });

describe('valuation board', () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    clearTaxonomyLabels();
  });

  it('says why a row is dated off the quarter end and why its prior mark is missing', async () => {
    const early = valuationRowFixture({
      id: '00000000-0000-4000-8000-0000000001f0',
      investmentId: POSITION_ID.summitCare,
      companyName: 'Summit Care Holdings',
      periodEnd: '2025-06-27',
      quarterEnd: '2025-06-30',
      priorFairValue: null,
      changePct: null,
    });
    // The same position was marked and Locked two quarters before, but not for the quarter before.
    const older = valuationRowFixture({
      id: '00000000-0000-4000-8000-0000000001f1',
      investmentId: POSITION_ID.summitCare,
      companyName: 'Summit Care Holdings',
      periodEnd: '2024-12-31',
      fairValue: '30341531.68',
      priorFairValue: null,
      changePct: null,
    });
    mockApi(routes({ [BOARD]: ok(valuationPageFixture([...valuationRows(), early, older])) }));
    renderWithQuery(<ValuationsPage />);
    const table = await screen.findByRole('table', { name: 'Valuations' });
    const row = within(table).getByRole('link', { name: 'Summit Care Holdings' }).closest('tr')!;
    // The sponsor closed its books three days early: the row says which quarter it counts for.
    expect(within(row).getByText('Jun 27, 2025')).toBeInTheDocument();
    expect(within(row).getByText('In the quarter to Jun 30, 2025')).toHaveClass('pb-cell-sub');
    // No Locked mark for the quarter before: the placeholder, with that reason in words. An older
    // Locked mark exists, so the words never say the position was not marked before.
    const prior = within(row).getByText('No Locked mark for the quarter before');
    expect(prior.closest('td')).toHaveClass('is-missing');
    expect(row).not.toHaveTextContent(/earlier mark/i);
    // A row on the quarter end itself carries no such line.
    const meridian = within(table)
      .getByRole('link', { name: 'Meridian Data Partners' })
      .closest('tr')!;
    expect(within(meridian).queryByText(/In the quarter to/)).toBeNull();
  });

  it('shows the latest period: tiles, the gate, every version with its change and state', async () => {
    mockApi(routes());
    renderWithQuery(<ValuationsPage />);
    const table = await screen.findByRole('table', { name: 'Valuations' });
    expect(screen.getByText('As of Jun 30, 2025')).toBeInTheDocument();
    // The board's rule is one quiet line at the top of the tab, not a notice.
    expect(screen.getByTestId('valuation-gate')).toHaveTextContent(
      /^Reports read Locked valuations only\.$/,
    );
    expect(screen.getByTestId('valuation-gate')).not.toHaveClass('pb-notice');
    expect(within(tile('Locked')).getByText('2')).toBeInTheDocument();
    expect(within(tile('In flight')).getByText('3')).toBeInTheDocument();
    expect(within(tile('Reopened')).getByText('1')).toBeInTheDocument();
    expect(await within(tile('Missing marks')).findByText('1')).toBeInTheDocument();
    expect(tile('Missing marks')).toHaveAttribute('data-tone', 'watch');

    const rows = within(table).getAllByRole('row');
    expect(rows).toHaveLength(7);
    const silverline = within(table).getByText('Silverline Staffing Holdings').closest('tr')!;
    expect(within(silverline).getByText('INV-0004')).toHaveClass('pb-key');
    expect(within(silverline).getByText('Ops prepared')).toBeInTheDocument();
    expect(within(silverline).getByText('-20.6%')).toBeInTheDocument();
    expect(within(silverline).getByText('Variance').closest('[title]')).toHaveAttribute(
      'title',
      'Moved 10.0% or more from the prior Locked mark',
    );
    expect(within(silverline).getByText('$10.2M')).toBeInTheDocument();
    expect(within(silverline).getByText('$8.1M')).toBeInTheDocument();

    const meridian = within(table).getByRole('link', { name: 'Meridian Data Partners' });
    expect(meridian).toHaveAttribute('href', `/portfolio/${POSITION_ID.meridian}`);
    const meridianRow = meridian.closest('tr')!;
    expect(within(meridianRow).getByText('Aug 9, 2025')).toBeInTheDocument();
    expect(within(meridianRow).getByText('9.6%')).toBeInTheDocument();
    expect(within(meridianRow).queryByText('Variance')).not.toBeInTheDocument();
    expect(within(meridianRow).getByText('Sponsor mark')).toBeInTheDocument();

    const reopened = within(table).getByText('Reopened').closest('tr')!;
    expect(within(reopened).getByText('No actions')).toHaveClass('pb-visually-hidden');
    expect(screen.queryByText('Showing the first 200', { exact: false })).not.toBeInTheDocument();
    expect(screen.queryByText('Simulated')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Reset preview' })).not.toBeInTheDocument();
  });

  it('shows a value in the currency its position is kept in', async () => {
    const euros = valuationRowFixture({
      id: '00000000-0000-4000-8000-0000000001f2',
      investmentId: POSITION_ID.summitCare,
      companyName: 'Summit Care Holdings',
      fairValue: '12100000.00',
      priorFairValue: '11000000.00',
      currency: 'EUR',
    });
    mockApi(routes({ [BOARD]: ok(valuationPageFixture([...valuationRows(), euros])) }));
    renderWithQuery(<ValuationsPage />);
    const table = await screen.findByRole('table', { name: 'Valuations' });
    const row = within(table).getByRole('link', { name: 'Summit Care Holdings' }).closest('tr')!;
    expect(within(row).getByText('EUR 12.1M')).toBeInTheDocument();
    expect(within(row).getByText('EUR 11.0M')).toBeInTheDocument();
    expect(row).not.toHaveTextContent('$');
  });

  it('offers operations its own commands live, names the roles the others need, and shows no batch bar', async () => {
    mockApi(routes());
    renderWithQuery(<ValuationsPage />);
    await screen.findByRole('table', { name: 'Valuations' });
    for (const name of [
      'Prepare, Cobalt Energy Group, Jun 30, 2025 v1',
      'Send back, Silverline Staffing Holdings, Jun 30, 2025 v1',
      'Reopen, Meridian Data Partners, Jun 30, 2025 v1',
    ]) {
      expect(button(name), name).toBeEnabled();
      expect(button(name), name).not.toHaveAttribute('title');
    }
    const approve = button('Deal team approve, Silverline Staffing Holdings, Jun 30, 2025 v1');
    expect(approve).toBeDisabled();
    expect(approve).toHaveAttribute('title', 'Needs deal team');
    const lock = button('Lock, Summit Services Co, Jun 30, 2025 v1');
    expect(lock).toBeDisabled();
    expect(lock).toHaveAttribute('title', 'Needs approver');
    expect(await screen.findByRole('button', { name: 'New valuation' })).toBeEnabled();
    expect(screen.queryByText(/This build reads only/)).not.toBeInTheDocument();
    expect(screen.getByRole('status')).toBeEmptyDOMElement();
    // The batch approvals belong to the deal team and approvers (docs/04 M10).
    expect(screen.queryByTestId('valuation-batch-bar')).not.toBeInTheDocument();
    expect(screen.queryByRole('checkbox')).not.toBeInTheDocument();
  });

  it('links each version to its screen and shows the Valuations tabs', async () => {
    mockApi(routes());
    renderWithQuery(<ValuationsPage />);
    const table = await screen.findByRole('table', { name: 'Valuations' });
    const meridian = within(table)
      .getByRole('link', { name: 'Meridian Data Partners' })
      .closest('tr')!;
    expect(within(meridian).getByRole('link', { name: 'Jun 30, 2025' })).toHaveAttribute(
      'href',
      `/valuations/${VAL_ID.locked}`,
    );
    const tabs = screen.getByRole('navigation', { name: 'Valuations' });
    expect(within(tabs).getByRole('link', { name: 'Board' })).toHaveAttribute(
      'href',
      '/valuations',
    );
    expect(within(tabs).getByRole('link', { name: 'Change requests' })).toHaveAttribute(
      'href',
      '/valuations/changes',
    );
  });

  it(
    'gives the deal team a checkbox per Ops prepared version and approves the selection in one batch',
    TIMEOUT,
    async () => {
      mockApi(
        routes({
          [ME]: ok(rolePrincipal(['deal_team'])),
          [BATCH]: ok({ results: [{ id: VAL_ID.prepared, ok: true, state: 'DealTeamApproved' }] }),
        }),
      );
      renderWithQuery(<ValuationsPage />);
      await screen.findByRole('table', { name: 'Valuations' });
      const bar = screen.getByTestId('valuation-batch-bar');
      expect(bar).toHaveTextContent('0 versions selected');
      const approve = within(bar).getByRole('button', { name: 'Approve selected' });
      expect(approve).toBeDisabled();
      expect(approve).toHaveAttribute('title', 'Select at least one Ops prepared version');
      expect(within(bar).queryByRole('button', { name: /Lock selected/ })).not.toBeInTheDocument();
      // Only the versions the deal team's command starts from carry a checkbox.
      expect(screen.getByTestId(`valuation-batch-select-${VAL_ID.prepared}`)).toBeInTheDocument();
      expect(
        screen.queryByTestId(`valuation-batch-select-${VAL_ID.approved}`),
      ).not.toBeInTheDocument();
      expect(
        screen.queryByTestId(`valuation-batch-select-${VAL_ID.draft}`),
      ).not.toBeInTheDocument();

      await userEvent.click(
        screen.getByRole('checkbox', {
          name: 'Select Silverline Staffing Holdings, Jun 30, 2025 v1',
        }),
      );
      expect(bar).toHaveTextContent('1 version selected');
      const run = within(bar).getByRole('button', { name: 'Approve selected (1)' });
      expect(run).toBeEnabled();
      await userEvent.click(run);
      const status = screen.getByRole('status');
      expect(
        await within(status).findByText('Deal team approve on 1 version: 1 done, 0 refused.'),
      ).toHaveClass('pb-notice-good');
      expect(sentPosts()).toEqual([
        [BATCH, { command: 'dealTeamApprove', ids: [VAL_ID.prepared] }],
      ]);
      const log = screen.getByRole('list', { name: 'Actions this session' });
      expect(
        within(log).getByText(
          'Silverline Staffing Holdings, Jun 30, 2025 v1 is now Deal team approved (audited)',
        ),
      ).toBeInTheDocument();
      expect(bar).toHaveTextContent('0 versions selected');
    },
  );

  it(
    'gives an approver a checkbox per Deal team approved version and reports each refusal of a batch lock',
    TIMEOUT,
    async () => {
      mockApi(
        routes({
          [ME]: ok(rolePrincipal(['approver'])),
          [BATCH]: ok({
            results: [
              {
                id: VAL_ID.approved,
                ok: false,
                problem: {
                  status: 422,
                  code: 'workflow-precondition',
                  detail: 'valuation: the preparer cannot approve their own valuation',
                },
              },
            ],
          }),
        }),
      );
      renderWithQuery(<ValuationsPage />);
      await screen.findByRole('table', { name: 'Valuations' });
      const bar = screen.getByTestId('valuation-batch-bar');
      expect(
        within(bar).queryByRole('button', { name: /Approve selected/ }),
      ).not.toBeInTheDocument();
      expect(
        screen.queryByTestId(`valuation-batch-select-${VAL_ID.prepared}`),
      ).not.toBeInTheDocument();
      await userEvent.click(
        screen.getByRole('checkbox', { name: 'Select Summit Services Co, Jun 30, 2025 v1' }),
      );
      await userEvent.click(within(bar).getByRole('button', { name: 'Lock selected (1)' }));
      const status = screen.getByRole('status');
      expect(await within(status).findByText('Lock on 1 version: 0 done, 1 refused.')).toHaveClass(
        'pb-notice-bad',
      );
      expect(
        within(screen.getByRole('list', { name: 'Actions this session' })).getByText(
          'Lock for Summit Services Co, Jun 30, 2025 v1: Blocked by a rule. The preparer cannot approve their own valuation',
        ),
      ).toBeInTheDocument();
      expect(sentPosts()).toEqual([[BATCH, { command: 'lock', ids: [VAL_ID.approved] }]]);
    },
  );

  it('filters by state, vehicle and search in the browser', { timeout: 15_000 }, async () => {
    mockApi(routes());
    renderWithQuery(<ValuationsPage />);
    const table = await screen.findByRole('table', { name: 'Valuations' });

    await pick('State', 'Ops prepared');
    expect(within(table).getAllByRole('row')).toHaveLength(2);
    expect(within(table).getByText('Silverline Staffing Holdings')).toBeInTheDocument();
    await pick('State', 'All states');

    await pick('Vehicle', 'Beach Credit Partners I');
    expect(within(table).getAllByRole('row')).toHaveLength(2);
    expect(within(table).getByText('Summit Services Co')).toBeInTheDocument();
    await pick('Vehicle', 'All vehicles');

    await userEvent.click(screen.getByRole('searchbox', { name: 'Search' }));
    await userEvent.paste('cobalt');
    await waitFor(() => expect(within(table).getAllByRole('row')).toHaveLength(2));
    expect(within(table).getByText('Cobalt Energy Group')).toBeInTheDocument();
    expect(searchNow()).toEqual({ q: 'cobalt' });
  });

  it(
    'switches period on the one unfiltered list the recorder knows',
    { timeout: 15_000 },
    async () => {
      mockApi(routes());
      renderWithQuery(<ValuationsPage />);
      await screen.findByRole('table', { name: 'Valuations' });
      await pick('Period', 'Mar 31, 2025');
      const prior = screen.getByRole('table', { name: 'Valuations' });
      expect(within(prior).getAllByRole('row')).toHaveLength(3);
      expect(within(prior).getByText('Summit Care Holdings')).toBeInTheDocument();
      expect(within(tile('In flight')).getByText('0')).toBeInTheDocument();
      expect(await within(tile('Missing marks')).findByText('4')).toBeInTheDocument();

      // Every filter is applied in the browser: the list is requested once, unfiltered, and the
      // page issues exactly the reads the preview recorder knows about, with the open
      // suggestions (never recorded: the preview answers them itself) for a role that reads them.
      const urls = sentRequests().map(([url]) => url);
      expect(urls.filter((u) => u.startsWith('/api/v1/valuations'))).toEqual([BOARD]);
      expect([...new Set(urls)].sort()).toEqual(
        [ME, VEHICLES, ACTIVE, SOLD, BOARD, SUGGESTIONS, SUGGESTIONS_PRIOR].sort(),
      );
    },
  );

  it('shows the mark suggested for a position with no version, for the same quarter only', async () => {
    const forQuarter = suggestionFixture({
      investmentId: POSITION_ID.summitCare,
      investmentNumber: 'INV-0015',
      companyName: 'Summit Care Holdings',
    });
    // An open suggestion for the same position and another quarter is never shown in its place.
    const earlier = reportSuggestionFixture({
      investmentId: POSITION_ID.summitCare,
      periodEnd: PRIOR_PERIOD,
    });
    mockApi(routes({ [SUGGESTIONS]: ok(suggestionPageFixture([forQuarter, earlier])) }));
    renderWithQuery(<ValuationsPage />);
    const card = await screen.findByTestId('missing-marks');
    const table = await within(card).findByRole('table', { name: 'Missing marks' });
    const link = await within(table).findByRole('link', {
      name: '$20.9M, suggested mark for Summit Care Holdings',
    });
    expect(link).toHaveAttribute('href', `/valuations/suggestions?id=${SUGGESTION_ID.statement}`);
    const row = link.closest('tr')!;
    expect(within(row).getByText('Capital account statement')).toBeInTheDocument();
    expect(within(row).queryByText('$7.8M')).not.toBeInTheDocument();
    expect(within(table).getByRole('columnheader', { name: 'Suggested' })).toBeInTheDocument();
    // The Suggestions tab is in the row for a role that reads them.
    expect(
      within(screen.getByRole('navigation', { name: 'Valuations' })).getByRole('link', {
        name: 'Suggestions',
      }),
    ).toHaveAttribute('href', '/valuations/suggestions');
  });

  it('says so for a suggestion that is not calculable, and shows the placeholder where there is none', async () => {
    const summitCare = {
      investmentId: POSITION_ID.summitCare,
      investmentNumber: 'INV-0015',
      companyName: 'Summit Care Holdings',
    };
    mockApi(
      routes({ [SUGGESTIONS]: ok(suggestionPageFixture([notCalculableFixture(summitCare)])) }),
    );
    const first = renderWithQuery(<ValuationsPage />);
    const table = await within(await screen.findByTestId('missing-marks')).findByRole('table', {
      name: 'Missing marks',
    });
    expect(
      await within(table).findByRole('link', {
        name: 'Not calculable, suggested mark for Summit Care Holdings',
      }),
    ).toBeInTheDocument();
    expect(within(table).queryByText('$0.0M')).not.toBeInTheDocument();
    first.unmount();
    vi.restoreAllMocks();

    mockApi(routes({ [SUGGESTIONS]: ok(suggestionPageFixture([])) }));
    renderWithQuery(<ValuationsPage />);
    const again = await within(await screen.findByTestId('missing-marks')).findByRole('table', {
      name: 'Missing marks',
    });
    await within(again).findByRole('columnheader', { name: 'Suggested' });
    const row = within(again).getByText('Summit Care Holdings').closest('tr')!;
    expect(within(row).getByText('-')).toHaveClass('pb-meta');
    expect(
      within(again).queryByRole('link', { name: /suggested mark for/ }),
    ).not.toBeInTheDocument();
  });

  it(
    'asks for the suggestions of the quarter shown, and of another when the period changes',
    TIMEOUT,
    async () => {
      const earlier = reportSuggestionFixture({
        investmentId: POSITION_ID.summit,
        investmentNumber: 'INV-0013',
        companyName: 'Summit Services Co',
        periodEnd: PRIOR_PERIOD,
      });
      mockApi(
        routes({
          [SUGGESTIONS]: ok(suggestionPageFixture([])),
          [SUGGESTIONS_PRIOR]: ok(suggestionPageFixture([earlier])),
        }),
      );
      renderWithQuery(<ValuationsPage />);
      const card = await screen.findByTestId('missing-marks');
      await within(card).findByRole('columnheader', { name: 'Suggested' });
      expect(
        within(card).queryByRole('link', { name: /suggested mark for/ }),
      ).not.toBeInTheDocument();
      await pick('Period', 'Mar 31, 2025');
      expect(
        await within(card).findByRole('link', {
          name: '$7.8M, suggested mark for Summit Services Co',
        }),
      ).toBeInTheDocument();
      expect(
        sentRequests()
          .map(([url]) => url)
          .filter((url) => url.includes('valuation-suggestions')),
      ).toEqual([SUGGESTIONS, SUGGESTIONS_PRIOR]);
    },
  );

  it('says the suggested marks are unavailable when their read fails, and lists the positions without them', async () => {
    mockApi(routes({ [SUGGESTIONS]: failing(501, '/api/v1/valuation-suggestions') }));
    renderWithQuery(<ValuationsPage />);
    const card = await screen.findByTestId('missing-marks');
    const table = await within(card).findByRole('table', { name: 'Missing marks' });
    expect(
      await within(card).findByTestId('missing-marks-suggested-unavailable'),
    ).toBeInTheDocument();
    expect(
      within(table).queryByRole('columnheader', { name: 'Suggested' }),
    ).not.toBeInTheDocument();
    expect(within(table).getByText('Summit Care Holdings')).toBeInTheDocument();
  });

  it('says when more open suggestions exist for the quarter than the page read holds', async () => {
    mockApi(
      routes({
        [SUGGESTIONS]: ok(suggestionPageFixture([], { nextCursor: 'more' })),
      }),
    );
    renderWithQuery(<ValuationsPage />);
    const card = await screen.findByTestId('missing-marks');
    expect(await within(card).findByTestId('missing-marks-suggested-truncated')).toHaveTextContent(
      'Showing the suggested marks of the first 200 open suggestions for this quarter; more exist.',
    );
  });

  it.each(['viewer', 'investor_relations', 'platform_admin'] as const)(
    'asks for no suggestion and shows no column or tab to a %s',
    async (role) => {
      mockApi(
        routes({
          [ME]: ok(rolePrincipal([role])),
          [SUGGESTIONS]: ok(suggestionPageFixture()),
        }),
      );
      renderWithQuery(<ValuationsPage />);
      const card = await screen.findByTestId('missing-marks');
      const table = await within(card).findByRole('table', { name: 'Missing marks' });
      expect(
        within(table).queryByRole('columnheader', { name: 'Suggested' }),
      ).not.toBeInTheDocument();
      expect(
        within(screen.getByRole('navigation', { name: 'Valuations' })).queryByRole('link', {
          name: 'Suggestions',
        }),
      ).not.toBeInTheDocument();
      expect(sentRequests().some(([url]) => url.includes('valuation-suggestions'))).toBe(false);
    },
  );

  it('lists the active positions with no mark and offers operations a start button', async () => {
    mockApi(routes());
    renderWithQuery(<ValuationsPage />);
    const card = await screen.findByTestId('missing-marks');
    const table = await within(card).findByRole('table', { name: 'Missing marks' });
    expect(within(table).getByRole('link', { name: 'Summit Care Holdings' })).toHaveAttribute(
      'href',
      `/portfolio/${POSITION_ID.summitCare}`,
    );
    expect(
      within(card).getByRole('button', { name: 'Start valuation, Summit Care Holdings' }),
    ).toBeEnabled();
    expect(
      within(screen.getByTestId('action-log')).getByText('No actions yet'),
    ).toBeInTheDocument();
  });

  it(
    'names a position with no investment date at a quarter before its first day on record, and what to give first',
    TIMEOUT,
    async () => {
      mockApi(routes({ [ACTIVE]: ok(investmentPageFixture([...activePositions(), undated])) }));
      renderWithQuery(<ValuationsPage />);
      const card = await screen.findByTestId('missing-marks');
      const words = 'No investment date on record. Give it first if the position was held then.';
      const start = { name: 'Start valuation, Trial Elm Software' };
      expect(await within(card).findByRole('button', start)).toBeEnabled();
      expect(within(card).queryByText(words)).not.toBeInTheDocument();

      await pick('Period', 'Mar 31, 2025');
      const row = within(card).getByRole('link', { name: 'Trial Elm Software' }).closest('tr')!;
      expect(within(row).getByText(words)).toBeInTheDocument();
      expect(within(card).queryByRole('button', start)).not.toBeInTheDocument();
      expect(tile('Missing marks')).toHaveTextContent('5');
    },
  );

  it('does not say that every position has a version while one waits for its investment date', async () => {
    mockApi(routes({ [ACTIVE]: ok(investmentPageFixture([undated])) }));
    renderWithQuery(<ValuationsPage />);
    await screen.findByTestId('missing-marks');
    await pick('Period', 'Mar 31, 2025');
    const start = button('New valuation');
    expect(start).toBeDisabled();
    expect(start).toHaveAccessibleDescription(
      'Each position under Missing marks needs its investment date first',
    );
  });

  it('offers no start button to a role that cannot create a version', async () => {
    mockApi(routes({ [ME]: ok(rolePrincipal(['deal_team'])) }));
    renderWithQuery(<ValuationsPage />);
    const card = await screen.findByTestId('missing-marks');
    await within(card).findByRole('table', { name: 'Missing marks' });
    expect(within(card).queryByRole('button', { name: /Start valuation/ })).not.toBeInTheDocument();
  });

  it('says when every active position has a mark', async () => {
    mockApi(
      routes({
        [ACTIVE]: ok(
          investmentPageFixture(activePositions().filter((p) => p.id !== POSITION_ID.summitCare)),
        ),
      }),
    );
    renderWithQuery(<ValuationsPage />);
    expect(await screen.findByTestId('missing-marks-none')).toHaveTextContent(
      'Every active position has at least one valuation version for Jun 30, 2025.',
    );
    expect(tile('Missing marks')).not.toHaveAttribute('data-tone');
  });

  it('does not guess missing marks from a partial page, and says only the first 200 are shown', async () => {
    mockApi(routes({ [BOARD]: ok(valuationPageFixture(undefined, 'next-page')) }));
    renderWithQuery(<ValuationsPage />);
    expect(await screen.findByTestId('valuations-truncated')).toHaveTextContent(
      'Showing the first 200 valuation versions; more exist.',
    );
    expect(await screen.findByText('Missing marks need the full lists')).toBeInTheDocument();
    expect(within(tile('Missing marks')).getByText('-')).toBeInTheDocument();
    expect(
      within(tile('Missing marks')).getByText('Not calculable: more rows than one page holds'),
    ).toBeInTheDocument();
    // Counts of the first page are not counts of the board, so the count tiles say so too.
    for (const label of ['Locked', 'In flight', 'Reopened']) {
      expect(within(tile(label)).getByText('-'), label).toBeInTheDocument();
      expect(
        within(tile(label)).getByText('Not calculable: more rows than one page holds'),
        label,
      ).toBeInTheDocument();
    }
  });

  describe('in a book with more versions than a page holds', () => {
    /** The first page ends before the quarters do: a few years of values, or many positions. */
    const JUNE = `${BOARD}&periodEnd=2025-06-30`;
    const MARCH = `${BOARD}&periodEnd=${PRIOR_PERIOD}`;
    const ofQuarter = (quarterEnd: string): ReturnType<typeof valuationRows> =>
      valuationRows().filter((r) => r.quarterEnd === quarterEnd);

    it('counts and lists the whole of the quarter shown', async () => {
      const [first, ...rest] = ofQuarter('2025-06-30');
      mockApi(
        routes({
          [BOARD]: ok(valuationPageFixture([first!], 'next-page')),
          [JUNE]: ok(valuationPageFixture([first!], 'rest')),
          [`${JUNE}&cursor=rest`]: ok(valuationPageFixture(rest)),
        }),
      );
      renderWithQuery(<ValuationsPage />);
      expect(await screen.findByText('6 of 6 versions for Jun 30, 2025')).toBeInTheDocument();
      expect(within(tile('Locked')).getByText('2')).toBeInTheDocument();
      expect(within(tile('In flight')).getByText('3')).toBeInTheDocument();
      expect(within(tile('Reopened')).getByText('1')).toBeInTheDocument();
      expect(await within(tile('Missing marks')).findByText('1')).toBeInTheDocument();
      expect(screen.queryByTestId('valuations-truncated')).not.toBeInTheDocument();
    });

    it('shows an older quarter its first page does not reach', async () => {
      mockApi(
        routes({
          [BOARD]: ok(valuationPageFixture(ofQuarter('2025-06-30'), 'next-page')),
          [JUNE]: ok(valuationPageFixture(ofQuarter('2025-06-30'))),
          [MARCH]: ok(valuationPageFixture(ofQuarter(PRIOR_PERIOD))),
        }),
      );
      renderWithQuery(<ValuationsPage />);
      await screen.findByText('6 of 6 versions for Jun 30, 2025');
      await pick('Period', 'Mar 31, 2025');
      expect(await screen.findByText('2 of 2 versions for Mar 31, 2025')).toBeInTheDocument();
      expect(within(tile('Locked')).getByText('2')).toBeInTheDocument();
      expect(screen.queryByText('No versions for this period')).not.toBeInTheDocument();
    });

    it('says that a quarter is being read, and not that it has no versions', async () => {
      mockApi(
        routes({
          [BOARD]: ok(valuationPageFixture(ofQuarter('2025-06-30'), 'next-page')),
          [JUNE]: ok(valuationPageFixture(ofQuarter('2025-06-30'))),
        }),
      );
      const answered = vi.mocked(globalThis.fetch).getMockImplementation()!;
      vi.mocked(globalThis.fetch).mockImplementation((input, init) =>
        (input as string).endsWith(MARCH) ? new Promise(() => undefined) : answered(input, init),
      );
      renderWithQuery(<ValuationsPage />);
      await screen.findByText('6 of 6 versions for Jun 30, 2025');
      await pick('Period', 'Mar 31, 2025');
      expect(await screen.findByText('Loading the versions of the quarter')).toBeInTheDocument();
      expect(within(tile('Locked')).getByText('Loading the quarter')).toBeInTheDocument();
      expect(screen.queryByText('No versions for this period')).not.toBeInTheDocument();
      expect(screen.queryByTestId('missing-marks-none')).not.toBeInTheDocument();
    });

    it('knows the last method of a position from the quarter before', async () => {
      const last = 'valuation_method.par_plus_accrued';
      mockApi(
        routes({
          [BOARD]: ok(
            valuationPageFixture(
              valuationRows().map((r) =>
                r.quarterEnd === PRIOR_PERIOD ? { ...r, method: last } : r,
              ),
              'next-page',
            ),
          ),
          [JUNE]: ok(valuationPageFixture(ofQuarter('2025-06-30'))),
          '/api/v1/taxonomy': ok(valuationMethodTaxonomyFixture()),
        }),
      );
      renderWithQuery(<ValuationsPage />);
      await userEvent.click(
        await screen.findByRole('button', { name: 'Start valuation, Summit Care Holdings' }),
      );
      expect(await screen.findByRole('combobox', { name: /Method/ })).toHaveTextContent(
        'Par plus accrued',
      );
    });
  });

  it('looks for missing marks among all active positions, however many pages they take', async () => {
    const positions = activePositions();
    mockApi(
      routes({
        [ACTIVE]: ok(investmentPageFixture(positions.slice(0, 2), 'more')),
        [`${ACTIVE}&cursor=more`]: ok(investmentPageFixture(positions.slice(2))),
      }),
    );
    renderWithQuery(<ValuationsPage />);
    expect(
      await within(await screen.findByTestId('missing-marks')).findByText('Summit Care Holdings'),
    ).toBeInTheDocument();
    expect(within(tile('Missing marks')).getByText('1')).toBeInTheDocument();
  });

  it('keeps the board when active positions are hidden from the role', async () => {
    mockApi(routes({ [ACTIVE]: failing(403, '/api/v1/investments') }));
    renderWithQuery(<ValuationsPage />);
    expect(
      await screen.findByText('Active positions: not visible to your role'),
    ).toBeInTheDocument();
    expect(screen.getByRole('table', { name: 'Valuations' })).toBeInTheDocument();
    expect(
      within(tile('Missing marks')).getByText('Active positions could not load'),
    ).toBeInTheDocument();
  });

  it('degrades to a not-available state while the endpoint answers 501', async () => {
    mockApi(routes({ [BOARD]: failing(501, '/api/v1/valuations') }));
    renderWithQuery(<ValuationsPage />);
    expect(await screen.findByText('The valuation board: not available yet')).toBeInTheDocument();
    expect(screen.getByTestId('valuation-gate')).toBeInTheDocument();
    expect(screen.queryByTestId('error-state')).not.toBeInTheDocument();
    expect(screen.queryByRole('table', { name: 'Valuations' })).not.toBeInTheDocument();
  });

  it('says who can see the board when the role may not', async () => {
    mockApi(routes({ [BOARD]: failing(403, '/api/v1/valuations') }));
    renderWithQuery(<ValuationsPage />);
    expect(
      await screen.findByText('The valuation board: not visible to your role'),
    ).toBeInTheDocument();
  });

  it('offers New valuation to operations only', async () => {
    mockApi(routes({ [ME]: ok(rolePrincipal(['deal_team'])) }));
    renderWithQuery(<ValuationsPage />);
    await screen.findByRole('table', { name: 'Valuations' });
    expect(screen.queryByRole('button', { name: 'New valuation' })).not.toBeInTheDocument();
  });

  it('opens the quarter that has ended before anything is on record for it, and starts a valuation there', async () => {
    registerTaxonomyLabels(valuationMethodTaxonomyFixture().domains.flatMap((d) => d.terms));
    mockApi(
      routes({
        [BOARD]: ok({ ...valuationPageFixture(), asOf: '2025-10-15' }),
        '/api/v1/taxonomy': ok(valuationMethodTaxonomyFixture()),
      }),
    );
    renderWithQuery(<ValuationsPage />);
    await screen.findByRole('table', { name: 'Valuations' });
    // The board opens on the quarter that has versions, and says that a later one has ended.
    const period = screen.getByRole('combobox', { name: 'Period' });
    expect(period).toHaveTextContent('Jun 30, 2025');
    const ended = screen.getByTestId('valuation-quarter-ended');
    expect(ended).toHaveTextContent(
      'The quarter ended Sep 30, 2025 has no valuation on record yet.',
    );
    await userEvent.click(within(ended).getByRole('button', { name: 'Open it' }));
    expect(period).toHaveTextContent('Sep 30, 2025');
    expect(screen.queryByTestId('valuation-quarter-ended')).toBeNull();
    expect(screen.getByText('No versions for this period')).toBeInTheDocument();

    await userEvent.click(await screen.findByRole('button', { name: 'New valuation' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByRole('textbox', { name: 'Period end' })).toHaveValue('Sep 30, 2025');
    await userEvent.click(within(dialog).getByRole('combobox', { name: /Method/ }));
    expect((await screen.findAllByRole('option')).map((o) => o.textContent)).toEqual([
      'Sponsor mark',
      'Market multiple',
      'Discounted cash flow',
      'Par plus accrued',
    ]);
  });

  it('opens on the latest quarter, not on the day a new deal was valued on after it', async () => {
    // One deal bought in August is on record at its cost on the day it was bought. The rest of
    // the book is marked for June: that is what the board has to say.
    const onItsDay = valuationRowFixture({
      id: '00000000-0000-4000-8000-0000000001f2',
      investmentId: POSITION_ID.summitCare,
      companyName: 'Summit Care Holdings',
      periodEnd: '2025-08-12',
      quarterEnd: '2025-08-12',
      priorFairValue: null,
      changePct: null,
      state: 'Locked',
    });
    mockApi(
      routes({
        [BOARD]: ok({
          ...valuationPageFixture([onItsDay, ...valuationRows()]),
          asOf: '2025-08-15',
          periods: ['2025-08-12', '2025-06-30', PRIOR_PERIOD],
        }),
      }),
    );
    renderWithQuery(<ValuationsPage />);
    await screen.findByRole('table', { name: 'Valuations' });
    const period = screen.getByRole('combobox', { name: 'Period' });
    expect(period).toHaveTextContent('Jun 30, 2025');
    expect(within(tile('Missing marks')).queryByText(/Aug 12, 2025/)).toBeNull();
    // That day can still be chosen.
    await pick('Period', 'Aug 12, 2025');
    expect(period).toHaveTextContent('Aug 12, 2025');
    expect(within(tile('Locked')).getByText('1')).toBeInTheDocument();
  });

  it('says nothing of the quarter that has ended to those who start no valuation', async () => {
    mockApi(
      routes({
        [ME]: ok(rolePrincipal(['deal_team'])),
        [BOARD]: ok({ ...valuationPageFixture(), asOf: '2025-10-15' }),
      }),
    );
    renderWithQuery(<ValuationsPage />);
    await screen.findByRole('table', { name: 'Valuations' });
    expect(screen.queryByTestId('valuation-quarter-ended')).toBeNull();
  });

  it('starts the first valuation of a book that has positions and none yet', async () => {
    mockApi(
      routes({
        [BOARD]: ok({ items: [], nextCursor: null, asOf: '2025-10-15', periods: [] }),
        '/api/v1/taxonomy': ok(valuationMethodTaxonomyFixture()),
      }),
    );
    renderWithQuery(<ValuationsPage />);
    await waitFor(() => expect(button('New valuation')).toBeEnabled());
    expect(screen.getByRole('combobox', { name: 'Period' })).toHaveTextContent('Sep 30, 2025');
    // Each position without a mark is named, with the way to start one.
    expect(tile('Missing marks')).toHaveTextContent(String(activePositions().length));
  });

  it('says under New valuation why it is not offered, and the button points to it', async () => {
    mockApi(
      routes({
        [ACTIVE]: ok(
          investmentPageFixture(activePositions().filter((p) => p.id !== POSITION_ID.summitCare)),
        ),
      }),
    );
    renderWithQuery(<ValuationsPage />);
    await screen.findByTestId('missing-marks-none');
    const start = screen.getByRole('button', { name: 'New valuation' });
    expect(start).toBeDisabled();
    expect(start).toHaveAccessibleDescription(
      'Every active position has a version for Jun 30, 2025',
    );
    expect(screen.getByText('Every active position has a version for Jun 30, 2025')).toBeVisible();
  });

  it('says that there is nothing to value yet when no position is held', async () => {
    mockApi(routes({ [ACTIVE]: ok(investmentPageFixture([])) }));
    renderWithQuery(<ValuationsPage />);
    const start = await screen.findByRole('button', { name: 'New valuation' });
    await waitFor(() =>
      expect(start).toHaveAccessibleDescription('No active position to value yet'),
    );
    expect(start).toBeDisabled();
  });

  it('never shows an em dash', async () => {
    mockApi(routes());
    const { container } = renderWithQuery(<ValuationsPage />);
    await screen.findByRole('table', { name: 'Valuations' });
    expect(container.textContent).not.toContain(String.fromCharCode(0x2014));
  });
});
