import { createHash } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { eq, sql } from 'drizzle-orm';
import { createTestDb } from '../testing.js';
import type { DbHandle } from '../client.js';
import { asSystemActor, withUserContext } from '../context.js';
import type { Tx } from '../context.js';
import { reportFile } from '../schema/index.js';
import { expectDbRejection } from '../test-utils.js';
import { actors, FIXTURE_FILE, fixtureFileValues, ids, loadFixture } from './fixture.js';
import { ACTOR_NAMES } from './matrix.js';
import type { ActorName } from './matrix.js';

/**
 * The kept file of an approved package (migration 0028, docs/18 section 18, decision 0031 D10
 * and D11): made only at an approval, for the content and the time of that approval, with the
 * SHA-256 and the size of its own bytes; never changed or deleted; read as its package.
 */
describe('rpt.report_file', () => {
  let handle: DbHandle;
  beforeAll(async () => {
    handle = await createTestDb();
    await loadFixture(handle);
  });
  afterAll(async () => {
    await handle.close();
  });

  const COLUMNS =
    'package_id, code, template_version, format, file_name, media_type, byte_size, sha256, content_hash, bytes, locked_at';
  const insert = (
    packageId: string,
    over: Parameters<typeof fixtureFileValues>[1] = {},
    code = 'client_quarterly_summary',
  ): string =>
    `insert into rpt.report_file (${COLUMNS}) values ('${packageId}', ${fixtureFileValues('2023-q3-gross-v1.xlsx', { code, ...over })})`;
  const contextOf = (name: ActorName) => {
    const actor = actors.find((a) => a.name === name);
    if (actor === undefined) throw new Error(`no actor ${name}`);
    return {
      userId: actor.userId,
      roles: actor.roles,
      ...(actor.clientIds ? { clientIds: actor.clientIds } : {}),
    };
  };
  /** Runs as the system step does: the system actor inside an approver's transaction, rolled back. */
  const asSystemStep = async (fn: (tx: Tx) => Promise<void>): Promise<void> => {
    const attempt = withUserContext(handle.db, contextOf('approver'), async (tx) => {
      await asSystemActor(tx, fn);
      throw new Rollback();
    });
    await expect(attempt).rejects.toBeInstanceOf(Rollback);
  };
  const refusedForSystemStep = (statement: string, pattern: RegExp): Promise<void> =>
    expectDbRejection(
      withUserContext(handle.db, contextOf('approver'), (tx) =>
        asSystemActor(tx, async (stx) => {
          await stx.execute(sql.raw(statement));
        }),
      ),
      pattern,
    );

  it('is not inserted for a package that is not Approved, by the system step or by the owner', async () => {
    for (const packageId of [ids.packageA, ids.packageWalledA, ids.packageDraftA]) {
      await refusedForSystemStep(insert(packageId), /kept only at the approval/);
      await expectDbRejection(handle.exec(insert(packageId)), /kept only at the approval/);
    }
  });

  it('is not inserted with another content hash or another approval time than the package holds', async () => {
    const approved = ids.packageApprovedA;
    await refusedForSystemStep(
      insert(approved, { contentHash: 'b'.repeat(64) }),
      /kept only at the approval/,
    );
    await refusedForSystemStep(
      insert(approved, { lockedAt: '2023-11-14T10:00:01Z' }),
      /kept only at the approval/,
    );
  });

  it('is not inserted with a SHA-256 or a size that is not that of its bytes, nor in another format', async () => {
    const approved = ids.packageApprovedA;
    await refusedForSystemStep(
      insert(approved, { sha256: 'c'.repeat(64) }),
      /SHA-256 of its bytes/,
    );
    await refusedForSystemStep(
      insert(approved).replace(`, ${FIXTURE_FILE.byteSize}, `, ', 21, '),
      /check constraint/,
    );
    await refusedForSystemStep(
      insert(approved).replace(", 'xlsx', ", ", 'odt', "),
      /check constraint/,
    );
  });

  it('is kept as a Word document and as a deck as well (migration 0031)', async () => {
    for (const format of ['docx', 'pptx'])
      await asSystemStep(async (stx) => {
        await stx.execute(
          sql.raw(insert(ids.packageApprovedA).replace(", 'xlsx', ", `, '${format}', `)),
        );
        const kept = await stx.execute(
          sql.raw(
            `select format, vehicle_ref from rpt.report_file where package_id = '${ids.packageApprovedA}' and code = 'client_quarterly_summary'`,
          ),
        );
        // A file of the whole package names no vehicle.
        expect(kept.rows).toEqual([{ format, vehicle_ref: null }]);
      });
  });

  /** A file of one vehicle of the package: the same row with the vehicle's place named. */
  const forVehicle = (ref: string, code = 'vehicle_quarterly_document'): string =>
    insert(ids.packageApprovedA, {}, code)
      .replace('package_id, code', 'package_id, vehicle_ref, code')
      .replace(
        `values ('${ids.packageApprovedA}', `,
        `values ('${ids.packageApprovedA}', '${ref}', `,
      );

  it('is kept once for a package, a code, a vehicle and an approval: one document for each vehicle', async () => {
    await asSystemStep(async (stx) => {
      await stx.execute(sql.raw(forVehicle('1')));
      await stx.execute(sql.raw(forVehicle('2')));
      const kept = await stx.execute(
        sql.raw(
          `select vehicle_ref from rpt.report_file where package_id = '${ids.packageApprovedA}' and code = 'vehicle_quarterly_document' order by vehicle_ref`,
        ),
      );
      expect(kept.rows.map((row) => row.vehicle_ref)).toEqual(['1', '2']);
      // The fixture's file is of the whole package: a file of one vehicle of the same code stands beside it.
      await stx.execute(sql.raw(forVehicle('1', 'client_quarterly_workbook')));
    });
    // A second document for the same vehicle is refused, in the transaction that kept the first.
    await expectDbRejection(
      withUserContext(handle.db, contextOf('approver'), (tx) =>
        asSystemActor(tx, async (stx) => {
          await stx.execute(sql.raw(forVehicle('1')));
          await stx.execute(sql.raw(forVehicle('1')));
        }),
      ),
      /duplicate key|unique/,
    );
  });

  it('names a vehicle by its place among the vehicles of the content, from 1, never by a name', async () => {
    for (const ref of ['0', '01', 'Harbor Fund', ''])
      await refusedForSystemStep(forVehicle(ref), /check constraint/);
  });

  it('is kept as a PDF as well as a workbook: the two formats a writer exists for', async () => {
    await asSystemStep(async (stx) => {
      await stx.execute(sql.raw(insert(ids.packageApprovedA).replace(", 'xlsx', ", ", 'pdf', ")));
      const kept = await stx.execute(
        sql.raw(
          `select format from rpt.report_file where package_id = '${ids.packageApprovedA}' and code = 'client_quarterly_summary'`,
        ),
      );
      expect(kept.rows.map((row) => row.format)).toEqual(['pdf']);
    });
  });

  it('is kept once for a package, a code and an approval; a later approval keeps a file of its own', async () => {
    await refusedForSystemStep(
      insert(ids.packageApprovedA, {}, 'client_quarterly_workbook'),
      /duplicate key|unique/,
    );
    // The package is approved a third time (sent back, then approved again): the files of the
    // two approvals before stay as records, and the third approval keeps its own beside them.
    const later = '2023-11-20T09:30:00Z';
    await asSystemStep(async (stx) => {
      await stx.execute(
        sql.raw(
          `update rpt.package set approved_at = '${later}' where id = '${ids.packageApprovedA}'`,
        ),
      );
      await stx.execute(
        sql.raw(insert(ids.packageApprovedA, { lockedAt: later }, 'client_quarterly_workbook')),
      );
      const kept = await stx.execute<{ n: number }>(
        sql.raw(
          `select count(*)::int as n from rpt.report_file where package_id = '${ids.packageApprovedA}'`,
        ),
      );
      expect(kept.rows[0]?.n).toBe(3);
    });
  });

  /** Runs fn as the named person in a transaction that is rolled back. */
  const rolledBackAs = async (name: ActorName, fn: (tx: Tx) => Promise<void>): Promise<void> => {
    const attempt = withUserContext(handle.db, contextOf(name), async (tx) => {
      await fn(tx);
      throw new Rollback();
    });
    await expect(attempt).rejects.toBeInstanceOf(Rollback);
  };
  const filesOf = async (tx: Tx, packageId: string): Promise<string[]> =>
    (
      await tx
        .select({ id: reportFile.id })
        .from(reportFile)
        .where(eq(reportFile.packageId, packageId))
    )
      .map((row) => row.id)
      .sort();

  // The first Approved package was sent back once and approved again with the same content: the
  // file of its first approval is a record (migration 0032).
  for (const name of ACTOR_NAMES) {
    const expected =
      name === 'service'
        ? [ids.reportFileA, ids.reportFileSentBackA].sort()
        : name === 'viewer' || name === 'platform_admin'
          ? []
          : [ids.reportFileA];
    it(`${name} reads ${name === 'service' ? 'every kept file' : 'only the file of the current approval'} of a package approved again after a send back`, async () => {
      await rolledBackAs(name, async (tx) => {
        expect(await filesOf(tx, ids.packageApprovedA)).toEqual(expected);
      });
    });
  }

  it('is read by no person once its package is sent back; a new approval of unchanged content keeps a new file, which alone is read', async () => {
    const later = '2023-11-21T09:30:00Z';
    await rolledBackAs('approver', async (tx) => {
      await tx.execute(
        sql.raw(
          `update rpt.package set state = 'Draft', submitted_by = null, reviewer_id = null, approved_at = null, content_hash = null, send_backs = send_backs || '[{"from": "Approved"}]'::jsonb where id = '${ids.packageApprovedA}'`,
        ),
      );
      // Draft: neither file is listed or served to anyone but the system step.
      expect(await filesOf(tx, ids.packageApprovedA)).toEqual([]);
      expect(await asSystemActor(tx, (stx) => filesOf(stx, ids.packageApprovedA))).toHaveLength(2);
      // Approved again, the content unchanged: the same content hash at a new approval time.
      await tx.execute(
        sql.raw(
          `update rpt.package set state = 'Approved', reviewer_id = '${contextOf('approver').userId}', approved_at = '${later}', content_hash = '${FIXTURE_FILE.contentHash}' where id = '${ids.packageApprovedA}'`,
        ),
      );
      expect(await filesOf(tx, ids.packageApprovedA)).toEqual([]);
      const kept = await asSystemActor(tx, async (stx) => {
        await stx.execute(
          sql.raw(insert(ids.packageApprovedA, { lockedAt: later }, 'client_quarterly_workbook')),
        );
        return filesOf(stx, ids.packageApprovedA);
      });
      expect(kept).toHaveLength(3);
      const current = kept.filter((id) => id !== ids.reportFileA && id !== ids.reportFileSentBackA);
      expect(await filesOf(tx, ids.packageApprovedA)).toEqual(current);
    });
  });

  it('keeps the send backs of a package as a list, and nothing else', async () => {
    await expectDbRejection(
      handle.exec(
        `update rpt.package set send_backs = '{"from": "Approved"}'::jsonb where id = '${ids.packageDraftA}'`,
      ),
      /check constraint/,
    );
  });

  it('is never updated or deleted, by the owner of the database either', async () => {
    const id = ids.reportFileA;
    await expectDbRejection(
      handle.exec(`update rpt.report_file set file_name = 'renamed.xlsx' where id = '${id}'`),
      /immutable/,
    );
    await expectDbRejection(
      handle.exec(`delete from rpt.report_file where id = '${id}'`),
      /immutable/,
    );
    await refusedForSystemStep(
      `update rpt.report_file set file_name = 'renamed.xlsx' where id = '${id}'`,
      /permission denied/,
    );
    await refusedForSystemStep(
      `delete from rpt.report_file where id = '${id}'`,
      /permission denied/,
    );
  });

  for (const name of ACTOR_NAMES) {
    const inside = name === 'wall_member(deal_team)' || name === 'service';
    it(`${name} ${inside ? 'reads' : 'does not read'} the file of the package that holds a walled position`, async () => {
      const seen = await withUserContext(handle.db, contextOf(name), (tx) =>
        tx
          .select({ id: reportFile.id })
          .from(reportFile)
          .where(eq(reportFile.packageId, ids.packageApprovedWalledA)),
      );
      expect(seen.map((row) => row.id)).toEqual(inside ? [ids.reportFileWalledA] : []);
    });
  }

  it('holds bytes through the typed schema: what the system step writes is read back byte for byte', async () => {
    const bytes = new Uint8Array(300).map((_, i) => (i * 7) % 256);
    const sha256 = createHash('sha256').update(bytes).digest('hex');
    await asSystemStep(async (stx) => {
      const kept = await stx
        .insert(reportFile)
        .values({
          packageId: ids.packageApprovedA,
          code: 'client_quarterly_summary',
          templateVersion: 1,
          format: 'xlsx',
          fileName: '2023-q3-gross-v1.xlsx',
          mediaType: FIXTURE_FILE.mediaType,
          byteSize: bytes.length,
          sha256,
          contentHash: FIXTURE_FILE.contentHash,
          bytes,
          lockedAt: new Date(FIXTURE_FILE.lockedAt),
        })
        .returning();
      const read = await stx
        .select({ bytes: reportFile.bytes })
        .from(reportFile)
        .where(eq(reportFile.id, kept[0]?.id ?? ''));
      expect(Array.from(read[0]?.bytes ?? [])).toEqual(Array.from(bytes));
    });
  });

  it('has row-level security forced and no history table: a row that cannot change has no history', async () => {
    const security = await handle.query<{
      enabled: boolean;
      forced: boolean;
      history: string | null;
    }>(
      "select c.relrowsecurity as enabled, c.relforcerowsecurity as forced, to_regclass('rpt.report_file_history')::text as history from pg_class c where c.oid = 'rpt.report_file'::regclass",
    );
    expect(security).toEqual([{ enabled: true, forced: true, history: null }]);
  });
});

class Rollback extends Error {
  constructor() {
    super('rollback');
  }
}
