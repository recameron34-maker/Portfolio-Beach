import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { CalendarEntry, CalendarPage, Principal, TaskRow } from '@pb/contracts';
import { failing, mockApi, ok } from '../../test/api-mock.js';
import type { MockRoutes } from '../../test/api-mock.js';
import { PERSON, rolePrincipal, sentPosts, sentRequests } from '../../test/fixtures-valuations.js';
import { renderWithQuery } from '../../test/render.js';
import { navigate, setSearch } from '../../test/router-mock.js';
import { DEAL, POSITION } from '../work/fixtures.js';
import { calendarEntry, calendarPage } from './fixtures.js';
import { SchedulePage } from './SchedulePage.js';

vi.mock('@tanstack/react-router', async () => {
  const { routerMockWithSearch } = await import('../../test/router-mock.js');
  return routerMockWithSearch();
});
const downloads = vi.hoisted(() => [] as { name: string; text: string; type: string }[]);
vi.mock('../../lib/download.js', async (load) => ({
  ...(await load<object>()),
  downloadBytes: (name: string, text: string, type: string) => downloads.push({ name, text, type }),
}));
const screenIs = vi.hoisted(() => ({ narrow: false }));
vi.mock('../../lib/media.js', async (load) => ({
  ...(await load<object>()),
  useNarrowScreen: () => screenIs.narrow,
}));

const EM_DASH = String.fromCharCode(0x2014);
const id = (n: number): string => `0197a000-0000-7000-8000-0000000000${String(n).padStart(2, '0')}`;

/** A July: something every reader knows from the record, and a task for each of two people. */
const JULY: readonly CalendarEntry[] = [
  calendarEntry({ id: id(1), on: '2025-07-05' }),
  calendarEntry({ id: id(2), on: '2025-07-05', done: true }),
  calendarEntry({
    kind: 'task',
    what: 'task_due',
    id: id(3),
    on: '2025-07-09',
    facts: { text: 'Ask for the budget' },
    people: [PERSON.deal.id],
  }),
  calendarEntry({
    kind: 'task',
    what: 'diligence_due',
    id: id(4),
    on: '2025-07-09',
    about: DEAL,
    facts: { text: 'Call two customers' },
    people: [PERSON.ops.id],
  }),
  calendarEntry({
    kind: 'documents',
    what: 'papers_due',
    id: null,
    key: 'papers_due:x',
    about: null,
    outside: null,
    on: '2025-07-30',
    facts: {
      code: 'doc_type.quarterly_financials',
      periodEnd: '2025-03-31',
      open: 2,
      all: 9,
    },
  }),
];

/** What the API answers: the months that are asked for, with what is on record in them. */
let entries: readonly CalendarEntry[];
let answer: Partial<CalendarPage>;
const routes = (more: MockRoutes = {}, roles: Principal['roles'] = ['deal_team']): MockRoutes => ({
  '/api/v1/auth/me': ok({ ...rolePrincipal(roles), userId: PERSON.deal.id }),
  '/api/v1/people': ok({ items: [PERSON.ops, PERSON.deal] }),
  '/api/v1/calendar': (url) => {
    const asked = new URL(url, 'http://portal.test').searchParams;
    const month = asked.get('month') ?? '2025-07';
    const to = month === '2025-07' ? '2025-07-31' : `${month}-28`;
    return ok(
      calendarPage(month === '2025-07' ? entries : [], { from: `${month}-01`, to, ...answer }),
    );
  },
  ...more,
});
const asked = (): string[] =>
  sentRequests()
    .map(([url]) => url)
    .filter((url) => url.startsWith('/api/v1/calendar'));

