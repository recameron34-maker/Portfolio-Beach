import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  commentPage,
  commentRow,
  commentsOpened,
  opportunityDetail,
  peopleList,
  problemDetails,
  taskPage,
  taskRow,
  workPage,
} from '@pb/contracts';
import type { CommentRow, RecordKey, TaskRow } from '@pb/contracts';
import { SYSTEM_USER_ID } from '@pb/db';
import { TASK_ROLES, forbiddenPairs, taskMachine } from '@pb/workflows';
import { startHarness } from './harness.js';
import type { Harness } from './harness.js';

/** Tasks and comments (decision 0041 D32, docs/18 section 26): each follows the record it is about. */
describe('tasks and comments', () => {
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
  const walled = (): RecordKey => on('core.investment', walledId());
  const open = (): RecordKey => on('core.investment', position().id);
  /** A deal team member inside the wall, and one outside it. */
  const inside = (): string =>
    h.dataset.users.find(
      (u) => u.roles.includes('deal_team') && h.dataset.walls[0]!.memberUserIds.includes(u.id),
    )!.externalId;
  const outside = (): string =>
    h.dataset.users.find(
      (u) => u.roles.includes('deal_team') && !h.dataset.walls[0]!.memberUserIds.includes(u.id),
    )!.externalId;

  const get = (who: string, path: string) =>
    h.http().get(`/api/v1${path}`).set('authorization', h.as(who));
  const post = (who: string, path: string, body: object, headers: Record<string, string> = {}) =>
    h
      .http()
      .post(`/api/v1${path}`)
      .set('authorization', h.as(who))
      .set('x-request-id', 'req-work')
      .set(headers)
      .send(body);
  const add = async (who: string, body: object): Promise<TaskRow> =>
    taskRow.parse((await post(who, '/tasks', body).expect(201)).body);
  const move = async (who: string, id: string, body: object): Promise<TaskRow> =>
    taskRow.parse((await post(who, `/tasks/${id}/commands`, body).expect(200)).body);
  const about = (key: RecordKey): string => `entity=${key.entity}&entityId=${key.id}`;
  const tasksOf = async (who: string, query: string): Promise<TaskRow[]> =>
    taskPage.parse((await get(who, `/tasks?${query}`).expect(200)).body).items;
  const say = async (who: string, body: object): Promise<CommentRow> =>
    commentRow.parse((await post(who, '/comments', body).expect(201)).body);
  const said = async (who: string, key: RecordKey): Promise<CommentRow[]> =>
    commentPage.parse((await get(who, `/comments?${about(key)}`).expect(200)).body).items;
  const detail = (body: unknown): string => problemDetails.parse(body).detail ?? '';
  const events = async (action: string, id: string) =>
    h.runtime.db.query<{ details: Record<string, unknown> }>(
      'select details from audit.event where action = $1 and entity_id = $2 order by id',
      [action, id],
    );

  describe('tasks', () => {
    it('is given to somebody, done with a note, and says what was written when it is opened again', async () => {
      const made = await add('ops.one', {
        title: '  Ask for the budget of next year ',
        about: open(),
        ownerId: user('deal.two').id,
        dueDate: '2025-07-11',
      });
      expect(made).toMatchObject({
        title: 'Ask for the budget of next year',
        state: 'open',
        about: { ...open(), under: null },
        owner: person('deal.two'),
        dueDate: '2025-07-11',
        createdBy: person('ops.one'),
        question: null,
        closed: null,
      });
      // A position is named by its company and our vehicle: two vehicles can hold one company.
      const { portfolioCompanyId, vehicleId } = position();
      const company = h.dataset.portfolioCompanies.find((c) => c.id === portfolioCompanyId)!;
      const vehicle = h.dataset.vehicles.find((v) => v.id === vehicleId)!;
      expect(made.about?.name).toBe(`${company.name}, ${vehicle.name}`);

      const done = await move('deal.two', made.id, { command: 'done', note: 'It is on file.' });
      expect(done).toMatchObject({
        state: 'done',
        closed: { by: person('deal.two'), note: 'It is on file.' },
      });
      const again = await move('head.one', made.id, { command: 'reopen' });
      expect(again).toMatchObject({ state: 'open', closed: { note: 'It is on file.' } });
      const changed = await move('ops.one', made.id, {
        command: 'change',
        title: 'Ask for the budget and the covenant sheet',
        ownerId: null,
        dueDate: null,
      });
      expect(changed).toMatchObject({
        title: 'Ask for the budget and the covenant sheet',
        owner: null,
        dueDate: null,
      });
      // The audit trail is read outside the walls: what happened, and never a title or a note.
      const trail = [
        ...(await events('task.add', made.id)),
        ...(await events('task.done', made.id)),
        ...(await events('task.reopen', made.id)),
        ...(await events('task.change', made.id)),
      ].map((e) => e.details);
      expect(trail).toMatchObject([
        { about: open(), ownerId: user('deal.two').id, dueDate: '2025-07-11' },
        { state: { before: 'open', after: 'done' }, note: true },
        { state: { before: 'done', after: 'open' } },
        { titleChanged: true, owner: { before: user('deal.two').id, after: null } },
      ]);
      expect(JSON.stringify(trail)).not.toMatch(/budget|on file/);
    });

    it('is about nothing on record, or a question of a client with who asked and when', async () => {
      const made = await add('ir.one', { title: 'Book the room for the review' });
      expect(made).toMatchObject({ about: null, owner: null, dueDate: null });
      const client = h.dataset.clients.find((c) => user('ir.one').clientIds.includes(c.id))!;
      const asked = await add('ir.one', {
        title: 'How much is left to call?',
        about: on('core.client', client.id),
        dueDate: '2025-07-04',
        question: { askedBy: 'Their controller', askedOn: '2025-06-27' },
      });
      expect(asked).toMatchObject({
        about: { name: client.name },
        question: { askedBy: 'Their controller', askedOn: '2025-06-27' },
      });
      // Whoever reads the client reads its question; investor relations of another client does not.
      expect((await tasksOf('ops.one', about(asked.about!))).map((t) => t.id)).toEqual([asked.id]);
      const other = h.dataset.clients.find((c) => !user('ir.two').clientIds.includes(c.id))!;
      const theirs = await add('ops.one', {
        title: 'Send the schedule',
        about: on('core.client', other.id),
      });
      expect(await tasksOf('ir.two', about(theirs.about!))).toEqual([]);
      await post('ir.two', `/tasks/${theirs.id}/commands`, { command: 'done' }).expect(404);
      expect((await tasksOf('viewer.one', 'limit=200')).map((t) => t.id)).not.toContain(theirs.id);

      const refused = await post('ops.one', '/tasks', {
        title: 'How much is left?',
        about: open(),
        question: { askedBy: 'Somebody', askedOn: '2025-06-27' },
      }).expect(400);
      expect(problemDetails.parse(refused.body).errors?.[0]?.path).toBe('question');
    });

    it('about a walled record is for those inside the wall only', async () => {
      const made = await add(inside(), {
        title: 'Read the draft terms',
        about: walled(),
        ownerId: user(inside()).id,
      });
      const version = h.dataset.valuations.find((v) => v.investmentId === walledId())!;
      const onValue = await add(inside(), {
        title: 'Look at the value again',
        about: on('mon.valuation', version.id),
      });
      for (const who of [outside(), 'ops.one', 'viewer.one', 'admin.one', 'audit.one']) {
        const seen = (await tasksOf(who, 'limit=200')).map((t) => t.id);
        expect(seen, who).not.toContain(made.id);
        expect(seen, who).not.toContain(onValue.id);
        expect(await tasksOf(who, about(walled())), who).toEqual([]);
      }
      expect((await tasksOf(inside(), about(walled()))).map((t) => t.id)).toEqual([made.id]);
      // Outside the wall the record is not there: not to give a task about, not to finish one.
      await post(outside(), '/tasks', { title: 'Ask about it', about: walled() }).expect(404);
      await post(outside(), `/tasks/${made.id}/commands`, { command: 'done' }).expect(404);
      // Nobody is given what they could not open, and the refusal says who.
      const refused = await post(inside(), '/tasks', {
        title: 'Check the terms',
        about: walled(),
        ownerId: user('ops.one').id,
      }).expect(422);
      expect(detail(refused.body)).toBe(
        `${user('ops.one').displayName} cannot open this record: it is behind a wall they are outside of. Choose somebody inside it.`,
      );
      await post(inside(), `/tasks/${made.id}/commands`, {
        command: 'change',
        ownerId: user(outside()).id,
      }).expect(422);
    });

    it('moves by its table: a forbidden move is a conflict, a stale row version is refused', async () => {
      const made = await add('ops.one', { title: 'Tidy the folder' });
      const states = { open: made, done: await add('ops.one', { title: 'Tidy the other folder' }) };
      states.done = await move('ops.one', states.done.id, { command: 'done' });
      for (const { from, command } of forbiddenPairs(taskMachine))
        await post('ops.one', `/tasks/${states[from].id}/commands`, { command }).expect(409);
      const stale = { 'if-match': '"99"' };
      await post('ops.one', `/tasks/${made.id}/commands`, { command: 'done' }, stale).expect(412);
      const fresh = { 'if-match': `"${made.rowVersion}"` };
      await post('ops.one', `/tasks/${made.id}/commands`, { command: 'done' }, fresh).expect(200);
      await post('ops.one', '/tasks/nothing/commands', { command: 'done' }).expect(404);
    });

    it('is written by whoever works on the book; a viewer, the auditor and a platform admin read', async () => {
      const writers = h.dataset.users.filter((u) =>
        u.roles.some((r) => (TASK_ROLES as readonly string[]).includes(r)),
      );
      for (const u of h.dataset.users)
        await post(u.externalId, '/tasks', { title: 'Check' }).expect(
          writers.includes(u) ? 201 : 403,
        );
      const made = await add('ops.one', { title: 'Read me' });
      const change = { command: 'change', title: 'Read me twice' };
      for (const who of ['viewer.one', 'audit.one', 'admin.one']) {
        await post(who, `/tasks/${made.id}/commands`, change).expect(403);
        // It is somebody else's: only whoever works on the book finishes it for them.
        await post(who, `/tasks/${made.id}/commands`, { command: 'done' }).expect(422);
        expect((await tasksOf(who, 'limit=200')).map((t) => t.id)).toContain(made.id);
      }
    });

    it('is finished and opened again by whom it was given to, whatever their role', async () => {
      const { id } = await add('ops.one', {
        title: 'Read the letter',
        ownerId: user('viewer.one').id,
      });
      const done = await move('viewer.one', id, { command: 'done', note: 'Nothing is new in it.' });
      expect(done).toMatchObject({
        state: 'done',
        closed: { by: person('viewer.one'), note: 'Nothing is new in it.' },
      });
      expect((await move('viewer.one', id, { command: 'reopen' })).state).toBe('open');
      // To give it to somebody else, or to put its day off, is for whoever works on the book.
      const away = { command: 'change', ownerId: null };
      await post('viewer.one', `/tasks/${id}/commands`, away).expect(403);
      await move('ops.one', id, away);
      await post('viewer.one', `/tasks/${id}/commands`, { command: 'done' }).expect(422);
    });

    it('waits for somebody again once whoever has it left, or is put outside the wall of its record', async () => {
      const gone = user('deal.three');
      const left = await add('ops.one', {
        title: 'Read the lease',
        ownerId: gone.id,
        dueDate: h.dataset.asOf,
      });
      const kept = await add('ops.one', { title: 'File the lease', ownerId: gone.id });
      await move('ops.one', kept.id, { command: 'change', ownerId: user('ops.two').id });
      const member = user(inside());
      const behind = await add(inside(), {
        title: 'Read the draft terms again',
        about: walled(),
        ownerId: member.id,
      });
      const second = h.dataset.users.find(
        (u) =>
          u.id !== member.id &&
          u.roles.some((r) => r === 'deal_team' || r === 'approver') &&
          h.dataset.walls[0]!.memberUserIds.includes(u.id),
      )!;
      const waiting = async (who: string) =>
        workPage.parse((await get(who, '/work?who=nobody').expect(200)).body);
      const before = await waiting('ops.one');
      expect(before.lines.map(({ id }) => id)).not.toContain(left.id);
      await h.runtime.db.query('update core.app_user set is_active = false where id = $1', [
        gone.id,
      ]);
      const wall = await h.runtime.db.query<{ wall_id: string }>(
        'delete from core.wall_member where user_id = $1 returning wall_id',
        [member.id],
      );
      try {
        const page = await waiting('ops.one');
        const line = page.lines.find(({ id }) => id === left.id);
        expect(line).toMatchObject({
          mine: null,
          when: 'this_week',
          with: { person: { ...person('deal.three'), gone: true }, roles: [] },
        });
        expect(page.counts.nobody).toBe(before.counts.nobody + 1);
        expect(page.lines.map(({ id }) => id)).not.toContain(kept.id);
        expect((await tasksOf('ops.one', 'limit=200')).find(({ id }) => id === left.id)).toEqual({
          ...left,
          owner: { ...person('deal.three'), gone: true },
        });
        // Whoever is still inside the wall learns it; nobody outside it learns that there is a task.
        const inWall = (await waiting(second.externalId)).lines.find(({ id }) => id === behind.id);
        expect(inWall?.with.person).toEqual({ ...person(inside()), gone: true });
        expect(page.lines.map(({ id }) => id)).not.toContain(behind.id);
        expect((await waiting(member.externalId)).lines.map(({ id }) => id)).not.toContain(
          behind.id,
        );
        await move('ops.one', left.id, { command: 'change', ownerId: user('ops.two').id });
        expect((await waiting('ops.one')).counts.nobody).toBe(before.counts.nobody);
      } finally {
        await h.runtime.db.query('update core.app_user set is_active = true where id = $1', [
          gone.id,
        ]);
        for (const { wall_id } of wall)
          await h.runtime.db.query(
            'insert into core.wall_member (wall_id, user_id) values ($1, $2)',
            [wall_id, member.id],
          );
      }
    });

    it('leaves the next step of a note to its note: it is in no list here and takes no command', async () => {
      const position = h.dataset.investments.find((i) => i.investmentNumber === 'INV-0002')!;
      const nextStep = {
        title: 'Read the plan',
        ownerId: user('deal.two').id,
        dueDate: h.dataset.asOf,
      };
      await post(
        'deal.two',
        `/investments/${position.id}/interactions`,
        {
          type: 'meeting',
          occurredOn: h.dataset.asOf,
          contactIds: [],
          note: 'They send the plan.',
          nextStep,
        },
        { 'idempotency-key': 'a-note-with-a-step' },
      ).expect(201);
      const [step] = await h.runtime.db.query<{ id: string }>(
        `select id from ops.task where title = $1`,
        [nextStep.title],
      );
      for (const query of ['limit=200', 'limit=200&state=done', `limit=200&${about(open())}`])
        expect((await tasksOf('deal.two', query)).map(({ id }) => id)).not.toContain(step!.id);
      for (const command of taskMachine.commands)
        await post('deal.two', `/tasks/${step!.id}/commands`, { command }).expect(404);
    });

    it('lists open tasks by the day they are due, those without one last, page by page', async () => {
      const vehicle = on('core.vehicle', h.dataset.vehicles[0]!.id);
      const days = ['2025-08-01', null, '2025-07-02', '2025-07-02', null];
      for (const [i, dueDate] of days.entries())
        await add('ops.one', { title: `Step ${i}`, about: vehicle, dueDate });
      const all = await tasksOf('ops.one', about(vehicle));
      expect(all.map((t) => t.dueDate)).toEqual([
        '2025-07-02',
        '2025-07-02',
        '2025-08-01',
        null,
        null,
      ]);
      const pages: string[] = [];
      let cursor: string | null = null;
      do {
        const more: string = cursor === null ? '' : `&cursor=${cursor}`;
        const page = taskPage.parse(
          (await get('ops.one', `/tasks?${about(vehicle)}&limit=2${more}`).expect(200)).body,
        );
        pages.push(...page.items.map((t) => t.id));
        cursor = page.nextCursor;
      } while (cursor !== null);
      expect(pages).toEqual(all.map((t) => t.id));
      for (const t of all) await move('ops.one', t.id, { command: 'done' });
      const done = await tasksOf('ops.one', `${about(vehicle)}&state=done`);
      expect(done).toHaveLength(days.length);
      const first = taskPage.parse(
        (await get('ops.one', `/tasks?${about(vehicle)}&state=done&limit=3`).expect(200)).body,
      );
      const rest = taskPage.parse(
        (
          await get(
            'ops.one',
            `/tasks?${about(vehicle)}&state=done&limit=3&cursor=${first.nextCursor}`,
          ).expect(200)
        ).body,
      );
      expect([...first.items, ...rest.items].map((t) => t.id)).toEqual(done.map((t) => t.id));
      await get('ops.one', '/tasks?entity=core.vehicle').expect(400);
      await get('ops.one', '/tasks?cursor=bm9uc2Vuc2U').expect(400);
    });

    it('is given to a person on record, never to one who left or is not there', async () => {
      const gone = user('deal.three');
      await h.runtime.db.query('update core.app_user set is_active = false where id = $1', [
        gone.id,
      ]);
      try {
        await post('ops.one', '/tasks', { title: 'Check', ownerId: gone.id }).expect(400);
        const people = peopleList.parse((await get('ops.one', '/people').expect(200)).body).items;
        expect(people.map((p) => p.id)).not.toContain(gone.id);
        expect(people.map((p) => p.id)).not.toContain(SYSTEM_USER_ID);
        expect(people).toHaveLength(h.dataset.users.length - 1);
        expect(people.map((p) => p.name)).toEqual(people.map((p) => p.name).sort());
      } finally {
        await h.runtime.db.query('update core.app_user set is_active = true where id = $1', [
          gone.id,
        ]);
      }
      const nobody = '99999999-0000-4000-8000-000000000001';
      await post('ops.one', '/tasks', { title: 'Check', ownerId: nobody }).expect(400);
    });
  });

  describe('comments', () => {
    it('stand under the record, the newest first, and wait for whom they name until it is open', async () => {
      const first = await say('deal.two', { about: open(), body: ' The new plan is on file. ' });
      expect(first).toMatchObject({
        body: 'The new plan is on file.',
        by: person('deal.two'),
        names: [],
        waitsForYou: false,
      });
      const second = await say('ops.one', {
        about: open(),
        body: 'Please look at the covenant.',
        names: [user('deal.two').id, user('head.one').id, user('ops.one').id],
      });
      // Nobody names themselves.
      expect(second.names.map((n) => n.id).sort()).toEqual(
        [user('deal.two').id, user('head.one').id].sort(),
      );
      const forDealTeam = await said('deal.two', open());
      expect(forDealTeam.map((c) => [c.id, c.waitsForYou])).toEqual([
        [second.id, true],
        [first.id, false],
      ]);
      const opened = await post('deal.two', '/comments/opened', { about: open() }).expect(200);
      expect(commentsOpened.parse(opened.body)).toEqual({ opened: 1 });
      expect((await said('deal.two', open()))[0]?.waitsForYou).toBe(false);
      // It still waits for the other one.
      expect((await said('head.one', open()))[0]?.waitsForYou).toBe(true);
      expect(
        (await post('deal.two', '/comments/opened', { about: open() }).expect(200)).body,
      ).toEqual({ opened: 0 });
      const trail = await events('comment.add', second.id);
      expect(trail.map((e) => e.details)).toEqual([{ about: open(), names: 2 }]);
    });

    it('on a walled record is not there for anyone outside, and names nobody who is', async () => {
      const made = await say(inside(), { about: walled(), body: 'The price moved.' });
      for (const who of [outside(), 'ops.one', 'viewer.one', 'audit.one']) {
        await get(who, `/comments?${about(walled())}`).expect(404);
        await post(who, '/comments/opened', { about: walled() }).expect(404);
      }
      await post(outside(), '/comments', { about: walled(), body: 'Why?' }).expect(404);
      expect((await said(inside(), walled())).map((c) => c.id)).toEqual([made.id]);
      const refused = await post(inside(), '/comments', {
        about: walled(),
        body: 'Please look.',
        names: [user('ops.one').id, user('head.one').id],
      }).expect(422);
      expect(detail(refused.body)).toContain(user('ops.one').displayName);
      expect(detail(refused.body)).not.toContain(user('head.one').displayName);
    });

    it('on a deal is for the deal team, approvers and the auditor (decision 0040 D8)', async () => {
      const deal = on('deal.opportunity', h.dataset.scenarios.sourced_deal![0]!);
      const task = h.dataset.diligenceTasks!.find((t) => t.opportunityId === deal.id)!;
      for (const key of [deal, on('deal.diligence_task', task.id)]) {
        const made = await say('deal.one', { about: key, body: 'The price is high.' });
        for (const who of ['deal.one', 'head.one', 'audit.one'])
          expect(
            (await said(who, key)).map((c) => c.id),
            who,
          ).toEqual([made.id]);
        for (const who of ['ops.one', 'ir.one', 'viewer.one'])
          await get(who, `/comments?${about(key)}`).expect(403);
        await post('ops.one', '/comments', { about: key, body: 'Seen.' }).expect(403);
      }
      // The deal says how much was said about each of its tasks, to those who are shown it.
      const counted = async (who: string): Promise<Record<string, number | null>> =>
        Object.fromEntries(
          opportunityDetail
            .parse((await get(who, `/opportunities/${deal.id}`).expect(200)).body)
            .diligenceTasks.map((t) => [t.id, t.comments]),
        );
      const tasks = h.dataset.diligenceTasks!.filter((t) => t.opportunityId === deal.id);
      for (const who of ['deal.one', 'head.one', 'audit.one'])
        expect(await counted(who), who).toEqual(
          Object.fromEntries(tasks.map((t) => [t.id, t.id === task.id ? 1 : 0])),
        );
      expect(await counted('viewer.one')).toEqual(
        Object.fromEntries(tasks.map((t) => [t.id, null])),
      );
    });

    it('is up to 2,000 characters of text, and nobody changes or deletes one', async () => {
      await say('ops.one', { about: open(), body: 'a'.repeat(2000) });
      await post('ops.one', '/comments', { about: open(), body: 'a'.repeat(2001) }).expect(400);
      await post('ops.one', '/comments', { about: open(), body: '   ' }).expect(400);
      await post('viewer.one', '/comments', { about: open(), body: 'Seen.' }).expect(403);
      const made = await say('ops.one', { about: open(), body: 'Seen.' });
      for (const method of ['patch', 'put', 'delete'] as const)
        await h
          .http()
          [method](`/api/v1/comments/${made.id}`)
          .set('authorization', h.as('ops.one'))
          .expect(404);
    });
  });
});
