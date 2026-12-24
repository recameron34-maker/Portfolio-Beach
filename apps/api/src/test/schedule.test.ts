import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  calendarPage,
  problemDetails,
  scheduleEntriesAdded,
  scheduleEntryRow,
} from '@pb/contracts';
import type { CalendarEntry, RecordKey, ScheduleEntryRow } from '@pb/contracts';
import { TASK_ROLES, forbiddenPairs, scheduleEntryMachine } from '@pb/workflows';
import { startHarness } from './harness.js';
import type { Harness } from './harness.js';

/**
 * What the team writes on its schedule itself (decision 0041 D50, docs/18 section 26): it follows
 * the record it is about as a task does, and its days are in the calendar with everything else.
 */
describe('the schedule of the team', () => {
  let h: Harness;
  beforeAll(async () => {
    h = await startHarness();
  });
  afterAll(async () => {
    await h.close();
  });

  const user = (externalId: string) => h.dataset.users.find((u) => u.externalId === externalId)!;
  const person = (externalId: string) => ({
    id: user(externalId).id,
    name: user(externalId).displayName,
  });
  const walledId = (): string => h.dataset.scenarios.walled_deal![0]!;
  const position = () => h.dataset.investments.find((i) => i.isActive && i.id !== walledId())!;
  const on = (entity: RecordKey['entity'], id: string): RecordKey => ({ entity, id });
  /** A deal team member inside the wall, and one outside it. */
  const ofDealTeam = (inside: boolean): string =>
    h.dataset.users.find(
      (u) =>
        u.roles.includes('deal_team') &&
        h.dataset.walls[0]!.memberUserIds.includes(u.id) === inside,
    )!.externalId;

  const get = (who: string, path: string) =>
    h.http().get(`/api/v1${path}`).set('authorization', h.as(who));
  const post = (who: string, path: string, body: object, headers: Record<string, string> = {}) =>
    h
      .http()
      .post(`/api/v1${path}`)
      .set('authorization', h.as(who))
      .set('x-request-id', 'req-schedule')
      .set(headers)
      .send(body);
  const add = async (who: string, body: object): Promise<ScheduleEntryRow> =>
    scheduleEntryRow.parse((await post(who, '/schedule-entries', body).expect(201)).body);
  const command = (who: string, id: string, body: object, headers = {}) =>
    post(who, `/schedule-entries/${id}/commands`, body, headers);
  const move = async (who: string, id: string, body: object): Promise<ScheduleEntryRow> =>
    scheduleEntryRow.parse((await command(who, id, body).expect(200)).body);
  const calendar = async (who: string, query: string): Promise<CalendarEntry[]> =>
    calendarPage.parse((await get(who, `/calendar?${query}`).expect(200)).body).entries;
  /** The days of one entry in the calendar, in the order they come. */
  const daysOf = async (who: string, id: string, query: string): Promise<CalendarEntry[]> =>
    (await calendar(who, query)).filter((entry) => entry.kind === 'team' && entry.id === id);
  const refusal = (body: unknown) => problemDetails.parse(body);
  const events = async (id: string) =>
    h.runtime.db.query<{ action: string; details: Record<string, unknown> }>(
      'select action, details from audit.event where entity = $1 and entity_id = $2 order by id',
      ['ops.schedule_entry', id],
    );
  const once = {
    kind: 'meeting',
    title: 'Weekly call',
    firstDay: '2025-07-08',
    lastDay: '2025-07-08',
  };
  const weekly = { ...once, repeats: 'weekly' };

  it('is written once, for whom it is and where, and read by everybody as it was written', async () => {
    const made = await add('ops.one', {
      ...once,
      title: '  Site visit ',
      kind: 'travel',
      startsAt: '09:30',
      endsAt: '16:00',
      place: 'Lisbon',
      note: 'Bring the plan of the hall.',
      people: [user('deal.two').id, user('viewer.one').id, user('deal.two').id],
      about: on('core.investment', position().id),
    });
    expect(made).toMatchObject({
      kind: 'travel',
      title: 'Site visit',
      firstDay: '2025-07-08',
      lastDay: '2025-07-08',
      startsAt: '09:30',
      endsAt: '16:00',
      place: 'Lisbon',
      note: 'Bring the plan of the hall.',
      about: on('core.investment', position().id),
      repeats: 'never',
      repeatsUntil: null,
      leftOut: [],
      cancelled: null,
      createdBy: person('ops.one'),
      rowVersion: 1,
    });
    expect(made.people).toHaveLength(2);
    expect(made.people).toEqual(expect.arrayContaining([person('deal.two'), person('viewer.one')]));
    for (const who of ['viewer.one', 'audit.one', 'admin.one'])
      expect(
        scheduleEntryRow.parse((await get(who, `/schedule-entries/${made.id}`).expect(200)).body),
      ).toEqual(made);

    const [day] = await daysOf('viewer.one', made.id, 'month=2025-07');
    expect(day).toMatchObject({
      what: 'travel',
      on: '2025-07-08',
      until: null,
      startsAt: '09:30',
      endsAt: '16:00',
      place: 'Lisbon',
      wholeTeam: false,
      about: { id: position().id },
      facts: { text: 'Site visit' },
    });
    expect([...day!.people].sort()).toEqual(made.people.map(({ id }) => id).sort());
    // The note is on the entry alone: a calendar file is made of what the calendar says.
    expect(JSON.stringify(day)).not.toContain('plan of the hall');
  });

  it('is for the whole team when nobody is named, and needs no reason for time away', async () => {
    const made = await add('ir.one', {
      kind: 'away',
      firstDay: '2025-07-30',
      lastDay: '2025-08-03',
    });
    expect(made).toMatchObject({ title: null, people: [], about: null });
    expect(await daysOf('ops.one', made.id, 'month=2025-08')).toMatchObject([
      {
        what: 'away',
        on: '2025-07-30',
        until: '2025-08-03',
        wholeTeam: true,
        people: [],
        facts: { text: null },
      },
    ]);
    // Who is away is asked of the team's own entries alone; its hours are of the portal's zone.
    const page = calendarPage.parse(
      (await get('ops.one', '/calendar?month=2025-08&kind=team').expect(200)).body,
    );
    expect(page.entries.map(({ id }) => id)).toContain(made.id);
    expect(new Set(page.entries.map(({ kind }) => kind))).toEqual(new Set(['team']));
    expect(page.zone).toBe('UTC');
    await get('ops.one', '/calendar?month=2025-08&kind=holiday').expect(400);
  });

  it('comes again on the days its rule says, in whichever months it is asked for', async () => {
    const monthly = await add('ops.one', {
      ...once,
      title: 'Close of the month',
      firstDay: '2025-08-31',
      lastDay: '2025-08-31',
      repeats: 'monthly',
      repeatsUntil: '2026-02-28',
    });
    const days = async (query: string) =>
      (await daysOf('ops.one', monthly.id, query)).map((entry) => entry.on);
    expect(await days('month=2025-07&months=12')).toEqual([
      '2025-08-31',
      '2025-09-30',
      '2025-10-31',
      '2025-11-30',
      '2025-12-31',
      '2026-01-31',
      '2026-02-28',
    ]);
    expect(await days('month=2025-12')).toEqual(['2025-12-31']);
    expect(await days('month=2026-03')).toEqual([]);
  });

  it('leaves one day out and puts it back, and the other days stay', async () => {
    const { id } = await add('ops.one', weekly);
    const days = async () =>
      (await daysOf('ops.one', id, 'month=2025-07')).map((entry) => entry.on);
    expect(await days()).toEqual(['2025-07-08', '2025-07-15', '2025-07-22', '2025-07-29']);
    const without = await move('head.one', id, { command: 'leave_out', day: '2025-07-22' });
    expect(without.leftOut).toEqual(['2025-07-22']);
    expect(await days()).toEqual(['2025-07-08', '2025-07-15', '2025-07-29']);
    // A day it is not on, one that is left out already and one that never was: each says why.
    const no = async (body: object): Promise<string> =>
      refusal((await command('ops.one', id, body).expect(422)).body).detail ?? '';
    expect(await no({ command: 'leave_out', day: '2025-07-23' })).toContain(
      'It does not begin on that day.',
    );
    expect(await no({ command: 'leave_out', day: '2025-07-22' })).toContain(
      'That day is left out already.',
    );
    expect(await no({ command: 'put_back', day: '2025-07-15' })).toContain(
      'That day is not left out.',
    );
    await move('ops.one', id, { command: 'put_back', day: '2025-07-22' });
    expect(await days()).toHaveLength(4);
  });

  it('is changed on all its days at once, with the days left out that still are days of it', async () => {
    const made = await add('ops.one', { ...weekly, people: [user('deal.two').id] });
    await move('ops.one', made.id, { command: 'leave_out', day: '2025-07-15' });
    const body = {
      command: 'change',
      ...weekly,
      title: 'Weekly meeting',
      startsAt: '10:00',
      repeats: 'two_weekly',
      people: [user('head.one').id],
    };
    // Every two weeks it is not on the 15th any more, so there is nothing to leave out.
    const changed = await move('ops.one', made.id, body);
    expect(changed).toMatchObject({
      title: 'Weekly meeting',
      startsAt: '10:00',
      repeats: 'two_weekly',
      leftOut: [],
      people: [person('head.one')],
      changedBy: person('ops.one'),
    });
    expect((await daysOf('ops.one', made.id, 'month=2025-07')).map((entry) => entry.on)).toEqual([
      '2025-07-08',
      '2025-07-22',
    ]);
  });

  it('is taken off for good: nothing of it is shown, and nothing more can be done with it', async () => {
    const { id } = await add('ops.one', weekly);
    const gone = await move('deal.two', id, { command: 'cancel' });
    expect(gone.cancelled).toMatchObject({ by: person('deal.two') });
    expect(await daysOf('ops.one', id, 'month=2025-07')).toEqual([]);
    const bodies = {
      change: { command: 'change', ...weekly },
      leave_out: { command: 'leave_out', day: '2025-07-15' },
      put_back: { command: 'put_back', day: '2025-07-15' },
      cancel: { command: 'cancel' },
    };
    for (const pair of forbiddenPairs(scheduleEntryMachine)) {
      expect(pair.from).toBe('cancelled');
      await command('ops.one', id, bodies[pair.command]).expect(409);
    }
    // It is still on record.
    await get('ops.one', `/schedule-entries/${id}`).expect(200);
  });

  it('says what is wrong with it field by field, by the rule the form runs', async () => {
    const wrong = async (body: object) =>
      refusal((await post('ops.one', '/schedule-entries', body).expect(400)).body).errors;
    expect(await wrong({ ...once, title: null, lastDay: '2025-07-07' })).toEqual([
      { path: 'title', message: 'Say what it is.' },
      { path: 'lastDay', message: 'The last day is before the first.' },
    ]);
    expect(await wrong({ ...once, startsAt: '10:00', endsAt: '09:00' })).toEqual([
      { path: 'endsAt', message: 'It has to end after it starts.' },
    ]);
    expect(
      await wrong({
        kind: 'away',
        firstDay: '2025-07-08',
        lastDay: '2025-07-08',
        about: on('core.investment', position().id),
      }),
    ).toMatchObject([{ path: 'about' }]);
    const { id } = await add('ops.one', weekly);
    const change = { command: 'change', ...weekly, repeats: 'never', repeatsUntil: '2025-08-01' };
    expect(
      refusal((await command('ops.one', id, change).expect(400)).body).errors?.map((e) => e.path),
    ).toEqual(['repeats']);
    // What it is about is said once: a change that names a record is no change this route knows.
    const moved = { command: 'change', ...weekly, about: on('core.investment', position().id) };
    await command('ops.one', id, moved).expect(400);
  });

  it('about a walled record is for those inside the wall only, in the calendar too', async () => {
    const [inside, outside] = [ofDealTeam(true), ofDealTeam(false)];
    const walled = on('core.investment', walledId());
    const made = await add(inside, {
      ...weekly,
      title: 'Terms with the seller',
      about: walled,
      people: [user(inside).id],
    });
    expect(await daysOf(inside, made.id, 'month=2025-07')).toHaveLength(4);
    for (const who of [outside, 'ops.one', 'viewer.one', 'admin.one', 'audit.one']) {
      expect(await daysOf(who, made.id, 'month=2025-07'), who).toEqual([]);
      await get(who, `/schedule-entries/${made.id}`).expect(404);
    }
    await command(outside, made.id, { command: 'cancel' }).expect(404);
    await post(outside, '/schedule-entries', { ...once, about: walled }).expect(404);
    // Nobody is named who could not open the record, neither at first nor by a change.
    const named = { ...weekly, people: [user(inside).id, user('ops.one').id] };
    const refused = await post(inside, '/schedule-entries', { ...named, about: walled }).expect(
      422,
    );
    expect(refusal(refused.body).detail).toContain(user('ops.one').displayName);
    await command(inside, made.id, { command: 'change', ...named }).expect(422);
  });

  it('keeps what was and what is, and never a title, a place or a note', async () => {
    const made = await add('ops.one', {
      ...weekly,
      title: 'Talk about Lisbon',
      place: 'Harbour hall',
      note: 'Bring the ledger.',
      people: [user('deal.two').id],
    });
    await move('ops.one', made.id, {
      command: 'change',
      ...weekly,
      title: 'Talk about Porto',
      place: null,
      note: 'Bring the ledger.',
      startsAt: '10:00',
    });
    await move('ops.one', made.id, { command: 'leave_out', day: '2025-07-15' });
    await move('ops.one', made.id, { command: 'put_back', day: '2025-07-15' });
    await move('ops.one', made.id, { command: 'cancel' });
    const trail = await events(made.id);
    expect(trail).toMatchObject([
      {
        action: 'schedule_entry.add',
        details: {
          kind: 'meeting',
          firstDay: '2025-07-08',
          repeats: 'weekly',
          people: [user('deal.two').id],
          about: null,
          state: { before: null, after: 'planned' },
        },
      },
      {
        action: 'schedule_entry.change',
        details: {
          startsAt: { before: null, after: '10:00' },
          people: { before: [user('deal.two').id], after: [] },
          titleChanged: true,
          placeChanged: true,
          noteChanged: false,
        },
      },
      { action: 'schedule_entry.leave_out', details: { day: '2025-07-15' } },
      { action: 'schedule_entry.put_back', details: { day: '2025-07-15' } },
      {
        action: 'schedule_entry.cancel',
        details: { state: { before: 'planned', after: 'cancelled' } },
      },
    ]);
    // What did not change is not said to have.
    expect(trail[1]!.details).not.toHaveProperty('firstDay');
    expect(JSON.stringify(trail)).not.toMatch(/Lisbon|Porto|Harbour|ledger/);
  });

  it('is written by whoever writes a task, and read by everyone else', async () => {
    const writers = h.dataset.users.filter((u) =>
      u.roles.some((r) => (TASK_ROLES as readonly string[]).includes(r)),
    );
    for (const u of h.dataset.users)
      await post(u.externalId, '/schedule-entries', once).expect(writers.includes(u) ? 201 : 403);
    const { id } = await add('ops.one', { ...weekly, people: [user('viewer.one').id] });
    for (const who of ['viewer.one', 'audit.one', 'admin.one']) {
      await get(who, `/schedule-entries/${id}`).expect(200);
      await command(who, id, { command: 'cancel' }).expect(403);
    }
  });

  it('refuses a stale change, an id that is none and a person who is nobody', async () => {
    const { id, rowVersion } = await add('ops.one', weekly);
    const cancel = { command: 'cancel' };
    await command('ops.one', id, cancel, { 'if-match': '"99"' }).expect(412);
    await command('ops.one', id, cancel, { 'if-match': `"${String(rowVersion)}"` }).expect(200);
    await get('ops.one', '/schedule-entries/nothing').expect(404);
    await command('ops.one', 'nothing', cancel).expect(404);
    const refused = await post('ops.one', '/schedule-entries', {
      ...once,
      people: ['00000000-0000-4000-8000-000000000099'],
    }).expect(400);
    expect(refusal(refused.body).errors).toEqual([{ path: 'people', message: 'Unknown user' }]);
  });

  it('is added once however often the same request arrives', async () => {
    const key = { 'idempotency-key': 'schedule-entry-key-0001' };
    const first = await post('ops.one', '/schedule-entries', once, key).expect(201);
    const second = await post('ops.one', '/schedule-entries', once, key).expect(201);
    expect(scheduleEntryRow.parse(second.body).id).toBe(scheduleEntryRow.parse(first.body).id);
  });

  it('takes several in one go, each with an event of its own', async () => {
    const entries = [
      { ...once, title: 'Lunch', people: [user('deal.two').id] },
      { kind: 'away', firstDay: '2025-07-10', lastDay: '2025-07-11', people: [user('ops.one').id] },
    ];
    const answer = await post('ops.one', '/schedule-entries/batch', { entries }).expect(201);
    const { ids } = scheduleEntriesAdded.parse(answer.body);
    expect(ids).toHaveLength(2);
    const rows = await Promise.all(
      ids.map(async (id) =>
        scheduleEntryRow.parse(
          (await get('viewer.one', `/schedule-entries/${id}`).expect(200)).body,
        ),
      ),
    );
    expect(rows).toMatchObject([
      { title: 'Lunch', people: [person('deal.two')], createdBy: person('ops.one') },
      { title: null, firstDay: '2025-07-10', lastDay: '2025-07-11', people: [person('ops.one')] },
    ]);
    for (const id of ids)
      expect((await events(id)).map(({ action }) => action)).toEqual(['schedule_entry.add']);
  });

  it('adds none of several when one is wrong, and says which', async () => {
    const written = async (): Promise<unknown> =>
      (
        await h.runtime.db.query<{ entries: string; events: string }>(
          `select (select count(*) from ops.schedule_entry) as entries,
             (select count(*) from audit.event where action = 'schedule_entry.add') as events`,
        )
      )[0];
    const before = await written();
    const refused = async (who: string, status: number, ...entries: object[]) =>
      refusal((await post(who, '/schedule-entries/batch', { entries }).expect(status)).body);
    expect((await refused('ops.one', 400, once, { ...once, title: null })).errors).toEqual([
      { path: 'entries.1.title', message: 'Say what it is.' },
    ]);
    // The first is written by then, and is gone with the second.
    const nobody = { ...once, people: ['00000000-0000-4000-8000-000000000099'] };
    expect((await refused('ops.one', 400, once, nobody)).errors).toEqual([
      { path: 'entries.1.people', message: 'Unknown user' },
    ]);
    const walled = { ...once, about: on('core.investment', walledId()) };
    await refused(ofDealTeam(false), 404, once, walled);
    await refused('viewer.one', 403, once);
    await refused('ops.one', 400);
    await refused('ops.one', 400, ...Array.from({ length: 201 }, () => once));
    expect(await written()).toEqual(before);
  });
});
