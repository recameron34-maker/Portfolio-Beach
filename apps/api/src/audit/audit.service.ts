import { Injectable } from '@nestjs/common';
import { and, desc, eq, lt, notLike, or, sql } from 'drizzle-orm';
import type { SQL } from 'drizzle-orm';
import type { Principal } from '@pb/adapters';
import type { AuditPage, auditQuery } from '@pb/contracts';
import { schema } from '@pb/db';
import type { z } from 'zod';
import {
  AT_BIGINT_CURSOR,
  EXACT_AT_FORMAT,
  decodeAtIdCursor,
  encodeCursor,
} from '../common/cursor.js';
import { DbService } from '../db/db.service.js';
import { changesIn, isAnId, isNamed, pairIn, recordsOf } from './records.js';

export type AuditListOptions = z.infer<typeof auditQuery>;

/** The event time as the response shows it (milliseconds); the cursor carries the exact time (common/cursor.ts). */
const AT_FORMAT = 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"';

/** The actions that only opened something: every one is named so (`investment.read`). */
const OPENED = '%.read';

@Injectable()
export class AuditService {
  constructor(private readonly db: DbService) {}

  /**
   * The audit trail, newest first, as who did what and when (SEC-11.1). RLS limits the rows to
   * operations, approver, auditor and platform_admin; the controller adds a 403 for other roles.
   * A reader who may open the record is told its name and what was written over, old and new
   * (CLAUDE.md rule 6). Of one they may not open they are told that something was done, by whom and
   * when: the reason is somebody's words about it, and is left out with the rest (SEC-5.3). The
   * other details and the two hashes stay in the database.
   */
  async events(
    principal: Principal,
    requestId: string,
    opts: AuditListOptions,
  ): Promise<AuditPage> {
    const e = schema.auditEvent;
    return this.db.run(principal, requestId, async (tx) => {
      const conditions: (SQL | undefined)[] = [];
      if (opts.cursor !== undefined) {
        const key = decodeAtIdCursor(opts.cursor, AT_BIGINT_CURSOR);
        const at = sql`${key.at}::timestamptz`;
        conditions.push(or(lt(e.at, at), and(eq(e.at, at), lt(e.id, sql`${key.id}::bigint`))));
      }
      if (opts.entity !== undefined) conditions.push(eq(e.entity, opts.entity));
      if (opts.entityId !== undefined) conditions.push(eq(e.entityId, opts.entityId));
      if (opts.action !== undefined) conditions.push(eq(e.action, opts.action));
      if (opts.show === 'changes') conditions.push(notLike(e.action, OPENED));
      const rows = await tx
        .select({
          event: {
            id: sql<string>`${e.id}::text`,
            at: sql<string>`to_char(${e.at} at time zone 'UTC', ${AT_FORMAT})`,
            actorName: schema.appUser.displayName,
            actorType: e.actorType,
            action: e.action,
            entity: e.entity,
            entityId: e.entityId,
            reason: e.reason,
            requestId: e.requestId,
          },
          details: e.details,
          exactAt: sql<string>`to_char(${e.at} at time zone 'UTC', ${EXACT_AT_FORMAT})`,
        })
        .from(e)
        .leftJoin(schema.appUser, eq(schema.appUser.id, e.actorId))
        .where(conditions.length > 0 ? and(...conditions) : undefined)
        .orderBy(desc(e.at), desc(e.id))
        .limit(opts.limit + 1);
      const page = rows.slice(0, opts.limit);
      const last = page[page.length - 1];
      const facts = page.map(({ details }) => changesIn(details));
      // An id inside a change says nothing of what it is one of; an event does of its own record.
      const named = await recordsOf(
        tx,
        new Map([
          ...facts
            .flat()
            .flatMap(({ before, after }) => [before, after].filter(isAnId))
            .map((id) => [id, null] as const),
          ...page.flatMap(({ event: { entity, entityId } }) =>
            entityId === null ? [] : [[entityId, entity] as const],
          ),
        ]),
      );
      const told = (value: string | null): string | null =>
        value === null ? null : (named.get(value)?.name ?? value);
      return {
        items: page.map(({ event, details }, i) => {
          const record = named.get(event.entityId ?? '') ?? null;
          if (record !== null)
            return {
              ...event,
              record,
              changes: (facts[i] ?? []).map((one) => ({
                ...one,
                before: told(one.before),
                after: told(one.after),
              })),
              ...pairIn(event.action, details),
            };
          const unseen = event.entityId !== null && isNamed(event.entity);
          return { ...event, reason: unseen ? null : event.reason, record, changes: [] };
        }),
        nextCursor:
          rows.length > opts.limit && last !== undefined
            ? encodeCursor([last.exactAt, last.event.id])
            : null,
      };
    });
  }
}
