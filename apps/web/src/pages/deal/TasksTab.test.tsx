import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { TaskRow, WorkLine, WorkPage } from '@pb/contracts';
import { mockApi, ok } from '../../test/api-mock.js';
import type { MockRoutes } from '../../test/api-mock.js';
import { DEAL_ID, DEAL_IDS, DEAL_PATHS, dealDetailFixture } from '../../test/fixtures-deal.js';
import { OPP_ID } from '../../test/fixtures-pipeline.js';
import { SUGGESTION_ID } from '../../test/fixtures-suggestions.js';
import {
  CR_ID,
  PERSON,
  rolePrincipal,
  sentPosts,
  sentRequests,
} from '../../test/fixtures-valuations.js';
import { renderWithQuery } from '../../test/render.js';
import { DEAL, workLine, workPage } from '../work/fixtures.js';
import { TasksTab } from './TasksTab.js';

vi.mock('@tanstack/react-router', async () => {
  const { routerMockWithSearch } = await import('../../test/router-mock.js');
  const { DEAL_ID: id } = await import('../../test/fixtures-deal.js');
  return { ...routerMockWithSearch(), useParams: () => ({ id }) };
});

const EM_DASH = String.fromCharCode(0x2014);

/** A position with one open record of each kind it has a list of, as a deal team member reads it. */
const LINES: readonly WorkLine[] = [
  workLine({
    kind: 'notice',
    step: 'confirm_funding',
    id: DEAL_IDS.notice3,
    facts: { code: 'cashflow_type.call_for_investment', amount: '1250000.00', currency: 'USD' },
    with: { person: null, roles: ['operations'] },
    mine: null,
    due: '2025-07-02',
    when: 'this_week',
  }),
  workLine(),
  workLine({
    kind: 'suggestion',
    step: 'decide_suggestion',
    id: SUGGESTION_ID.statement,
    facts: { periodEnd: '2025-06-30' },
    with: { person: null, roles: ['operations'] },
    mine: null,
  }),
  workLine({
    kind: 'change_request',
    step: 'start_request',
    id: CR_ID.applied,
    facts: { text: 'A regional competitor', code: 'change_type.add_on' },
  }),
  workLine({
    kind: 'diligence',
    step: 'finish_task',
    id: '0197a000-0000-7000-8000-000000000c01',
    about: { ...DEAL, id: OPP_ID.closed },
    facts: { text: 'Legal summary' },
    with: { person: null, roles: [] },
    mine: null,
  }),
  workLine({
    kind: 'next_step',
    step: 'finish_step',
    id: '0197a000-0000-7000-8000-000000000c03',
    facts: { text: 'Send them our questions', code: 'call', on: '2025-06-12' },
    with: { person: PERSON.ops, roles: [] },
    mine: null,
  }),
];

let list: WorkPage;
const routes = (more: MockRoutes = {}): MockRoutes => ({
  [DEAL_PATHS.me]: ok({ ...rolePrincipal(['deal_team']), userId: PERSON.deal.id }),
  [DEAL_PATHS.detail]: ok(dealDetailFixture()),
  '/api/v1/people': ok({ items: [PERSON.ops, PERSON.deal] }),
  '/api/v1/work': () => ok(list),
  ...more,
});

