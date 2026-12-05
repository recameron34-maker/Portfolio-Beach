import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { sql } from 'drizzle-orm';
import { createTestDb } from '../testing.js';
import type { DbHandle } from '../client.js';
import { withUserContext } from '../context.js';
import { actors, ids, loadFixture } from './fixture.js';
import { ACTOR_NAMES, READ_MATRIX, WRITE_MATRIX } from './matrix.js';
import type { ActorName } from './matrix.js';
import { expectDbRejection } from '../test-utils.js';

/**
 * Generated access-matrix tests: every actor x every table x read, and every actor x every
 * representative write, as positive and negative cases (docs/12 section 1). A change to a policy
 * must change the matrix, and the matrix is reviewed with the security checklist.
 */
describe('RLS access matrix', () => {
  let handle: DbHandle;
  beforeAll(async () => {
    handle = await createTestDb();
    await loadFixture(handle);
  });
  afterAll(async () => {
    await handle.close();
  });

  const actorByName = (name: ActorName) => {
    const a = actors.find((x) => x.name === name);
    if (!a) throw new Error(`no actor ${name}`);
    return a;
  };

  const countAs = async (name: ActorName, table: string): Promise<number> => {
    const actor = actorByName(name);
    return withUserContext(
      handle.db,
      {
        userId: actor.userId,
        roles: actor.roles,
        ...(actor.clientIds ? { clientIds: actor.clientIds } : {}),
      },
      async (tx) => {
        const r = await tx.execute<{ n: number }>(
          sql.raw(`select count(*)::int as n from ${table}`),
        );
        return r.rows[0]?.n ?? -1;
      },
    );
  };

  describe('reads', () => {
    for (const [table, expected] of Object.entries(READ_MATRIX)) {
      for (const actor of ACTOR_NAMES) {
        it(`${actor} sees ${expected[actor]} row(s) of ${table}`, async () => {
          expect(await countAs(actor, table)).toBe(expected[actor]);
        });
      }
    }

    it('an unauthenticated transaction sees nothing anywhere', async () => {
      for (const table of Object.keys(READ_MATRIX)) {
        const n = await handle.db.transaction(async (tx) => {
          await tx.execute(sql`set local role pb_app`);
          const r = await tx.execute<{ n: number }>(
            sql.raw(`select count(*)::int as n from ${table}`),
          );
          return r.rows[0]?.n ?? -1;
        });
        expect(n, table).toBe(0);
      }
    });

    it('the owner connection still sees everything (seeding and migrations run outside RLS)', async () => {
      const rows = await handle.query<{ n: number }>(
        'select count(*)::int as n from core.investment',
      );
      expect(rows[0]?.n).toBe(3);
    });
  });

  /*
   * The position of a pooled commitment (migration 0025, SEC-5.3, decision 0027). A commitment
   * that names a walled position follows that wall, and so do the notice and the cash flow keyed
   * by it, which are read through the commitment. Checked by id and not only by count; and once
   * those rows are set aside, every actor counts what they counted before the migration.
   */
  describe('a commitment under the wall of its position', () => {
    const idsAs = async (name: ActorName, query: string): Promise<string[]> => {
      const actor = actorByName(name);
      return withUserContext(
        handle.db,
        {
          userId: actor.userId,
          roles: actor.roles,
          ...(actor.clientIds ? { clientIds: actor.clientIds } : {}),
        },
        async (tx) => {
          const r = await tx.execute<{ id: string }>(sql.raw(query));
          return r.rows.map((x) => x.id);
        },
      );
    };
    const walled = ids.commitmentFundWalled;
    const INSIDE: readonly ActorName[] = ['wall_member(deal_team)', 'service'];

    for (const name of ACTOR_NAMES) {
      const inside = INSIDE.includes(name);
      it(`${name} ${inside ? 'reads' : 'does not read'} the commitment whose position is walled, its notice and its cash flow`, async () => {
        const seen = {
          position: await idsAs(
            name,
            `select id from core.investment where id = '${ids.investmentFundWalled}'`,
          ),
          commitment: await idsAs(name, `select id from core.commitment where id = '${walled}'`),
          notice: await idsAs(
            name,
            `select id from mon.capital_notice where commitment_id = '${walled}'`,
          ),
          cashFlow: await idsAs(
            name,
            `select id from mon.cash_flow where commitment_id = '${walled}'`,
          ),
        };
        expect(seen).toEqual(
          inside
            ? {
                position: [ids.investmentFundWalled],
                commitment: [walled],
                notice: [ids.capitalNoticeFundWalled],
                cashFlow: [ids.cashFlowFundWalled],
              }
            : { position: [], commitment: [], notice: [], cashFlow: [] },
        );
      });
    }

    // What each actor counted before the migration, in the order of ACTOR_NAMES: the pooled
    // commitment and the separate account of Client Beta, and the notices and flows of the two
    // positions. None of these rows names a position, so the new clause leaves each as it was.
    const BEFORE: Record<string, readonly number[]> = {
      'core.commitment where position_id is null': [1, 2, 2, 2, 1, 1, 2, 2, 1],
      'mon.capital_notice where commitment_id is null': [2, 2, 2, 2, 2, 2, 2, 3, 3],
      'mon.cash_flow where commitment_id is null': [2, 2, 2, 2, 2, 2, 2, 3, 3],
    };
    for (const [rows, expected] of Object.entries(BEFORE)) {
      ACTOR_NAMES.forEach((name, i) => {
        it(`${name} still counts ${expected[i]} row(s) of ${rows}`, async () => {
          expect(await countAs(name, rows)).toBe(expected[i]);
        });
      });
    }

    it('the pooled commitment with no position is read by every actor, as before', async () => {
      for (const name of ACTOR_NAMES)
        expect(
          await idsAs(name, `select id from core.commitment where id = '${ids.commitmentPooled}'`),
          name,
        ).toEqual([ids.commitmentPooled]);
    });
  });

  /*
   * The client lines of a deal (migration 0017, review finding D1-06): which lines an actor
   * reads, by id and not only by count, and that a writer reads every line it may replace, so a
   * replace of the list leaves no line behind.
   */
  describe('client lines of a deal', () => {
    const linesOfOpenOpportunity = async (name: ActorName): Promise<string[]> => {
      const actor = actorByName(name);
      return withUserContext(
        handle.db,
        {
          userId: actor.userId,
          roles: actor.roles,
          ...(actor.clientIds ? { clientIds: actor.clientIds } : {}),
        },
        async (tx) => {
          const r = await tx.execute<{ id: string }>(
            sql.raw(
              `select id from deal.allocation where opportunity_id = '${ids.opportunityOpen}' order by id`,
            ),
          );
          return r.rows.map((x) => x.id);
        },
      );
    };
    const all = [ids.allocationOpen, ids.allocationOpenClientA, ids.allocationOpenClientB];

    for (const name of [
      'deal_team',
      'operations',
      'approver',
      'auditor',
      'wall_member(deal_team)',
      'service',
    ] as const)
      it(`${name} reads the vehicle-level line and both client lines`, async () => {
        expect(await linesOfOpenOpportunity(name)).toEqual(all);
      });

    for (const name of ['viewer', 'platform_admin'] as const)
      it(`${name} reads the vehicle-level line only`, async () => {
        expect(await linesOfOpenOpportunity(name)).toEqual([ids.allocationOpen]);
      });

    it('investor relations (A) reads the vehicle-level line and the line of its client, not the other client', async () => {
      expect(await linesOfOpenOpportunity('investor_relations(A)')).toEqual([
        ids.allocationOpen,
        ids.allocationOpenClientA,
      ]);
    });

    for (const name of ['deal_team', 'operations', 'wall_member(deal_team)', 'service'] as const)
      it(`${name}, a writer, removes every line when it replaces the list: none is left that it cannot read`, async () => {
        const actor = actorByName(name);
        const attempt = withUserContext(
          handle.db,
          { userId: actor.userId, roles: actor.roles },
          async (tx) => {
            const deleted = await tx.execute<{ id: string }>(
              sql.raw(
                `delete from deal.allocation where opportunity_id = '${ids.opportunityOpen}' returning id`,
              ),
            );
            expect(deleted.rows.map((x) => x.id).sort()).toEqual(all);
            throw new Rollback();
          },
        );
        await expect(attempt).rejects.toBeInstanceOf(Rollback);
        // The owner connection, outside row-level security, still counts all three after the rollback.
        const rows = await handle.query<{ n: number }>(
          `select count(*)::int as n from deal.allocation where opportunity_id = '${ids.opportunityOpen}'`,
        );
        expect(rows[0]?.n).toBe(3);
      });

    it('the system actor reads the totals of every line, whoever the reader is', async () => {
      const actor = actorByName('service');
      const totals = await withUserContext(
        handle.db,
        { userId: actor.userId, roles: actor.roles },
        async (tx) => {
          const r = await tx.execute<{ lines: number; missing: number; received: string }>(
            sql.raw(
              `select count(*)::int as lines, (count(*) filter (where received is null))::int as missing, coalesce(sum(received), 0)::text as received from deal.allocation where opportunity_id = '${ids.opportunityOpen}'`,
            ),
          );
          return r.rows[0];
        },
      );
      expect(totals).toEqual({ lines: 3, missing: 2, received: '6000000.00' });
    });
  });

  describe('writes', () => {
    for (const wc of WRITE_MATRIX) {
      for (const actor of ACTOR_NAMES) {
        const allowed = wc.allowed.includes(actor);
        it(`${actor} ${allowed ? 'may' : 'may not'} ${wc.name}`, async () => {
          const a = actorByName(actor);
          const attempt = withUserContext(
            handle.db,
            {
              userId: a.userId,
              roles: a.roles,
              ...(a.clientIds ? { clientIds: a.clientIds } : {}),
            },
            async (tx) => {
              if (wc.before !== undefined) await tx.execute(sql.raw(wc.before));
              const result = await tx.execute(sql.raw(wc.sql));
              // An UPDATE or DELETE that RLS filters down to zero rows is a denial, not a success.
              const affected = 'affectedRows' in result ? result.affectedRows : result.rowCount;
              if (/^(update|delete)\b/.test(wc.sql) && (affected ?? 0) === 0)
                throw new Error('row-level security hid every row (0 rows affected)');
              // Roll back so each cell starts from the same fixture.
              throw new Rollback();
            },
          );
          if (allowed) {
            await expect(attempt).rejects.toBeInstanceOf(Rollback);
          } else {
            await expectDbRejection(attempt, /row-level security|permission denied/);
          }
        });
      }
    }
  });
});

class Rollback extends Error {
  constructor() {
    super('rollback');
  }
}
