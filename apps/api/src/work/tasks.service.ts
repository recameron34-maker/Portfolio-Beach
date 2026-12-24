import { Inject, Injectable } from '@nestjs/common';
import { and, asc, desc, eq, ne, sql } from 'drizzle-orm';
import type { SQL } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import type { z } from 'zod';
import type { AdapterSet, Principal } from '@pb/adapters';
import { isCalendarDate } from '@pb/calc';
import { recordKind, taskState } from '@pb/contracts';
import type {
  RecordKey,
  TaskCommandBody,
  TaskCreateBody,
  TaskPage,
  TaskRow,
  taskListQuery,
} from '@pb/contracts';
import { schema } from '@pb/db';
import type { Tx } from '@pb/db';
import { attempt, taskMachine } from '@pb/workflows';
import { decodeCursor, encodeCursor } from '../common/cursor.js';
import { dayOnRecord, zoneOf } from '../common/dates.js';
import { ProblemError, workflowProblem } from '../common/problem.js';
import { requireFreshRow } from '../common/row-version.js';
import { ADAPTERS } from '../common/tokens.js';
import { requireUuid } from '../common/validate.js';
import { DbService } from '../db/db.service.js';
import { NOTE_ENTITY } from '../relationships/interactions.js';
import {
  givenToOf,
  isShutOut,
  loadRecordRefs,
  recordKeyText,
  requireInside,
  requireRecord,
} from './records.js';

/*
 * Tasks (decision 0041 D32, docs/18 section 26). A task follows the record it is about: one about
 * a walled position is read, given and finished inside its wall only, which row-level security
 * holds (migration 0096). Whoever it is given to must be able to open that record. The audit trail
 * is read outside the walls, so its events carry no title and no note, only that there is one.
 */

const task = schema.task;
const owner = alias(schema.appUser, 'task_owner');
const author = alias(schema.appUser, 'task_author');
const closer = alias(schema.appUser, 'task_closer');
const ENTITY = 'ops.task';
const NOT_FOUND = 'Task not found';
/** What regarding_entity says of a task about nothing on record. */
const NOTHING = 'none';
/** What a note asks for next is kept, given and finished with the note (docs/18 section 27). */
export const ofNoNote = ne(task.regardingEntity, NOTE_ENTITY);

const columns = (zone: string) => ({
  id: task.id,
  title: task.title,
  state: task.state,
  entity: task.regardingEntity,
  recordId: task.regardingId,
  ownerId: task.ownerId,
  ownerName: owner.displayName,
  ownerGone: isShutOut(owner, task.regardingEntity, task.regardingId),
  dueDate: task.dueDate,
  createdOn: dayOnRecord(task.createdAt, zone),
  createdBy: task.createdBy,
  createdByName: author.displayName,
  askedBy: task.askedBy,
  askedOn: task.askedOn,
  closedOn: sql<string | null>`${dayOnRecord(task.closedAt, zone)}`,
  closedBy: task.closedBy,
  closedByName: closer.displayName,
  closingNote: task.closingNote,
  rowVersion: task.rowVersion,
});

