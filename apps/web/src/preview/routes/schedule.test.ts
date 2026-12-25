import { beforeEach, describe, expect, it } from 'vitest';
import { addMonths } from '@pb/calc';
import {
  calendarPage,
  opportunityDetail,
  scheduleEntriesAdded,
  scheduleEntryRow,
  taskPage,
} from '@pb/contracts';
import type {
  CalendarEntry,
  RecordRef,
  ScheduleEntryBody,
  ScheduleEntryRow,
  TaskRow,
} from '@pb/contracts';
import { getKey } from '../keys.js';
import { createPreviewFetch } from '../shim.js';
import {
  AS_OF,
  IDS,
  USERS,
  WALL_MEMBERS,
  buildWorld,
  personOf,
  problemOf,
  send,
  testBook,
} from '../test-fixtures.js';
import { recordedCalendar, recordedFrom, recordedTasks } from './schedule.js';

/**
 * The team schedule of the demo (docs/18 section 26), in the words of the API's own tests
 * (apps/api/src/test/schedule.test.ts): the recorded days of the records cut to the months asked
 * for, and the tasks and the team's own entries as the session stands.
 */

const never: typeof fetch = () => Promise.reject(new Error('no network in the preview'));
let ids = 0;
const env = {
  newId: (): string => `64000000-0000-4000-8000-${String(++ids).padStart(12, '0')}`,
  now: (): string => '2025-06-30T12:00:00.000Z',
};

const WALLED: RecordRef = {
  entity: 'core.investment',
  id: IDS.walled,
  name: 'Company WALL, Test Vehicle I',
  under: null,
};
const [MEETING, VISIT, TASK] = [1, 2, 3].map(
  (n) => `65000000-0000-4000-8000-${String(n).padStart(12, '0')}`,
) as [string, string, string];

const written = (says: Partial<ScheduleEntryRow> & { id: string }): ScheduleEntryRow => ({
  kind: 'meeting',
  title: 'Weekly meeting',
  firstDay: '2025-06-02',
  lastDay: '2025-06-02',
  startsAt: '09:30',
  endsAt: '10:15',
  place: 'Harbor room',
  note: null,
  about: null,
  people: [],
  repeats: 'weekly',
  repeatsUntil: null,
  leftOut: [],
  cancelled: null,
  createdOn: '2025-05-20',
  createdBy: personOf(USERS.ops),
  changedOn: '2025-05-20',
  changedBy: personOf(USERS.ops),
  rowVersion: 1,
  ...says,
});
const day = (says: Partial<CalendarEntry> & { key: string; on: string }): CalendarEntry => ({
  kind: 'notice',
  what: 'notice_due',
  until: null,
  startsAt: null,
  endsAt: null,
  place: null,
  people: [],
  wholeTeam: true,
  id: null,
  about: null,
  outside: null,
  facts: {
    text: null,
    code: null,
    periodEnd: null,
    amount: null,
    currency: null,
    open: null,
    all: null,
  },
  done: false,
  ...says,
});
const TASK_ROW: TaskRow = {
  id: TASK,
  title: 'Ask for the budget',
  state: 'open',
  about: null,
  owner: personOf(USERS.deal),
  dueDate: '2025-07-03',
  createdOn: '2025-06-20',
  createdBy: personOf(USERS.ops),
  question: null,
  closed: null,
  rowVersion: 1,
};