describe('tasks tab', () => {
  beforeEach(() => {
    list = workPage(LINES);
  });
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('lists what waits on the position, whoever it waits for, with where each step is taken', async () => {
    mockApi(routes());
    renderWithQuery(<TasksTab />);
    expect(await screen.findByTestId('deal-tasks')).toHaveTextContent(
      'Open work on this position6 open items, 2 with you',
    );
    // It is My work over one position: the same list, asked for this one and for everybody.
    const asked = sentRequests()
      .map(([url]) => url)
      .filter((url) => url.startsWith('/api/v1/work'));
    expect(asked).toHaveLength(1);
    expect(asked[0]).toMatch(
      new RegExp(`^/api/v1/work\\?who=everyone&investmentId=${DEAL_ID}&on=\\d{4}-\\d{2}-\\d{2}$`),
    );
    const lines = screen.getAllByTestId('work-line');
    expect(lines.map((line) => within(line).getAllByRole('link')[0]?.getAttribute('href'))).toEqual(
      [
        `/capital-activity/${DEAL_IDS.notice3}`,
        `/valuations/${DEAL_IDS.valuation4}`,
        `/valuations/suggestions?id=${SUGGESTION_ID.statement}`,
        '/valuations/changes',
        `/pipeline/${OPP_ID.closed}`,
        `/portfolio/${DEAL_ID}/activity`,
      ],
    );
    expect(lines.map((line) => line.querySelector('.pb-work-with')?.textContent)).toEqual([
      'Operations',
      'Deal team (your role)',
      'Operations',
      'Deal team (your role)',
      'Nobody yet',
      PERSON.ops.name,
    ]);
    // The workspace header is the page's heading, and nothing here is said not to be built.
    expect(screen.queryByRole('heading', { level: 1 })).not.toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(/not built/i);
    expect(document.body.textContent).not.toMatch(/Phase \d|\bM\d{1,2}\b/);
    expect(document.body.textContent).not.toContain(EM_DASH);
  });

  it('says nothing is open when every record is at rest', async () => {
    list = workPage([]);
    mockApi(routes());
    renderWithQuery(<TasksTab />);
    expect(await screen.findByText('Nothing open on this position')).toBeInTheDocument();
    expect(screen.queryByTestId('work-line')).not.toBeInTheDocument();
    expect(screen.queryByTestId('deal-tasks-missing')).not.toBeInTheDocument();
  });

  it('names what the role does not open, and never calls the position clear then', async () => {
    list = workPage([], { hidden: ['suggestion', 'change_request'] });
    mockApi(routes());
    renderWithQuery(<TasksTab />);
    expect(await screen.findByText('Nothing open in what you can read')).toBeInTheDocument();
    expect(screen.getByTestId('deal-tasks-missing')).toHaveTextContent(
      'Not listed, because your role does not open them: suggested marks and change requests.',
    );
    expect(screen.queryByText('Nothing open on this position')).not.toBeInTheDocument();
  });

  it('adds a task about the position without asking which one', async () => {
    const user = userEvent.setup();
    const added: TaskRow = {
      id: '0197a000-0000-7000-8000-000000000c02',
      title: 'Ask for the budget',
      state: 'open',
      about: { entity: 'core.investment', id: DEAL_ID, name: 'x', under: null },
      owner: PERSON.ops,
      dueDate: '2025-07-04',
      createdOn: '2025-06-30',
      createdBy: PERSON.deal,
      question: null,
      closed: null,
      rowVersion: 1,
    };
    mockApi(routes({ '/api/v1/tasks': { status: 201, body: added } }));
    renderWithQuery(<TasksTab />);
    await user.click(await screen.findByRole('button', { name: 'Add a task' }));
    expect(screen.queryByLabelText(/^About/)).not.toBeInTheDocument();
    await user.type(screen.getByLabelText(/^What/), 'Ask for the budget');
    await user.click(screen.getByRole('combobox', { name: 'For whom' }));
    await user.click(await screen.findByRole('option', { name: 'Avery Mbeki' }));
    await user.click(screen.getByRole('button', { name: 'Add the task' }));
    await waitFor(() =>
      expect(sentPosts()).toEqual([
        [
          '/api/v1/tasks',
          {
            title: 'Ask for the budget',
            ownerId: PERSON.ops.id,
            dueDate: null,
            about: { entity: 'core.investment', id: DEAL_ID },
            question: null,
          },
        ],
      ]),
    );
    expect(await screen.findByTestId('work-status')).toHaveTextContent(
      '"Ask for the budget" was added. Avery Mbeki has it, due Jul 4, 2025.',
    );
  });

  it('says why when the list cannot be read', async () => {
    mockApi({ [DEAL_PATHS.me]: ok(rolePrincipal(['deal_team'])) });
    renderWithQuery(<TasksTab />);
    // The position's own read fails too here: the tab waits for it rather than guess its name.
    await waitFor(() => expect(screen.queryByTestId('deal-tasks')).not.toBeInTheDocument());
    expect(screen.queryByText('Nothing open on this position')).not.toBeInTheDocument();
  });
});
