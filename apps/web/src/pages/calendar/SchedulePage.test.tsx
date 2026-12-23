import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { addDays, addMonths } from '@pb/calc';
import type {
  CalendarEntry,
  CalendarPage,
  Principal,
  ScheduleEntryRow,
  TaskRow,
} from '@pb/contracts';
import { failing, mockApi, ok } from '../../test/api-mock.js';
import type { MockRoutes } from '../../test/api-mock.js';
import {
  PERSON,
  refusalFixture,
  rolePrincipal,
  sentPosts,
  sentRequests,
} from '../../test/fixtures-valuations.js';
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

/** A call of the whole team, over by the day the page is read on, and somebody away for longer. */
const CALL = calendarEntry({
  kind: 'team',
  what: 'meeting',
  id: id(6),
  key: `team:${id(6)}:2025-07-01`,
  on: '2025-07-01',
  startsAt: '09:30',
  endsAt: '10:00',
  place: 'Room 2',
  about: null,
  outside: null,
  facts: { text: 'Weekly call' },
  wholeTeam: true,
  done: true,
});
const AWAY = calendarEntry({
  kind: 'team',
  what: 'away',
  id: id(7),
  key: `team:${id(7)}:2025-07-03`,
  on: '2025-07-03',
  until: '2025-07-08',
  about: null,
  outside: null,
  people: [PERSON.ops.id],
});

