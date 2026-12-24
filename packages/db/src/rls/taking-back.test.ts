import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { sql } from 'drizzle-orm';
import { createTestDb } from '../testing.js';
import type { DbHandle } from '../client.js';
import { withUserContext } from '../context.js';
import type { Tx } from '../context.js';
import { expectDbRejection } from '../test-utils.js';
import { actors, contextOf, ids, loadFixture, positionAnswersAs } from './fixture.js';
import { ACTOR_NAMES } from './matrix.js';
import type { ActorName } from './matrix.js';

/**
 * Migration 0092 (decision 0041 D39): what was taken out of the book is read by nobody, a row
 * leaves it or goes back to what it was only in the step of a correction a second person approved,
 * and even there it takes nothing its history does not hold.
 */
/** People, walls and what only passes through: apps/api/src/take-back/catalog.ts asks none of them. */
const NOT_ASKED = [
  'core.app_user',
  'core.book_correction',
  'core.wall',
  'core.wall_member',
  'core.walled_record',
  'ops.comment_mention',
  'ops.feature_flag',
  'ops.first_view',
  'ops.idempotency_key',
  'ops.job',
  'ops.kept_view',
  'ops.outbox',
  'ops.schedule_person',
  'ops.schema_migration',
  'ops.systems_issue',
];

const term = (group: string): string =>
  `(select min(code) from core.taxonomy_term where code like '${group}.%')`;
/** One row for each table the fixture has none for, behind the wall where it can stand behind one. */
const WHAT_THE_FIXTURE_LEAVES_OUT = [
  `insert into core.fund_alias (sponsor_fund_id, alias) values ('${ids.sponsorFund}', 'Another Name')`,
  `insert into core.fund_holding (sponsor_fund_id, portfolio_company_id) values ('${ids.sponsorFund}', '${ids.company1}')`,
  `insert into core.match_guard (name_a, name_b, reason) values ('one', 'two', 'They are two.')`,
  `insert into doc.paper_pair (later_id, earlier_id, answer) values ('${ids.documentWalled}', '${ids.documentOpen}', 'beside')`,
  `insert into mon.credit_performance (investment_id, period_end) values ('${ids.investmentWalled}', '2026-06-30')`,
  `insert into mon.credit_terms (investment_id, facility_type, commitment_amount, base_rate, spread, maturity_date, effective_date)
     values ('${ids.investmentWalled}', ${term('facility_type')}, 1, ${term('base_rate')}, 0.05, '2030-01-01', '2026-01-01')`,
  `insert into mon.realization_outlook (investment_id, outlook) values ('${ids.investmentWalled}', ${term('realization_outlook')})`,
  `insert into mon.valuation_approval (valuation_id, approver_id, step, decision) values ('${ids.valuationWalledDraft}', '${ids.users.approver}', 'final', 'approve')`,
];

