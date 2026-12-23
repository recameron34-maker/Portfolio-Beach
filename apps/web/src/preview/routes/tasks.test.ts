import { beforeEach, describe, expect, it } from 'vitest';
import {
  auditPage,
  commentPage,
  commentRow,
  commentsOpened,
  peopleList,
  taskPage,
  taskRow,
  workPage,
} from '@pb/contracts';
import type { CommentRow, RecordKey, TaskRow } from '@pb/contracts';
import { getKey } from '../keys.js';
import { createPreviewFetch } from '../shim.js';
import { createPreviewState, resetPreviewState } from '../state.js';
import type { PreviewState } from '../state.js';
import {
  AS_OF,
  IDS,
  USERS,
  WALL_MEMBERS,
  buildWorld,
  problemOf,
  send,
  testBook,
} from '../test-fixtures.js';

/**
 * Tasks and comments of the demo (docs/18 section 26), in the words of the API's own tests
 * (apps/api/src/test/work-tasks.test.ts): each follows its record's wall, and what is written
 * lasts as long as the session.
 */

const never: typeof fetch = () => Promise.reject(new Error('no network in the preview'));
let ids = 0;
let ticks = 0;
const env = {
  newId: (): string => `63000000-0000-4000-8000-${String(++ids).padStart(12, '0')}`,
  now: (): string => new Date(Date.UTC(2025, 5, 30, 9, 0, 0) + ++ticks * 1000).toISOString(),
};
const NOBODY = '00000000-0000-4000-8000-00000000abcd';
const position: RecordKey = { entity: 'core.investment', id: IDS.open };
const walled: RecordKey = { entity: 'core.investment', id: IDS.walled };
const deal: RecordKey = { entity: 'deal.opportunity', id: IDS.opportunity.sourced };

function setup(): { f: typeof fetch; state: PreviewState } {
  const { fixtures, investments } = buildWorld();
  for (const { externalId } of fixtures.users) {
    const key = `own-${externalId}`;
    fixtures.bodies[key] = JSON.stringify({
      items: Object.values(investments).filter(
        ({ id }) => id !== IDS.walled || WALL_MEMBERS.includes(externalId),
      ),
      nextCursor: null,
      asOf: AS_OF,
    });
    fixtures.responses[getKey(externalId, '/api/v1/investments?limit=200')] = {
      status: 200,
      contentType: 'application/json',
      body: key,
    };
  }
  const state = createPreviewState();
  return { f: createPreviewFetch(fixtures, never, { env, state, book: testBook() }), state };
}

const add = (f: typeof fetch, who: string, body: Record<string, unknown>) =>
  send(f, who, 'POST', '/api/v1/tasks', body);
const command = (f: typeof fetch, who: string, task: TaskRow, body: Record<string, unknown>) =>
  send(f, who, 'POST', `/api/v1/tasks/${task.id}/commands`, body, {
    'if-match': `"${String(task.rowVersion)}"`,
  });
const tasksOf = async (f: typeof fetch, who: string, query = ''): Promise<TaskRow[]> => {
  const answer = await send(f, who, 'GET', `/api/v1/tasks?limit=200${query}`);
  expect(answer.status, answer.text).toBe(200);
  return taskPage.parse(answer.json).items;
};
const say = (f: typeof fetch, who: string, about: RecordKey, body: string, names: string[] = []) =>
  send(f, who, 'POST', '/api/v1/comments', { about, body, names });
const saidOf = (f: typeof fetch, who: string, { entity, id }: RecordKey, query = '') =>
  send(f, who, 'GET', `/api/v1/comments?entity=${entity}&entityId=${id}${query}`);
const mentionsOf = async (f: typeof fetch, who: string) =>
  workPage
    .parse((await send(f, who, 'GET', '/api/v1/work')).json)
    .lines.filter(({ kind }) => kind === 'mention');

beforeEach(() => {
  window.__pbPreviewMisses = [];
});

