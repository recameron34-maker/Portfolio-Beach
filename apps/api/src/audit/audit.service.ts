import { createHash } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { and, asc, desc, eq, exists, gt, gte, lt, notLike, or, sql } from 'drizzle-orm';
import type { SQL } from 'drizzle-orm';
import type { Principal } from '@pb/adapters';
import { MOST_EVENTS, auditAskedFor, evidenceLines, evidenceText } from '@pb/contracts';
import type {
  AuditChoices,
  AuditEventRow,
  AuditEvidence,
  AuditFilters,
  AuditPage,
  auditEvidenceCommand,
  auditQuery,
} from '@pb/contracts';
import { schema } from '@pb/db';
import type { Tx } from '@pb/db';
import type { z } from 'zod';
import {
  AT_BIGINT_CURSOR,
  EXACT_AT_FORMAT,
  decodeAtIdCursor,
  encodeCursor,
} from '../common/cursor.js';
import { ProblemError } from '../common/problem.js';
import { DbService } from '../db/db.service.js';
import { ExportsService } from '../exports/exports.service.js';
import { filesHeldBack } from '../intake/stage.js';
import { changesIn, isAnId, pairIn, recordsHolding, recordsOf, takenIn } from './records.js';

export type AuditListOptions = z.output<typeof auditQuery>;

/** The event time as the response shows it (milliseconds); the cursor carries the exact time (common/cursor.ts). */
const AT_FORMAT = 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"';

/** The actions that only opened something: every one is named so (`investment.read`). */
const OPENED = '%.read';

/** How many events are read at once for a file of them. */
const EVENTS_AT_ONCE = 1_000;

const e = schema.auditEvent;

/** The first moment of a day in UTC, or of the day after it. */
const startOf = (day: string, daysOn = 0): SQL =>
  sql`((${day}::date + ${daysOn}::integer)::timestamp at time zone 'UTC')`;

const about = (ids: readonly string[]): SQL =>
  sql`${e.entityId} in (select x::uuid from jsonb_array_elements_text(${JSON.stringify(ids)}::jsonb) x)`;

type Conditions = readonly (SQL | undefined)[];

/** What an event has to be to stand under the filters. */
async function under(tx: Tx, filters: AuditFilters): Promise<Conditions> {
  const { entity, entityId, action, actorId, q, from, to, show } = filters;
  return [
    entity === undefined ? undefined : eq(e.entity, entity),
    entityId === undefined ? undefined : eq(e.entityId, entityId),
    action === undefined ? undefined : eq(e.action, action),
    actorId === undefined ? undefined : eq(e.actorId, actorId),
    q === undefined ? undefined : about(await recordsHolding(tx, q)),
    from === undefined ? undefined : gte(e.at, startOf(from)),
    to === undefined ? undefined : lt(e.at, startOf(to, 1)),
    show === undefined ? undefined : notLike(e.action, OPENED),
  ];
}

interface Part {
  limit: number;
  /** The key of an event: the ones before it. */
  cursor?: string | undefined;
  /** The key of an event: the ones after it. */
  newer?: string | undefined;
}
interface EventsRead {
  /** Newest first. */
  items: AuditEventRow[];
  /** The key of each. */
  keys: string[];
  /** Whether there are more the way it was read. */
  more: boolean;
}