/** What the API answers: the months that are asked for, with what is on record in them. */
let entries: readonly CalendarEntry[];
let answer: Partial<CalendarPage>;
const routes = (more: MockRoutes = {}, roles: Principal['roles'] = ['deal_team']): MockRoutes => ({
  '/api/v1/auth/me': ok({ ...rolePrincipal(roles), userId: PERSON.deal.id }),
  '/api/v1/people': ok({ items: [PERSON.ops, PERSON.deal] }),
  '/api/v1/calendar': (url) => {
    const asked = new URL(url, 'http://portal.test').searchParams;
    const from = `${asked.get('month') ?? '2025-07'}-01`;
    const to = addDays(addMonths(from, Number(asked.get('months'))), -1);
    return ok(
      calendarPage(
        entries.filter(({ on, until }) => on <= to && (until ?? on) >= from),
        { from, to, ...answer },
      ),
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

/** The rows of the week, each by its name, with what stands in it. */
const rows = (): string[][] =>
  screen
    .getAllByRole('rowheader')
    .map((head) => [
      head.textContent ?? '',
      [...(head.closest('tbody')?.querySelectorAll('li, .pb-week-bar') ?? [])]
        .map((one) => one.textContent)
        .join('; '),
    ]);

describe('the team schedule as a week', () => {
  beforeEach(() => {
    entries = [CALL, AWAY, ...JULY];
  });

  it('is what the page opens on: a row for each person, and what is due above them', async () => {
    mockApi(routes());
    renderWithQuery(<SchedulePage />);
    expect(
      await screen.findByRole('table', { name: 'The week of Jun 30 to Jul 6, 2025' }),
    ).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 2 })).toHaveTextContent('Jun 30 to Jul 6, 2025');
    expect(screen.getByText('4 entries, 2 still open.')).toBeInTheDocument();
    expect(rows()).toEqual([
      [
        'The whole team and what is due',
        `9:30 to 10:00 AM Weekly call Room 2; Capital call of $2.5M ${POSITION.name}; Capital call of $2.5M ${POSITION.name}, Paid`,
      ],
      [`${PERSON.deal.name} (you)`, ''],
      [PERSON.ops.name, 'Away until Jul 8'],
    ]);
    // The week of today begins in the month before: that is known once the day is, and asked then.
    expect(asked().map((url) => url.replace(/&?on=[\d-]+/, ''))).toEqual([
      '/api/v1/calendar?months=1',
      '/api/v1/calendar?months=2&month=2025-06',
    ]);
    expect(document.body.textContent).not.toContain(EM_DASH);
  });

  it('goes from week to week, and asks for a month only once', async () => {
    const user = userEvent.setup();
    setSearch({ week: '2025-07-07' });
    mockApi(routes());
    renderWithQuery(<SchedulePage />);
    await screen.findByRole('table', { name: 'The week of Jul 7 to Jul 13, 2025' });
    expect(rows()[1]).toEqual([`${PERSON.deal.name} (you)`, `Ask for the budget ${POSITION.name}`]);
    await user.click(screen.getByRole('button', { name: 'The week after' }));
    await user.click(screen.getByRole('button', { name: 'The week after' }));
    expect(navigate).toHaveBeenLastCalledWith(
      expect.objectContaining({ search: { week: '2025-07-21' }, replace: true }),
    );
    expect(await screen.findByTestId('schedule-empty')).toHaveTextContent(
      'Nothing from Jul 21 to Jul 27, 2025',
    );
    expect(asked().filter((url) => url.includes('months=1&'))).toHaveLength(1);
    await user.click(screen.getByRole('button', { name: 'Today' }));
    expect(
      await screen.findByRole('table', { name: 'The week of Jun 30 to Jul 6, 2025' }),
    ).toBeInTheDocument();
  });

  it('is the same time as a month and as a list', async () => {
    const user = userEvent.setup();
    setSearch({ week: '2025-07-28' });
    mockApi(routes());
    renderWithQuery(<SchedulePage />);
    await screen.findByRole('table', { name: 'The week of Jul 28 to Aug 3, 2025' });
    await user.click(screen.getByRole('button', { name: 'Month' }));
    expect(await screen.findByRole('table', { name: 'July 2025' })).toBeInTheDocument();
    expect(navigate).toHaveBeenLastCalledWith(
      expect.objectContaining({ search: { view: 'month', month: '2025-07' } }),
    );
    // Today is in that month: from there on it is today's week that is shown.
    await user.click(screen.getByRole('button', { name: 'List' }));
    expect(await screen.findAllByTestId('schedule-day')).not.toHaveLength(0);
    await user.click(screen.getByRole('button', { name: 'Week' }));
    expect(
      await screen.findByRole('table', { name: 'The week of Jun 30 to Jul 6, 2025' }),
    ).toBeInTheDocument();
  });

  it('has the row of one person alone when only theirs is asked for', async () => {
    setSearch({ who: PERSON.ops.id });
    mockApi(routes());
    renderWithQuery(<SchedulePage />);
    await screen.findByRole('table');
    expect(rows()).toEqual([
      ['The whole team', '9:30 to 10:00 AM Weekly call Room 2'],
      [PERSON.ops.name, 'Away until Jul 8'],
    ]);
  });

  it('is one day after another on a phone', async () => {
    screenIs.narrow = true;
    mockApi(routes());
    renderWithQuery(<SchedulePage />);
    expect(await screen.findByRole('heading', { level: 3, name: /Today/ })).toHaveTextContent(
      'Wednesday, Jul 2 Today',
    );
    // From today on; the two days before are a button away.
    expect(screen.getAllByRole('heading', { level: 3 })).toHaveLength(5);
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
  });

  it('keeps its steps when some days cannot be read, so that there is a way back', async () => {
    const user = userEvent.setup();
    setSearch({ week: '2025-07-28' });
    const { '/api/v1/calendar': answers, ...others } = routes();
    const unread = failing(404, '/api/v1/calendar');
    mockApi({
      ...others,
      '/api/v1/calendar': (url, method) => {
        const answer = url.searchParams.get('month') === '2025-08' ? unread : answers!;
        return typeof answer === 'function' ? answer(url, method, null) : answer;
      },
    });
    renderWithQuery(<SchedulePage />);
    await screen.findByRole('table');
    await user.click(screen.getByRole('button', { name: 'The week after' }));
    expect(
      await screen.findByTestId('error-state', undefined, { timeout: 4000 }),
    ).toHaveTextContent('The team schedule could not load');
    expect(screen.getByRole('heading', { name: 'Aug 4 to Aug 10, 2025' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'The week before' }));
    expect(
      await screen.findByRole('table', { name: 'The week of Jul 28 to Aug 3, 2025' }),
    ).toBeInTheDocument();
  });
});

describe('the team schedule as a month', () => {
  beforeEach(() => setSearch({ view: 'month' }));

  it('has a table of the weeks with everything on its day, each leading to where it is worked on', async () => {
    mockApi(routes());
    renderWithQuery(<SchedulePage />);
    expect(
      await screen.findByRole('heading', { level: 1, name: 'Team schedule' }),
    ).toBeInTheDocument();
    const table = await screen.findByRole('table', { name: 'July 2025' });
    expect(screen.getByText('5 entries, 4 still open.')).toBeInTheDocument();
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
      expect.objectContaining({ search: { view: 'month', month: '2025-09' }, replace: true }),
    );
    expect(await screen.findByRole('heading', { name: 'September 2025' })).toBeInTheDocument();
    expect(screen.getByTestId('schedule-empty')).toHaveTextContent('Nothing in September 2025');
    await user.click(screen.getByRole('button', { name: 'Today' }));
    expect(await screen.findByRole('heading', { name: 'July 2025' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'The month before' }));
    expect(navigate).toHaveBeenLastCalledWith(
      expect.objectContaining({ search: { view: 'month', month: '2025-06' } }),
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
    setSearch({ view: 'list', month: '2025-07' });
    answer = { asOf: '2025-08-01' };
    mockApi(routes());
    renderWithQuery(<SchedulePage />);
    await screen.findAllByTestId('schedule-day');
    expect(lines()).toHaveLength(5);
    expect(screen.queryByRole('button', { name: /before today/ })).not.toBeInTheDocument();
  });

  it('takes in three months, or one, or a year', async () => {
    const user = userEvent.setup();
    mockApi(routes());
    renderWithQuery(<SchedulePage />);
    await user.click(await screen.findByRole('combobox', { name: 'How far' }));
    expect(asked().at(-1)).toContain('months=3');
    await user.click(screen.getByRole('option', { name: '12 months' }));
    await waitFor(() => expect(asked().at(-1)).toContain('months=12'));
    await user.click(screen.getByRole('button', { name: 'The 12 months after' }));
    expect(navigate).toHaveBeenLastCalledWith(
      expect.objectContaining({ search: { view: 'list', months: 12, month: '2026-07' } }),
    );
  });

  it('is the same on a phone, where the month tells each day how much is on it', async () => {
    const user = userEvent.setup();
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
    const ninth = within(table).getByRole('button', { name: 'Jul 9, 2025: 2 entries' });
    // What is written on it is in its name: the day alone, for the number under it is drawn.
    expect(ninth).toHaveTextContent(/^9$/);
    expect(ninth.querySelector('[data-count="2"]')).not.toBeNull();
    await user.click(ninth);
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
    expect(screen.getByText('1 entry, 1 still open.')).toBeInTheDocument();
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
    setSearch({ view: 'month', who: 'mine', kinds: 'deal' });
    mockApi(routes());
    renderWithQuery(<SchedulePage />);
    const empty = await screen.findByTestId('schedule-empty');
    expect(empty).toHaveTextContent('Nothing for you in July 2025');
    await user.click(screen.getByRole('button', { name: 'Show everybody and everything' }));
    expect(await screen.findByRole('table')).toBeInTheDocument();
    expect(navigate).toHaveBeenLastCalledWith(
      expect.objectContaining({ search: { view: 'month' } }),
    );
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

describe('days with nothing on them', () => {
  const ways = async (): Promise<(string | null)[]> =>
    within(await screen.findByTestId('schedule-nearest'))
      .getAllByRole('button')
      .map((button) => button.textContent);
  const PAPERS = 'Next: Quarterly financials for Q1 2025 due, Wednesday, Jul 30, 2025';
  const CALL_DUE = `Next: Capital call of $2.5M, ${POSITION.name}, Saturday, Jul 5, 2025`;

  it.each([
    ['a week', { week: '2025-07-21' }, PAPERS, { week: '2025-07-28' }],
    ['a month', { view: 'month', month: '2025-06' }, CALL_DUE, { view: 'month', month: '2025-07' }],
    ['a list', { view: 'list', month: '2025-03' }, CALL_DUE, { view: 'list', month: '2025-07' }],
  ])('lead on from %s to the next entry', async (_view, search, words, there) => {
    const user = userEvent.setup();
    setSearch(search);
    mockApi(routes());
    renderWithQuery(<SchedulePage />);
    // The line under the title is about the days on screen: the record holds more.
    expect(await screen.findByText('Nothing on these days.')).toBeInTheDocument();
    expect((await ways())[0]).toBe(words);
    // The days themselves, and what is around them: once more, and no further.
    expect(asked()).toHaveLength(2);
    await user.click(screen.getByRole('button', { name: words }));
    expect(navigate).toHaveBeenLastCalledWith(
      expect.objectContaining({ search: there, replace: true }),
    );
    await waitFor(() => expect(screen.queryByTestId('schedule-empty')).not.toBeInTheDocument());
  });

  it('are asked about only when there is nothing on them', async () => {
    setSearch({ week: '2025-07-07' });
    mockApi(routes());
    renderWithQuery(<SchedulePage />);
    await screen.findByRole('table', { name: 'The week of Jul 7 to Jul 13, 2025' });
    expect(asked()).toHaveLength(1);
  });

  it('say what before them is still open, with the way to the first of it', async () => {
    const user = userEvent.setup();
    setSearch({ week: '2025-07-21' });
    mockApi(routes());
    renderWithQuery(<SchedulePage />);
    expect(await ways()).toEqual([PAPERS, '3 entries before these days are still open']);
    await user.click(screen.getByRole('button', { name: /are still open$/ }));
    expect(
      await screen.findByRole('table', { name: 'The week of Jun 30 to Jul 6, 2025' }),
    ).toBeInTheDocument();
  });

  it('speak of one person when only theirs are asked for', async () => {
    setSearch({ week: '2025-07-21', who: 'mine' });
    mockApi(routes());
    renderWithQuery(<SchedulePage />);
    expect(await ways()).toEqual(['1 entry for you before these days is still open']);
    expect(screen.getByTestId('schedule-nearest')).toHaveTextContent(
      'Nothing for you in the months after these days either, up to Mar 31, 2026.',
    );
    expect(screen.getByRole('button', { name: 'Show everybody and everything' })).toBeVisible();
    cleanup();
    setSearch({ week: '2025-07-14', who: PERSON.ops.id, kinds: 'task,team' });
    entries = [...JULY, { ...CALL, on: '2025-07-22', done: false }];
    renderWithQuery(<SchedulePage />);
    expect(await ways()).toEqual([
      `Next for ${PERSON.ops.name}: Weekly call, Tuesday, Jul 22, 2025`,
      `1 entry for ${PERSON.ops.name} before these days is still open`,
    ]);
  });

  it('are the same on a phone', async () => {
    screenIs.narrow = true;
    setSearch({ week: '2025-07-21' });
    mockApi(routes());
    renderWithQuery(<SchedulePage />);
    expect(await ways()).toEqual([PAPERS, '3 entries before these days are still open']);
  });

  it('are on record as nothing only when nothing at all is found', async () => {
    entries = [];
    mockApi(routes());
    renderWithQuery(<SchedulePage />);
    expect(await screen.findByText('Nothing on record.')).toBeInTheDocument();
    expect(screen.getByTestId('schedule-nearest')).toHaveTextContent(
      'Nothing in the months after these days either, up to Mar 31, 2026.',
    );
  });

  it('say no more than that when what is around them cannot be read', async () => {
    setSearch({ week: '2025-07-21' });
    const days = routes()['/api/v1/calendar'] as Extract<
      MockRoutes[string],
      (...asked: never[]) => unknown
    >;
    mockApi(
      routes({
        '/api/v1/calendar': (url, method) =>
          url.searchParams.get('months') === '12'
            ? { status: 403, body: refusalFixture(403, 'Not yours') }
            : days(url, method, null),
      }),
    );
    renderWithQuery(<SchedulePage />);
    await screen.findByTestId('schedule-empty');
    await waitFor(() => expect(asked()).toHaveLength(2));
    await waitFor(() => expect(screen.queryByText(/Looking for/)).not.toBeInTheDocument());
    expect(screen.queryByTestId('schedule-nearest')).not.toBeInTheDocument();
    expect(screen.getByText('Nothing on these days.')).toBeInTheDocument();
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

  it('offers "Add a task" where a week is empty, and adds one without leaving the page', async () => {
    const user = userEvent.setup();
    entries = [];
    mockApi(
      routes({
        '/api/v1/tasks': () => ({ status: 201, body: added }),
      }),
    );
    renderWithQuery(<SchedulePage />);
    const empty = await screen.findByTestId('schedule-empty');
    expect(empty).toHaveTextContent('Nothing from Jun 30 to Jul 6, 2025');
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

  it('offers a reader nothing to add', async () => {
    entries = [];
    mockApi(routes({}, ['viewer']));
    renderWithQuery(<SchedulePage />);
    await screen.findByTestId('schedule-empty');
    expect(screen.queryByRole('button', { name: /^(?:Add|Paste)/ })).not.toBeInTheDocument();
  });

  it('takes rows from Excel, for the days of the portal, and says what came of them', async () => {
    const user = userEvent.setup();
    entries = [];
    mockApi(routes({ '/api/v1/schedule-entries/batch': { status: 201, body: { ids: [id(6)] } } }));
    renderWithQuery(<SchedulePage />);
    await user.click(await screen.findByRole('button', { name: 'Paste from Excel' }));
    fireEvent.change(await screen.findByRole('textbox', { name: 'Rows from your sheet' }), {
      target: { value: 'Date\tWho\tWhat\n7/8\teveryone\tTeam lunch' },
    });
    expect(screen.getByRole('table', { name: 'How each row is read' })).toHaveTextContent(
      'Jul 8, 2025',
    );
    await user.click(await screen.findByRole('button', { name: 'Add 1 entry' }));
    expect(await screen.findByTestId('schedule-status')).toHaveTextContent(
      '1 entry was added to the schedule.',
    );
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });

  const CALL_ROW: ScheduleEntryRow = {
    id: id(6),
    kind: 'meeting',
    title: 'Weekly call',
    firstDay: '2025-07-01',
    lastDay: '2025-07-01',
    startsAt: '09:30',
    endsAt: '10:00',
    place: 'Room 2',
    note: 'Bring the numbers of the week',
    people: [],
    about: null,
    repeats: 'never',
    repeatsUntil: null,
    leftOut: [],
    createdOn: '2025-06-20',
    createdBy: PERSON.ops,
    changedOn: '2025-06-20',
    changedBy: PERSON.ops,
    cancelled: null,
    rowVersion: 1,
  };

  it('opens what the team wrote from the week, the month and the list', async () => {
    const user = userEvent.setup();
    entries = [{ ...CALL, done: false }, AWAY, ...JULY];
    answer = { asOf: '2025-07-01' };
    mockApi(routes({ [`/api/v1/schedule-entries/${id(6)}`]: ok(CALL_ROW) }));
    renderWithQuery(<SchedulePage />);
    for (const view of ['Week', 'Month', 'List']) {
      await user.click(await screen.findByRole('button', { name: view }));
      await user.click((await screen.findAllByRole('button', { name: /Weekly call/ }))[0]!);
      const panel = await screen.findByRole('dialog', { name: 'Weekly call' });
      expect(within(panel).getByText('Bring the numbers of the week')).toBeInTheDocument();
      expect(panel).toHaveTextContent('Jul 1, 2025, 9:30 to 10:00 AM');
      await user.click(within(panel).getByRole('button', { name: 'Close' }));
      await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    }
  });

  it('gives the keyboard the days on screen when the entry it came from is gone', async () => {
    const user = userEvent.setup();
    entries = [{ ...CALL, done: false }, ...JULY];
    answer = { asOf: '2025-07-01' };
    mockApi(
      routes({
        [`/api/v1/schedule-entries/${id(6)}`]: ok(CALL_ROW),
        [`/api/v1/schedule-entries/${id(6)}/commands`]: () => {
          entries = [...JULY];
          return ok({ ...CALL_ROW, cancelled: { on: '2025-07-01', by: PERSON.ops } });
        },
      }),
    );
    renderWithQuery(<SchedulePage />);
    (await screen.findAllByRole('button', { name: /Weekly call/ }))[0]!.focus();
    await user.keyboard('{Enter}');
    await user.click(await screen.findByRole('button', { name: 'Take it off the schedule' }));
    await user.click(screen.getByRole('button', { name: 'Take it off' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(screen.queryByRole('button', { name: /Weekly call/ })).not.toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Jun 30 to Jul 6, 2025' })).toHaveFocus();
  });

  it('gives the keyboard back to the button that opened the form of a task', async () => {
    const user = userEvent.setup();
    mockApi(routes());
    renderWithQuery(<SchedulePage />);
    (await screen.findByRole('button', { name: 'Add a task' })).focus();
    await user.keyboard('{Enter}');
    expect(within(screen.getByTestId('schedule-add')).getByLabelText(/^What/)).toHaveFocus();
    screen.getByRole('button', { name: 'Cancel' }).focus();
    await user.keyboard('{Enter}');
    expect(screen.getByRole('button', { name: 'Add a task' })).toHaveFocus();
  });

  it('adds something of the team’s own, which begins today or on the first day on screen', async () => {
    const user = userEvent.setup();
    entries = [];
    mockApi(
      routes({
        '/api/v1/schedule-entries': () => ({ status: 201, body: CALL_ROW }),
      }),
    );
    renderWithQuery(<SchedulePage />);
    await screen.findByTestId('schedule-empty');
    expect(screen.getAllByRole('button', { name: 'Add to the schedule' })).toHaveLength(2);
    await user.click(screen.getAllByRole('button', { name: 'Add to the schedule' })[0]!);
    let form = await screen.findByRole('form', { name: 'Add to the schedule' });
    // It begins at its first field: what is typed before would go there.
    await waitFor(() => expect(within(form).getByRole('combobox', { name: 'Kind' })).toHaveFocus());
    expect(within(form).getByLabelText(/^From/)).toHaveValue('2025-07-02');
    await user.type(within(form).getByLabelText(/^What/), 'Weekly call');
    await user.click(
      within(screen.getByRole('dialog')).getByRole('button', { name: 'Add to the schedule' }),
    );
    expect(await screen.findByTestId('schedule-status')).toHaveTextContent(
      '"Weekly call" was added: Jul 1, 2025, 9:30 to 10:00 AM, for the whole team.',
    );
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    await user.click(screen.getByRole('button', { name: 'The week after' }));
    await screen.findByText('Nothing from Jul 7 to Jul 13, 2025');
    await user.click(screen.getAllByRole('button', { name: 'Add to the schedule' })[0]!);
    form = await screen.findByRole('form', { name: 'Add to the schedule' });
    expect(within(form).getByLabelText(/^From/)).toHaveValue('2025-07-07');
  });

  it('begins nothing before the portal has said which day it is', async () => {
    const user = userEvent.setup();
    mockApi(routes());
    const answers = vi.mocked(globalThis.fetch).getMockImplementation()!;
    let say = (): void => undefined;
    const isSaid = new Promise<void>((resolve) => {
      say = resolve;
    });
    vi.mocked(globalThis.fetch).mockImplementation(async (input, init) => {
      const answered = await answers(input, init);
      if (typeof input === 'string' && input.startsWith('/api/v1/calendar')) await isSaid;
      return answered;
    });
    renderWithQuery(<SchedulePage />);
    await waitFor(() => expect(asked()).not.toHaveLength(0));
    // Who the reader is and who is on the team is there by now: only the days are not.
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(screen.queryByRole('button', { name: /^(?:Add|Paste)/ })).not.toBeInTheDocument();
    say();
    await user.click(await screen.findByRole('button', { name: 'Add to the schedule' }));
    const form = await screen.findByRole('form', { name: 'Add to the schedule' });
    expect(within(form).getByLabelText(/^From/)).toHaveValue('2025-07-02');
  });

  it('puts what is shown and still open into a calendar file, and says what is in it', async () => {
    const user = userEvent.setup();
    setSearch({ view: 'month', kinds: 'notice,task,team' });
    entries = [{ ...CALL, done: false }, AWAY, ...JULY];
    mockApi(routes());
    renderWithQuery(<SchedulePage />);
    await user.click(await screen.findByRole('button', { name: 'Calendar file' }));
    expect(downloads).toHaveLength(1);
    const [file] = downloads;
    expect(file).toMatchObject({
      name: 'calendar-2025-07.ics',
      type: 'text/calendar;charset=utf-8',
    });
    expect(file?.text.match(/BEGIN:VEVENT/g)).toHaveLength(5);
    // What somebody typed for the portal and what is to be paid stay in it.
    expect(file?.text).not.toMatch(/budget|customers|2\.5M/);
    // What the team wrote for its schedule is there, by the hours of the portal's own zone: half
    // past nine in the summer of Chicago.
    expect(file?.text).toMatch(/DTSTART:20250701T143000Z\r\nDTEND:20250701T150000Z/);
    expect(file?.text).toContain('SUMMARY:Weekly call\r\nLOCATION:Room 2');
    expect(file?.text).toContain(`SUMMARY:Away (${PERSON.ops.name})`);
    expect(screen.getByTestId('schedule-status')).toHaveTextContent(
      'Download started: calendar-2025-07.ics. It holds the 5 entries still open',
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