describe('what was taken out of the book (migration 0092)', () => {
  const ASKED = '39000000-0000-4000-8000-000000000001';
  const APPROVED = '39000000-0000-4000-8000-000000000002';
  const NEXT_FILE = '39000000-0000-4000-8000-000000000003';
  let handle: DbHandle;
  beforeAll(async () => {
    handle = await createTestDb();
    await loadFixture(handle);
    // Two files that were approved: one whose request waits, one whose request was approved and is
    // carried out in the cases below.
    await handle.exec(`
      insert into stg.intake_file (id, source, file_name, content_hash, received_by, row_count, status) values
        ('${NEXT_FILE}', 'book', 'sample-book.xlsx', 'fixture-hash-3901', '${ids.users.operations}', 1, 'promoted');
      insert into core.book_correction (id, intake_file_id, reason, shown, asked_by, asked_at) values
        ('${ASKED}', '${NEXT_FILE}', 'The file was a test.', 'digest-1', '${ids.users.operations}', now()),
        ('${APPROVED}', '${ids.intakeFile}', 'The wrong file.', 'digest-2', '${ids.users.operations}', now());
      update core.book_correction set state = 'Approved', decided_by = '${ids.users.approver}', decided_at = now() where id = '${APPROVED}';
    `);
  });
  afterAll(async () => {
    await handle.close();
  });

  const as = (name: ActorName) => {
    const actor = actors.find((a) => a.name === name);
    if (actor === undefined) throw new Error(`no actor ${name}`);
    return contextOf(actor);
  };
  /** The settings of the step a correction is carried out in. */
  const step = (correction: string): string =>
    `select set_config('app.correcting', 'on', true), set_config('app.correction', '${correction}', true)`;
  const run = (name: ActorName, statements: string[]) => async (tx: Tx) => {
    for (const statement of statements) await tx.execute(sql.raw(statement));
    throw new Rollback(name);
  };
  const allowed = async (name: ActorName, ...statements: string[]): Promise<void> => {
    await expect(
      withUserContext(handle.db, as(name), run(name, statements)),
    ).rejects.toBeInstanceOf(Rollback);
  };
  const refused = (name: ActorName, pattern: RegExp, ...statements: string[]): Promise<void> =>
    expectDbRejection(withUserContext(handle.db, as(name), run(name, statements)), pattern);
  /** Runs `statements` as the migration role, then counts what each actor reads, and undoes it. */
  const readAfter = async (
    statements: string[],
    counted: string,
    who: readonly ActorName[] = ACTOR_NAMES,
    settings = '',
  ): Promise<Record<string, number>> => {
    const read: Record<string, number> = {};
    await expect(
      handle.db.transaction(async (tx) => {
        for (const statement of statements) await tx.execute(sql.raw(statement));
        for (const name of who) {
          const ctx = as(name);
          await tx.execute(sql`savepoint reader`);
          await tx.execute(sql`set local role pb_app`);
          await tx.execute(
            sql`select set_config('app.user_id', ${ctx.userId}, true), set_config('app.roles', ${ctx.roles.join(',')}, true), set_config('app.client_ids', ${(ctx.clientIds ?? []).join(',')}, true)`,
          );
          if (settings !== '') await tx.execute(sql.raw(settings));
          const rows = await tx.execute<{ n: number }>(
            sql.raw(`select count(*)::int as n from ${counted}`),
          );
          read[name] = rows.rows[0]?.n ?? -1;
          await tx.execute(sql`rollback to savepoint reader`);
        }
        throw new Rollback('read');
      }),
    ).rejects.toBeInstanceOf(Rollback);
    return read;
  };
  /** Marks rows as the step of the approved correction does, from the migration role. */
  const takeOut = (table: string, where: string): string[] => [
    `select set_config('app.roles', 'service', true)`,
    step(APPROVED),
    `update ${table} set taken_out_by = '${APPROVED}' where ${where}`,
    `select set_config('app.roles', '', true), set_config('app.correcting', '', true), set_config('app.correction', '', true)`,
  ];

  describe('who takes a row out', () => {
    const mark = (correction: string): string =>
      `update core.sponsor set taken_out_by = '${correction}' where id = '${ids.sponsor}'`;

    it('the step of a correction that was approved, and nobody else', async () => {
      await allowed('service', step(APPROVED), mark(APPROVED));
      for (const name of ['deal_team', 'operations', 'service'] as const)
        await refused(name, /leaves the book only by a correction/, mark(APPROVED));
      // The settings alone give a person nothing.
      for (const name of ['deal_team', 'operations'] as const)
        await refused(name, /leaves the book only by a correction/, step(APPROVED), mark(APPROVED));
    });

    it('not one that only waits, and not one nobody asked for', async () => {
      await refused('service', /leaves the book only by a correction/, step(ASKED), mark(ASKED));
      await refused(
        'service',
        /leaves the book only by a correction/,
        step('39000000-0000-4000-8000-00000000000f'),
        mark(APPROVED),
      );
    });

    it('a row is never added as taken out', async () => {
      const added = `insert into core.sponsor (name, canonical_name, tier, taken_out_by) values ('New Sponsor', 'new sponsor', 'sponsor_tier.new', '${APPROVED}')`;
      await refused('operations', /leaves the book only by a correction/, added);
      await refused('service', /leaves the book only by a correction/, step(APPROVED), added);
    });

    it('from every table whose rows can be taken out: the application may set the mark in each', async () => {
      const { rows } = await handle.db.execute<{ marked: string; granted: boolean }>(sql`
        select n.nspname || '.' || c.relname as marked,
               has_column_privilege('pb_app', c.oid, 'taken_out_by', 'UPDATE') as granted
          from pg_attribute a
          join pg_class c on c.oid = a.attrelid and c.relkind in ('r', 'p')
          join pg_namespace n on n.oid = c.relnamespace
         where a.attname = 'taken_out_by' and not a.attisdropped
         order by 1`);
      expect(rows.length).toBeGreaterThan(30);
      expect(rows.filter(({ granted }) => !granted).map(({ marked }) => marked)).toEqual([]);
    });

    it('and a mark is not removed again outside such a step', async () => {
      await refused(
        'service',
        /leaves the book only by a correction/,
        step(APPROVED),
        mark(APPROVED),
        `select set_config('app.correction', '', true)`,
        `update core.sponsor set taken_out_by = null where id = '${ids.sponsor}'`,
      );
    });
  });

  describe('what such a step may write', () => {
    it('the values a row had before, and nothing else', async () => {
      await handle.exec(`update core.sponsor set tier = 'sponsor_tier.core' where id = '${ids.sponsor}';
        update core.sponsor set tier = 'sponsor_tier.new' where id = '${ids.sponsor}'`);
      await allowed(
        'service',
        step(APPROVED),
        `update core.sponsor set tier = 'sponsor_tier.core' where id = '${ids.sponsor}'`,
      );
      await refused(
        'service',
        /what it was before, and nothing else/,
        step(APPROVED),
        `update core.sponsor set name = 'Another Sponsor' where id = '${ids.sponsor}'`,
      );
      await refused(
        'service',
        /what it was before, and nothing else/,
        step(APPROVED),
        `update mon.valuation set fair_value = 1 where id = '${ids.valuationLocked}'`,
      );
    });

    it('each value from its own time, though the row never held the two together', async () => {
      const set = (to: string): string =>
        `update core.sponsor set ${to} where id = '${ids.sponsor}'`;
      await handle.exec(`${set(`tier = 'sponsor_tier.core', description = null`)};
        ${set(`tier = 'sponsor_tier.new'`)}; ${set(`description = 'Written later.'`)};
        ${set(`description = 'Written last.', tier = 'sponsor_tier.core'`)}`);
      const both = `tier = 'sponsor_tier.new', description = null`;
      const never = await handle.query<{ n: number }>(
        `select count(*)::int as n from core.sponsor_history where row_id = '${ids.sponsor}'
          and row_image ->> 'tier' = 'sponsor_tier.new' and row_image ->> 'description' = 'Written last.'`,
      );
      expect(never[0]?.n).toBe(0);
      await allowed('service', step(APPROVED), set(`tier = 'sponsor_tier.new'`));
      await allowed('service', step(APPROVED), set(both));
      await refused(
        'service',
        /what it was before, and nothing else/,
        step(APPROVED),
        set(`${both}, name = 'Another Sponsor'`),
      );
    });

    it.each([
      ['mon.position_statement', ids.statementOpen, ids.statementOpenReplaced],
      ['core.exchange_rate', ids.exchangeRateOpen, ids.exchangeRateReplaced],
    ])(
      'puts a row of %s that was replaced back in force, which nothing else may',
      async (table, inForce, replaced) => {
        const swap = [
          `update ${table} set taken_out_by = '${APPROVED}' where id = '${inForce}'`,
          `update ${table} set status = 'record_status.approved' where id = '${replaced}'`,
        ];
        const wasApproved = await handle.query<{ n: number }>(
          `select count(*)::int as n from ${table}_history where row_id = '${replaced}' and row_image ->> 'status' = 'record_status.approved'`,
        );
        // The fixture writes a replaced statement as superseded from the start: give it the history a
        // statement that was replaced has.
        if (wasApproved[0]?.n === 0)
          await handle.exec(
            `insert into ${table}_history (row_id, op, row_image) select id, 'INSERT', to_jsonb(s) || '{"status": "record_status.approved"}' from ${table} s where id = '${replaced}'`,
          );
        await allowed('service', step(APPROVED), ...swap);
        await refused('operations', /./, swap[1] ?? '');
        await refused('service', /./, swap[1] ?? '');
      },
    );

    it('takes no client’s record out for a person, who may have no right to it', async () => {
      const client = `update core.client set taken_out_by = '${APPROVED}' where id = '${ids.clientB}'`;
      await allowed('service', step(APPROVED), client);
      expect(
        await readAfter(takeOut('core.client', `id = '${ids.clientB}'`), 'core.client', [
          'operations',
          'investor_relations(A)',
        ]),
      ).toEqual({ operations: 2, 'investor_relations(A)': 1 });
    });
  });

  describe('who reads it', () => {
    it('nobody reads a row that was taken out, and the system actor only while it corrects', async () => {
      for (const [table, id] of [
        ['core.investment', ids.investment1],
        ['core.vehicle', ids.vehicle],
        ['core.sponsor', ids.sponsor],
        ['mon.valuation', ids.valuationLocked],
        ['mon.position_statement', ids.statementOpen],
        ['core.exchange_rate', ids.exchangeRateOpen],
        ['doc.document', ids.documentOpen],
        ['rel.contact', ids.contactOpen],
        ['deal.opportunity', ids.opportunityOpen],
      ] as const) {
        const out = takeOut(table, `id = '${id}'`);
        const row = `${table} where id = '${id}'`;
        const read = await readAfter(out, row);
        expect(
          Object.values(read).every((n) => n === 0),
          table,
        ).toBe(true);
        const correcting = await readAfter(out, row, ACTOR_NAMES, step(APPROVED));
        for (const name of ACTOR_NAMES)
          expect(correcting[name], `${table} ${name}`).toBe(name === 'service' ? 1 : 0);
      }
    });

    it('tells the audit trail what a record was called, as far as its reader could read it in the book', async () => {
      const asked = `select set_config('app.what_left', 'on', true)`;
      for (const [table, id] of [
        ['core.investment', ids.investment1],
        ['core.investment', ids.investmentWalled],
        ['core.vehicle', ids.vehicle],
        ['core.sponsor', ids.sponsor],
        ['core.sponsor', ids.sponsorWalled],
        ['core.client', ids.clientB],
        ['mon.valuation', ids.valuationLocked],
        ['rel.contact', ids.contactOpen],
        ['deal.opportunity', ids.opportunityOpen],
      ] as const) {
        const row = `${table} where id = '${id}'`;
        const inBook = await readAfter([], row);
        const out = takeOut(table, `id = '${id}'`);
        expect(await readAfter(out, row, ACTOR_NAMES, asked), table).toEqual(inBook);
        if (id === ids.investmentWalled)
          expect(inBook).toMatchObject({ deal_team: 0, auditor: 0, 'wall_member(deal_team)': 1 });
      }
      // What hangs on a record that left is read by whoever could read that record.
      const values = `mon.valuation where investment_id = '${ids.investment1}'`;
      const whole = [
        ...takeOut('mon.valuation', `investment_id = '${ids.investment1}'`),
        ...takeOut('core.investment', `id = '${ids.investment1}'`),
      ];
      expect(await readAfter(whole, values, ACTOR_NAMES, asked)).toEqual(
        await readAfter([], values),
      );
    });

    it('reads the histories, the audit trail and every client only in that step', async () => {
      for (const table of [
        'core.sponsor_history',
        'mon.valuation_history',
        'audit.event',
        'core.client',
        'core.lp_commitment',
      ]) {
        const settled = await readAfter([], table, ['service']);
        expect(settled.service, table).toBe(0);
        const correcting = await readAfter([], table, ['service'], step(APPROVED));
        const all = await handle.query<{ n: number }>(`select count(*)::int as n from ${table}`);
        expect(correcting.service, table).toBe(all[0]?.n);
        expect(correcting.service, table).toBeGreaterThan(0);
      }
      // A person who sets the same words reads what their own roles read.
      const viewer = await readAfter([], 'audit.event', ['viewer', 'deal_team'], step(APPROVED));
      expect(viewer).toEqual({ viewer: 0, deal_team: 0 });
    });

    it('reads every row of every table where records are kept in that step, and of their histories', async () => {
      // What rests on a record is looked for in all of them, and a row it did not read would be passed
      // over without a word. Most it reads by the rule the table has: no wall is before it, and what
      // hangs on a record is read by whoever reads the record. The others call
      // pb.read_while_correcting(): a new table that is named here has to call it too.
      const less: string[] = [];
      const empty: string[] = [];
      let asked = 0;
      await expect(
        handle.db.transaction(async (tx) => {
          for (const row of WHAT_THE_FIXTURE_LEAVES_OUT) await tx.execute(sql.raw(row));
          const tables = await tx.execute<{ table: string }>(sql`
            select n.nspname || '.' || c.relname as "table"
              from pg_class c join pg_namespace n on n.oid = c.relnamespace
             where c.relkind = 'r' and (n.nspname || '.' || c.relname = 'audit.event'
               or n.nspname in ('core', 'deal', 'doc', 'mon', 'ops', 'rel', 'rpt') and (
                 c.relname not like '%\\_history' or exists (
                   select 1 from pg_trigger t where t.tgname = 'put_back_only' and t.tgrelid =
                     to_regclass(n.nspname || '.' || regexp_replace(c.relname, '_history$', '')))))
             order by 1`);
          const kept = tables.rows.map((t) => t.table).filter((t) => !NOT_ASKED.includes(t));
          const count = async (table: string): Promise<number> => {
            const counted = await tx.execute<{ n: number }>(
              sql.raw(`select count(*)::int as n from ${table}`),
            );
            return counted.rows[0]?.n ?? -1;
          };
          const all = new Map<string, number>();
          for (const table of kept) all.set(table, await count(table));
          const { userId } = as('service');
          await tx.execute(sql`set local role pb_app`);
          await tx.execute(
            sql`select set_config('app.user_id', ${userId}, true), set_config('app.roles', 'service', true)`,
          );
          await tx.execute(sql.raw(step(APPROVED)));
          for (const table of kept) {
            if (all.get(table) === 0) empty.push(table);
            if ((await count(table)) !== all.get(table)) less.push(table);
          }
          asked = kept.length;
          throw new Rollback('read');
        }),
      ).rejects.toBeInstanceOf(Rollback);
      expect(less).toEqual([]);
      expect(empty).toEqual([]);
      expect(asked).toBeGreaterThan(90);
    });

    it('leaves a staged row on the page of its file when its position was taken out, behind the wall it had', async () => {
      const visible = `stg.intake_row where id = '${ids.intakeRowVisible}'`;
      const walled = `stg.intake_row where id = '${ids.intakeRowWalled}'`;
      const readers = [
        'operations',
        'deal_team',
        'approver',
        'auditor',
        'wall_member(deal_team)',
        'viewer',
      ] as const;
      const before = await readAfter([], visible, readers);
      expect(
        await readAfter(takeOut('core.investment', `id = '${ids.investment1}'`), visible, readers),
      ).toEqual(before);
      expect(before).toMatchObject({ operations: 1, viewer: 0 });
      expect(
        await readAfter(
          takeOut('core.investment', `id = '${ids.investmentWalled}'`),
          walled,
          readers,
        ),
      ).toEqual({
        operations: 0,
        deal_team: 0,
        approver: 0,
        auditor: 0,
        'wall_member(deal_team)': 1,
        viewer: 0,
      });
    });

    it('answers a preparer about the positions that are in the book', async () => {
      const ir = as('investor_relations(A)');
      const before = await positionAnswersAs(
        handle,
        ir,
        '2024-06-30',
        [ids.clientA],
        [0, 1, 2, 3, 4, 5],
      );
      const read = await handle.query<{ n: number }>(
        `select count(*)::int as n from core.investment i where i.entry_date <= '2024-06-30' and i.vehicle_id in (select vehicle_id from core.lp_commitment where client_id = '${ids.clientA}')`,
      );
      const held = read[0]?.n ?? 0;
      // With every walled position out of the book, the count a preparer reads is the count on record.
      await handle.exec('begin');
      try {
        for (const statement of takeOut(
          'core.investment',
          `id in (select entity_id from core.walled_record) or sponsor_id = '${ids.sponsorWalled}'`,
        ))
          await handle.exec(statement);
        const left = await handle.query<{ n: number }>(
          `select count(*)::int as n from core.investment i where i.taken_out_by is null and i.entry_date <= '2024-06-30' and i.vehicle_id in (select vehicle_id from core.lp_commitment where client_id = '${ids.clientA}')`,
        );
        const inBook = left[0]?.n ?? 0;
        expect(inBook).toBeLessThan(held);
        const answered = await handle.query<{ ok: boolean }>(
          `select set_config('app.user_id', '${ir.userId}', true), set_config('app.roles', 'investor_relations', true), set_config('app.client_ids', '${ids.clientA}', true), pb.client_position_counts('${ids.clientA}', '2024-06-30', ${inBook}) as ok`,
        );
        expect(answered[0]?.ok).toBe(true);
      } finally {
        await handle.exec('rollback');
      }
      expect(before).toHaveLength(1);
    });
  });

  it('frees the name, the number and the version of what was taken out, and only that', async () => {
    const again = [
      `insert into core.sponsor (name, canonical_name, tier) select name, canonical_name, tier from core.sponsor where id = '${ids.sponsor}'`,
      `insert into core.vehicle (name, vehicle_type) select name, vehicle_type from core.vehicle where id = '${ids.vehicle}'`,
      `insert into mon.valuation (investment_id, period_end, version, method, fair_value, state) select investment_id, period_end, version, method, fair_value, 'Draft' from mon.valuation where id = '${ids.valuationLocked}'`,
      `insert into core.exchange_rate (rate_date, currency, dollars, status) select rate_date, currency, 1.09, status from core.exchange_rate where id = '${ids.exchangeRateOpen}'`,
    ];
    const keys = [
      /sponsor_canonical_name_key/,
      /vehicle_name_key/,
      /valuation_investment_id_period_end_version_key/,
      /exchange_rate_one_approved/,
    ];
    const rows = [
      ['core.sponsor', ids.sponsor],
      ['core.vehicle', ids.vehicle],
      ['mon.valuation', ids.valuationLocked],
      ['core.exchange_rate', ids.exchangeRateOpen],
    ] as const;
    for (const [i, statement] of again.entries()) {
      await expectDbRejection(handle.exec(`begin; ${statement}; rollback;`), keys[i] ?? /never/);
      await handle.exec('rollback').catch(() => undefined);
      const [table, id] = rows[i] ?? ['', ''];
      await handle.exec('begin');
      for (const marking of takeOut(table, `id = '${id}'`)) await handle.exec(marking);
      await handle.exec(statement);
      await handle.exec('rollback');
    }
  });

  describe('core.book_correction', () => {
    const ask = (by: string, more = ''): string =>
      `insert into core.book_correction (intake_file_id, reason, shown, asked_by, asked_at${more === '' ? '' : ', state'}) values ('${ids.intakeFile}', 'Loaded twice.', 'digest', '${by}', now()${more})`;
    // The approved one is still open, so a second for the same file waits until it is done.
    const free = `update core.book_correction set state = 'Done', result = '{}' where id = '${APPROVED}'`;

    it('is asked for by the roles that decide on staged rows, in their own name', async () => {
      await handle.exec('begin');
      await handle.exec('rollback');
      for (const name of ACTOR_NAMES) {
        const own = ask(as(name).userId);
        const may = ['deal_team', 'operations', 'approver', 'wall_member(deal_team)'].includes(
          name,
        );
        const statements = [
          `select set_config('app.roles', 'service', true)`,
          free,
          `select set_config('app.roles', '${as(name).roles.join(',')}', true)`,
          own,
        ];
        if (may) await allowed(name, ...statements);
        else await refused(name, /row-level security/, ...statements);
      }
      await refused(
        'operations',
        /row-level security|starts as asked for/,
        ask(ids.users.dealTeam),
      );
      await refused(
        'operations',
        /row-level security|starts as asked for/,
        ask(ids.users.operations, `, 'Approved'`),
      );
    });

    it('is decided by an approver who did not ask, and withdrawn by whoever asked', async () => {
      const decide = (state: string, by: string, reason = 'null'): string =>
        `with moved as (update core.book_correction set state = '${state}', decided_by = '${by}', decided_at = now(), decision_reason = ${reason} where id = '${ASKED}' returning 1) select 1 / count(*) from moved`;
      await allowed('approver', decide('Approved', ids.users.approver));
      await allowed('approver', decide('Refused', ids.users.approver, "'It is the right file.'"));
      await refused('approver', /refused_for_a_reason/, decide('Refused', ids.users.approver));
      await refused('approver', /./, decide('Approved', ids.users.dealTeam));
      await refused('approver', /./, decide('Withdrawn', ids.users.approver));
      await refused('approver', /./, decide('Done', ids.users.approver));
      await allowed('operations', decide('Withdrawn', ids.users.operations));
      await refused('operations', /./, decide('Approved', ids.users.operations));
      for (const name of ['deal_team', 'viewer', 'auditor', 'platform_admin', 'service'] as const)
        await refused(name, /./, decide('Approved', as(name).userId));
      // An approver who asked does not decide on their own request.
      await handle.exec('begin');
      await handle.exec(
        `alter table core.book_correction disable trigger guard_correction; update core.book_correction set asked_by = '${ids.users.approver}' where id = '${ASKED}'`,
      );
      await expectDbRejection(
        handle.exec(
          `update core.book_correction set state = 'Approved', decided_by = '${ids.users.approver}', decided_at = now() where id = '${ASKED}'`,
        ),
        /second_person/,
      );
      await handle.exec('rollback');
    });

    it('keeps what was asked and decided, ends once, and is never deleted', async () => {
      await handle.exec('begin');
      for (const [statement, pattern] of [
        [
          `update core.book_correction set reason = 'Another reason.', state = 'Approved', decided_by = '${ids.users.approver}', decided_at = now() where id = '${ASKED}'`,
          /does not change/,
        ],
        [
          `update core.book_correction set decided_by = '${ids.users.dealTeam}', state = 'Done', result = '{}' where id = '${APPROVED}'`,
          /does not change/,
        ],
        [
          `update core.book_correction set state = 'Withdrawn' where id = '${APPROVED}'`,
          /does not become Withdrawn/,
        ],
        [`delete from core.book_correction where id = '${ASKED}'`, /immutable/],
      ] as const) {
        await handle.exec('savepoint one');
        await expectDbRejection(handle.exec(statement), pattern);
        await handle.exec('rollback to savepoint one');
      }
      await handle.exec('rollback');
    });

    it('is open once for a file', async () => {
      await refused('operations', /book_correction_one_open_idx/, ask(ids.users.operations));
    });
  });

  it('lets the same file come again once it was taken back or set aside, and not before', async () => {
    const again = `insert into stg.intake_file (source, file_name, content_hash, received_by) values ('book', 'sample-book.xlsx', 'fixture-hash-3901', '${ids.users.operations}')`;
    await refused('operations', /intake_file_source_content_hash_key/, again);
    await allowed(
      'operations',
      `update stg.intake_file set set_aside_at = now(), set_aside_by = '${ids.users.operations}' where id = '${NEXT_FILE}'`,
      again,
    );
    await allowed(
      'service',
      step(APPROVED),
      `update stg.intake_file set taken_out_by = '${APPROVED}' where id = '${NEXT_FILE}'`,
      again,
    );
    await refused(
      'operations',
      /leaves the book only by a correction/,
      `update stg.intake_file set taken_out_by = '${APPROVED}' where id = '${NEXT_FILE}'`,
    );
  });
});

/** Undoes a case that was let through. */
class Rollback extends Error {}
