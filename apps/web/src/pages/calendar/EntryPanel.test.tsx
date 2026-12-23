import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { CalendarEntry, Principal, ScheduleEntryRow } from '@pb/contracts';
import { mockApi, ok } from '../../test/api-mock.js';
import type { MockRoutes } from '../../test/api-mock.js';
import {
  PERSON,
  refusalFixture,
  rolePrincipal,
  sentPosts,
} from '../../test/fixtures-valuations.js';
import { renderWithQuery } from '../../test/render.js';
import { POSITION } from '../work/fixtures.js';
import { EntryPanel } from './EntryPanel.js';
import { calendarEntry, calendarPage } from './fixtures.js';

const env = vi.hoisted(() => ({ previewMode: false, privateMode: false }));
vi.mock('../../app/env.js', () => env);
vi.mock('@tanstack/react-router', async () => {
  const { routerMock } = await import('../../test/router-mock.js');
  return routerMock();
});

const ENTRY = '0197a000-0000-7000-8000-0000000000b1';
const DAY = '2025-07-08';

const entry = (over: Partial<ScheduleEntryRow> = {}): ScheduleEntryRow => ({
  id: ENTRY,
  kind: 'meeting',
  title: 'Weekly call',
  firstDay: '2025-07-01',
  lastDay: '2025-07-01',
  startsAt: '09:30',
  endsAt: '10:00',
  place: 'Room 2',
  note: 'Bring the list.',
  about: null,
  people: [PERSON.deal],
  repeats: 'weekly',
  repeatsUntil: null,
  leftOut: ['2025-07-15'],
  cancelled: null,
  createdOn: '2025-06-20',
  createdBy: PERSON.ops,
  changedOn: '2025-06-20',
  changedBy: PERSON.ops,
  rowVersion: 1,
  ...over,
});

let kept: ScheduleEntryRow;
let inCalendar: CalendarEntry[];
const routes = (more: MockRoutes = {}, roles: Principal['roles'] = ['operations']): MockRoutes => ({
  '/api/v1/auth/me': ok(rolePrincipal(roles)),
  '/api/v1/people': ok({ items: [PERSON.ops, PERSON.deal] }),
  '/api/v1/calendar': () => ok(calendarPage(inCalendar)),
  [`/api/v1/schedule-entries/${ENTRY}`]: () => ok(kept),
  [`/api/v1/schedule-entries/${ENTRY}/commands`]: () => ok(kept),
  '/api/v1/schedule-entries': () => ({ status: 201, body: kept }),
  ...more,
});

const open = (id: string | null, on = DAY) => {
  const onSaid = vi.fn();
  const onClosed = vi.fn();
  renderWithQuery(<EntryPanel opened={{ id, on }} onSaid={onSaid} onClosed={onClosed} />);
  return { onSaid, onClosed };
};
/** The form of a new one, once it has put the focus on its first field: what is typed before goes there. */
const newForm = async (): Promise<void> => {
  const form = await screen.findByRole('form', { name: 'Add to the schedule' });
  await waitFor(() => expect(within(form).getByRole('combobox', { name: 'Kind' })).toHaveFocus());
};
/** The value of a date or an hour set at once, as a picker does. */
const set = async (label: RegExp | string, value: string): Promise<void> => {
  const user = userEvent.setup();
  const field = screen.getByLabelText(label);
  await user.clear(field);
  await user.type(field, value);
};
const choose = async (label: string, option: string, role = 'option'): Promise<void> => {
  const user = userEvent.setup();
  await user.click(screen.getByRole('combobox', { name: label }));
  await user.click(await screen.findByRole(role, { name: option }));
};
/** A list that takes several is a menu of boxes to tick. */
const chooseWhom = (option: string): Promise<void> =>
  choose('For whom', option, 'menuitemcheckbox');