/** The key a page ends on: the day it is sorted by (or none), and the id. */
const PAGE_CURSOR =
  /^(\d{4}-\d{2}-\d{2}|none)\|([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/;

const personOf = (id: string | null, name: string | null): { id: string; name: string } | null =>
  id === null || name === null ? null : { id, name };

/** Tasks the caller reads, as the contract shows them, in the order given. */
export async function loadTasks(
  tx: Tx,
  zone: string,
  where: SQL | undefined,
  options: { orderBy?: SQL[]; limit?: number } = {},
): Promise<TaskRow[]> {
  const query = tx
    .select(columns(zone))
    .from(task)
    .leftJoin(owner, eq(owner.id, task.ownerId))
    .leftJoin(author, eq(author.id, task.createdBy))
    .leftJoin(closer, eq(closer.id, task.closedBy))
    .where(and(ofNoNote, where))
    .orderBy(...(options.orderBy ?? [asc(task.dueDate), asc(task.id)]));
  const rows = await (options.limit === undefined ? query : query.limit(options.limit));
  const about = new Map<string, RecordKey>();
  for (const row of rows) {
    const entity = recordKind.safeParse(row.entity);
    if (entity.success && row.recordId !== null)
      about.set(row.id, { entity: entity.data, id: row.recordId });
  }
  const records = await loadRecordRefs(tx, zone, [...about.values()]);
  return rows.map((row) => {
    const key = about.get(row.id);
    return {
      id: row.id,
      title: row.title,
      state: taskState.parse(row.state),
      about: key === undefined ? null : (records.get(recordKeyText(key)) ?? null),
      owner: givenToOf(row.ownerId, row.ownerName, row.ownerGone),
      dueDate: row.dueDate,
      createdOn: row.createdOn,
      createdBy: personOf(row.createdBy, row.createdByName),
      question:
        row.askedBy === null || row.askedOn === null
          ? null
          : { askedBy: row.askedBy, askedOn: row.askedOn },
      closed:
        row.closedOn === null
          ? null
          : {
              on: row.closedOn,
              by: personOf(row.closedBy, row.closedByName),
              note: row.closingNote,
            },
      rowVersion: row.rowVersion,
    };
  });
}

/** The tasks about one record. */
export const tasksAbout = ({ entity, id }: RecordKey): SQL | undefined =>
  and(eq(task.regardingEntity, entity), eq(task.regardingId, id));

@Injectable()
export class TasksService {
  constructor(
    private readonly db: DbService,
    @Inject(ADAPTERS) private readonly adapters: AdapterSet,
  ) {}

  private get zone(): string {
    return zoneOf(this.adapters.clock);
  }

  async list(
    principal: Principal,
    requestId: string,
    opts: z.infer<typeof taskListQuery>,
  ): Promise<TaskPage> {
    if ((opts.entity === undefined) !== (opts.entityId === undefined))
      throw new ProblemError(400, 'validation', 'Invalid query', [
        { path: 'entityId', message: 'Name the record by its kind and its id, or neither' },
      ]);
    return this.db.run(principal, requestId, async (tx) => {
      const conditions: (SQL | undefined)[] = [eq(task.state, opts.state)];
      if (opts.entity !== undefined && opts.entityId !== undefined)
        conditions.push(tasksAbout({ entity: opts.entity, id: opts.entityId }));
      const open = opts.state === 'open';
      const key = open
        ? sql`coalesce(${task.dueDate}, 'infinity'::date)`
        : sql`coalesce((${task.closedAt} at time zone ${this.zone})::date, '-infinity'::date)`;
      if (opts.cursor !== undefined) {
        const [at = '', id = ''] = decodeCursor(opts.cursor, PAGE_CURSOR);
        if (at !== 'none' && !isCalendarDate(at))
          throw new ProblemError(400, 'validation', 'Invalid cursor');
        const from = at === 'none' ? (open ? 'infinity' : '-infinity') : at;
        conditions.push(
          open
            ? sql`(${key}, ${task.id}) > (${from}::date, ${id}::uuid)`
            : sql`(${key}, ${task.id}) < (${from}::date, ${id}::uuid)`,
        );
      }
      const rows = await loadTasks(tx, this.zone, and(...conditions), {
        orderBy: open ? [asc(key), asc(task.id)] : [desc(key), desc(task.id)],
        limit: opts.limit + 1,
      });
      const items = rows.slice(0, opts.limit);
      const last = items.at(-1);
      return {
        items,
        nextCursor:
          rows.length > opts.limit && last !== undefined
            ? encodeCursor([(open ? last.dueDate : last.closed?.on) ?? 'none', last.id])
            : null,
      };
    });
  }

  async create(principal: Principal, requestId: string, body: TaskCreateBody): Promise<TaskRow> {
    return this.db.run(principal, requestId, async (tx, audit) => {
      if (body.about !== null) await requireRecord(tx, body.about);
      if (body.ownerId !== null) await requireInside(tx, body.about, [body.ownerId], 'ownerId');
      const inserted = (
        await tx
          .insert(task)
          .values({
            regardingEntity: body.about?.entity ?? NOTHING,
            regardingId: body.about?.id ?? null,
            title: body.title,
            ownerId: body.ownerId,
            dueDate: body.dueDate,
            askedBy: body.question?.askedBy ?? null,
            askedOn: body.question?.askedOn ?? null,
            state: taskMachine.initial,
          })
          .returning()
      )[0];
      if (inserted === undefined)
        throw new ProblemError(500, 'internal', 'task: the task was not written');
      await audit({
        action: 'task.add',
        entity: ENTITY,
        entityId: inserted.id,
        details: {
          about: body.about,
          question: body.question !== null,
          ownerId: body.ownerId,
          dueDate: body.dueDate,
          state: { before: null, after: taskMachine.initial },
        },
      });
      return this.read(tx, inserted.id);
    });
  }

  async command(
    principal: Principal,
    requestId: string,
    id: string,
    body: TaskCommandBody,
    ifMatch: readonly number[] | undefined,
  ): Promise<TaskRow> {
    requireUuid(id, NOT_FOUND);
    return this.db.run(principal, requestId, async (tx, audit) => {
      // The row is locked under the caller's own rights, which are those to change it. One they do
      // not read is not found; one they read and may not change is refused by the table of moves,
      // which has to be asked with the row as it was read.
      const one = and(eq(task.id, id), ofNoNote);
      const [seen] = await tx.select().from(task).where(one);
      if (seen === undefined) throw new ProblemError(404, 'not-found', NOT_FOUND);
      const [held = seen] = await tx.select().from(task).where(one).for('update');
      requireFreshRow(ifMatch, held.rowVersion, 'task');
      const from = taskState.parse(held.state);
      const result = attempt(taskMachine, from, body.command, {
        actorId: principal.userId,
        actorRoles: principal.roles,
        record: { people: [held.ownerId] },
      });
      if (!result.ok) throw workflowProblem(result);
      const patch: Partial<typeof task.$inferInsert> = { state: result.to };
      if (body.command === 'change') {
        if (body.title !== undefined) patch.title = body.title;
        if (body.dueDate !== undefined) patch.dueDate = body.dueDate;
        if (body.ownerId !== undefined) {
          patch.ownerId = body.ownerId;
          const entity = recordKind.safeParse(held.regardingEntity);
          const about =
            entity.success && held.regardingId !== null
              ? { entity: entity.data, id: held.regardingId }
              : null;
          if (body.ownerId !== null && body.ownerId !== held.ownerId)
            await requireInside(tx, about, [body.ownerId], 'ownerId');
        }
      }
      const updated = await tx
        .update(task)
        .set(
          body.command === 'done'
            ? {
                ...patch,
                closedBy: principal.userId,
                closedAt: sql`now()`,
                closingNote: body.note ?? null,
              }
            : patch,
        )
        .where(and(eq(task.id, id), eq(task.state, from), eq(task.rowVersion, held.rowVersion)))
        .returning();
      if (updated[0] === undefined)
        throw new ProblemError(
          409,
          'conflict',
          'task: somebody else changed the task first; open it again',
        );
      await audit({
        action: `task.${body.command}`,
        entity: ENTITY,
        entityId: id,
        details: {
          state: { before: from, after: result.to },
          ...(body.command === 'change'
            ? {
                titleChanged: body.title !== undefined && body.title !== held.title,
                owner: { before: held.ownerId, after: updated[0].ownerId },
                dueDate: { before: held.dueDate, after: updated[0].dueDate },
              }
            : {}),
          ...(body.command === 'done' ? { note: body.note !== undefined } : {}),
        },
      });
      return this.read(tx, id);
    });
  }

  private async read(tx: Tx, id: string): Promise<TaskRow> {
    const [row] = await loadTasks(tx, this.zone, eq(task.id, id));
    if (row === undefined) throw new ProblemError(404, 'not-found', NOT_FOUND);
    return row;
  }
}
