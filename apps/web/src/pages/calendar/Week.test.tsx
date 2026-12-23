import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { CalendarEntry } from '@pb/contracts';
import { PERSON } from '../../test/fixtures-valuations.js';
import { calendarEntry } from './fixtures.js';
import { Week } from './Week.js';

vi.mock('@tanstack/react-router', async () => {
  const { routerMock } = await import('../../test/router-mock.js');
  return routerMock();
});

/** The week of June 30 to July 6, 2025, read on its Wednesday. */
const MONDAY = '2025-06-30';
const TODAY = '2025-07-02';
const ENTRY = '0197a000-0000-7000-8000-0000000000b1';

const team = (entry: NonNullable<Parameters<typeof calendarEntry>[0]>) =>
  calendarEntry({
    kind: 'team',
    what: 'meeting',
    id: ENTRY,
    about: null,
    outside: null,
    wholeTeam: (entry.people ?? []).length === 0,
    key: `team:${entry.id ?? ENTRY}:${entry.on ?? ''}`,
    ...entry,
    facts: { text: 'Weekly call', ...entry.facts },
  });
const CALL = team({ on: '2025-07-01', startsAt: '09:30', endsAt: '10:00', place: 'Room 2' });
const AWAY = team({
  id: '0197a000-0000-7000-8000-0000000000b2',
  what: 'away',
  on: '2025-07-03',
  until: '2025-07-08',
  people: [PERSON.deal.id],
  facts: { text: null },
});
const NOTICE = calendarEntry({ on: '2025-07-02' });

const show = (entries: readonly CalendarEntry[], person: string | null = null) => {
  const onOpen = vi.fn();
  render(
    <Week
      entries={entries}
      monday={MONDAY}
      person={person}
      readers={{ me: PERSON.ops.id, team: [PERSON.deal, PERSON.ops], today: TODAY, onOpen }}
    />,
  );
  return onOpen;
};

/** Every row of a person as its cells, each with the columns it takes and what it says. */
const rowsOf = (name: RegExp): [number, string][][] => {
  const head = screen.getByRole('rowheader', { name });
  const body = head.closest('tbody')!;
  return within(body)
    .getAllByRole('row')
    .map((row) =>
      within(row)
        .getAllByRole('cell')
        .map((cell) => [(cell as HTMLTableCellElement).colSpan, cell.textContent ?? '']),
    );
};
/** Seven days and no more, whatever bars a line holds. */
const widthOf = (row: [number, string][]): number => row.reduce((sum, [span]) => sum + span, 0);

describe('the week of the team', () => {
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it('is a table of people and days, with today marked', () => {
    show([CALL, AWAY, NOTICE]);
    const table = screen.getByRole('table', { name: 'The week of Jun 30 to Jul 6, 2025' });
    const heads = within(table).getAllByRole('columnheader');
    expect(heads.map((head) => head.textContent)).toEqual([
      'For whom',
      'Monday Jun 30',
      'Tuesday Jul 1',
      'Wednesday Jul 2, today',
      'Thursday Jul 3',
      'Friday Jul 4',
      'Saturday Jul 5',
      'Sunday Jul 6',
    ]);
    expect(heads.filter((head) => head.getAttribute('aria-current') === 'date')).toEqual([
      heads[3],
    ]);
    // The whole team first, then the reader, then the others.
    expect(
      within(table)
        .getAllByRole('rowheader')
        .map((head) => head.textContent),
    ).toEqual(['The whole team and what is due', `${PERSON.ops.name} (you)`, PERSON.deal.name]);
  });

  it('puts each entry in its row and under its day, and days away across', () => {
    show([CALL, AWAY, NOTICE]);
    const [ofTeam] = rowsOf(/The whole team/);
    expect(ofTeam?.[1]?.[1]).toContain('9:30 to 10:00 AM Weekly call');
    expect(ofTeam?.[1]?.[1]).toContain('Room 2');
    expect(ofTeam?.[2]?.[1]).toContain('Capital call of $2.5M');
    // Away from Thursday to the Tuesday after: a bar over the four days of this week.
    const away = rowsOf(new RegExp(PERSON.deal.name));
    expect(away).toHaveLength(1);
    expect(away[0]?.at(-1)).toEqual([4, 'Away until Jul 8']);
    for (const row of [...away, ...rowsOf(/you/), ...rowsOf(/The whole team/)])
      expect(widthOf(row)).toBe(7);
  });

  it('has the row of one person alone, and names nobody as gone who is only not shown', () => {
    show([CALL, { ...AWAY, people: [PERSON.deal.id, PERSON.ops.id] }], PERSON.deal.id);
    expect(screen.getAllByRole('rowheader').map((head) => head.textContent)).toEqual([
      'The whole team',
      PERSON.deal.name,
    ]);
  });

  it('says what is still open once its day has passed', () => {
    show([{ ...NOTICE, on: '2025-07-01' }, NOTICE, CALL]);
    const [ofTeam] = rowsOf(/The whole team/);
    expect(ofTeam?.[1]?.[1]).toMatch(/Capital call of \$2\.5M .*, still open/);
    expect(ofTeam?.[2]?.[1]).not.toContain('still open');
  });

  it('opens what the team wrote on the day that was chosen, and leads to a record otherwise', async () => {
    const user = userEvent.setup();
    const onOpen = show([CALL, AWAY, NOTICE]);
    await user.click(screen.getByRole('button', { name: /Weekly call/ }));
    expect(onOpen).toHaveBeenLastCalledWith({ id: ENTRY, on: '2025-07-01' });
    // A bar opens the time it is a part of, by the day that time begins.
    await user.click(screen.getByRole('button', { name: /^Away/ }));
    expect(onOpen).toHaveBeenLastCalledWith({ id: AWAY.id, on: '2025-07-03' });
    expect(screen.getByRole('link', { name: /Capital call/ })).toHaveAttribute(
      'href',
      `/capital-activity/${NOTICE.id ?? ''}`,
    );
  });

  it('is reached with Tab, one entry after another', async () => {
    const user = userEvent.setup();
    show([CALL, AWAY, NOTICE]);
    const reached: (string | null)[] = [];
    for (let presses = 0; presses < 3; presses += 1) {
      await user.tab();
      reached.push(document.activeElement?.textContent ?? null);
    }
    expect(reached[0]).toContain('Weekly call');
    expect(reached[1]).toContain('Capital call');
    expect(reached[2]).toContain('Away');
  });

  it('is one day after another on a phone, today first, with for whom each thing is', async () => {
    const user = userEvent.setup();
    vi.stubGlobal('matchMedia', () => ({
      matches: true,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    }));
    show([CALL, AWAY]);
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
    expect(screen.getAllByRole('heading', { level: 3 })[0]).toHaveTextContent('Wednesday, Jul 2');
    await user.click(screen.getByRole('button', { name: 'Show the days before today' }));
    const days = screen.getAllByRole('heading', { level: 3 });
    expect(days.map((day) => day.textContent)).toEqual([
      'Monday, Jun 30',
      'Tuesday, Jul 1',
      'Wednesday, Jul 2 Today',
      'Thursday, Jul 3',
      'Friday, Jul 4',
      'Saturday, Jul 5',
      'Sunday, Jul 6',
    ]);
    const on = (day: number): string => days[day]?.closest('section')?.textContent ?? '';
    expect(on(0)).toContain('Nothing');
    expect(on(1)).toContain('The whole team, Room 2');
    expect(on(3)).toContain(`${PERSON.deal.name}, until Jul 8`);
    expect(on(4)).toContain('since Jul 3, until Jul 8');
  });
});
