import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { eq, sql } from 'drizzle-orm';
import { createTestDb } from '../testing.js';
import type { DbHandle } from '../client.js';
import { asSystemActor, withUserContext } from '../context.js';
import type { Tx } from '../context.js';
import { reportFile, weeklyIssue } from '../schema/index.js';
import { expectDbRejection } from '../test-utils.js';
import {
  actors,
  FIXTURE_ISSUE,
  fixtureFileValues,
  fixtureIssueContent,
  ids,
  loadFixture,
} from './fixture.js';
import { ACTOR_NAMES } from './matrix.js';
import type { ActorName } from './matrix.js';

/**
 * The weekly issue (the weekly issue migration, docs/18 section 23, decision 0031 D29): the weekly report as
 * its issuer read it, frozen with its hash and the count of positions it holds of those on
 * record; issued by operations alone; never changed or deleted; read by whoever reads every
 * position in it. Its files are kept in rpt.report_file, by the system step alone.
 */
describe('rpt.weekly_issue', () => {
  let handle: DbHandle;
  beforeAll(async () => {
    handle = await createTestDb();
    await loadFixture(handle);
  });
  afterAll(async () => {
    await handle.close();
  });

  const COLUMNS =
    'as_of, period_end, version, content, content_hash, positions_held, positions_on_record, issued_by, issued_at';
  interface Over {
    asOf?: string;
    version?: number;
    content?: string;
    held?: number;
    onRecord?: number;
    issuedBy?: string;
  }
  /** A third issue for the fixture's date, as its issuer would write it. */
  const insert = (over: Over = {}): string =>
    `insert into rpt.weekly_issue (${COLUMNS}) values ('${over.asOf ?? FIXTURE_ISSUE.asOf}', '${FIXTURE_ISSUE.periodEnd}', ${over.version ?? 3}, '${over.content ?? fixtureIssueContent(['INV-0001'])}', '${FIXTURE_ISSUE.contentHash}', ${over.held ?? 1}, ${over.onRecord ?? 2}, ${over.issuedBy ?? 'pb.current_user_id()'}, '2024-08-09T18:00:00Z')`;
  const contextOf = (name: ActorName) => {
    const actor = actors.find((a) => a.name === name);
    if (actor === undefined) throw new Error(`no actor ${name}`);
    return {
      userId: actor.userId,
      roles: actor.roles,
      ...(actor.clientIds ? { clientIds: actor.clientIds } : {}),
    };
  };
  /** Runs a statement as one actor and rolls it back, so every case starts from the fixture. */
  const rolledBack = async (name: ActorName, fn: (tx: Tx) => Promise<void>): Promise<void> => {
    const attempt = withUserContext(handle.db, contextOf(name), async (tx) => {
      await fn(tx);
      throw new Rollback();
    });
    await expect(attempt).rejects.toBeInstanceOf(Rollback);
  };
  const refused = (name: ActorName, statement: string, pattern: RegExp): Promise<void> =>
    expectDbRejection(
      withUserContext(handle.db, contextOf(name), async (tx) => {
        await tx.execute(sql.raw(statement));
      }),
      pattern,
    );

  it('is issued by operations in the issuer own name, and by no other role', async () => {
    await rolledBack('operations', async (tx) => {
      await tx.execute(sql.raw(insert()));
    });
    for (const name of ACTOR_NAMES.filter((n) => n !== 'operations'))
      await refused(name, insert(), /row-level security/);
    await refused('operations', insert({ issuedBy: `'${ids.users.operations2}'` }), /row-level/);
  });

  it('holds only positions its issuer reads: a walled line is refused to an issuer outside the wall', async () => {
    await refused(
      'operations',
      insert({ content: fixtureIssueContent(['INV-0001', 'INV-0002']), held: 2 }),
      /row-level security/,
    );
  });

  it('says how many positions it holds of how many on record, and the count is its held lines', async () => {
    await refused('operations', insert({ held: 2 }), /holds as many positions as its content/);
    await refused('operations', insert({ held: 1, onRecord: 0 }), /check constraint/);
    const notHeld = JSON.stringify({
      contentVersion: 1,
      lines: [
        { ref: 'INV-0001', held: false },
        { ref: 'INV-0001', held: true },
      ],
      report: { asOf: FIXTURE_ISSUE.asOf, periodEnd: FIXTURE_ISSUE.periodEnd },
    });
    // A position a capital notice names and the as-of date does not hold is a line, not a held one.
    await rolledBack('operations', async (tx) => {
      await tx.execute(sql.raw(insert({ content: notHeld, held: 1 })));
    });
    await refused('operations', insert({ content: '{"report": {}}' }), /lists its positions/);
  });

  it('is the report of its own dates: the content names the as-of date and the period end of the row', async () => {
    await refused(
      'operations',
      insert({ content: fixtureIssueContent(['INV-0001'], { asOf: '2024-08-16' }) }),
      /as-of date and the period end/,
    );
    await refused(
      'operations',
      insert({ content: fixtureIssueContent(['INV-0001'], { periodEnd: '2024-03-31' }) }),
      /as-of date and the period end/,
    );
  });

  it('is one version of its date: a second issue of a date is a new version', async () => {
    await refused('operations', insert({ version: 1 }), /duplicate key|unique/);
    await refused('operations', insert({ version: 0 }), /check constraint/);
    await rolledBack('operations', async (tx) => {
      await tx.execute(sql.raw(insert({ version: 3 })));
      const next = '2024-08-16';
      const content = fixtureIssueContent(['INV-0001'], { asOf: next });
      await tx.execute(sql.raw(insert({ version: 1, asOf: next, content })));
    });
  });

  it('is never updated or deleted, by its issuer or by the owner of the database', async () => {
    const id = ids.weeklyIssueOpen;
    for (const statement of [
      `update rpt.weekly_issue set positions_on_record = 9 where id = '${id}'`,
      `delete from rpt.weekly_issue where id = '${id}'`,
    ]) {
      await expectDbRejection(handle.exec(statement), /immutable/);
      await refused('operations', statement, /permission denied/);
      await refused('service', statement, /permission denied/);
    }
  });

  for (const name of ACTOR_NAMES) {
    const inside = name === 'wall_member(deal_team)' || name === 'service';
    it(`${name} reads the issue of open positions and ${inside ? 'reads' : 'does not read'} the one that holds a walled position`, async () => {
      const seen = await withUserContext(handle.db, contextOf(name), (tx) =>
        tx.select({ id: weeklyIssue.id }).from(weeklyIssue).orderBy(weeklyIssue.version),
      );
      expect(seen.map((row) => row.id)).toEqual(
        inside ? [ids.weeklyIssueOpen, ids.weeklyIssueWalled] : [ids.weeklyIssueOpen],
      );
    });
  }

  describe('the files of an issue (rpt.report_file)', () => {
    const FILE_COLUMNS =
      'weekly_issue_id, code, template_version, format, file_name, media_type, byte_size, sha256, content_hash, bytes, locked_at';
    const file = (
      issueId: string,
      over: Parameters<typeof fixtureFileValues>[1] = {},
      columns = FILE_COLUMNS,
      owner = `'${issueId}'`,
    ): string =>
      `insert into rpt.report_file (${columns}) values (${owner}, ${fixtureFileValues('2024-08-09-weekly-v1.xlsx', { code: 'weekly_workbook', contentHash: FIXTURE_ISSUE.contentHash, lockedAt: FIXTURE_ISSUE.issuedAt, ...over })})`;
    const systemStep = (statement: string) =>
      withUserContext(handle.db, contextOf('operations'), (tx) =>
        asSystemActor(tx, async (stx) => {
          await stx.execute(sql.raw(statement));
        }),
      );

    it('is kept by the system step for the content hash and the issue time of its issue, once a code', async () => {
      await rolledBack('operations', async (tx) => {
        await asSystemActor(tx, async (stx) => {
          await stx.execute(sql.raw(file(ids.weeklyIssueOpen)));
        });
        await expectDbRejection(
          asSystemActor(tx, async (stx) => {
            await stx.execute(sql.raw(file(ids.weeklyIssueOpen)));
          }),
          /duplicate key|unique/,
        );
      });
      await expectDbRejection(
        systemStep(file(ids.weeklyIssueOpen, { contentHash: 'b'.repeat(64) })),
        /kept only at the issue/,
      );
      await expectDbRejection(
        systemStep(file(ids.weeklyIssueOpen, { lockedAt: '2024-08-09T16:00:01Z' })),
        /kept only at the issue/,
      );
    });

    it('is written by no person: the issuer does not write the file of an issue', async () => {
      for (const name of ACTOR_NAMES.filter((n) => n !== 'service'))
        await refused(name, file(ids.weeklyIssueOpen), /row-level security/);
    });

    it('belongs to a package or to an issue, never to both and never to neither', async () => {
      await expectDbRejection(
        systemStep(
          file(
            ids.weeklyIssueOpen,
            {},
            `package_id, ${FILE_COLUMNS}`,
            `'${ids.packageApprovedA}', '${ids.weeklyIssueOpen}'`,
          ),
        ),
        /check constraint|kept only at/,
      );
      await expectDbRejection(
        systemStep(file('', {}, FILE_COLUMNS, 'null')),
        /check constraint|row-level security/,
      );
    });

    // Planted by the owner connection, as the fixture plants the issue itself.
    let walledFile = '';
    beforeAll(async () => {
      const planted = await handle.query<{ id: string }>(
        `${file(ids.weeklyIssueWalled, { lockedAt: '2024-08-09T17:00:00Z' })} returning id`,
      );
      walledFile = planted[0]?.id ?? '';
    });
    for (const name of ACTOR_NAMES) {
      const inside = name === 'wall_member(deal_team)' || name === 'service';
      it(`${name} ${inside ? 'reads' : 'does not read'} the file of the issue that holds a walled position`, async () => {
        const seen = await withUserContext(handle.db, contextOf(name), (tx) =>
          tx
            .select({ id: reportFile.id })
            .from(reportFile)
            .where(eq(reportFile.weeklyIssueId, ids.weeklyIssueWalled)),
        );
        expect(walledFile).not.toBe('');
        expect(seen.map((row) => row.id)).toEqual(inside ? [walledFile] : []);
      });
    }
  });

  it('has row-level security forced and no history table: a row that cannot change has no history', async () => {
    const security = await handle.query<{
      enabled: boolean;
      forced: boolean;
      history: string | null;
    }>(
      "select c.relrowsecurity as enabled, c.relforcerowsecurity as forced, to_regclass('rpt.weekly_issue_history')::text as history from pg_class c where c.oid = 'rpt.weekly_issue'::regclass",
    );
    expect(security).toEqual([{ enabled: true, forced: true, history: null }]);
  });
});

class Rollback extends Error {
  constructor() {
    super('rollback');
  }
}
