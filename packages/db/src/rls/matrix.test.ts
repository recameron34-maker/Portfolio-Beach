import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { sql } from 'drizzle-orm';
import { createTestDb } from '../testing.js';
import type { DbHandle } from '../client.js';
import { withUserContext } from '../context.js';
import { actors, contextOf, ids, loadFixture, positionAnswersAs } from './fixture.js';
import {
  ACTOR_NAMES,
  POSITION_ANSWERS,
  POSITION_COUNT_CLIENTS,
  POSITION_READS,
  READ_MATRIX,
  WRITE_MATRIX,
} from './matrix.js';
import type { ActorName } from './matrix.js';
import { expectDbRejection } from '../test-utils.js';

/**
 * Generated access-matrix tests: every actor x every table x read, and every actor x every
 * representative write, as positive and negative cases (docs/12 section 1). A change to a policy
 * must change the matrix, and the matrix is reviewed with the security checklist.
 */
describe('RLS access matrix', () => {
  let handle: DbHandle;
  beforeAll(async () => {
    handle = await createTestDb();
    await loadFixture(handle);
  });
  afterAll(async () => {
    await handle.close();
  });

  const actorByName = (name: ActorName) => {
    const a = actors.find((x) => x.name === name);
    if (!a) throw new Error(`no actor ${name}`);
    return a;
  };

  const countAs = async (name: ActorName, table: string): Promise<number> => {
    const actor = actorByName(name);
    return withUserContext(
      handle.db,
      {
        userId: actor.userId,
        roles: actor.roles,
        ...(actor.clientIds ? { clientIds: actor.clientIds } : {}),
      },
      async (tx) => {
        const r = await tx.execute<{ n: number }>(
          sql.raw(`select count(*)::int as n from ${table}`),
        );
        return r.rows[0]?.n ?? -1;
      },
    );
  };

  describe('reads', () => {
    for (const [table, expected] of Object.entries(READ_MATRIX)) {
      for (const actor of ACTOR_NAMES) {
        it(`${actor} sees ${expected[actor]} row(s) of ${table}`, async () => {
          expect(await countAs(actor, table)).toBe(expected[actor]);
        });
      }
    }

    it('an unauthenticated transaction sees nothing anywhere', async () => {
      for (const table of Object.keys(READ_MATRIX)) {
        const n = await handle.db.transaction(async (tx) => {
          await tx.execute(sql`set local role pb_app`);
          const r = await tx.execute<{ n: number }>(
            sql.raw(`select count(*)::int as n from ${table}`),
          );
          return r.rows[0]?.n ?? -1;
        });
        expect(n, table).toBe(0);
      }
    });

    it('the owner connection still sees everything (seeding and migrations run outside RLS)', async () => {
      const rows = await handle.query<{ n: number }>(
        'select count(*)::int as n from core.investment',
      );
      expect(rows[0]?.n).toBe(5);
    });
  });

  /*
   * The position of a pooled commitment (migration 0025, SEC-5.3, decision 0027). A commitment
   * that names a walled position follows that wall, and so do the notice and the cash flow keyed
   * by it, which are read through the commitment. Checked by id and not only by count; and once
   * those rows are set aside, every actor counts what they counted before the migration.
   */
  describe('a commitment under the wall of its position', () => {
    const idsAs = async (name: ActorName, query: string): Promise<string[]> => {
      const actor = actorByName(name);
      return withUserContext(
        handle.db,
        {
          userId: actor.userId,
          roles: actor.roles,
          ...(actor.clientIds ? { clientIds: actor.clientIds } : {}),
        },
        async (tx) => {
          const r = await tx.execute<{ id: string }>(sql.raw(query));
          return r.rows.map((x) => x.id);
        },
      );
    };
    const walled = ids.commitmentFundWalled;
    const INSIDE: readonly ActorName[] = ['wall_member(deal_team)', 'service'];

    for (const name of ACTOR_NAMES) {
      const inside = INSIDE.includes(name);
      it(`${name} ${inside ? 'reads' : 'does not read'} the commitment whose position is walled, its notice and its cash flow`, async () => {
        const seen = {
          position: await idsAs(
            name,
            `select id from core.investment where id = '${ids.investmentFundWalled}'`,
          ),
          commitment: await idsAs(name, `select id from core.commitment where id = '${walled}'`),
          notice: await idsAs(
            name,
            `select id from mon.capital_notice where commitment_id = '${walled}'`,
          ),
          cashFlow: await idsAs(
            name,
            `select id from mon.cash_flow where commitment_id = '${walled}'`,
          ),
        };
        expect(seen).toEqual(
          inside
            ? {
                position: [ids.investmentFundWalled],
                commitment: [walled],
                notice: [ids.capitalNoticeFundWalled],
                cashFlow: [ids.cashFlowFundWalled],
              }
            : { position: [], commitment: [], notice: [], cashFlow: [] },
        );
      });
    }

    // What each actor counted before the migration, in the order of ACTOR_NAMES: the pooled
    // commitment and the separate account of Client Beta, and the notices and flows of the two
    // positions. None of these rows names a position, so the new clause leaves each as it was.
    const BEFORE: Record<string, readonly number[]> = {
      'core.commitment where position_id is null': [1, 2, 2, 2, 1, 1, 2, 2, 1],
      'mon.capital_notice where commitment_id is null': [2, 2, 2, 2, 2, 2, 2, 3, 3],
      'mon.cash_flow where commitment_id is null': [2, 2, 2, 2, 2, 2, 2, 3, 3],
    };
    for (const [rows, expected] of Object.entries(BEFORE)) {
      ACTOR_NAMES.forEach((name, i) => {
        it(`${name} still counts ${expected[i]} row(s) of ${rows}`, async () => {
          expect(await countAs(name, rows)).toBe(expected[i]);
        });
      });
    }

    it('the pooled commitment with no position is read by every actor, as before', async () => {
      for (const name of ACTOR_NAMES)
        expect(
          await idsAs(name, `select id from core.commitment where id = '${ids.commitmentPooled}'`),
          name,
        ).toEqual([ids.commitmentPooled]);
    });
  });

  /*
   * The wall on reading a package (migration 0027, SEC-5.3, decision 0031 D17). A package is
   * read by whoever reads its client and every position its content holds; its findings follow
   * it, and so do the past images of both. Checked by id and not only by count.
   */
  describe('a package under the walls of its positions', () => {
    const context = (name: ActorName, roles?: readonly string[]) => {
      const actor = actorByName(name);
      return {
        userId: actor.userId,
        roles: (roles ?? actor.roles) as typeof actor.roles,
        ...(actor.clientIds ? { clientIds: actor.clientIds } : {}),
      };
    };
    const idsAs = async (
      name: ActorName,
      query: string,
      roles?: readonly string[],
    ): Promise<string[]> =>
      withUserContext(handle.db, context(name, roles), async (tx) => {
        const r = await tx.execute<{ id: string }>(sql.raw(query));
        return r.rows.map((x) => x.id);
      });
    const walled = ids.packageWalledA;
    const INSIDE: readonly ActorName[] = ['wall_member(deal_team)', 'service'];

    for (const name of ACTOR_NAMES) {
      const inside = INSIDE.includes(name);
      it(`${name} ${inside ? 'reads' : 'does not read'} the package that holds a walled position, nor its findings`, async () => {
        const seen = {
          package: await idsAs(name, `select id from rpt.package where id = '${walled}'`),
          findings: await idsAs(
            name,
            `select id from rpt.qa_result where package_id = '${walled}'`,
          ),
        };
        expect(seen).toEqual(
          inside
            ? { package: [walled], findings: [ids.qaResultWalledA] }
            : { package: [], findings: [] },
        );
      });
    }

    // What each actor counted before the migration, in the order of ACTOR_NAMES, once the
    // package with the walled line, the Draft, the two Approved packages of migration 0028, the
    // two Released packages of migration 0038 and the two packages of migration 0044 are set aside:
    // every line of the two packages is the open position, so the new clause leaves each count
    // as it was.
    const BEFORE: Record<string, readonly number[]> = {
      [`rpt.package where id not in ('${walled}', '${ids.packageDraftA}', '${ids.packageApprovedA}', '${ids.packageApprovedWalledA}', '${ids.packageReleasedA}', '${ids.packageReleasedWalledA}', '${ids.packageSponsorWalledA}', '${ids.packageOverrideDroppedA}')`]:
        [0, 2, 2, 2, 1, 0, 2, 2, 2],
      [`rpt.qa_result where package_id not in ('${walled}', '${ids.packageOverrideDroppedA}')`]: [
        0, 3, 3, 3, 2, 0, 3, 3, 3,
      ],
    };
    for (const [rows, expected] of Object.entries(BEFORE)) {
      ACTOR_NAMES.forEach((name, i) => {
        it(`${name} still counts ${expected[i]} row(s) of ${rows}`, async () => {
          expect(await countAs(name, rows)).toBe(expected[i]);
        });
      });
    }

    it('a package with no content is read as before: by whoever reads its client', async () => {
      const draft = `select id from rpt.package where id = '${ids.packageDraftA}'`;
      for (const name of ACTOR_NAMES)
        expect(await idsAs(name, draft), name).toEqual(
          name === 'viewer' || name === 'platform_admin' ? [] : [ids.packageDraftA],
        );
    });

    it('the history of a package is no wider than the package, and its findings likewise', async () => {
      const images = `select row_id as id from rpt.package_history where row_id = '${walled}'`;
      const findingImages = `select row_id as id from rpt.qa_result_history where row_id = '${ids.qaResultWalledA}'`;
      for (const name of ACTOR_NAMES) {
        expect(await idsAs(name, images), name).toEqual([]);
        expect(await idsAs(name, findingImages), name).toEqual([]);
      }
      // The clause hides the walled images and no others: a history reader still reads the
      // image of the open package and of the Draft, whose content is null.
      for (const name of ['operations', 'approver', 'auditor'] as const)
        expect(
          await idsAs(
            name,
            `select row_id as id from rpt.package_history where row_id in ('${ids.packageA}', '${ids.packageDraftA}') order by row_id`,
          ),
          name,
        ).toEqual([ids.packageA, ids.packageDraftA]);
      // An approver inside the wall reads both images.
      const member = 'wall_member(deal_team)';
      expect(await idsAs(member, images, ['approver'])).toEqual([walled]);
      expect(await idsAs(member, findingImages, ['approver'])).toEqual([ids.qaResultWalledA]);
    });

    it('an approver inside the wall moves the package; one outside does not', async () => {
      const move = `update rpt.package set label = 'preliminary' where id = '${walled}' returning id`;
      const attempt = withUserContext(
        handle.db,
        context('wall_member(deal_team)', ['approver']),
        async (tx) => {
          const moved = await tx.execute<{ id: string }>(sql.raw(move));
          expect(moved.rows.map((x) => x.id)).toEqual([walled]);
          throw new Rollback();
        },
      );
      await expect(attempt).rejects.toBeInstanceOf(Rollback);
      expect(await idsAs('approver', move)).toEqual([]);
    });

    it('pb.content_lines_visible fails closed: every line is a position the caller reads', async () => {
      const visible = async (name: ActorName, content: string): Promise<boolean | null> =>
        withUserContext(handle.db, context(name), async (tx) => {
          const r = await tx.execute<{ v: boolean | null }>(
            sql.raw(`select pb.content_lines_visible(${content}) as v`),
          );
          return r.rows[0]?.v ?? null;
        });
      const json = (value: unknown): string => `'${JSON.stringify(value)}'::jsonb`;
      const outside = 'investor_relations(A)';
      // Nothing to hide: no content (a Draft), the null of a history image, and no lines.
      expect(await visible(outside, 'null::jsonb')).toBe(true);
      expect(await visible(outside, json(null))).toBe(true);
      expect(await visible(outside, json({}))).toBe(true);
      expect(await visible(outside, json({ lines: [] }))).toBe(true);
      expect(await visible(outside, json({ lines: [{ ref: 'INV-0001' }] }))).toBe(true);
      // A walled line, a number that is no position, a line with no number, lines that are no list.
      const hidden = [
        { lines: [{ ref: 'INV-0001' }, { ref: 'INV-0002' }] },
        { lines: [{ ref: 'INV-9999' }] },
        { lines: [{}] },
        { lines: [{ ref: null }] },
        { lines: 'INV-0001' },
        { lines: null },
      ];
      for (const content of hidden)
        expect(await visible(outside, json(content)), JSON.stringify(content)).toBe(false);
      expect(await visible('wall_member(deal_team)', json(hidden[0]))).toBe(true);

      // The prior release is keyed by position number too, and may name a position that is no
      // longer a line: every key is a position the caller reads, or the content is not read.
      const open = [{ ref: 'INV-0001' }];
      expect(await visible(outside, json({ lines: open, priorRelease: null }))).toBe(true);
      expect(
        await visible(
          outside,
          json({ lines: open, priorRelease: { endNav: { 'INV-0001': '5' } } }),
        ),
      ).toBe(true);
      const hiddenPrior = [
        { lines: open, priorRelease: { endNav: { 'INV-0001': '5', 'INV-0002': '7' } } },
        { lines: [], priorRelease: { endNav: { 'INV-9999': null } } },
        { priorRelease: { endNav: { 'INV-0002': '7' } } },
        { lines: open, priorRelease: { endNav: ['INV-0001'] } },
        { lines: open, priorRelease: { endNav: null } },
      ];
      for (const content of hiddenPrior)
        expect(await visible(outside, json(content)), JSON.stringify(content)).toBe(false);
      expect(await visible('wall_member(deal_team)', json(hiddenPrior[0]))).toBe(true);
    });

    /*
     * The wall on a sponsor is the wall on its positions (migration 0044, SEC-5.1, SEC-5.3,
     * SEC-5.5, decision 0031 D17 as amended). The row of a position asks only its own wall, and
     * every screen reads a position with its sponsor, so a reader outside the sponsor's wall is
     * shown no such position. A package and a weekly issue follow the screens: each line's
     * sponsor is asked under the reader's own row-level security, as its position is.
     */
    describe("under an override's element in its change log", () => {
      const dropped = ids.packageOverrideDroppedA;
      const override = ids.overrideDroppedWalledA;
      const finding = ids.qaResultOverrideDroppedA;

      it('its lines alone would open it: every line is the open position, and the change log names the walled one', async () => {
        const rows = await handle.query<{ lines: string[]; elements: string[] }>(
          `select array(select line->>'ref' from jsonb_array_elements(content->'lines') line) as lines,
                  array(select entry->>'elementId' from jsonb_array_elements(change_log) entry where entry ? 'elementId') as elements
           from rpt.package where id = '${dropped}'`,
        );
        expect(rows).toEqual([{ lines: ['INV-0001'], elements: ['realization:INV-0002'] }]);
        for (const name of ACTOR_NAMES) {
          const seen = await withUserContext(handle.db, context(name), async (tx) => {
            const r = await tx.execute<{ visible: boolean }>(
              sql.raw(
                `select pb.content_lines_visible('{"lines": [{"ref": "INV-0001"}]}') as visible`,
              ),
            );
            return r.rows[0]?.visible;
          });
          expect(seen, name).toBe(true);
        }
      });

      for (const name of ACTOR_NAMES) {
        const inside = INSIDE.includes(name);
        it(`${name} ${inside ? 'reads' : 'does not read'} the package whose change log names an override on the walled position, nor that override, nor the finding that names the position`, async () => {
          const seen = {
            package: await idsAs(name, `select id from rpt.package where id = '${dropped}'`),
            override: await idsAs(name, `select id from rpt.override where id = '${override}'`),
            findings: await idsAs(
              name,
              `select id from rpt.qa_result where package_id = '${dropped}'`,
            ),
          };
          expect(seen).toEqual(
            inside
              ? { package: [dropped], override: [override], findings: [finding] }
              : { package: [], override: [], findings: [] },
          );
        });
      }

      it('the history of the package, of its override and of its finding is no wider', async () => {
        const images = {
          package: `select row_id as id from rpt.package_history where row_id = '${dropped}'`,
          override: `select row_id as id from rpt.override_history where row_id = '${override}'`,
          finding: `select row_id as id from rpt.qa_result_history where row_id = '${finding}'`,
        };
        for (const name of ACTOR_NAMES)
          for (const [what, query] of Object.entries(images))
            expect(await idsAs(name, query), `${name} ${what}`).toEqual([]);
        // A history reader inside the wall reads all three.
        const member = 'wall_member(deal_team)';
        expect(await idsAs(member, images.package, ['approver'])).toEqual([dropped]);
        expect(await idsAs(member, images.override, ['approver'])).toEqual([override]);
        expect(await idsAs(member, images.finding, ['approver'])).toEqual([finding]);
      });

      it('nobody writes into a change log the element of a position they do not read', async () => {
        const entry = (ref: string) =>
          `update rpt.package set change_log = change_log || '[{"at": "2024-08-12T09:00:00Z", "by": "${actorByName('investor_relations(A)').userId}", "override": "set", "elementId": "realization:${ref}", "value": "full"}]'::jsonb where id = '${ids.packageA}' returning id`;
        const attempt = (ref: string) =>
          withUserContext(handle.db, context('investor_relations(A)'), async (tx) => {
            const moved = await tx.execute<{ id: string }>(sql.raw(entry(ref)));
            expect(moved.rows.map((x) => x.id)).toEqual([ids.packageA]);
            throw new Rollback();
          });
        // The open position: the package stays readable to whoever wrote the entry.
        await expect(attempt('INV-0001')).rejects.toBeInstanceOf(Rollback);
        // The walled position, and the position of the walled sponsor: the new row would be one
        // its writer cannot read, and row-level security refuses it.
        await expectDbRejection(attempt('INV-0002'), /row-level security/);
        await expectDbRejection(attempt('INV-0004'), /row-level security/);
      });

      it('pb.change_log_visible fails closed: every element names a position the caller reads', async () => {
        const visible = (name: ActorName, log: string | null): Promise<boolean | undefined> =>
          withUserContext(handle.db, context(name), async (tx) => {
            const r = await tx.execute<{ visible: boolean }>(
              sql.raw(
                `select pb.change_log_visible(${log === null ? 'null' : `'${log}'::jsonb`}) as visible`,
              ),
            );
            return r.rows[0]?.visible;
          });
        const run =
          '{"at": "2025-02-07T09:00:00Z", "by": "x", "runNo": 1, "lines": 1, "findings": 0, "failed": 0}';
        const element = (id: string, move = 'set') =>
          `{"at": "2025-02-07T09:05:00Z", "by": "x", "override": "${move}", "elementId": ${id}, "value": "full"}`;
        for (const name of ACTOR_NAMES) {
          const inside = INSIDE.includes(name);
          // No log, an empty one and one of generation runs alone name no position.
          expect(await visible(name, null), name).toBe(true);
          expect(await visible(name, '[]'), name).toBe(true);
          expect(await visible(name, `[${run}, ${run}]`), name).toBe(true);
          // An element of the open position is read by every signed-in reader.
          expect(await visible(name, `[${run}, ${element('"realization:INV-0001"')}]`), name).toBe(
            true,
          );
          // An element of a walled position, set or withdrawn, wherever it sits in the log.
          for (const log of [
            `[${element('"realization:INV-0002"')}]`,
            `[${run}, ${element('"realization:INV-0001"')}, ${element('"realization:INV-0002"', 'withdraw')}, ${run}]`,
            `[${element('"realization:INV-0003"')}]`,
          ])
            expect(await visible(name, log), `${name} ${log}`).toBe(inside);
          // The position of the walled sponsor, as the lines read it.
          expect(await visible(name, `[${element('"realization:INV-0004"')}]`), name).toBe(inside);
          // Anything that is not a kind, a colon and the number of a position on record is not
          // readable, whoever asks: the system actor reads every wall and no malformed log.
          for (const log of [
            `[${element('"realization:INV-9999"')}]`,
            `[${element('"INV-0001"')}]`,
            `[${element('"realization:"')}]`,
            `[${element('null')}]`,
            `[${element('7')}]`,
            `[${element('{"ref": "INV-0001"}')}]`,
            '{"elementId": "realization:INV-0001"}',
            '"realization:INV-0001"',
          ])
            expect(await visible(name, log), `${name} ${log}`).toBe(false);
        }
      });
    });

    describe("under the wall of a position's sponsor", () => {
      const held = { package: ids.packageSponsorWalledA, issue: ids.weeklyIssueSponsorPosition };

      for (const name of ACTOR_NAMES) {
        const inside = INSIDE.includes(name);
        it(`${name} reads the row of the position of the walled sponsor and ${inside ? 'reads' : 'does not read'} its sponsor, the package that holds it and the weekly issue that holds it`, async () => {
          const seen = {
            position: await idsAs(
              name,
              `select id from core.investment where id = '${ids.investmentSponsorWalled}'`,
            ),
            sponsor: await idsAs(
              name,
              `select id from core.sponsor where id = '${ids.sponsorWalled}'`,
            ),
            // What a screen reads: the position with its sponsor.
            screen: await idsAs(
              name,
              `select i.id from core.investment i join core.sponsor s on s.id = i.sponsor_id where i.id = '${ids.investmentSponsorWalled}'`,
            ),
            package: await idsAs(name, `select id from rpt.package where id = '${held.package}'`),
            issue: await idsAs(name, `select id from rpt.weekly_issue where id = '${held.issue}'`),
          };
          expect(seen).toEqual({
            position: [ids.investmentSponsorWalled],
            sponsor: inside ? [ids.sponsorWalled] : [],
            screen: inside ? [ids.investmentSponsorWalled] : [],
            package: inside ? [held.package] : [],
            issue: inside ? [held.issue] : [],
          });
        });
      }

      it('the issue names no sponsor and no deal: its lines alone keep it inside the wall', async () => {
        const rows = await handle.query<{ sponsors: unknown; opportunities: unknown }>(
          `select content->'sponsors' as sponsors, content->'opportunities' as opportunities from rpt.weekly_issue where id = '${held.issue}'`,
        );
        expect(rows).toEqual([{ sponsors: [], opportunities: [] }]);
      });

      it('the history of the package is no wider than the package', async () => {
        const images = `select row_id as id from rpt.package_history where row_id = '${held.package}'`;
        for (const name of ACTOR_NAMES) expect(await idsAs(name, images), name).toEqual([]);
        // An approver inside the sponsor's wall reads the image.
        expect(await idsAs('wall_member(deal_team)', images, ['approver'])).toEqual([held.package]);
      });

      it('pb.content_lines_visible asks the sponsor of every line and of every position the prior release is keyed by', async () => {
        const visible = async (name: ActorName, content: unknown): Promise<boolean | null> =>
          withUserContext(handle.db, context(name), async (tx) => {
            const r = await tx.execute<{ v: boolean | null }>(
              sql.raw(`select pb.content_lines_visible('${JSON.stringify(content)}'::jsonb) as v`),
            );
            return r.rows[0]?.v ?? null;
          });
        const open = [{ ref: 'INV-0001' }];
        const hidden = [
          { lines: [{ ref: 'INV-0004' }] },
          { lines: [...open, { ref: 'INV-0004' }] },
          { lines: open, priorRelease: { endNav: { 'INV-0001': '5', 'INV-0004': '7' } } },
          { priorRelease: { endNav: { 'INV-0004': null } } },
        ];
        for (const name of ACTOR_NAMES)
          for (const content of hidden)
            expect(await visible(name, content), `${name} ${JSON.stringify(content)}`).toBe(
              INSIDE.includes(name),
            );
        // The open position's sponsor is every signed-in reader's: nothing else is hidden.
        for (const name of ACTOR_NAMES)
          expect(await visible(name, { lines: open }), name).toBe(true);
      });
    });
  });

  /*
   * The client lines of a deal (migration 0017, review finding D1-06): which lines an actor
   * reads, by id and not only by count, and that a writer reads every line it may replace, so a
   * replace of the list leaves no line behind.
   */
  describe('client lines of a deal', () => {
    const linesOfOpenOpportunity = async (name: ActorName): Promise<string[]> => {
      const actor = actorByName(name);
      return withUserContext(
        handle.db,
        {
          userId: actor.userId,
          roles: actor.roles,
          ...(actor.clientIds ? { clientIds: actor.clientIds } : {}),
        },
        async (tx) => {
          const r = await tx.execute<{ id: string }>(
            sql.raw(
              `select id from deal.allocation where opportunity_id = '${ids.opportunityOpen}' order by id`,
            ),
          );
          return r.rows.map((x) => x.id);
        },
      );
    };
    const all = [ids.allocationOpen, ids.allocationOpenClientA, ids.allocationOpenClientB];

    for (const name of [
      'deal_team',
      'operations',
      'approver',
      'auditor',
      'wall_member(deal_team)',
      'service',
    ] as const)
      it(`${name} reads the vehicle-level line and both client lines`, async () => {
        expect(await linesOfOpenOpportunity(name)).toEqual(all);
      });

    for (const name of ['viewer', 'platform_admin'] as const)
      it(`${name} reads the vehicle-level line only`, async () => {
        expect(await linesOfOpenOpportunity(name)).toEqual([ids.allocationOpen]);
      });

    it('investor relations (A) reads the vehicle-level line and the line of its client, not the other client', async () => {
      expect(await linesOfOpenOpportunity('investor_relations(A)')).toEqual([
        ids.allocationOpen,
        ids.allocationOpenClientA,
      ]);
    });

    for (const name of ['deal_team', 'operations', 'wall_member(deal_team)', 'service'] as const)
      it(`${name}, a writer, removes every line when it replaces the list: none is left that it cannot read`, async () => {
        const actor = actorByName(name);
        const attempt = withUserContext(
          handle.db,
          { userId: actor.userId, roles: actor.roles },
          async (tx) => {
            const deleted = await tx.execute<{ id: string }>(
              sql.raw(
                `delete from deal.allocation where opportunity_id = '${ids.opportunityOpen}' returning id`,
              ),
            );
            expect(deleted.rows.map((x) => x.id).sort()).toEqual(all);
            throw new Rollback();
          },
        );
        await expect(attempt).rejects.toBeInstanceOf(Rollback);
        // The owner connection, outside row-level security, still counts all three after the rollback.
        const rows = await handle.query<{ n: number }>(
          `select count(*)::int as n from deal.allocation where opportunity_id = '${ids.opportunityOpen}'`,
        );
        expect(rows[0]?.n).toBe(3);
      });

    it('the system actor reads the totals of every line, whoever the reader is', async () => {
      const actor = actorByName('service');
      const totals = await withUserContext(
        handle.db,
        { userId: actor.userId, roles: actor.roles },
        async (tx) => {
          const r = await tx.execute<{ lines: number; missing: number; received: string }>(
            sql.raw(
              `select count(*)::int as lines, (count(*) filter (where received is null))::int as missing, coalesce(sum(received), 0)::text as received from deal.allocation where opportunity_id = '${ids.opportunityOpen}'`,
            ),
          );
          return r.rows[0];
        },
      );
      expect(totals).toEqual({ lines: 3, missing: 2, received: '6000000.00' });
    });
  });

  /*
   * The count behind "every position or no package" (migration 0035, decision 0031 S11): one
   * number, the positions of the client's vehicles entered by the date, sold since or not
   * (migration 0056), counted as the owner reads the book, walled positions too. A caller entitled
   * to the client, as a package's own read
   * policy decides it, gets the number; anyone else gets null, never a row, a name or a figure.
   */
  describe("the count of a client's positions", () => {
    const SIGNATURE = 'pb.client_position_counts(uuid, date, integer)';
    const answers = (
      name: ActorName,
      onDate: string,
      clients: readonly string[],
      reads: readonly (number | null)[] = POSITION_READS,
    ) => positionAnswersAs(handle, contextOf(actorByName(name)), onDate, clients, reads);
    /** The wall member as investor relations entitled to client Alpha: on every wall of the fixture. */
    const memberAsInvestorRelations = {
      userId: ids.users.wallMember,
      roles: ['investor_relations' as const],
      clientIds: [ids.clientA],
    };
    const TRIED = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10];
    const onlyAt = (count: number) => TRIED.map((read) => read === count);

    it('answers yes or no and never a number or a row: one boolean, not a set, from a definer with the pinned search path, and the function of migration 0035 is gone', async () => {
      const rows = await handle.query<{
        args: string;
        result: string;
        set: boolean;
        secdef: boolean;
        volatile: string;
        config: string[] | null;
      }>(
        `select pg_get_function_identity_arguments(p.oid) as args, pg_get_function_result(p.oid) as result,
                p.proretset as set, p.prosecdef as secdef, p.provolatile as volatile, p.proconfig as config
         from pg_proc p join pg_namespace n on n.oid = p.pronamespace
         where n.nspname = 'pb' and p.proname = 'client_position_counts'`,
      );
      expect(rows).toEqual([
        {
          args: 'client uuid, on_date date, read integer',
          result: 'boolean',
          set: false,
          secdef: true,
          volatile: 's',
          config: ['search_path=pg_catalog, public'],
        },
      ]);
    });

    it('is executable by the role every request runs as and by no other: the grant to everyone is taken away', async () => {
      await handle.exec('create role pb_nobody nologin');
      const rows = await handle.query<{
        public_grants: number;
        app: boolean;
        nobody: boolean;
        can_see_walled_nobody: boolean;
      }>(
        `select (select count(*)::int from aclexplode(p.proacl) a where a.grantee = 0) as public_grants,
                has_function_privilege('pb_app', p.oid, 'execute') as app,
                has_function_privilege('pb_nobody', p.oid, 'execute') as nobody,
                has_function_privilege('pb_nobody', 'pb.can_see_walled(text, uuid)', 'execute') as can_see_walled_nobody
         from pg_proc p where p.oid = '${SIGNATURE}'::regprocedure and p.proacl is not null`,
      );
      // The last column shows the check can tell: a function left at the default is executable
      // by a role that was granted nothing.
      expect(rows).toEqual([
        { public_grants: 0, app: true, nobody: false, can_see_walled_nobody: true },
      ]);
    });

    for (const name of ACTOR_NAMES) {
      for (const [onDate, expected] of Object.entries(POSITION_ANSWERS[name])) {
        it(`${name} is answered ${expected.map((row) => `[${row.map(String).join(' ')}]`).join(', ')} on ${onDate} for the counts ${POSITION_READS.join(', ')}`, async () => {
          expect(await answers(name, onDate, POSITION_COUNT_CLIENTS)).toEqual(expected);
        });
      }
    }

    it('tells a caller who reads only the open position no for every count: the count on record cannot be found by trying', async () => {
      // Investor relations (A) reads one position of the vehicle held on the date; three are on
      // record. No count answers yes, not the one they read and not the one on record.
      expect(
        await countAs('investor_relations(A)', "core.investment where entry_date <= '2024-06-30'"),
      ).toBe(1);
      for (const onDate of ['2024-06-30', '2023-12-31', '2024-09-30'])
        expect(
          await answers('investor_relations(A)', onDate, [ids.clientA], TRIED),
          onDate,
        ).toEqual([TRIED.map(() => false)]);
    });

    it('answers yes to investor relations entitled to the client who are on every wall, for the count on record alone', async () => {
      const asked = (onDate: string, clients: readonly string[] = [ids.clientA]) =>
        positionAnswersAs(handle, memberAsInvestorRelations, onDate, clients, TRIED);
      expect(await asked('2024-06-30')).toEqual([onlyAt(3)]);
      expect(await asked('2023-12-31')).toEqual([onlyAt(2)]);
      // The position of the walled sponsor was entered in July 2024: four on record from then.
      expect(await asked('2024-09-30')).toEqual([onlyAt(4)]);
      // Entitled to client Alpha only: nothing about client Beta, which holds the same positions.
      expect(await asked('2024-06-30', [ids.clientB])).toEqual([TRIED.map(() => null)]);
      // The same person in the role they hold in the fixture, the deal team, is not answered.
      expect(await answers('wall_member(deal_team)', '2024-06-30', [ids.clientA], TRIED)).toEqual([
        TRIED.map(() => null),
      ]);
    });

    it('asks the wall on the sponsor of a position as the read of a package does', async () => {
      // The wall on the sponsor is moved to a wall nobody is on, as the database owner, and put
      // back after: the member of the other wall still reads the row of the sponsor's position
      // and no longer its sponsor, so a package of theirs would not hold it.
      const OTHER = 'a0000000-0000-4000-8000-0000000000f1';
      await handle.exec(`
        insert into core.wall (id, name, description) values ('${OTHER}', 'Sponsor alone', 'Nobody is on it.');
        update core.walled_record set wall_id = '${OTHER}' where entity = 'sponsor' and entity_id = '${ids.sponsorWalled}';
      `);
      try {
        expect(
          await positionAnswersAs(
            handle,
            memberAsInvestorRelations,
            '2024-09-30',
            [ids.clientA],
            TRIED,
          ),
        ).toEqual([TRIED.map(() => false)]);
        // Before the position of that sponsor was entered, the answer is as it was.
        expect(
          await positionAnswersAs(
            handle,
            memberAsInvestorRelations,
            '2024-06-30',
            [ids.clientA],
            TRIED,
          ),
        ).toEqual([onlyAt(3)]);
        // The system actor reads every wall.
        expect(await answers('service', '2024-09-30', [ids.clientA], TRIED)).toEqual([onlyAt(4)]);
      } finally {
        await handle.exec(`
          update core.walled_record set wall_id = '${ids.wall}' where entity = 'sponsor' and entity_id = '${ids.sponsorWalled}';
          delete from core.wall where id = '${OTHER}';
        `);
      }
      expect(
        await positionAnswersAs(
          handle,
          memberAsInvestorRelations,
          '2024-09-30',
          [ids.clientA],
          TRIED,
        ),
      ).toEqual([onlyAt(4)]);
    });

    it('counts a position sold long before the quarter as every other: something may still be owed for it or come in', async () => {
      // The open position and a walled one are sold, as the database owner, and put back after.
      const sold = (id: string, on: string | null) =>
        handle.exec(
          `update core.investment set exit_date = ${on === null ? 'null' : `'${on}'`}, is_active = ${on === null} where id = '${id}'`,
        );
      try {
        await sold(ids.investment1, '2023-02-10');
        await sold(ids.investmentWalled, '2023-11-30');
        // Three on record by June 2024 as before the sales, two by the end of 2023.
        expect(await answers('service', '2024-06-30', [ids.clientA], TRIED)).toEqual([onlyAt(3)]);
        expect(
          await positionAnswersAs(
            handle,
            memberAsInvestorRelations,
            '2023-12-31',
            [ids.clientA],
            TRIED,
          ),
        ).toEqual([onlyAt(2)]);
        // A walled sale stops a preparer outside its wall, however long ago it was.
        expect(await answers('investor_relations(A)', '2024-06-30', [ids.clientA], TRIED)).toEqual([
          TRIED.map(() => false),
        ]);
      } finally {
        await sold(ids.investment1, null);
        await sold(ids.investmentWalled, null);
      }
      expect(await answers('service', '2024-06-30', [ids.clientA], TRIED)).toEqual([onlyAt(3)]);
    });

    it('counts a position entered on the day asked for, and none entered after it', async () => {
      const entered = (on: string) =>
        handle.exec(
          `update core.investment set entry_date = '${on}' where id = '${ids.investment1}'`,
        );
      const [was] = await handle.query<{ day: string }>(
        `select entry_date::text as day from core.investment where id = '${ids.investment1}'`,
      );
      try {
        await entered('2024-06-30');
        expect(await answers('service', '2024-06-30', [ids.clientA], TRIED)).toEqual([onlyAt(3)]);
        await entered('2024-07-01');
        expect(await answers('service', '2024-06-30', [ids.clientA], TRIED)).toEqual([onlyAt(2)]);
      } finally {
        await entered(was!.day);
      }
      expect(await answers('service', '2024-06-30', [ids.clientA], TRIED)).toEqual([onlyAt(3)]);
    });

    it('answers no to a count that is no count, and null to an unauthenticated transaction and about a client the caller is not entitled to', async () => {
      // No count, or a negative one, is not the count on record, whoever asks.
      expect(await answers('service', '2024-06-30', [ids.clientA], [null, -1])).toEqual([
        [false, false],
      ]);
      const unauthenticated = await handle.db.transaction(async (tx) => {
        await tx.execute(sql`set local role pb_app`);
        const r = await tx.execute<{ answer: boolean | null }>(
          sql`select pb.client_position_counts(${ids.clientA}::uuid, '2024-06-30'::date, 3) as answer`,
        );
        return r.rows[0]?.answer;
      });
      expect(unauthenticated).toBeNull();
      // A client that does not exist: not one investor relations (A) is entitled to, so null; the
      // system actor is told it holds no position.
      const NO_CLIENT = '40000000-0000-4000-8000-000000000099';
      expect(await answers('investor_relations(A)', '2024-06-30', [NO_CLIENT], [0, 3])).toEqual([
        [null, null],
      ]);
      expect(await answers('service', '2024-06-30', [NO_CLIENT], [0, 3])).toEqual([[true, false]]);
    });
  });

  describe('writes', () => {
    for (const wc of WRITE_MATRIX) {
      for (const actor of ACTOR_NAMES) {
        const allowed = wc.allowed.includes(actor);
        it(`${actor} ${allowed ? 'may' : 'may not'} ${wc.name}`, async () => {
          const a = actorByName(actor);
          const attempt = withUserContext(
            handle.db,
            {
              userId: a.userId,
              roles: a.roles,
              ...(a.clientIds ? { clientIds: a.clientIds } : {}),
            },
            async (tx) => {
              if (wc.before !== undefined) await tx.execute(sql.raw(wc.before));
              const result = await tx.execute(sql.raw(wc.sql));
              // An UPDATE or DELETE that RLS filters down to zero rows is a denial, not a success.
              const affected = 'affectedRows' in result ? result.affectedRows : result.rowCount;
              if (/^(update|delete)\b/.test(wc.sql) && (affected ?? 0) === 0)
                throw new Error('row-level security hid every row (0 rows affected)');
              // Roll back so each cell starts from the same fixture.
              throw new Rollback();
            },
          );
          if (allowed) {
            await expect(attempt).rejects.toBeInstanceOf(Rollback);
          } else {
            await expectDbRejection(
              attempt,
              wc.guardSays?.[actor] ?? /row-level security|permission denied/,
            );
          }
        });
      }
    }
  });
});

class Rollback extends Error {
  constructor() {
    super('rollback');
  }
}
