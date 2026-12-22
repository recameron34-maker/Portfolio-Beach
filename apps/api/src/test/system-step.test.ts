import { randomUUID } from 'node:crypto';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Principal } from '@pb/adapters';
import { schema } from '@pb/db';
import type { Tx } from '@pb/db';
import { systemStep } from '../common/system-step.js';
import { DbService } from '../db/db.service.js';
import type { AuditEntry } from '../db/db.service.js';
import { startHarness } from './harness.js';
import type { Harness } from './harness.js';

/* What the book asks of the shared parts of a write: a step about clients, and many events at once. */

let h: Harness;
let principal: Principal;
beforeAll(async () => {
  h = await startHarness({ emptyBook: true });
  const user = h.dataset.users.find((u) => u.externalId === 'ops.one');
  if (user === undefined) throw new Error('no operations person');
  principal = { ...user, userId: user.id };
});
afterAll(async () => {
  await h.close();
});

const inForce = async (tx: Tx): Promise<{ roles: string; clients: string } | undefined> =>
  (
    await tx.execute<{ roles: string; clients: string }>(
      sql`select current_setting('app.roles', true) as roles, current_setting('app.client_ids', true) as clients`,
    )
  ).rows[0];

describe('a system step about clients', () => {
  it('reads the clients it names and no other, and the entitlement ends with it (SEC-5.2)', async () => {
    const [named, other] = [randomUUID(), randomUUID()];
    await h.app.get(DbService).run(principal, 'req-step-clients', async (tx) => {
      await tx.insert(schema.client).values([
        { id: named, name: 'Sample Pension Plan' },
        { id: other, name: 'Trial Endowment' },
      ]);
      const before = await inForce(tx);
      const seen = await systemStep(
        tx,
        principal,
        async () => {
          expect(await inForce(tx)).toEqual({ roles: 'service', clients: named });
          // A step inside it that names none keeps the ones in force.
          return systemStep(tx, principal, () => tx.select().from(schema.client));
        },
        { clientIds: [named] },
      );
      expect(seen.map((c) => c.id)).toEqual([named]);
      expect(await inForce(tx)).toEqual(before);
      // Named again inside a step that is already the system's: given back when it ends.
      await systemStep(tx, principal, async () => {
        await systemStep(tx, principal, () => Promise.resolve(), { clientIds: [other] });
        expect((await inForce(tx))?.clients).toBe(before?.clients);
      });
    });
  });
});

describe('many audit events at once', () => {
  it('are written in the order given, each as one written alone', async () => {
    const ids = Array.from({ length: 1201 }, () => randomUUID());
    const events = ids.map((entityId, i): AuditEntry => ({
      action: 'book.test',
      entity: 'core.vehicle',
      entityId,
      ...(i % 2 === 0 ? { reason: `because ${i}` } : {}),
      details: { n: i, name: `It's "quoted" \\ ${i}` },
    }));
    await h.app.get(DbService).run(principal, 'req-many-events', async (_tx, audit) => {
      await audit(events);
      await audit([]);
      await audit({ action: 'book.last', entity: 'core.vehicle' });
    });
    const written = await h.runtime.db.query<{
      action: string;
      entity_id: string | null;
      actor_id: string;
      actor_type: string;
      reason: string | null;
      details: Record<string, unknown>;
    }>(
      "select action, entity_id, actor_id, actor_type, reason, details from audit.event where request_id = 'req-many-events' order by id",
    );
    expect(written).toHaveLength(1202);
    expect(written.slice(0, 1201).map((e) => e.entity_id)).toEqual(ids);
    expect(written[1200]).toEqual({
      action: 'book.test',
      entity_id: ids[1200],
      actor_id: principal.userId,
      actor_type: 'user',
      reason: 'because 1200',
      details: { n: 1200, name: `It's "quoted" \\ 1200` },
    });
    expect(written[1]?.reason).toBeNull();
    expect(written[1201]).toMatchObject({ action: 'book.last', details: {} });
  });
});
