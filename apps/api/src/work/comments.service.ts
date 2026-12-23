import { Inject, Injectable } from '@nestjs/common';
import { and, asc, desc, eq, inArray, isNull, lt, or, sql } from 'drizzle-orm';
import type { SQL } from 'drizzle-orm';
import type { z } from 'zod';
import type { Principal } from '@pb/adapters';
import type {
  CommentCreateBody,
  CommentPage,
  CommentRow,
  CommentsOpened,
  PeopleList,
  RecordKey,
  commentListQuery,
} from '@pb/contracts';
import { SYSTEM_USER_ID, schema } from '@pb/db';
import type { Tx } from '@pb/db';
import type { Desk } from '../composition.js';
import { AT_ID_CURSOR, EXACT_AT_FORMAT, decodeAtIdCursor, encodeCursor } from '../common/cursor.js';
import { ProblemError } from '../common/problem.js';
import { DESK } from '../common/tokens.js';
import { DbService } from '../db/db.service.js';
import { requireInside, requireRecord } from './records.js';

/*
 * Comments on a record (decision 0041 D32, decision 0040 D4): one table for every kind of record,
 * read by whoever reads the record. Nobody changes or deletes one. A colleague it names finds it
 * in My work until they have the record open. The audit trail is read outside the walls, so its
 * event says that something was said about a record and how many people it names, never the text.
 */

const { comment, commentMention, appUser } = schema;
const ENTITY = 'ops.comment';

/** A comment as it is read: what the page shows, the record it is about, and the time a page of comments ends on. */
export interface LoadedComment extends CommentRow {
  about: { entity: string; id: string };
  exactAt: string;
}

/** Comments the caller reads, with who wrote each, whom it names, and whether it waits for them. */
export async function loadComments(
  tx: Tx,
  reader: string,
  where: SQL | undefined,
  options: { orderBy?: SQL[]; limit?: number } = {},
): Promise<LoadedComment[]> {
  const query = tx
    .select({
      id: comment.id,
      entity: comment.entity,
      entityId: comment.entityId,
      body: comment.body,
      byId: comment.createdBy,
      byName: appUser.displayName,
      exactAt: sql<string>`to_char(${comment.createdAt} at time zone 'UTC', ${EXACT_AT_FORMAT})`,
    })
    .from(comment)
    .innerJoin(appUser, eq(appUser.id, comment.createdBy))
    .where(where)
    .orderBy(...(options.orderBy ?? [desc(comment.createdAt), desc(comment.id)]));
  const rows = await (options.limit === undefined ? query : query.limit(options.limit));
  if (rows.length === 0) return [];
  const named = await tx
    .select({
      commentId: commentMention.commentId,
      id: appUser.id,
      name: appUser.displayName,
      openedAt: commentMention.openedAt,
    })
    .from(commentMention)
    .innerJoin(appUser, eq(appUser.id, commentMention.userId))
    .where(
      inArray(
        commentMention.commentId,
        rows.map((r) => r.id),
      ),
    )
    .orderBy(asc(appUser.displayName), asc(appUser.id));
  const byComment = new Map<string, typeof named>();
  for (const n of named) byComment.set(n.commentId, [...(byComment.get(n.commentId) ?? []), n]);
  return rows.map((row) => {
    const names = byComment.get(row.id) ?? [];
    return {
      id: row.id,
      about: { entity: row.entity, id: row.entityId },
      body: row.body,
      by: { id: row.byId, name: row.byName },
      at: `${row.exactAt.slice(0, 19)}Z`,
      exactAt: row.exactAt,
      names: names.map(({ id, name }) => ({ id, name })),
      waitsForYou: names.some((n) => n.id === reader && n.openedAt === null),
    };
  });
}

const shown = (row: LoadedComment): CommentRow => ({
  id: row.id,
  body: row.body,
  by: row.by,
  at: row.at,
  names: row.names,
  waitsForYou: row.waitsForYou,
});

const commentsAbout = ({ entity, id }: RecordKey): SQL | undefined =>
  and(eq(comment.entity, entity), eq(comment.entityId, id));

@Injectable()
export class CommentsService {
  constructor(
    private readonly db: DbService,
    @Inject(DESK) private readonly desk: Desk,
  ) {}

