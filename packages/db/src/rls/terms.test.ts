import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { sql } from 'drizzle-orm';
import { createDb } from '../client.js';
import type { DbHandle } from '../client.js';
import { withUserContext } from '../context.js';
import type { Tx, UserContext } from '../context.js';
import { loadMigrations, migrate } from '../migrate.js';
import { createTestDb } from '../testing.js';
import { expectDbRejection } from '../test-utils.js';
import { ids, loadFixture } from './fixture.js';

/**
 * Migration 0057 (decision 0041 D22): the terms of a vehicle and of a fund, a head office without
 * its coordinates, the stages of a deal as a list, what a fund holds at a date, and the history of
 * the four records every other one names. Who reads and writes is in the matrix; here is what the
 * tables themselves hold to.
 */
describe('terms, fund holdings and the history of the reference records (migration 0057)', () => {
  let handle: DbHandle;
  beforeAll(async () => {
    handle = await createTestDb();
    await loadFixture(handle);
  });
  afterAll(async () => {
    await handle.close();
  });

  /** Runs statements in one transaction that is rolled back, so each case starts from the fixture. */
  const attempt = async (ctx: UserContext | 'owner', ...statements: string[]): Promise<void> => {
    const run = async (tx: Tx): Promise<void> => {
      for (const statement of statements) await tx.execute(sql.raw(statement));
      throw new Rollback();
    };
    await (ctx === 'owner' ? handle.db.transaction(run) : withUserContext(handle.db, ctx, run));
  };
  const allowed = async (...statements: string[]): Promise<void> => {
    await expect(attempt('owner', ...statements)).rejects.toBeInstanceOf(Rollback);
  };
  const refused = (pattern: RegExp, ...statements: string[]): Promise<void> =>
    expectDbRejection(attempt('owner', ...statements), pattern);

  describe('terms', () => {
    const vehicle = (set: string): string =>
      `update core.vehicle set ${set} where id = '${ids.vehicle}'`;
    const fund = (set: string): string =>
      `update core.sponsor_fund set ${set} where id = '${ids.sponsorFund}'`;

    it('keeps a fee, a share of the profit and a return as shares of one', async () => {
      await allowed(
        fund('management_fee = 0.0175, carried_interest = 0.2, preferred_return = 0.08'),
        fund('management_fee = 0, carried_interest = 1'),
      );
      for (const column of ['management_fee', 'carried_interest', 'preferred_return'])
        for (const outside of ['1.75', '-0.01'])
          await refused(/check constraint/, fund(`${column} = ${outside}`));
    });

    it('takes one date alone, and refuses a term that ends before the investment period does', async () => {
      const [last, end] = ['2026-03-31', '2031-03-31'];
      for (const [of, rule] of [
        [vehicle, /vehicle_term_order/],
        [fund, /sponsor_fund_term_order/],
      ] as const) {
        await allowed(of(`investment_period_end = '${last}', term_end = '${end}'`));
        await allowed(of(`investment_period_end = '${last}'`), of(`term_end = '${last}'`));
        await allowed(of(`term_end = '${end}'`));
        await refused(rule, of(`investment_period_end = '${end}', term_end = '${last}'`));
      }
    });
  });

  describe('a head office', () => {
    const company = (set: string): string =>
      `update core.portfolio_company set ${set} where id = '${ids.company1}'`;

    it('may be a city and a country, or one of the two, with no place on the map', async () => {
      await allowed(company("hq_city = 'Springfield', hq_country = 'US'"));
      await allowed(company("hq_city = 'Springfield'"));
      await allowed(company("hq_country = 'US'"));
    });

    it('has its coordinates as a pair, and never without both names', async () => {
      const whole = "hq_city = 'Austin', hq_country = 'US'";
      await allowed(company(`${whole}, hq_latitude = 30.27, hq_longitude = -97.74`));
      for (const part of [
        `${whole}, hq_latitude = 30.27`,
        `${whole}, hq_longitude = -97.74`,
        'hq_latitude = 30.27, hq_longitude = -97.74',
        "hq_city = 'Austin', hq_latitude = 30.27, hq_longitude = -97.74",
        "hq_country = 'US', hq_latitude = 30.27, hq_longitude = -97.74",
      ])
        await refused(/portfolio_company_hq_whole/, company(part));
    });
  });

  it('lists the stages of a deal, each one of the workflow and in its order', async () => {
    const list = await handle.query<{ label: string }>(
      "select label from core.taxonomy_term where domain = 'deal_stage' order by sort_order",
    );
    const stages = await handle.query<{ label: string }>(
      'select unnest(enum_range(null::deal.stage))::text as label',
    );
    expect(list).toEqual(stages);
  });

  describe('mon.fund_holding_value', () => {
    const about = {
      sponsor_fund_id: `'${ids.sponsorFund}'`,
      portfolio_company_id: `'${ids.company1}'`,
      as_of: "'2024-12-31'",
    };
    const row = (columns: Record<string, string>): string =>
      `insert into mon.fund_holding_value (${Object.keys(columns).join(', ')}) values (${Object.values(columns).join(', ')})`;

    it('states at least one figure', async () => {
      await refused(/fund_holding_value_states_something/, row(about));
      await allowed(row({ ...about, ownership: '0.62' }));
    });

    it('takes a cost that is not negative, a share of one and a value of either sign', async () => {
      await refused(/check constraint/, row({ ...about, cost: '-1' }));
      for (const share of ['1.2', '-0.1'])
        await refused(/check constraint/, row({ ...about, ownership: share }));
      await allowed(row({ ...about, cost: '0', value: '-250000', ownership: '1' }));
    });

    it('has one row in force for a fund, a company and a date', async () => {
      const approved = { status: "'record_status.approved'", value: '1' };
      await refused(
        /fund_holding_value_one_approved/,
        row({ ...about, as_of: "'2024-06-30'", ...approved }),
      );
      await allowed(row({ ...about, as_of: "'2024-06-30'", value: '1' }));
      await allowed(row({ ...about, ...approved }));
    });

    it('is restated by superseding, and changes in no other way', async () => {
      const change = (set: string, id: string = ids.fundHoldingValueOpen): string =>
        `update mon.fund_holding_value set ${set} where id = '${id}'`;
      await allowed(
        change("status = 'record_status.superseded'"),
        row({
          ...about,
          as_of: "'2024-06-30'",
          value: '91000000',
          status: "'record_status.approved'",
        }),
      );
      for (const set of [
        'value = 1',
        "as_of = '2024-03-31'",
        "status = 'record_status.superseded', cost = 1",
        "status = 'record_status.draft'",
      ])
        await refused(/is approved: it can only be superseded/, change(set));
      await refused(
        /superseded and read-only/,
        change("status = 'record_status.approved'", ids.fundHoldingValueReplaced),
      );
      await refused(
        /immutable/,
        `delete from mon.fund_holding_value where id = '${ids.fundHoldingValueOpen}'`,
      );
    });
  });

  describe('the history of a vehicle, a sponsor, a fund and a company', () => {
    const TABLES = [
      ['core.vehicle', ids.vehicle, "vintage = 2019, term_end = '2031-03-31'"],
      ['core.sponsor', ids.sponsor, "description = 'Mid-market buyouts.'"],
      ['core.sponsor_fund', ids.sponsorFund, 'carried_interest = 0.2'],
      ['core.portfolio_company', ids.company1, "hq_city = 'Austin'"],
    ] as const;

    it('keeps the image of a new record and of every change, with who made it', async () => {
      for (const [table, id, set] of TABLES) {
        const images = await withUserContext(
          handle.db,
          { userId: ids.users.operations, roles: ['operations'] },
          async (tx): Promise<{ op: string; actor: string | null }[]> => {
            await tx.execute(sql.raw(`update ${table} set ${set} where id = '${id}'`));
            const read = await tx.execute<{ op: string; actor: string | null }>(
              sql.raw(
                `select op, actor_id as actor from ${table}_history where row_id = '${id}' order by history_id`,
              ),
            );
            return read.rows;
          },
        );
        expect(images, table).toEqual([
          { op: 'INSERT', actor: null },
          { op: 'UPDATE', actor: ids.users.operations },
        ]);
      }
    });

    it('begins with what a book of an earlier version holds', async () => {
      const all = loadMigrations();
      const old = await createDb({ kind: 'pglite' });
      try {
        await migrate(
          old,
          all.filter((m) => m.id < '0057'),
        );
        await old.exec(`insert into core.sponsor (id, name, canonical_name, tier)
            values ('${ids.sponsor}', 'Sample Harbor Partners', 'sample harbor partners', 'sponsor_tier.core');
          insert into core.sponsor_fund (sponsor_id, name, canonical_name)
            values ('${ids.sponsor}', 'Sample Harbor Fund I', 'sample harbor fund i');
          insert into core.vehicle (name, vehicle_type)
            values ('Sample Beach Co-Invest I', 'vehicle_type.co_invest');
          insert into core.portfolio_company (name, canonical_name, hq_city, hq_country, hq_latitude, hq_longitude)
            values ('Trial Cedar Holdings', 'trial cedar holdings', 'Austin', 'US', 30.27, -97.74);`);
        await migrate(old, all);
        for (const [table] of TABLES) {
          const kept = await old.query<{ op: string; same: boolean }>(
            `select h.op, h.row_image = to_jsonb(t) and h.at = t.updated_at as same
             from ${table}_history h join ${table} t on t.id = h.row_id`,
          );
          expect(kept, table).toEqual([{ op: 'INSERT', same: true }]);
        }
      } finally {
        await old.close();
      }
    });
  });
});

/** Thrown to undo a transaction whose statements all went through. */
class Rollback extends Error {}
