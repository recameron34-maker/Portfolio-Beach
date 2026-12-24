import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { sql } from 'drizzle-orm';
import { createTestDb } from '../testing.js';
import type { DbHandle } from '../client.js';
import { withUserContext } from '../context.js';
import { actors, contextOf, countAs, ids, loadFixture, positionAnswersAs } from './fixture.js';
import {
  ACTOR_NAMES,
  POSITION_ANSWERS,
  POSITION_COUNT_CLIENTS,
  POSITION_READS,
  READ_MATRIX,
} from './matrix.js';
import type { ActorName } from './matrix.js';

/**
 * pb.can_see_walled is SECURITY DEFINER: it reads core.walled_record and core.wall_member as the
 * role that owns it, the migration role. The test harness runs migrations as a superuser, which
 * bypasses row-level security, so the matrix alone cannot tell whether walls hold for the owner a
 * deployment has (an administrator that is neither SUPERUSER nor BYPASSRLS). This file makes such a
 * role the owner of the wall tables and of the function, then reruns the whole read matrix
 * (migration 0009, SEC-5.3). pb.sees_all_walled reads the wall tables the same way: a read rule asks
 * it once before it asks about a record by itself (migration 0068). pb.client_position_counts reads
 * core.investment and core.lp_commitment the same way (migrations 0035, 0044 and 0056): the same role
 * owns them and the function, and its answer must still take in the walled positions. pb.company_open
 * reads core.investment and deal.opportunity the same way, and pb.book_since core.investment and
 * core.commitment (migration 0096). pb.taken_out reads the positions and the deals: a staged row
 * asks it whether what it is about was taken out of the book (migration 0092).
 * pb.behind_the_wall_of_its_join, which pb.can_see_walled asks about a sponsor, reads the joins of
 * core.book_correction: one that was joined with another stands behind the walls of the one that
 * stays (migration 0095). pb.closed_sponsor_visible reads them for an issued weekly report, which
 * names the one that closed.
 */