  /** Active people by name: nobody the system is, and nobody who is a second seat of another. */
  async people(principal: Principal, requestId: string): Promise<PeopleList> {
    return this.db.run(principal, requestId, async (tx) => {
      const rows = await tx
        .select({ id: appUser.id, name: appUser.displayName, externalId: appUser.externalId })
        .from(appUser)
        .where(eq(appUser.isActive, true))
        .orderBy(asc(appUser.displayName), asc(appUser.id));
      return {
        items: rows
          .filter((r) => r.id !== SYSTEM_USER_ID && !this.desk.isSecondSeat(r.externalId))
          .map(({ id, name }) => ({ id, name })),
      };
    });
  }

  async list(
    principal: Principal,
    requestId: string,
    opts: z.infer<typeof commentListQuery>,
  ): Promise<CommentPage> {
    return this.db.run(principal, requestId, async (tx) => {
      const about = { entity: opts.entity, id: opts.entityId };
      await requireRecord(tx, about);
      await this.requireReader(tx, about);
      const conditions: (SQL | undefined)[] = [commentsAbout(about)];
      if (opts.cursor !== undefined) {
        const key = decodeAtIdCursor(opts.cursor, AT_ID_CURSOR);
        const at = sql`${key.at}::timestamptz`;
        conditions.push(
          or(
            lt(comment.createdAt, at),
            and(eq(comment.createdAt, at), lt(comment.id, sql`${key.id}::uuid`)),
          ),
        );
      }
      const rows = await loadComments(tx, principal.userId, and(...conditions), {
        limit: opts.limit + 1,
      });
      const page = rows.slice(0, opts.limit);
      const last = page.at(-1);
      return {
        items: page.map(shown),
        nextCursor:
          rows.length > opts.limit && last !== undefined
            ? encodeCursor([last.exactAt, last.id])
            : null,
      };
    });
  }

  async create(
    principal: Principal,
    requestId: string,
    body: CommentCreateBody,
  ): Promise<CommentRow> {
    const names = [...new Set(body.names)].filter((id) => id !== principal.userId);
    return this.db.run(principal, requestId, async (tx, audit) => {
      await requireRecord(tx, body.about);
      await this.requireReader(tx, body.about);
      await requireInside(tx, body.about, names, 'names');
      const inserted = (
        await tx
          .insert(comment)
          .values({
            entity: body.about.entity,
            entityId: body.about.id,
            body: body.body,
            createdBy: principal.userId,
          })
          .returning()
      )[0];
      if (inserted === undefined)
        throw new ProblemError(500, 'internal', 'comment: the comment was not written');
      if (names.length > 0)
        await tx
          .insert(commentMention)
          .values(names.map((userId) => ({ commentId: inserted.id, userId })));
      await audit({
        action: 'comment.add',
        entity: ENTITY,
        entityId: inserted.id,
        details: { about: body.about, names: names.length },
      });
      const row = (await loadComments(tx, principal.userId, eq(comment.id, inserted.id)))[0];
      if (row === undefined)
        throw new ProblemError(500, 'internal', 'comment: the comment was not read back');
      return shown(row);
    });
  }

  /** What names the caller on this record stops waiting for them. */
  async opened(principal: Principal, requestId: string, about: RecordKey): Promise<CommentsOpened> {
    return this.db.run(principal, requestId, async (tx) => {
      await requireRecord(tx, about);
      const waiting = await tx
        .select({ id: comment.id })
        .from(comment)
        .innerJoin(commentMention, eq(commentMention.commentId, comment.id))
        .where(
          and(
            commentsAbout(about),
            eq(commentMention.userId, principal.userId),
            isNull(commentMention.openedAt),
          ),
        );
      if (waiting.length === 0) return { opened: 0 };
      const opened = await tx
        .update(commentMention)
        .set({ openedAt: sql`now()` })
        .where(
          and(
            eq(commentMention.userId, principal.userId),
            isNull(commentMention.openedAt),
            inArray(
              commentMention.commentId,
              waiting.map((w) => w.id),
            ),
          ),
        )
        .returning();
      return { opened: opened.length };
    });
  }

  /**
   * A deal is read by more people than what is said about it (decision 0040 D8). They are told so,
   * not shown an empty list.
   */
  private async requireReader(tx: Tx, about: RecordKey): Promise<void> {
    const readable = await tx.execute<{ readable: boolean }>(
      sql`select pb.comment_readable(${about.entity}, ${about.id}::uuid) as readable`,
    );
    if (readable.rows[0]?.readable !== true)
      throw new ProblemError(
        403,
        'forbidden',
        'Comments on a deal are for the deal team, approvers and the auditor.',
      );
  }
}
