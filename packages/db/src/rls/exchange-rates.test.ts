import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { sql } from 'drizzle-orm';
import { createDb } from '../client.js';
import type { DbHandle } from '../client.js';
import { withUserContext } from '../context.js';
import type { Tx, UserContext } from '../context.js';
import { APP_ROLES } from '../roles.js';
import { loadMigrations, migrate } from '../migrate.js';
import { createTestDb } from '../testing.js';
import { expectDbRejection } from '../test-utils.js';
import { ids, loadFixture } from './fixture.js';

/**
 * Migration 0101 (decision 0041 D26): what a currency was worth in US dollars on a day, and the
 * four tables that could hold dollars alone. Who writes a rate is in the matrix; here is what the
 * tables hold to, and that a book saved before the migration opens with it as it was.
 */
describe('exchange rates and records in more than one currency (migration 0101)', () => {
  let handle: DbHandle;
  beforeAll(async () => {
    handle = await createTestDb();
    await loadFixture(handle);
  });
  afterAll(async () => {
    await handle.close();
  });

  /** Runs statements in one transaction that is rolled back, so each case starts from the fixture. */
  const attempt = async (...statements: string[]): Promise<void> => {
    await handle.db.transaction(async (tx: Tx): Promise<void> => {
      for (const statement of statements) await tx.execute(sql.raw(statement));
      throw new Rollback();
    });
  };
  const allowed = async (...statements: string[]): Promise<void> => {
    await expect(attempt(...statements)).rejects.toBeInstanceOf(Rollback);
  };
  const refused = (pattern: RegExp, ...statements: string[]): Promise<void> =>
    expectDbRejection(attempt(...statements), pattern);

  const rate = (currency: string, day: string, dollars: string, status = 'approved'): string =>
    `insert into core.exchange_rate (rate_date, currency, dollars, status) values ('${day}', '${currency}', ${dollars}, 'record_status.${status}')`;

  it('takes a rate above zero with eight places, for a currency of three letters', async () => {
    await allowed(rate('EUR', '2024-09-30', '1.11345678'), rate('JPY', '2024-09-30', '0.00697'));
    // Not a number is above every number to the database, and would spoil every total it stands in.
    for (const none of ['0', '-1.1', "'NaN'"])
      await refused(/dollars_check/, rate('EUR', '2024-09-30', none));
    await refused(/null value/, rate('EUR', '2024-09-30', 'null'));
    for (const word of ['eur', 'EU', 'E1R'])
      await refused(/currency_check/, rate(word, '2024-09-30', '1.1'));
  });

  it('has no rate for the dollar, which is one on every day', async () => {
    await refused(/currency_check/, rate('USD', '2024-09-30', '1'));
  });

  it('has one rate in force for a currency and a day, changed by superseding it', async () => {
    const change = (set: string, id: string = ids.exchangeRateOpen): string =>
      `update core.exchange_rate set ${set} where id = '${id}'`;
    await refused(/exchange_rate_one_approved/, rate('EUR', '2024-06-28', '1.08'));
    await allowed(rate('EUR', '2024-06-28', '1.08', 'draft'));
    await allowed(change("status = 'record_status.superseded'"), rate('EUR', '2024-06-28', '1.08'));
    for (const set of ['dollars = 1.08', "rate_date = '2024-06-30'", "note = 'Somewhere else'"])
      await refused(/is approved: it can only be superseded/, change(set));
    await refused(
      /superseded and read-only/,
      change("status = 'record_status.approved'", ids.exchangeRateReplaced),
    );
    await refused(
      /immutable/,
      `delete from core.exchange_rate where id = '${ids.exchangeRateOpen}'`,
    );
  });

  it('is read by everyone who is signed in, and by nobody who is not', async () => {
    const read = (ctx: UserContext): Promise<number> =>
      withUserContext(handle.db, ctx, async (tx) => {
        const { rows } = await tx.execute<{ n: number }>(
          sql.raw('select count(*)::int as n from core.exchange_rate'),
        );
        return rows[0]?.n ?? 0;
      });
    for (const role of APP_ROLES)
      expect(await read({ userId: ids.users.viewer, roles: [role] }), role).toBe(3);
    expect(await read({ userId: ids.users.viewer, roles: [] })).toBe(0);
  });

  it('takes a base case, a class of shares, a capital event and a movement in euros', async () => {
    const baseCase = (currency: string): string =>
      `insert into mon.underwriting_case (investment_id, version, form, case_date, planned_exit_date, exit_multiple, gross_moic, gross_irr, currency, revision_reason, source_note, entered_by)
        values ('${ids.investment1}', 2, 'equity', '2024-06-30', '2029-06-30', 11, 2.5, 0.2, '${currency}', 'Read again', 'Sponsor model', '${ids.users.dealTeam}')`;
    await allowed(baseCase('EUR'));
    await refused(/currency_check/, baseCase('eur'));
    for (const table of ['security_class_version', 'capital_event', 'holding_movement']) {
      const checks = await handle.query<{ says: string }>(
        `select pg_get_constraintdef(oid) as says from pg_constraint
          where conrelid = 'mon.${table}'::regclass and conname = '${table}_currency_check'`,
      );
      expect(checks, table).toEqual([{ says: expect.stringContaining('^[A-Z]{3}$') as string }]);
    }
  });

  it('opens a book saved before it with every row as it was', async () => {
    const all = loadMigrations();
    const old = await createDb({ kind: 'pglite' });
    try {
      await migrate(
        old,
        all.filter((m) => m.id < '0101'),
      );
      await old.exec(`insert into core.sponsor (id, name, canonical_name, tier)
          values ('${ids.sponsor}', 'Sample Harbor Partners', 'sample harbor partners', 'sponsor_tier.core');
        insert into core.vehicle (id, name, vehicle_type)
          values ('${ids.vehicle}', 'Sample Beach Co-Invest I', 'vehicle_type.co_invest');
        insert into core.portfolio_company (id, name, canonical_name)
          values ('${ids.company1}', 'Trial Cedar Holdings', 'trial cedar holdings');
        insert into core.app_user (id, external_id, display_name, email)
          values ('${ids.users.dealTeam}', 'saved-deal-team', 'Avery Sample', 'avery@example.test');
        insert into core.investment (id, investment_number, vehicle_id, portfolio_company_id, sponsor_id, deal_type, entry_date)
          values ('${ids.investment1}', 'INV-0001', '${ids.vehicle}', '${ids.company1}', '${ids.sponsor}', 'deal_type.co_invest_equity', '2021-03-31');
        insert into mon.underwriting_case (investment_id, version, form, case_date, planned_exit_date, exit_multiple, gross_moic, gross_irr, entered_by)
          values ('${ids.investment1}', 1, 'equity', '2021-03-31', '2026-03-31', 11, 2.5, 0.2, '${ids.users.dealTeam}');`);
      const held = (): Promise<{ row: unknown }[]> =>
        old.query<{ row: unknown }>(
          `select to_jsonb(c) as row from mon.underwriting_case c
           union all select to_jsonb(i) from core.investment i
           union all select to_jsonb(v) from core.vehicle v`,
        );
      const before = await held();
      const done = await migrate(old, all);
      expect(done.applied).toContain('0101');
      expect(await held()).toEqual(before);
      expect(before).toHaveLength(3);
    } finally {
      await old.close();
    }
  });
});

/** Thrown to undo a transaction whose statements all went through. */
class Rollback extends Error {}
