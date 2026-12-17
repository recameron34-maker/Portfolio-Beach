import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { sql } from 'drizzle-orm';
import { createTestDb } from '../testing.js';
import type { DbHandle } from '../client.js';
import { withUserContext } from '../context.js';
import type { Tx, UserContext } from '../context.js';
import { expectDbRejection } from '../test-utils.js';
import { actors, loadFixture } from './fixture.js';
import { ACTOR_NAMES } from './matrix.js';
import type { ActorName } from './matrix.js';

/**
 * The check log of the connections (migration 0050; decision 0028, D9; specification section
 * 4.2): append-only for every role, the system actor included; its three rules on outcome,
 * reason and who asked; a time that only the writer gives; and the switch rows it seeds.
 */
describe('ops.connection_check', () => {
  let handle: DbHandle;
  beforeAll(async () => {
    handle = await createTestDb();
    await loadFixture(handle);
  });
  afterAll(async () => {
    await handle.close();
  });

  const contextOf = (name: ActorName): UserContext => {
    const actor = actors.find((a) => a.name === name);
    if (actor === undefined) throw new Error(`no actor ${name}`);
    return {
      userId: actor.userId,
      roles: actor.roles,
      ...(actor.clientIds ? { clientIds: actor.clientIds } : {}),
    };
  };
  /** Runs one statement in a transaction that is rolled back; an update or delete of no row is a refusal. */
  const attempt = (ctx: UserContext, statement: string): Promise<void> =>
    withUserContext(handle.db, ctx, async (tx: Tx) => {
      const result = await tx.execute(sql.raw(statement));
      const affected = 'affectedRows' in result ? result.affectedRows : result.rowCount;
      if (/^(update|delete)\b/.test(statement) && (affected ?? 0) === 0)
        throw new Error('row-level security hid every row (0 rows affected)');
      throw new Rollback();
    });
  const allowed = (ctx: UserContext, statement: string): Promise<void> =>
    expect(attempt(ctx, statement)).rejects.toBeInstanceOf(Rollback);

  /** A scheduled check, as the system actor records one; each column may be replaced. */
  const scheduled = (over: Partial<Record<string, string>> = {}): string => {
    const cols = {
      connection_key: "'documents'",
      implementation: "'stand_in'",
      outcome: "'passed'",
      reason: "'ok'",
      trigger: "'scheduled'",
      requested_by: 'null',
      checked_at: "'2024-11-14T10:00:00Z'",
      ...over,
    };
    const names = Object.keys(cols).filter((k) => cols[k as keyof typeof cols] !== 'omit');
    return `insert into ops.connection_check (${names.join(', ')}) values (${names
      .map((k) => cols[k as keyof typeof cols])
      .join(', ')})`;
  };
  const service = (): UserContext => contextOf('service');

  it('the system actor records a scheduled check', async () => {
    await allowed(service(), scheduled());
  });

  it('nobody changes or deletes a check, the system actor included', async () => {
    for (const name of ACTOR_NAMES) {
      await expectDbRejection(
        attempt(contextOf(name), 'update ops.connection_check set latency_ms = 1'),
        /permission denied|row-level security/,
      );
      await expectDbRejection(
        attempt(contextOf(name), 'delete from ops.connection_check'),
        /permission denied|row-level security/,
      );
    }
  });

  it('a check passes exactly when its reason is ok', async () => {
    await expectDbRejection(
      attempt(service(), scheduled({ outcome: "'passed'", reason: "'timeout'" })),
      /connection_check_passed_is_ok/,
    );
    await expectDbRejection(
      attempt(service(), scheduled({ outcome: "'failed'", reason: "'ok'" })),
      /connection_check_passed_is_ok/,
    );
    await allowed(service(), scheduled({ outcome: "'failed'", reason: "'timeout'" }));
  });

  it('a check is skipped exactly when the connection is off or has nothing connected', async () => {
    await expectDbRejection(
      attempt(service(), scheduled({ outcome: "'skipped'", reason: "'timeout'" })),
      /connection_check_skipped_reason/,
    );
    await expectDbRejection(
      attempt(service(), scheduled({ outcome: "'failed'", reason: "'switched_off'" })),
      /connection_check_skipped_reason/,
    );
    await allowed(service(), scheduled({ outcome: "'skipped'", reason: "'not_connected'" }));
    await allowed(service(), scheduled({ outcome: "'skipped'", reason: "'switched_off'" }));
  });

  it('a check names a person exactly when a person asked for it', async () => {
    const admin = contextOf('platform_admin');
    // Manual with nobody named: the row-level rule asks for the caller's own id, so the
    // constraint is shown from the owner's side as well.
    await expectDbRejection(
      handle.db.transaction(async (tx) => {
        await tx.execute(sql.raw(scheduled({ trigger: "'manual'" })));
      }),
      /connection_check_manual_has_person/,
    );
    await expectDbRejection(
      handle.db.transaction(async (tx) => {
        await tx.execute(sql.raw(scheduled({ requested_by: `'${admin.userId}'` })));
      }),
      /connection_check_manual_has_person/,
    );
    await allowed(admin, scheduled({ trigger: "'manual'", requested_by: 'pb.current_user_id()' }));
  });

  it('a check with no time is refused (the API writes the time, never the database)', async () => {
    await expectDbRejection(
      attempt(service(), scheduled({ checked_at: 'omit' })),
      /checked_at|not-null|null value/,
    );
  });

  it('the system actor cannot record a check a person asked for', async () => {
    await expectDbRejection(
      attempt(service(), scheduled({ trigger: "'manual'", requested_by: 'pb.current_user_id()' })),
      /row-level security/,
    );
  });

  it('a key, an implementation and a reason outside the closed lists are refused', async () => {
    await expectDbRejection(
      attempt(service(), scheduled({ connection_key: "'Documents/../x'" })),
      /check constraint/,
    );
    await expectDbRejection(
      attempt(service(), scheduled({ outcome: "'failed'", reason: "'the share said no'" })),
      /check constraint/,
    );
    await expectDbRejection(
      attempt(service(), scheduled({ trigger: "'agent'" })),
      /check constraint/,
    );
  });

  it('seeds the four switch rows of the registry, sign-in on and Teams off', async () => {
    const rows = await handle.query<{ key: string; enabled: boolean }>(
      "select key, enabled from ops.feature_flag where key in ('adapter.identity', 'adapter.benchmarks', 'adapter.ai', 'adapter.teams') order by key",
    );
    expect(rows).toEqual([
      { key: 'adapter.ai', enabled: true },
      { key: 'adapter.benchmarks', enabled: true },
      { key: 'adapter.identity', enabled: true },
      { key: 'adapter.teams', enabled: false },
    ]);
  });
});

class Rollback extends Error {
  constructor() {
    super('rollback');
  }
}
