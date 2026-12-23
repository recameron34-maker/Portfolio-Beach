import {
  commentCreateBody,
  commentListQuery,
  commentsOpenedBody,
  taskCommandBody,
  taskCreateBody,
  taskListQuery,
} from '@pb/contracts';
import type {
  CommentPage,
  CommentRow,
  CommentsOpened,
  PeopleList,
  Person,
  RecordKey,
  RecordKind,
  RecordRef,
  TaskPage,
  TaskRow,
} from '@pb/contracts';
import { attempt, taskMachine } from '@pb/workflows';
import { dayOf } from '../../lib/day.js';
import type { PreviewUser } from '../fixtures.js';
import { jsonResponse, problem, workflowProblem } from '../problems.js';
import type { SimComment, SimTask } from '../state.js';
import {
  byText,
  decodeCursor,
  defineSimRoute,
  encodeCursor,
  pageNewestFirst,
  personOf,
  recordActivity,
  staleIfMatch,
} from './common.js';
import type { SimContext, SortKey } from './common.js';
import { insideWalls, recordsOf } from './records.js';
import type { ReaderRecords } from './records.js';

/*
 * Tasks and comments (docs/18 section 26) simulated in the browser, in the words of
 * apps/api/src/work: each follows the record it is about, so who does not read that finds neither.
 * The session opens on the tasks of the made-up book (openTeamWork, schedule.ts) and on no comment,
 * and what is written lasts as long as it does.
 */

export const refused = (
  instance: string,
  status: number,
  code: string,
  detail: string,
  errors?: { path: string; message: string }[],
): Response =>
  problem(status, code, detail, {
    instance,
    simulated: true,
    ...(errors === undefined ? {} : { errors }),
  });
export const noRecord = (instance: string): Response =>
  refused(instance, 404, 'not-found', 'Record not found');

/** Everybody who works here now, by name: whom a task or a deal is given to and who may vote. */
export const peopleOf = (ctx: SimContext): PreviewUser[] =>
  ctx.recordings.users
    .filter(({ roles }) => roles.length > 0)
    .toSorted((a, b) => byText(a.displayName, b.displayName) || byText(a.userId, b.userId));

export const named = ({ userId, displayName }: PreviewUser): Person => ({
  id: userId,
  name: displayName,
});

/** GET /api/v1/people: whom a task or a deal can be given to, and whom a comment can name. */
export const peopleRoute = defineSimRoute({
  method: 'GET',
  path: '/api/v1/people',
  what: 'query',
  body: null,
  handle: (_req, ctx) => {
    const body: PeopleList = { items: peopleOf(ctx).map(named) };
    return jsonResponse(200, body, { simulated: true });
  },
});

/** The people of these ids, or the refusal of one nobody is or who could not open the record. */
export function insiders(
  ctx: SimContext,
  about: RecordRef | null,
  ids: readonly string[],
  path: string,
  instance: string,
): Person[] | Response {
  const people = peopleOf(ctx).filter(({ userId }) => ids.includes(userId));
  if (people.length < new Set(ids).size)
    return refused(instance, 400, 'validation', 'Invalid body', [
      { path, message: 'Unknown user' },
    ]);
  const outside = people.filter(
    ({ externalId }) => about !== null && !insideWalls(ctx, externalId, about),
  );
  if (outside.length > 0)
    return refused(
      instance,
      422,
      'workflow-precondition',
      `${outside.map(({ displayName }) => displayName).join(' and ')} cannot open this record: it is behind a wall they are outside of. Choose somebody inside it.`,
    );
  return people.map(named);
}

const sameRecord = (a: RecordKey | null, b: RecordKey): boolean =>
  a?.entity === b.entity && a.id === b.id;

/* ---- Tasks ---- */

/** The task as this reader is shown it, or null for one about a record they do not read. */
async function shownTask(records: ReaderRecords, task: SimTask): Promise<TaskRow | null> {
  if (task.about === null) return { ...task, about: null };
  const about = await records.ref(task.about);
  return about === null ? null : { ...task, about };
}

/** Where a task stands in its list: an open one without a day comes last, and so does a done one. */
const placeOf = (task: SimTask): SortKey => ({
  at: `${task.state === 'open' ? (task.dueDate ?? '9999-12-31') : (task.closed?.on ?? '0001-01-01')}T00:00:00Z`,
  id: task.id,
});
const byPlace = (a: SortKey, b: SortKey): number => byText(a.at, b.at) || byText(a.id, b.id);