beforeEach(() => {
  entries = JULY;
  answer = { asOf: '2025-07-02' };
  screenIs.narrow = false;
  downloads.length = 0;
  navigate.mockClear();
  // The page goes to its own address by name: the stand-in changes it as the router would.
  navigate.mockImplementation((options: { to?: string; search?: Record<string, unknown> }) => {
    if (options.to === '/schedule' && options.search !== undefined) setSearch(options.search);
  });
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const cellOf = (day: string): HTMLElement => {
  const cell = screen.getByText(new RegExp(`^${day}(, today)?$`)).closest('td');
  if (cell === null) throw new Error(`No cell for ${day}`);
  return cell;
};
/** What stands on each line of the list, from left to right. */
const lines = (): string[] =>
  screen.getAllByTestId('schedule-line').map((line) => line.textContent ?? '');

describe('the team schedule as a month', () => {
  it('has a table of the weeks with everything on its day, each leading to where it is worked on', async () => {
    mockApi(routes());
    renderWithQuery(<SchedulePage />);
    expect(
      await screen.findByRole('heading', { level: 1, name: 'Team schedule' }),
    ).toBeInTheDocument();
    const table = await screen.findByRole('table', { name: 'July 2025' });
    expect(screen.getByText('July 2025. 5 entries, 4 still open.')).toBeInTheDocument();
    expect(
      within(table)
        .getAllByRole('columnheader')
        .map((head) => head.textContent),
    ).toEqual(['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday']);
    // July 2025 begins on a Tuesday and ends on a Thursday: five weeks, 31 days with a number.
    expect(within(table).getAllByRole('row')).toHaveLength(6);
    expect(within(table).getAllByText(/^Jul \d+, 2025(, today)?$/)).toHaveLength(31);
    expect(cellOf('Jul 5, 2025')).toHaveTextContent(
      '5Jul 5, 2025Capital call of $2.5MTrial Cedar Holdings, Sample Beach Co-Invest ICapital call of $2.5MTrial Cedar Holdings, Sample Beach Co-Invest I. Paid',
    );
    expect(cellOf('Jul 9, 2025')).toHaveTextContent(
      `Ask for the budget${POSITION.name}. ${PERSON.deal.name} (you)Call two customers${DEAL.name}. Diligence. ${PERSON.ops.name}`,
    );
    expect(cellOf('Jul 30, 2025')).toHaveTextContent('2 of 9 still to come');
    expect(cellOf('Jul 2, 2025')).toHaveAttribute('aria-current', 'date');
    expect(screen.getAllByRole('link', { name: 'Capital call of $2.5M' })[0]).toHaveAttribute(
      'href',
      `/capital-activity/${id(1)}`,
    );
    expect(document.body.textContent).not.toContain(EM_DASH);
  });

  it('says what is still open once its day has passed', async () => {
    answer = { asOf: '2025-07-20' };
    mockApi(routes());
    renderWithQuery(<SchedulePage />);
    await screen.findByRole('table');
    expect(cellOf('Jul 5, 2025').textContent?.match(/Still open/g)).toHaveLength(1);
    expect(cellOf('Jul 30, 2025')).not.toHaveTextContent('Still open');
  });

  it('shows the first of a full day, and all of them when asked', async () => {
    const user = userEvent.setup();
    entries = [1, 2, 3, 4, 5, 6].map((n) => calendarEntry({ id: id(n), on: '2025-07-15' }));
    mockApi(routes());
    renderWithQuery(<SchedulePage />);
    await screen.findByRole('table');
    expect(within(cellOf('Jul 15, 2025')).getAllByRole('listitem')).toHaveLength(3);
    await user.click(screen.getByRole('button', { name: 'Show 3 more on Jul 15, 2025' }));
    expect(within(cellOf('Jul 15, 2025')).getAllByRole('listitem')).toHaveLength(6);
    await user.click(screen.getByRole('button', { name: 'Show fewer on Jul 15, 2025' }));
    expect(within(cellOf('Jul 15, 2025')).getAllByRole('listitem')).toHaveLength(3);
  });

  it('goes from month to month and back to today, two quick steps being two months', async () => {
    const user = userEvent.setup();
    mockApi(routes());
    renderWithQuery(<SchedulePage />);
    await screen.findByRole('table');
    expect(asked()[0]).toMatch(/^\/api\/v1\/calendar\?months=1&on=\d{4}-\d{2}-\d{2}$/);
    await user.click(screen.getByRole('button', { name: 'The month after' }));
    await user.click(screen.getByRole('button', { name: 'The month after' }));
    expect(navigate).toHaveBeenLastCalledWith(
      expect.objectContaining({ search: { month: '2025-09' }, replace: true }),
    );
    expect(await screen.findByRole('heading', { name: 'September 2025' })).toBeInTheDocument();
    expect(screen.getByTestId('schedule-empty')).toHaveTextContent('Nothing in September 2025');
    await user.click(screen.getByRole('button', { name: 'Today' }));
    expect(await screen.findByRole('heading', { name: 'July 2025' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'The month before' }));
    expect(navigate).toHaveBeenLastCalledWith(
      expect.objectContaining({ search: { month: '2025-06' } }),
    );
  });
});

describe('the team schedule as a list', () => {
  beforeEach(() => setSearch({ view: 'list' }));

  it('has a day after another, each line with what it is, for whom and how it stands', async () => {
    answer = { asOf: '2025-07-01' };
    mockApi(routes());
    renderWithQuery(<SchedulePage />);
    const days = await screen.findAllByTestId('schedule-day');
    expect(days.map((day) => within(day).getByRole('heading', { level: 2 }).textContent)).toEqual([
      'Saturday, Jul 5, 2025',
      'Wednesday, Jul 9, 2025',
      'Wednesday, Jul 30, 2025',
    ]);
    expect(lines()).toEqual([
      `Capital noticeCapital call of $2.5M${POSITION.name}`,
      `Capital noticeCapital call of $2.5M${POSITION.name}. Paid`,
      `TaskAsk for the budget${POSITION.name}${PERSON.deal.name} (you)`,
      `TaskCall two customers${DEAL.name}. Diligence${PERSON.ops.name}`,
      'DocumentsQuarterly financials for Q1 2025 due2 of 9 still to come',
    ]);
  });

  it('folds away what is before today, and says what of it is still open', async () => {
    const user = userEvent.setup();
    answer = { asOf: '2025-07-09' };
    mockApi(routes());
    renderWithQuery(<SchedulePage />);
    const earlier = await screen.findByRole('button', {
      name: 'Show the 2 entries before today, 1 still open',
    });
    expect(earlier).toHaveAttribute('aria-expanded', 'false');
    expect(lines()).toHaveLength(3);
    expect(screen.getAllByTestId('schedule-day')[0]).toHaveTextContent(
      'Wednesday, Jul 9, 2025Today',
    );
    await user.click(earlier);
    expect(lines()).toHaveLength(5);
    expect(lines()[0]).toBe(`Capital noticeCapital call of $2.5M${POSITION.name}Still open`);
    // With nothing from today on, what was is all there is to show.
    cleanup();
    answer = { asOf: '2025-08-01' };
    mockApi(routes());
    renderWithQuery(<SchedulePage />);
    await screen.findAllByTestId('schedule-day');
    expect(lines()).toHaveLength(5);
    expect(screen.queryByRole('button', { name: /before today/ })).not.toBeInTheDocument();
  });

  it('takes in a quarter or a year', async () => {
    const user = userEvent.setup();
    mockApi(routes());
    renderWithQuery(<SchedulePage />);
    await user.click(await screen.findByRole('combobox', { name: 'How far' }));
    await user.click(screen.getByRole('option', { name: '3 months' }));
    await waitFor(() => expect(asked().at(-1)).toContain('months=3'));
    await user.click(screen.getByRole('button', { name: 'The 3 months after' }));
    expect(navigate).toHaveBeenLastCalledWith(
      expect.objectContaining({ search: { view: 'list', months: 3, month: '2025-10' } }),
    );
  });

  it('is what a phone opens on, where the month tells each day how much is on it', async () => {
    const user = userEvent.setup();
    setSearch({});
    screenIs.narrow = true;
    mockApi(routes());
    renderWithQuery(<SchedulePage />);
    expect(await screen.findAllByTestId('schedule-day')).toHaveLength(3);
    await user.click(screen.getByRole('button', { name: 'Month' }));
    const table = await screen.findByRole('table', { name: 'July 2025' });
    // Today first; nothing is on it.
    expect(screen.getByRole('button', { name: 'Jul 2, 2025, today: nothing' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    expect(screen.getByText('Nothing on this day.')).toBeInTheDocument();
    await user.click(within(table).getByRole('button', { name: 'Jul 9, 2025: 2 entries' }));
    expect(screen.getByTestId('schedule-day')).toHaveTextContent('Wednesday, Jul 9, 2025');
    expect(lines()).toHaveLength(2);
  });
});

describe('whose days, and which kinds', () => {
  it('are one’s own, one person’s or everybody’s', async () => {
    const user = userEvent.setup();
    setSearch({ view: 'list' });
    mockApi(routes());
    renderWithQuery(<SchedulePage />);
    await screen.findAllByTestId('schedule-day');
    const who = screen.getByRole('combobox', { name: 'For whom' });
    expect(who).toHaveTextContent('Everybody');
    await user.click(who);
    expect(screen.getAllByRole('option').map((option) => option.textContent)).toEqual([
      'Everybody',
      'Mine',
      PERSON.ops.name,
    ]);
    await user.click(screen.getByRole('option', { name: 'Mine' }));
    expect(lines()).toEqual([`TaskAsk for the budget${POSITION.name}${PERSON.deal.name} (you)`]);
    expect(screen.getByText('July 2025. 1 entry, 1 still open.')).toBeInTheDocument();
    await user.click(who);
    await user.click(screen.getByRole('option', { name: PERSON.ops.name }));
    expect(navigate).toHaveBeenLastCalledWith(
      expect.objectContaining({ search: { view: 'list', who: PERSON.ops.id } }),
    );
    expect(lines()).toHaveLength(1);
    // One answer holds everybody's days: nothing is asked for again.
    expect(asked()).toHaveLength(1);
  });

  it('says so when somebody has nothing, and leads back to everybody', async () => {
    const user = userEvent.setup();
    setSearch({ who: 'mine', kinds: 'deal' });
    mockApi(routes());
    renderWithQuery(<SchedulePage />);
    const empty = await screen.findByTestId('schedule-empty');
    expect(empty).toHaveTextContent('Nothing for you in July 2025');
    await user.click(screen.getByRole('button', { name: 'Show everybody and everything' }));
    expect(await screen.findByRole('table')).toBeInTheDocument();
    expect(navigate).toHaveBeenLastCalledWith(expect.objectContaining({ search: {} }));
  });

  it('are the kinds there is something of, one or several at a time', async () => {
    const user = userEvent.setup();
    setSearch({ view: 'list' });
    mockApi(routes());
    renderWithQuery(<SchedulePage />);
    await screen.findAllByTestId('schedule-day');
    const what = screen.getByRole('combobox', { name: 'What' });
    await user.click(what);
    expect(screen.getAllByRole('menuitemcheckbox').map((option) => option.textContent)).toEqual([
      'Capital notices (2)',
      'Documents expected (1)',
      'Tasks and questions (2)',
    ]);
    await user.click(screen.getByRole('menuitemcheckbox', { name: /^Capital notices/ }));
    expect(what).toHaveTextContent('Capital notices');
    expect(lines()).toHaveLength(2);
    await user.click(screen.getByRole('menuitemcheckbox', { name: /^Tasks and questions/ }));
    expect(what).toHaveTextContent('2 kinds');
    expect(lines()).toHaveLength(4);
  });

  it('name the days the reader’s role does not open', async () => {
    answer = { hidden: ['client_reports_due'] };
    mockApi(routes());
    renderWithQuery(<SchedulePage />);
    expect(await screen.findByTestId('schedule-hidden')).toHaveTextContent(
      'Not shown, because your role does not open them: reports to clients.',
    );
  });
});

describe('what is done from the schedule', () => {
  const added: TaskRow = {
    id: id(9),
    title: 'Book the room',
    state: 'open',
    about: null,
    owner: PERSON.deal,
    dueDate: '2025-09-04',
    createdOn: '2025-07-02',
    createdBy: PERSON.deal,
    question: null,
    closed: null,
    rowVersion: 1,
  };

  it('offers "Add a task" where a month is empty, and adds one without leaving the page', async () => {
    const user = userEvent.setup();
    entries = [];
    mockApi(
      routes({
        '/api/v1/tasks': () => ({ status: 201, body: added }),
      }),
    );
    renderWithQuery(<SchedulePage />);
    const empty = await screen.findByTestId('schedule-empty');
    expect(empty).toHaveTextContent('Nothing in July 2025');
    expect(screen.queryByRole('button', { name: 'Calendar file' })).not.toBeInTheDocument();
    const offered = screen.getAllByRole('button', { name: 'Add a task' });
    expect(offered).toHaveLength(2);
    await user.click(offered[1]!);
    const form = screen.getByTestId('schedule-add');
    await user.type(within(form).getByLabelText(/^What/), 'Book the room');
    await user.type(within(form).getByLabelText('Due'), '2025-09-04');
    await user.click(within(form).getByRole('button', { name: 'Add the task' }));
    await waitFor(() =>
      expect(sentPosts()).toEqual([
        [
          '/api/v1/tasks',
          {
            title: 'Book the room',
            ownerId: PERSON.deal.id,
            dueDate: '2025-09-04',
            about: null,
            question: null,
          },
        ],
      ]),
    );
    expect(await screen.findByTestId('schedule-status')).toHaveTextContent(
      '"Book the room" was added. It is yours, due Sep 4, 2025.',
    );
    expect(screen.queryByTestId('schedule-add')).not.toBeInTheDocument();
  });

  it('offers a reader no task to add', async () => {
    entries = [];
    mockApi(routes({}, ['viewer']));
    renderWithQuery(<SchedulePage />);
    await screen.findByTestId('schedule-empty');
    expect(screen.queryByRole('button', { name: 'Add a task' })).not.toBeInTheDocument();
  });

  it('puts what is shown and still open into a calendar file, and says what is in it', async () => {
    const user = userEvent.setup();
    setSearch({ kinds: 'notice,task' });
    mockApi(routes());
    renderWithQuery(<SchedulePage />);
    await user.click(await screen.findByRole('button', { name: 'Calendar file' }));
    expect(downloads).toHaveLength(1);
    const [file] = downloads;
    expect(file).toMatchObject({
      name: 'calendar-2025-07.ics',
      type: 'text/calendar;charset=utf-8',
    });
    expect(file?.text.match(/BEGIN:VEVENT/g)).toHaveLength(3);
    // What somebody typed and what is to be paid stay in the portal.
    expect(file?.text).not.toMatch(/budget|customers|2\.5M/);
    expect(screen.getByTestId('schedule-status')).toHaveTextContent(
      'Download started: calendar-2025-07.ics. It holds the 3 entries still open',
    );
  });

  it('says so when the schedule cannot be read', async () => {
    mockApi(routes({ '/api/v1/calendar': failing(404, '/api/v1/calendar') }));
    renderWithQuery(<SchedulePage />);
    expect(
      await screen.findByTestId('error-state', undefined, { timeout: 4000 }),
    ).toHaveTextContent('The team schedule could not load');
  });
});
