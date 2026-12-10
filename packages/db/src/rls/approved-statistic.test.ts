import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { sql } from 'drizzle-orm';
import { createTestDb } from '../testing.js';
import type { DbHandle } from '../client.js';
import { withUserContext } from '../context.js';
import type { Tx, UserContext } from '../context.js';
import { APP_ROLES } from '../roles.js';
import { expectDbRejection } from '../test-utils.js';
import { actors, ids, loadFixture } from './fixture.js';
import { ACTOR_NAMES } from './matrix.js';
import type { ActorName } from './matrix.js';

const APPROVER = '10000000-0000-4000-8000-000000000004';
const AUDITOR = '10000000-0000-4000-8000-000000000007';
const IR_A = '10000000-0000-4000-8000-000000000005';

/**
 * The approved statistics register (migration 0037, docs/18 section 21, decision 0031 S29):
 * proposed by investor relations in their own name, approved by an approver who did not propose
 * it, withdrawn by an approver with a reason; a name, rule, value, unit, as-of date and expiry
 * that never change once written; nothing out of Withdrawn; no delete.
 */
describe('rpt.approved_statistic', () => {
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

  const NEW_ID = 'f4000000-0000-4000-8000-0000000000ff';
  /** A statistic as of the end of September 2024 (no other is of that date), in the state and names given. */
  const propose = (
    over: { asOf?: string; expiresAt?: string; state?: string; value?: string },
    proposedBy: string,
    approverId: string | null = null,
  ): string =>
    `insert into rpt.approved_statistic (id, name, query_code, value, unit, as_of, expires_at, state, proposed_by, proposed_at, approver_id, approved_at) values ('${NEW_ID}', 'co_investments_completed', 'co_investments_completed_v1', ${over.value ?? '1'}, 'count', '${over.asOf ?? '2024-09-30'}', '${over.expiresAt ?? '2030-09-30'}', '${over.state ?? 'Proposed'}', '${proposedBy}', '2024-10-10T12:00:00Z', ${approverId === null ? 'null' : `'${approverId}'`}, ${approverId === null ? 'null' : "'2024-10-11T12:00:00Z'"})`;
  const approve = (id: string, approverId = 'pb.current_user_id()'): string =>
    `update rpt.approved_statistic set state = 'Approved', approver_id = ${approverId}, approved_at = now() where id = '${id}'`;
  const withdraw = (
    id: string,
    reason = "'The position count was read before a late entry.'",
  ): string =>
    `update rpt.approved_statistic set state = 'Withdrawn', withdrawn_by = pb.current_user_id(), withdrawn_at = now(), withdraw_reason = ${reason} where id = '${id}'`;
  /** Every role at once, as the investor relations user who proposed the fixture's statistics. */
  const EVERY_ROLE: UserContext = { userId: IR_A, roles: APP_ROLES, clientIds: [ids.clientA] };

  describe('two people', () => {
    it('a proposer never approves their own statistic, even holding both roles, and the owner cannot record it either', async () => {
      await refused(EVERY_ROLE, /approver_is_not_proposer/, approve(ids.statisticProposed));
      await refused(EVERY_ROLE, /approver_is_not_proposer/, propose({}, IR_A), approve(NEW_ID));
      await refused(
        'owner',
        /approver_is_not_proposer/,
        propose({ state: 'Approved' }, IR_A, IR_A),
      );
      // Another person, an approver, approves it.
      await allowed(contextOf('approver'), approve(ids.statisticProposed));
    });

    it('an approver approves and withdraws in their own name and no other', async () => {
      const approver = contextOf('approver');
      await refused(approver, /own name/, approve(ids.statisticProposed, `'${AUDITOR}'`));
      await refused(
        approver,
        /own name/,
        `update rpt.approved_statistic set state = 'Withdrawn', withdrawn_by = '${AUDITOR}', withdrawn_at = now(), withdraw_reason = 'Out of date.' where id = '${ids.statisticApproved}'`,
      );
    });
  });

  describe('a figure never changes', () => {
    const CHANGES = [
      'value = 2',
      "unit = 'percent'",
      "as_of = '2023-12-31'",
      "expires_at = '2031-03-31'",
      "name = 'co_investments_closed'",
      "query_code = 'co_investments_completed_v2'",
      `proposed_by = '${APPROVER}'`,
      "proposed_at = '2024-04-01T09:00:00Z'",
    ];

    it('no role changes the value, unit, as-of date, expiry, rule or proposer of a statistic, Approved or Proposed', async () => {
      for (const id of [ids.statisticApproved, ids.statisticProposed])
        for (const change of CHANGES)
          for (const ctx of [...ACTOR_NAMES.map(contextOf), EVERY_ROLE])
            await refused(
              ctx,
              /permission denied/,
              `update rpt.approved_statistic set ${change} where id = '${id}'`,
            );
    });

    it('nor does the owner: a new figure is a new statistic', async () => {
      for (const id of [ids.statisticApproved, ids.statisticProposed])
        for (const change of CHANGES)
          await refused(
            'owner',
            /never change/,
            `update rpt.approved_statistic set ${change} where id = '${id}'`,
          );
    });
  });

  describe('the moves', () => {
    it('a Proposed statistic moves to Approved, or to Withdrawn with a reason, and to nothing else', async () => {
      const approver = contextOf('approver');
      await allowed(approver, withdraw(ids.statisticProposed));
      await refused(approver, /check constraint/, withdraw(ids.statisticProposed, 'null'));
      await refused(approver, /check constraint/, withdraw(ids.statisticProposed, "'   '"));
      await refused(
        'owner',
        /only moves to Approved or Withdrawn/,
        `update rpt.approved_statistic set approved_at = now() where id = '${ids.statisticProposed}'`,
      );
    });

    it('an Approved statistic moves to Withdrawn, keeping its approval, and to nothing else', async () => {
      const approver = contextOf('approver');
      await allowed(approver, withdraw(ids.statisticApproved));
      await refused(
        approver,
        /only moves to Withdrawn/,
        `update rpt.approved_statistic set approved_at = now() where id = '${ids.statisticApproved}'`,
      );
      await refused(
        approver,
        /only moves to Withdrawn/,
        `update rpt.approved_statistic set state = 'Proposed', approver_id = null, approved_at = null where id = '${ids.statisticApproved}'`,
      );
      await refused(
        approver,
        /approval of a statistic never changes/,
        `update rpt.approved_statistic set state = 'Withdrawn', approver_id = null, approved_at = null, withdrawn_by = pb.current_user_id(), withdrawn_at = now(), withdraw_reason = 'Out of date.' where id = '${ids.statisticApproved}'`,
      );
    });

    it('nothing moves out of Withdrawn, or changes in it, the owner neither', async () => {
      for (const change of [
        "state = 'Approved', withdrawn_by = null, withdrawn_at = null, withdraw_reason = null",
        "withdraw_reason = 'Another reason.'",
      ]) {
        const statement = `update rpt.approved_statistic set ${change} where id = '${ids.statisticWithdrawn}'`;
        await refused(contextOf('approver'), /row-level security/, statement);
        await refused('owner', /Withdrawn/, statement);
      }
    });

    it('nobody deletes a statistic, the owner neither', async () => {
      for (const ctx of [...ACTOR_NAMES.map(contextOf), EVERY_ROLE])
        await refused(
          ctx,
          /permission denied/,
          `delete from rpt.approved_statistic where id = '${ids.statisticProposed}'`,
        );
      await refused(
        'owner',
        /immutable/,
        `delete from rpt.approved_statistic where id = '${ids.statisticProposed}'`,
      );
    });
  });

  describe('dates and figures', () => {
    it('the as-of date is a quarter end, and the expiry falls after it', async () => {
      const ir = contextOf('investor_relations(A)');
      await refused(ir, /check constraint/, propose({ asOf: '2024-08-15' }, IR_A));
      await refused(ir, /check constraint/, propose({ expiresAt: '2024-09-30' }, IR_A));
      await refused(ir, /check constraint/, propose({ expiresAt: '2024-06-30' }, IR_A));
      await allowed(ir, propose({ expiresAt: '2024-10-01' }, IR_A));
    });

    it('the value is a number', async () => {
      await refused(
        contextOf('investor_relations(A)'),
        /check constraint/,
        propose({ value: "'NaN'" }, IR_A),
      );
    });

    it('two live statistics of one name and as-of date are refused, a Withdrawn one blocking nothing', async () => {
      const ir = contextOf('investor_relations(A)');
      // The fixture's Approved statistic is as of the end of March 2024, its Proposed one as of
      // the end of June 2024 and its Withdrawn one as of the end of December 2023.
      await refused(ir, /approved_statistic_live/, propose({ asOf: '2024-03-31' }, IR_A));
      await refused(ir, /approved_statistic_live/, propose({ asOf: '2024-06-30' }, IR_A));
      await allowed(ir, propose({ asOf: '2023-12-31', expiresAt: '2029-12-31' }, IR_A));
      // Once withdrawn, a statistic leaves its date to a new one.
      await allowed(
        'owner',
        `update rpt.approved_statistic set state = 'Withdrawn', withdrawn_by = '${APPROVER}', withdrawn_at = now(), withdraw_reason = 'Proposed again.' where id = '${ids.statisticProposed}'`,
        propose({ asOf: '2024-06-30' }, IR_A),
      );
    });
  });
});

class Rollback extends Error {
  constructor() {
    super('rollback');
  }
}