describe('simulated tasks', () => {
  it('goes from open to done and back, each step by the version on screen', async () => {
    const { f } = setup();
    const made = await add(f, 'ops.one', {
      title: 'Ask for the signed letter',
      about: position,
      ownerId: USERS.deal.userId,
      dueDate: '2025-07-04',
    });
    expect(made.status, made.text).toBe(201);
    const task = taskRow.parse(made.json);
    expect(task).toMatchObject({
      state: 'open',
      about: { name: 'Company 0001, Test Vehicle I' },
      owner: { id: USERS.deal.userId, name: 'Test Deal Lead' },
      createdBy: { name: 'Test Operator' },
      closed: null,
    });
    const line = workPage
      .parse((await send(f, 'deal.one', 'GET', '/api/v1/work')).json)
      .lines.find(({ id }) => id === task.id);
    expect(line).toMatchObject({
      kind: 'task',
      mine: 'owner',
      due: '2025-07-04',
      when: 'this_week',
    });

    const done = await command(f, 'deal.one', task, { command: 'done', note: 'Came by courier' });
    expect(done.status, done.text).toBe(200);
    const closed = taskRow.parse(done.json);
    expect(closed).toMatchObject({
      state: 'done',
      closed: { on: AS_OF, by: { name: 'Test Deal Lead' }, note: 'Came by courier' },
    });
    expect(await tasksOf(f, 'ops.one')).toEqual([]);
    expect(await tasksOf(f, 'ops.one', '&state=done')).toEqual([closed]);

    const twice = await command(f, 'deal.one', closed, { command: 'done' });
    expect(twice.status).toBe(409);
    const stale = await command(f, 'deal.one', task, { command: 'reopen' });
    expect([409, 412]).toContain(stale.status);
    const again = taskRow.parse((await command(f, 'ops.two', closed, { command: 'reopen' })).json);
    expect(again).toMatchObject({ state: 'open', closed: { note: 'Came by courier' } });

    const changed = await command(f, 'ops.two', again, {
      command: 'change',
      title: 'Ask for the letter once more',
      ownerId: null,
      dueDate: null,
    });
    expect(taskRow.parse(changed.json)).toMatchObject({
      title: 'Ask for the letter once more',
      owner: null,
      dueDate: null,
    });
    expect((await add(f, 'viewer.one', { title: 'Read' })).status).toBe(403);
  });

  it('is finished and opened again by whom it was given to, whatever their role', async () => {
    const { f } = setup();
    const own = { title: 'Read the letter', ownerId: USERS.viewer.userId };
    const given = taskRow.parse((await add(f, 'ops.one', own)).json);
    const done = taskRow.parse((await command(f, 'viewer.one', given, { command: 'done' })).json);
    expect(done).toMatchObject({ state: 'done', closed: { by: { id: USERS.viewer.userId } } });
    const again = taskRow.parse((await command(f, 'viewer.one', done, { command: 'reopen' })).json);
    // To give it to somebody else is for whoever works on the book, and then it is not theirs.
    const away = { command: 'change', ownerId: null };
    expect((await command(f, 'viewer.one', again, away)).status).toBe(403);
    const free = taskRow.parse((await command(f, 'ops.two', again, away)).json);
    expect((await command(f, 'viewer.one', free, { command: 'done' })).status).toBe(422);
  });

  it('is nowhere for whoever is outside the wall of its record, and is not given to them', async () => {
    const { f } = setup();
    const task = taskRow.parse(
      (await add(f, 'deal.three', { title: 'Read the terms', about: walled })).json,
    );
    expect((await tasksOf(f, 'head.one')).map(({ id }) => id)).toEqual([task.id]);
    for (const who of ['deal.one', 'ops.one']) {
      expect(await tasksOf(f, who)).toEqual([]);
      const work = await send(f, who, 'GET', '/api/v1/work?who=everyone');
      expect(work.text).not.toContain(task.id);
      const refused = await command(f, who, task, { command: 'done' });
      expect(refused.status).toBe(404);
      expect(problemOf(refused).detail).toBe('Task not found');
      const about = await add(f, who, { title: 'Look', about: walled });
      expect([about.status, problemOf(about).detail]).toEqual([404, 'Record not found']);
    }
    for (const attempt of [
      await command(f, 'deal.three', task, { command: 'change', ownerId: USERS.ops.userId }),
      await add(f, 'deal.three', { title: 'Look', about: walled, ownerId: USERS.ops.userId }),
    ]) {
      expect(attempt.status).toBe(422);
      expect(problemOf(attempt)).toEqual({
        code: 'workflow-precondition',
        detail:
          'Test Operator cannot open this record: it is behind a wall they are outside of. Choose somebody inside it.',
      });
    }
    const unknown = await add(f, 'ops.one', { title: 'Look', ownerId: NOBODY });
    expect(unknown.status).toBe(400);
    expect(unknown.text).toContain('Unknown user');
  });

  it('lists the open ones by the day due, those without one last, in pages, and of one record alone', async () => {
    const { f } = setup();
    for (const [title, dueDate, about] of [
      ['No day', null, null],
      ['Later', '2025-08-01', position],
      ['First', '2025-07-01', null],
    ] as const)
      expect((await add(f, 'ops.one', { title, dueDate, about })).status).toBe(201);
    const seen: string[] = [];
    let cursor: string | null = null;
    do {
      const answer = await send(
        f,
        'viewer.one',
        'GET',
        `/api/v1/tasks?limit=1${cursor === null ? '' : `&cursor=${cursor}`}`,
      );
      const page = taskPage.parse(answer.json);
      seen.push(...page.items.map(({ title }) => title));
      cursor = page.nextCursor;
    } while (cursor !== null);
    expect(seen).toEqual(['First', 'Later', 'No day']);
    const ofRecord = await tasksOf(
      f,
      'viewer.one',
      `&entity=${position.entity}&entityId=${position.id}`,
    );
    expect(ofRecord.map(({ title }) => title)).toEqual(['Later']);
    const half = await send(f, 'viewer.one', 'GET', `/api/v1/tasks?entity=${position.entity}`);
    expect(half.status).toBe(400);
    expect(half.text).toContain('Name the record by its kind and its id, or neither');
    expect((await send(f, 'viewer.one', 'GET', '/api/v1/tasks?cursor=nope')).status).toBe(400);
  });

  it('names whom a task can be given to: everyone with a role, by name', async () => {
    const { f } = setup();
    const people = peopleList.parse((await send(f, 'viewer.one', 'GET', '/api/v1/people')).json);
    expect(people.items.map(({ name }) => name)).toEqual(
      Object.values(USERS)
        .map(({ displayName }) => displayName)
        .toSorted(),
    );
  });
});