describe('an entry of the team', () => {
  beforeEach(() => {
    kept = entry();
    inCalendar = [];
    env.privateMode = false;
  });
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('is read in the panel: when, how often, for whom, where, its note and what is left out', async () => {
    mockApi(routes({}, ['viewer']));
    open(ENTRY);
    const panel = await screen.findByRole('dialog', { name: 'Weekly call' });
    const facts = await within(panel).findByRole('table', { name: 'What the schedule says of it' });
    expect(facts).toHaveTextContent('Jul 8, 2025, 9:30 to 10:00 AM');
    expect(facts).toHaveTextContent('Every week, first on Jul 1, 2025');
    expect(facts).toHaveTextContent(PERSON.deal.name);
    expect(facts).toHaveTextContent('Room 2');
    expect(facts).toHaveTextContent('Bring the list.');
    expect(within(panel).getByRole('list')).toHaveTextContent('Jul 15, 2025');
    // A reader reads it and is offered nothing they could not do.
    expect(
      within(panel)
        .getAllByRole('button')
        .map((button) => button.getAttribute('aria-label') ?? button.textContent),
    ).toEqual(['Close']);
  });

  it('is added for the people chosen, with everything that was said of it', async () => {
    const user = userEvent.setup();
    mockApi(routes());
    const { onSaid, onClosed } = open(null);
    await screen.findByRole('dialog', { name: 'Add to the schedule' });
    await newForm();
    await user.type(screen.getByLabelText(/^What/), 'Site visit');
    await choose('Kind', 'Travel');
    expect(screen.getByLabelText(/^From/)).toHaveValue(DAY);
    await set(/^Starts at/, '09:30');
    await chooseWhom(PERSON.deal.name);
    await user.type(screen.getByLabelText(/^Place/), 'Lisbon');
    kept = entry({ kind: 'travel', title: 'Site visit', firstDay: DAY, lastDay: DAY });
    await user.click(screen.getByRole('button', { name: 'Add to the schedule' }));
    await waitFor(() => expect(onSaid).toHaveBeenCalled());
    expect(sentPosts()).toEqual([
      [
        '/api/v1/schedule-entries',
        {
          kind: 'travel',
          title: 'Site visit',
          firstDay: DAY,
          lastDay: DAY,
          startsAt: '09:30',
          endsAt: null,
          place: 'Lisbon',
          note: null,
          // Their own, as a new one begins, and the one who was ticked.
          people: [PERSON.ops.id, PERSON.deal.id],
          repeats: 'never',
          repeatsUntil: null,
          about: null,
        },
      ],
    ]);
    expect(onSaid.mock.calls[0]?.[0]).toBe('good');
    expect(onSaid.mock.calls[0]?.[1]).toContain('"Site visit" was added');
    await waitFor(() => expect(onClosed).toHaveBeenCalled());
  });

  it('asks for no reason of time away and says so', async () => {
    const user = userEvent.setup();
    mockApi(routes());
    const { onSaid } = open(null);
    await newForm();
    await choose('Kind', 'Time away');
    expect(screen.getByText(/No reason is needed/)).toBeInTheDocument();
    // Nobody is asked where they are, nor which record it is about.
    expect(screen.queryByLabelText(/^Place/)).not.toBeInTheDocument();
    expect(screen.queryByLabelText(/^About/)).not.toBeInTheDocument();
    kept = entry({ kind: 'away', title: null });
    await user.click(screen.getByRole('button', { name: 'Add to the schedule' }));
    await waitFor(() => expect(onSaid).toHaveBeenCalled());
    expect(sentPosts()[0]?.[1]).toMatchObject({ kind: 'away', title: null });
  });

  it('says what is missing under its field and keeps what was typed', async () => {
    const user = userEvent.setup();
    mockApi(routes());
    const { onSaid } = open(null);
    await newForm();
    await set(/^To/, '2025-07-01');
    await user.click(screen.getByRole('button', { name: 'Add to the schedule' }));
    expect(await screen.findByText('Say what it is.')).toBeInTheDocument();
    expect(screen.getByText('The last day is before the first.')).toBeInTheDocument();
    expect(screen.getByText('Nothing was saved: 2 fields need another look.')).toBeInTheDocument();
    expect(screen.getByLabelText(/^What/)).toHaveFocus();
    expect(sentPosts()).toEqual([]);
    expect(onSaid).not.toHaveBeenCalled();
  });

  it('says who is away then before it is saved, and saves it all the same', async () => {
    const user = userEvent.setup();
    inCalendar = [
      calendarEntry({
        kind: 'team',
        what: 'away',
        id: '0197a000-0000-7000-8000-0000000000b2',
        about: null,
        outside: null,
        on: '2025-07-07',
        until: '2025-07-09',
        people: [PERSON.deal.id],
        facts: { text: null },
      }),
    ];
    mockApi(routes());
    const { onSaid } = open(null);
    await newForm();
    await user.type(screen.getByLabelText(/^What/), 'Weekly call');
    // It begins as something of the reader's own, and they are not away.
    expect(screen.getByRole('combobox', { name: 'For whom' })).toHaveTextContent(
      `${PERSON.ops.name} (you)`,
    );
    expect(screen.queryByTestId('entry-away')).not.toBeInTheDocument();
    await chooseWhom(PERSON.deal.name);
    expect(await screen.findByTestId('entry-away')).toHaveTextContent(
      `${PERSON.deal.name} is away on Jul 8, 2025. You can save it all the same.`,
    );
    await user.click(screen.getByRole('button', { name: 'Add to the schedule' }));
    await waitFor(() => expect(onSaid).toHaveBeenCalled());
  });

  it('is changed on every day it comes, which the form says, with the version it was read at', async () => {
    const user = userEvent.setup();
    mockApi(routes());
    const { onSaid } = open(ENTRY);
    await user.click(await screen.findByRole('button', { name: 'Change' }));
    expect(await screen.findByTestId('entry-every-day')).toHaveTextContent(
      'Every week: what you change here changes on every day it comes.',
    );
    await user.clear(screen.getByLabelText(/^Place/));
    kept = entry({ place: null, rowVersion: 2 });
    await user.click(screen.getByRole('button', { name: 'Save changes' }));
    await waitFor(() => expect(onSaid).toHaveBeenCalled());
    expect(sentPosts()).toMatchObject([
      [
        `/api/v1/schedule-entries/${ENTRY}/commands`,
        { command: 'change', title: 'Weekly call', firstDay: '2025-07-01', place: null },
      ],
    ]);
    const [, init] = vi
      .mocked(globalThis.fetch)
      .mock.calls.find(([, sent]) => sent?.method === 'POST')!;
    expect(new Headers(init?.headers).get('if-match')).toBe('"1"');
  });

  it('leaves out the day that was opened, and puts one back', async () => {
    const user = userEvent.setup();
    mockApi(routes());
    const { onSaid } = open(ENTRY);
    await user.click(await screen.findByRole('button', { name: 'Leave out Jul 8, 2025' }));
    await waitFor(() =>
      expect(onSaid).toHaveBeenCalledWith(
        'good',
        '"Weekly call" is left out on Jul 8, 2025. Its other days stay.',
      ),
    );
    cleanup();
    open(ENTRY);
    await user.click(await screen.findByRole('button', { name: 'Put back Jul 15, 2025' }));
    await waitFor(() =>
      expect(sentPosts().map(([, body]) => body)).toEqual([
        { command: 'leave_out', day: '2025-07-08' },
        { command: 'put_back', day: '2025-07-15' },
      ]),
    );
  });

  it('is taken off only after it was asked about, on every day it comes', async () => {
    const user = userEvent.setup();
    mockApi(routes());
    const { onSaid } = open(ENTRY);
    await user.click(await screen.findByRole('button', { name: 'Take it off the schedule' }));
    expect(screen.getByText(/on every day it comes/)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Keep it' }));
    expect(sentPosts()).toEqual([]);
    await user.click(screen.getByRole('button', { name: 'Take it off the schedule' }));
    await user.click(screen.getByRole('button', { name: 'Take it off' }));
    await waitFor(() =>
      expect(onSaid).toHaveBeenCalledWith('good', '"Weekly call" is off the schedule.'),
    );
    expect(sentPosts().map(([, body]) => body)).toEqual([{ command: 'cancel' }]);
  });

  it('keeps what was typed when somebody else was first, and saves over theirs on the next try', async () => {
    const user = userEvent.setup();
    let tries = 0;
    mockApi(
      routes({
        [`/api/v1/schedule-entries/${ENTRY}/commands`]: () => {
          tries += 1;
          if (tries > 1) return ok(kept);
          kept = entry({ place: 'Room 7', rowVersion: 2 });
          return { status: 412, body: { ...refusalFixture(409, 'Changed'), status: 412 } };
        },
      }),
    );
    const { onSaid } = open(ENTRY);
    await user.click(await screen.findByRole('button', { name: 'Change' }));
    await user.type(await screen.findByLabelText(/^What/), ' of the team');
    await user.click(screen.getByRole('button', { name: 'Save changes' }));
    expect(await screen.findByText(/Somebody changed this first/)).toBeInTheDocument();
    expect(screen.getByLabelText(/^What/)).toHaveValue('Weekly call of the team');
    expect(onSaid).not.toHaveBeenCalled();
    await user.click(screen.getByRole('button', { name: 'Save changes' }));
    await waitFor(() => expect(onSaid).toHaveBeenCalled());
    const versions = vi
      .mocked(globalThis.fetch)
      .mock.calls.filter(([, sent]) => sent?.method === 'POST')
      .map(([, sent]) => new Headers(sent?.headers).get('if-match'));
    expect(versions).toEqual(['"1"', '"2"']);
  });

  it('shows what the API refuses under the field it names', async () => {
    const user = userEvent.setup();
    mockApi(
      routes({
        '/api/v1/schedule-entries': {
          status: 400,
          body: {
            ...refusalFixture(422, 'Invalid body'),
            status: 400,
            errors: [{ path: 'repeats', message: 'It comes again before it is over.' }],
          },
        },
      }),
    );
    open(null);
    await newForm();
    await user.type(screen.getByLabelText(/^What/), 'Weekly call');
    await user.click(screen.getByRole('button', { name: 'Add to the schedule' }));
    expect(await screen.findByText('It comes again before it is over.')).toBeInTheDocument();
    expect(screen.getByLabelText(/^What/)).toHaveValue('Weekly call');
  });

  it('asks before what was typed is lost', async () => {
    const user = userEvent.setup();
    mockApi(routes());
    const { onClosed } = open(null);
    await newForm();
    await user.type(screen.getByLabelText(/^What/), 'Weekly call');
    await user.click(screen.getByRole('button', { name: 'Close' }));
    expect(await screen.findByText('What you typed is not saved.')).toBeInTheDocument();
    expect(onClosed).not.toHaveBeenCalled();
    expect(screen.getByLabelText(/^What/)).toHaveValue('Weekly call');
  });

  it('names the record it is about and leads to it, and that never changes', async () => {
    const user = userEvent.setup();
    kept = entry({ about: POSITION, repeats: 'never', leftOut: [], firstDay: DAY, lastDay: DAY });
    mockApi(routes());
    open(ENTRY);
    expect(await screen.findByRole('link', { name: POSITION.name })).toHaveAttribute(
      'href',
      expect.stringContaining(POSITION.id),
    );
    await user.click(screen.getByRole('button', { name: 'Change' }));
    expect(await screen.findByLabelText(/^About/)).toHaveAttribute('readonly');
    // It comes once, so nothing is said of other days.
    expect(screen.queryByTestId('entry-every-day')).not.toBeInTheDocument();
  });
});
