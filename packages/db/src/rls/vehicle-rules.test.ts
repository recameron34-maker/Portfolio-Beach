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
 * What a vehicle keeps to, by migration 0103 (decision 0041 D27): the amount it does not invest, and
 * its limits, which a client has too. Who reads and writes is in the matrix; here is what the tables
 * themselves hold to.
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

  describe('mon.exposure_limit', () => {
    const OF_VEHICLE = `'${ids.vehicle}', null`;
    const OF_CLIENT = `null, '${ids.clientA}'`;
    const limit = (
      of: string,
      share: string,
      { asOf = '2025-06-30', measure = 'fund', status = 'approved', document = 'null' } = {},
    ): string =>
      `insert into mon.exposure_limit (vehicle_id, client_id, measure, as_of, share, document, status) values (${of}, 'limit_measure.${measure}', '${asOf}', ${share}, ${document}, 'record_status.${status}')`;

    it('is of a vehicle or of a client, never of both and never of nobody', async () => {
      await allowed(limit(OF_VEHICLE, '0.15'), limit(OF_CLIENT, '0.15'));
      await refused(/exposure_limit_of_one/, limit(`'${ids.vehicle}', '${ids.clientA}'`, '0.15'));
      await refused(/exposure_limit_of_one/, limit('null, null', '0.15'));
    });

    it('is more than nothing and at most all of it, on one of the five things there are', async () => {
      await allowed(limit(OF_VEHICLE, '0.00000001'), limit(OF_CLIENT, '1'));
      for (const share of ['0', '-0.1', '1.00000001'])
        await refused(/check constraint/, limit(OF_VEHICLE, share));
      await refused(/null value/, limit(OF_VEHICLE, 'null'));
      await refused(/foreign key/, limit(OF_VEHICLE, '0.15', { measure: 'currency' }));
      await refused(/check constraint/, limit(OF_VEHICLE, '0.15', { document: "' '" }));
    });

    it('has one in force for whose it is, what it is on and a day, changed by superseding it', async () => {
      const again = { asOf: '2024-06-30', measure: 'company' };
      await refused(/exposure_limit_one_of_vehicle/, limit(OF_VEHICLE, '0.1', again));
      await refused(
        /exposure_limit_one_of_client/,
        limit(OF_CLIENT, '0.1', { ...again, measure: 'sponsor' }),
      );
      await allowed(
        limit(OF_VEHICLE, '0.1', { ...again, status: 'draft' }),
        limit(OF_VEHICLE, '0.1', { ...again, measure: 'sponsor' }),
        limit(OF_VEHICLE, '0.1', { measure: 'company' }),
        limit(OF_CLIENT, '0.1', again),
      );
      const change = (set: string, id: string = ids.limitOpen): string =>
        `update mon.exposure_limit set ${set} where id = '${id}'`;
      await allowed(change("status = 'record_status.superseded'"), limit(OF_VEHICLE, '0.1', again));
      for (const set of [
        'share = 0.5',
        "as_of = '2025-06-30'",
        "document = 'Another'",
        "measure = 'limit_measure.fund'",
        "status = 'record_status.draft'",
      ])
        await refused(/is approved: it can only be superseded/, change(set));
      await refused(
        /superseded and read-only/,
        change("status = 'record_status.approved'", ids.limitReplaced),
      );
      await refused(/immutable/, `delete from mon.exposure_limit where id = '${ids.limitOpen}'`);
    });

    it('of a client is read by whoever may read that client, and one of a vehicle by none of them', async () => {
      const read = (role: AppRole, clientIds: string[]): Promise<unknown[]> =>
        withUserContext(
          handle.db,
          { userId: ids.users.viewer, roles: [role], clientIds },
          async (tx) =>
            (
              await tx.execute(
                sql.raw(
                  "select id from mon.exposure_limit where status = 'record_status.approved' order by id",
                ),
              )
            ).rows.map((row) => row.id),
        );
      expect(await read('investor_relations', [ids.clientB])).toEqual([ids.limitOfClientB]);
      expect(await read('investor_relations', [ids.clientA, ids.clientB])).toEqual([
        ids.limitOfClientA,
        ids.limitOfClientB,
      ]);
      expect(await read('investor_relations', [])).toEqual([]);
      expect(await read('auditor', [])).toEqual([
        ids.limitOpen,
        ids.limitOfClientA,
        ids.limitOfClientB,
      ]);
    });
  });
});

class Rollback extends Error {}
