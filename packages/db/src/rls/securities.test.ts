import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { sql } from 'drizzle-orm';
import { createTestDb } from '../testing.js';
import type { DbHandle } from '../client.js';
import { withUserContext } from '../context.js';
import type { Tx, UserContext } from '../context.js';
import { expectDbRejection } from '../test-utils.js';
import { actors, FIXTURE_SECURITIES, ids, loadFixture, securitiesPayload } from './fixture.js';
import { ACTOR_NAMES } from './matrix.js';
import type { ActorName } from './matrix.js';

const u = ids.users;
const SEC = FIXTURE_SECURITIES;

/** The sixteen domains of the specification (section 5.3) and decision 0035 (D2), in order. */
const DOMAINS: Record<string, readonly string[]> = {
  security_type: [
    'common',
    'preferred',
    'shareholder_loan_note',
    'convertible_note',
    'safe',
    'warrant',
    'option',
    'profits_interest',
    'other',
  ],
  preference_base: ['issue_price', 'issue_price_and_accrued', 'stated_amount'],
  participation: ['none', 'full', 'capped'],
  cap_basis: ['total', 'participation_only'],
  dividend_form: ['cash', 'pik_accrete', 'pik_shares', 'election'],
  compounding: ['none', 'monthly', 'quarterly', 'semiannual', 'annual'],
  day_count: ['actual_365', 'actual_360', 'thirty_360'],
  fractional_rule: ['round_down_cash', 'round_half_up', 'keep_fractions'],
  anti_dilution: ['none', 'full_ratchet', 'weighted_average'],
  accrued_on_conversion: ['forfeited', 'converts', 'paid'],
  conversion_numerator: ['issue_price', 'stated_amount'],
  right_type: [
    'redemption',
    'mandatory_conversion',
    'pay_to_play',
    'protective_provision',
    'board_seat',
    'pre_emptive',
    'first_refusal',
    'co_sale',
    'tag_along',
    'drag_along',
    'registration',
    'information',
    'deemed_liquidation',
    'most_favored_nation',
    'management_ratchet',
    'catch_up',
    'other_economic',
    'other',
  ],
  capital_event_kind: [
    'issuance',
    'pik_shares',
    'dividend_declared',
    'dividend_paid',
    'conversion',
    'split',
    'anti_dilution_adjustment',
    'redemption',
    'repurchase',
    'cancellation',
    'transfer',
    'option_grant',
    'option_exercise',
    'option_expiry',
    'option_forfeiture',
    'pool_change',
    'dividend_election',
    'unexplained_difference',
  ],
  movement_kind: [
    'purchase',
    'pik_shares',
    'conversion_in',
    'conversion_out',
    'split',
    'exercise_in',
    'exercise_out',
    'transfer_in',
    'transfer_out',
    'sale',
    'redemption',
    'cancellation',
  ],
  held_via: ['direct', 'vehicle'],
  holder_group: ['sponsor', 'management', 'co_investors', 'others'],
};

/**
 * Securities held in a company (migration 0040, docs/18 section 24, decision 0035): the sixteen
 * taxonomy domains in plain words; the wall of the position a record was entered through (D21),
 * read by id; the read of a securities intake file; and the guard triggers and checks that hold a
 * class, its versions and its rights to the shape promotion writes them in. The access matrix
 * (matrix.ts) holds the counts and the writes each role may make.
 */
