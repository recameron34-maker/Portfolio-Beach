import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { sql } from 'drizzle-orm';
import type { DbHandle } from '../client.js';
import { withUserContext } from '../context.js';
import type { Tx } from '../context.js';
import type { AppRole } from '../roles.js';
import { createTestDb } from '../testing.js';
import { expectDbRejection } from '../test-utils.js';
import { ids, loadFixture } from './fixture.js';

/**
 * What a vehicle keeps to, by migration 0103 (decision 0041 D27): the amount it does not invest.
 * Who reads and writes is in the matrix; here is what the table itself holds to.
 */
describe('what a vehicle keeps to (migration 0103)', () => {
  let handle: DbHandle;
  beforeAll(async () => {
    handle = await createTestDb();
    await loadFixture(handle);
  });
  afterAll(async () => {
    await handle.close();
  });

  /** Runs statements in one transaction that is rolled back, so each case starts from the fixture. */
  const attempt = (...statements: string[]): Promise<void> =>
    handle.db.transaction(async (tx: Tx) => {
      for (const statement of statements) await tx.execute(sql.raw(statement));
      throw new Rollback();
    });
  const allowed = async (...statements: string[]): Promise<void> => {
    await expect(attempt(...statements)).rejects.toBeInstanceOf(Rollback);
  };
  const refused = (pattern: RegExp, ...statements: string[]): Promise<void> =>
    expectDbRejection(attempt(...statements), pattern);

  describe('mon.vehicle_reserve', () => {
    const reserve = (
      asOf: string,
      amount: string,
      reason = "'Costs'",
      status = 'approved',
    ): string =>
      `insert into mon.vehicle_reserve (vehicle_id, as_of, amount, reason, status) values ('${ids.vehicle}', '${asOf}', ${amount}, ${reason}, 'record_status.${status}')`;

    it('keeps an amount or nothing at all, never less than nothing, and says what it is for', async () => {
      await allowed(reserve('2025-06-30', '5000000'), reserve('2025-12-31', '0'));
      await refused(/check constraint/, reserve('2025-06-30', '-1'));
      await refused(/null value/, reserve('2025-06-30', 'null'));
      await refused(/check constraint/, reserve('2025-06-30', '5000000', "' '"));
      await refused(/null value/, reserve('2025-06-30', '5000000', 'null'));
    });

    it('has one in force for a vehicle and a day, changed by superseding it', async () => {
      const change = (set: string, id: string = ids.reserveOpen): string =>
        `update mon.vehicle_reserve set ${set} where id = '${id}'`;
      await refused(/vehicle_reserve_one_approved/, reserve('2024-06-30', '6000000'));
      await allowed(reserve('2024-06-30', '6000000', "'Costs'", 'draft'));
      await allowed(
        change("status = 'record_status.superseded'"),
        reserve('2024-06-30', '6000000'),
      );
      for (const set of [
        'amount = 1',
        "as_of = '2025-06-30'",
        "reason = 'Another'",
        "status = 'record_status.draft'",
      ])
        await refused(/is approved: it can only be superseded/, change(set));
      await refused(
        /superseded and read-only/,
        change("status = 'record_status.approved'", ids.reserveReplaced),
      );
      await refused(/immutable/, `delete from mon.vehicle_reserve where id = '${ids.reserveOpen}'`);
    });

    it('is not read through the entitlement of one client, or of all of them one by one', async () => {
      const read = (role: AppRole, clientIds: string[]): Promise<number> =>
        withUserContext(
          handle.db,
          { userId: ids.users.viewer, roles: [role], clientIds },
          async (tx) =>
            (await tx.execute(sql.raw('select id from mon.vehicle_reserve'))).rows.length,
        );
      expect(await read('investor_relations', [ids.clientA, ids.clientB])).toBe(0);
      expect(await read('auditor', [])).toBe(2);
    });
  });
});

class Rollback extends Error {}
