import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { sql } from 'drizzle-orm';
import { createTestDb } from '../testing.js';
import type { DbHandle } from '../client.js';
import { withUserContext } from '../context.js';
import type { Tx, UserContext } from '../context.js';
import { expectDbRejection } from '../test-utils.js';
import { actors, ids, loadFixture } from './fixture.js';
import { ACTOR_NAMES } from './matrix.js';
import type { ActorName } from './matrix.js';

const IR_A = ids.users.investorRelationsA;
const APPROVER = ids.users.approver;
const REASON = 'The sponsor sold part of the holding in the quarter.';
const WITHDRAWN = 'The sale still waits for the regulator.';
/** An override on the package that holds the walled position, set for these tests only. */
const OVERRIDE_WALLED = 'f2000000-0000-4000-8000-0000000000f1';

const set = (packageId: string, element: string, value = 'partial', reason = REASON): string =>
  `insert into rpt.override (package_id, element_id, value, reason, set_by) values ('${packageId}', '${element}', '${value}', '${reason}', pb.current_user_id())`;
const withdraw = (id: string, reason: string | null = WITHDRAWN): string =>
  `update rpt.override set withdrawn_by = pb.current_user_id(), withdrawn_at = now(), withdraw_reason = ${reason === null ? 'null' : `'${reason}'`} where id = '${id}'`;
/** Moves the package of client Alpha that failed QA to a state, with what that state requires. */
const movePackageA = (state: string): string =>
  `update rpt.package set state = '${state}', reviewer_id = '${APPROVER}', approved_at = now(), content_hash = repeat('a', 64), released_at = now(), released_by = '${APPROVER}' where id = '${ids.packageA}'`;

/**
 * Report overrides (migration 0036, docs/18 section 19, decision 0031 D23): read with the
 * package and no wider, set and withdrawn by investor relations entitled to the client in their
 * own name, one live override per package and element, nothing changed but by a withdrawal,
 * nothing written while the package is not Draft or QA failed, a reason for both moves, and no
 * delete.
 */
