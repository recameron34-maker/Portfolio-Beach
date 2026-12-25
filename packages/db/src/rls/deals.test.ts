import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { sql } from 'drizzle-orm';
import { createDb } from '../client.js';
import type { DbHandle } from '../client.js';
import { withUserContext } from '../context.js';
import type { Tx, UserContext } from '../context.js';
import { loadMigrations, migrate } from '../migrate.js';
import { createTestDb } from '../testing.js';
import { expectDbRejection } from '../test-utils.js';
import { actors, ids, loadFixture } from './fixture.js';
import type { ActorName } from './matrix.js';

/**
 * Migration 0108 (docs/18 sections 4 and 12, decision 0041 D33): what a deal carries with it from
 * its first word to the decision. Who reads and writes each table is in the matrix; here is what
 * the tables themselves hold to, what an outsider of a wall can learn, and that a book saved
 * before this opens with every deal where it was.
 */
describe('deals from the first word to the decision (migration 0108)', () => {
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
  const attempt = async (who: ActorName | 'owner', ...statements: string[]): Promise<void> => {
    const run = async (tx: Tx): Promise<void> => {
      for (const statement of statements) await tx.execute(sql.raw(statement));
      throw new Rollback();
    };
    await (who === 'owner'
      ? handle.db.transaction(run)
      : withUserContext(handle.db, contextOf(who), run));
  };
  const allowed = async (who: ActorName | 'owner', ...statements: string[]): Promise<void> => {
    await expect(attempt(who, ...statements)).rejects.toBeInstanceOf(Rollback);
  };
  const refused = (
    who: ActorName | 'owner',
    pattern: RegExp,
    ...statements: string[]
  ): Promise<void> => expectDbRejection(attempt(who, ...statements), pattern);
  const readAs = async (who: ActorName, query: string): Promise<string[]> =>
    withUserContext(handle.db, contextOf(who), async (tx) =>
      (await tx.execute<{ id: string }>(sql.raw(query))).rows.map((r) => r.id).sort(),
    );

  const deal = (columns: string, values: string): string =>
    `insert into deal.opportunity (name, company_name, sponsor_id, deal_type, received_date, ${columns}) values ('Project Sandbar', 'Sample Dune Works', '${ids.sponsor}', 'deal_type.co_invest_equity', '2019-03-01', ${values})`;

  describe('a deal brought in with its answer', () => {
    it('stands at Closed without a position only when it was taken, and at Passed without a reason only when it was passed on', async () => {
      await allowed(
        'owner',
        deal('stage, outcome, decided_on', "'Closed', 'deal_outcome.taken', '2019-05-02'"),
      );
      await allowed('owner', deal('stage, outcome', "'Passed', 'deal_outcome.passed'"));
      await refused('owner', /opportunity_closed_with_position/, deal('stage', "'Closed'"));
      await refused('owner', /opportunity_passed_with_reason/, deal('stage', "'Passed'"));
    });

    it('is at the stage its answer says, and a day or an amount without an answer is refused', async () => {
      await refused(
        'owner',
        /opportunity_outcome_is_its_stage/,
        deal('stage, outcome', "'Screening', 'deal_outcome.taken'"),
      );
      await refused(
        'owner',
        /opportunity_outcome_is_its_stage/,
        deal(
          'stage, pass_reason_code, outcome',
          "'Passed', 'pass_reason.timing', 'deal_outcome.taken'",
        ),
      );
      for (const [column, value] of [
        ['decided_on', "'2019-05-02'"],
        ['asked_amount', '1000000'],
        ['received_amount', '1000000'],
      ] as const)
        await refused('owner', /opportunity_decided_with_outcome/, deal(column, value));
    });

    it('takes a share between nothing and all, and no blank words', async () => {
      await allowed('owner', deal('offered_fee, offered_carry', '0.0175, 0.2'));
      await refused('owner', /check constraint/, deal('offered_carry', '1.2'));
      await refused('owner', /check constraint/, deal('next_step', "'  '"));
      await refused('owner', /check constraint/, deal('strategy', "'sector.software'"));
    });
  });

  describe('a vote', () => {
    const vote = (member: string, words = 'for'): string =>
      `insert into deal.ic_vote (opportunity_id, member_id, vote, comment) values ('${ids.opportunityOpen}', ${member}, '${words}', 'The price leaves room.')`;
    const atIc = `update deal.opportunity set stage = 'IC' where id = '${ids.opportunityOpen}'`;

    it('is cast in one own name, while the deal is before the committee', async () => {
      await allowed('approver', atIc, vote('pb.current_user_id()'));
      await refused('approver', /row-level security/, atIc, vote(`'${ids.users.dealTeam}'`));
      await refused('approver', /row-level security/, vote('pb.current_user_id()'));
    });

    it('is a row of its own: a member votes again and the first vote stays', async () => {
      await allowed(
        'approver',
        atIc,
        vote('pb.current_user_id()'),
        vote('pb.current_user_id()', 'against'),
      );
      await refused(
        'owner',
        /immutable/,
        `update deal.ic_vote set vote = 'against' where id = '${ids.voteOpen}'`,
      );
      await refused('owner', /immutable/, `delete from deal.ic_vote where id = '${ids.voteOpen}'`);
    });

    it('is not cast by a person outside the wall of the deal', async () => {
      await refused(
        'approver',
        /row-level security/,
        `insert into deal.ic_vote (opportunity_id, member_id, vote, comment) values ('${ids.opportunityWalled}', pb.current_user_id(), 'for', 'The price leaves room.')`,
      );
    });

    it('needs a quorum the committee can reach', async () => {
      const set = (members: string, quorum: number): string =>
        `insert into deal.committee (members, quorum, set_by) values (${members}, ${quorum}, '${ids.users.approver}')`;
      await allowed('owner', set("'{}'", 0));
      await allowed('owner', set(`array['${ids.users.approver}']::uuid[]`, 1));
      await refused('owner', /committee_quorum/, set(`array['${ids.users.approver}']::uuid[]`, 2));
      await refused('owner', /committee_quorum/, set(`array['${ids.users.approver}']::uuid[]`, 0));
    });
  });

  describe('a restricted name', () => {
    it('is read by who clears a conflict and by an auditor, and a match with it by them alone', async () => {
      const match = `select id from deal.conflict_match where conflict_check_id = '${ids.conflictCheckOpen}'`;
      expect(await readAs('deal_team', match)).toEqual([ids.conflictMatchOpenPosition]);
      expect(await readAs('approver', match)).toEqual(
        [ids.conflictMatchOpenPosition, ids.conflictMatchOpenRestricted].sort(),
      );
      // Inside the wall of the other deal, and still not told that a name is restricted.
      expect(await readAs('wall_member(deal_team)', match)).toEqual(
        [ids.conflictMatchOpenPosition, ids.conflictMatchOpenWalledDeal].sort(),
      );
    });

    it('is as hidden while it waits to be taken in as it is on the list', async () => {
      const id = 'b1000000-0000-4000-8000-0000000000f1';
      await handle.exec(
        `insert into stg.intake_row (id, intake_file_id, row_no, natural_key, target_entity, payload) select '${id}', f.id, 900, 'restricted_name: Trial Cedar Holdings', 'core.restricted_name', '{"kind": "restricted_name", "about": []}' from stg.intake_file f limit 1`,
      );
      const waiting = `select id from stg.intake_row where id = '${id}'`;
      for (const who of ['deal_team', 'operations', 'wall_member(deal_team)'] as const)
        expect(await readAs(who, waiting), who).toEqual([]);
      for (const who of ['approver', 'auditor', 'service'] as const)
        expect(await readAs(who, waiting), who).toEqual([id]);
      await handle.exec(`delete from stg.intake_row where id = '${id}'`);
    });

    it('ends after it starts', async () => {
      await refused(
        'owner',
        /restricted_name_days/,
        "insert into core.restricted_name (name, reason, starts_on, ends_on) values ('Trial Cedar Holdings', 'A member of the team sits on its board.', '2024-02-01', '2024-01-31')",
      );
    });
  });

  describe('a conflict check', () => {
    const check = (columns: string, values: string, of = "'Example Holdings', null"): string =>
      `insert into deal.conflict_check (opportunity_id, checked_by, company_name, sponsor_fund_id, ${columns}) values ('${ids.opportunityOpen}', '${ids.users.approver}', ${of}, ${values})`;

    it('says its conditions when it has them, and why when it does not clear', async () => {
      await allowed('owner', check('result', "'none'"));
      await allowed(
        'owner',
        check('result, conditions', "'cleared_with_conditions', 'No shared papers.'"),
      );
      await allowed(
        'owner',
        check('result, note', "'not_cleared', 'A client holds shares of the company directly.'"),
      );
      await refused(
        'owner',
        /conflict_check_conditions/,
        check('result', "'cleared_with_conditions'"),
      );
      await refused(
        'owner',
        /conflict_check_conditions/,
        check('result, conditions', "'none', 'No shared papers.'"),
      );
      await refused('owner', /conflict_check_reason/, check('result', "'not_cleared'"));
    });

    it('is of a company or of a fund, never of both and never of nothing', async () => {
      const fund = `(select id from core.sponsor_fund limit 1)`;
      await allowed('owner', check('result', "'none'", `null, ${fund}`));
      for (const of of ['null, null', `'Example Holdings', ${fund}`])
        await refused('owner', /conflict_check_of/, check('result', "'none'", of));
    });

    it('names no record its writer cannot read', async () => {
      await refused(
        'approver',
        /row-level security/,
        `insert into deal.conflict_match (conflict_check_id, entity, entity_id) values ('${ids.conflictCheckOpen}', 'investment', '${ids.investmentWalled}')`,
      );
    });
  });

  describe('a background check', () => {
    const recorded = (reviewer: string): string =>
      `update deal.background_check set state = 'Recorded', made_by = 'Sample Checks Ltd', made_on = '2024-10-01', outcome = 'clear', reviewed_by = '${reviewer}' where id = '${ids.backgroundCheckOpen}'`;

    it('is recorded whole, and by somebody other than who asked for it', async () => {
      await allowed('owner', recorded(ids.users.approver));
      await refused('owner', /background_check_second_person/, recorded(ids.users.dealTeam));
      await refused(
        'owner',
        /background_check_recorded/,
        `update deal.background_check set state = 'Recorded', outcome = 'clear', reviewed_by = '${ids.users.approver}' where id = '${ids.backgroundCheckOpen}'`,
      );
    });

    it('is asked for once at a time for a deal and a person', async () => {
      await refused(
        'owner',
        /background_check_one_open/,
        `insert into deal.background_check (opportunity_id, subject_kind, contact_id, requested_by) values ('${ids.opportunityOpen}', 'contact', '${ids.contactOpen}', '${ids.users.approver}')`,
      );
    });

    it('on a company says which one, as the deal named it, and each name is asked for once', async () => {
      const ask = (columns: string, values: string): string =>
        `insert into deal.background_check (opportunity_id, requested_by, ${columns}) values ('${ids.opportunityOpen}', '${ids.users.dealTeam}', ${values})`;
      const company = (name: string): string =>
        ask('subject_kind, company_name', `'company', '${name}'`);
      await refused('owner', /background_check_company/, ask('subject_kind', "'company'"));
      await refused(
        'owner',
        /background_check_company/,
        ask('subject_kind, company_name', "'sponsor', 'Trial Alder Holdings'"),
      );
      await allowed('owner', company('Trial Alder Holdings'), company('Trial Birch Holdings'));
      await refused(
        'owner',
        /background_check_one_open/,
        company('Trial Alder Holdings'),
        company('Trial Alder Holdings'),
      );
    });

    it('has no place for what was found and none for a file (decision 0040 D6)', async () => {
      const columns = await handle.query<{ column_name: string }>(
        "select column_name from information_schema.columns where table_schema = 'deal' and table_name = 'background_check' order by 1",
      );
      expect(columns.map((c) => c.column_name)).toEqual([
        'company_name',
        'contact_id',
        'created_at',
        'created_by',
        'id',
        'made_by',
        'made_on',
        'opportunity_id',
        'outcome',
        'requested_by',
        'reviewed_by',
        'row_version',
        'state',
        'subject_kind',
        'updated_at',
        'updated_by',
      ]);
    });
  });

  describe('a split', () => {
    const answered = (by: string, state = 'Approved'): string =>
      `update deal.split set state = '${state}', decided_by = '${by}', decided_at = now(), decision_note = 'As agreed.' where id = '${ids.splitOpen}'`;

    it('is approved by somebody other than who prepared it, and then kept as it is', async () => {
      await allowed('owner', answered(ids.users.approver));
      await refused('owner', /split_second_person/, answered(ids.users.dealTeam));
      await refused(
        'owner',
        /kept as it is/,
        answered(ids.users.approver),
        answered(ids.users.operations2, 'Returned'),
      );
      await refused(
        'owner',
        /kept as it is/,
        `update deal.split set amount = 9000000 where id = '${ids.splitOpen}'`,
      );
    });

    it('is taken back by who sent it, and by nobody else of the desk', async () => {
      const back = `update deal.split set state = 'Withdrawn', decided_by = pb.current_user_id(), decided_at = now() where id = '${ids.splitOpen}'`;
      await allowed('deal_team', back);
      await refused('operations', /row-level security/, back);
    });

    it('says why when it is not what the policy gives', async () => {
      await refused(
        'owner',
        /split_reason/,
        `insert into deal.split (opportunity_id, version, amount, basis, follows_policy, state, prepared_by) values ('${ids.opportunityWalled}', 2, 1, 'asked', false, 'Sent', '${ids.users.wallMember}')`,
      );
    });
  });

  it('keeps every sent paper as it was sent', async () => {
    await refused(
      'owner',
      /immutable/,
      `update deal.paper set sha256 = repeat('0', 64) where id = '${ids.paperOpen}'`,
    );
    await refused('owner', /immutable/, `delete from deal.paper where id = '${ids.paperOpen}'`);
  });

  it('closes a paper to whoever may not read something it names, also when the wall goes up later', async () => {
    const wall = 'b1000000-0000-4000-8000-0000000000f2';
    const one = `select id from deal.paper where id = '${ids.paperOpen}'`;
    expect(await readAs('deal_team', one)).toEqual([ids.paperOpen]);
    await handle.exec(`
      insert into core.wall (id, name) values ('${wall}', 'Project Sandspit');
      insert into core.wall_member (wall_id, user_id) values ('${wall}', '${ids.users.approver}');
      insert into core.walled_record (wall_id, entity, entity_id) values ('${wall}', 'investment', '${ids.investment1}');
    `);
    // The deal itself is open to them all, and only who may read the position reads its paper.
    expect(
      await readAs(
        'deal_team',
        `select id from deal.opportunity where id = '${ids.opportunityOpen}'`,
      ),
    ).toEqual([ids.opportunityOpen]);
    expect(await readAs('deal_team', one)).toEqual([]);
    expect(await readAs('auditor', one)).toEqual([]);
    expect(await readAs('approver', one)).toEqual([ids.paperOpen]);
    await handle.exec(`delete from core.walled_record where wall_id = '${wall}'`);
    expect(await readAs('deal_team', one)).toEqual([ids.paperOpen]);
  });

  it('opens a paper by the walls of a manager it names when no row of that manager is shown, as after two entries were joined', async () => {
    const wall = 'b1000000-0000-4000-8000-0000000000f6';
    const twin = 'b1000000-0000-4000-8000-0000000000f7';
    const paper = 'b1000000-0000-4000-8000-0000000000f8';
    const one = `select id from deal.paper where id = '${paper}'`;
    await handle.exec(`
      insert into core.sponsor (id, name, canonical_name, tier) values
        ('${twin}', 'Harborlight Capital Partners', 'harborlight capital partners', 'sponsor_tier.core');
      insert into deal.paper (id, opportunity_id, kind, version, file_name, media_type, bytes, byte_size, sha256, content, names, sent_by)
        select '${paper}', opportunity_id, kind, 2, file_name, media_type, bytes, byte_size, sha256, content,
          '[{"entity": "sponsor", "id": "${twin}"}]', sent_by from deal.paper where id = '${ids.paperOpen}';
      insert into core.wall (id, name) values ('${wall}', 'Project Tombolo');
      insert into core.wall_member (wall_id, user_id) values ('${wall}', '${ids.users.approver}');
    `);
    // The entry that is joined to another one keeps its row, and no reader is shown it any more.
    await handle.exec(
      `create policy joined on core.sponsor as restrictive for select to pb_app using (id <> '${twin}')`,
    );
    expect(await readAs('deal_team', `select id from core.sponsor where id = '${twin}'`)).toEqual(
      [],
    );
    expect(await readAs('deal_team', one)).toEqual([paper]);
    await handle.exec(
      `insert into core.walled_record (wall_id, entity, entity_id) values ('${wall}', 'sponsor', '${twin}')`,
    );
    expect(await readAs('deal_team', one)).toEqual([]);
    expect(await readAs('approver', one)).toEqual([paper]);
    await handle.exec(`
      delete from core.walled_record where wall_id = '${wall}';
      drop policy joined on core.sponsor;
    `);
  });

  it('closes what names a record of a manager to whoever may not read the manager', async () => {
    const wall = 'b1000000-0000-4000-8000-0000000000f3';
    const holding = 'b1000000-0000-4000-8000-0000000000f4';
    const heldMatch = 'b1000000-0000-4000-8000-0000000000f5';
    await handle.exec(`
      insert into core.fund_holding (id, sponsor_fund_id, portfolio_company_id)
        select '${holding}', f.id, c.id from core.sponsor_fund f, core.portfolio_company c
        where f.sponsor_id = '${ids.sponsor}' and not exists (
          select 1 from core.fund_holding h where h.sponsor_fund_id = f.id and h.portfolio_company_id = c.id) limit 1;
      insert into deal.conflict_match (id, conflict_check_id, entity, entity_id) values
        ('${heldMatch}', '${ids.conflictCheckOpen}', 'fund_holding', '${holding}');
      insert into core.wall (id, name) values ('${wall}', 'Project Shoal');
      insert into core.wall_member (wall_id, user_id) values ('${wall}', '${ids.users.approver}');
    `);
    const matches = `select id from deal.conflict_match where conflict_check_id = '${ids.conflictCheckOpen}'`;
    expect(await readAs('deal_team', matches)).toEqual(
      [ids.conflictMatchOpenPosition, heldMatch].sort(),
    );
    await handle.exec(
      `insert into core.walled_record (wall_id, entity, entity_id) values ('${wall}', 'sponsor', '${ids.sponsor}')`,
    );
    // The position and the holding have no wall of their own; both say whose they are.
    expect(await readAs('deal_team', matches)).toEqual([]);
    expect(await readAs('auditor', matches)).toEqual([ids.conflictMatchOpenRestricted]);
    expect(await readAs('approver', matches)).toEqual(
      [ids.conflictMatchOpenPosition, ids.conflictMatchOpenRestricted, heldMatch].sort(),
    );
    await handle.exec(`delete from core.walled_record where wall_id = '${wall}'`);
  });

  it('looks up what a match, a paper and a history name by its key, so that reading them all does not read every record for each', async () => {
    for (const table of ['conflict_match', 'paper', 'paper_part_history']) {
      const plan = await withUserContext(handle.db, contextOf('auditor'), async (tx) => {
        // A small table is always read whole. Told not to, a rule that cannot use the key still would.
        await tx.execute(sql`set local enable_seqscan = off`);
        const read = await tx.execute<{ 'QUERY PLAN': string }>(
          sql.raw(`explain select * from deal.${table}`),
        );
        return read.rows.map((line) => line['QUERY PLAN'].trim());
      });
      expect(plan.length, table).toBeGreaterThan(3);
      expect(
        plan.filter((line) => /^Filter: .*\(id = /.test(line)),
        table,
      ).toEqual([]);
    }
  });
});

describe('a book saved before migration 0108', () => {
  it('opens with every deal where it was, at every stage, and the deals still move', async () => {
    const handle = await createDb({ kind: 'pglite' });
    const all = loadMigrations();
    await migrate(
      handle,
      all.filter((m) => m.id < '0108'),
    );
    const u = '10000000-0000-4000-8000-000000000002';
    const deals = [
      ['Sourced', 'null'],
      ['Diligence', 'null'],
      ['IC', 'null'],
      ['Closing', 'null'],
      ['Passed', "'pass_reason.valuation'"],
    ] as const;
    await handle.exec(`
      insert into core.app_user (id, external_id, display_name, email) values ('${u}', 'seat-1', 'Sample Person', 'seat-1@seat.invalid');
      insert into core.sponsor (id, name, canonical_name, tier) values ('20000000-0000-4000-8000-000000000001', 'Example Growth Partners', 'example growth partners', 'sponsor_tier.new');
      ${deals
        .map(
          ([stage, reason]) =>
            `insert into deal.opportunity (name, company_name, sponsor_id, deal_type, received_date, stage, owner_id, pass_reason_code) values ('Project ${stage}', 'Sample ${stage} Works', '20000000-0000-4000-8000-000000000001', 'deal_type.co_invest_equity', '2024-03-01', '${stage}', '${u}', ${reason});`,
        )
        .join('\n')}
    `);
    const stages = 'select name, stage from deal.opportunity order by name';
    const before = await handle.query(stages);
    expect(await migrate(handle, all)).toMatchObject({ applied: ['0108'] });
    expect(await handle.query(stages)).toEqual(before);
    // The deals of that book hold no check, no vote and no split, and one still moves.
    await handle.exec("update deal.opportunity set stage = 'IC' where name = 'Project Diligence'");
    const [committees] = await handle.query<{ n: number }>(
      'select count(*)::int as n from deal.committee',
    );
    expect(committees?.n).toBe(0);
    await handle.close();
  });

  it('says of a deal that was brought in as passed that it was, and leaves out what nobody said', async () => {
    const handle = await createDb({ kind: 'pglite' });
    const all = loadMigrations();
    await migrate(
      handle,
      all.filter((m) => m.id < '0108'),
    );
    const u = '10000000-0000-4000-8000-000000000002';
    const s = '20000000-0000-4000-8000-000000000001';
    // Each with its steps: the stage it came from, or null where it was brought in, and where to.
    const deals = [
      ['Alder', 'Passed before it was recorded here', [[null, 'Passed']]],
      ['Birch', 'Outside our size', [[null, 'Passed']]],
      ['Cedar', 'Too dear', [['Screening', 'Passed']]],
      [
        'Dune',
        'The seller withdrew',
        [
          [null, 'IC'],
          ['IC', 'Passed'],
        ],
      ],
    ] as const;
    await handle.exec(`
      insert into core.app_user (id, external_id, display_name, email) values ('${u}', 'seat-1', 'Sample Person', 'seat-1@seat.invalid');
      insert into core.sponsor (id, name, canonical_name, tier) values ('${s}', 'Example Growth Partners', 'example growth partners', 'sponsor_tier.new');
      ${deals
        .map(
          ([name, note, steps]) => `
            insert into deal.opportunity (name, company_name, sponsor_id, deal_type, received_date, stage, owner_id, pass_reason_code, pass_note)
              values ('${name}', '${name} Works', '${s}', 'deal_type.co_invest_equity', '2024-03-01', 'Passed', '${u}', 'pass_reason.other', '${note}');
            ${steps
              .map(
                ([from, to]) =>
                  `insert into deal.opportunity_stage_history (opportunity_id, from_stage, to_stage, command, reason, changed_by)
                     select id, ${from === null ? 'null' : `'${from}'`}, '${to}', '${from === null ? 'enter' : 'pass'}', '${note}', '${u}' from deal.opportunity where name = '${name}';`,
              )
              .join('\n')}`,
        )
        .join('\n')}
    `);
    await migrate(handle, all);
    const now = await handle.query(
      'select name, outcome, decided_on, pass_reason_code as code, pass_note as note from deal.opportunity order by name',
    );
    const none = { outcome: null, decided_on: null };
    const passed = { outcome: 'deal_outcome.passed', decided_on: null };
    expect(now).toEqual([
      { name: 'Alder', ...passed, code: null, note: null },
      { name: 'Birch', ...passed, code: 'pass_reason.other', note: 'Outside our size' },
      { name: 'Cedar', ...none, code: 'pass_reason.other', note: 'Too dear' },
      { name: 'Dune', ...none, code: 'pass_reason.other', note: 'The seller withdrew' },
    ]);
    await handle.close();
  });
});

class Rollback extends Error {
  constructor() {
    super('rollback');
  }
}
