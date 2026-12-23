import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { CalendarEntry } from '@pb/contracts';
import { mockApi, ok } from '../../test/api-mock.js';
import type { MockRoutes } from '../../test/api-mock.js';
import { PERSON, refusalFixture, sentPosts } from '../../test/fixtures-valuations.js';
import { renderWithQuery } from '../../test/render.js';
import { calendarEntry, calendarPage } from './fixtures.js';
import { PastePanel } from './PastePanel.js';

const env = vi.hoisted(() => ({ previewMode: false, privateMode: false }));
vi.mock('../../app/env.js', () => env);

const TODAY = '2025-06-30';
const BATCH = '/api/v1/schedule-entries/batch';
const ID = '0197a000-0000-7000-8000-0000000000b1';

let there: CalendarEntry[];
const routes = (more: MockRoutes = {}): MockRoutes => ({
  '/api/v1/calendar': () => ok(calendarPage(there)),
  [BATCH]: () => ({ status: 201, body: { ids: [ID, ID] } }),
  ...more,
});
const open = () => {
  const onSaid = vi.fn();
  const onClosed = vi.fn();
  renderWithQuery(
    <PastePanel
      team={[PERSON.ops, PERSON.deal]}
      today={TODAY}
      onSaid={onSaid}
      onClosed={onClosed}
    />,
  );
  return { onSaid, onClosed };
};
const box = () => screen.getByRole('textbox', { name: 'Rows from your sheet' });
/** What a copied range puts into the box at once. */
const paste = (...lines: string[]): void => {
  fireEvent.change(box(), { target: { value: lines.join('\r\n') } });
};
const button = (name: string | RegExp) => screen.findByRole('button', { name });
const comesOf = (): (string | null)[] =>
  within(screen.getByRole('table', { name: 'How each row is read' }))
    .getAllByRole('row')
    .slice(1)
    .map((row) => within(row).getAllByRole('cell')[0]?.textContent ?? null);
/** The bodies that were sent to add rows. */
const sent = (): unknown[] => sentPosts().flatMap(([url, body]) => (url === BATCH ? [body] : []));
/** What the API answers to a row it does not take. */
const refused = (path: string, message: string) => ({
  status: 400,
  body: { ...refusalFixture(422, 'Invalid body'), status: 400, errors: [{ path, message }] },
});

const HEADINGS = 'First day\tLast day\tWho\tWhat\tPlace';
const VISIT = `7/8/2025\t7/9/2025\t${PERSON.deal.name}\tSite visit\tLisbon`;
const LUNCH = '7/11/2025\t\teveryone\tTeam lunch\t';
/** The lunch, on the schedule already. */
const LUNCH_THERE = calendarEntry({
  kind: 'team',
  what: 'meeting',
  on: '2025-07-11',
  wholeTeam: true,
  facts: { text: 'Team lunch' },
});

beforeEach(() => {
  there = [];
});
afterEach(cleanup);

