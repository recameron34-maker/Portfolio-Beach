import { Inject, Injectable } from '@nestjs/common';
import { sql } from 'drizzle-orm';
import type { DbHandle, Tx, UserTransactionOptions } from '@pb/db';
import { SYSTEM_USER_ID, withUserContext } from '@pb/db';
import type { Principal } from '@pb/adapters';
import type { NamedKind } from '../audit/records.js';
import { DB_HANDLE } from '../common/tokens.js';

/**
 * One event of the audit trail. What is about a record by its id is about a kind of record the
 * trail has a name for: without the name nobody is told the reason or what was written over.
 */
export type AuditEntry = {
  action: string;
  reason?: string;
  details?: Record<string, unknown>;
} & ({ entity: NamedKind; entityId?: string | null } | { entity: string; entityId?: null });

/** Writes one event, or many in the order given: a file of thousands of rows writes them together. */
export type AuditWriter = (entry: AuditEntry | readonly AuditEntry[]) => Promise<void>;

/** Events written by one statement when many are given. */
const EVENTS_AT_ONCE = 500;

/** Every business query runs inside withUserContext so Postgres RLS sees the caller (SEC-5.1). */
@Injectable()
export class DbService {
  constructor(@Inject(DB_HANDLE) private readonly handle: DbHandle) {}

  get raw(): DbHandle {
    return this.handle;
  }

  /**
   * A transaction as the caller, with the audit writer. `options` asks for repeatable read where
   * a step compares two reads of the book and needs them to see one snapshot (withUserContext).
   */
  run<T>(
    principal: Principal,
    requestId: string,
    fn: (tx: Tx, audit: AuditWriter) => Promise<T>,
    options?: UserTransactionOptions,
  ): Promise<T> {
    return withUserContext(
      this.handle.db,
      { userId: principal.userId, roles: principal.roles, clientIds: principal.clientIds },
      (tx) =>
        fn(tx, async (entry) => {
          if ('action' in entry) {
            await tx.execute(sql`
          insert into audit.event (actor_id, actor_type, action, entity, entity_id, reason, request_id, details)
          values (${principal.userId}, 'user', ${entry.action}, ${entry.entity}, ${entry.entityId ?? null}, ${entry.reason ?? null}, ${requestId}, ${JSON.stringify(entry.details ?? {})}::jsonb)`);
            return;
          }
          for (let i = 0; i < entry.length; i += EVENTS_AT_ONCE)
            await tx.execute(sql`
          insert into audit.event (actor_id, actor_type, action, entity, entity_id, reason, request_id, details)
          select ${principal.userId}::uuid, 'user', e.item->>'action', e.item->>'entity',
            (e.item->>'entityId')::uuid, e.item->>'reason', ${requestId}, coalesce(e.item->'details', '{}'::jsonb)
          from jsonb_array_elements(${JSON.stringify(entry.slice(i, i + EVENTS_AT_ONCE))}::jsonb) with ordinality as e(item, n)
          order by e.n`);
        }),
      options,
    );
  }

  /**
   * A transaction as the system actor (`service` role, migration 0006): the one actor that sees
   * every position, walled ones included (migration 0008), for the mechanical steps no person
   * performs: linking an import to the book, promoting approved rows, running workers. Nothing it
   * reads is returned to a caller as such; the policies on what it writes filter per reader.
   * It audits nothing by itself: the caller's transaction records the business event.
   */
  runAsSystem<T>(fn: (tx: Tx) => Promise<T>): Promise<T> {
    return withUserContext(this.handle.db, { userId: SYSTEM_USER_ID, roles: ['service'] }, fn);
  }

  async ping(): Promise<boolean> {
    try {
      await this.handle.query('select 1');
      return true;
    } catch {
      return false;
    }
  }
}