/** GET /api/v1/tasks: of one record or all, the open ones by the day due, or the done ones, latest first. */
export const tasksRoute = defineSimRoute({
  method: 'GET',
  path: '/api/v1/tasks',
  what: 'query',
  body: null,
  query: taskListQuery,
  handle: async (req, ctx) => {
    const instance = req.url.pathname;
    const { entity, entityId, state, cursor, limit } = req.query;
    if ((entity === undefined) !== (entityId === undefined))
      return refused(instance, 400, 'validation', 'Invalid query', [
        { path: 'entityId', message: 'Name the record by its kind and its id, or neither' },
      ]);
    const from = cursor === undefined ? undefined : decodeCursor(cursor);
    if (from === null) return refused(instance, 400, 'validation', 'Invalid cursor');
    const way = state === 'open' ? 1 : -1;
    const records = recordsOf(ctx, req.credential);
    const asked = [...ctx.state.tasks.values()]
      .filter(
        (task) =>
          task.state === state &&
          (entity === undefined ||
            entityId === undefined ||
            sameRecord(task.about, { entity, id: entityId })) &&
          (from === undefined || way * byPlace(placeOf(task), from) > 0),
      )
      .toSorted((a, b) => way * byPlace(placeOf(a), placeOf(b)));
    const read: { task: SimTask; row: TaskRow }[] = [];
    for (const task of asked) {
      const row = await shownTask(records, task);
      if (row !== null) read.push({ task, row });
    }
    const last = read.length > limit ? read[limit - 1] : undefined;
    const body: TaskPage = {
      items: read.slice(0, limit).map(({ row }) => row),
      nextCursor: last === undefined ? null : encodeCursor(placeOf(last.task)),
    };
    return jsonResponse(200, body, { simulated: true });
  },
});

/** POST /api/v1/tasks: a task about a record or about none, for a person inside its walls or for nobody yet. */
export const createTaskRoute = defineSimRoute({
  method: 'POST',
  path: '/api/v1/tasks',
  what: 'body',
  body: taskCreateBody,
  handle: async (req, ctx) => {
    const instance = req.url.pathname;
    const { about: key, ownerId, title, dueDate, question } = req.body;
    const about = key === null ? null : await recordsOf(ctx, req.credential).ref(key);
    if (key !== null && about === null) return noRecord(instance);
    const people = ownerId === null ? [] : insiders(ctx, about, [ownerId], 'ownerId', instance);
    if (people instanceof Response) return people;
    const task: SimTask = {
      id: ctx.env.newId(),
      title,
      state: taskMachine.initial,
      about: key,
      owner: people[0] ?? null,
      dueDate,
      createdOn: dayOf(ctx.env.now()),
      createdBy: personOf(req.actor),
      question,
      closed: null,
      rowVersion: 1,
    };
    ctx.state.tasks.set(task.id, task);
    recordActivity(ctx, req.actor, {
      action: 'task.add',
      entity: 'task',
      entityId: task.id,
      reason: null,
      from: null,
      to: task.state,
      // As in the API: the trail is read outside the walls, so it carries no title.
      ...(key === null ? {} : { details: { about: key.entity, aboutId: key.id } }),
    });
    const row: TaskRow = { ...task, about };
    return jsonResponse(201, row, { simulated: true, etag: task.rowVersion });
  },
});

/** POST /api/v1/tasks/{id}/commands: change a task, finish it with a note, or open it again. */
export const taskCommandRoute = defineSimRoute({
  method: 'POST',
  path: '/api/v1/tasks/{id}/commands',
  what: 'command',
  body: taskCommandBody,
  handle: async (req, ctx) => {
    const instance = req.url.pathname;
    const body = req.body;
    const task = ctx.state.tasks.get(req.params.id ?? '');
    const row = task === undefined ? null : await shownTask(recordsOf(ctx, req.credential), task);
    if (task === undefined || row === null)
      return refused(instance, 404, 'not-found', 'Task not found');
    const stale = staleIfMatch(req.headers, task.rowVersion, instance);
    if (stale !== null) return stale;
    const moved = attempt(taskMachine, task.state, body.command, {
      actorId: req.actor.userId,
      actorRoles: req.actor.roles,
      record: { people: task.owner === null ? [] : [task.owner.id] },
    });
    if (!moved.ok) return workflowProblem(moved, { instance, simulated: true });
    const next: SimTask = { ...task, state: moved.to, rowVersion: task.rowVersion + 1 };
    if (body.command === 'change') {
      if (body.title !== undefined) next.title = body.title;
      if (body.dueDate !== undefined) next.dueDate = body.dueDate;
      if (body.ownerId === null) next.owner = null;
      else if (body.ownerId !== undefined && body.ownerId !== task.owner?.id) {
        const people = insiders(ctx, row.about, [body.ownerId], 'ownerId', instance);
        if (people instanceof Response) return people;
        next.owner = people[0] ?? null;
      }
    }
    if (body.command === 'done')
      next.closed = {
        on: dayOf(ctx.env.now()),
        by: personOf(req.actor),
        note: body.note ?? null,
      };
    ctx.state.tasks.set(next.id, next);
    recordActivity(ctx, req.actor, {
      action: `task.${body.command}`,
      entity: 'task',
      entityId: next.id,
      reason: null,
      from: task.state,
      to: next.state,
      details: {},
    });
    const shown: TaskRow = { ...next, about: row.about };
    return jsonResponse(200, shown, { simulated: true, etag: next.rowVersion });
  },
});

