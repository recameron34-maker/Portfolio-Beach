import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { sql } from 'drizzle-orm';
import { createTestDb } from '../testing.js';
import type { DbHandle } from '../client.js';
import { asSystemActor, withUserContext } from '../context.js';
import type { Tx, UserContext } from '../context.js';
import { expectDbRejection } from '../test-utils.js';
import { actors, ids, loadFixture } from './fixture.js';
import type { ActorName } from './matrix.js';

/**
 * Migration 0055 (decision 0041 D6, D8 and D9): what others state about a position, the other
 * names of a record, how a first date is known, and the wall of a staged row that is about more
 * than one record. Who reads and writes each table is in the matrix; here is what the tables
 * themselves hold to.
 */
describe('the book: statements, other names and staged rows (migration 0055)', () => {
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
  /** Runs statements in one transaction that is rolled back, so each case starts from the fixture. */
  const attempt = async (ctx: UserContext | 'owner', ...statements: string[]): Promise<void> => {
    const run = async (tx: Tx): Promise<void> => {
      for (const statement of statements) await tx.execute(sql.raw(statement));
      throw new Rollback();
    };
    await (ctx === 'owner' ? handle.db.transaction(run) : withUserContext(handle.db, ctx, run));
  };
  const allowed = async (ctx: UserContext | 'owner', ...statements: string[]): Promise<void> => {
    await expect(attempt(ctx, ...statements)).rejects.toBeInstanceOf(Rollback);
  };
  const refused = (
    ctx: UserContext | 'owner',
    pattern: RegExp,
    ...statements: string[]
  ): Promise<void> => expectDbRejection(attempt(ctx, ...statements), pattern);

  const statement = (columns: Record<string, string>): string =>
    `insert into mon.position_statement (${Object.keys(columns).join(', ')}) values (${Object.values(columns).join(', ')})`;
  const about = { investment_id: `'${ids.investment1}'`, as_of: "'2024-12-31'" };
  const schedule = { ...about, source_kind: "'schedule'" };

  describe('mon.position_statement', () => {
    it('is about one position: an investment or a commitment, never both and never neither', async () => {
      await allowed('owner', statement({ ...schedule, value: '1' }));
      await refused(
        'owner',
        /position_statement_one_position/,
        statement({ ...schedule, commitment_id: `'${ids.commitmentPooled}'`, value: '1' }),
      );
      await refused(
        'owner',
        /position_statement_one_position/,
        statement({ as_of: "'2024-12-31'", source_kind: "'schedule'", value: '1' }),
      );
    });

    it('states at least one figure', async () => {
      await refused('owner', /position_statement_states_something/, statement(schedule));
      await refused(
        'owner',
        /position_statement_states_something/,
        statement({ ...schedule, note: "'Nothing but a remark.'" }),
      );
      await allowed('owner', statement({ ...schedule, stated_irr: '-0.0425' }));
    });

    it('keeps what was paid, returned and committed positive, and lets a gain and a value be negative', async () => {
      for (const column of [
        'committed',
        'cost',
        'paid_in',
        'distributions',
        'recallable',
        'contributions_in_period',
        'distributions_in_period',
        'fees_in_period',
      ])
        await refused('owner', /check constraint/, statement({ ...schedule, [column]: '-1' }));
      await allowed(
        'owner',
        statement({ ...schedule, gain_in_period: '-250000', value: '-1', unfunded: '-10' }),
      );
    });

    it('says of a part sold its share, what that had cost and what cost is left, or none of it (0103)', async () => {
      const part = { ...schedule, share_sold: '0.5', cost_sold: '5000000', cost: '5000000' };
      const partSold = /position_statement_part_sold/;
      await allowed('owner', statement(part));
      // A part may have cost nothing, and what is left may stand at nothing.
      await allowed('owner', statement({ ...part, cost_sold: '0', cost: '0' }));
      for (const gap of ['share_sold', 'cost_sold', 'cost']) {
        const rest = Object.entries(part).filter(([column]) => column !== gap);
        await refused('owner', partSold, statement(Object.fromEntries(rest)));
      }
      for (const share of ['0', '1', '-0.2', '1.5'])
        await refused('owner', partSold, statement({ ...part, share_sold: share }));
      await refused('owner', partSold, statement({ ...part, cost_sold: '-1' }));
    });

    it('names the money of a part and of nothing else, and only money that is on record (0103)', async () => {
      const part = { ...schedule, share_sold: '0.5', cost_sold: '1', cost: '1' };
      const nobody = "'00000000-0000-4000-8000-00000000dead'";
      const atOnce = 'set constraints all immediate';
      for (const link of ['sale_flow_id', 'sale_notice_id']) {
        await refused(
          'owner',
          /position_statement_sale_records/,
          statement({ ...schedule, cost: '1', [link]: nobody }),
        );
        await refused('owner', /foreign key/, statement({ ...part, [link]: nobody }), atOnce);
      }
      await allowed(
        'owner',
        statement({ ...part, sale_flow_id: `(select id from mon.cash_flow limit 1)` }),
        atOnce,
      );
    });

    it('is a schedule or a capital account statement, and its period ends on its date', async () => {
      await refused(
        'owner',
        /check constraint/,
        statement({ ...about, source_kind: "'memo'", value: '1' }),
      );
      await refused(
        'owner',
        /check constraint/,
        statement({ ...schedule, period_start: "'2025-01-01'", value: '1' }),
      );
    });

    it('has one approved row for a position, a date and a source; the two sources stand side by side', async () => {
      const approved = { status: "'record_status.approved'", value: '1' };
      const june = { investment_id: `'${ids.investment1}'`, as_of: "'2024-06-30'" };
      await refused(
        'owner',
        /position_statement_one_approved/,
        statement({ ...june, source_kind: "'schedule'", ...approved }),
      );
      await allowed('owner', statement({ ...june, source_kind: "'capital_account'", ...approved }));
      const commitment = { commitment_id: `'${ids.commitmentSmaB}'`, as_of: "'2024-06-30'" };
      await refused(
        'owner',
        /position_statement_one_approved/,
        statement({ ...commitment, source_kind: "'capital_account'", ...approved }),
      );
    });

    it('is restated by superseding: the earlier row keeps every figure and the new one takes its place', async () => {
      const supersede = `update mon.position_statement set status = 'record_status.superseded' where id = '${ids.statementOpen}'`;
      await allowed(
        contextOf('operations'),
        supersede,
        statement({
          investment_id: `'${ids.investment1}'`,
          as_of: "'2024-06-30'",
          source_kind: "'schedule'",
          value: '45500000',
          status: "'record_status.approved'",
        }),
      );
    });

    it('never changes a figure once approved, whoever asks', async () => {
      for (const change of [
        'value = 1',
        "as_of = '2024-03-31'",
        "status = 'record_status.superseded', paid_in = 1",
        "status = 'record_status.draft'",
        "note = 'Read again.'",
      ])
        for (const ctx of [contextOf('operations'), 'owner'] as const)
          await refused(
            ctx,
            /is approved: it can only be superseded/,
            `update mon.position_statement set ${change} where id = '${ids.statementOpen}'`,
          );
    });

    it('never changes a superseded row, and deletes none', async () => {
      await refused(
        'owner',
        /superseded and read-only/,
        `update mon.position_statement set status = 'record_status.approved' where id = '${ids.statementOpenReplaced}'`,
      );
      await refused(
        'owner',
        /immutable/,
        `delete from mon.position_statement where id = '${ids.statementOpen}'`,
      );
    });

    it('keeps every image in its history, the figures before the restatement too', async () => {
      const images = await handle.query<{ op: string; value: string; status: string }>(
        "select op, row_image->>'value' as value, row_image->>'status' as status from mon.position_statement_history where row_id = $1 order by history_id",
        [ids.statementOpenReplaced],
      );
      expect(images).toEqual([
        { op: 'INSERT', value: '44000000.00', status: 'record_status.approved' },
        { op: 'UPDATE', value: '44000000.00', status: 'record_status.superseded' },
      ]);
    });
  });

  describe('core.record_alias', () => {
    const alias = (column: string, id: string, name: string): string =>
      `insert into core.record_alias (${column}, alias) values ('${id}', '${name}')`;

    it('names one record: a vehicle, a sponsor or a client', async () => {
      await refused(
        'owner',
        /record_alias_one_record/,
        `insert into core.record_alias (vehicle_id, client_id, alias) values ('${ids.vehicle}', '${ids.clientA}', 'Both')`,
      );
      await refused(
        'owner',
        /record_alias_one_record/,
        "insert into core.record_alias (alias) values ('Nobody')",
      );
      await refused('owner', /foreign key/, alias('vehicle_id', ids.clientA, 'Not a vehicle'));
    });

    it('is unique among vehicles, among sponsors and among clients, whatever its case and punctuation', async () => {
      await refused(
        'owner',
        /record_alias_vehicle_key/,
        alias('vehicle_id', ids.vehicle, 'BEACH-CIF (I)'),
      );
      await refused(
        'owner',
        /record_alias_sponsor_key/,
        alias('sponsor_id', ids.sponsorWalled, 'harborlight'),
      );
      await refused(
        'owner',
        /record_alias_client_key/,
        alias('client_id', ids.clientC, 'alpha  pension'),
      );
      // A vehicle and a client may go by one name: they are never looked up together.
      await allowed('owner', alias('vehicle_id', ids.vehicle, 'Alpha Pension'));
    });

    it('is never blank', async () => {
      await refused('owner', /check constraint/, alias('vehicle_id', ids.vehicle, ' - '));
    });

    it('may be written in any script, and two such names stay two', async () => {
      await allowed('owner', alias('vehicle_id', ids.vehicle, 'Παράδειγμα Ένα'));
      await handle.query('begin');
      try {
        await handle.query(alias('client_id', ids.clientA, 'Πρώτο A'));
        await handle.query(alias('client_id', ids.clientB, 'Δεύτερο A'));
      } finally {
        await handle.query('rollback');
      }
    });
  });

  describe('core.company_alias', () => {
    const alias = (company: string, name: string): string =>
      `insert into core.company_alias (portfolio_company_id, alias) values ('${company}', '${name}')`;

    it('may be written in any script, and two such names stay two', async () => {
      await allowed('owner', alias(ids.company1, 'Πρώτο A'), alias(ids.company2, 'Δεύτερο A'));
    });

    it('is still unique across companies, whatever its case and punctuation', async () => {
      await refused(
        'owner',
        /company_alias_normalized_key/,
        alias(ids.company2, 'SALTMARSH-group'),
      );
    });
  });

  describe('how a first date is known', () => {
    it('is stated unless the record says it is the first date on record', async () => {
      const rows = await handle.query<{ entity: string; basis: string }>(
        `select 'investment' as entity, entry_date_basis as basis from core.investment where id = '${ids.investment1}'
         union all select 'commitment', date_basis from core.commitment where id = '${ids.commitmentPooled}'`,
      );
      expect(rows.map((r) => r.basis)).toEqual(['stated', 'stated']);
      await allowed(
        'owner',
        `update core.investment set entry_date_basis = 'first_on_record' where id = '${ids.investment1}'`,
        `update core.commitment set date_basis = 'first_on_record' where id = '${ids.commitmentPooled}'`,
      );
      await refused(
        'owner',
        /check constraint/,
        `update core.investment set entry_date_basis = 'guessed' where id = '${ids.investment1}'`,
      );
      await refused(
        'owner',
        /check constraint/,
        `update core.commitment set date_basis = 'guessed' where id = '${ids.commitmentPooled}'`,
      );
    });
  });

  describe('the wall of a staged row that is about several records', () => {
    const FILE = 'f5000000-0000-4000-8000-0000000000f0';
    const rows: Record<string, string> = {
      open: `{"about": [{"entity": "investment", "id": "${ids.investment1}"}, {"entity": "sponsor", "id": "${ids.sponsor}"}]}`,
      nothing: '{"about": []}',
      sponsor: `{"about": [{"entity": "sponsor", "id": "${ids.sponsorWalled}"}]}`,
      position: `{"about": [{"entity": "sponsor", "id": "${ids.sponsor}"}, {"entity": "investment", "id": "${ids.investmentWalled}"}]}`,
      deal: `{"about": [{"entity": "opportunity", "id": "${ids.opportunityWalled}"}]}`,
      unknown: `{"about": [{"entity": "vehicle", "id": "${ids.vehicle}"}]}`,
      malformed: '{"about": "everything"}',
    };
    beforeAll(async () => {
      await handle.exec(`
        insert into stg.intake_file (id, source, file_name, content_hash, reading, row_count, status) values
          ('${FILE}', 'book', 'sample-holdings.csv', 'fixture-hash-book', '{"sheets": []}', ${Object.keys(rows).length}, 'validated');
        insert into stg.intake_row (intake_file_id, row_no, natural_key, target_entity, payload, status) values
          ${Object.entries(rows)
            .map(
              ([key, payload], i) =>
                `('${FILE}', ${i + 1}, '${key}', 'book', '${payload}', 'validated')`,
            )
            .join(',\n          ')};
      `);
    });

    const keysAs = async (name: ActorName): Promise<string[]> =>
      withUserContext(handle.db, contextOf(name), async (tx) => {
        const r = await tx.execute<{ natural_key: string }>(
          sql.raw(
            `select natural_key from stg.intake_row where intake_file_id = '${FILE}' order by row_no`,
          ),
        );
        return r.rows.map((x) => x.natural_key);
      });

    it('is read by whoever reads every record it is about, and by nobody else', async () => {
      for (const name of ['operations', 'deal_team', 'approver', 'auditor'] as const)
        expect(await keysAs(name), name).toEqual(['open', 'nothing']);
      for (const name of ['wall_member(deal_team)', 'service'] as const)
        expect(await keysAs(name), name).toEqual([
          'open',
          'nothing',
          'sponsor',
          'position',
          'deal',
        ]);
      for (const name of ['viewer', 'investor_relations(A)', 'platform_admin'] as const)
        expect(await keysAs(name), name).toEqual([]);
    });
  });

  describe('the system actor and a client named by the step', () => {
    it('reads and writes the clients it is given for one step, and no other, then none again', async () => {
      await withUserContext(handle.db, contextOf('deal_team'), async (tx) => {
        const names = async (): Promise<string[]> => {
          const r = await tx.execute<{ name: string }>(
            sql.raw('select name from core.client order by name'),
          );
          return r.rows.map((x) => x.name);
        };
        expect(await asSystemActor(tx, names)).toEqual([]);
        expect(await asSystemActor(tx, names, { clientIds: [ids.clientB] })).toEqual([
          'Client Beta',
        ]);
        expect(await asSystemActor(tx, names)).toEqual([]);
        // The caller's own identity is back: the deal team reads every client.
        expect(await names()).toEqual(['Client Alpha', 'Client Beta', 'Client Delta']);
      });
    });
  });
});

class Rollback extends Error {
  constructor() {
    super('rollback');
  }
}
