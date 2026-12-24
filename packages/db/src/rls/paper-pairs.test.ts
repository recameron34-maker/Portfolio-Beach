import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { sql } from 'drizzle-orm';
import { createTestDb } from '../testing.js';
import type { DbHandle } from '../client.js';
import { withUserContext } from '../context.js';
import type { Tx, UserContext } from '../context.js';
import { expectDbRejection } from '../test-utils.js';
import { actors, contextOf, ids, loadFixture } from './fixture.js';
import type { ActorName } from './matrix.js';

/**
 * Migration 0099 (decision 0041 D39): how two papers about the same stand. Read by whoever reads
 * both, said by the roles that say what a document is, and found by an approval of the later one's
 * figures, which no person writes and none changes.
 */
describe('two papers about the same (migration 0099)', () => {
  let handle: DbHandle;
  beforeAll(async () => {
    handle = await createTestDb();
    await loadFixture(handle);
  });
  afterAll(async () => {
    await handle.close();
  });

  type As = UserContext | 'owner';
  /** Runs statements in one transaction that is rolled back, and answers what the last one found. */
  const after = async (ctx: As, ...statements: string[]): Promise<Record<string, unknown>[]> => {
    let found: Record<string, unknown>[] = [];
    const run = async (tx: Tx): Promise<void> => {
      for (const statement of statements) found = (await tx.execute(sql.raw(statement))).rows;
      throw new Rollback();
    };
    try {
      await (ctx === 'owner' ? handle.db.transaction(run) : withUserContext(handle.db, ctx, run));
    } catch (error) {
      if (!(error instanceof Rollback)) throw error;
    }
    return found;
  };
  const refused = (ctx: As, pattern: RegExp, ...statements: string[]): Promise<void> =>
    expectDbRejection(
      after(ctx, ...statements).then(() => undefined),
      pattern,
    );

  const as = (name: ActorName): UserContext => {
    const actor = actors.find((a) => a.name === name);
    if (actor === undefined) throw new Error(`no actor ${name}`);
    return contextOf(actor);
  };
  const PAIR = 'f9900000-0000-4000-8000-000000000001';
  /** Two papers everybody reads, and one behind a wall. */
  const [FIRST, LATER, WALLED] = [
    ids.documentOpen,
    ids.documentOpenReportQ3,
    ids.documentWalled,
  ] as const;
  const pair = (
    later: string,
    earlier: string,
    { answer = 'replaces', byRule = false, id = PAIR } = {},
  ): string =>
    `insert into doc.paper_pair (id, later_id, earlier_id, answer, by_rule)
     values ('${id}', '${later}', '${earlier}', '${answer}', ${byRule})`;
  const SEEN = 'select answer, by_rule from doc.paper_pair';
  const WRITERS = ['operations', 'deal_team'] as const;
  const OTHERS = [
    'viewer',
    'auditor',
    'approver',
    'investor_relations(A)',
    'platform_admin',
  ] as const;

  it('keeps one row for two papers, whichever of them counts', async () => {
    await refused(
      'owner',
      /paper_pair_once_idx/,
      pair(LATER, FIRST),
      pair(FIRST, LATER, { id: 'f9900000-0000-4000-8000-000000000002' }),
    );
    await refused('owner', /paper_pair_two_papers/, pair(FIRST, FIRST));
    await refused('owner', /paper_pair_answer_check/, pair(LATER, FIRST, { answer: 'perhaps' }));
    // What figures say is that one replaces the other; that both count is a person's word.
    await refused(
      'owner',
      /paper_pair_found_by_figures/,
      pair(LATER, FIRST, { answer: 'beside', byRule: true }),
    );
  });

  it.each(WRITERS)('is said by %s, and said otherwise later', async (role) => {
    expect(
      await after(
        as(role),
        pair(LATER, FIRST),
        `update doc.paper_pair set answer = 'beside' where id = '${PAIR}'`,
        SEEN,
      ),
    ).toEqual([{ answer: 'beside', by_rule: false }]);
  });

  it.each(OTHERS)('is not said by %s', async (role) => {
    await refused(as(role), /row-level security/, pair(LATER, FIRST));
  });

  it('is found by the system alone, and no person says otherwise of what the figures say', async () => {
    for (const role of WRITERS)
      await refused(as(role), /row-level security/, pair(LATER, FIRST, { byRule: true }));
    expect(await after(as('service'), pair(LATER, FIRST, { byRule: true }), SEEN)).toEqual([
      { answer: 'replaces', by_rule: true },
    ]);
    await handle.exec(pair(LATER, FIRST, { byRule: true }));
    try {
      for (const role of WRITERS)
        expect(
          await after(
            as(role),
            `update doc.paper_pair set answer = 'beside', by_rule = false returning id`,
          ),
        ).toEqual([]);
    } finally {
      await handle.exec(`delete from doc.paper_pair where id = '${PAIR}'`);
    }
  });

  it('is read by whoever reads both papers, and tells nobody of one behind a wall', async () => {
    await handle.exec(pair(LATER, FIRST));
    await handle.exec(pair(WALLED, FIRST, { id: 'f9900000-0000-4000-8000-000000000003' }));
    try {
      for (const role of [...WRITERS, ...OTHERS]) {
        const seen = await after(as(role), 'select later_id from doc.paper_pair order by later_id');
        expect(seen, role).not.toContainEqual({ later_id: WALLED });
      }
      for (const role of ['viewer', ...WRITERS] as const)
        expect(await after(as(role), 'select later_id from doc.paper_pair'), role).toEqual([
          { later_id: LATER },
        ]);
      expect(
        (await after(as('wall_member(deal_team)'), 'select later_id from doc.paper_pair')).length,
      ).toBe(2);
    } finally {
      await handle.exec('delete from doc.paper_pair');
    }
  });

  it('is not said of a paper that whoever says it may not read', async () => {
    for (const role of WRITERS) {
      await refused(as(role), /row-level security/, pair(LATER, WALLED));
      await refused(as(role), /row-level security/, pair(WALLED, FIRST));
    }
  });

  it('is never deleted: it is taken out of the book with the file that brought it', async () => {
    for (const role of ['service', ...WRITERS] as const)
      await refused(as(role), /permission denied/, 'delete from doc.paper_pair');
  });
});

class Rollback extends Error {}