/* ---- Comments ---- */

const DEALS: readonly RecordKind[] = ['deal.opportunity', 'deal.diligence_task'];
const DEAL_READERS: readonly string[] = ['deal_team', 'approver', 'auditor'];

/** A deal is read by more people than what is said about it (pb.comment_readable, decision 0040 D8). */
export const readsComments = (entity: RecordKind, roles: readonly string[]): boolean =>
  !DEALS.includes(entity) || roles.some((role) => DEAL_READERS.includes(role));

/** How much was said about a record in this session, or null for a reader who is not shown it. */
export const commentsCounted = (
  ctx: SimContext,
  key: RecordKey,
  { roles }: { roles: readonly string[] },
): number | null =>
  readsComments(key.entity, roles)
    ? ctx.state.comments.filter((one) => sameRecord(one.about, key)).length
    : null;

const shownComment = (
  { id, body, by, at, names, openedBy }: SimComment,
  reader: string,
): CommentRow => ({
  id,
  body,
  by,
  at: `${at.slice(0, 19)}Z`,
  names,
  waitsForYou: names.some((person) => person.id === reader) && !openedBy.has(reader),
});

/** The record, or the refusal of what is said about it: none is there, or it is not for this role. */
async function commented(
  ctx: SimContext,
  credential: string,
  roles: readonly string[],
  key: RecordKey,
  instance: string,
): Promise<RecordRef | Response> {
  const about = await recordsOf(ctx, credential).ref(key);
  if (about === null) return noRecord(instance);
  return readsComments(key.entity, roles)
    ? about
    : refused(
        instance,
        403,
        'forbidden',
        'Comments on a deal are for the deal team, approvers and the auditor.',
      );
}

/** GET /api/v1/comments: what was said about one record, the newest first. */
export const commentsRoute = defineSimRoute({
  method: 'GET',
  path: '/api/v1/comments',
  what: 'query',
  body: null,
  query: commentListQuery,
  handle: async (req, ctx) => {
    const instance = req.url.pathname;
    const { entity, entityId: id, cursor, limit } = req.query;
    const key = { entity, id };
    const about = await commented(ctx, req.credential, req.actor.roles, key, instance);
    if (about instanceof Response) return about;
    const page = pageNewestFirst(
      ctx.state.comments.filter((one) => sameRecord(one.about, key)),
      (one) => ({ at: one.at, id: one.id }),
      { limit, cursor },
    );
    if (page === null) return refused(instance, 400, 'validation', 'Invalid cursor');
    const body: CommentPage = {
      items: page.items.map((one) => shownComment(one, req.actor.userId)),
      nextCursor: page.nextCursor,
    };
    return jsonResponse(200, body, { simulated: true });
  },
});

/** POST /api/v1/comments: say something about a record, naming colleagues inside its walls. */
export const createCommentRoute = defineSimRoute({
  method: 'POST',
  path: '/api/v1/comments',
  what: 'body',
  body: commentCreateBody,
  handle: async (req, ctx) => {
    const instance = req.url.pathname;
    const { about: key, body, names } = req.body;
    const about = await commented(ctx, req.credential, req.actor.roles, key, instance);
    if (about instanceof Response) return about;
    const others = names.filter((id) => id !== req.actor.userId);
    const people = insiders(ctx, about, others, 'names', instance);
    if (people instanceof Response) return people;
    const said: SimComment = {
      id: ctx.env.newId(),
      about: key,
      body,
      by: personOf(req.actor),
      at: ctx.env.now(),
      names: people,
      openedBy: new Set(),
    };
    ctx.state.comments.push(said);
    recordActivity(ctx, req.actor, {
      action: 'comment.add',
      entity: 'comment',
      entityId: said.id,
      reason: null,
      from: null,
      to: null,
      details: { about: key.entity, aboutId: key.id, names: people.length },
    });
    return jsonResponse(201, shownComment(said, req.actor.userId), { simulated: true });
  },
});

/** POST /api/v1/comments/opened: the reader has the record open, so what names them stops waiting. */
export const openCommentsRoute = defineSimRoute({
  method: 'POST',
  path: '/api/v1/comments/opened',
  what: 'body',
  body: commentsOpenedBody,
  handle: async (req, ctx) => {
    const { about: key } = req.body;
    if ((await recordsOf(ctx, req.credential).ref(key)) === null) return noRecord(req.url.pathname);
    const reader = req.actor.userId;
    const waiting = ctx.state.comments.filter(
      (one) => sameRecord(one.about, key) && shownComment(one, reader).waitsForYou,
    );
    for (const { openedBy } of waiting) openedBy.add(reader);
    const body: CommentsOpened = { opened: waiting.length };
    return jsonResponse(200, body, { simulated: true });
  },
});