describe('rpt.override', () => {
  let handle: DbHandle;
  beforeAll(async () => {
    handle = await createTestDb();
    await loadFixture(handle);
    // An override inside the wall: the owner connection opens the package that holds the
    // walled position to QA failed for a moment, as nobody outside the wall writes on it.
    await handle.exec(`
      update rpt.package set state = 'QAFailed' where id = '${ids.packageWalledA}';
      insert into rpt.override (id, package_id, element_id, value, reason, set_by, set_at) values
        ('${OVERRIDE_WALLED}', '${ids.packageWalledA}', 'realization:INV-0002', 'full', 'The company was sold after the quarter end.', '${IR_A}', '2024-05-20T09:00:00Z');
      update rpt.package set state = 'QAPassed' where id = '${ids.packageWalledA}';
    `);
  });
  afterAll(async () => {
    await handle.close();
  });

  const contextOf = (name: ActorName, roles?: UserContext['roles']): UserContext => {
    const actor = actors.find((a) => a.name === name);
    if (actor === undefined) throw new Error(`no actor ${name}`);
    return {
      userId: actor.userId,
      roles: roles ?? actor.roles,
      ...(actor.clientIds ? { clientIds: actor.clientIds } : {}),
    };
  };
  /** Runs statements in one transaction that is rolled back; an update or delete of no row is a refusal. */
  const attempt = (ctx: UserContext | 'owner', ...statements: string[]): Promise<void> => {
    const run = async (tx: Tx): Promise<void> => {
      for (const statement of statements) {
        const result = await tx.execute(sql.raw(statement));
        const affected = 'affectedRows' in result ? result.affectedRows : result.rowCount;
        if (/^(update|delete)\b/.test(statement) && (affected ?? 0) === 0)
          throw new Error('row-level security hid every row (0 rows affected)');
      }
      throw new Rollback();
    };
    return ctx === 'owner' ? handle.db.transaction(run) : withUserContext(handle.db, ctx, run);
  };
  const allowed = async (ctx: UserContext | 'owner', ...statements: string[]): Promise<void> => {
    await expect(attempt(ctx, ...statements)).rejects.toBeInstanceOf(Rollback);
  };
  const refused = (
    ctx: UserContext | 'owner',
    pattern: RegExp,
    ...statements: string[]
  ): Promise<void> => expectDbRejection(attempt(ctx, ...statements), pattern);
  const idsAs = async (ctx: UserContext, query: string): Promise<string[]> =>
    withUserContext(handle.db, ctx, async (tx) => {
      const r = await tx.execute<{ id: string }>(sql.raw(query));
      return r.rows.map((x) => x.id);
    });

  describe('who reads an override', () => {
    const INSIDE: readonly ActorName[] = ['wall_member(deal_team)', 'service'];
    for (const name of ACTOR_NAMES) {
      const inside = INSIDE.includes(name);
      it(`${name} ${inside ? 'reads' : 'does not read'} the override of the package that holds a walled position, and reads no image of it`, async () => {
        expect(
          await idsAs(
            contextOf(name),
            `select id from rpt.override where id = '${OVERRIDE_WALLED}'`,
          ),
        ).toEqual(inside ? [OVERRIDE_WALLED] : []);
        expect(
          await idsAs(
            contextOf(name),
            `select row_id as id from rpt.override_history where row_id = '${OVERRIDE_WALLED}'`,
          ),
        ).toEqual([]);
      });
    }

    it('a history reader inside the wall reads its image; outside it, the images of the open package only', async () => {
      const images = `select distinct row_id as id from rpt.override_history order by 1`;
      // With the override of the package whose change log alone still names the walled
      // position (migration 0044): its image stays inside the wall as the package does.
      expect(await idsAs(contextOf('wall_member(deal_team)', ['approver']), images)).toEqual(
        [
          ids.overrideWithdrawnA,
          ids.overrideLiveA,
          ids.overrideDroppedWalledA,
          OVERRIDE_WALLED,
        ].sort(),
      );
      for (const name of ['operations', 'approver', 'auditor'] as const)
        expect(await idsAs(contextOf(name), images), name).toEqual(
          [ids.overrideWithdrawnA, ids.overrideLiveA].sort(),
        );
    });
  });

  describe('who writes an override', () => {
    it('investor relations entitled to another client neither set nor withdraw an override of client Alpha', async () => {
      const otherClient: UserContext = {
        userId: IR_A,
        roles: ['investor_relations'],
        clientIds: [ids.clientB],
      };
      await refused(otherClient, /row-level security/, set(ids.packageA, 'realization:INV-0002'));
      await refused(otherClient, /row-level security/, withdraw(ids.overrideLiveA));
    });

    it('investor relations entitled to the client write nothing on a package they do not read', async () => {
      const ir = contextOf('investor_relations(A)');
      await refused(ir, /row-level security/, set(ids.packageWalledA, 'realization:INV-0001'));
      await refused(ir, /row-level security/, withdraw(OVERRIDE_WALLED));
    });

    it('no role but investor relations writes one, even inside the wall', async () => {
      for (const name of ACTOR_NAMES.filter((n) => n !== 'investor_relations(A)')) {
        await refused(
          contextOf(name),
          /row-level security/,
          set(ids.packageDraftA, 'realization:INV-0001'),
        );
        await refused(contextOf(name), /row-level security/, withdraw(ids.overrideLiveA));
      }
    });
  });

  describe('one live override per package and element', () => {
    it('a second live override of one element is refused; after a withdrawal a new override is a new row', async () => {
      const ir = contextOf('investor_relations(A)');
      await refused(ir, /override_live_idx/, set(ids.packageA, 'realization:INV-0001', 'none'));
      await allowed(
        ir,
        withdraw(ids.overrideLiveA),
        set(ids.packageA, 'realization:INV-0001', 'none'),
      );
      // Another element of the package, or the same element of another package, is its own.
      await allowed(ir, set(ids.packageA, 'realization:INV-0002', 'none'));
      await allowed(ir, set(ids.packageDraftA, 'realization:INV-0001', 'none'));
    });

    it('a withdrawn override is never set again, nor changed, not even by the owner connection', async () => {
      await refused(
        contextOf('investor_relations(A)'),
        /row-level security/,
        `update rpt.override set withdrawn_by = null, withdrawn_at = null, withdraw_reason = null where id = '${ids.overrideWithdrawnA}'`,
      );
      for (const change of [
        'withdrawn_by = null, withdrawn_at = null, withdraw_reason = null',
        "withdraw_reason = 'The regulator approved the sale.'",
        `withdrawn_by = '${APPROVER}'`,
      ])
        await refused(
          'owner',
          /withdrawn and never changes/,
          `update rpt.override set ${change} where id = '${ids.overrideWithdrawnA}'`,
        );
    });
  });

  describe('what was set never changes', () => {
    it('the package, element, value, reason, author and time of an override stay as set; a live one changes only by its withdrawal', async () => {
      for (const change of [
        `package_id = '${ids.packageDraftA}'`,
        "element_id = 'realization:INV-0002'",
        "value = 'full'",
        "reason = 'The holding was sold in full.'",
        `set_by = '${APPROVER}'`,
        "set_at = '2024-08-13T09:00:00Z'",
      ]) {
        const statement = `update rpt.override set ${change} where id = '${ids.overrideLiveA}'`;
        await refused(contextOf('investor_relations(A)'), /permission denied/, statement);
        await refused('owner', /never change/, statement);
      }
      await refused(
        'owner',
        /only by its withdrawal/,
        `update rpt.override set updated_at = now() where id = '${ids.overrideLiveA}'`,
      );
    });

    it('a withdrawal is whole and has a reason: who, when and why, not before the override was set', async () => {
      const ir = contextOf('investor_relations(A)');
      await refused(ir, /override_withdrawal_whole/, withdraw(ids.overrideLiveA, null));
      await refused(ir, /check constraint/, withdraw(ids.overrideLiveA, '   '));
      await refused(
        'owner',
        /override_withdrawal_whole/,
        `update rpt.override set withdrawn_at = now() where id = '${ids.overrideLiveA}'`,
      );
      await refused(
        'owner',
        /override_withdrawn_after_set/,
        `update rpt.override set withdrawn_by = '${IR_A}', withdrawn_at = '2024-08-12T10:00:00Z', withdraw_reason = '${WITHDRAWN}' where id = '${ids.overrideLiveA}'`,
      );
    });

    it('an override has a reason, an element that names a kind and a position, and a value of one plain word', async () => {
      const ir = contextOf('investor_relations(A)');
      await refused(
        ir,
        /check constraint/,
        set(ids.packageDraftA, 'realization:INV-0001', 'partial', '  '),
      );
      for (const element of [
        'realization',
        'Realization:INV-0001',
        'realization:',
        'realization:INV 0001',
        'realization:INV/0001',
      ])
        await refused(ir, /check constraint/, set(ids.packageDraftA, element));
      for (const value of ['Partial', 'partial exit', '', 'partial;'])
        await refused(
          ir,
          /check constraint/,
          set(ids.packageDraftA, 'realization:INV-0001', value),
        );
    });

    it('an override is never deleted, not even by the owner connection', async () => {
      await refused(
        contextOf('investor_relations(A)'),
        /permission denied/,
        `delete from rpt.override where id = '${ids.overrideLiveA}'`,
      );
      await refused(
        'owner',
        /immutable/,
        `delete from rpt.override where id = '${ids.overrideLiveA}'`,
      );
    });
  });

  describe('the state of the package', () => {
    it('investor relations set and withdraw an override while the package is Draft or QA failed', async () => {
      const ir = contextOf('investor_relations(A)');
      await allowed(ir, set(ids.packageDraftA, 'realization:INV-0001'));
      await allowed(ir, set(ids.packageA, 'realization:INV-0002'));
      await allowed(ir, withdraw(ids.overrideLiveA));
    });

    it('nothing is set or withdrawn once the package has moved on, by investor relations or the owner connection', async () => {
      const ir = contextOf('investor_relations(A)');
      // Investor relations move the package of client Alpha on, then try (migration 0019 lets them move it).
      await refused(
        ir,
        /Draft or QA failed/,
        movePackageA('Generated'),
        set(ids.packageA, 'realization:INV-0002'),
      );
      await refused(
        ir,
        /Draft or QA failed/,
        movePackageA('Generated'),
        withdraw(ids.overrideLiveA),
      );
      await refused(ir, /Draft or QA failed/, set(ids.packageApprovedA, 'realization:INV-0001'));
      for (const state of ['Generated', 'QAPassed', 'InReview', 'Approved', 'Released']) {
        await refused(
          'owner',
          /Draft or QA failed/,
          movePackageA(state),
          set(ids.packageA, 'realization:INV-0002').replace('pb.current_user_id()', `'${IR_A}'`),
        );
        await refused(
          'owner',
          /Draft or QA failed/,
          movePackageA(state),
          withdraw(ids.overrideLiveA).replace('pb.current_user_id()', `'${IR_A}'`),
        );
      }
      // Moved back to Draft, as a send back does, the package takes overrides again.
      await allowed(
        'owner',
        movePackageA('Draft'),
        set(ids.packageA, 'realization:INV-0002').replace('pb.current_user_id()', `'${IR_A}'`),
      );
    });
  });

  describe('the history', () => {
    it('keeps an image of every setting and every withdrawal, in order', async () => {
      const images = await handle.query<{ row_id: string; op: string; withdrawn: boolean }>(
        `select row_id, op, (row_image->>'withdrawn_at') is not null as withdrawn
         from rpt.override_history where row_id in ('${ids.overrideWithdrawnA}', '${ids.overrideLiveA}')
         order by history_id`,
      );
      expect(images).toEqual([
        { row_id: ids.overrideWithdrawnA, op: 'INSERT', withdrawn: false },
        { row_id: ids.overrideWithdrawnA, op: 'UPDATE', withdrawn: true },
        { row_id: ids.overrideLiveA, op: 'INSERT', withdrawn: false },
      ]);
    });
  });
});

class Rollback extends Error {
  constructor() {
    super('rollback');
  }
}
