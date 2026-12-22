import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, screen, within } from '@testing-library/react';
import { failing, mockApi as mockRoutes, ok } from '../../test/api-mock.js';
import type { MockRoutes } from '../../test/api-mock.js';
import { capitalNoticePageFixture, noticeFixture, principalFixture } from '../../test/fixtures.js';
import {
  DEAL_ID,
  DEAL_IDS,
  DEAL_PATHS,
  dealDetailFixture,
  valuationPageFixture,
  valuationRowFixture,
} from '../../test/fixtures-deal.js';
import {
  diligenceTaskFixture,
  OPP_ID,
  opportunityDetailFixture,
  PIPE_ID,
  PIPE_PATHS,
} from '../../test/fixtures-pipeline.js';
import {
  suggestionFixture,
  SUGGESTION_ID,
  suggestionPageFixture,
} from '../../test/fixtures-suggestions.js';
import {
  changeRequestPageFixture,
  changeRequestRowFixture,
  CR_ID,
} from '../../test/fixtures-valuations.js';
import { COLLEAGUE, standInNotes, stepFixture, theirNote } from '../../test/notes-api.js';
import type { NotesApi } from '../../test/notes-api.js';
import { renderWithQuery } from '../../test/render.js';
import { TasksTab } from './TasksTab.js';

vi.mock('@tanstack/react-router', async () => {
  const { routerMockWithSearch } = await import('../../test/router-mock.js');
  const { DEAL_ID: id } = await import('../../test/fixtures-deal.js');
  return { ...routerMockWithSearch(), useParams: () => ({ id }) };
});

const EM_DASH = String.fromCharCode(0x2014);
const REQUESTS = `/api/v1/change-requests?limit=200&investmentId=${DEAL_ID}`;
const SUGGESTIONS = `/api/v1/valuation-suggestions?investmentId=${DEAL_ID}&limit=200`;

/** The page's routes, and nothing written down unless a test says so. */
function mockApi(routes: MockRoutes, notes: NotesApi = standInNotes()): NotesApi {
  mockRoutes(routes, notes.answer);
  return notes;
}

/** A deal team member on a position with one open record of each kind and one at rest. */
function openWorld(): MockRoutes {
  return {
    [DEAL_PATHS.me]: ok(principalFixture()),
    [DEAL_PATHS.detail]: ok(dealDetailFixture({ opportunityId: OPP_ID.closed })),
    [DEAL_PATHS.valuations]: ok(
      valuationPageFixture([
        valuationRowFixture(),
        valuationRowFixture({
          id: DEAL_IDS.valuation4,
          periodEnd: '2025-06-30',
          state: 'OpsPrepared',
        }),
      ]),
    ),
    [DEAL_PATHS.notices]: ok(
      capitalNoticePageFixture([
        noticeFixture({ id: DEAL_IDS.notice2, state: 'Reconciled', daysToDue: -335 }),
        noticeFixture({
          id: DEAL_IDS.notice3,
          state: 'TicketApproved',
          dueDate: '2025-07-02',
          amount: '1250000.00',
          daysToDue: 2,
        }),
      ]),
    ),
    [SUGGESTIONS]: ok(suggestionPageFixture([suggestionFixture({ investmentId: DEAL_ID })])),
    [REQUESTS]: ok(
      changeRequestPageFixture([
        changeRequestRowFixture({ investmentId: DEAL_ID }),
        changeRequestRowFixture({ id: CR_ID.applied, investmentId: DEAL_ID, state: 'Applied' }),
      ]),
    ),
    [PIPE_PATHS.opportunity(OPP_ID.closed)]: ok(
      opportunityDetailFixture({
        id: OPP_ID.closed,
        diligenceTasks: [
          diligenceTaskFixture(),
          diligenceTaskFixture({
            id: PIPE_ID.taskLegal,
            title: 'Legal summary',
            owner: null,
            dueDate: null,
            status: 'open',
          }),
        ],
      }),
    ),
  };
}