/** The recordings of the plan (scripts/preview-plan.mjs) for a book with one meeting, a walled visit and a task. */
function setup(): typeof fetch {
  const { fixtures, investments } = buildWorld();
  for (const { externalId } of fixtures.users) {
    const inside = WALL_MEMBERS.includes(externalId);
    const record = (path: string, body: unknown): void => {
      const key = `${externalId} ${path}`;
      fixtures.bodies[key] = JSON.stringify(body);
      fixtures.responses[getKey(externalId, path)] = {
        status: 200,
        contentType: 'application/json',
        body: key,
      };
    };
    record('/api/v1/investments?limit=200', {
      items: Object.values(investments).filter(({ id }) => id !== IDS.walled || inside),
      nextCursor: null,
      asOf: AS_OF,
    });
    record(recordedTasks('open'), { items: [TASK_ROW], nextCursor: null });
    record(recordedTasks('done'), { items: [], nextCursor: null });
    for (let year = 0; year < 2; year += 1) {
      const month = recordedFrom(AS_OF, year);
      record(recordedCalendar(month), {
        asOf: AS_OF,
        from: `${month}-01`,
        to: year === 0 ? '2025-06-30' : '2026-06-30',
        zone: 'UTC',
        entries: [
          day({ key: `june-${String(year)}`, on: year === 0 ? '2025-06-26' : '2026-06-26' }),
          day({ key: `july-${String(year)}`, on: year === 0 ? '2024-07-10' : '2025-07-10' }),
          // As the API gives the team's own: the session knows them by these and works out their days.
          day({ key: `m-${String(year)}`, on: `${month}-01`, kind: 'team', id: MEETING }),
          ...(inside
            ? [day({ key: `v-${String(year)}`, on: `${month}-02`, kind: 'team', id: VISIT })]
            : []),
        ],
        more: 0,
        hidden: externalId === USERS.viewer.externalId ? ['papers_due'] : [],
      });
    }
    record(`/api/v1/schedule-entries/${MEETING}`, written({ id: MEETING }));
    if (inside)
      record(
        `/api/v1/schedule-entries/${VISIT}`,
        written({
          id: VISIT,
          kind: 'travel',
          title: 'Visit to the plant',
          firstDay: '2025-07-08',
          lastDay: '2025-07-09',
          startsAt: null,
          endsAt: null,
          repeats: 'never',
          about: WALLED,
          people: [personOf(USERS.dealWall)],
        }),
      );
  }
  return createPreviewFetch(fixtures, never, { env, book: testBook() });
}

const calendarOf = async (f: typeof fetch, who: string, query = 'month=2025-07&months=1') => {
  const answer = await send(f, who, 'GET', `/api/v1/calendar?${query}`);
  expect(answer.status, answer.text).toBe(200);
  return calendarPage.parse(answer.json);
};
const daysOf = async (f: typeof fetch, who: string, id: string, query?: string) =>
  (await calendarOf(f, who, query)).entries.filter((e) => e.id === id).map(({ on }) => on);
const BODY: ScheduleEntryBody = {
  kind: 'meeting',
  title: 'Call with the manager',
  firstDay: '2025-07-01',
  lastDay: '2025-07-01',
  startsAt: '15:00',
  endsAt: '15:30',
  place: null,
  note: 'Ask about the second close.',
  about: null,
  people: [],
  repeats: 'weekly',
  repeatsUntil: null,
};
const add = (f: typeof fetch, who: string, says: Partial<ScheduleEntryBody> = {}) =>
  send(f, who, 'POST', '/api/v1/schedule-entries', { ...BODY, ...says });
const command = (f: typeof fetch, who: string, row: ScheduleEntryRow, body: object) =>
  send(f, who, 'POST', `/api/v1/schedule-entries/${row.id}/commands`, body, {
    'if-match': `"${String(row.rowVersion)}"`,
  });
const changeOf = ({ about: _about, ...says }: ScheduleEntryBody) => ({
  command: 'change',
  ...says,
});

beforeEach(() => {
  window.__pbPreviewMisses = [];
});

