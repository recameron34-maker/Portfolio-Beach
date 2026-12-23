import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { sql } from 'drizzle-orm';
import { createTestDb } from '../testing.js';
import type { DbHandle } from '../client.js';
import { withUserContext } from '../context.js';
import type { Tx, UserContext } from '../context.js';
import { expectDbRejection } from '../test-utils.js';
import {
  actors,
  FIXTURE_FILE,
  FIXTURE_RELEASE,
  fixtureFileValues,
  ids,
  loadFixture,
} from './fixture.js';
import { ACTOR_NAMES } from './matrix.js';
import type { ActorName } from './matrix.js';

const OPERATIONS = '10000000-0000-4000-8000-000000000003';
const IR_A = '10000000-0000-4000-8000-000000000005';

/**
 * The distribution log (migration 0038, docs/18 section 18, decision 0031 D27): a person's
 * record that the file served for a Released package was sent to someone on a day. Recorded by
 * investor relations entitled to the client or by operations, in their own name; never changed
 * or deleted; read as its package. The package's version and the file's SHA-256 are the ones
 * the record names, whatever the insert says.
 */
describe('rpt.distribution_log', () => {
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

  const NEW_ID = 'f3000000-0000-4000-8000-0000000000ff';
  /**
   * A record of the served file of the Released package of client Alpha, sent on the day it was
   * released, in the recorder's own name unless another is given; each part may be replaced.
   */
  const record = (
    over: Partial<
      Record<'packageId' | 'fileId' | 'sentOn' | 'version' | 'sha256' | 'recordedBy', string>
    > = {},
  ): string =>
    `insert into rpt.distribution_log (id, package_id, file_id, version, file_sha256, recipient, sent_on, note, recorded_by, recorded_at) values ('${NEW_ID}', '${over.packageId ?? ids.packageReleasedA}', '${over.fileId ?? ids.reportFileReleasedA}', ${over.version ?? '1'}, '${over.sha256 ?? FIXTURE_FILE.sha256}', 'Morgan Ellery', '${over.sentOn ?? FIXTURE_RELEASE.releasedOn}', 'Sent by courier.', ${over.recordedBy ?? 'pb.current_user_id()'}, now())`;

  describe('the served file of a Released package', () => {
    it('a record is refused unless the package is Released and the file is the one served', async () => {
      const ops = contextOf('operations');
      // An Approved package with the file of its approval: not Released yet.
      await refused(
        ops,
        /only for a Released package/,
        record({ packageId: ids.packageApprovedA, fileId: ids.reportFileA }),
      );
      // The Released package with a file of another package.
      await refused(ops, /the one served/, record({ fileId: ids.reportFileA }));
      // The Released package with the file of its first approval, sent back since: kept, never served.
      await refused(ops, /the one served/, record({ fileId: ids.reportFileReleasedSentBackA }));
      // The owner connection, which reads that file, is held to the same rule.
      await refused(
        'owner',
        /the one served/,
        record({ fileId: ids.reportFileReleasedSentBackA, recordedBy: `'${OPERATIONS}'` }),
      );
      await refused(
        'owner',
        /only for a Released package/,
        record({
          packageId: ids.packageApprovedA,
          fileId: ids.reportFileA,
          recordedBy: `'${OPERATIONS}'`,
        }),
      );
      // The file the Released package serves.
      await allowed(ops, record());
    });

    it('a record is not sent before the day its package was released', async () => {
      const ops = contextOf('operations');
      await refused(ops, /before its package was released/, record({ sentOn: '2023-05-11' }));
      await allowed(ops, record({ sentOn: FIXTURE_RELEASE.releasedOn }));
      await allowed(ops, record({ sentOn: '2024-01-15' }));
    });

    it('a day that was the release day in some zone stands, for the API is the one that knows the zone (migration 0091)', async () => {
      // One in the morning of May 12 in UTC: the evening of May 11 in Chicago, and noon of it
      // twelve hours behind UTC, which is as far behind as a zone goes.
      const own = {
        packageId: 'f3000000-0000-4000-8000-0000000000e1',
        fileId: 'f3000000-0000-4000-8000-0000000000e2',
        recordedBy: `'${OPERATIONS}'`,
      };
      const at = FIXTURE_RELEASE.approvedAt;
      const released = [
        `insert into rpt.package (id, client_id, period_end, as_of, basis, label, state, prepared_by, reviewer_id, approved_at, content_hash, content) values ('${own.packageId}', '${ids.clientA}', '2022-09-30', '2023-05-05', 'gross', 'final', 'Approved', '${IR_A}', '${ids.users.approver}', '${at}', '${FIXTURE_FILE.contentHash}', '{"lines": []}')`,
        `insert into rpt.report_file (id, package_id, code, template_version, format, file_name, media_type, byte_size, sha256, content_hash, bytes, locked_at) values ('${own.fileId}', '${own.packageId}', ${fixtureFileValues('2022-q3-gross-v1.xlsx', { lockedAt: at })})`,
        `update rpt.package set state = 'Released', released_at = '2023-05-12T01:00:00Z', released_by = '${OPERATIONS}' where id = '${own.packageId}'`,
      ];
      await allowed('owner', ...released, record({ ...own, sentOn: '2023-05-11' }));
      await refused(
        'owner',
        /before its package was released: 2023-05-10 is before 2023-05-11/,
        ...released,
        record({ ...own, sentOn: '2023-05-10' }),
      );
    });

    it("the row keeps the package's version and the file's SHA-256, never the insert's", async () => {
      let kept: { version: number; file_sha256: string } | undefined;
      const run = withUserContext(handle.db, contextOf('investor_relations(A)'), async (tx) => {
        await tx.execute(sql.raw(record({ version: '7', sha256: 'a'.repeat(64) })));
        const r = await tx.execute<{ version: number; file_sha256: string }>(
          sql.raw(`select version, file_sha256 from rpt.distribution_log where id = '${NEW_ID}'`),
        );
        kept = r.rows[0];
        throw new Rollback();
      });
      await expect(run).rejects.toBeInstanceOf(Rollback);
      expect(kept).toEqual({ version: 1, file_sha256: FIXTURE_FILE.sha256 });
    });

    it('a recipient is a name and a note, when there is one, is not blank', async () => {
      const ops = contextOf('operations');
      await refused(ops, /check constraint/, record().replace("'Morgan Ellery'", "'   '"));
      await refused(ops, /check constraint/, record().replace("'Sent by courier.'", "'  '"));
      await refused(
        ops,
        /check constraint/,
        record().replace("'Morgan Ellery'", `'${'x'.repeat(121)}'`),
      );
      await allowed(ops, record().replace("'Sent by courier.'", 'null'));
    });
  });

  describe('who records', () => {
    it('investor relations record only for a client they are entitled to, whatever second role lets them read the package', async () => {
      // An approver reads every client, so this person reads the package of client Alpha, but is
      // entitled to client Beta alone.
      const irBeta: UserContext = {
        userId: IR_A,
        roles: ['investor_relations', 'approver'],
        clientIds: [ids.clientB],
      };
      await refused(irBeta, /row-level security/, record());
      await allowed(contextOf('investor_relations(A)'), record());
      await allowed(contextOf('operations'), record());
    });

    it("a record is in the recorder's own name", async () => {
      await refused(
        contextOf('operations'),
        /row-level security/,
        record({ recordedBy: `'${IR_A}'` }),
      );
      await refused(
        contextOf('investor_relations(A)'),
        /row-level security/,
        record({ recordedBy: `'${OPERATIONS}'` }),
      );
    });
  });

  describe('append-only', () => {
    it('a record cannot be changed or deleted', async () => {
      const statements = [
        `update rpt.distribution_log set recipient = 'Someone Else' where id = '${ids.distributionReleasedA}'`,
        `update rpt.distribution_log set sent_on = '2023-06-01' where id = '${ids.distributionReleasedA}'`,
        `delete from rpt.distribution_log where id = '${ids.distributionReleasedA}'`,
      ];
      for (const statement of statements) {
        for (const name of ACTOR_NAMES)
          await refused(contextOf(name), /permission denied/, statement);
        await refused('owner', /immutable/, statement);
      }
    });
  });

  describe('reads', () => {
    it('a record is read as its package: the one of the walled package by the wall member and the system actor alone', async () => {
      for (const name of ACTOR_NAMES) {
        const seen = await withUserContext(handle.db, contextOf(name), async (tx) => {
          const r = await tx.execute<{ id: string }>(
            sql.raw('select id from rpt.distribution_log order by sent_on'),
          );
          return r.rows.map((row) => row.id);
        });
        const readsPackages = !['viewer', 'platform_admin'].includes(name);
        const inside = ['wall_member(deal_team)', 'service'].includes(name);
        expect(seen, name).toEqual([
          ...(readsPackages ? [ids.distributionReleasedA] : []),
          ...(inside ? [ids.distributionReleasedWalledA] : []),
        ]);
      }
    });
  });
});

class Rollback extends Error {
  constructor() {
    super('rollback');
  }
}