describe('simulated comments', () => {
  it('says something once, newest first, and never changes it', async () => {
    const { f } = setup();
    const first = await say(f, 'ops.one', position, 'The letter is in.');
    expect(first.status, first.text).toBe(201);
    expect(commentRow.parse(first.json)).toMatchObject({
      body: 'The letter is in.',
      by: { name: 'Test Operator' },
      names: [],
      waitsForYou: false,
    });
    await say(f, 'deal.one', position, 'Read it.');
    const bodies = async (query = ''): Promise<CommentRow[]> =>
      commentPage.parse((await saidOf(f, 'viewer.one', position, query)).json).items;
    expect((await bodies()).map(({ body }) => body)).toEqual(['Read it.', 'The letter is in.']);
    expect((await bodies('&limit=1')).map(({ body }) => body)).toEqual(['Read it.']);
    expect((await say(f, 'ops.one', position, 'x'.repeat(2001))).status).toBe(400);
    expect((await say(f, 'viewer.one', position, 'Mine')).status).toBe(403);
  });

  it('waits for a colleague it names until they have opened the record', async () => {
    const { f } = setup();
    // Whoever writes is not told of it by their own comment.
    await say(f, 'ops.one', position, 'Is this the last one?', [
      USERS.deal.userId,
      USERS.ops.userId,
    ]);
    expect(await mentionsOf(f, 'ops.one')).toEqual([]);
    const [line, ...others] = await mentionsOf(f, 'deal.one');
    expect(others).toEqual([]);
    expect(line).toMatchObject({
      mine: 'owner',
      about: { id: IDS.open },
      facts: { text: 'Is this the last one?', by: 'Test Operator', on: AS_OF },
    });
    const open = (who: string) =>
      send(f, who, 'POST', '/api/v1/comments/opened', { about: position });
    expect(commentsOpened.parse((await open('ops.two')).json)).toEqual({ opened: 0 });
    expect(commentsOpened.parse((await open('deal.one')).json)).toEqual({ opened: 1 });
    expect(commentsOpened.parse((await open('deal.one')).json)).toEqual({ opened: 0 });
    expect(await mentionsOf(f, 'deal.one')).toEqual([]);
  });

  it('follows its record: nothing for an outsider, and a deal is spoken of among those who decide on it', async () => {
    const { f } = setup();
    await say(f, 'deal.three', walled, 'Only for us.');
    for (const who of ['ops.one', 'viewer.one', 'deal.one'])
      expect((await saidOf(f, who, walled)).status).toBe(404);
    const named = await say(f, 'deal.three', walled, 'Look here', [
      USERS.ops.userId,
      USERS.deal.userId,
    ]);
    expect(named.status).toBe(422);
    expect(problemOf(named).detail).toBe(
      'Test Deal Lead and Test Operator cannot open this record: it is behind a wall they are outside of. Choose somebody inside it.',
    );
    expect((await say(f, 'deal.one', deal, 'The model holds.')).status).toBe(201);
    expect(commentPage.parse((await saidOf(f, 'head.one', deal)).json).items).toHaveLength(1);
    for (const who of ['viewer.one', 'ops.one']) {
      const refused = await saidOf(f, who, deal);
      expect([refused.status, problemOf(refused).detail]).toEqual([
        403,
        'Comments on a deal are for the deal team, approvers and the auditor.',
      ]);
    }
    const task: RecordKey = {
      entity: 'deal.diligence_task',
      id: '30000000-0000-4000-8000-000000000611',
    };
    const onTask = await say(f, 'deal.one', task, 'Called them.', [USERS.head.userId]);
    expect(onTask.status, onTask.text).toBe(201);
    expect((await mentionsOf(f, 'head.one'))[0]?.about).toMatchObject({
      entity: 'deal.diligence_task',
      under: { entity: 'deal.opportunity', id: deal.id },
    });
  });

  it('is on the activity trail without its words, and gone when the demo starts over', async () => {
    const { f, state } = setup();
    await say(f, 'ops.one', position, 'A sentence of ours');
    await add(f, 'ops.one', { title: 'A title of ours', about: position });
    const trail = await send(f, 'all.roles', 'GET', '/api/v1/audit/events?limit=100');
    if (trail.status === 200)
      expect(auditPage.parse(trail.json).items.map(({ action }) => action)).toEqual(
        expect.arrayContaining(['comment.add', 'task.add']),
      );
    expect(state.audit.map(({ action }) => action)).toEqual(['comment.add', 'task.add']);
    expect(JSON.stringify(state.audit)).not.toContain('of ours');
    resetPreviewState(state);
    expect(await tasksOf(f, 'ops.one')).toEqual([]);
    expect(commentPage.parse((await saidOf(f, 'ops.one', position)).json).items).toEqual([]);
  });
});