describe('the team schedule of the demo', () => {
  it('answers the months asked for out of the recorded years, from the day of the book', async () => {
    const f = setup();
    const july = await calendarOf(f, 'ops.one');
    expect(july).toMatchObject({ asOf: AS_OF, from: '2025-07-01', to: '2025-07-31', zone: 'UTC' });
    expect(july.entries.map(({ key, on }) => [on, key.split(':')[0]])).toContainEqual([
      '2025-07-10',
      'july-1',
    ]);
    expect(july.entries.some(({ key }) => key === 'june-0' || key === 'm-1')).toBe(false);
    // No month named: the one of the book's day, whatever the machine's own says.
    const own = await calendarOf(f, 'ops.one', 'months=1&on=2026-12-23');
    expect([own.from, own.to]).toEqual(['2025-06-01', '2025-06-30']);
    // A week over the end of a recorded year is read from both.
    const both = await calendarOf(f, 'ops.one', 'month=2025-06&months=2');
    expect(both.entries.filter(({ kind }) => kind === 'notice').map(({ key }) => key)).toEqual([
      'june-0',
      'july-1',
    ]);
    expect((await calendarOf(f, 'viewer.one')).hidden).toEqual(['papers_due']);
  });

  it('has the days of the deals as the session stands, called by their company outside', async () => {
    const f = setup();
    const ofDeal = async (who: string, id: string) =>
      (await calendarOf(f, who)).entries
        .filter(({ about }) => about?.id === id)
        .map(({ what, on, outside, done }) => ({ what, on, outside, done }));
    const made = await send(f, 'deal.one', 'POST', '/api/v1/opportunities', {
      name: 'Project Heron',
      companyName: 'Heron Holdings Co',
      sponsorId: IDS.sponsor,
      dealType: 'deal_type.co_invest_equity',
      receivedDate: '2025-06-20',
      answerBy: '2025-07-08',
      expectedClose: '2025-07-31',
    });
    expect(made.status, made.text).toBe(201);
    const { id } = opportunityDetail.parse(made.json);
    const day = { outside: 'Heron Holdings Co', done: false };
    for (const who of ['deal.one', 'ops.one'])
      expect(await ofDeal(who, id)).toEqual([
        { what: 'answer_by', on: '2025-07-08', ...day },
        { what: 'expected_close', on: '2025-07-31', ...day },
      ]);
    const passed = await send(f, 'deal.one', 'POST', `/api/v1/opportunities/${id}/commands`, {
      command: 'pass',
      passReasonCode: 'pass_reason.valuation',
    });
    expect(passed.status, passed.text).toBe(200);
    expect(await ofDeal('deal.one', id)).toEqual([]);
  });

  it('says which years it holds when it is asked for another', async () => {
    const f = setup();
    for (const query of ['month=2024-06', 'month=2026-07', 'month=2026-06&months=2']) {
      const answer = await send(f, 'ops.one', 'GET', `/api/v1/calendar?${query}`);
      expect(answer.status).toBe(404);
      expect(problemOf(answer).detail).toBe(
        'The demo holds the days from Jul 1, 2024 to Jun 30, 2026',
      );
    }
  });

  it('opens on the tasks and entries of the book, and lays over what the session does', async () => {
    const f = setup();
    expect(await daysOf(f, 'viewer.one', MEETING)).toEqual([
      '2025-07-07',
      '2025-07-14',
      '2025-07-21',
      '2025-07-28',
    ]);
    expect(await daysOf(f, 'deal.one', TASK)).toEqual(['2025-07-03']);

    const added = await add(f, 'ops.one', { people: [USERS.deal.userId] });
    expect(added.status, added.text).toBe(201);
    const row = scheduleEntryRow.parse(added.json);
    expect(row).toMatchObject({ ...BODY, people: [personOf(USERS.deal)], leftOut: [] });
    expect(await daysOf(f, 'viewer.one', row.id, 'month=2025-07&months=1&kind=team')).toEqual([
      '2025-07-01',
      '2025-07-08',
      '2025-07-15',
      '2025-07-22',
      '2025-07-29',
    ]);
    const only = await calendarOf(f, 'ops.one', 'month=2025-07&months=1&kind=notice');
    expect(new Set(only.entries.map(({ kind }) => kind))).toEqual(new Set(['notice']));

    const list = taskPage.parse((await send(f, 'deal.one', 'GET', '/api/v1/tasks')).json);
    expect(list.items.map(({ id }) => id)).toEqual([TASK]);
    const finished = await send(f, 'deal.one', 'POST', `/api/v1/tasks/${TASK}/commands`, {
      command: 'done',
    });
    expect(finished.status, finished.text).toBe(200);
    const after = (await calendarOf(f, 'ops.one')).entries.find(({ id }) => id === TASK);
    expect(after?.done).toBe(true);

    await send(f, 'ops.one', 'POST', '/api/v1/preview/reset');
    expect(await daysOf(f, 'ops.one', row.id)).toEqual([]);
    expect(await daysOf(f, 'ops.one', TASK)).toEqual(['2025-07-03']);
    expect(await daysOf(f, 'ops.one', MEETING)).toHaveLength(4);
  });

  it('changes all of an entry, leaves a day out, puts it back and takes it off', async () => {
    const f = setup();
    const read = async (id = MEETING): Promise<ScheduleEntryRow> =>
      scheduleEntryRow.parse(
        (await send(f, 'ops.one', 'GET', `/api/v1/schedule-entries/${id}`)).json,
      );
    const first = await read();
    const out = await command(f, 'ops.one', first, { command: 'leave_out', day: '2025-07-14' });
    expect(out.status, out.text).toBe(200);
    expect(await daysOf(f, 'deal.one', MEETING)).toEqual([
      '2025-07-07',
      '2025-07-21',
      '2025-07-28',
    ]);
    expect((await command(f, 'ops.one', first, { command: 'cancel' })).status).toBe(412);

    const second = await read();
    const wrongDay = await command(f, 'ops.one', second, {
      command: 'leave_out',
      day: '2025-07-15',
    });
    expect(wrongDay.status).toBe(422);
    const back = await command(f, 'ops.one', second, { command: 'put_back', day: '2025-07-14' });
    expect(scheduleEntryRow.parse(back.json).leftOut).toEqual([]);

    const moved = await command(
      f,
      'deal.one',
      await read(),
      changeOf({ ...BODY, firstDay: '2025-06-03', lastDay: '2025-06-03', people: [] }),
    );
    expect(moved.status, moved.text).toBe(200);
    expect(scheduleEntryRow.parse(moved.json)).toMatchObject({
      title: BODY.title,
      changedBy: personOf(USERS.deal),
      createdBy: personOf(USERS.ops),
    });
    expect((await daysOf(f, 'ops.one', MEETING))[0]).toBe('2025-07-01');

    const off = await command(f, 'ops.one', await read(), { command: 'cancel' });
    expect(scheduleEntryRow.parse(off.json).cancelled).toEqual({
      on: '2025-06-30',
      by: personOf(USERS.ops),
    });
    expect(await daysOf(f, 'ops.one', MEETING)).toEqual([]);
    expect((await command(f, 'ops.one', await read(), changeOf(BODY))).status).toBe(409);
  });

  it('refuses in the words of the rules, and a reader altogether', async () => {
    const f = setup();
    expect((await add(f, 'viewer.one')).status).toBe(403);
    const refusal = await add(f, 'ops.one', { endsAt: '14:00', lastDay: '2025-07-01' });
    expect(refusal.status).toBe(400);
    expect(refusal.text).toContain('endsAt');
    const nobody = await add(f, 'ops.one', { people: ['00000000-0000-4000-8000-00000000abcd'] });
    expect(nobody.status).toBe(400);
    const hidden = await send(f, 'ops.one', 'GET', `/api/v1/schedule-entries/${VISIT}`);
    expect(hidden.status).toBe(404);
  });

  it('adds several in one go, and none of them where one is refused', async () => {
    const f = setup();
    const addAll = (who: string, ...says: Partial<ScheduleEntryBody>[]) =>
      send(f, who, 'POST', '/api/v1/schedule-entries/batch', {
        entries: says.map((one) => ({ ...BODY, repeats: 'never', ...one })),
      });
    const july = async (): Promise<number> =>
      (await calendarOf(f, 'ops.one', 'month=2025-07&months=1&kind=team')).entries.length;
    const before = await july();
    expect((await addAll('viewer.one', {})).status).toBe(403);
    const untitled = await addAll('ops.one', {}, { title: null });
    expect(untitled.status).toBe(400);
    expect(untitled.text).toContain('entries.1.title');
    const nobody = await addAll(
      'ops.one',
      {},
      { people: ['00000000-0000-4000-8000-00000000abcd'] },
    );
    expect(nobody.status).toBe(400);
    expect(nobody.text).toContain('entries.1.people');
    expect(await july()).toBe(before);

    const both = await addAll('ops.one', {}, { title: 'Lunch', people: [USERS.deal.userId] });
    expect(both.status, both.text).toBe(201);
    const { ids } = scheduleEntriesAdded.parse(both.json);
    expect(ids).toHaveLength(2);
    for (const id of ids) expect(await daysOf(f, 'viewer.one', id)).toEqual(['2025-07-01']);
    expect(await july()).toBe(before + 2);
  });

  it('keeps what is about a walled record inside its wall', async () => {
    const f = setup();
    expect(await daysOf(f, 'deal.three', VISIT)).toEqual(['2025-07-08']);
    expect(await daysOf(f, 'ops.one', VISIT)).toEqual([]);
    const about = { entity: 'core.investment', id: IDS.walled } as const;
    expect((await add(f, 'ops.one', { about })).status).toBe(404);
    expect((await add(f, 'deal.three', { about, people: [USERS.ops.userId] })).status).toBe(422);
    const own = scheduleEntryRow.parse((await add(f, 'deal.three', { about })).json);
    expect(await daysOf(f, 'ops.one', own.id)).toEqual([]);
    expect((await daysOf(f, 'head.one', own.id)).length).toBe(5);
  });
});

it('asks for whole years that follow each other', () => {
  expect([0, 1, 2].map((year) => recordedFrom(AS_OF, year))).toEqual([
    '2024-07',
    '2025-07',
    '2026-07',
  ]);
  expect(addMonths('2025-06-30', 1).slice(0, 7)).toBe(recordedFrom(AS_OF, 1));
});