describe('walls with a definer owner that is neither superuser nor bypassrls', () => {
  let handle: DbHandle;
  beforeAll(async () => {
    handle = await createTestDb();
    await loadFixture(handle);
    await handle.exec(`
      create role pb_migrator nosuperuser nobypassrls nologin;
      grant usage, create on schema core to pb_migrator;
      grant usage, create on schema pb to pb_migrator;
      alter table core.walled_record owner to pb_migrator;
      alter table core.wall_member owner to pb_migrator;
      alter table core.book_correction owner to pb_migrator;
      alter function pb.can_see_walled(text, uuid) owner to pb_migrator;
      alter function pb.behind_the_wall_of_its_join(uuid) owner to pb_migrator;
      alter function pb.closed_sponsor_visible(text) owner to pb_migrator;
      alter function pb.sees_all_walled(text) owner to pb_migrator;
      alter function pb.user_inside_wall(text, uuid, uuid) owner to pb_migrator;
      alter table core.investment owner to pb_migrator;
      alter table core.lp_commitment owner to pb_migrator;
      alter function pb.client_position_counts(uuid, date, integer) owner to pb_migrator;
      grant usage, create on schema deal to pb_migrator;
      alter table deal.opportunity owner to pb_migrator;
      alter function pb.company_open(uuid, uuid) owner to pb_migrator;
      alter table core.commitment owner to pb_migrator;
      alter function pb.book_since(text) owner to pb_migrator;
      alter function pb.taken_out(text, uuid) owner to pb_migrator;
    `);
  });
  afterAll(async () => {
    await handle.close();
  });

  const actorByName = (name: ActorName) => {
    const a = actors.find((x) => x.name === name);
    if (!a) throw new Error(`no actor ${name}`);
    return a;
  };

  it('keeps each function a definer with its pinned search_path and the new owner', async () => {
    const rows = await handle.query<{
      name: string;
      owner: string;
      secdef: boolean;
      config: string[] | null;
    }>(
      `select p.proname as name, pg_get_userbyid(p.proowner) as owner, p.prosecdef as secdef, p.proconfig as config
       from pg_proc p join pg_namespace n on n.oid = p.pronamespace
       where n.nspname = 'pb' and p.proname in ('can_see_walled', 'behind_the_wall_of_its_join', 'closed_sponsor_visible', 'sees_all_walled', 'user_inside_wall', 'client_position_counts', 'company_open', 'book_since', 'taken_out')
       order by 1`,
    );
    const definer = {
      owner: 'pb_migrator',
      secdef: true,
      config: ['search_path=pg_catalog, public'],
    };
    expect(rows).toEqual([
      { name: 'behind_the_wall_of_its_join', ...definer },
      { name: 'book_since', ...definer },
      { name: 'can_see_walled', ...definer },
      { name: 'client_position_counts', ...definer },
      { name: 'closed_sponsor_visible', ...definer },
      { name: 'company_open', ...definer },
      { name: 'sees_all_walled', ...definer },
      { name: 'taken_out', ...definer },
      { name: 'user_inside_wall', ...definer },
    ]);
  });

  it('binds the application role to the tables a definer reads through enable, not force', async () => {
    const rows = await handle.query<{ table: string; enabled: boolean; forced: boolean }>(
      `select c.relname as "table", c.relrowsecurity as enabled, c.relforcerowsecurity as forced
       from pg_class c join pg_namespace n on n.oid = c.relnamespace
       where (n.nspname = 'core'
           and c.relname in ('wall', 'wall_member', 'walled_record', 'investment', 'lp_commitment', 'commitment', 'book_correction'))
         or (n.nspname = 'deal' and c.relname = 'opportunity')
       order by 1`,
    );
    expect(rows).toEqual([
      { table: 'book_correction', enabled: true, forced: false },
      { table: 'commitment', enabled: true, forced: false },
      { table: 'investment', enabled: true, forced: false },
      { table: 'lp_commitment', enabled: true, forced: false },
      { table: 'opportunity', enabled: true, forced: false },
      { table: 'wall', enabled: true, forced: true },
      { table: 'wall_member', enabled: true, forced: false },
      { table: 'walled_record', enabled: true, forced: false },
    ]);
  });

  describe('the read matrix holds for every actor and table', () => {
    for (const [table, expected] of Object.entries(READ_MATRIX)) {
      for (const actor of ACTOR_NAMES) {
        it(`${actor} sees ${expected[actor]} row(s) of ${table}`, async () => {
          expect(await countAs(handle, actorByName(actor), table)).toBe(expected[actor]);
        });
      }
    }
  });

  describe("the answer about a client's positions still takes in every position (migrations 0035, 0044 and 0056)", () => {
    for (const name of ACTOR_NAMES) {
      for (const [onDate, expected] of Object.entries(POSITION_ANSWERS[name])) {
        it(`${name} is answered ${expected.map((row) => `[${row.map(String).join(' ')}]`).join(', ')} on ${onDate}`, async () => {
          expect(
            await positionAnswersAs(
              handle,
              contextOf(actorByName(name)),
              onDate,
              POSITION_COUNT_CLIENTS,
              POSITION_READS,
            ),
          ).toEqual(expected);
        });
      }
    }

    it('keeps the grant: the role every request runs as executes it, and nobody else was granted it', async () => {
      const rows = await handle.query<{ public_grants: number; app: boolean }>(
        `select (select count(*)::int from aclexplode(p.proacl) a where a.grantee = 0) as public_grants,
                has_function_privilege('pb_app', p.oid, 'execute') as app
         from pg_proc p where p.oid = 'pb.client_position_counts(uuid, date, integer)'::regprocedure`,
      );
      expect(rows).toEqual([{ public_grants: 0, app: true }]);
    });
  });

  it('says that a position or a deal was taken out, and of no other', async () => {
    const asked = `pb.taken_out('investment', '${ids.investment1}') as position, pb.taken_out('investment', '${ids.investmentWalled}') as other, pb.taken_out('opportunity', '${ids.opportunityOpen}') as deal`;
    const ask = async () =>
      withUserContext(
        handle.db,
        contextOf(actorByName('deal_team')),
        async (tx) => (await tx.execute(sql.raw(`select ${asked}`))).rows[0],
      );
    expect(await ask()).toEqual({ position: false, other: false, deal: false });
    await handle.exec(`
      insert into core.book_correction (id, intake_file_id, reason, shown, asked_by, asked_at) values
        ('39000000-0000-4000-8000-000000000001', '${ids.intakeFile}', 'The wrong file.', 'digest', '${ids.users.operations}', now());
      alter table core.investment disable trigger user;
      alter table deal.opportunity disable trigger user;
      update core.investment set taken_out_by = '39000000-0000-4000-8000-000000000001' where id = '${ids.investment1}';
      update deal.opportunity set taken_out_by = '39000000-0000-4000-8000-000000000001' where id = '${ids.opportunityOpen}';`);
    expect(await ask()).toEqual({ position: true, other: false, deal: true });
    await handle.exec(`
      update core.investment set taken_out_by = null where id = '${ids.investment1}';
      update deal.opportunity set taken_out_by = null where id = '${ids.opportunityOpen}';
      alter table core.investment enable trigger user;
      alter table deal.opportunity enable trigger user;`);
  });

  it('answers the wall question itself for a non-member, a member and the system actor', async () => {
    const asks = async (name: ActorName) => {
      const a = actorByName(name);
      return withUserContext(
        handle.db,
        { userId: a.userId, roles: a.roles, ...(a.clientIds ? { clientIds: a.clientIds } : {}) },
        async (tx) => {
          const r = await tx.execute<{ open: boolean; walled: boolean }>(
            sql`select pb.can_see_walled('investment', ${ids.investment1}::uuid) as open, pb.can_see_walled('investment', ${ids.investmentWalled}::uuid) as walled`,
          );
          return r.rows[0];
        },
      );
    };
    expect(await asks('deal_team')).toEqual({ open: true, walled: false });
    expect(await asks('wall_member(deal_team)')).toEqual({ open: true, walled: true });
    expect(await asks('service')).toEqual({ open: true, walled: true });
  });

  it('answers for a sponsor that was joined with another one as for the one that stays (migration 0095)', async () => {
    const twin = '95000000-0000-4000-8000-000000000001';
    const join = '95000000-0000-4000-8000-000000000011';
    /** Whether they may read about it, and a weekly report that was issued with it by its id. */
    const asks = async (name: ActorName): Promise<{ open: boolean; report: boolean } | undefined> =>
      withUserContext(
        handle.db,
        contextOf(actorByName(name)),
        async (tx) =>
          (
            await tx.execute<{ open: boolean; report: boolean }>(
              sql`select pb.can_see_walled('sponsor', ${twin}::uuid) as open,
                pb.content_sponsors_visible(${JSON.stringify({ contentVersion: 2, sponsors: [twin] })}::jsonb) as report`,
            )
          ).rows[0],
      );
    const [read, shut] = [
      { open: true, report: true },
      { open: false, report: false },
    ];
    await handle.exec(`
      insert into core.sponsor (id, name, canonical_name, tier)
        values ('${twin}', 'Sample Twin Capital', 'sampletwincapital', 'sponsor_tier.core');
      insert into core.book_correction (id, kind, record_kind, stays_id, leaves_id, reason, shown, asked_by, asked_at)
        values ('${join}', 'join', 'sponsor', '${ids.sponsorWalled}', '${twin}', 'One and the same.', 'digest', '${ids.users.operations}', now());`);
    // Asked for, and not yet carried out: they are two, and only the one is behind the wall.
    expect(await asks('deal_team')).toEqual(read);
    await handle.exec(`
      update core.book_correction set state = 'Approved', decided_by = '${ids.users.approver}', decided_at = now() where id = '${join}';
      select set_config('app.user_id', '${ids.users.operations}', false), set_config('app.roles', 'service', false),
        set_config('app.correction', '${join}', false);
      update core.sponsor set taken_out_by = '${join}' where id = '${twin}';
      reset app.user_id; reset app.roles; reset app.correction;
      update core.book_correction set state = 'Done', result = '{}', moved = '{}' where id = '${join}';`);
    // No rule shows the one that closed, and the report is kept as it was issued.
    expect(await asks('deal_team')).toEqual(shut);
    expect(await asks('wall_member(deal_team)')).toEqual(read);
    expect(await asks('service')).toEqual(read);
  });

  it('answers for a whole kind of record at once: yes when no wall of it keeps anything from them (migration 0068)', async () => {
    /** Whether every walled investment and every walled sponsor is open to them, once the walls were changed. */
    const asks = async (name: ActorName, change = '') => {
      await handle.exec(`begin; ${change}`);
      try {
        const a = actorByName(name);
        const [row] = await handle.query<{ investments: boolean; sponsors: boolean }>(
          `select pb.sees_all_walled('investment') as investments, pb.sees_all_walled('sponsor') as sponsors
             from (select set_config('app.user_id', '${a.userId ?? ''}', true), set_config('app.roles', '${a.roles.join(',')}', true)) as them`,
        );
        return row;
      } finally {
        await handle.exec('rollback');
      }
    };
    // The walled investment of the fixture is behind two walls, and nobody is inside the second:
    // it is open from inside either, as pb.can_see_walled has it.
    expect(await asks('deal_team')).toEqual({ investments: false, sponsors: false });
    expect(await asks('wall_member(deal_team)')).toEqual({ investments: true, sponsors: true });
    expect(await asks('service')).toEqual({ investments: true, sponsors: true });
    // Inside one wall and outside another: not every investment is open, and every sponsor still is.
    const another = `insert into core.walled_record (wall_id, entity, entity_id)
      values ('${ids.wallOther}', 'investment', '${ids.investment1}');`;
    expect(await asks('wall_member(deal_team)', another)).toEqual({
      investments: false,
      sponsors: true,
    });
    const none = 'delete from core.walled_record;';
    expect(await asks('deal_team', none)).toEqual({ investments: true, sponsors: true });
  });

  it('keeps the grant of what is asked of a whole kind: the role every request runs as, and nobody else', async () => {
    const rows = await handle.query<{ asks: string; public_grants: number; app: boolean }>(
      `select p.proname as asks, (select count(*)::int from aclexplode(p.proacl) a where a.grantee = 0) as public_grants,
              has_function_privilege('pb_app', p.oid, 'execute') as app
         from pg_proc p where p.oid in ('pb.sees_all_walled(text)'::regprocedure, 'pb.behind_the_wall_of_its_join(uuid)'::regprocedure,
          'pb.closed_sponsor_visible(text)'::regprocedure)
        order by 1`,
    );
    expect(rows).toEqual([
      // Asked by pb.can_see_walled alone, as its owner.
      { asks: 'behind_the_wall_of_its_join', public_grants: 0, app: false },
      { asks: 'closed_sponsor_visible', public_grants: 0, app: true },
      { asks: 'sees_all_walled', public_grants: 0, app: true },
    ]);
  });

  it('answers the wall question about a named person only to someone who can see the record (migration 0014)', async () => {
    const asks = async (name: ActorName, person: string) => {
      const a = actorByName(name);
      return withUserContext(
        handle.db,
        { userId: a.userId, roles: a.roles, ...(a.clientIds ? { clientIds: a.clientIds } : {}) },
        async (tx) => {
          const r = await tx.execute<{ open: boolean; walled: boolean }>(
            sql`select pb.user_inside_wall('investment', ${ids.investment1}::uuid, ${person}::uuid) as open, pb.user_inside_wall('investment', ${ids.investmentWalled}::uuid, ${person}::uuid) as walled`,
          );
          return r.rows[0];
        },
      );
    };
    const member = ids.users.wallMember;
    const outsider = ids.users.operations;
    // A member asks about a fellow member and about someone outside the wall; nobody is outside
    // an open record.
    expect(await asks('wall_member(deal_team)', member)).toEqual({ open: true, walled: true });
    expect(await asks('wall_member(deal_team)', outsider)).toEqual({ open: true, walled: false });
    // Someone outside the wall learns nothing: the answer is false whoever is named, as it is for
    // a record that does not exist.
    expect(await asks('operations', member)).toEqual({ open: true, walled: false });
    expect(await asks('operations', outsider)).toEqual({ open: true, walled: false });
    expect(await asks('approver', member)).toEqual({ open: true, walled: false });
    // The system actor sees every record and gets the plain membership answer.
    expect(await asks('service', member)).toEqual({ open: true, walled: true });
    expect(await asks('service', outsider)).toEqual({ open: true, walled: false });
  });
});
