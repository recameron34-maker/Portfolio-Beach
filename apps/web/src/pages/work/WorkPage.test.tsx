import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { Principal, TaskRow, WorkLine, WorkPage as Page } from '@pb/contracts';
import { failing, mockApi, ok } from '../../test/api-mock.js';
import type { MockRoutes } from '../../test/api-mock.js';
import { libraryFixture, VID } from '../../test/fixtures-disclosures.js';
import { registerFixture, SID } from '../../test/fixtures-statistics.js';
import {
  PERSON,
  refusalFixture,
  rolePrincipal,
  sentPosts,
  sentRequests,
  valuationDetailFixture,
} from '../../test/fixtures-valuations.js';
import { renderWithQuery } from '../../test/render.js';
import { navigate } from '../../test/router-mock.js';
import { CLIENT, DEAL, MANAGER, POSITION, TODAY, workLine, workPage } from './fixtures.js';
import { WorkPage } from './WorkPage.js';

const env = vi.hoisted(() => ({ previewMode: false, privateMode: false }));
vi.mock('../../app/env.js', () => env);
const search = vi.hoisted(() => ({ now: {} }));
vi.mock('@tanstack/react-router', async () => {
  const { routerMockWithSearch } = await import('../../test/router-mock.js');
  return { ...routerMockWithSearch(), useSearch: () => search.now };
});

const EM_DASH = String.fromCharCode(0x2014);
const VALUE = '0197a000-0000-7000-8000-000000000a01';
const TASK = '0197a000-0000-7000-8000-000000000a02';

/** One line of most kinds, as the list of a person with the approver's and the deal team's roles. */
const LINES: readonly WorkLine[] = [
  workLine({
    kind: 'notice',
    step: 'review_notice',
    id: '0197a000-0000-7000-8000-000000000a03',
    facts: {
      code: 'cashflow_type.call_for_investment',
      amount: '2500000.00',
      currency: 'USD',
      payment: 'none',
    },
    with: { person: null, roles: ['operations'] },
    mine: null,
    since: '2025-06-10',
    due: '2025-06-28',
    when: 'overdue',
  }),
  workLine({ id: VALUE, due: '2025-07-03', when: 'this_week' }),
  workLine({
    kind: 'late_documents',
    step: 'ask_manager',
    id: MANAGER.id,
    about: MANAGER,
    facts: { count: 3 },
    since: null,
    due: '2025-08-14',
    when: 'later',
  }),
  workLine({
    kind: 'question',
    step: 'answer_client',
    id: TASK,
    about: CLIENT,
    facts: { text: 'What do we hold in software?', by: 'Alex Sample', on: '2025-06-20' },
    with: { person: PERSON.deal, roles: [] },
    mine: 'owner',
    since: '2025-06-20',
  }),
];

const task = (row: Partial<TaskRow> = {}): TaskRow => ({
  id: TASK,
  title: 'What do we hold in software?',
  state: 'open',
  about: CLIENT,
  owner: PERSON.deal,
  dueDate: null,
  createdOn: '2025-06-20',
  createdBy: PERSON.ops,
  question: { askedBy: 'Alex Sample', askedOn: '2025-06-20' },
  closed: null,
  rowVersion: 1,
  ...row,
});

/** The list as it stands: what a test does to a line takes it off. */
let list: Page;
const withLines = (lines: readonly WorkLine[], page: Partial<Page> = {}): void => {
  list = workPage(lines, page);
};
const routes = (
  more: MockRoutes = {},
  roles: Principal['roles'] = ['deal_team', 'approver'],
): MockRoutes => ({
  '/api/v1/auth/me': ok({ ...rolePrincipal(roles), userId: PERSON.deal.id }),
  '/api/v1/people': ok({ items: [PERSON.ops, PERSON.deal] }),
  '/api/v1/work': () => ok(list),
  ...more,
});

/** The lines of a group, each as what it says from left to right. */
const saidIn = (group: string): string[] =>
  within(screen.getByRole('list', { name: group }))
    .getAllByTestId('work-line')
    .map((line) => line.textContent ?? '');

