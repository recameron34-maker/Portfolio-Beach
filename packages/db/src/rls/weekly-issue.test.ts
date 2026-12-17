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
  fixturePipelineContent,
  ids,
  loadFixture,
} from './fixture.js';
import { ACTOR_NAMES } from './matrix.js';
import type { ActorName } from './matrix.js';

/**
 * The weekly issue (the weekly issue migration, docs/18 section 23, decision 0031 D29): the weekly report as
 * its issuer read it, frozen with its hash and the count of positions it holds; issued by
 * operations alone; never changed or deleted; read by whoever reads every position in it. An
 * issue made before migration 0039 also keeps the count of the positions on record, which the
 * files it kept print; one made since keeps none (D29 as amended). Its files are kept in
 * rpt.report_file, by the system step alone.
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
    /** The count of the positions on record, which only an issue made before migration 0039 kept. */
    onRecord?: number | null;
    issuedBy?: string;
  }
  /** A third issue for the fixture's date, as its issuer would write it: no count on record. */
  const insert = (over: Over = {}): string =>
    `insert into rpt.weekly_issue (${COLUMNS}) values ('${over.asOf ?? FIXTURE_ISSUE.asOf}', '${FIXTURE_ISSUE.periodEnd}', ${over.version ?? 3}, '${over.content ?? fixtureIssueContent(['INV-0001'])}', '${FIXTURE_ISSUE.contentHash}', ${over.held ?? 1}, ${over.onRecord ?? 'null'}, ${over.issuedBy ?? 'pb.current_user_id()'}, '2024-08-09T18:00:00Z')`;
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

  it('says how many positions it holds, and the count is its held lines', async () => {
    await refused('operations', insert({ held: 2 }), /holds as many positions as its content/);
    const notHeld = JSON.stringify({
      contentVersion: 1,
      commitments: [],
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

  it('keeps no count of the positions on record since migration 0039, and an issue made before keeps its own (decision 0031, D29 as amended)', async () => {
    // Made since: the count is left out, and the row is kept and read back with none.
    await rolledBack('operations', async (tx) => {
      const made = await tx.execute<{ positions_on_record: number | null }>(
        sql.raw(`${insert()} returning positions_on_record`),
      );
      expect(made.rows.map((r) => r.positions_on_record)).toEqual([null]);
    });
    // Made before: the fixture's issues keep the count their files print, unchanged.
    const kept = await handle.query<{ positions_on_record: number | null }>(
      `select positions_on_record from rpt.weekly_issue where id = '${ids.weeklyIssueOpen}'`,
    );
    expect(kept[0]?.positions_on_record).toEqual(expect.any(Number));
    // The data layer keeps the rule (SEC-5.1): the role every request runs as, a sign-in's or the
    // system actor's, cannot keep a count on a new issue, whatever the count.
    for (const onRecord of [1, 2, 16])
      await refused(
        'operations',
        insert({ onRecord }),
        /keeps no count of the positions on record/,
      );
    // Only the owner of the database writes a row with one, as the fixture does for the issues
    // that stand for those made before the migration, and a count kept is still never fewer than
    // the positions the issue holds.
    await expectDbRejection(
      handle.exec(insert({ held: 1, onRecord: 0, issuedBy: `'${ids.users.operations}'` })),
      /check constraint/,
    );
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

  it('lists the commitments its notices are read through, and holds only those its issuer reads', async () => {
    const withNotice = (commitments: readonly string[], notice: Record<string, unknown>): string =>
      JSON.stringify({
        contentVersion: 1,
        lines: [{ ref: 'INV-0001', held: true }],
        commitments,
        report: {
          asOf: FIXTURE_ISSUE.asOf,
          periodEnd: FIXTURE_ISSUE.periodEnd,
          capitalActivity: [notice],
        },
      });
    const keyed = { investmentNumber: null, commitmentId: ids.commitmentSmaB };
    await refused(
      'operations',
      insert({ content: fixtureIssueContent(['INV-0001']).replace('"commitments":[],', '') }),
      /lists the commitments/,
    );
    // A notice read through a commitment, or one that names a commitment's fund, lists it.
    await refused(
      'operations',
      insert({ content: withNotice([], keyed) }),
      /commitment it does not list/,
    );
    await refused(
      'operations',
      insert({
        content: withNotice([], {
          investmentNumber: 'INV-0001',
          commitmentId: ids.commitmentSmaB,
          sponsorFundName: 'Fixture Fund',
        }),
      }),
      /commitment it does not list/,
    );
    await refused(
      'operations',
      insert({ content: withNotice([], { investmentNumber: null, commitmentId: null }) }),
      /commitment it does not list/,
    );
    // Operations read every client, so the separate account of Client Beta is theirs to issue.
    await rolledBack('operations', async (tx) => {
      await tx.execute(sql.raw(insert({ content: withNotice([ids.commitmentSmaB], keyed) })));
    });
    // The commitment that names the walled fund position is not: its issuer is outside the wall.
    await refused(
      'operations',
      insert({ content: fixtureIssueContent(['INV-0001'], {}, [ids.commitmentFundWalled]) }),
      /row-level security/,
    );
    // Nor is an id that is no commitment, or a list that is not one of ids.
    await refused(
      'operations',
      insert({ content: fixtureIssueContent(['INV-0001'], {}, [ids.investment1]) }),
      /row-level security/,
    );
    await refused(
      'operations',
      insert({
        content: fixtureIssueContent(['INV-0001']).replace('"commitments":[]', '"commitments":[7]'),
      }),
      /row-level security/,
    );
  });

  it('lists every deal its pipeline names, and holds only deals its issuer reads (decision 0031, As built: S38)', async () => {
    const open = [ids.opportunityOpen];
    /** A content of version 2 naming the open deal, with the keys and the report's keys given. */
    const content = (over: object, report: object = {}): string => {
      const base = JSON.parse(fixturePipelineContent(['INV-0001'], open)) as { report: object };
      return JSON.stringify({ ...base, ...over, report: { ...base.report, ...report } });
    };
    await rolledBack('operations', async (tx) => {
      await tx.execute(sql.raw(insert({ content: content({}) })));
    });
    // A deal its pipeline names, as a line or as a move, is listed; so is the list itself.
    await refused('operations', insert({ content: content({ opportunities: [] }) }), /not listed/);
    const moved = { opportunities: [], moves: [{ opportunityId: ids.opportunityWalled }] };
    await refused(
      'operations',
      insert({ content: content({}, { pipeline: moved }) }),
      /not listed/,
    );
    for (const opportunities of [undefined, null, 'none'])
      await refused(
        'operations',
        insert({ content: content({ opportunities }) }),
        /no opportunities/,
      );
    // A content of version 1 never named a deal: one that does is held to the same rule.
    await refused(
      'operations',
      insert({ content: content({ contentVersion: 1, opportunities: undefined }) }),
      /no opportunities/,
    );
    // Version 2 holds its pipeline section, and a version no reader is written for is refused.
    await refused(
      'operations',
      insert({ content: content({}, { pipeline: null }) }),
      /holds its pipeline section/,
    );
    await refused(
      'operations',
      insert({ content: content({ contentVersion: 3 }) }),
      /content version 1 or 2/,
    );
    // The walled deal is not its issuer's, and an id that is no deal is no one's.
    for (const deal of [ids.opportunityWalled, ids.investment1])
      await refused(
        'operations',
        insert({ content: fixturePipelineContent(['INV-0001'], [deal]) }),
        /row-level security/,
      );
  });

  it('lists every sponsor its pipeline names, and holds only sponsors its issuer reads (decision 0031, As built: S38)', async () => {
    const open = [ids.opportunityOpen];
    /** A content of version 2 naming the open deal, with the keys and the report's keys given. */
    const content = (over: object, report: object = {}): string => {
      const base = JSON.parse(fixturePipelineContent(['INV-0001'], open)) as { report: object };
      return JSON.stringify({ ...base, ...over, report: { ...base.report, ...report } });
    };
    // A deal whose sponsor its issuer may not read names none, and lists none.
    await rolledBack('operations', async (tx) => {
      await tx.execute(
        sql.raw(insert({ content: fixturePipelineContent(['INV-0001'], open, open, {}, null) })),
      );
    });
    // A sponsor a live deal or a move names is listed; so is the list itself, and every deal
    // says which sponsor it names, if any.
    await refused('operations', insert({ content: content({ sponsors: [] }) }), /not listed/);
    const moved = {
      opportunities: [{ opportunityId: ids.opportunityOpen, sponsorId: null }],
      moves: [{ opportunityId: ids.opportunityOpen, sponsorId: ids.sponsorWalled }],
    };
    await refused(
      'operations',
      insert({ content: content({ sponsors: [] }, { pipeline: moved }) }),
      /sponsor in the pipeline is not listed/,
    );
    const unsaid = { opportunities: [{ opportunityId: ids.opportunityOpen }], moves: [] };
    await refused(
      'operations',
      insert({ content: content({ sponsors: [] }, { pipeline: unsaid }) }),
      /sponsor in the pipeline is not listed/,
    );
    for (const sponsors of [undefined, null, 'none'])
      await refused('operations', insert({ content: content({ sponsors }) }), /no sponsors/);
    // The walled sponsor is not its issuer's, and an id that is no sponsor is no one's.
    for (const sponsor of [ids.sponsorWalled, ids.investment1])
      await refused(
        'operations',
        insert({ content: fixturePipelineContent(['INV-0001'], open, open, {}, sponsor) }),
        /row-level security/,
      );
  });

  it('lists every position its schedule names among its lines (decision 0031, As built: S38)', async () => {
    const base = JSON.parse(fixturePipelineContent(['INV-0001'], [ids.opportunityOpen])) as {
      report: object;
    };
    const content = (schedule: unknown): string =>
      JSON.stringify({ ...base, report: { ...base.report, schedule } });
    await rolledBack('operations', async (tx) => {
      await tx.execute(sql.raw(insert({ content: content([]) })));
    });
    // A line of the schedule names a position the content lists, so the wall on it is asked.
    for (const schedule of [
      [{ lines: [{ investmentNumber: 'INV-0002' }] }],
      [{ lines: [{ investmentNumber: 'INV-0001' }, {}] }],
    ])
      await refused('operations', insert({ content: content(schedule) }), /schedule names/);
    for (const schedule of [undefined, null, 'none', [{ lines: 'none' }], [{}]])
      await refused('operations', insert({ content: content(schedule) }), /holds its schedule/);
  });

  /** Who reads the separate account commitment of Client Beta: every client's readers, and the system step. */
  const READS_CLIENT: readonly ActorName[] = [
    'deal_team',
    'operations',
    'approver',
    'auditor',
    'wall_member(deal_team)',
    'service',
  ];
  for (const name of ACTOR_NAMES) {
    const inside = name === 'wall_member(deal_team)' || name === 'service';
    const entitled = READS_CLIENT.includes(name);
    const pipeline = name !== 'platform_admin';
    it(`${name} reads the issue of open positions, ${inside ? 'reads' : 'does not read'} the ones that hold a walled position or a position of a walled sponsor or name a walled deal or a walled sponsor, ${entitled ? 'reads' : 'does not read'} the one that lists a commitment of Client Beta and ${pipeline ? 'reads' : 'does not read'} the one whose pipeline names open records alone`, async () => {
      const seen = await withUserContext(handle.db, contextOf(name), (tx) =>
        tx.select({ id: weeklyIssue.id }).from(weeklyIssue).orderBy(weeklyIssue.id),
      );
      expect(seen.map((row) => row.id)).toEqual([
        ids.weeklyIssueOpen,
        ...(inside ? [ids.weeklyIssueWalled] : []),
        ...(entitled ? [ids.weeklyIssueClient] : []),
        ...(inside ? [ids.weeklyIssuePipeline, ids.weeklyIssueSponsor] : []),
        ...(pipeline ? [ids.weeklyIssueRoles] : []),
        ...(inside ? [ids.weeklyIssueSponsorPosition] : []),
      ]);
    });
  }

  it('holds only positions its issuer reads with their sponsor: the wall on a sponsor is the wall on its positions (migration 0044)', async () => {
    // INV-0004 is on no wall of its own and its sponsor is behind the wall: an operator outside
    // that wall reads its row and is shown it on no screen, so no issue of theirs holds it.
    const content = fixturePipelineContent(['INV-0001', 'INV-0004'], [], [], {}, null);
    await refused('operations', insert({ content, held: 2 }), /row-level security/);
    // The same issue with the open position alone is the operator's to make.
    await rolledBack('operations', async (tx) => {
      await tx.execute(
        sql.raw(insert({ content: fixturePipelineContent(['INV-0001'], [], [], {}, null) })),
      );
    });
    // An operator inside the sponsor's wall issues it.
    const member = actors.find((a) => a.name === 'wall_member(deal_team)');
    if (member === undefined) throw new Error('no wall member');
    const attempt = withUserContext(
      handle.db,
      { userId: member.userId, roles: ['operations'] },
      async (tx) => {
        await tx.execute(sql.raw(insert({ content, held: 2 })));
        throw new Rollback();
      },
    );
    await expect(attempt).rejects.toBeInstanceOf(Rollback);
  });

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

    it('names no vehicle: a file per vehicle is a file of a package (migration 0031)', async () => {
      await expectDbRejection(
        systemStep(
          file(
            ids.weeklyIssueOpen,
            {},
            `vehicle_ref, ${FILE_COLUMNS}`,
            `'1', '${ids.weeklyIssueOpen}'`,
          ),
        ),
        /check constraint/,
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
    let clientFile = '';
    let pipelineFile = '';
    let sponsorFile = '';
    let rolesFile = '';
    beforeAll(async () => {
      const roles = await handle.query<{ id: string }>(
        `${file(ids.weeklyIssueRoles, { lockedAt: FIXTURE_ISSUE.rolesIssuedAt })} returning id`,
      );
      rolesFile = roles[0]?.id ?? '';
      const pipeline = await handle.query<{ id: string }>(
        `${file(ids.weeklyIssuePipeline, { lockedAt: FIXTURE_ISSUE.pipelineIssuedAt })} returning id`,
      );
      pipelineFile = pipeline[0]?.id ?? '';
      const sponsor = await handle.query<{ id: string }>(
        `${file(ids.weeklyIssueSponsor, { lockedAt: FIXTURE_ISSUE.sponsorIssuedAt })} returning id`,
      );
      sponsorFile = sponsor[0]?.id ?? '';
      const planted = await handle.query<{ id: string }>(
        `${file(ids.weeklyIssueWalled, { lockedAt: '2024-08-09T17:00:00Z' })} returning id`,
      );
      walledFile = planted[0]?.id ?? '';
      const client = await handle.query<{ id: string }>(
        `${file(ids.weeklyIssueClient, { lockedAt: FIXTURE_ISSUE.clientIssuedAt })} returning id`,
      );
      clientFile = client[0]?.id ?? '';
    });
    for (const name of ACTOR_NAMES) {
      const entitled = READS_CLIENT.includes(name);
      it(`${name} ${entitled ? 'reads' : 'does not read'} the file of the issue that lists a commitment of Client Beta`, async () => {
        const seen = await withUserContext(handle.db, contextOf(name), (tx) =>
          tx
            .select({ id: reportFile.id })
            .from(reportFile)
            .where(eq(reportFile.weeklyIssueId, ids.weeklyIssueClient)),
        );
        expect(clientFile).not.toBe('');
        expect(seen.map((row) => row.id)).toEqual(entitled ? [clientFile] : []);
      });
    }
    for (const name of ACTOR_NAMES) {
      const inside = name === 'wall_member(deal_team)' || name === 'service';
      it(`${name} ${inside ? 'reads' : 'does not read'} the file of the issue whose pipeline names a walled deal`, async () => {
        const seen = await withUserContext(handle.db, contextOf(name), (tx) =>
          tx
            .select({ id: reportFile.id })
            .from(reportFile)
            .where(eq(reportFile.weeklyIssueId, ids.weeklyIssuePipeline)),
        );
        expect(pipelineFile).not.toBe('');
        expect(seen.map((row) => row.id)).toEqual(inside ? [pipelineFile] : []);
      });
    }
    for (const name of ACTOR_NAMES) {
      const inside = name === 'wall_member(deal_team)' || name === 'service';
      it(`${name} ${inside ? 'reads' : 'does not read'} the file of the issue whose pipeline names a walled sponsor`, async () => {
        const seen = await withUserContext(handle.db, contextOf(name), (tx) =>
          tx
            .select({ id: reportFile.id })
            .from(reportFile)
            .where(eq(reportFile.weeklyIssueId, ids.weeklyIssueSponsor)),
        );
        expect(sponsorFile).not.toBe('');
        expect(seen.map((row) => row.id)).toEqual(inside ? [sponsorFile] : []);
      });
    }
    for (const name of ACTOR_NAMES) {
      const pipeline = name !== 'platform_admin';
      it(`${name} ${pipeline ? 'reads' : 'does not read'} the file of the issue whose pipeline names open records alone`, async () => {
        const seen = await withUserContext(handle.db, contextOf(name), (tx) =>
          tx
            .select({ id: reportFile.id })
            .from(reportFile)
            .where(eq(reportFile.weeklyIssueId, ids.weeklyIssueRoles)),
        );
        expect(rolesFile).not.toBe('');
        expect(seen.map((row) => row.id)).toEqual(pipeline ? [rolesFile] : []);
      });
    }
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
