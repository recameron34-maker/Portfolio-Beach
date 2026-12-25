import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, screen, within } from '@testing-library/react';
import { failing, mockApi, ok } from '../../test/api-mock.js';
import type { MockResponse } from '../../test/api-mock.js';
import {
  opportunityBoardRows,
  opportunityPageFixture,
  PIPE_PATHS,
} from '../../test/fixtures-pipeline.js';
import { renderWithQuery } from '../../test/render.js';
import { calendarEntry, calendarPage } from '../calendar/fixtures.js';
import { DEAL, TODAY, workLine, workPage } from '../work/fixtures.js';
import { ComingCard, DealsCard, WaitingCard } from './MoreCards.js';

vi.mock('@tanstack/react-router', async () =>
  (await import('../../test/router-mock.js')).routerMockWithSearch(),
);

/** The rows of a card: what each leads to, and everything it says. */
const rowsOf = (card: HTMLElement): { to: string | null; says: string }[] =>
  within(card)
    .getAllByRole('listitem')
    .map((row) => ({
      to: within(row).queryByRole('link')?.getAttribute('href') ?? null,
      says: row.textContent,
    }));

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], now: new Date(`${TODAY}T15:00:00Z`) });
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('Waiting for you', () => {
  const answers = (answer: MockResponse): void =>
    mockApi({ [`/api/v1/work?who=mine&on=${TODAY}`]: answer });

  it('lists what My work lists first, each with its day, and leads there for the rest', async () => {
    const lines = Array.from({ length: 8 }, (_, i) =>
      workLine({
        key: `task:${String(i)}`,
        kind: 'task',
        step: 'finish_task',
        id: `0197a000-0000-7000-8000-00000000010${String(i)}`,
        about: DEAL,
        facts: { text: `Read the terms ${String(i + 1)}` },
        due: i === 0 ? '2025-06-20' : `2025-07-0${String(i)}`,
        when: i === 0 ? 'overdue' : 'this_week',
      }),
    );
    answers(ok(workPage(lines)));
    renderWithQuery(<WaitingCard />);
    const card = await screen.findByTestId('home-waiting');
    await within(card).findByText('Read the terms 1');
    const rows = rowsOf(card);
    expect(rows).toHaveLength(6);
    expect(rows[0]?.to).toBe(`/pipeline/${DEAL.id}`);
    expect(rows[0]?.says).toBe('Read the terms 1Trial Maple ServicesOverdue by 10 days');
    expect(card).toHaveTextContent('8 items wait for you, 1 overdue.');
    expect(within(card).getByRole('link', { name: 'Open My work' })).toHaveAttribute(
      'href',
      '/work',
    );
  });

  it('says when nothing waits, and when the list cannot be read', async () => {
    answers(ok(workPage([])));
    renderWithQuery(<WaitingCard />);
    expect(await screen.findByText('Nothing waits for you')).toBeInTheDocument();
    cleanup();
    answers(failing(501, '/api/v1/work'));
    renderWithQuery(<WaitingCard />);
    expect(await screen.findByTestId('home-waiting-unavailable')).toBeInTheDocument();
  });
});

describe('Coming up', () => {
  const answers = (answer: MockResponse): void =>
    mockApi({ [`/api/v1/calendar?months=2&on=${TODAY}`]: answer });

  it('lists what is next from today on, without what is done or over', async () => {
    const page = calendarPage([
      calendarEntry({ key: 'over', on: '2025-06-12' }),
      calendarEntry({ key: 'paid', on: '2025-07-01', done: true }),
      calendarEntry({
        key: 'trip',
        kind: 'team',
        what: 'travel',
        on: '2025-06-29',
        until: '2025-07-02',
        about: null,
        facts: { text: 'Visit to a manager' },
      }),
      ...Array.from({ length: 7 }, (_, i) =>
        calendarEntry({ key: `call ${String(i)}`, on: `2025-07-1${String(i)}` }),
      ),
    ]);
    answers(ok(page));
    renderWithQuery(<ComingCard />);
    const card = await screen.findByTestId('home-coming');
    await within(card).findByText('Visit to a manager');
    const rows = rowsOf(card);
    expect(rows).toHaveLength(6);
    // What the team wrote itself opens on the schedule, in the week of it.
    expect(rows[0]?.to).toBe('/schedule?week=2025-06-23');
    expect(rows[0]?.says).toMatch(/^Visit to a manager.*Until Jul 2, 2025Jun 29, 2025$/);
    expect(rows[1]?.to).toBe('/capital-activity/0197a000-0000-7000-8000-0000000000a1');
    expect(rows[1]?.says).toMatch(/Trial Cedar Holdings.*Jul 10, 2025$/);
    expect(card).toHaveTextContent('2 more by the end of July 2025.');
    expect(within(card).getByRole('link', { name: 'Open the team schedule' })).toHaveAttribute(
      'href',
      '/schedule',
    );
  });

  it('says when nothing is ahead, and when the schedule cannot be read', async () => {
    answers(ok(calendarPage([calendarEntry({ on: '2025-06-12' })])));
    renderWithQuery(<ComingCard />);
    expect(await screen.findByText('Nothing is ahead by the end of July 2025')).toBeInTheDocument();
    cleanup();
    answers(failing(501, '/api/v1/calendar'));
    renderWithQuery(<ComingCard />);
    expect(await screen.findByTestId('home-coming-unavailable')).toBeInTheDocument();
  });
});

describe('Deals in progress', () => {
  const answers = (answer: MockResponse): void => mockApi({ [PIPE_PATHS.board]: answer });

  it('lists the deals that are due first with their stage, and counts all in progress', async () => {
    const rows = opportunityBoardRows().map((row) =>
      row.name === 'Project Cove'
        ? {
            ...row,
            due: {
              what: 'close' as const,
              on: '2025-07-04',
              state: 'due_soon' as const,
              isParked: false,
            },
          }
        : row,
    );
    answers(ok(opportunityPageFixture(rows)));
    renderWithQuery(<DealsCard />);
    const card = await screen.findByTestId('home-deals');
    await within(card).findByText('Project Cove');
    const lines = rowsOf(card);
    expect(lines).toHaveLength(6);
    expect(lines[0]?.says).toBe(
      'Project CoveClosing. Kelpwood Capital PartnersExpected to close Jul 4, 2025',
    );
    expect(lines[0]?.to).toMatch(/^\/pipeline\/[0-9a-f-]+$/);
    // The closed deal and the passed one are in progress no longer.
    expect(card).not.toHaveTextContent('Project Harbor');
    expect(card).not.toHaveTextContent('Project Dusk');
    expect(card).toHaveTextContent('7 deals in progress.');
    expect(within(card).getByRole('link', { name: 'Open the pipeline' })).toHaveAttribute(
      'href',
      '/pipeline',
    );
  });

  it('says when no deal is in progress, and when the pipeline cannot be read', async () => {
    answers(ok(opportunityPageFixture([])));
    renderWithQuery(<DealsCard />);
    expect(await screen.findByText('No deal is in progress')).toBeInTheDocument();
    cleanup();
    answers(failing(501, '/api/v1/opportunities'));
    renderWithQuery(<DealsCard />);
    expect(await screen.findByTestId('home-deals-unavailable')).toBeInTheDocument();
  });
});
