import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { sql } from 'drizzle-orm';
import { createTestDb } from '../testing.js';
import type { DbHandle } from '../client.js';
import { withUserContext } from '../context.js';
import type { Tx, UserContext } from '../context.js';
import { expectDbRejection } from '../test-utils.js';
import { actors, ids, loadFixture } from './fixture.js';
import type { ActorName } from './matrix.js';

/**
 * Background checks, their results and task comments (migration 0060, decision 0040 D4, D6 to
 * D10, docs/18 section 25.1; SEC-5.1, SEC-5.3, SEC-5.6, SEC-6.4). A check and a comment are
 * read by the deal team, approvers, auditors and the system actor inside the deal's wall, named
 * role by role; a result by approvers, auditors and the system actor only. A comment is never
 * changed; a check's task is titled by the subject's kind only.
 */
describe('deal.background_check, its result and deal.diligence_comment', () => {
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
  const rowsAs = async (name: ActorName, query: string): Promise<Record<string, unknown>[]> =>
    withUserContext(handle.db, contextOf(name), async (tx) => {
      const r = await tx.execute<Record<string, unknown>>(sql.raw(query));
      return r.rows.map((row) => ({ ...row }));
    });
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

  const NEW_CHECK = 'e2000000-0000-4000-8000-0000000000f1';
  const NEW_TASK = 'e2000000-0000-4000-8000-0000000000f2';
  const review = (over: Partial<Record<'outcome' | 'by' | 'id', string>> = {}): string =>
    `update deal.background_check set state = 'reviewed', outcome = ${over.outcome ?? "'clear'"}, reviewed_by = ${over.by ?? `'${ids.users.approver}'`}, reviewed_at = now() where id = '${over.id ?? ids.backgroundCheckOpen}'`;
  /** The reason a review gives (restricted_personal), written before the review. */
  const reviewReason = (check: string = ids.backgroundCheckOpen): string =>
    `insert into deal.background_check_review_reason (check_id, reason) values ('${check}', 'A made-up finding was explained.')`;
  const cancel = (reason = "'The made-up sponsor withdrew the deal.'"): string =>
    `update deal.background_check set state = 'cancelled', cancel_reason = ${reason} where id = '${ids.backgroundCheckOpenInProgress}'`;
  const linkedTask = (status = 'open'): string =>
    `insert into deal.diligence_task (id, opportunity_id, workstream, title, required_for_ic, status, background_check_id) values ('${NEW_TASK}', '${ids.opportunityOpen}', 'diligence_workstream.background_check', 'Background check: company', true, '${status}', '${ids.backgroundCheckOpenInProgress}')`;

  describe('who reads what', () => {
    it("a deal team member reads a check's state and gets no row from the result table", async () => {
      const checks = await rowsAs(
        'deal_team',
        `select state from deal.background_check where id = '${ids.backgroundCheckOpen}'`,
      );
      expect(checks).toEqual([{ state: 'complete' }]);
      for (const name of ['deal_team', 'wall_member(deal_team)'] as const) {
        const results = await rowsAs(name, 'select id from deal.background_check_result');
        expect(results, name).toEqual([]);
      }
    });

    it('an approver reads the result of a check inside a wall it is on, and neither the check nor its result outside', async () => {
      const results = await rowsAs('approver', 'select check_id from deal.background_check_result');
      expect(results).toEqual([{ check_id: ids.backgroundCheckOpen }]);
      for (const table of ['deal.background_check', 'deal.background_check_result']) {
        const column = table.endsWith('result') ? 'check_id' : 'id';
        const walled = await rowsAs(
          'approver',
          `select 1 from ${table} where ${column} = '${ids.backgroundCheckWalled}'`,
        );
        expect(walled, table).toEqual([]);
      }
    });

    it('a viewer, operations, investor relations and a platform admin read no check, result or comment of a deal they read', async () => {
      for (const name of [
        'viewer',
        'operations',
        'investor_relations(A)',
        'platform_admin',
      ] as const) {
        const deal = await rowsAs(
          name,
          `select 1 from deal.opportunity where id = '${ids.opportunityOpen}'`,
        );
        expect(deal, `${name} reads the deal`).toHaveLength(1);
        for (const table of [
          'deal.background_check',
          'deal.background_check_result',
          'deal.background_check_review_reason',
          'deal.diligence_comment',
          'deal.background_check_history',
        ]) {
          expect(await rowsAs(name, `select 1 from ${table}`), `${name} ${table}`).toEqual([]);
        }
      }
    });
  });

  describe('a check and its task', () => {
    it("titles a check's task by the kind of subject only, and refuses a name or another workstream", async () => {
      const task = (title: string, workstream = 'diligence_workstream.background_check'): string =>
        `insert into deal.diligence_task (id, opportunity_id, workstream, title, required_for_ic, background_check_id) values ('${NEW_TASK}', '${ids.opportunityOpen}', '${workstream}', '${title}', true, '${ids.backgroundCheckOpenInProgress}')`;
      for (const title of [
        'Background check: sponsor contact',
        'Background check: sponsor',
        'Background check: company',
      ]) {
        await allowed(contextOf('deal_team'), task(title));
      }
      await refused(
        contextOf('deal_team'),
        /diligence_task_background_check_title/,
        task('Background check: Marta Lindqvist'),
      );
      await refused(
        contextOf('deal_team'),
        /diligence_task_background_check_title/,
        task('Background check: sponsor', 'diligence_workstream.legal'),
      );
    });

    it('links a task only to a check of its own deal', async () => {
      await refused(
        'owner',
        /diligence_task_background_check_deal/,
        `insert into deal.diligence_task (id, opportunity_id, workstream, title, background_check_id) values ('${NEW_TASK}', '${ids.opportunityWalled}', 'diligence_workstream.background_check', 'Background check: company', '${ids.backgroundCheckOpenInProgress}')`,
      );
    });

    it('links one task to a check at most', async () => {
      const task = (id: string): string =>
        `insert into deal.diligence_task (id, opportunity_id, workstream, title, background_check_id) values ('${id}', '${ids.opportunityOpen}', 'diligence_workstream.background_check', 'Background check: company', '${ids.backgroundCheckOpenInProgress}')`;
      await refused('owner', /unique|duplicate/, task(NEW_TASK), task(NEW_CHECK));
    });

    it('keeps one open check per deal and subject, and allows a new one once the first is closed', async () => {
      const request = `insert into deal.background_check (id, opportunity_id, subject_kind, subject_id, provider, state, requested_by) values ('${NEW_CHECK}', '${ids.opportunityOpen}', 'contact', '${ids.contactOpen}', 'background_check', 'requested', pb.current_user_id())`;
      await refused(contextOf('approver'), /unique|duplicate/, request);
      await allowed(
        'owner',
        review(),
        request.replace('pb.current_user_id()', `'${ids.users.dealTeam}'`),
      );
    });

    it('records a review with an outcome, a reason unless clear, and a reviewer who did not request it (SEC-5.6)', async () => {
      await allowed('owner', review());
      for (const outcome of ["'accepted_with_conditions'", "'not_accepted'"]) {
        await refused('owner', /a review that is not clear gives its reason/, review({ outcome }));
        await allowed('owner', reviewReason(), review({ outcome }));
        await allowed(
          contextOf('approver'),
          reviewReason(),
          review({ outcome, by: 'pb.current_user_id()' }),
        );
      }
      await refused('owner', /background_check_outcome/, review({ outcome: 'null' }));
      await refused(
        'owner',
        /background_check_reviewer/,
        review({ by: `'${ids.users.dealTeam}'` }),
      );
      await refused(
        'owner',
        /background_check_outcome/,
        `update deal.background_check set outcome = 'clear' where id = '${ids.backgroundCheckOpenInProgress}'`,
      );
    });

    it('changes nothing once reviewed or cancelled, and never moves a check to another deal or subject', async () => {
      await refused(
        'owner',
        /background check .* is closed/,
        review(),
        `update deal.background_check set state = 'complete' where id = '${ids.backgroundCheckOpen}'`,
      );
      await refused(
        'owner',
        /background check .* is closed/,
        cancel(),
        `update deal.background_check set provider_ref = 'again' where id = '${ids.backgroundCheckOpenInProgress}'`,
      );
      for (const set of [
        `opportunity_id = '${ids.opportunityWalled}'`,
        "subject_kind = 'sponsor'",
        `subject_id = '${ids.sponsor}'`,
        `requested_by = '${ids.users.approver}'`,
      ]) {
        await refused(
          'owner',
          /background check keeps its deal, subject and requester/,
          `update deal.background_check set ${set} where id = '${ids.backgroundCheckOpenInProgress}'`,
        );
      }
    });

    it("is requested in the requester's own name only", async () => {
      await refused(
        contextOf('deal_team'),
        /row-level security/,
        `insert into deal.background_check (opportunity_id, subject_kind, subject_id, provider, state, requested_by) values ('${ids.opportunityOpen}', 'sponsor', '${ids.sponsor}', 'background_check', 'requested', '${ids.users.approver}')`,
      );
    });
  });

  describe('who moves a check (docs/18 section 25.1, held in the policy too)', () => {
    it('is inserted only as requested, never as reviewed or complete', async () => {
      const insert = (state: string, extra = ''): string =>
        `insert into deal.background_check (opportunity_id, subject_kind, subject_id, provider, state, requested_by${extra === '' ? '' : ', outcome, reviewed_by, reviewed_at'}) values ('${ids.opportunityOpen}', 'sponsor', '${ids.sponsor}', 'background_check', '${state}', pb.current_user_id()${extra})`;
      for (const name of ['deal_team', 'approver'] as const) {
        await refused(
          contextOf(name),
          /row-level security/,
          insert('reviewed', `, 'clear', '${ids.users.auditor}', now()`),
        );
        await refused(contextOf(name), /row-level security/, insert('complete'));
        await allowed(contextOf(name), insert('requested'));
      }
    });

    it('is reviewed by an approver in their own name only, never by the deal team or the system actor', async () => {
      for (const name of ['deal_team', 'wall_member(deal_team)', 'service'] as const) {
        await refused(
          contextOf(name),
          /row-level security/,
          review({ by: 'pb.current_user_id()' }),
        );
      }
      await refused(
        contextOf('approver'),
        /row-level security/,
        review({ by: `'${ids.users.auditor}'` }),
      );
      await allowed(contextOf('approver'), review({ by: 'pb.current_user_id()' }));
    });

    it('is accepted, failed and completed by the system actor only', async () => {
      for (const state of ['complete', 'failed']) {
        const move = `update deal.background_check set state = '${state}' where id = '${ids.backgroundCheckOpenInProgress}'`;
        for (const name of ['deal_team', 'approver'] as const) {
          await refused(contextOf(name), /row-level security/, move);
        }
        await allowed(contextOf('service'), move);
      }
    });

    it('is cancelled with its reason by the deal team or an approver, never by the system actor', async () => {
      for (const name of ['deal_team', 'approver'] as const) {
        await allowed(contextOf(name), cancel());
      }
      await refused(contextOf('service'), /row-level security/, cancel());
      await refused('owner', /background_check_cancel_reason/, cancel('null'));
      await refused(
        'owner',
        /background_check_cancel_reason/,
        `update deal.background_check set cancel_reason = 'Early.' where id = '${ids.backgroundCheckOpenInProgress}'`,
      );
    });
  });

  describe("a review's reason (restricted_personal)", () => {
    it('is read by approvers, auditors and the system actor inside the wall, and by nobody else', async () => {
      const read = 'select check_id from deal.background_check_review_reason order by check_id';
      expect(await rowsAs('approver', read)).toEqual([{ check_id: ids.backgroundCheckReviewed }]);
      expect(await rowsAs('auditor', read)).toEqual([{ check_id: ids.backgroundCheckReviewed }]);
      expect(await rowsAs('service', read)).toHaveLength(2);
      for (const name of [
        'deal_team',
        'wall_member(deal_team)',
        'viewer',
        'operations',
        'investor_relations(A)',
        'platform_admin',
      ] as const) {
        expect(await rowsAs(name, read), name).toEqual([]);
      }
    });

    it('is written by an approver only, on a complete check, and never changed', async () => {
      await allowed(contextOf('approver'), reviewReason());
      for (const name of ['deal_team', 'wall_member(deal_team)', 'service'] as const) {
        await refused(contextOf(name), /row-level security/, reviewReason());
      }
      await refused(
        contextOf('approver'),
        /row-level security/,
        reviewReason(ids.backgroundCheckOpenInProgress),
      );
      await refused(
        'owner',
        /immutable/,
        `update deal.background_check_review_reason set reason = 'rewritten' where check_id = '${ids.backgroundCheckReviewed}'`,
      );
    });

    it('is not a column of the check, which the deal team reads', async () => {
      const columns = await rowsAs(
        'deal_team',
        "select column_name from information_schema.columns where table_schema = 'deal' and table_name = 'background_check' and column_name = 'review_reason'",
      );
      expect(columns).toEqual([]);
    });
  });

  describe("a check's task", () => {
    it('is the only task in the background check workstream', async () => {
      await refused(
        contextOf('deal_team'),
        /diligence_task_background_check_title/,
        `insert into deal.diligence_task (opportunity_id, workstream, title) values ('${ids.opportunityOpen}', 'diligence_workstream.background_check', 'Background check: Jane Q. Madeup')`,
      );
    });

    it('keeps its check, title, workstream and place in the IC gate, and is never deleted', async () => {
      for (const set of [
        'background_check_id = null',
        "title = 'Background check: sponsor'",
        "workstream = 'diligence_workstream.legal', background_check_id = null",
        'required_for_ic = false',
      ]) {
        await refused(
          contextOf('deal_team'),
          /a background check's task keeps its check/,
          linkedTask(),
          `update deal.diligence_task set ${set} where id = '${NEW_TASK}'`,
        );
      }
      // The app role holds no delete on tasks at all; the guard holds even for the owner connection.
      await refused(
        'owner',
        /a background check's task keeps its check/,
        linkedTask(),
        `delete from deal.diligence_task where id = '${NEW_TASK}'`,
      );
    });

    it('closes only through its check: done after a clear or conditional review, waived as cancelled', async () => {
      await refused(contextOf('deal_team'), /closes only through its check/, linkedTask('done'));
      const done = `update deal.diligence_task set status = 'done' where id = '${NEW_TASK}'`;
      const waive = (reason: string): string =>
        `update deal.diligence_task set status = 'waived', waived_reason = '${reason}' where id = '${NEW_TASK}'`;
      await refused(contextOf('deal_team'), /closes only through its check/, linkedTask(), done);
      await refused(
        contextOf('deal_team'),
        /closes only through its check/,
        linkedTask(),
        waive('Background check cancelled'),
      );
      await allowed(
        'owner',
        linkedTask(),
        `update deal.background_check set state = 'complete' where id = '${ids.backgroundCheckOpenInProgress}'`,
        review({ id: ids.backgroundCheckOpenInProgress }),
        done,
      );
      await refused(
        'owner',
        /closes only through its check/,
        linkedTask(),
        `update deal.background_check set state = 'complete' where id = '${ids.backgroundCheckOpenInProgress}'`,
        reviewReason(ids.backgroundCheckOpenInProgress),
        review({ id: ids.backgroundCheckOpenInProgress, outcome: "'not_accepted'" }),
        done,
      );
      await allowed(
        contextOf('deal_team'),
        linkedTask(),
        cancel(),
        waive('Background check cancelled'),
      );
      await refused(
        contextOf('deal_team'),
        /diligence_task_background_check_waiver/,
        linkedTask(),
        cancel(),
        waive('The made-up subject withdrew.'),
      );
    });
  });

  describe('comments', () => {
    it('are never changed or deleted, not even by the owner connection', async () => {
      await refused(
        'owner',
        /immutable/,
        `update deal.diligence_comment set body = 'rewritten' where id = '${ids.diligenceCommentOpen}'`,
      );
      await refused(
        'owner',
        /immutable/,
        `delete from deal.diligence_comment where id = '${ids.diligenceCommentOpen}'`,
      );
    });

    it("are written in the author's own name, from 1 to 2,000 characters", async () => {
      const comment = (body: string, author = 'pb.current_user_id()'): string =>
        `insert into deal.diligence_comment (task_id, author_id, body) values ('${ids.diligenceTaskOpen}', ${author}, '${body}')`;
      await allowed(contextOf('approver'), comment('x'.repeat(2000)));
      await refused(contextOf('approver'), /diligence_comment_body/, comment('x'.repeat(2001)));
      await refused(contextOf('approver'), /diligence_comment_body/, comment('   '));
      await refused(
        contextOf('approver'),
        /row-level security/,
        comment('A note.', `'${ids.users.dealTeam}'`),
      );
    });
  });

  describe('a result', () => {
    it('is one per check and written by the system actor only', async () => {
      const result = `insert into deal.background_check_result (check_id, received_at, findings) values ('${ids.backgroundCheckOpen}', now(), '[]')`;
      await refused('owner', /unique|duplicate/, result);
      await refused(
        contextOf('approver'),
        /row-level security/,
        result.replace(ids.backgroundCheckOpen, ids.backgroundCheckOpenInProgress),
      );
    });
  });
});

class Rollback extends Error {
  constructor() {
    super('rollback');
  }
}