describe('rows pasted from Excel', () => {
  it('are shown as they are read, and added in one request', async () => {
    mockApi(routes());
    const { onSaid, onClosed } = open();
    paste(HEADINGS, VISIT, LUNCH);
    expect(await screen.findByText('2 rows can be added.')).toBeInTheDocument();
    const table = screen.getByRole('table', { name: 'How each row is read' });
    const [, visit, lunch] = within(table).getAllByRole('row');
    expect(visit?.textContent).toBe(
      `2Will be addedJul 8, 2025 to Jul 9, 2025Site visitTravel, Lisbon${PERSON.deal.name}`,
    );
    expect(lunch?.textContent).toBe('3Will be addedJul 11, 2025Team lunchMeetingThe whole team');

    await userEvent.click(await button('Add 2 entries'));
    await waitFor(() => expect(onClosed).toHaveBeenCalled());
    expect(onSaid).toHaveBeenCalledWith('good', '2 entries were added to the schedule.');
    expect(sent()).toEqual([
      {
        entries: [
          {
            kind: 'travel',
            title: 'Site visit',
            firstDay: '2025-07-08',
            lastDay: '2025-07-09',
            startsAt: null,
            endsAt: null,
            place: 'Lisbon',
            note: null,
            people: [PERSON.deal.id],
            repeats: 'never',
            repeatsUntil: null,
            about: null,
          },
          expect.objectContaining({ title: 'Team lunch', people: [], lastDay: '2025-07-11' }),
        ],
      },
    ]);
  });

  it('are not said to be added before the schedule was looked at', async () => {
    there = [LUNCH_THERE];
    mockApi(routes());
    const answer = vi.mocked(fetch).getMockImplementation()!;
    let look = (): void => undefined;
    const looked = new Promise<void>((done) => {
      look = done;
    });
    vi.mocked(fetch).mockImplementation(async (...asked) => {
      await looked;
      return answer(...asked);
    });
    open();
    paste(HEADINGS, VISIT, LUNCH, '7/14/2025\t\tCasey\tCall\t');
    const casey = 'Nobody on the team is called "Casey".';
    expect(comesOf()).toEqual(['Looking at the schedule', 'Looking at the schedule', casey]);
    expect(screen.getByText('Looking at what is on the schedule already.')).toBeInTheDocument();
    expect(screen.queryByText(/can be added/)).not.toBeInTheDocument();
    look();
    await waitFor(() =>
      expect(comesOf()).toEqual(['Will be added', 'It is on the schedule already.', casey]),
    );
    expect(screen.queryByText(/^Looking at/)).not.toBeInTheDocument();
  });

  it('are left out where something is wrong or is there already, and the page says how many', async () => {
    there = [LUNCH_THERE];
    mockApi(routes({ [BATCH]: () => ({ status: 201, body: { ids: [ID] } }) }));
    const { onSaid } = open();
    paste(HEADINGS, VISIT, LUNCH, '7/14/2025\t\tCasey\tCall\t');
    await waitFor(() =>
      expect(comesOf()).toEqual([
        'Will be added',
        'It is on the schedule already.',
        'Nobody on the team is called "Casey".',
      ]),
    );
    expect(
      screen.getByText(
        '1 of 3 rows can be added. 1 row is there already. 1 row needs another look: what it is stands beside it.',
      ),
    ).toBeInTheDocument();
    await userEvent.click(await button('Add 1 entry'));
    await waitFor(() =>
      expect(onSaid).toHaveBeenCalledWith(
        'good',
        '1 entry was added to the schedule. 1 row was there already. 1 row was left out: put it right in the sheet and paste all of it again. What is on the schedule by then is not added twice.',
      ),
    );
    expect(sent()).toHaveLength(1);
  });

  it('are not sent when there is none to add, which is said', async () => {
    mockApi(routes());
    open();
    await userEvent.click(await button('Add to the schedule'));
    expect(await screen.findByText('Nothing was added: paste the rows first.')).toBeVisible();
    paste('Avery\tCall', 'Blake\tLunch');
    expect(screen.getByText(/^No column of days was found\./)).toBeInTheDocument();
    paste('Date\tWhat', 'soon\tCall');
    await userEvent.click(await button('Add to the schedule'));
    expect(
      await screen.findByText('Nothing was added: none of these rows can be added as it stands.'),
    ).toBeVisible();
    expect(sent()).toEqual([]);
  });

  it('stay in the box with what the API says of them, by their row in the sheet', async () => {
    mockApi(
      routes({
        [BATCH]: () => refused('entries.1.people', 'Somebody named here has left the team'),
      }),
    );
    const { onSaid, onClosed } = open();
    paste(HEADINGS, VISIT, 'soon\t\t\tCall\t', LUNCH);
    await userEvent.click(await button('Add 2 entries'));
    expect(await screen.findByText('Row 4: Somebody named here has left the team.')).toBeVisible();
    expect(screen.getByText('Nothing was added.')).toBeVisible();
    expect(box()).toHaveValue([HEADINGS, VISIT, 'soon\t\t\tCall\t', LUNCH].join('\n'));
    expect(onSaid).not.toHaveBeenCalled();
    expect(onClosed).not.toHaveBeenCalled();
  });

  it('are asked about before the panel closes over them', async () => {
    mockApi(routes());
    const { onClosed } = open();
    paste(HEADINGS, VISIT);
    await userEvent.click(await button('Cancel'));
    expect(screen.getByText('What you pasted is not added.')).toBeVisible();
    await userEvent.click(await button('Keep typing'));
    expect(await button('Add 1 entry')).toBeVisible();
    expect(onClosed).not.toHaveBeenCalled();
  });

  it.each([
    ['not at all', { status: 403, body: refusalFixture(403, 'Not yours') }],
    ['not to its end', ok(calendarPage([], { more: 1 }))],
  ])('say so when what is there already can be read %s', async (_how, answer) => {
    mockApi(routes({ '/api/v1/calendar': () => answer }));
    open();
    paste(HEADINGS, VISIT);
    expect(
      await screen.findByText(/^What is on the schedule already could not all be read/),
    ).toBeInTheDocument();
    expect(comesOf()).toEqual(['Will be added']);
  });
});