describe('tasks tab', () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it("lists the position's open records with who the next step is with, the reader's first", async () => {
    mockApi(openWorld());
    renderWithQuery(<TasksTab />);
    const table = await screen.findByRole('table', { name: 'Open work on this position' });
    const rows = within(table).getAllByRole('row').slice(1);
    expect(
      rows.map((r) =>
        within(r)
          .getAllByRole('cell')
          .map((c) => c.textContent),
      ),
    ).toEqual([
      [
        'Valuation for Jun 30, 2025, version 1',
        'Valuation',
        '-',
        'Ops prepared',
        'Deal team (your role)',
      ],
      [
        'Add on acquisition: Add-on acquisition of a regional competitor closed',
        'Change request',
        '-',
        'Submitted',
        'Deal team (your role)',
      ],
      [
        'Capital call of $1.3M',
        'Capital notice',
        'Jul 2, 2025Due in 2 days',
        'Ticket approved',
        'Operations',
      ],
      ['Suggested mark for Jun 30, 2025', 'Suggested mark', '-', 'Open', 'Operations'],
      ['Legal summary', 'Diligence task', '-', 'Open', '-'],
    ]);
    expect(screen.getByTestId('deal-tasks')).toHaveTextContent('5 open items, 2 with you');
    // Each row opens where its step is taken.
    const hrefs = rows.map((r) => within(r).getByRole('link').getAttribute('href'));
    expect(hrefs).toEqual([
      `/valuations/${DEAL_IDS.valuation4}`,
      '/valuations/changes',
      `/capital-activity/${DEAL_IDS.notice3}`,
      `/valuations/suggestions?id=${SUGGESTION_ID.statement}`,
      `/pipeline/${OPP_ID.closed}`,
    ]);
    // The workspace header is the page's heading, and the tab no longer says it is not built.
    expect(screen.queryByRole('heading', { level: 1 })).not.toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(/not built/i);
    expect(document.body.textContent).not.toMatch(/Phase \d|\bM\d{1,2}\b/);
    expect(document.body.textContent).not.toContain(EM_DASH);
  });

  it('lists the next step of a note, and opens it where it is finished', async () => {
    mockApi(
      openWorld(),
      standInNotes([
        theirNote(1, {
          nextStep: stepFixture(1, { title: 'Ask for the deck', owner: COLLEAGUE }),
        }),
      ]),
    );
    renderWithQuery(<TasksTab />);
    const table = await screen.findByRole('table', { name: 'Open work on this position' });
    const row = within(table).getByRole('row', { name: /Ask for the deck/ });
    expect(
      within(row)
        .getAllByRole('cell')
        .map((c) => c.textContent),
    ).toEqual([
      'Ask for the deck',
      'Next step',
      'Aug 27, 2025Due in 7 days',
      'Open',
      'Dana Whitlock',
    ]);
    expect(within(row).getByRole('link')).toHaveAttribute('href', `/portfolio/${DEAL_ID}/activity`);
  });

  it('says nothing is open when every record is at rest, and asks for no opportunity the position lacks', async () => {
    mockApi({
      [DEAL_PATHS.me]: ok(principalFixture()),
      [DEAL_PATHS.detail]: ok(dealDetailFixture()),
      [DEAL_PATHS.valuations]: ok(valuationPageFixture([valuationRowFixture()])),
      [DEAL_PATHS.notices]: ok(
        capitalNoticePageFixture([noticeFixture({ state: 'Reconciled', daysToDue: -335 })]),
      ),
      [SUGGESTIONS]: ok(suggestionPageFixture([])),
      [REQUESTS]: ok(changeRequestPageFixture([])),
    });
    renderWithQuery(<TasksTab />);
    expect(await screen.findByText('Nothing open on this position')).toBeInTheDocument();
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
    expect(screen.queryByTestId('deal-tasks-missing')).not.toBeInTheDocument();
    const asked = vi
      .mocked(globalThis.fetch)
      .mock.calls.map(([input]) =>
        typeof input === 'string' ? input : input instanceof URL ? input.href : input.url,
      );
    expect(asked).toContain(DEAL_PATHS.valuations);
    expect(asked.some((path) => path.includes('/opportunities/'))).toBe(false);
  });

  it('lists what it can read and names a list the role may not, never as nothing open', async () => {
    mockApi({
      ...openWorld(),
      [REQUESTS]: failing(403, '/api/v1/change-requests'),
      [PIPE_PATHS.opportunity(OPP_ID.closed)]: failing(404, '/api/v1/opportunities'),
    });
    renderWithQuery(<TasksTab />);
    const table = await screen.findByRole('table', { name: 'Open work on this position' });
    expect(within(table).getAllByRole('row').slice(1)).toHaveLength(3);
    expect(await screen.findByTestId('deal-tasks-missing')).toHaveTextContent(
      'Not listed here: change requests and diligence tasks, which are not visible to you.',
    );
    expect(screen.queryByTestId('error-state')).not.toBeInTheDocument();
  });

  it('asks for no suggested marks for a role that does not read them, and does not name them', async () => {
    mockApi({
      [DEAL_PATHS.me]: ok({ ...principalFixture(), roles: ['investor_relations'] }),
      [DEAL_PATHS.detail]: ok(dealDetailFixture()),
      [DEAL_PATHS.valuations]: ok(valuationPageFixture([valuationRowFixture()])),
      [DEAL_PATHS.notices]: ok(capitalNoticePageFixture([])),
      [REQUESTS]: failing(403, '/api/v1/change-requests'),
    });
    renderWithQuery(<TasksTab />);
    expect(await screen.findByTestId('deal-tasks-missing')).toHaveTextContent(
      'Not listed here: change requests, which are not visible to you.',
    );
    expect(document.body.textContent).not.toMatch(/suggested marks/i);
    const asked = vi
      .mocked(globalThis.fetch)
      .mock.calls.map(([input]) =>
        typeof input === 'string' ? input : input instanceof URL ? input.href : input.url,
      );
    expect(asked.some((path) => path.includes('valuation-suggestions'))).toBe(false);
  });

  it('does not call a position clear when a list could not be read', async () => {
    mockApi({
      [DEAL_PATHS.me]: ok(principalFixture()),
      [DEAL_PATHS.detail]: ok(dealDetailFixture()),
      [DEAL_PATHS.valuations]: ok(valuationPageFixture([valuationRowFixture()])),
      [DEAL_PATHS.notices]: failing(403, '/api/v1/capital-notices'),
      [SUGGESTIONS]: ok(suggestionPageFixture([])),
      [REQUESTS]: ok(changeRequestPageFixture([])),
    });
    renderWithQuery(<TasksTab />);
    expect(await screen.findByText('Nothing open in the lists you can read')).toBeInTheDocument();
    expect(screen.getByTestId('deal-tasks-missing')).toHaveTextContent(
      'Not listed here: capital notices, which are not visible to you.',
    );
    expect(screen.queryByText('Nothing open on this position')).not.toBeInTheDocument();
  });
});