beforeEach(() => {
  env.privateMode = false;
  search.now = {};
  navigate.mockClear();
  withLines(LINES);
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('My work', () => {
  it('says what waits, for whom, since when and by when, in groups by the day it is due', async () => {
    mockApi(routes());
    renderWithQuery(<WorkPage />);
    expect(await screen.findByRole('heading', { level: 1, name: 'My work' })).toBeInTheDocument();
    expect(
      await screen.findByText(/As of Jun 30, 2025\. 4 items wait for you, 1 overdue\./),
    ).toBeInTheDocument();
    expect(saidIn('Overdue')).toEqual([
      'Capital noticeCall for investment of $2.5MTrial Cedar Holdings, Sample Beach Co-Invest I. No payment on record' +
        'Overdue by 2 daysJun 28, 2025, since Jun 10, 2025OperationsOpen',
    ]);
    expect(saidIn('This week')).toEqual([
      'ValuationValuation for Jun 30, 2025, version 1Trial Cedar Holdings, Sample Beach Co-Invest I. Fair value $31.5M' +
        'Due in 3 daysJul 3, 2025, since Jun 20, 2025Deal team (your role)Approve',
    ]);
    expect(saidIn('Later')).toEqual([
      'Late documents3 late documents to ask forExample Growth Partners. Not asked for yet' +
        'Due in 45 daysAug 14, 2025Deal team (your role)Write a reminder',
    ]);
    expect(saidIn('No date')).toEqual([
      'Client questionWhat do we hold in software?Example Pension Trust. Asked by Alex Sample on Jun 20, 2025' +
        'Since Jun 20, 2025Blake Okafor (you)Answer',
    ]);
    // Each line opens the page its step is taken on; a manager's late papers, the reminder to it.
    expect(screen.getByRole('link', { name: '3 late documents to ask for' })).toHaveAttribute(
      'href',
      `/documents/expected?manager=${MANAGER.id}`,
    );
    expect(screen.getByRole('link', { name: 'What do we hold in software?' })).toHaveAttribute(
      'href',
      `/reporting/clients/${CLIENT.id}`,
    );
    expect(
      screen.getByRole('link', {
        name: `Open: Call for investment of $2.5M, ${POSITION.name}`,
      }),
    ).toBeInTheDocument();
    expect(document.body.textContent).not.toContain(EM_DASH);
  });

  it('says since when only where that adds something to the day it is due', async () => {
    const of = (id: string, line: Partial<WorkLine>): WorkLine =>
      workLine({ ...line, id: `0197a000-0000-7000-8000-0000000000${id}` });
    withLines([
      // A paper is late from the day it was due, so that day is said once.
      of('a1', { due: '2025-06-28', since: '2025-06-28', when: 'overdue' }),
      of('a2', { due: '2025-06-28', since: '2025-06-29', when: 'overdue' }),
      // A record written on a later day than the list is read on waits since no day of it.
      of('a3', { due: null, since: '2025-07-01', when: 'no_date' }),
      of('a4', { due: null, since: '2025-06-30', when: 'no_date' }),
    ]);
    mockApi(routes());
    renderWithQuery(<WorkPage />);
    await screen.findByRole('list', { name: 'Overdue' });
    expect(
      [...document.querySelectorAll('.pb-work-due')].map(({ textContent }) => textContent),
    ).toEqual([
      'Overdue by 2 daysJun 28, 2025',
      'Overdue by 2 daysJun 28, 2025',
      '',
      'Since Jun 30, 2025',
    ]);
  });

  it('is asked for by the reader’s own day', async () => {
    mockApi(routes());
    renderWithQuery(<WorkPage />);
    await screen.findByRole('list', { name: 'Overdue' });
    const asked = sentRequests().map(([url]) => url);
    expect(asked.some((url) => /^\/api\/v1\/work\?who=mine&on=\d{4}-\d{2}-\d{2}$/.test(url))).toBe(
      true,
    );
  });

  it('approves a value from the list, after a look at what it is', async () => {
    const user = userEvent.setup();
    const detail = valuationDetailFixture({
      id: VALUE,
      periodEnd: TODAY,
      state: 'OpsPrepared',
      fairValue: '31500000.00',
      priorFairValue: '30000000.00',
      changePct: '0.05',
      preparedBy: PERSON.ops.name,
      dealTeamApprovedBy: null,
    });
    mockApi(
      routes({
        [`/api/v1/valuations/${VALUE}`]: ok(detail),
        [`/api/v1/valuations/${VALUE}/commands`]: () => {
          withLines(LINES.filter(({ id }) => id !== VALUE));
          return ok({ ...detail, state: 'DealTeamApproved' });
        },
      }),
    );
    renderWithQuery(<WorkPage />);
    await user.click(await screen.findByRole('button', { name: /^Approve: Valuation for/ }));
    const look = await screen.findByTestId('work-look');
    const facts = await within(look).findByRole('table');
    expect(facts).toHaveTextContent('$31.5M');
    expect(facts).toHaveTextContent('$30.0M');
    expect(facts).toHaveTextContent('Avery Mbeki');
    await user.click(within(look).getByRole('button', { name: /^Deal team approve/ }));
    await waitFor(() => expect(screen.queryByTestId('work-look')).not.toBeInTheDocument());
    expect(sentPosts()).toEqual([
      [`/api/v1/valuations/${VALUE}/commands`, { command: 'dealTeamApprove' }],
    ]);
    // The line goes with its step, the list says what is left, and the step is said.
    await waitFor(() =>
      expect(screen.queryByRole('list', { name: 'This week' })).not.toBeInTheDocument(),
    );
    expect(screen.getByText(/3 items wait for you, 1 overdue\./)).toBeInTheDocument();
    expect(screen.getByTestId('work-status')).toHaveTextContent('is now Deal team approved');
  });

  it('says the currency of a value where its position is kept in another one', async () => {
    const user = userEvent.setup();
    const detail = valuationDetailFixture({
      id: VALUE,
      periodEnd: TODAY,
      state: 'OpsPrepared',
      fairValue: '31500000.00',
      priorFairValue: '30000000.00',
      currency: 'EUR',
    });
    mockApi(routes({ [`/api/v1/valuations/${VALUE}`]: ok(detail) }));
    renderWithQuery(<WorkPage />);
    await user.click(await screen.findByRole('button', { name: /^Approve: Valuation for/ }));
    const facts = await within(await screen.findByTestId('work-look')).findByRole('table');
    expect(facts).toHaveTextContent('EUR 31.5M');
    expect(facts).toHaveTextContent('EUR 30.0M');
    expect(facts).not.toHaveTextContent('$');
  });

  it('sends a value back from the list with the reason it is asked for', async () => {
    const user = userEvent.setup();
    const detail = valuationDetailFixture({ id: VALUE, periodEnd: TODAY, state: 'OpsPrepared' });
    mockApi(
      routes({
        [`/api/v1/valuations/${VALUE}`]: ok(detail),
        [`/api/v1/valuations/${VALUE}/commands`]: ok({ ...detail, state: 'Draft' }),
      }),
    );
    renderWithQuery(<WorkPage />);
    await user.click(await screen.findByRole('button', { name: /^Approve: Valuation for/ }));
    const look = await screen.findByTestId('work-look');
    await user.click(await within(look).findByRole('button', { name: /^Send back/ }));
    const dialog = await screen.findByRole('dialog');
    await user.type(within(dialog).getByRole('textbox'), 'The multiple is last quarter’s.');
    await user.click(within(dialog).getByRole('button', { name: 'Send back' }));
    await waitFor(() =>
      expect(sentPosts()).toEqual([
        [
          `/api/v1/valuations/${VALUE}/commands`,
          { command: 'sendBack', reason: 'The multiple is last quarter’s.' },
        ],
      ]),
    );
  });

  it('shows a value somebody else has to approve without the step', async () => {
    withLines(
      [
        workLine({
          id: VALUE,
          with: { person: null, roles: ['deal_team'] },
          mine: null,
          barred: true,
        }),
      ],
      { counts: { mine: 0, everyone: 1, secondPerson: 1, nobody: 0 } },
    );
    mockApi(routes());
    renderWithQuery(<WorkPage />);
    const line = await screen.findByTestId('work-line');
    expect(line).toHaveTextContent('A second person, because you worked on it');
    expect(within(line).queryByRole('button')).not.toBeInTheDocument();
    expect(screen.getByTestId('work-second')).toHaveTextContent(
      '1 item you worked on waits for a second person.',
    );
    expect(screen.getByTestId('work-second')).not.toHaveTextContent('Take a second look');
  });

  it('points the owner of a private portal to their second seat', async () => {
    env.privateMode = true;
    withLines([], { counts: { mine: 0, everyone: 2, secondPerson: 2, nobody: 0 } });
    mockApi(routes({}, ['operations', 'deal_team', 'approver', 'platform_admin']));
    renderWithQuery(<WorkPage />);
    expect(await screen.findByTestId('work-second')).toHaveTextContent(
      '2 items you worked on wait for a second person. Ask a colleague, or choose "Take a second look" to approve them yourself.',
    );
  });

  it('answers a client’s question with what was said, for whoever asks later', async () => {
    const user = userEvent.setup();
    mockApi(
      routes({
        [`/api/v1/tasks/${TASK}/commands`]: () => {
          withLines(LINES.filter(({ id }) => id !== TASK));
          return ok(task({ state: 'done' }));
        },
      }),
    );
    renderWithQuery(<WorkPage />);
    await user.click(await screen.findByRole('button', { name: /^Answer: What do we hold/ }));
    const look = screen.getByTestId('work-look');
    await user.type(within(look).getByLabelText(/What was answered/), 'Four companies, by call.');
    await user.click(within(look).getByRole('button', { name: 'Mark as done' }));
    await waitFor(() =>
      expect(screen.queryByRole('list', { name: 'No date' })).not.toBeInTheDocument(),
    );
    expect(sentPosts()).toEqual([
      [`/api/v1/tasks/${TASK}/commands`, { command: 'done', note: 'Four companies, by call.' }],
    ]);
    // The version the person was shown goes with it, and the keyboard stays in the list.
    const sent = vi
      .mocked(globalThis.fetch)
      .mock.calls.find(([, init]) => init?.method === 'POST')?.[1];
    expect(new Headers(sent?.headers).get('if-match')).toBe('"3"');
    expect(document.activeElement).not.toBe(document.body);
  });

  it('says so when somebody changed a task first, and leaves it where it is', async () => {
    const user = userEvent.setup();
    mockApi(
      routes({
        [`/api/v1/tasks/${TASK}/commands`]: {
          status: 412,
          body: { ...refusalFixture(409, 'Changed'), status: 412 },
        },
      }),
    );
    renderWithQuery(<WorkPage />);
    await user.click(await screen.findByRole('button', { name: /^Answer: What do we hold/ }));
    await user.click(screen.getByRole('button', { name: 'Mark as done' }));
    expect(await screen.findByTestId('work-status')).toHaveTextContent(
      'Mark as done: Someone changed this task first, so nothing was done.',
    );
    expect(screen.getByRole('list', { name: 'No date' })).toBeInTheDocument();
  });

  it('gives a task to somebody else, and another day, from the list', async () => {
    const user = userEvent.setup();
    mockApi(routes({ [`/api/v1/tasks/${TASK}/commands`]: ok(task({ owner: PERSON.ops })) }));
    renderWithQuery(<WorkPage />);
    await user.click(await screen.findByRole('button', { name: /^Answer: What do we hold/ }));
    await user.click(screen.getByRole('button', { name: 'Change' }));
    const form = screen.getByTestId('work-look');
    expect(within(form).getByLabelText(/^What/)).toHaveValue('What do we hold in software?');
    // What a task is about and who asked are what it is: neither changes.
    expect(within(form).queryByLabelText(/^About/)).not.toBeInTheDocument();
    await user.click(await within(form).findByRole('combobox', { name: 'For whom' }));
    await user.click(await screen.findByRole('option', { name: 'Avery Mbeki' }));
    await user.type(within(form).getByLabelText('Due'), '2025-07-10');
    await user.click(within(form).getByRole('button', { name: 'Save the change' }));
    await waitFor(() =>
      expect(sentPosts()).toEqual([
        [
          `/api/v1/tasks/${TASK}/commands`,
          {
            command: 'change',
            title: 'What do we hold in software?',
            ownerId: PERSON.ops.id,
            dueDate: '2025-07-10',
          },
        ],
      ]),
    );
  });

  it('names whoever has a task when they cannot open it any more, and lets somebody else have it', async () => {
    const user = userEvent.setup();
    const gone = { id: '0197a000-0000-7000-8000-000000000a09', name: 'Casey Sample', gone: true };
    withLines([
      workLine({
        kind: 'task',
        step: 'finish_task',
        id: TASK,
        facts: { text: 'Read the lease' },
        with: { person: gone, roles: [] },
        mine: null,
      }),
    ]);
    mockApi(routes({ [`/api/v1/tasks/${TASK}/commands`]: ok(task({ owner: PERSON.ops })) }));
    renderWithQuery(<WorkPage />);
    expect(await screen.findByTestId('work-line')).toHaveTextContent(
      'Casey Sample, who cannot open it any more',
    );
    await user.click(screen.getByRole('button', { name: /^Open: Read the lease/ }));
    await user.click(screen.getByRole('button', { name: 'Change' }));
    const whom = await within(screen.getByTestId('work-look')).findByRole('combobox', {
      name: 'For whom',
    });
    expect(whom).toHaveTextContent('Casey Sample, who cannot open it any more');
    await user.click(whom);
    await user.click(await screen.findByRole('option', { name: 'Avery Mbeki' }));
    await user.click(screen.getByRole('button', { name: 'Save the change' }));
    await waitFor(() => expect(sentPosts()).toHaveLength(1));
    expect(sentPosts()[0]?.[1]).toMatchObject({ command: 'change', ownerId: PERSON.ops.id });
  });

  it('names a colleague and not the reader where the people cannot be read', async () => {
    const user = userEvent.setup();
    withLines([
      workLine({
        kind: 'task',
        step: 'finish_task',
        id: TASK,
        facts: { text: 'Read the lease' },
        with: { person: PERSON.ops, roles: [] },
        mine: null,
      }),
    ]);
    mockApi(routes({ '/api/v1/people': failing(403, '/api/v1/people') }));
    renderWithQuery(<WorkPage />);
    await user.click(await screen.findByRole('button', { name: /^Open: Read the lease/ }));
    await user.click(screen.getByRole('button', { name: 'Change' }));
    expect(screen.getByRole('combobox', { name: 'For whom' })).toHaveTextContent('Avery Mbeki');
  });

  it('has what waits with nobody by itself, once there is any', async () => {
    const user = userEvent.setup();
    withLines(LINES);
    mockApi(routes());
    const first = renderWithQuery(<WorkPage />);
    const who = await screen.findByRole('group', { name: 'Whose work' });
    expect(within(who).queryByRole('button', { name: /^Nobody/ })).not.toBeInTheDocument();
    first.unmount();

    const free = workLine({
      kind: 'task',
      step: 'finish_task',
      id: TASK,
      about: null,
      facts: { text: 'Order the binders' },
      with: { person: null, roles: [] },
      mine: null,
    });
    withLines([...LINES.filter(({ id }) => id !== TASK), free]);
    renderWithQuery(<WorkPage />);
    await user.click(await screen.findByRole('button', { name: /^Nobody.s 1$/ }));
    expect(navigate).toHaveBeenLastCalledWith(
      expect.objectContaining({ search: { who: 'nobody' } }),
    );
  });

  it('approves the wording reports print, shown in full', async () => {
    const user = userEvent.setup();
    const waiting = libraryFixture()
      .codes.flatMap(({ versions }) => versions)
      .find(({ state }) => state === 'Draft');
    if (waiting === undefined) throw new Error('the library fixture has a Draft');
    withLines([
      workLine({
        kind: 'disclosure',
        step: 'approve_wording',
        id: waiting.id,
        about: null,
        facts: { code: waiting.code, version: waiting.version },
        with: { person: null, roles: ['approver'] },
      }),
    ]);
    mockApi(
      routes({
        '/api/v1/disclosures': ok(libraryFixture()),
        [`/api/v1/disclosures/${waiting.id}/commands`]: ok({ ...waiting, state: 'Approved' }),
      }),
    );
    renderWithQuery(<WorkPage />);
    await user.click(await screen.findByRole('button', { name: /^Approve: / }));
    const look = await screen.findByTestId('work-look');
    expect(await within(look).findByText(waiting.text)).toBeInTheDocument();
    expect(Object.values(VID)).toContain(waiting.id);
  });

  it('withdraws a statistic past its day with a reason', async () => {
    const user = userEvent.setup();
    const register = registerFixture();
    const expired = register.statistics.find(({ id }) => id === SID.expired);
    withLines([
      workLine({
        kind: 'statistic',
        step: 'withdraw_statistic',
        id: SID.expired,
        about: null,
        facts: { text: 'co_investments_completed', periodEnd: '2024-12-31' },
        due: '2025-06-30',
        when: 'this_week',
      }),
    ]);
    mockApi(
      routes({
        '/api/v1/approved-statistics': ok(register),
        [`/api/v1/approved-statistics/${SID.expired}/commands`]: ok({
          ...expired,
          state: 'Withdrawn',
        }),
      }),
    );
    renderWithQuery(<WorkPage />);
    await user.click(await screen.findByRole('button', { name: /^Withdraw: / }));
    const look = await screen.findByTestId('work-look');
    await user.click(await within(look).findByRole('button', { name: 'Withdraw' }));
    const dialog = await screen.findByRole('dialog');
    await user.type(within(dialog).getByRole('textbox'), 'Past its day.');
    await user.click(within(dialog).getByRole('button', { name: 'Withdraw' }));
    await waitFor(() =>
      expect(sentPosts()).toEqual([
        [
          `/api/v1/approved-statistics/${SID.expired}/commands`,
          { command: 'withdraw', reason: 'Past its day.' },
        ],
      ]),
    );
  });

  it('is narrowed to one kind and to everyone’s work by its address', async () => {
    const user = userEvent.setup();
    mockApi(routes());
    renderWithQuery(<WorkPage />);
    const who = await screen.findByRole('group', { name: 'Whose work' });
    expect(within(who).getByRole('button', { name: 'Mine 3' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await user.click(within(who).getByRole('button', { name: /^Everyone.s 4$/ }));
    expect(navigate).toHaveBeenLastCalledWith(
      expect.objectContaining({ search: { who: 'everyone' } }),
    );
    await user.click(screen.getByRole('combobox', { name: 'Kind of work' }));
    expect((await screen.findAllByRole('option')).map((o) => o.textContent)).toEqual([
      'Every kind (3)',
      'Valuations (1)',
      'Late documents (1)',
      'Client questions (1)',
    ]);
    await user.click(screen.getByRole('option', { name: 'Valuations (1)' }));
    expect(navigate).toHaveBeenLastCalledWith(
      expect.objectContaining({ search: { kind: 'valuation' } }),
    );
  });

  it('folds away what fills a group with one kind, and shows it when asked', async () => {
    const user = userEvent.setup();
    withLines(
      Array.from({ length: 9 }, (_, i) =>
        workLine({
          kind: 'diligence',
          step: 'finish_task',
          id: `0197a000-0000-7000-8000-00000000b${String(i).padStart(3, '0')}`,
          about: DEAL,
          facts: { text: `Read section ${String(i + 1)}` },
          with: { person: PERSON.deal, roles: [] },
          mine: 'owner',
        }),
      ),
    );
    mockApi(routes());
    renderWithQuery(<WorkPage />);
    const group = await screen.findByRole('list', { name: 'No date' });
    expect(within(group).getAllByTestId('work-line')).toHaveLength(5);
    await user.click(within(group).getByRole('button', { name: 'Show 4 more diligence tasks' }));
    expect(within(group).getAllByTestId('work-line')).toHaveLength(9);
    await user.click(within(group).getByRole('button', { name: 'Show fewer diligence tasks' }));
    expect(within(group).getAllByTestId('work-line')).toHaveLength(5);
    // The step of a deal's own task is taken on the deal.
    expect(within(group).queryByRole('button', { name: /^Mark as done/ })).not.toBeInTheDocument();
  });

  it('says the late papers of many managers in one line that opens', async () => {
    const user = userEvent.setup();
    withLines(
      Array.from({ length: 12 }, (_, i) =>
        workLine({
          id: `0197a000-0000-7000-8000-${String(i).padStart(12, '0')}`,
          kind: 'late_documents',
          step: 'ask_manager',
          due: '2025-06-01',
          when: 'overdue',
          facts: { ...workLine().facts, count: 2 },
        }),
      ),
    );
    mockApi(routes());
    renderWithQuery(<WorkPage />);
    const group = await screen.findByRole('list', { name: 'Overdue' });
    expect(within(group).queryAllByTestId('work-line')).toHaveLength(0);
    expect(group).toHaveTextContent('24 late documents to ask for, from 12 managers');
    await user.click(within(group).getByRole('button', { name: 'Show late documents' }));
    expect(within(group).getAllByTestId('work-line')).toHaveLength(12);
    await user.click(within(group).getByRole('button', { name: 'Show fewer late documents' }));
    expect(within(group).queryAllByTestId('work-line')).toHaveLength(0);
  });

  it('names no role to a person who works every desk: each line is theirs', async () => {
    mockApi(routes({}, ['operations', 'deal_team', 'investor_relations']));
    renderWithQuery(<WorkPage />);
    await screen.findByRole('list', { name: 'Overdue' });
    expect(document.body.textContent).not.toContain('(your role)');
    // Whose it is by name, and what is not theirs, is still said.
    expect(saidIn('No date')[0]).toContain('Blake Okafor (you)');
    expect(saidIn('Overdue')[0]).toContain('Operations');
  });

  it('says what will stand here when nothing waits, and what waits for others', async () => {
    withLines([], { counts: { mine: 0, everyone: 2, secondPerson: 0, nobody: 0 } });
    mockApi(routes());
    renderWithQuery(<WorkPage />);
    const empty = await screen.findByTestId('work-empty');
    expect(empty).toHaveTextContent('Nothing waits for you');
    expect(empty).toHaveTextContent(
      "2 items wait for somebody else: choose Everyone's to see them.",
    );
    expect(screen.queryByRole('list', { name: 'Overdue' })).not.toBeInTheDocument();
  });

  it('names the kinds a role does not open, and how many are not shown', async () => {
    withLines(LINES, { hidden: ['wire', 'suggestion'], more: 40 });
    mockApi(routes({}, ['viewer']));
    renderWithQuery(<WorkPage />);
    expect(await screen.findByTestId('work-hidden')).toHaveTextContent(
      'Not listed, because your role does not open them: wire instructions and suggested marks.',
    );
    expect(screen.getByText(/^40 more are not shown\./)).toBeInTheDocument();
    // Somebody who only reads is offered no task to add.
    expect(screen.queryByRole('button', { name: 'Add a task' })).not.toBeInTheDocument();
  });

  it('lets somebody who only reads finish their own task, and nobody else’s', async () => {
    const given = (who: 'deal' | 'ops', id: string): WorkLine =>
      workLine({
        kind: 'task',
        step: 'finish_task',
        id,
        about: null,
        facts: { text: `A task of ${who}` },
        with: { person: PERSON[who], roles: [] },
        mine: who === 'deal' ? 'owner' : null,
      });
    withLines([given('deal', TASK), given('ops', VALUE)]);
    mockApi(routes({}, ['viewer']));
    renderWithQuery(<WorkPage />);
    const button = await screen.findByRole('button', { name: 'Mark as done: A task of deal' });
    expect(screen.queryByRole('button', { name: /A task of ops/ })).not.toBeInTheDocument();
    await userEvent.setup().click(button);
    const look = screen.getByTestId('work-look');
    expect(within(look).getByRole('button', { name: 'Mark as done' })).toBeInTheDocument();
    // What it says and whose it is stays with those who write tasks.
    expect(within(look).queryByRole('button', { name: 'Change' })).not.toBeInTheDocument();
  });

  it('offers a reader of the private portal nothing to finish: nothing of theirs is saved there', async () => {
    env.privateMode = true;
    mockApi(routes({}, ['viewer']));
    renderWithQuery(<WorkPage />);
    const line = (await screen.findByText('What do we hold in software?')).closest('li');
    expect(within(line as HTMLElement).queryByRole('button')).not.toBeInTheDocument();
    expect(
      within(line as HTMLElement).getByRole('link', {
        name: 'Open: What do we hold in software?, Example Pension Trust',
      }),
    ).toHaveAttribute('href', `/reporting/clients/${CLIENT.id}`);
  });

  it('has the next step of a note, finished with one press and no word about it', async () => {
    const user = userEvent.setup();
    withLines([
      workLine({
        kind: 'next_step',
        step: 'finish_step',
        id: TASK,
        facts: { text: 'Send them our questions', code: 'call', on: '2025-06-12' },
        with: { person: PERSON.deal, roles: [] },
        mine: 'owner',
        due: '2025-07-02',
        when: 'this_week',
      }),
    ]);
    mockApi(
      routes({
        [`/api/v1/next-steps/${TASK}/commands`]: () => {
          withLines([]);
          return ok({
            id: TASK,
            title: 'Send them our questions',
            dueDate: '2025-07-02',
            owner: PERSON.deal,
            state: 'done',
          });
        },
      }),
    );
    renderWithQuery(<WorkPage />);
    expect(await screen.findByTestId('work-line')).toHaveTextContent(
      'Next stepSend them our questionsTrial Cedar Holdings, Sample Beach Co-Invest I. From the call of Jun 12, 2025',
    );
    await user.click(screen.getByRole('button', { name: /^Mark as done: Send them/ }));
    await user.click(
      within(screen.getByTestId('work-look')).getByRole('button', { name: 'Mark as done' }),
    );
    await waitFor(() =>
      expect(sentPosts()).toEqual([
        [`/api/v1/next-steps/${TASK}/commands`, { command: 'complete' }],
      ]),
    );
    expect(await screen.findByTestId('work-empty')).toHaveTextContent('Nothing waits for you');
  });

  it('says why when the list cannot be read', async () => {
    mockApi(routes({ '/api/v1/work': failing(404, '/api/v1/work') }));
    renderWithQuery(<WorkPage />);
    const said = await screen.findByTestId('error-state', undefined, { timeout: 4000 });
    expect(said).toHaveTextContent('Your work could not load');
  });
});

describe('adding a task from My work', () => {
  /** What the picker offers: a client, a manager and a position. */
  const lists: MockRoutes = {
    '/api/v1/clients': ok({
      items: [{ id: CLIENT.id, name: CLIENT.name, type: 'client_type.pension', vehicleCount: 1 }],
    }),
  };

  it('is the reader’s own unless they give it away, about nothing unless they say what', async () => {
    const user = userEvent.setup();
    mockApi(
      routes({
        ...lists,
        '/api/v1/tasks': (_url, method) =>
          method === 'POST'
            ? { status: 201, body: task({ title: 'Book the room', about: null, question: null }) }
            : ok({ items: [], nextCursor: null }),
      }),
    );
    renderWithQuery(<WorkPage />);
    await user.click(await screen.findByRole('button', { name: 'Add a task' }));
    const form = screen.getByTestId('work-add');
    // Nothing is sent without saying what is to be done.
    await user.click(within(form).getByRole('button', { name: 'Add the task' }));
    expect(within(form).getByText('Say what is to be done.')).toBeInTheDocument();
    expect(sentPosts()).toEqual([]);
    await user.type(within(form).getByLabelText(/^What/), 'Book the room');
    await user.click(within(form).getByRole('button', { name: 'Add the task' }));
    await waitFor(() =>
      expect(sentPosts()).toEqual([
        [
          '/api/v1/tasks',
          {
            title: 'Book the room',
            ownerId: PERSON.deal.id,
            dueDate: null,
            about: null,
            question: null,
          },
        ],
      ]),
    );
    expect(await screen.findByTestId('work-status')).toHaveTextContent(
      '"Book the room" was added. It is yours.',
    );
    expect(screen.queryByTestId('work-add')).not.toBeInTheDocument();
  });

  it('is asked for in the order of the page, and closed again without a word', async () => {
    const user = userEvent.setup();
    mockApi(routes());
    renderWithQuery(<WorkPage />);
    await user.click(await screen.findByRole('button', { name: 'Add a task' }));
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByTestId('work-add')).not.toBeInTheDocument();
    expect(sentPosts()).toEqual([]);
  });

  it('is written with the keyboard alone, which is never sent back to the top of the page', async () => {
    const user = userEvent.setup();
    mockApi(
      routes({
        '/api/v1/tasks': {
          status: 201,
          body: task({ title: 'Book the room', about: null, question: null }),
        },
      }),
    );
    renderWithQuery(<WorkPage />);
    const button = (): HTMLElement => screen.getByRole('button', { name: 'Add a task' });
    (await screen.findByRole('button', { name: 'Add a task' })).focus();
    await user.keyboard('{Enter}');
    expect(screen.getByLabelText(/^What/)).toHaveFocus();
    await user.keyboard('Book the room{Enter}');
    await waitFor(() => expect(button()).toHaveFocus());
    expect(sentPosts()).toHaveLength(1);
    // Left without a word, it is the same.
    await user.keyboard('{Enter}');
    screen.getByRole('button', { name: 'Cancel' }).focus();
    await user.keyboard('{Enter}');
    expect(button()).toHaveFocus();
  });

  it('is changed in its line, and left again to the button that opened the form', async () => {
    const user = userEvent.setup();
    mockApi(routes());
    renderWithQuery(<WorkPage />);
    (await screen.findByRole('button', { name: /^Answer: What do we hold/ })).focus();
    await user.keyboard('{Enter}');
    screen.getByRole('button', { name: 'Change' }).focus();
    await user.keyboard('{Enter}');
    expect(screen.getByLabelText(/^What/)).toHaveFocus();
    screen.getByRole('button', { name: 'Cancel' }).focus();
    await user.keyboard('{Enter}');
    expect(screen.getByRole('button', { name: 'Change' })).toHaveFocus();
  });
});

describe('finished tasks', () => {
  it('leave the keyboard where they stand once one is opened again', async () => {
    const user = userEvent.setup();
    const done = task({ state: 'done', closed: { on: '2025-06-25', by: PERSON.deal, note: null } });
    let items = [done];
    mockApi(
      routes({
        '/api/v1/tasks': () => ok({ items, nextCursor: null }),
        [`/api/v1/tasks/${TASK}/commands`]: () => {
          items = [];
          return ok(task());
        },
      }),
    );
    renderWithQuery(<WorkPage />);
    await user.click(await screen.findByRole('button', { name: 'Show finished tasks' }));
    (await screen.findByRole('button', { name: /^Open again/ })).focus();
    await user.keyboard('{Enter}');
    await screen.findByText('No task has been finished yet.');
    expect(screen.getByRole('button', { name: 'Hide finished tasks' })).toHaveFocus();
  });

  it('are asked for when somebody looks, and one is opened again', async () => {
    const user = userEvent.setup();
    const done = task({
      state: 'done',
      closed: { on: '2025-06-25', by: PERSON.deal, note: 'Four companies, by call.' },
      rowVersion: 5,
    });
    mockApi(
      routes({
        '/api/v1/tasks': ok({ items: [done], nextCursor: null }),
        [`/api/v1/tasks/${TASK}/commands`]: ok(task()),
      }),
    );
    renderWithQuery(<WorkPage />);
    const finished = await screen.findByTestId('work-done');
    expect(sentRequests().some(([url]) => url.startsWith('/api/v1/tasks'))).toBe(false);
    await user.click(within(finished).getByRole('button', { name: 'Show finished tasks' }));
    expect(await within(finished).findByRole('listitem')).toHaveTextContent(
      'What do we hold in software?Example Pension Trust. Asked by Alex Sample. Done on Jun 25, 2025 by Blake Okafor. Four companies, by call.',
    );
    await user.click(within(finished).getByRole('button', { name: /^Open again/ }));
    await waitFor(() =>
      expect(sentPosts()).toEqual([[`/api/v1/tasks/${TASK}/commands`, { command: 'reopen' }]]),
    );
    expect(screen.getByTestId('work-status')).toHaveTextContent(
      '"What do we hold in software?" is open again',
    );
  });
});