describe('securities held in a company', () => {
  let handle: DbHandle;
  beforeAll(async () => {
    handle = await createTestDb();
    await loadFixture(handle);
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
  const idsAs = (ctx: UserContext, query: string): Promise<string[]> =>
    withUserContext(handle.db, ctx, async (tx) => {
      const r = await tx.execute<{ id: string }>(sql.raw(query));
      return r.rows.map((x) => x.id);
    });

  const values = (columns: Record<string, string>): string =>
    `(${Object.keys(columns).join(', ')}) values (${Object.values(columns).join(', ')})`;
  /** A class of the open position from its spare staged row, with columns changed. */
  const classWith = (over: Record<string, string> = {}): string =>
    `insert into mon.security_class ${values({
      investment_id: `'${ids.investment1}'`,
      portfolio_company_id: `'${ids.company1}'`,
      short_name: "'Series B Preferred'",
      security_type: "'security_type.preferred'",
      intake_row_id: `'${ids.securitiesRowSpare}'`,
      ...over,
    })}`;
  /**
   * Version 3 of the open preferred class from the spare staged row, effective from 2025 (so the
   * Current version 2 stays Current beside it), with columns changed or added.
   */
  const versionWith = (over: Record<string, string> = {}): string =>
    `insert into mon.security_class_version ${values({
      class_id: `'${ids.classPreferred}'`,
      version: '3',
      revision_reason: "'The company amended the class from 1 January 2025.'",
      investment_id: `'${ids.investment1}'`,
      portfolio_company_id: `'${ids.company1}'`,
      effective_from: "'2025-01-01'",
      name_in_documents: "'Series A Convertible Preferred Stock'",
      source_note: `'${SEC.sourceNote}'`,
      intake_row_id: `'${ids.securitiesRowSpare}'`,
      entered_by: `'${u.dealTeam}'`,
      approved_by: `'${u.operations}'`,
      approved_at: 'now()',
      ...over,
    })}`;
  /** A right with the Current version 2 of the open preferred class, with columns changed. */
  const rightWith = (over: Record<string, string> = {}): string =>
    `insert into mon.security_right ${values({
      class_version_id: `'${ids.versionPreferredV2}'`,
      investment_id: `'${ids.investment1}'`,
      portfolio_company_id: `'${ids.company1}'`,
      right_type: "'right_type.pre_emptive'",
      summary: "'May buy its share of any new issue of shares.'",
      affects_waterfall: 'false',
      sort_order: '2',
      ...over,
    })}`;
  /** A staged row in a securities file of its own, linked to a position. */
  const stagedRow = (
    rowId: string,
    status: string,
    investmentId: string = ids.investment1,
  ): string[] => {
    const fileId = rowId.replace(/^f5/, 'f6');
    return [
      `insert into stg.intake_file (id, source, file_name, content_hash, row_count, status) values ('${fileId}', 'securities_form', 'Securities form entry 2024-09-30', 'test-${rowId}', 1, 'validated')`,
      `insert into stg.intake_row (id, intake_file_id, row_no, natural_key, target_entity, payload, status) values ('${rowId}', '${fileId}', 1, 'test|${rowId}', 'security_class_version', '${securitiesPayload(investmentId, 'any')}', '${status}')`,
    ];
  };
  const supersedeV2 = `update mon.security_class_version set state = 'Superseded' where id = '${ids.versionPreferredV2}'`;
  /** The correction of version 2: version 3, of the same effective date, from the spare staged row. */
  const correctionOfV2 = versionWith({
    effective_from: `'${SEC.openEffective}'`,
    revision_reason: "'The par value was read from the wrong line.'",
  });

  describe('the taxonomy (decision 0035, D2)', () => {
    it('holds the sixteen domains of the specification, every code in plain words', async () => {
      const rows = await handle.query<{
        domain: string;
        code: string;
        label: string;
        plain_words: string | null;
      }>(
        'select domain, code, label, plain_words from core.taxonomy_term where domain = any($1) order by domain, sort_order',
        [Object.keys(DOMAINS)],
      );
      const found: Record<string, string[]> = {};
      for (const r of rows) (found[r.domain] ??= []).push(r.code);
      expect(Object.keys(found).length).toBe(16);
      for (const [domain, codes] of Object.entries(DOMAINS))
        expect(found[domain], domain).toEqual(codes.map((c) => `${domain}.${c}`));
      expect(rows.length).toBe(94);
      for (const r of rows) {
        expect(r.label.length, r.code).toBeGreaterThan(0);
        expect(r.plain_words?.length ?? 0, r.code).toBeGreaterThanOrEqual(3);
        expect(r.plain_words ?? '', r.code).not.toMatch(/\u2014/);
      }
    });

    it('leaves the domains before it without plain words', async () => {
      const [before] = await handle.query<{ terms: number; worded: number }>(
        'select count(*)::int as terms, (count(*) filter (where plain_words is not null))::int as worded from core.taxonomy_term where domain <> all($1)',
        [Object.keys(DOMAINS)],
      );
      expect(before?.terms).toBeGreaterThan(0);
      expect(before?.worded).toBe(0);
    });
  });

  describe('the wall of the position a record was entered through (D21, SEC-5.3, SEC-5.4)', () => {
    const OPEN = {
      classes: [ids.classPreferred, ids.classCommon],
      versions: [ids.versionPreferredV1, ids.versionPreferredV2, ids.versionCommon],
      rights: [ids.rightPreferred],
    };
    const WALLED = {
      classes: [ids.classWalledPreferred],
      versions: [ids.versionWalledPreferred],
      rights: [ids.rightWalledPreferred],
    };
    const NOTHING = { classes: [], versions: [], rights: [] };
    const read = async (ctx: UserContext) => ({
      classes: await idsAs(ctx, 'select id from mon.security_class order by id'),
      versions: await idsAs(ctx, 'select id from mon.security_class_version order by id'),
      rights: await idsAs(ctx, 'select id from mon.security_right order by id'),
    });
    const sorted = (x: { classes: string[]; versions: string[]; rights: string[] }) => ({
      classes: [...x.classes].sort(),
      versions: [...x.versions].sort(),
      rights: [...x.rights].sort(),
    });
    const both = sorted({
      classes: [...OPEN.classes, ...WALLED.classes],
      versions: [...OPEN.versions, ...WALLED.versions],
      rights: [...OPEN.rights, ...WALLED.rights],
    });

    for (const name of ACTOR_NAMES) {
      const expected =
        name === 'viewer' || name === 'investor_relations(A)' || name === 'platform_admin'
          ? NOTHING
          : name === 'wall_member(deal_team)' || name === 'service'
            ? both
            : sorted(OPEN);
      it(`${name} reads ${expected === NOTHING ? 'no record' : expected === both ? 'the records of both positions' : 'the records of the open position and none of the walled one'}`, async () => {
        expect(await read(contextOf(name))).toEqual(expected);
      });
    }

    it('the same company is held by both positions, and the same name is a class of each', async () => {
      const rows = await handle.query<{ investment_id: string; company: string }>(
        "select investment_id, portfolio_company_id as company from mon.security_class where short_name = 'Series A Preferred' order by investment_id",
      );
      expect(rows).toEqual([
        { investment_id: ids.investment1, company: ids.company1 },
        { investment_id: ids.investmentSharedWalled, company: ids.company1 },
      ]);
    });

    it('the history of a record is no wider than the record', async () => {
      const images = async (ctx: UserContext) => ({
        classes: await idsAs(
          ctx,
          'select distinct row_id as id from mon.security_class_history order by 1',
        ),
        versions: await idsAs(
          ctx,
          'select distinct row_id as id from mon.security_class_version_history order by 1',
        ),
        rights: await idsAs(
          ctx,
          'select distinct row_id as id from mon.security_right_history order by 1',
        ),
      });
      for (const name of ACTOR_NAMES)
        expect(await images(contextOf(name)), name).toEqual(
          name === 'operations' || name === 'approver' || name === 'auditor'
            ? sorted(OPEN)
            : NOTHING,
        );
      // An approver inside the wall reads the images of both positions.
      expect(await images(contextOf('wall_member(deal_team)', ['approver']))).toEqual(both);
    });
  });

  describe('a securities intake file (the read policy of stg.intake_file)', () => {
    const FILES = [
      ids.intakeFile,
      ids.securitiesFileOpen,
      ids.securitiesFileWalled,
      ids.securitiesFileRefused,
    ];
    const files = `select id from stg.intake_file where id in (${FILES.map((f) => `'${f}'`).join(', ')}) order by id`;

    it('is read by a reviewer who reads one of its rows, and a refused one with no row by nobody', async () => {
      for (const name of ACTOR_NAMES) {
        const expected =
          name === 'viewer' || name === 'investor_relations(A)' || name === 'platform_admin'
            ? []
            : name === 'wall_member(deal_team)' || name === 'service'
              ? [ids.intakeFile, ids.securitiesFileOpen, ids.securitiesFileWalled]
              : [ids.intakeFile, ids.securitiesFileOpen];
        expect(await idsAs(contextOf(name), files), name).toEqual([...expected].sort());
      }
      // The owner, outside row-level security, holds all four.
      expect((await handle.query<{ id: string }>(files)).map((r) => r.id)).toEqual(
        [...FILES].sort(),
      );
    });

    it('an accounting file with no row is read at once, a securities file once a row of it is', async () => {
      const accounting = 'f5000000-0000-4000-8000-0000000000a1';
      const securities = 'f5000000-0000-4000-8000-0000000000a2';
      const insertFile = (id: string, source: string): string =>
        `insert into stg.intake_file (id, source, file_name, content_hash) values ('${id}', '${source}', 'Fixture file ${id}', 'hash-${id}')`;
      const insertRow = (rowNo: number, investmentId: string, number: string): string =>
        `insert into stg.intake_row (intake_file_id, row_no, natural_key, target_entity, payload, status) values ('${securities}', ${rowNo}, 'test|${number}', 'security_class_version', '${securitiesPayload(investmentId, number)}', 'new')`;
      const operations = contextOf('operations');
      await expect(
        withUserContext(handle.db, operations, async (tx) => {
          const seen = async (id: string): Promise<string[]> =>
            (
              await tx.execute<{ id: string }>(
                sql.raw(`select id from stg.intake_file where id = '${id}'`),
              )
            ).rows.map((r) => r.id);
          await tx.execute(sql.raw(insertFile(accounting, 'accounting')));
          expect(await seen(accounting)).toEqual([accounting]);
          await tx.execute(sql.raw(insertFile(securities, 'securities_form')));
          expect(await seen(securities)).toEqual([]);
          // A row of the walled position is no row this reader reads.
          await tx.execute(sql.raw(insertRow(1, ids.investmentSharedWalled, 'INV-0004')));
          expect(await seen(securities)).toEqual([]);
          await tx.execute(sql.raw(insertRow(2, ids.investment1, 'INV-0001')));
          expect(await seen(securities)).toEqual([securities]);
          throw new Rollback();
        }),
      ).rejects.toBeInstanceOf(Rollback);
      // A securities file inserted with nothing to read in it cannot be returned to its writer.
      await refused(
        operations,
        /row-level security/,
        `${insertFile(securities, 'securities_template')} returning id`,
      );
    });
  });

  describe('the life of a class version (docs/18 section 24)', () => {
    const approver = () => contextOf('approver');
    const service = () => contextOf('service');
    const withdraw = (id: string, reason = "'Entered through the wrong position.'"): string =>
      `update mon.security_class_version set state = 'Withdrawn', withdrawn_reason = ${reason} where id = '${id}'`;

    it('a Current version refuses every edit but superseding and withdrawing', async () => {
      await refused(
        'owner',
        /a Current security class version changes only by being superseded or withdrawn/,
        `update mon.security_class_version set conversion_price = 9 where id = '${ids.versionPreferredV2}'`,
      );
      await refused(
        'owner',
        /changes its state and withdrawn reason and nothing else/,
        `update mon.security_class_version set state = 'Withdrawn', withdrawn_reason = 'Wrong class.', conversion_price = 9 where id = '${ids.versionPreferredV2}'`,
      );
      await refused(
        'owner',
        /changes its state and withdrawn reason and nothing else/,
        `${supersedeV2.replace(' where', ", effective_from = '2022-03-16' where")}`,
      );
      // The role every request runs as may change the state and the reason and nothing else.
      await refused(
        approver(),
        /permission denied/,
        `update mon.security_class_version set name_in_documents = 'Series A Preferred' where id = '${ids.versionPreferredV2}'`,
      );
    });

    it('an approver withdraws a Current version with a reason, and its history records it', async () => {
      await expect(
        withUserContext(handle.db, approver(), async (tx) => {
          const moved = await tx.execute<{ id: string }>(
            sql.raw(`${withdraw(ids.versionCommon)} returning id`),
          );
          expect(moved.rows.map((r) => r.id)).toEqual([ids.versionCommon]);
          const image = await tx.execute<{ state: string; reason: string }>(
            sql.raw(
              `select row_image->>'state' as state, row_image->>'withdrawn_reason' as reason from mon.security_class_version_history where row_id = '${ids.versionCommon}' and op = 'UPDATE'`,
            ),
          );
          expect(image.rows).toEqual([
            { state: 'Withdrawn', reason: 'Entered through the wrong position.' },
          ]);
          throw new Rollback();
        }),
      ).rejects.toBeInstanceOf(Rollback);
      await refused(
        approver(),
        /withdrawn_reason_when_withdrawn/,
        `update mon.security_class_version set state = 'Withdrawn' where id = '${ids.versionCommon}'`,
      );
      await refused(approver(), /withdrawn_reason_check/, withdraw(ids.versionCommon, "'No'"));
    });

    it('a Superseded or Withdrawn version never changes again, whoever asks', async () => {
      await refused(
        approver(),
        /is Superseded and never changes/,
        withdraw(ids.versionPreferredV1),
      );
      await refused(
        'owner',
        /is Superseded and never changes/,
        `update mon.security_class_version set state = 'Current' where id = '${ids.versionPreferredV1}'`,
      );
      await refused(
        approver(),
        /is Withdrawn and never changes/,
        withdraw(ids.versionCommon),
        withdraw(ids.versionCommon, "'Entered twice.'"),
      );
      await refused(
        'owner',
        /is Withdrawn and never changes/,
        withdraw(ids.versionCommon),
        `update mon.security_class_version set state = 'Superseded' where id = '${ids.versionCommon}'`,
      );
    });

    it('a version is superseded only by a later version of its class and effective date, in the same transaction', async () => {
      const now = 'set constraints all immediate';
      await refused(service(), /superseded only by a later version/, supersedeV2, now);
      // A later version of another effective date replaces nothing.
      await refused(
        service(),
        /superseded only by a later version/,
        supersedeV2,
        versionWith(),
        now,
      );
      await allowed(service(), supersedeV2, correctionOfV2, now);
      // Written at the commit too: a supersession alone does not commit, and leaves the version Current.
      await expectDbRejection(
        handle.db.transaction(async (tx) => {
          await tx.execute(sql.raw(supersedeV2));
        }),
        /superseded only by a later version/,
      );
      const [v2] = await handle.query<{ state: string }>(
        `select state from mon.security_class_version where id = '${ids.versionPreferredV2}'`,
      );
      expect(v2?.state).toBe('Current');
      // Two Current versions of one class and effective date are never kept.
      await refused('owner', /security_class_version_current_idx/, correctionOfV2);
    });

    it('a version starts Current, numbered after the versions of its class before it', async () => {
      await refused(
        'owner',
        /a security class version starts Current/,
        versionWith({ state: "'Withdrawn'", withdrawn_reason: "'Entered twice.'" }),
      );
      await refused(
        'owner',
        /version 3 of a class follows version 2/,
        versionWith({ version: '2' }),
      );
      await refused(
        'owner',
        /version 3 of a class follows version 2/,
        versionWith({ version: '4' }),
      );
      await allowed('owner', versionWith());
    });

    it('the first version of a class comes from the staged row its class was made from', async () => {
      const other = 'f5000000-0000-4000-8000-0000000000b1';
      const newClass = 'f5000000-0000-4000-8000-0000000000b2';
      const first = (row: string): string =>
        versionWith({
          class_id: `'${newClass}'`,
          version: '1',
          revision_reason: 'null',
          intake_row_id: `'${row}'`,
        });
      await refused(
        'owner',
        /the first version of a class comes from the staged row its class was made from/,
        ...stagedRow(other, 'approved'),
        classWith({ id: `'${newClass}'` }),
        first(other),
      );
      await allowed('owner', classWith({ id: `'${newClass}'` }), first(ids.securitiesRowSpare));
    });
  });

  describe('what a record is entered through, and where it comes from (D1, D21)', () => {
    it('a position of company securities: a co-investment or a continuation vehicle, never a fund commitment', async () => {
      await refused(
        'owner',
        /securities are recorded through a co-investment or a continuation vehicle, not a position of deal_type\.primary_fund/,
        classWith({
          investment_id: `'${ids.investmentFundWalled}'`,
          portfolio_company_id: `'${ids.companyFundStandIn}'`,
        }),
      );
      for (const dealType of ['deal_type.cv_single_asset', 'deal_type.cv_multi_asset']) {
        const cv = 'f5000000-0000-4000-8000-0000000000c1';
        const row = 'f5000000-0000-4000-8000-0000000000c2';
        await allowed(
          'owner',
          `insert into core.investment (id, investment_number, vehicle_id, portfolio_company_id, sponsor_fund_id, sponsor_id, deal_type, entry_date) values ('${cv}', 'INV-0005', '${ids.vehicle}', '${ids.company2}', '${ids.sponsorFund}', '${ids.sponsor}', '${dealType}', '2024-09-30')`,
          ...stagedRow(row, 'approved', cv),
          classWith({
            investment_id: `'${cv}'`,
            portfolio_company_id: `'${ids.company2}'`,
            intake_row_id: `'${row}'`,
          }),
        );
      }
    });

    it('names the company of its position, and the position of its class or class version', async () => {
      await refused(
        'owner',
        /a securities record names the company of the position it was entered through/,
        classWith({ portfolio_company_id: `'${ids.company2}'` }),
      );
      await refused(
        'owner',
        /a class version is entered through the position of its class/,
        versionWith({
          class_id: `'${ids.classCommon}'`,
          version: '2',
          investment_id: `'${ids.investmentSharedWalled}'`,
          intake_row_id: `'${ids.securitiesRowWalledSpare}'`,
        }),
      );
      await refused(
        'owner',
        /the underlying class of a class version is a class of the same position/,
        versionWith({ underlying_class_id: `'${ids.classWalledPreferred}'` }),
      );
      await allowed('owner', versionWith({ underlying_class_id: `'${ids.classCommon}'` }));
      await refused(
        'owner',
        /a right is entered through the position of its class version/,
        rightWith({ investment_id: `'${ids.investmentSharedWalled}'` }),
      );
    });

    it('comes from an approved staged row of a securities intake, linked to its own position', async () => {
      await refused(
        'owner',
        /a securities record comes from a staged row of a securities intake, not of accounting/,
        classWith({ intake_row_id: `'${ids.intakeRowVisible}'` }),
      );
      await refused(
        'owner',
        /a securities record comes from a staged row of the position it is entered through/,
        classWith({ intake_row_id: `'${ids.securitiesRowWalledSpare}'` }),
      );
      const validated = 'f5000000-0000-4000-8000-0000000000d1';
      await refused(
        'owner',
        /a securities record comes from an approved staged row, not one that is validated/,
        ...stagedRow(validated, 'validated'),
        classWith({ intake_row_id: `'${validated}'` }),
      );
      // One staged row is one record.
      await refused(
        'owner',
        /security_class_version_intake_row_id_key/,
        versionWith({ intake_row_id: `'${ids.securitiesRowCommon}'` }),
      );
    });

    it('a right is written with a Current version, and nothing is changed or deleted', async () => {
      await refused(
        'owner',
        /a right is written with a Current class version, not a Superseded one/,
        rightWith({ class_version_id: `'${ids.versionPreferredV1}'` }),
      );
      await allowed('owner', rightWith());
      for (const [statement, pattern] of [
        [
          `update mon.security_class set short_name = 'Preferred A' where id = '${ids.classPreferred}'`,
          /rows in security_class are immutable \(UPDATE\)/,
        ],
        [
          `delete from mon.security_class where id = '${ids.classCommon}'`,
          /rows in security_class are immutable \(DELETE\)/,
        ],
        [
          `delete from mon.security_class_version where id = '${ids.versionPreferredV1}'`,
          /rows in security_class_version are immutable \(DELETE\)/,
        ],
        [
          `update mon.security_right set summary = 'Receives the accounts once a year.' where id = '${ids.rightPreferred}'`,
          /rows in security_right are immutable \(UPDATE\)/,
        ],
        [
          `delete from mon.security_right where id = '${ids.rightPreferred}'`,
          /rows in security_right are immutable \(DELETE\)/,
        ],
      ] as const)
        await refused('owner', pattern, statement);
    });

    it('a short name is unique within its position, ignoring case, and kept trimmed', async () => {
      await refused(
        'owner',
        /security_class_name_idx/,
        classWith({ short_name: "'series a PREFERRED'" }),
      );
      await refused(
        'owner',
        /short_name_check/,
        classWith({ short_name: "' Series B Preferred'" }),
      );
    });
  });

  describe('the checks of a version: ranges and the pairs present together (structural only)', () => {
    const CASES: [string, Record<string, string>, RegExp][] = [
      ['a revision has a reason', { revision_reason: 'null' }, /revision_reason_from_version_2/],
      [
        'a Current version has no withdrawn reason',
        { withdrawn_reason: "'Not withdrawn.'" },
        /withdrawn_reason_when_withdrawn/,
      ],
      [
        'votes as converted leaves votes per share empty',
        { votes_as_converted: 'true', votes_per_share: '1' },
        /votes_as_converted_or_per_share/,
      ],
      [
        'a stated base has its amount',
        { preference_base: "'preference_base.stated_amount'" },
        /stated_amount_with_stated_base/,
      ],
      [
        'an amount is stated only with a stated base',
        { preference_base: "'preference_base.issue_price'", preference_stated_amount: '10' },
        /stated_amount_with_stated_base/,
      ],
      [
        'a capped participation has its multiple',
        { participation: "'participation.capped'", participation_cap_basis: "'cap_basis.total'" },
        /cap_multiple_when_capped/,
      ],
      [
        'a capped participation has its basis',
        { participation: "'participation.capped'", participation_cap_multiple: '3' },
        /cap_basis_when_capped/,
      ],
      [
        'a cap only with a capped participation',
        { participation: "'participation.full'", participation_cap_multiple: '3' },
        /cap_multiple_when_capped/,
      ],
      [
        'an election has its default',
        { dividend_form: "'dividend_form.election'" },
        /election_default_with_election/,
      ],
      [
        'a default is never itself an election',
        {
          dividend_form: "'dividend_form.election'",
          dividend_election_default: "'dividend_form.election'",
        },
        /dividend_election_default_check/,
      ],
      [
        'the first compounding comes after the accrual starts',
        { accrual_start_date: "'2025-01-01'", first_compounding_date: "'2025-01-01'" },
        /first_compounding_after_accrual_start/,
      ],
      [
        'a conversion price or a stated ratio, never both',
        { conversion_price: '10', conversion_ratio_stated: '1' },
        /conversion_price_or_ratio/,
      ],
      [
        'the underlying class is another class',
        { underlying_class_id: `'${ids.classPreferred}'` },
        /underlying_is_another_class/,
      ],
      ['a document or a note (SEC-9.4)', { source_note: 'null' }, /document_or_note/],
      [
        'a reading names its run, prompt and model together',
        { extraction_run_id: `'${ids.extractionRunOpen}'` },
        /reading_all_or_none/,
      ],
      [
        'everyone who changed the row is a person',
        { changed_by: `array['${u.operations2}', null]::uuid[]` },
        /changed_by_names_people/,
      ],
      [
        'the approver did not enter the row (SEC-5.6)',
        { approved_by: `'${u.dealTeam}'` },
        /approver_is_not_maker/,
      ],
      [
        'the approver did not change the row (SEC-5.6)',
        { changed_by: `array['${u.operations}']::uuid[]` },
        /approver_is_not_maker/,
      ],
      ['US dollars only', { currency: "'EUR'" }, /currency_check/],
      ['a discount below one', { discount_rate: '1' }, /discount_rate_check/],
      ['a rank from one', { seniority_rank: '0' }, /seniority_rank_check/],
      ['a code of its own domain', { participation: "'compounding.none'" }, /participation_check/],
      ['a code that exists', { day_count: "'day_count.actual_366'" }, /foreign key/],
    ];
    for (const [rule, over, pattern] of CASES)
      it(rule, async () => {
        await refused('owner', pattern, versionWith(over));
      });

    it('a version with every pair given together is recorded', async () => {
      await allowed(
        'owner',
        versionWith({
          preference_base: "'preference_base.stated_amount'",
          preference_stated_amount: '12.5',
          participation: "'participation.capped'",
          participation_cap_multiple: '3',
          participation_cap_basis: "'cap_basis.total'",
          dividend_form: "'dividend_form.election'",
          dividend_election_default: "'dividend_form.pik_shares'",
          accrual_start_date: "'2025-01-01'",
          first_compounding_date: "'2025-12-31'",
          votes_as_converted: 'true',
          conversion_ratio_stated: '1',
          extraction_run_id: `'${ids.extractionRunOpen}'`,
          prompt_version: "'1'",
          model_id: "'mock'",
          changed_by: `array['${u.operations2}']::uuid[]`,
        }),
      );
    });
  });
});

class Rollback extends Error {
  constructor() {
    super('rollback');
  }
}