/** Some events of the trail, as the person of the transaction may read them. */
async function readEvents(
  tx: Tx,
  narrowed: Conditions,
  { limit, cursor, newer }: Part,
): Promise<EventsRead> {
  const [than, order] = newer === undefined ? [lt, desc] : [gt, asc];
  const conditions = [...narrowed];
  const key = newer ?? cursor;
  if (key !== undefined) {
    const { at, id } = decodeAtIdCursor(key, AT_BIGINT_CURSOR);
    const exact = sql`${at}::timestamptz`;
    conditions.push(or(than(e.at, exact), and(eq(e.at, exact), than(e.id, sql`${id}::bigint`))));
  }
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
    .where(and(...conditions))
    .orderBy(order(e.at), order(e.id))
    .limit(limit + 1);
  const part = rows.slice(0, limit);
  if (newer !== undefined) part.reverse();
  const facts = part.map(({ details }) => changesIn(details));
  // An id inside a change says nothing of what it is one of; an event does of its own record.
  const named = await recordsOf(
    tx,
    new Map([
      ...facts
        .flat()
        .flatMap(({ before, after }) => [before, after].filter(isAnId))
        .map((id) => [id, null] as const),
      ...part.flatMap(({ event: { entity, entityId } }) =>
        entityId === null ? [] : [[entityId, entity] as const],
      ),
    ]),
  );
  const told = (value: string | null): string | null =>
    value === null ? null : (named.get(value)?.name ?? value);
  // Everyone sees that a file was taken in, and what somebody said of it may be about a row that is
  // not shown to them.
  const heldBack = await filesHeldBack(tx, [
    ...new Set(
      part.flatMap(({ event: { entity, entityId, reason } }) =>
        entity === 'stg.intake_file' && entityId !== null && reason !== null ? [entityId] : [],
      ),
    ),
  ]);
  return {
    items: part.map(({ event, details }, i) => {
      const record = named.get(event.entityId ?? '') ?? null;
      const unseen = event.entityId !== null && record === null;
      const changes = record === null ? [] : (facts[i] ?? []);
      return {
        ...event,
        reason: unseen || heldBack.has(event.entityId ?? '') ? null : event.reason,
        record,
        changes: changes.map((one) => ({
          ...one,
          before: told(one.before),
          after: told(one.after),
        })),
        taken: unseen ? null : takenIn(event.action, details),
        ...(record === null ? {} : pairIn(event.action, details)),
      };
    }),
    keys: part.map(({ event, exactAt }) => encodeCursor([exactAt, event.id])),
    more: rows.length > limit,
  };
}

@Injectable()
export class AuditService {
  constructor(
    private readonly db: DbService,
    private readonly exports: ExportsService,
  ) {}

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
    { limit, cursor, newer, ...filters }: AuditListOptions,
  ): Promise<AuditPage> {
    return this.db.run(principal, requestId, async (tx) => {
      const asked = await under(tx, filters);
      const after = newer === undefined ? undefined : await readEvents(tx, asked, { limit, newer });
      // Fewer newer events than fill a page are the top of the latest page, which is shown whole.
      const isBetween = after?.more === true;
      const { items, keys, more } = isBetween
        ? after
        : await readEvents(tx, asked, { limit, cursor });
      // The event a page was asked from is on the other side of it.
      return {
        items,
        nextCursor: isBetween || more ? (keys.at(-1) ?? null) : null,
        previousCursor: isBetween || cursor !== undefined ? (keys[0] ?? null) : null,
      };
    });
  }

  /** Who is on the trail, and what was done: what it can be narrowed by. */
  async choices(principal: Principal, requestId: string): Promise<AuditChoices> {
    const u = schema.appUser;
    return this.db.run(principal, requestId, async (tx) => {
      const people = await tx
        .select({ id: u.id, name: u.displayName })
        .from(u)
        .where(exists(tx.select({ id: e.id }).from(e).where(eq(e.actorId, u.id))))
        .orderBy(asc(u.displayName), asc(u.id));
      const actions = await tx.selectDistinct({ action: e.action }).from(e).orderBy(asc(e.action));
      return { people, actions: actions.map(({ action }) => action) };
    });
  }

  /**
   * Every event under the filters of the page, for a file that is evidence, and the SHA-256 of
   * its lines. The trail keeps the same hash with who took it, so a file can be held against it.
   */
  async evidence(
    principal: Principal,
    requestId: string,
    { filters, reason }: z.output<typeof auditEvidenceCommand>,
  ): Promise<AuditEvidence> {
    return this.db.run(
      principal,
      requestId,
      async (tx, audit) => {
        const asked = await under(tx, auditAskedFor(filters));
        const events: AuditEventRow[] = [];
        for (let cursor: string | undefined, more = true; more;) {
          const read = await readEvents(tx, asked, { limit: EVENTS_AT_ONCE, cursor });
          events.push(...read.items);
          if (events.length > MOST_EVENTS)
            throw new ProblemError(
              422,
              'too-many-events',
              `There are more than ${MOST_EVENTS.toLocaleString('en-US')} events under these filters. Take them away in parts, a shorter span of dates at a time.`,
            );
          cursor = read.keys.at(-1);
          more = read.more;
        }
        const lines = events.flatMap(evidenceLines);
        const sha256 = createHash('sha256').update(evidenceText(lines), 'utf8').digest('hex');
        const made = await this.exports.keep(tx, audit, principal, requestId, {
          list: 'audit',
          filters,
          rows: lines.length,
          reason,
          also: { events: events.length, sha256 },
        });
        return { made, events, sha256 };
      },
      // The parts are read one after another, and must be parts of one trail.
      { isolationLevel: 'repeatable read' },
    );
  }
}
