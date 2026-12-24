import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { sql } from 'drizzle-orm';
import { createTestDb } from '../testing.js';
import type { DbHandle } from '../client.js';
import { asSystemActor, withUserContext } from '../context.js';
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
 * Securities held in a company (migrations 0060 to 0062, docs/18 section 24, decision 0035): the
 * sixteen taxonomy domains in plain words; the wall of the position a record was entered through
 * (D21), read by id; the read of a securities intake file; and the guard triggers and checks that
 * hold a class, its versions and its rights, a capitalization table, its lines and a capital event,
 * a holding movement and a share of a vehicle, and a person's word on the list of classes, to the
 * shape promotion writes them in. The access matrix (matrix.ts) holds the counts and the writes
 * each role may make.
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
  const NEW_RIGHT = 'f7000000-0000-4000-8000-0000000000f4';
  /** A second right of the open preferred class from the spare staged row, with columns changed. */
  const rightWith = (over: Record<string, string> = {}): string =>
    `insert into mon.security_right ${values({
      ...firstVersion(NEW_RIGHT),
      security_class_id: `'${ids.classPreferred}'`,
      right_type: "'right_type.pre_emptive'",
      summary: "'May buy its share of any new issue of shares.'",
      affects_waterfall: 'false',
      ...over,
    })}`;
  /** A staged row in a file of its own, with its payload as JSON text. */
  const stagedIn = (rowId: string, source: string, status: string, payload: string): string[] => {
    const fileId = rowId.replace(/^f7/, 'f8');
    return [
      `insert into stg.intake_file (id, source, file_name, content_hash, row_count, status) values ('${fileId}', '${source}', 'Securities form entry 2024-09-30', 'test-${rowId}', 1, 'validated')`,
      `insert into stg.intake_row (id, intake_file_id, row_no, natural_key, target_entity, payload, status) values ('${rowId}', '${fileId}', 1, 'test|${rowId}', 'security_class_version', '${payload}', '${status}')`,
    ];
  };
  /** A staged row in a securities file of its own, linked to a position. */
  const stagedRow = (
    rowId: string,
    status: string,
    investmentId: string = ids.investment1,
  ): string[] => stagedIn(rowId, 'securities_form', status, securitiesPayload(investmentId, 'any'));
  const supersedeV2 = `update mon.security_class_version set state = 'Superseded' where id = '${ids.versionPreferredV2}'`;
  /** The correction of version 2: version 3, of the same effective date, from the spare staged row. */
  const correctionOfV2 = versionWith({
    effective_from: `'${SEC.openEffective}'`,
    revision_reason: "'The par value was read from the wrong line.'",
  });
  /**
   * A first version of a record of migrations 0061 and 0062: its own record key, from the spare
   * staged row of the open position.
   */
  const firstVersion = (id: string): Record<string, string> => ({
    id: `'${id}'`,
    record_key: `'${id}'`,
    version: '1',
    investment_id: `'${ids.investment1}'`,
    portfolio_company_id: `'${ids.company1}'`,
    source_note: `'${SEC.sourceNote}'`,
    intake_row_id: `'${ids.securitiesRowSpare}'`,
    entered_by: `'${u.dealTeam}'`,
    approved_by: `'${u.operations}'`,
    approved_at: 'now()',
  });
  /** The checks the records of migrations 0061 and 0062 share, each with columns that break it. */
  const SHARED: [string, Record<string, string>, RegExp][] = [
    [
      'a later version has a reason',
      { record_key: "'f7000000-0000-4000-8000-0000000000f5'", version: '2' },
      /revision_reason_from_version_2/,
    ],
    [
      'a Current version has no withdrawn reason',
      { withdrawn_reason: "'Not withdrawn.'" },
      /withdrawn_reason_when_withdrawn/,
    ],
    ['a document or a note (SEC-9.4)', { source_note: 'null' }, /document_or_note/],
    ['a page from one', { source_page: '0' }, /source_page_check/],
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
  ];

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

    const NEW_FILE = 'f7000000-0000-4000-8000-0000000000a2';
    const insertFile = (id: string, source: string): string =>
      `insert into stg.intake_file (id, source, file_name, content_hash) values ('${id}', '${source}', 'Fixture file ${id}', 'hash-${id}')`;
    /** A staged row in a file, with its payload as JSON text. */
    const rowIn = (file: string, payload: string, rowNo = 90): string =>
      `insert into stg.intake_row (intake_file_id, row_no, natural_key, target_entity, payload, status) values ('${file}', ${rowNo}, 'test|${file}|${rowNo}', 'security_class_version', '${payload}', 'new')`;
    const OPEN_ROW = securitiesPayload(ids.investment1, 'INV-0001');
    const WALLED_ROW = securitiesPayload(ids.investmentSharedWalled, 'INV-0005');
    const moveSpareTo = (file: string): string =>
      `update stg.intake_row set intake_file_id = '${file}', row_no = 90 where id = '${ids.securitiesRowSpare}'`;

    it('an accounting file with no row is read at once, a securities file once a row of it is', async () => {
      const accounting = 'f7000000-0000-4000-8000-0000000000a1';
      const walledFile = 'f7000000-0000-4000-8000-0000000000a3';
      const operations = contextOf('operations');
      await expect(
        withUserContext(handle.db, operations, async (tx) => {
          const seen = async (id: string): Promise<string[]> =>
            (
              await tx.execute<{ id: string }>(
                sql.raw(`select id from stg.intake_file where id = '${id}'`),
              )
            ).rows.map((r) => r.id);
          const asService = (statement: string): Promise<void> =>
            asSystemActor(tx, async (stx) => {
              await stx.execute(sql.raw(statement));
            });
          await tx.execute(sql.raw(insertFile(accounting, 'accounting')));
          expect(await seen(accounting)).toEqual([accounting]);
          // The system actor stages a securities intake (decision 0035): the file, then its rows.
          await asService(insertFile(NEW_FILE, 'securities_form'));
          await asService(insertFile(walledFile, 'securities_form'));
          expect(await seen(NEW_FILE)).toEqual([]);
          // A row of the walled position is no row this reader reads.
          await asService(rowIn(walledFile, WALLED_ROW, 1));
          expect(await seen(walledFile)).toEqual([]);
          await asService(rowIn(NEW_FILE, OPEN_ROW, 1));
          expect(await seen(NEW_FILE)).toEqual([NEW_FILE]);
          throw new Rollback();
        }),
      ).rejects.toBeInstanceOf(Rollback);
      // A securities file inserted with nothing to read in it cannot be returned to its writer.
      await refused(
        operations,
        /row-level security/,
        `${insertFile(NEW_FILE, 'securities_template')} returning id`,
      );
    });

    it('takes no row from anyone who does not read it, so no row opens it to them (SEC-5.3)', async () => {
      const operations = contextOf('operations');
      // Unlinked, of the open position or of the walled one: the walled file takes none of theirs.
      for (const payload of ['{}', OPEN_ROW, WALLED_ROW])
        await refused(operations, /row-level security/, rowIn(ids.securitiesFileWalled, payload));
      // Nor does a row of theirs move into it, from either role that updates staged rows.
      await refused(operations, /row-level security/, moveSpareTo(ids.securitiesFileWalled));
      await refused(
        contextOf('deal_team'),
        /row-level security/,
        moveSpareTo(ids.securitiesFileWalled),
      );
      // The walled file still reads as nothing to them; inside the wall, operations writes to it.
      expect(
        await idsAs(
          operations,
          `select id from stg.intake_file where id = '${ids.securitiesFileWalled}'`,
        ),
      ).toEqual([]);
      await allowed(operations, rowIn(ids.securitiesFileOpen, OPEN_ROW));
      await allowed(
        contextOf('wall_member(deal_team)', ['operations']),
        rowIn(ids.securitiesFileWalled, WALLED_ROW),
      );
      // An accounting file is every reviewer's, and its rows need no link.
      await allowed(operations, rowIn(ids.intakeFile, '{}'));
    });

    it("holds one position's rows, each naming it, whoever writes them", async () => {
      const service = contextOf('service');
      const insider = contextOf('wall_member(deal_team)', ['operations']);
      // A row that names no position is every reviewer's, and would open its file to them.
      for (const [ctx, file] of [
        [service, ids.securitiesFileOpen],
        [insider, ids.securitiesFileWalled],
      ] as const)
        await refused(ctx, /names the position it was filed for/, rowIn(file, '{}'));
      await refused(
        service,
        /names the position it was filed for/,
        `update stg.intake_row set payload = '{}' where id = '${ids.securitiesRowSpare}'`,
      );
      // A row of another position would open the file to that position's readers.
      await refused(
        service,
        /holds the rows of one position/,
        rowIn(ids.securitiesFileWalled, OPEN_ROW),
      );
      await refused(
        insider,
        /holds the rows of one position/,
        rowIn(ids.securitiesFileOpen, WALLED_ROW),
      );
      await refused(
        service,
        /holds the rows of one position/,
        `update stg.intake_row set payload = '${WALLED_ROW}' where id = '${ids.securitiesRowSpare}'`,
      );
      await refused(
        service,
        /holds the rows of one position/,
        moveSpareTo(ids.securitiesFileWalled),
      );
      // Two positions in one new file, in one statement.
      await refused(
        service,
        /holds the rows of one position/,
        insertFile(NEW_FILE, 'securities_reading'),
        `${rowIn(NEW_FILE, OPEN_ROW, 1)}, ('${NEW_FILE}', 2, 'test|two', 'security_class_version', '${WALLED_ROW}', 'new')`,
      );
      await allowed(
        service,
        insertFile(NEW_FILE, 'securities_reading'),
        `${rowIn(NEW_FILE, OPEN_ROW, 1)}, ('${NEW_FILE}', 2, 'test|two', 'security_class_version', '${OPEN_ROW}', 'new')`,
      );
    });

    it('a blind update reaches no securities file its writer does not read (SEC-5.3)', async () => {
      const findings = (tx: Tx) =>
        asSystemActor(tx, async (stx) =>
          Object.fromEntries(
            (
              await stx.execute<{ id: string; findings: unknown }>(
                sql.raw(
                  `select id, findings from stg.intake_file where id in ('${ids.securitiesFileOpen}', '${ids.securitiesFileWalled}')`,
                ),
              )
            ).rows.map((r) => [r.id, r.findings]),
          ),
        );
      for (const name of ['operations', 'deal_team'] as const)
        await expect(
          withUserContext(handle.db, contextOf(name), async (tx) => {
            const before = await findings(tx);
            await tx.execute(
              sql.raw(`update stg.intake_file set findings = '[{"code": "TEST-01"}]'::jsonb`),
            );
            const after = await findings(tx);
            expect(after[ids.securitiesFileOpen], name).toEqual([{ code: 'TEST-01' }]);
            expect(after[ids.securitiesFileWalled], name).toEqual(before[ids.securitiesFileWalled]);
            throw new Rollback();
          }),
        ).rejects.toBeInstanceOf(Rollback);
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

    it('a version is superseded only by a later version of its class, in the same transaction', async () => {
      const now = 'set constraints all immediate';
      await refused(service(), /superseded only by a later version/, supersedeV2, now);
      // One that was there before says nothing of it.
      await refused(
        'owner',
        /superseded only by a later version/,
        versionWith({ created_at: "'2025-01-02'" }),
        supersedeV2,
        now,
      );
      await allowed(service(), supersedeV2, correctionOfV2, now);
      // The effective date may be what was wrong: the correction then has another.
      await allowed(service(), supersedeV2, versionWith(), now);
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
      const other = 'f7000000-0000-4000-8000-0000000000b1';
      const newClass = 'f7000000-0000-4000-8000-0000000000b2';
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
        const cv = 'f7000000-0000-4000-8000-0000000000c1';
        const row = 'f7000000-0000-4000-8000-0000000000c2';
        await allowed(
          'owner',
          `insert into core.investment (id, investment_number, vehicle_id, portfolio_company_id, sponsor_fund_id, sponsor_id, deal_type, entry_date) values ('${cv}', 'INV-0006', '${ids.vehicle}', '${ids.company2}', '${ids.sponsorFund}', '${ids.sponsor}', '${dealType}', '2024-09-30')`,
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
        /the class of a right is a class of the position it is entered through/,
        rightWith({
          investment_id: `'${ids.investmentSharedWalled}'`,
          intake_row_id: `'${ids.securitiesRowWalledSpare}'`,
        }),
      );
    });

    it('comes from an approved staged row of a securities intake, linked to its own position', async () => {
      await refused(
        'owner',
        /a securities record comes from a staged row of a securities intake or of the book, not of accounting/,
        classWith({ intake_row_id: `'${ids.intakeRowVisible}'` }),
      );
      await refused(
        'owner',
        /a securities record comes from a staged row of the position it is entered through/,
        classWith({ intake_row_id: `'${ids.securitiesRowWalledSpare}'` }),
      );
      const validated = 'f7000000-0000-4000-8000-0000000000d1';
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

    it('a class is corrected in its name and its type, and nothing of a record is deleted', async () => {
      await expect(
        withUserContext(handle.db, contextOf('operations'), async (tx) => {
          await asSystemActor(tx, async (stx) => {
            await stx.execute(
              sql.raw(
                `update mon.security_class set short_name = 'Preferred A', security_type = 'security_type.other' where id = '${ids.classPreferred}'`,
              ),
            );
          });
          const images = await tx.execute<{ op: string; name: string; type: string }>(
            sql.raw(
              `select op, row_image->>'short_name' as name, row_image->>'security_type' as type from mon.security_class_history where row_id = '${ids.classPreferred}' order by history_id`,
            ),
          );
          expect(images.rows).toEqual([
            { op: 'INSERT', name: 'Series A Preferred', type: 'security_type.preferred' },
            { op: 'UPDATE', name: 'Preferred A', type: 'security_type.other' },
          ]);
          throw new Rollback();
        }),
      ).rejects.toBeInstanceOf(Rollback);
      // The role every request runs as changes those two columns, the owner nothing else either.
      await refused(
        contextOf('service'),
        /permission denied/,
        `update mon.security_class set intake_row_id = '${ids.securitiesRowSpare}' where id = '${ids.classPreferred}'`,
      );
      await refused(
        'owner',
        /correcting a security class changes its name or its type and nothing else/,
        `update mon.security_class set intake_row_id = '${ids.securitiesRowSpare}' where id = '${ids.classPreferred}'`,
      );
      // A name another class of the position goes by is not taken twice.
      await refused(
        contextOf('service'),
        /security_class_name_idx/,
        `update mon.security_class set short_name = 'series A preferred' where id = '${ids.classCommon}'`,
      );
      await allowed('owner', rightWith());
      for (const [statement, pattern] of [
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
          /a Current right changes only by being superseded or withdrawn; a correction is a new version/,
        ],
        [
          `delete from mon.security_right where id = '${ids.rightPreferred}'`,
          /rows in security_right are immutable \(DELETE\)/,
        ],
      ] as const)
        await refused('owner', pattern, statement);
    });

    it('a short name is unique within its position, whatever its case, spaces and marks, and kept trimmed', async () => {
      for (const same of ['series a PREFERRED', 'Series-A  Preferred', 'Series A. Preferred,'])
        await refused('owner', /security_class_name_idx/, classWith({ short_name: `'${same}'` }));
      await allowed('owner', classWith({ short_name: "'Series A2 Preferred'" }));
      await allowed('owner', classWith({ short_name: "'Series A+ Preferred'" }));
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
        'an amount is stated only with a stated base',
        { preference_base: "'preference_base.issue_price'", preference_stated_amount: '10' },
        /stated_amount_with_stated_base/,
      ],
      [
        'a cap only with a capped participation',
        { participation: "'participation.full'", participation_cap_multiple: '3' },
        /cap_multiple_when_capped/,
      ],
      [
        'what a cap counts only with a capped participation',
        { participation: "'participation.none'", participation_cap_basis: "'cap_basis.total'" },
        /cap_basis_when_capped/,
      ],
      [
        'the form of a payment nobody chose only with a choice',
        {
          dividend_form: "'dividend_form.cash'",
          dividend_election_default: "'dividend_form.pik_shares'",
        },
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
      ['a currency by its three letters', { currency: "'eur'" }, /currency_check/],
      ['a discount below one', { discount_rate: '1' }, /discount_rate_check/],
      // NaN orders above every number, so a range check alone passes it.
      ['a figure is a number, never NaN', { votes_per_share: "'NaN'" }, /figures_are_numbers/],
      [
        'a multiple is a number, never NaN',
        { preference_multiple: "'NaN'" },
        /figures_are_numbers/,
      ],
      ['a rank from one', { seniority_rank: '0' }, /seniority_rank_check/],
      ['a code of its own domain', { participation: "'compounding.none'" }, /participation_check/],
      ['a code that exists', { day_count: "'day_count.actual_366'" }, /foreign key/],
    ];
    for (const [rule, over, pattern] of CASES)
      it(rule, async () => {
        await refused('owner', pattern, versionWith(over));
      });

    // A term that goes with another may be missing: the page says so (docs/08 section 15), and a
    // later version of the class may give it.
    const HALVES: [string, Record<string, string>][] = [
      ['a stated base without its amount', { preference_base: "'preference_base.stated_amount'" }],
      ['an amount without its base', { preference_stated_amount: '12.5' }],
      [
        'a capped participation without its cap',
        { participation: "'participation.capped'", participation_cap_basis: "'cap_basis.total'" },
      ],
      [
        'a capped participation without what the cap counts',
        { participation: "'participation.capped'", participation_cap_multiple: '3' },
      ],
      ['a cap without a participation', { participation_cap_multiple: '3' }],
      [
        'a choice at each payment without the form when nobody chooses',
        { dividend_form: "'dividend_form.election'" },
      ],
      ['no term at all', {}],
    ];
    for (const [what, over] of HALVES)
      it(`${what} is recorded as its source gives it`, async () => {
        await allowed('owner', versionWith(over));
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

  /**
   * Capitalization tables, their lines and capital events (migration 0061, docs/18 section 24):
   * the wall of the position a table or an event was entered through, its history and the
   * exceptions about a table; the holder groups' checks; the life of a version, shared by tables
   * and events; and the two refusals of a withdrawal (a class a Current table names, and a table a
   * later Current table was tied to).
   */
  describe('capitalization tables and capital events (migration 0061)', () => {
    const approver = () => contextOf('approver');
    const service = () => contextOf('service');
    const approverInsideWall = () => contextOf('wall_member(deal_team)', ['approver']);
    const now = 'set constraints all immediate';
    const NEW_TABLE = 'f7000000-0000-4000-8000-0000000000f1';
    const NEW_EVENT = 'f7000000-0000-4000-8000-0000000000f2';
    /** A new table of the open position, on a later date than its Current one, with columns changed. */
    const newTable = (over: Record<string, string> = {}): string =>
      `insert into mon.capital_table ${values({
        ...firstVersion(NEW_TABLE),
        as_of_date: "'2024-06-30'",
        is_complete: 'true',
        reserved_unissued_options: '80000',
        ...over,
      })}`;
    /** Version 3 of the open table, the correction of its Current version 2, with columns changed. */
    const tableWith = (over: Record<string, string> = {}): string =>
      newTable({
        id: 'default',
        record_key: `'${ids.capitalTableOpenV1}'`,
        version: '3',
        revision_reason: "'The preferred count was read from the wrong line.'",
        as_of_date: `'${SEC.openTableDate}'`,
        is_complete: 'false',
        ...over,
      });
    /** A new issuance of common through the open position, with columns changed. */
    const newEvent = (over: Record<string, string> = {}): string =>
      `insert into mon.capital_event ${values({
        ...firstVersion(NEW_EVENT),
        event_date: "'2024-05-01'",
        event_kind: "'capital_event_kind.issuance'",
        security_class_id: `'${ids.classCommon}'`,
        shares: '5000',
        price_per_share: '6.5',
        ...over,
      })}`;
    /** A line of the Current open table, for the common class, with columns changed. */
    const lineWith = (over: Record<string, string> = {}): string =>
      `insert into mon.capital_table_line ${values({
        capital_table_id: `'${ids.capitalTableOpenV2}'`,
        investment_id: `'${ids.investment1}'`,
        portfolio_company_id: `'${ids.company1}'`,
        security_class_id: `'${ids.classCommon}'`,
        outstanding: '1100000',
        ...over,
      })}`;
    const supersede = (table: string, id: string): string =>
      `update mon.${table} set state = 'Superseded' where id = '${id}'`;
    const withdraw = (
      table: string,
      id: string,
      reason = "'Entered through the wrong position.'",
    ): string =>
      `update mon.${table} set state = 'Withdrawn', withdrawn_reason = ${reason} where id = '${id}'`;
    /** A later version of the open issuance: version 2 is its correction. */
    const issueVersion = (version: string, id = 'default'): string =>
      newEvent({
        id,
        record_key: `'${ids.eventIssueOpen}'`,
        version,
        revision_reason: "'The issue price was 6.25, not 6.00.'",
        event_date: "'2024-02-01'",
        sequence: '1',
        price_per_share: '6.25',
        shares: '100000',
      });

    describe('the wall of the position and what is read with it (D21, SEC-5.3, SEC-5.4)', () => {
      interface Seen {
        tables: string[];
        lines: string[];
        events: string[];
      }
      const OPEN: Seen = {
        tables: [ids.capitalTableOpenV1, ids.capitalTableOpenV2],
        lines: [ids.capitalLineOpenV1, ids.capitalLineOpenV2],
        events: [ids.eventIssueOpen, ids.eventAdjustmentOpen],
      };
      const NOTHING: Seen = { tables: [], lines: [], events: [] };
      const both: Seen = {
        tables: [...OPEN.tables, ids.capitalTableWalled],
        lines: [...OPEN.lines, ids.capitalLineWalled],
        events: [...OPEN.events, ids.eventIssueWalled],
      };
      const sorted = (x: Seen): Seen => ({
        tables: [...x.tables].sort(),
        lines: [...x.lines].sort(),
        events: [...x.events].sort(),
      });
      const expectedOf = (name: ActorName): Seen =>
        name === 'viewer' || name === 'investor_relations(A)' || name === 'platform_admin'
          ? NOTHING
          : name === 'wall_member(deal_team)' || name === 'service'
            ? sorted(both)
            : sorted(OPEN);

      it('a table, its lines and an event are read inside the wall of their position', async () => {
        for (const name of ACTOR_NAMES) {
          const ctx = contextOf(name);
          expect(
            {
              tables: await idsAs(ctx, 'select id from mon.capital_table order by id'),
              lines: await idsAs(ctx, 'select id from mon.capital_table_line order by id'),
              events: await idsAs(ctx, 'select id from mon.capital_event order by id'),
            },
            name,
          ).toEqual(expectedOf(name));
        }
      });

      it('the history is no wider than the table: the three history roles, inside the wall', async () => {
        const images = async (ctx: UserContext): Promise<Seen> => ({
          tables: await idsAs(
            ctx,
            'select distinct row_id as id from mon.capital_table_history order by 1',
          ),
          lines: await idsAs(
            ctx,
            'select distinct row_id as id from mon.capital_table_line_history order by 1',
          ),
          events: await idsAs(
            ctx,
            'select distinct row_id as id from mon.capital_event_history order by 1',
          ),
        });
        for (const name of ACTOR_NAMES)
          expect(await images(contextOf(name)), name).toEqual(
            name === 'operations' || name === 'approver' || name === 'auditor'
              ? sorted(OPEN)
              : NOTHING,
          );
        expect(await images(approverInsideWall())).toEqual(sorted(both));
      });

      it('an exception about a table is read by whoever reads the table, and no one else', async () => {
        const about = (ctx: UserContext): Promise<string[]> =>
          idsAs(
            ctx,
            "select id from ops.data_exception where entity = 'mon.capital_table' order by id",
          );
        const open = [ids.exceptionOpenCapitalTable];
        const all = [ids.exceptionOpenCapitalTable, ids.exceptionWalledCapitalTable].sort();
        for (const name of ACTOR_NAMES) {
          const seen = expectedOf(name);
          expect(await about(contextOf(name)), name).toEqual(
            seen === NOTHING ? [] : seen.tables.includes(ids.capitalTableWalled) ? all : open,
          );
        }
        expect(await about(approverInsideWall())).toEqual(all);
        // An exception about a table that is not on record is read by nobody.
        const stray = 'f7000000-0000-4000-8000-0000000000f3';
        await expect(
          withUserContext(handle.db, contextOf('service'), async (tx) => {
            await tx.execute(
              sql.raw(
                `insert into ops.data_exception (id, source, entity, entity_id, rule_id, severity) values ('${stray}', 'securities', 'mon.capital_table', '${NEW_TABLE}', 'CAP-TIE-01', 'exception_severity.high')`,
              ),
            );
            const seen = await tx.execute<{ id: string }>(
              sql.raw(`select id from ops.data_exception where id = '${stray}'`),
            );
            expect(seen.rows).toEqual([]);
            throw new Rollback();
          }),
        ).rejects.toBeInstanceOf(Rollback);
      });

      it('an exception the reader does not read is not worked either, even by a blind update', async () => {
        const walled = [
          ids.exceptionWalledCapitalTable,
          ids.exceptionWalledRow,
          ids.exceptionWalledDocument,
          ids.exceptionWalledRun,
          ids.exceptionWalledChangeRequest,
        ];
        const tickets = (tx: Tx) =>
          asSystemActor(tx, async (stx) =>
            Object.fromEntries(
              (
                await stx.execute<{ id: string; external_ticket: string | null }>(
                  sql.raw(
                    `select id, external_ticket from ops.data_exception where id in (${[...walled, ids.exceptionOpenCapitalTable].map((x) => `'${x}'`).join(', ')})`,
                  ),
                )
              ).rows.map((r) => [r.id, r.external_ticket]),
            ),
          );
        await expect(
          withUserContext(handle.db, contextOf('operations'), async (tx) => {
            const before = await tickets(tx);
            expect(Object.keys(before).length).toBe(walled.length + 1);
            await tx.execute(
              sql.raw("update ops.data_exception set external_ticket = 'HD-TEST-1'"),
            );
            const after = await tickets(tx);
            expect(after[ids.exceptionOpenCapitalTable]).toBe('HD-TEST-1');
            for (const id of walled) expect(after[id], id).toBe(before[id]);
            throw new Rollback();
          }),
        ).rejects.toBeInstanceOf(Rollback);
      });
    });

    describe('the holder groups of a line: counts only, never names (SEC-6.4)', () => {
      it('when all four are given they are the whole count', async () => {
        await refused(
          'owner',
          /holder_groups_sum_to_outstanding/,
          lineWith({
            held_by_sponsor: '700000',
            held_by_management: '100000',
            held_by_co_investors: '250000',
            held_by_others: '40000',
          }),
        );
        await allowed(
          'owner',
          lineWith({
            held_by_sponsor: '700000',
            held_by_management: '100000',
            held_by_co_investors: '250000',
            held_by_others: '50000',
          }),
        );
      });

      it('the groups given in part never exceed the count, and none is below zero', async () => {
        await refused(
          'owner',
          /holder_groups_within_outstanding/,
          lineWith({ held_by_sponsor: '900000', held_by_co_investors: '300000' }),
        );
        await refused('owner', /held_by_others_check/, lineWith({ held_by_others: '-1' }));
        await refused('owner', /outstanding_check/, lineWith({ outstanding: '-1' }));
        // NaN orders above every number and equals itself, so it passes both sums: every count refuses it.
        await refused('owner', /figures_are_numbers/, lineWith({ outstanding: "'NaN'" }));
        await refused(
          'owner',
          /figures_are_numbers/,
          lineWith({
            outstanding: "'NaN'",
            held_by_sponsor: "'NaN'",
            held_by_management: "'NaN'",
            held_by_co_investors: "'NaN'",
            held_by_others: "'NaN'",
          }),
        );
        await allowed(
          'owner',
          lineWith({ held_by_sponsor: '900000', held_by_co_investors: '200000' }),
        );
        await allowed('owner', lineWith());
      });

      it('names no holder: the four groups are the only holder columns', async () => {
        const rows = await handle.query<{ column_name: string }>(
          "select column_name from information_schema.columns where table_schema = 'mon' and table_name = 'capital_table_line' and column_name like 'held%' order by column_name",
        );
        expect(rows.map((r) => r.column_name)).toEqual([
          'held_by_co_investors',
          'held_by_management',
          'held_by_others',
          'held_by_sponsor',
        ]);
      });
    });

    describe('a line: one per class, with a Current table of its own position', () => {
      it('is written with a Current table, through its position, for a class of that position', async () => {
        await refused(
          'owner',
          /a line is written with a Current capitalization table, not a Superseded one/,
          lineWith({ capital_table_id: `'${ids.capitalTableOpenV1}'` }),
        );
        await refused(
          'owner',
          /a line is entered through the position of its capitalization table/,
          lineWith({ investment_id: `'${ids.investmentSharedWalled}'` }),
        );
        await refused(
          'owner',
          /the class of a line is a class of the position it is entered through/,
          lineWith({ security_class_id: `'${ids.classWalledPreferred}'` }),
        );
        await refused(
          'owner',
          /capital_table_line_capital_table_id_security_class_id_key/,
          lineWith({ security_class_id: `'${ids.classPreferred}'` }),
        );
        // A correction is written whole: the next version with lines of its own.
        await allowed(
          service(),
          supersede('capital_table', ids.capitalTableOpenV2),
          tableWith({ id: `'${NEW_TABLE}'` }),
          lineWith({
            capital_table_id: `'${NEW_TABLE}'`,
            security_class_id: `'${ids.classPreferred}'`,
          }),
          now,
        );
      });

      it('a line never changes, and no table, line or event is deleted', async () => {
        for (const [statement, pattern] of [
          [
            `update mon.capital_table_line set outstanding = 1 where id = '${ids.capitalLineOpenV2}'`,
            /rows in capital_table_line are immutable \(UPDATE\)/,
          ],
          [
            `delete from mon.capital_table_line where id = '${ids.capitalLineOpenV2}'`,
            /rows in capital_table_line are immutable \(DELETE\)/,
          ],
          [
            `delete from mon.capital_table where id = '${ids.capitalTableOpenV1}'`,
            /rows in capital_table are immutable \(DELETE\)/,
          ],
          [
            `delete from mon.capital_event where id = '${ids.eventAdjustmentOpen}'`,
            /rows in capital_event are immutable \(DELETE\)/,
          ],
        ] as const)
          await refused('owner', pattern, statement);
      });
    });

    describe('the life of a table or an event version (docs/18 section 24)', () => {
      it('starts Current, a first version its own record key', async () => {
        await refused(
          'owner',
          /a capitalization table starts Current/,
          newTable({ state: "'Withdrawn'", withdrawn_reason: "'Entered twice.'" }),
        );
        await refused(
          'owner',
          /a capital event starts Current/,
          newEvent({ state: "'Superseded'" }),
        );
        await refused(
          'owner',
          /first_version_is_its_record_key/,
          newTable({ record_key: `'${ids.capitalTableOpenV1}'` }),
        );
        await refused(
          'owner',
          /first_version_is_its_record_key/,
          tableWith({ id: `'${NEW_TABLE}'`, record_key: `'${NEW_TABLE}'` }),
        );
        await allowed('owner', newTable(), newEvent());
      });

      it('a later version names its first version, through the same position, numbered after the last', async () => {
        await refused(
          'owner',
          /a later version of a capitalization table names the first version of its record as its record key/,
          tableWith({ record_key: `'${ids.capitalTableOpenV2}'` }),
        );
        await refused(
          'owner',
          /every version of a capitalization table is entered through the position of its first version/,
          tableWith({
            investment_id: `'${ids.investmentSharedWalled}'`,
            intake_row_id: `'${ids.securitiesRowWalledSpare}'`,
          }),
        );
        for (const version of ['2', '4'])
          await refused(
            'owner',
            /version 3 of a capitalization table follows version 2/,
            tableWith({ version }),
          );
        await refused('owner', /version 2 of a capital event follows version 1/, issueVersion('3'));
      });

      it('a correction supersedes the Current version in the same transaction, and two are never Current', async () => {
        await refused(
          service(),
          /capitalization table .* is superseded only by a later version of its record/,
          supersede('capital_table', ids.capitalTableOpenV2),
          now,
        );
        // Another record replaces nothing.
        await refused(
          service(),
          /capitalization table .* is superseded only by a later version of its record/,
          supersede('capital_table', ids.capitalTableOpenV2),
          newTable(),
          now,
        );
        await allowed(
          service(),
          supersede('capital_table', ids.capitalTableOpenV2),
          tableWith(),
          now,
        );
        await refused(
          service(),
          /capital event .* is superseded only by a later version of its record/,
          supersede('capital_event', ids.eventIssueOpen),
          now,
        );
        await allowed(
          service(),
          supersede('capital_event', ids.eventIssueOpen),
          issueVersion('2'),
          now,
        );
        // Checked at the commit too: a supersession alone does not commit.
        await expectDbRejection(
          handle.db.transaction(async (tx) => {
            await tx.execute(sql.raw(supersede('capital_event', ids.eventIssueOpen)));
          }),
          /superseded only by a later version of its record/,
        );
        const [issue] = await handle.query<{ state: string }>(
          `select state from mon.capital_event where id = '${ids.eventIssueOpen}'`,
        );
        expect(issue?.state).toBe('Current');
        await refused('owner', /capital_table_current_record_idx/, tableWith());
        await refused('owner', /capital_event_current_record_idx/, issueVersion('2'));
        // Another record of the same date may count another class (a row of the book counts one),
        // and none counts a class the other one does.
        const sameDate = newTable({ as_of_date: `'${SEC.openTableDate}'`, is_complete: 'false' });
        await allowed(
          'owner',
          sameDate,
          lineWith({
            capital_table_id: `'${NEW_TABLE}'`,
            security_class_id: `'${ids.classCommon}'`,
          }),
        );
        await refused(
          'owner',
          /a class is counted by one Current capitalization table of a date, and a new version corrects its count/,
          sameDate,
          lineWith({
            capital_table_id: `'${NEW_TABLE}'`,
            security_class_id: `'${ids.classPreferred}'`,
          }),
        );
        // The next date counts the class again.
        await allowed(
          'owner',
          newTable(),
          lineWith({
            capital_table_id: `'${NEW_TABLE}'`,
            security_class_id: `'${ids.classPreferred}'`,
          }),
        );
        // The walled follow-on records its own table of the date the open position's table has.
        await allowed(
          'owner',
          newTable({
            as_of_date: `'${SEC.openTableDate}'`,
            investment_id: `'${ids.investmentSharedWalled}'`,
            intake_row_id: `'${ids.securitiesRowWalledSpare}'`,
            entered_by: `'${u.wallMember}'`,
            approved_by: `'${u.approver}'`,
          }),
        );
      });

      it('a Current version changes only by being superseded or withdrawn', async () => {
        await refused(
          'owner',
          /a Current capitalization table changes only by being superseded or withdrawn/,
          `update mon.capital_table set reserved_unissued_options = 60000 where id = '${ids.capitalTableOpenV2}'`,
        );
        await refused(
          'owner',
          /superseding or withdrawing a capitalization table changes its state and withdrawn reason and nothing else/,
          `update mon.capital_table set state = 'Withdrawn', withdrawn_reason = 'Wrong date.', as_of_date = '2023-12-30' where id = '${ids.capitalTableOpenV2}'`,
        );
        await refused(
          'owner',
          /superseding or withdrawing a capital event changes its state and withdrawn reason and nothing else/,
          `update mon.capital_event set state = 'Superseded', shares = 110000 where id = '${ids.eventIssueOpen}'`,
        );
        // The role every request runs as may change the state and the reason and nothing else.
        await refused(
          approver(),
          /permission denied/,
          `update mon.capital_event set price_per_share = 6.25 where id = '${ids.eventIssueOpen}'`,
        );
      });

      it('an approver withdraws a Current version with a reason, and its history records it', async () => {
        await expect(
          withUserContext(handle.db, approver(), async (tx) => {
            const moved = await tx.execute<{ id: string }>(
              sql.raw(`${withdraw('capital_event', ids.eventAdjustmentOpen)} returning id`),
            );
            expect(moved.rows.map((r) => r.id)).toEqual([ids.eventAdjustmentOpen]);
            const image = await tx.execute<{ state: string; reason: string }>(
              sql.raw(
                `select row_image->>'state' as state, row_image->>'withdrawn_reason' as reason from mon.capital_event_history where row_id = '${ids.eventAdjustmentOpen}' and op = 'UPDATE'`,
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
          `update mon.capital_table set state = 'Withdrawn' where id = '${ids.capitalTableOpenV2}'`,
        );
        await refused(
          approver(),
          /withdrawn_reason_check/,
          withdraw('capital_table', ids.capitalTableOpenV2, "'No'"),
        );
      });

      it('Superseded and Withdrawn are final, and a withdrawn record takes no later version', async () => {
        await refused(
          approver(),
          /capitalization table .* is Superseded and never changes/,
          withdraw('capital_table', ids.capitalTableOpenV1),
        );
        await refused(
          'owner',
          /capitalization table .* is Superseded and never changes/,
          `update mon.capital_table set state = 'Current' where id = '${ids.capitalTableOpenV1}'`,
        );
        await refused(
          approver(),
          /capital event .* is Withdrawn and never changes/,
          withdraw('capital_event', ids.eventAdjustmentOpen),
          withdraw('capital_event', ids.eventAdjustmentOpen, "'Entered twice.'"),
        );
        await refused(
          'owner',
          /a withdrawn capitalization table takes no later version/,
          withdraw('capital_table', ids.capitalTableOpenV2),
          tableWith(),
        );
      });
    });

    describe('the two refusals of a withdrawal (docs/18 section 24)', () => {
      const withdrawVersion = (id: string): string =>
        `update mon.security_class_version set state = 'Withdrawn', withdrawn_reason = 'Entered through the wrong position.' where id = '${id}'`;

      it('the Current version of a class that a Current table names is not withdrawn', async () => {
        await refused(
          approver(),
          /class version .* is not withdrawn: a Current capitalization table names its class, and a new version corrects it/,
          withdrawVersion(ids.versionPreferredV2),
        );
        await refused(
          approverInsideWall(),
          /class version .* is not withdrawn: a Current capitalization table names its class/,
          withdrawVersion(ids.versionWalledPreferred),
        );
        // A right of the class holds it as well (migration 0060).
        await refused(
          approver(),
          /class version .* is not withdrawn: a Current right names its class/,
          withdraw('capital_table', ids.capitalTableOpenV2),
          withdraw('holding_movement', ids.movementOpenV2),
          withdrawVersion(ids.versionPreferredV2),
        );
        // A Superseded table names nothing: once the Current one is withdrawn, and the Current
        // right and the Current movement of the class too (migration 0062), so is the class version.
        await allowed(
          approver(),
          withdraw('capital_table', ids.capitalTableOpenV2),
          withdraw('security_right', ids.rightPreferred),
          withdraw('holding_movement', ids.movementOpenV2),
          withdrawVersion(ids.versionPreferredV2),
        );
        // A new version still corrects the class, and an event does not hold one (the common class
        // an issuance names is withdrawn in the access matrix).
        await allowed(service(), supersedeV2, correctionOfV2, now);
      });

      it('a table is not withdrawn while a later Current table counts a class of it', async () => {
        const laterCount = (classId: string): string =>
          lineWith({ capital_table_id: `'${NEW_TABLE}'`, security_class_id: `'${classId}'` });
        await refused(
          'owner',
          /capitalization table .* is not withdrawn: a later Current table that counts a class of it was tied to it, and a new version corrects it/,
          newTable(),
          laterCount(ids.classPreferred),
          withdraw('capital_table', ids.capitalTableOpenV2),
        );
        // A later count of another class was tied to nothing of it, and neither was one that is
        // not of the whole company, as a row of the book gives it.
        for (const classId of [ids.classCommon, ids.classPreferred])
          await allowed(
            'owner',
            newTable({ is_complete: 'false' }),
            laterCount(classId),
            withdraw('capital_table', ids.capitalTableOpenV2),
          );
        // The later table itself, and an earlier one once the later is withdrawn, are withdrawn.
        await allowed(
          'owner',
          newTable(),
          laterCount(ids.classPreferred),
          withdraw('capital_table', NEW_TABLE),
          withdraw('capital_table', ids.capitalTableOpenV2),
        );
        // A later table of another position is not tied to it: the walled follow-on's is later,
        // and an approver inside the wall reads both.
        await allowed(approverInsideWall(), withdraw('capital_table', ids.capitalTableOpenV2));
      });
    });

    describe('what a table or an event is entered through, and where it comes from (D1, D21)', () => {
      it('a position of company securities, and the company of that position', async () => {
        await refused(
          'owner',
          /securities are recorded through a co-investment or a continuation vehicle, not a position of deal_type\.primary_fund/,
          newTable({
            investment_id: `'${ids.investmentFundWalled}'`,
            portfolio_company_id: `'${ids.companyFundStandIn}'`,
          }),
        );
        await refused(
          'owner',
          /a securities record names the company of the position it was entered through/,
          newEvent({ portfolio_company_id: `'${ids.company2}'` }),
        );
      });

      it('an approved staged row of a securities intake of its own position, one row one record', async () => {
        await refused(
          'owner',
          /a securities record comes from a staged row of a securities intake or of the book, not of accounting/,
          newEvent({ intake_row_id: `'${ids.intakeRowVisible}'` }),
        );
        await refused(
          'owner',
          /a securities record comes from a staged row of the position it is entered through/,
          newTable({ intake_row_id: `'${ids.securitiesRowWalledSpare}'` }),
        );
        const validated = 'f7000000-0000-4000-8000-0000000000d2';
        await refused(
          'owner',
          /a securities record comes from an approved staged row, not one that is validated/,
          ...stagedRow(validated, 'validated'),
          newEvent({ intake_row_id: `'${validated}'` }),
        );
        await refused(
          'owner',
          /capital_table_intake_row_id_key/,
          newTable({ intake_row_id: `'${ids.securitiesRowTable}'` }),
        );
      });

      it('an event names classes of its own position, and the issue behind it by its record key', async () => {
        await refused(
          'owner',
          /the class of a capital event is a class of the position it is entered through/,
          newEvent({ security_class_id: `'${ids.classWalledPreferred}'` }),
        );
        await refused(
          'owner',
          /the class an event converts or exercises into is a class of the position it is entered through/,
          newEvent({
            event_kind: "'capital_event_kind.conversion'",
            security_class_id: `'${ids.classPreferred}'`,
            counter_class_id: `'${ids.classWalledPreferred}'`,
          }),
        );
        const adjustment = (key: string): string =>
          newEvent({
            event_kind: "'capital_event_kind.anti_dilution_adjustment'",
            security_class_id: `'${ids.classPreferred}'`,
            shares: 'null',
            price_per_share: 'null',
            new_conversion_price: '9.5',
            triggering_event_key: `'${key}'`,
          });
        await refused(
          'owner',
          /the issue behind an adjustment is a capital event of the same position, named by its record key/,
          adjustment(ids.eventIssueWalled),
        );
        const later = 'f7000000-0000-4000-8000-0000000000f4';
        await refused(
          'owner',
          /the issue behind an adjustment is a capital event of the same position, named by its record key/,
          supersede('capital_event', ids.eventIssueOpen),
          issueVersion('2', `'${later}'`),
          adjustment(later),
        );
        await refused('owner', /trigger_is_another_event/, adjustment(NEW_EVENT));
        await allowed('owner', adjustment(ids.eventIssueOpen));
      });
    });

    describe('the checks of a table and an event: ranges and the pairs present together (structural only)', () => {
      for (const [kind, insert] of [
        ['table', newTable],
        ['event', newEvent],
      ] as const)
        for (const [rule, over, pattern] of SHARED)
          it(`${kind}: ${rule}`, async () => {
            await refused('owner', pattern, insert(over));
          });

      it('table: an option pool from zero, and a number', async () => {
        await refused(
          'owner',
          /reserved_unissued_options_check/,
          newTable({ reserved_unissued_options: '-1' }),
        );
        await refused(
          'owner',
          /figures_are_numbers/,
          newTable({ reserved_unissued_options: "'NaN'" }),
        );
      });

      const EVENT: [string, Record<string, string>, RegExp][] = [
        ['a class unless a pool change', { security_class_id: 'null' }, /class_unless_pool_change/],
        [
          'a reason for a pool change',
          {
            event_kind: "'capital_event_kind.pool_change'",
            security_class_id: 'null',
            pool_after: '80000',
          },
          /reason_for_unexplained_and_pool_change/,
        ],
        [
          'a reason for an unexplained difference',
          { event_kind: "'capital_event_kind.unexplained_difference'" },
          /reason_for_unexplained_and_pool_change/,
        ],
        [
          'the class received is another class',
          { counter_class_id: `'${ids.classCommon}'` },
          /counter_is_another_class/,
        ],
        ['a split gives both factors', { split_from: '1' }, /split_from_and_to_together/],
        ['split factors above zero', { split_from: '0', split_to: '10' }, /split_from_check/],
        [
          'a new conversion price above zero',
          { new_conversion_price: '0' },
          /new_conversion_price_check/,
        ],
        ['a price from zero', { price_per_share: '-1' }, /price_per_share_check/],
        ['a dividend from zero', { dividend_per_share: '-0.5' }, /dividend_per_share_check/],
        ['a pool from zero', { pool_after: '-1' }, /pool_after_check/],
        ['shares are a number, never NaN', { shares: "'NaN'" }, /figures_are_numbers/],
        ['a price is a number, never NaN', { price_per_share: "'NaN'" }, /figures_are_numbers/],
        ['a sequence from one', { sequence: '0' }, /sequence_check/],
        [
          'an election is a form, never itself an election',
          {
            event_kind: "'capital_event_kind.dividend_election'",
            election: "'dividend_form.election'",
          },
          /election_check/,
        ],
        ['an election of its own domain', { election: "'compounding.none'" }, /election_check/],
        [
          'a kind of its own domain',
          { event_kind: "'movement_kind.purchase'" },
          /event_kind_check/,
        ],
        ['a kind that exists', { event_kind: "'capital_event_kind.merger'" }, /foreign key/],
        ['a currency by its three letters', { currency: "'eur'" }, /currency_check/],
      ];
      for (const [rule, over, pattern] of EVENT)
        it(`event: ${rule}`, async () => {
          await refused('owner', pattern, newEvent(over));
        });

      it('an event with every pair given together is recorded, and a pool change names no class', async () => {
        await allowed(
          'owner',
          newEvent({
            event_kind: "'capital_event_kind.split'",
            shares: '45000',
            price_per_share: 'null',
            split_from: '1',
            split_to: '10',
            sequence: '1',
            extraction_run_id: `'${ids.extractionRunOpen}'`,
            prompt_version: "'1'",
            model_id: "'mock'",
            changed_by: `array['${u.operations2}']::uuid[]`,
          }),
        );
        await allowed(
          'owner',
          newEvent({
            event_kind: "'capital_event_kind.pool_change'",
            security_class_id: 'null',
            shares: 'null',
            price_per_share: 'null',
            pool_after: '80000',
            reason: "'The board enlarged the option pool.'",
          }),
        );
        await allowed(
          'owner',
          newEvent({
            event_kind: "'capital_event_kind.dividend_election'",
            security_class_id: `'${ids.classPreferred}'`,
            shares: 'null',
            price_per_share: 'null',
            election: "'dividend_form.pik_shares'",
          }),
        );
      });
    });
  });

  /**
   * Our holdings and our share of a vehicle (migration 0062, docs/18 section 24): the wall of the
   * position a movement or a share was entered through, and its history; what a movement names (a
   * class and a company event of its own position, and an approved cash flow of it); the signs of
   * shares and cost; the life of a version, as for a table; and the refusal of a withdrawal that a
   * Current movement now joins.
   */
  describe('holdings and our share of a vehicle (migration 0062)', () => {
    const approver = () => contextOf('approver');
    const service = () => contextOf('service');
    const approverInsideWall = () => contextOf('wall_member(deal_team)', ['approver']);
    const now = 'set constraints all immediate';
    const NEW_MOVEMENT = 'f7000000-0000-4000-8000-0000000000f6';
    const NEW_SHARE = 'f7000000-0000-4000-8000-0000000000f7';
    /** A purchase of common, held directly through the open position, with columns changed. */
    const newMovement = (over: Record<string, string> = {}): string =>
      `insert into mon.holding_movement ${values({
        ...firstVersion(NEW_MOVEMENT),
        security_class_id: `'${ids.classCommon}'`,
        movement_date: "'2024-02-01'",
        movement_kind: "'movement_kind.purchase'",
        held_via: "'held_via.direct'",
        shares: '10000',
        cost: '60000',
        ...over,
      })}`;
    /** Version 3 of the open purchase, the correction of its Current version 2, with columns changed. */
    const movementWith = (over: Record<string, string> = {}): string =>
      newMovement({
        id: 'default',
        record_key: `'${ids.movementOpenV1}'`,
        version: '3',
        revision_reason: "'The cost was read from the wrong line.'",
        security_class_id: `'${ids.classPreferred}'`,
        movement_date: `'${SEC.openEffective}'`,
        held_via: "'held_via.vehicle'",
        shares: '200000',
        cost: '1950000',
        ...over,
      });
    /** A share of the vehicle of the open position, later than its Current one, with columns changed. */
    const newShare = (over: Record<string, string> = {}): string =>
      `insert into mon.vehicle_interest ${values({
        ...firstVersion(NEW_SHARE),
        as_of_date: "'2024-06-30'",
        share_of_vehicle: '0.4',
        ...over,
      })}`;
    /** Version 2 of the open share of the vehicle, its correction, with columns changed. */
    const shareWith = (over: Record<string, string> = {}): string =>
      newShare({
        id: 'default',
        record_key: `'${ids.vehicleInterestOpen}'`,
        version: '2',
        revision_reason: "'The share was read from the statement before.'",
        as_of_date: `'${SEC.openEffective}'`,
        share_of_vehicle: '0.45',
        ...over,
      });
    /** A cash flow of a position by its kind: the fixture gives each position one of each kind. */
    const flowOf = (investmentId: string, kind: string): string =>
      `(select id from mon.cash_flow where investment_id = '${investmentId}' and flow_type = 'flow_type.${kind}')`;
    const supersede = (table: string, id: string): string =>
      `update mon.${table} set state = 'Superseded' where id = '${id}'`;
    const withdraw = (
      table: string,
      id: string,
      reason = "'Entered through the wrong position.'",
    ): string =>
      `update mon.${table} set state = 'Withdrawn', withdrawn_reason = ${reason} where id = '${id}'`;

    describe('the wall of the position and what is read with it (D21, SEC-5.3, SEC-5.4)', () => {
      interface Seen {
        movements: string[];
        shares: string[];
      }
      const OPEN: Seen = {
        movements: [ids.movementOpenV1, ids.movementOpenV2],
        shares: [ids.vehicleInterestOpen],
      };
      const NOTHING: Seen = { movements: [], shares: [] };
      const both: Seen = {
        movements: [...OPEN.movements, ids.movementWalled],
        shares: [...OPEN.shares, ids.vehicleInterestWalled],
      };
      const sorted = (x: Seen): Seen => ({
        movements: [...x.movements].sort(),
        shares: [...x.shares].sort(),
      });

      it('a movement and a share of the vehicle are read inside the wall of their position', async () => {
        for (const name of ACTOR_NAMES) {
          const ctx = contextOf(name);
          expect(
            {
              movements: await idsAs(ctx, 'select id from mon.holding_movement order by id'),
              shares: await idsAs(ctx, 'select id from mon.vehicle_interest order by id'),
            },
            name,
          ).toEqual(
            name === 'viewer' || name === 'investor_relations(A)' || name === 'platform_admin'
              ? NOTHING
              : name === 'wall_member(deal_team)' || name === 'service'
                ? sorted(both)
                : sorted(OPEN),
          );
        }
      });

      it('a reader of the open position adds up what is held in the company without the walled position', async () => {
        const held = (ctx: UserContext) =>
          withUserContext(handle.db, ctx, async (tx) => {
            const r = await tx.execute<{ positions: number; shares: string | null }>(
              sql.raw(
                `select count(distinct investment_id)::int as positions, sum(shares)::text as shares from mon.holding_movement where portfolio_company_id = '${ids.company1}' and state = 'Current'`,
              ),
            );
            return r.rows[0];
          });
        // Both positions hold the same company: the open one 200,000 shares through the vehicle,
        // the walled follow-on 50,000.
        for (const name of ['operations', 'deal_team', 'auditor'] as const)
          expect(await held(contextOf(name)), name).toEqual({
            positions: 1,
            shares: '200000.00000000',
          });
        expect(await held(contextOf('wall_member(deal_team)'))).toEqual({
          positions: 2,
          shares: '250000.00000000',
        });
        expect(await held(contextOf('viewer'))).toEqual({ positions: 0, shares: null });
      });

      it('the history is no wider than the record: the three history roles, inside the wall', async () => {
        const images = async (ctx: UserContext): Promise<Seen> => ({
          movements: await idsAs(
            ctx,
            'select distinct row_id as id from mon.holding_movement_history order by 1',
          ),
          shares: await idsAs(
            ctx,
            'select distinct row_id as id from mon.vehicle_interest_history order by 1',
          ),
        });
        for (const name of ACTOR_NAMES)
          expect(await images(contextOf(name)), name).toEqual(
            name === 'operations' || name === 'approver' || name === 'auditor'
              ? sorted(OPEN)
              : NOTHING,
          );
        expect(await images(approverInsideWall())).toEqual(sorted(both));
      });
    });

    describe('what a movement or a share is entered through, and where it comes from (D1, D21)', () => {
      it('a fund commitment or a credit position holds no securities: a movement or a share on one is refused', async () => {
        for (const insert of [newMovement, newShare])
          await refused(
            'owner',
            /securities are recorded through a co-investment or a continuation vehicle, not a position of deal_type\.primary_fund/,
            insert({
              investment_id: `'${ids.investmentFundWalled}'`,
              portfolio_company_id: `'${ids.companyFundStandIn}'`,
            }),
          );
        const credit = 'f7000000-0000-4000-8000-0000000000f8';
        for (const insert of [newMovement, newShare])
          await refused(
            'owner',
            /securities are recorded through a co-investment or a continuation vehicle, not a position of deal_type\.private_credit/,
            `insert into core.investment (id, investment_number, vehicle_id, portfolio_company_id, sponsor_fund_id, sponsor_id, deal_type, entry_date) values ('${credit}', 'INV-0006', '${ids.vehicle}', '${ids.company2}', '${ids.sponsorFundCredit}', '${ids.sponsor}', 'deal_type.private_credit', '2024-09-30')`,
            insert({ investment_id: `'${credit}'`, portfolio_company_id: `'${ids.company2}'` }),
          );
      });

      it('a co-investment or a continuation vehicle, and the company of that position', async () => {
        const cv = 'f7000000-0000-4000-8000-0000000000f9';
        const cvClass = 'f7000000-0000-4000-8000-0000000000fa';
        const classRow = 'f7000000-0000-4000-8000-0000000000fb';
        const movementRow = 'f7000000-0000-4000-8000-0000000000fc';
        const shareRow = 'f7000000-0000-4000-8000-0000000000fd';
        const ofTheVehicle = {
          investment_id: `'${cv}'`,
          portfolio_company_id: `'${ids.company2}'`,
        };
        await allowed(
          'owner',
          `insert into core.investment (id, investment_number, vehicle_id, portfolio_company_id, sponsor_fund_id, sponsor_id, deal_type, entry_date) values ('${cv}', 'INV-0006', '${ids.vehicle}', '${ids.company2}', '${ids.sponsorFund}', '${ids.sponsor}', 'deal_type.cv_single_asset', '2024-09-30')`,
          ...stagedRow(classRow, 'approved', cv),
          ...stagedRow(movementRow, 'approved', cv),
          ...stagedRow(shareRow, 'approved', cv),
          classWith({ ...ofTheVehicle, id: `'${cvClass}'`, intake_row_id: `'${classRow}'` }),
          newMovement({
            ...ofTheVehicle,
            security_class_id: `'${cvClass}'`,
            held_via: "'held_via.vehicle'",
            intake_row_id: `'${movementRow}'`,
          }),
          newShare({ ...ofTheVehicle, intake_row_id: `'${shareRow}'` }),
        );
        for (const insert of [newMovement, newShare])
          await refused(
            'owner',
            /a securities record names the company of the position it was entered through/,
            insert({ portfolio_company_id: `'${ids.company2}'` }),
          );
      });

      it('an approved staged row of a securities intake of its own position, one row one record', async () => {
        for (const insert of [newMovement, newShare]) {
          await refused(
            'owner',
            /a securities record comes from a staged row of a securities intake or of the book, not of accounting/,
            insert({ intake_row_id: `'${ids.intakeRowVisible}'` }),
          );
          await refused(
            'owner',
            /a securities record comes from a staged row of the position it is entered through/,
            insert({ intake_row_id: `'${ids.securitiesRowWalledSpare}'` }),
          );
        }
        const validated = 'f7000000-0000-4000-8000-0000000000fe';
        await refused(
          'owner',
          /a securities record comes from an approved staged row, not one that is validated/,
          ...stagedRow(validated, 'validated'),
          newShare({ intake_row_id: `'${validated}'` }),
        );
        await refused(
          'owner',
          /holding_movement_new_record_idx/,
          newMovement({ intake_row_id: `'${ids.securitiesRowMovement}'` }),
        );
        await refused(
          'owner',
          /vehicle_interest_intake_row_id_key/,
          newShare({ intake_row_id: `'${ids.securitiesRowVehicleInterest}'` }),
        );
      });
    });

    describe('what a movement names: a class and a company event of its position, and its cash', () => {
      it('a class of its own position, and the company event it belongs to by its record key', async () => {
        await refused(
          'owner',
          /the class of a holding movement is a class of the position it is entered through/,
          newMovement({ security_class_id: `'${ids.classWalledPreferred}'` }),
        );
        await refused(
          'owner',
          /the company event a movement belongs to is a capital event of the same position, named by its record key/,
          newMovement({ capital_event_key: `'${ids.eventIssueWalled}'` }),
        );
        // A correction of the issue is named through its first version, never by its own id.
        const later = 'f7000000-0000-4000-8000-0000000000ff';
        await refused(
          'owner',
          /the company event a movement belongs to is a capital event of the same position, named by its record key/,
          supersede('capital_event', ids.eventIssueOpen),
          `insert into mon.capital_event ${values({
            ...firstVersion(later),
            record_key: `'${ids.eventIssueOpen}'`,
            version: '2',
            revision_reason: "'The issue price was 6.25, not 6.00.'",
            event_date: "'2024-02-01'",
            event_kind: "'capital_event_kind.issuance'",
            security_class_id: `'${ids.classCommon}'`,
            sequence: '1',
            shares: '100000',
            price_per_share: '6.25',
          })}`,
          newMovement({ capital_event_key: `'${later}'` }),
        );
        await allowed(service(), newMovement({ capital_event_key: `'${ids.eventIssueOpen}'` }));
      });

      it('the approved cash flow of its own position that a sale produced', async () => {
        const sale = (cashFlow: string): string =>
          newMovement({
            security_class_id: `'${ids.classPreferred}'`,
            movement_date: "'2024-01-31'",
            movement_kind: "'movement_kind.sale'",
            held_via: "'held_via.vehicle'",
            shares: '-20000',
            cost: '-200000',
            cash_flow_id: cashFlow,
          });
        // Another position's cash flow, and a fund commitment's (keyed by its commitment alone).
        for (const flow of [
          flowOf(ids.investmentWalled, 'contribution'),
          `'${ids.cashFlowFundWalled}'`,
        ])
          await refused(
            'owner',
            /a movement names a cash flow of the position it is entered through/,
            sale(flow),
          );
        const draft = 'f7000000-0000-4000-8000-0000000000f0';
        await refused(
          'owner',
          /a movement names an approved cash flow, not a draft one/,
          `insert into mon.cash_flow (id, investment_id, flow_date, flow_type, amount) values ('${draft}', '${ids.investment1}', '2024-09-30', 'flow_type.distribution', 1000000)`,
          sale(`'${draft}'`),
        );
        await allowed(service(), sale(flowOf(ids.investment1, 'distribution')));
      });
    });

    describe('the signs of shares and cost follow the kind of movement (docs/08 rules 15.5 and 15.10)', () => {
      const IN = ['purchase', 'conversion_in', 'exercise_in', 'transfer_in'];
      const OUT = [
        'conversion_out',
        'exercise_out',
        'transfer_out',
        'sale',
        'redemption',
        'cancellation',
      ];
      const kind = (code: string, shares: string, cost: string): string =>
        newMovement({ movement_kind: `'movement_kind.${code}'`, shares, cost });

      it('the kinds named here are every kind of movement', () => {
        expect([...IN, ...OUT, 'pik_shares', 'split'].sort()).toEqual(
          [...(DOMAINS.movement_kind ?? [])].sort(),
        );
      });

      it('shares come in on a purchase, a conversion in, an exercise in and a transfer in, adding cost or none', async () => {
        for (const code of IN) {
          await allowed('owner', kind(code, '100', '1000'));
          await allowed('owner', kind(code, '100', '0'));
          await refused('owner', /sign_of_shares_follows_kind/, kind(code, '-100', '0'));
          await refused('owner', /sign_of_cost_follows_kind/, kind(code, '100', '-1000'));
        }
      });

      it('shares go out on the outs, a sale, a redemption and a cancellation, relieving cost or none', async () => {
        for (const code of OUT) {
          await allowed('owner', kind(code, '-100', '-1000'));
          await allowed('owner', kind(code, '-100', '0'));
          await refused('owner', /sign_of_shares_follows_kind/, kind(code, '100', '0'));
          await refused('owner', /sign_of_cost_follows_kind/, kind(code, '-100', '1000'));
        }
      });

      it('PIK shares come in at no cost, and a split moves shares either way at no cost', async () => {
        await allowed('owner', kind('pik_shares', '100', '0'));
        await refused('owner', /sign_of_shares_follows_kind/, kind('pik_shares', '-100', '0'));
        await refused('owner', /sign_of_cost_follows_kind/, kind('pik_shares', '100', '1000'));
        await allowed('owner', kind('split', '900', '0'));
        await allowed('owner', kind('split', '-50', '0'));
        await refused('owner', /sign_of_cost_follows_kind/, kind('split', '900', '10'));
        // Neither is of an unknown cost: it is known to be none.
        for (const code of ['pik_shares', 'split'])
          await refused('owner', /sign_of_cost_follows_kind/, kind(code, '100', 'null'));
      });

      it('a movement whose cost its source does not give is recorded without one, never as zero', async () => {
        for (const [code, shares] of [
          ['purchase', '100'],
          ['transfer_in', '100'],
          ['sale', '-100'],
        ] as const)
          await allowed('owner', kind(code, shares, 'null'));
        await refused('owner', /holding_movement_shares_check/, kind('split', '0', '0'));
      });
    });

    describe('the life of a movement or a share of the vehicle (docs/18 section 24)', () => {
      it('starts Current, a first version its own record key', async () => {
        await refused(
          'owner',
          /a holding movement starts Current/,
          newMovement({ state: "'Withdrawn'", withdrawn_reason: "'Entered twice.'" }),
        );
        await refused(
          'owner',
          /a share of the vehicle starts Current/,
          newShare({ state: "'Superseded'" }),
        );
        await refused(
          'owner',
          /first_version_is_its_record_key/,
          newMovement({ record_key: `'${ids.movementOpenV1}'` }),
        );
        await refused(
          'owner',
          /first_version_is_its_record_key/,
          shareWith({ id: `'${NEW_SHARE}'`, record_key: `'${NEW_SHARE}'` }),
        );
        await allowed('owner', newMovement(), newShare());
      });

      it('a later version names its first version, through the same position, numbered after the last', async () => {
        await refused(
          'owner',
          /a later version of a holding movement names the first version of its record as its record key/,
          movementWith({ record_key: `'${ids.movementOpenV2}'` }),
        );
        await refused(
          'owner',
          /every version of a holding movement is entered through the position of its first version/,
          movementWith({
            investment_id: `'${ids.investmentSharedWalled}'`,
            security_class_id: `'${ids.classWalledPreferred}'`,
            intake_row_id: `'${ids.securitiesRowWalledSpare}'`,
          }),
        );
        await refused(
          'owner',
          /every version of a share of the vehicle is entered through the position of its first version/,
          shareWith({
            investment_id: `'${ids.investmentSharedWalled}'`,
            intake_row_id: `'${ids.securitiesRowWalledSpare}'`,
          }),
        );
        for (const version of ['2', '4'])
          await refused(
            'owner',
            /version 3 of a holding movement follows version 2/,
            movementWith({ version }),
          );
        await refused(
          'owner',
          /version 2 of a share of the vehicle follows version 1/,
          shareWith({ version: '3' }),
        );
      });

      it('a correction supersedes the Current version in the same transaction, and two are never Current', async () => {
        await refused(
          service(),
          /holding movement .* is superseded only by a later version of its record/,
          supersede('holding_movement', ids.movementOpenV2),
          now,
        );
        // Another record replaces nothing.
        await refused(
          service(),
          /holding movement .* is superseded only by a later version of its record/,
          supersede('holding_movement', ids.movementOpenV2),
          newMovement(),
          now,
        );
        await allowed(
          service(),
          supersede('holding_movement', ids.movementOpenV2),
          movementWith(),
          now,
        );
        // A row about an earlier day also changes what a later movement adds, each of them once.
        await allowed(
          service(),
          newMovement(),
          supersede('holding_movement', ids.movementOpenV2),
          movementWith(),
          now,
        );
        await refused(
          'owner',
          /holding_movement_intake_row_id_record_key_key/,
          supersede('holding_movement', ids.movementOpenV2),
          movementWith({ id: "'f7000000-0000-4000-8000-0000000000f9'" }),
          supersede('holding_movement', 'f7000000-0000-4000-8000-0000000000f9'),
          movementWith({ version: '4' }),
        );
        await refused(
          service(),
          /share of the vehicle .* is superseded only by a later version of its record/,
          supersede('vehicle_interest', ids.vehicleInterestOpen),
          now,
        );
        await allowed(
          service(),
          supersede('vehicle_interest', ids.vehicleInterestOpen),
          shareWith(),
          now,
        );
        // Checked at the commit too: a supersession alone does not commit.
        await expectDbRejection(
          handle.db.transaction(async (tx) => {
            await tx.execute(sql.raw(supersede('holding_movement', ids.movementOpenV2)));
          }),
          /superseded only by a later version of its record/,
        );
        const [movement] = await handle.query<{ state: string }>(
          `select state from mon.holding_movement where id = '${ids.movementOpenV2}'`,
        );
        expect(movement?.state).toBe('Current');
        await refused('owner', /holding_movement_current_record_idx/, movementWith());
        // A correction of another date, so only the record's own index is broken.
        await refused(
          'owner',
          /vehicle_interest_current_record_idx/,
          shareWith({ as_of_date: "'2022-06-30'" }),
        );
        // One Current share per position and date: another record of the same date is refused.
        await refused(
          'owner',
          /vehicle_interest_current_date_idx/,
          newShare({ as_of_date: `'${SEC.openEffective}'` }),
        );
        // The walled follow-on records its own share of the date the open position's share has.
        await allowed(
          'owner',
          newShare({
            as_of_date: `'${SEC.openEffective}'`,
            investment_id: `'${ids.investmentSharedWalled}'`,
            intake_row_id: `'${ids.securitiesRowWalledSpare}'`,
            entered_by: `'${u.wallMember}'`,
            approved_by: `'${u.approver}'`,
          }),
        );
      });

      it('a Current version changes only by being superseded or withdrawn', async () => {
        await refused(
          'owner',
          /a Current holding movement changes only by being superseded or withdrawn/,
          `update mon.holding_movement set cost = 1950000 where id = '${ids.movementOpenV2}'`,
        );
        await refused(
          'owner',
          /superseding or withdrawing a holding movement changes its state and withdrawn reason and nothing else/,
          `update mon.holding_movement set state = 'Superseded', shares = 20000 where id = '${ids.movementOpenV2}'`,
        );
        await refused(
          'owner',
          /superseding or withdrawing a share of the vehicle changes its state and withdrawn reason and nothing else/,
          `update mon.vehicle_interest set state = 'Withdrawn', withdrawn_reason = 'Wrong date.', share_of_vehicle = 0.45 where id = '${ids.vehicleInterestOpen}'`,
        );
        // The role every request runs as may change the state and the reason and nothing else.
        await refused(
          approver(),
          /permission denied/,
          `update mon.holding_movement set shares = 20000 where id = '${ids.movementOpenV2}'`,
        );
        await refused(
          service(),
          /permission denied/,
          `update mon.vehicle_interest set share_of_vehicle = 0.45 where id = '${ids.vehicleInterestOpen}'`,
        );
      });

      it('an approver withdraws a Current version with a reason, and its history records it', async () => {
        await expect(
          withUserContext(handle.db, approver(), async (tx) => {
            const moved = await tx.execute<{ id: string }>(
              sql.raw(`${withdraw('holding_movement', ids.movementOpenV2)} returning id`),
            );
            expect(moved.rows.map((r) => r.id)).toEqual([ids.movementOpenV2]);
            const image = await tx.execute<{ state: string; reason: string }>(
              sql.raw(
                `select row_image->>'state' as state, row_image->>'withdrawn_reason' as reason from mon.holding_movement_history where row_id = '${ids.movementOpenV2}' and op = 'UPDATE'`,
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
          `update mon.vehicle_interest set state = 'Withdrawn' where id = '${ids.vehicleInterestOpen}'`,
        );
        await refused(
          approver(),
          /withdrawn_reason_check/,
          withdraw('vehicle_interest', ids.vehicleInterestOpen, "'No'"),
        );
      });

      it('Superseded and Withdrawn are final, a withdrawn record takes no later version, and nothing is deleted', async () => {
        await refused(
          approver(),
          /holding movement .* is Superseded and never changes/,
          withdraw('holding_movement', ids.movementOpenV1),
        );
        await refused(
          'owner',
          /holding movement .* is Superseded and never changes/,
          `update mon.holding_movement set state = 'Current' where id = '${ids.movementOpenV1}'`,
        );
        await refused(
          approver(),
          /share of the vehicle .* is Withdrawn and never changes/,
          withdraw('vehicle_interest', ids.vehicleInterestOpen),
          withdraw('vehicle_interest', ids.vehicleInterestOpen, "'Entered twice.'"),
        );
        await refused(
          'owner',
          /a withdrawn holding movement takes no later version/,
          withdraw('holding_movement', ids.movementOpenV2),
          movementWith(),
        );
        await refused(
          'owner',
          /a withdrawn share of the vehicle takes no later version/,
          withdraw('vehicle_interest', ids.vehicleInterestOpen),
          shareWith(),
        );
        for (const [statement, pattern] of [
          [
            `delete from mon.holding_movement where id = '${ids.movementOpenV1}'`,
            /rows in holding_movement are immutable \(DELETE\)/,
          ],
          [
            `delete from mon.vehicle_interest where id = '${ids.vehicleInterestOpen}'`,
            /rows in vehicle_interest are immutable \(DELETE\)/,
          ],
        ] as const)
          await refused('owner', pattern, statement);
      });
    });

    describe('a class a Current movement holds keeps its Current version (docs/18 section 24)', () => {
      const withdrawVersion = (id: string): string =>
        `update mon.security_class_version set state = 'Withdrawn', withdrawn_reason = 'Entered through the wrong position.' where id = '${id}'`;

      it('the Current version of a class that a Current movement names is not withdrawn', async () => {
        // A table and a right are named first: once they are withdrawn, the movement still holds
        // the class.
        await refused(
          approver(),
          /class version .* is not withdrawn: a Current holding movement names its class, and a new version corrects it/,
          withdraw('capital_table', ids.capitalTableOpenV2),
          withdraw('security_right', ids.rightPreferred),
          withdrawVersion(ids.versionPreferredV2),
        );
        await refused(
          approverInsideWall(),
          /class version .* is not withdrawn: a Current holding movement names its class/,
          withdraw('capital_table', ids.capitalTableWalled),
          withdraw('security_right', ids.rightWalledPreferred),
          withdrawVersion(ids.versionWalledPreferred),
        );
        // The common class is held by nobody, until a movement holds it.
        await allowed('owner', withdrawVersion(ids.versionCommon));
        await refused(
          'owner',
          /class version .* is not withdrawn: a Current holding movement names its class/,
          newMovement(),
          withdrawVersion(ids.versionCommon),
        );
        // A Superseded or Withdrawn movement holds nothing.
        await allowed(
          approver(),
          withdraw('capital_table', ids.capitalTableOpenV2),
          withdraw('security_right', ids.rightPreferred),
          withdraw('holding_movement', ids.movementOpenV2),
          withdrawVersion(ids.versionPreferredV2),
        );
        // A new version still corrects the class.
        await allowed(service(), supersedeV2, correctionOfV2, now);
      });
    });

    describe('the checks of a movement and a share: ranges and codes (structural only)', () => {
      for (const [kind, insert] of [
        ['movement', newMovement],
        ['share of the vehicle', newShare],
      ] as const)
        for (const [rule, over, pattern] of SHARED)
          it(`${kind}: ${rule}`, async () => {
            await refused('owner', pattern, insert(over));
          });

      const MOVEMENT: [string, Record<string, string>, RegExp][] = [
        ['a currency by its three letters', { currency: "'eur'" }, /currency_check/],
        [
          'a kind of its own domain',
          { movement_kind: "'capital_event_kind.issuance'" },
          /movement_kind_check/,
        ],
        [
          'a kind the sign checks do not name, whether or not it exists',
          { movement_kind: "'movement_kind.gift'" },
          /sign_of_cost_follows_kind/,
        ],
        [
          'held directly or through a vehicle',
          { held_via: "'holder_group.sponsor'" },
          /held_via_check/,
        ],
        ['a way of holding that exists', { held_via: "'held_via.trust'" }, /foreign key/],
        ['shares that move', { shares: '0' }, /holding_movement_shares_check/],
        ['shares are a number, never NaN', { shares: "'NaN'" }, /figures_are_numbers/],
        ['a cost is a number, never NaN', { cost: "'NaN'" }, /figures_are_numbers/],
      ];
      for (const [rule, over, pattern] of MOVEMENT)
        it(`movement: ${rule}`, async () => {
          await refused('owner', pattern, newMovement(over));
        });

      it('share of the vehicle: above zero and at most the whole of it', async () => {
        for (const share of ['0', '-0.1', '1.00000001'])
          await refused('owner', /share_of_vehicle_check/, newShare({ share_of_vehicle: share }));
        await refused(
          'owner',
          /share_of_vehicle_check|figures_are_numbers/,
          newShare({ share_of_vehicle: "'NaN'" }),
        );
        await allowed('owner', newShare({ share_of_vehicle: '1' }));
        await allowed('owner', newShare({ share_of_vehicle: '0.00000001' }));
      });

      it('a movement with every field given is recorded', async () => {
        await allowed(
          service(),
          newMovement({
            security_class_id: `'${ids.classPreferred}'`,
            movement_date: "'2024-01-31'",
            movement_kind: "'movement_kind.sale'",
            held_via: "'held_via.vehicle'",
            shares: '-20000',
            cost: '-200000',
            cash_flow_id: flowOf(ids.investment1, 'distribution'),
            source_document_id: `'${ids.documentOpen}'`,
            source_page: '3',
            source_locator: "'Schedule of investments, line 4'",
            extraction_run_id: `'${ids.extractionRunOpen}'`,
            prompt_version: "'1'",
            model_id: "'mock'",
            changed_by: `array['${u.operations2}']::uuid[]`,
          }),
        );
      });
    });
  });

  /**
   * A record from the book (decision 0041, D21): one row of the sheet writes a class, what we hold
   * and the count of the class, with whoever approves the row. The row becomes a record together
   * with what it writes, so where it comes from is checked when the transaction commits.
   */
  describe('a record from the book (decision 0041, D6, D9 and D21)', () => {
    const service = () => contextOf('service');
    const now = 'set constraints all immediate';
    const BOOK_ROW = 'f7000000-0000-4000-8000-0000000000b5';
    const about = (...positions: string[]): string =>
      JSON.stringify({ about: positions.map((id) => ({ entity: 'investment', id })) });
    /** Version 3 of the open class from the book's row, entered and approved by one person. */
    const fromTheBook = (over: Record<string, string> = {}): string =>
      versionWith({
        intake_row_id: `'${BOOK_ROW}'`,
        entered_by: `'${u.dealTeam}'`,
        approved_by: `'${u.dealTeam}'`,
        ...over,
      });

    for (const source of ['book', 'entry'])
      it(`source ${source}: is approved by whoever may approve a row of the book, also by who loaded it`, async () => {
        await allowed(
          service(),
          ...stagedIn(BOOK_ROW, source, 'promoted', about(ids.investment1)),
          fromTheBook(),
          now,
        );
      });

    it('a row of a securities intake still needs a second person (SEC-5.6)', async () => {
      for (const source of ['securities_form', 'securities_template', 'securities_reading'])
        await refused(
          service(),
          /approver_is_not_maker: a row of a securities intake is approved by someone who neither submitted nor corrected it/,
          ...stagedIn(BOOK_ROW, source, 'approved', securitiesPayload(ids.investment1, 'any')),
          fromTheBook(),
        );
    });

    it('is written with its row: the row says what it is about, and is taken in, by the commit', async () => {
      const taken = `update stg.intake_row set status = 'promoted', payload = '${about(ids.investment1)}' where id = '${BOOK_ROW}'`;
      await allowed(
        service(),
        ...stagedIn(BOOK_ROW, 'book', 'validated', '{}'),
        fromTheBook(),
        taken,
        now,
      );
      await refused(
        service(),
        /a securities record is written with the row of the book it comes from, not from one that is validated/,
        ...stagedIn(BOOK_ROW, 'book', 'validated', about(ids.investment1)),
        fromTheBook(),
        now,
      );
      // At the commit too, with nothing said about it.
      await expectDbRejection(
        withUserContext(handle.db, service(), async (tx) => {
          for (const statement of [
            ...stagedIn(BOOK_ROW, 'entry', 'rejected', about(ids.investment1)),
            fromTheBook(),
          ])
            await tx.execute(sql.raw(statement));
        }),
        /not from one that is rejected/,
      );
    });

    it('comes from a row about the position it is entered through', async () => {
      for (const payload of ['{}', about(ids.investmentSharedWalled), about()])
        await refused(
          service(),
          /a securities record comes from a row of the book about the position it is entered through/,
          ...stagedIn(BOOK_ROW, 'book', 'promoted', payload),
          fromTheBook(),
          now,
        );
      // A row about several records names this one among them.
      await allowed(
        service(),
        ...stagedIn(
          BOOK_ROW,
          'book',
          'promoted',
          about(ids.investmentSharedWalled, ids.investment1),
        ),
        fromTheBook(),
        now,
      );
    });

    it('every table of records checks it, when the transaction commits', async () => {
      const triggers = await handle.query<{ name: string; deferred: boolean }>(
        "select t.tgrelid::regclass::text as name, t.tginitdeferred as deferred from pg_trigger t where t.tgname = 'taken_in' order by 1",
      );
      expect(triggers).toEqual(
        [
          'mon.capital_event',
          'mon.capital_table',
          'mon.holding_movement',
          'mon.security_class',
          'mon.security_class_version',
          'mon.security_right',
          'mon.vehicle_interest',
        ].map((name) => ({ name, deferred: true })),
      );
    });

    it('one row writes a class, its first terms, what we hold and the count of the class', async () => {
      const newClass = 'f7000000-0000-4000-8000-0000000000b6';
      const newTable = 'f7000000-0000-4000-8000-0000000000b7';
      const newMovement = 'f7000000-0000-4000-8000-0000000000b8';
      const ofTheRow = (id: string): Record<string, string> => ({
        ...firstVersion(id),
        intake_row_id: `'${BOOK_ROW}'`,
        entered_by: `'${u.dealTeam}'`,
        approved_by: `'${u.dealTeam}'`,
      });
      await allowed(
        service(),
        ...stagedIn(BOOK_ROW, 'book', 'promoted', about(ids.investment1)),
        classWith({ id: `'${newClass}'`, intake_row_id: `'${BOOK_ROW}'` }),
        fromTheBook({ class_id: `'${newClass}'`, version: '1', revision_reason: 'null' }),
        `insert into mon.holding_movement ${values({
          ...ofTheRow(newMovement),
          security_class_id: `'${newClass}'`,
          movement_date: "'2025-01-01'",
          movement_kind: "'movement_kind.purchase'",
          held_via: "'held_via.direct'",
          shares: '1250000',
          cost: '12500000',
        })}`,
        `insert into mon.capital_table ${values({
          ...ofTheRow(newTable),
          as_of_date: "'2025-01-01'",
          is_complete: 'false',
        })}`,
        `insert into mon.capital_table_line ${values({
          capital_table_id: `'${newTable}'`,
          investment_id: `'${ids.investment1}'`,
          portfolio_company_id: `'${ids.company1}'`,
          security_class_id: `'${newClass}'`,
          outstanding: '30000000',
        })}`,
        now,
      );
    });
  });

  /**
   * A right (migration 0060, D21) is a record of its class, one row per version, and not of a
   * version of its terms: it says nothing of a date, and new terms leave it in force.
   */
  describe('a right of a class', () => {
    const approver = () => contextOf('approver');
    const service = () => contextOf('service');
    const now = 'set constraints all immediate';
    const supersede = `update mon.security_right set state = 'Superseded' where id = '${ids.rightPreferred}'`;
    const withdraw = `update mon.security_right set state = 'Withdrawn', withdrawn_reason = 'Entered for the wrong class.' where id = '${ids.rightPreferred}'`;
    /** Version 2 of the open right, its correction, with columns changed. */
    const correction = (over: Record<string, string> = {}): string =>
      rightWith({
        id: 'default',
        record_key: `'${ids.rightPreferred}'`,
        version: '2',
        revision_reason: "'The accounts are due within 60 days.'",
        right_type: "'right_type.information'",
        summary: "'Receives the quarterly accounts within 60 days of each quarter end.'",
        ...over,
      });

    for (const [rule, over, pattern] of SHARED)
      it(rule, async () => {
        await refused('owner', pattern, rightWith(over));
      });

    it('is recorded in the words of its document, with a yes, a no or nothing said of a sale', async () => {
      for (const said of ['true', 'false', 'null'])
        await allowed('owner', rightWith({ affects_waterfall: said }));
      await refused('owner', /summary_check/, rightWith({ summary: "'  '" }));
      await refused('owner', /right_type_check/, rightWith({ right_type: "'compounding.none'" }));
      await allowed('owner', rightWith({ summary: "repeat('x', 4000)" }));
      await refused('owner', /summary_check/, rightWith({ summary: "repeat('x', 4001)" }));
    });

    it('is corrected by its next version, and stays in force when its class gets new terms', async () => {
      await refused(service(), /right .* is superseded only by a later version/, supersede, now);
      await allowed(service(), supersede, correction(), now);
      await refused('owner', /security_right_current_record_idx/, correction());
      await refused(
        'owner',
        /version 2 of a right follows version 1/,
        correction({ version: '3' }),
      );
      await allowed(service(), supersedeV2, correctionOfV2, now);
      const [right] = await handle.query<{ state: string }>(
        `select state from mon.security_right where id = '${ids.rightPreferred}'`,
      );
      expect(right?.state).toBe('Current');
    });

    it('is withdrawn by an approver with a reason, and then never changes', async () => {
      await allowed(approver(), withdraw);
      await refused(
        approver(),
        /withdrawn_reason_when_withdrawn/,
        `update mon.security_right set state = 'Withdrawn' where id = '${ids.rightPreferred}'`,
      );
      await refused(approver(), /right .* is Withdrawn and never changes/, withdraw, withdraw);
      await refused('owner', /a withdrawn right takes no later version/, withdraw, correction());
    });
  });

  /**
   * Whether the classes on record are all the company has (migration 0062, D21): a person's word,
   * in their own name, with the classes on record when it was said. Which counts is the latest of
   * the position; whether it is still in force is asked when it is read.
   */
  describe('whether the classes on record are all there are', () => {
    const dealTeam = () => contextOf('deal_team');
    const say = (over: Record<string, string> = {}): string =>
      `insert into mon.class_list_statement ${values({
        investment_id: `'${ids.investment1}'`,
        portfolio_company_id: `'${ids.company1}'`,
        is_complete: 'true',
        class_ids: `'{${ids.classPreferred},${ids.classCommon}}'`,
        stated_by: `'${u.dealTeam}'`,
        stated_at: 'now()',
        sequence: '2',
        ...over,
      })}`;

    it('names classes of its own position, one at least', async () => {
      await allowed(dealTeam(), say());
      await refused(dealTeam(), /class_ids_check/, say({ class_ids: "'{}'" }));
      for (const other of [ids.classWalledPreferred, 'f7000000-0000-4000-8000-0000000000ff'])
        await refused(
          dealTeam(),
          /a list of classes names classes of the position it is about/,
          say({ class_ids: `'{${ids.classPreferred},${other}}'` }),
        );
    });

    it('is about a position of company securities, and its company', async () => {
      await refused(
        'owner',
        /securities are recorded through a co-investment or a continuation vehicle, not a position of deal_type\.primary_fund/,
        say({
          investment_id: `'${ids.investmentFundWalled}'`,
          portfolio_company_id: `'${ids.companyFundStandIn}'`,
        }),
      );
      await refused(
        'owner',
        /a securities record names the company of the position it was entered through/,
        say({ portfolio_company_id: `'${ids.company2}'` }),
      );
    });

    it('is said again, never changed: every word of a position has its place in the order', async () => {
      await refused(
        dealTeam(),
        /class_list_statement_investment_id_sequence_key/,
        say({ sequence: '1' }),
      );
      await allowed(dealTeam(), say(), say({ sequence: '3', is_complete: 'false' }));
      for (const [statement, pattern] of [
        [
          `update mon.class_list_statement set is_complete = true where id = '${ids.classListOpen}'`,
          /rows in class_list_statement are immutable \(UPDATE\)/,
        ],
        [
          `delete from mon.class_list_statement where id = '${ids.classListOpen}'`,
          /rows in class_list_statement are immutable \(DELETE\)/,
        ],
      ] as const)
        await refused('owner', pattern, statement);
    });

    it('is read inside the wall of its position, with its history for the three roles that read one', async () => {
      const lists = (ctx: UserContext): Promise<string[]> =>
        idsAs(ctx, 'select id from mon.class_list_statement order by id');
      for (const name of ACTOR_NAMES)
        expect(await lists(contextOf(name)), name).toEqual(
          name === 'viewer' || name === 'investor_relations(A)' || name === 'platform_admin'
            ? []
            : name === 'wall_member(deal_team)' || name === 'service'
              ? [ids.classListOpen, ids.classListWalled]
              : [ids.classListOpen],
        );
      expect(
        await idsAs(
          contextOf('auditor'),
          'select distinct row_id as id from mon.class_list_statement_history order by 1',
        ),
      ).toEqual([ids.classListOpen]);
    });
  });

  /**
   * What holds across the nine tables of migrations 0060 to 0062, read from the catalog so that a
   * policy or a column added later is held to it too: the wall of the position is in every clause
   * of every policy (an update with no WHERE clause meets only the update policy's own clause),
   * and every figure refuses NaN, which orders above every number and so passes a range check.
   */
  describe('across the securities records (SEC-5.3, docs/08 section 15)', () => {
    const TABLES = [
      'security_class',
      'security_class_version',
      'security_right',
      'capital_table',
      'capital_table_line',
      'capital_event',
      'holding_movement',
      'vehicle_interest',
      'class_list_statement',
    ];

    it('every clause of every policy on a record or its history carries the wall of its position', async () => {
      const policies = await handle.query<{
        tablename: string;
        policyname: string;
        qual: string | null;
        with_check: string | null;
      }>(
        "select tablename, policyname, qual, with_check from pg_policies where schemaname = 'mon' and tablename = any($1) and policyname <> all($2) order by tablename, policyname",
        [
          [...TABLES, ...TABLES.map((t) => `${t}_history`)],
          // The rules of migration 0092 admit the system actor alone, who reads inside every wall,
          // or narrow what the others say. src/migrate.test.ts holds each of them word for word.
          ['in_the_book', 'read_in_correction', 'corrected'],
        ],
      );
      for (const table of TABLES)
        for (const name of [table, `${table}_history`])
          expect(
            policies.some((p) => p.tablename === name),
            name,
          ).toBe(true);
      for (const p of policies) {
        const wall = p.tablename.endsWith('_history')
          ? /pb\.investment_visible\(\(\(row_image ->> 'investment_id'::text\)\)::uuid\)/
          : /pb\.investment_visible\(investment_id\)/;
        expect(p.qual ?? p.with_check, `${p.tablename} ${p.policyname}`).not.toBeNull();
        for (const clause of [p.qual, p.with_check])
          if (clause !== null) expect(clause, `${p.tablename} ${p.policyname}`).toMatch(wall);
      }
    });

    it('a blind withdrawal by an approver outside the wall leaves the walled records Current', async () => {
      // The two tables whose fixture rows are all Current, so a withdrawal of every row is lawful.
      for (const [table, walled] of [
        ['capital_event', ids.eventIssueWalled],
        ['vehicle_interest', ids.vehicleInterestWalled],
      ] as const)
        await expect(
          withUserContext(handle.db, contextOf('approver'), async (tx) => {
            await tx.execute(
              sql.raw(
                `update mon.${table} set state = 'Withdrawn', withdrawn_reason = 'Withdrawn by a test of the wall.'`,
              ),
            );
            const states = await asSystemActor(
              tx,
              async (stx) =>
                (
                  await stx.execute<{ id: string; state: string }>(
                    sql.raw(`select id, state::text as state from mon.${table} order by id`),
                  )
                ).rows,
            );
            expect(states.length, table).toBeGreaterThan(1);
            for (const row of states)
              expect(row.state, `${table} ${row.id}`).toBe(
                row.id === walled ? 'Current' : 'Withdrawn',
              );
            throw new Rollback();
          }),
        ).rejects.toBeInstanceOf(Rollback);
    });

    it('every figure of a record refuses NaN, by the check of its table', async () => {
      const columns = await handle.query<{ table_name: string; column_name: string }>(
        "select table_name, column_name from information_schema.columns where table_schema = 'mon' and data_type = 'numeric' and table_name = any($1) order by table_name, ordinal_position",
        [TABLES],
      );
      const checks = await handle.query<{ table_name: string; definition: string }>(
        "select r.relname as table_name, pg_get_constraintdef(c.oid) as definition from pg_constraint c join pg_class r on r.oid = c.conrelid join pg_namespace n on n.oid = r.relnamespace where n.nspname = 'mon' and c.conname = 'figures_are_numbers' and r.relname = any($1)",
        [TABLES],
      );
      const definition = Object.fromEntries(checks.map((c) => [c.table_name, c.definition]));
      expect(Object.keys(definition).sort()).toEqual(
        [...new Set(columns.map((c) => c.table_name))].sort(),
      );
      expect(columns.length).toBeGreaterThan(30);
      for (const { table_name, column_name } of columns) {
        expect(definition[table_name], `${table_name}.${column_name}`).toMatch(
          /^CHECK \(\('NaN'::numeric <> ALL \(ARRAY\[/,
        );
        expect(definition[table_name], `${table_name}.${column_name}`).toMatch(
          new RegExp(`[\\[ ]${column_name}[,\\]]`),
        );
      }
    });
  });
});

class Rollback extends Error {
  constructor() {
    super('rollback');
  }
}
