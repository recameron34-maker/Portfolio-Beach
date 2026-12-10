import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { sql } from 'drizzle-orm';
import { createTestDb } from '../testing.js';
import type { DbHandle } from '../client.js';
import { withUserContext } from '../context.js';
import type { Tx, UserContext } from '../context.js';
import { APP_ROLES } from '../roles.js';
import { expectDbRejection } from '../test-utils.js';
import { actors, ids, loadFixture, PACKAGE_NOTE_SCOPE } from './fixture.js';
import { ACTOR_NAMES } from './matrix.js';
import type { ActorName } from './matrix.js';

/** What each reference version may be cited for: the reports, bases and formats that cite it today. */
const PACKAGE_NOTE = JSON.parse(PACKAGE_NOTE_SCOPE) as unknown;
const GROSS_PACKAGE_NOTE = {
  reports: ['package'],
  bases: ['gross'],
  formats: ['xlsx', 'docx', 'pptx'],
};
const WEEKLY_NOTE = { reports: ['weekly'], bases: ['gross'], formats: ['xlsx', 'pdf'] };

/** The wording migration 0034 seeds, by code: the note sentences config held on the day of the migration. */
const REFERENCE_WORDING = [
  {
    code: 'basis_gross',
    text: 'These figures are gross of fees and carry.',
    applies_to: GROSS_PACKAGE_NOTE,
  },
  {
    code: 'classification',
    text: 'Highly Confidential: client data, prepared for the client named in this package.',
    applies_to: PACKAGE_NOTE,
  },
  {
    code: 'entered_in_period',
    text: 'New this quarter: the position was entered in the quarter, so it has no begin NAV.',
    applies_to: PACKAGE_NOTE,
  },
  {
    code: 'no_mark',
    text: 'Not calculable: no locked mark on or before the end of the quarter.',
    applies_to: PACKAGE_NOTE,
  },
  {
    code: 'stale_valuation',
    text: 'Carried at the mark of {markDate}, rolled forward for cash flows since.',
    applies_to: PACKAGE_NOTE,
  },
  {
    code: 'weekly_classification',
    text: 'Highly Confidential: internal report, prepared for the investment team.',
    applies_to: WEEKLY_NOTE,
  },
];

const APPROVER = '10000000-0000-4000-8000-000000000004';
const AUDITOR = '10000000-0000-4000-8000-000000000007';
const IR_A = '10000000-0000-4000-8000-000000000005';

/**
 * The disclosure library (migration 0034, docs/18 section 20, decision 0031 D25): the reference
 * wording seeded Approved, versions written by investor relations and approved by another
 * person, wording that never changes once written, no two Approved versions of a code in effect
 * on one day, nothing out of Retired, no delete.
 */
describe('rpt.disclosure', () => {
  let handle: DbHandle;
  let seeded: Record<string, unknown>[];
  beforeAll(async () => {
    handle = await createTestDb();
    seeded = await handle.query<Record<string, unknown>>(
      `select code, version, text, state::text as state, origin, written_by, approved_by, approved_at,
         effective_from::text as effective_from, effective_to::text as effective_to, applies_to
       from rpt.disclosure order by code, version`,
    );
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

  const insertVersion = (
    over: { code?: string; version?: number; from?: string; state?: string; origin?: string },
    writtenBy: string | null,
    approvedBy: string | null,
  ): string =>
    `insert into rpt.disclosure (code, version, text, effective_from, applies_to, state, origin, written_by, approved_by, approved_at) values ('${over.code ?? 'basis_gross'}', ${over.version ?? 3}, 'These figures are gross of fees and of carried interest.', '${over.from ?? '2025-01-01'}', '${JSON.stringify(GROSS_PACKAGE_NOTE)}', '${over.state ?? 'Approved'}', '${over.origin ?? 'written'}', ${writtenBy === null ? 'null' : `'${writtenBy}'`}, ${approvedBy === null ? 'null' : `'${approvedBy}'`}, ${approvedBy === null ? 'null' : 'now()'})`;
  const APPROVE_DRAFT = `update rpt.disclosure set state = 'Approved', approved_by = pb.current_user_id(), approved_at = now() where id = '${ids.disclosureClassificationDraft}'`;
  const retire = (code: string, version: number, end: string): string =>
    `update rpt.disclosure set state = 'Retired', effective_to = '${end}' where code = '${code}' and version = ${version}`;
  /** Every role at once, as the user who wrote the fixture's Draft. */
  const EVERY_ROLE: UserContext = { userId: IR_A, roles: APP_ROLES, clientIds: [ids.clientA] };

  describe('the reference wording', () => {
    it('is seeded as Approved version 1 of each code, of origin reference, with no author or approver, from 1 January 2000 with no end', () => {
      expect(seeded).toEqual(
        REFERENCE_WORDING.map((w) => ({
          ...w,
          version: 1,
          state: 'Approved',
          origin: 'reference',
          written_by: null,
          approved_by: null,
          approved_at: null,
          effective_from: '2000-01-01',
          effective_to: null,
        })),
      );
    });

    // Deleted with the two config blocks, once the library serves the sentences (slice S28).
    it('is the sentences config/definitions.json holds: the package notes by their code, the weekly classification as weekly_classification', () => {
      const config = JSON.parse(
        readFileSync(new URL('../../../../config/definitions.json', import.meta.url), 'utf8'),
      ) as {
        reporting: {
          packageNotes: Record<string, string>;
          weeklyNotes: Record<string, string>;
        };
      };
      const { _note: _p, ...packageNotes } = config.reporting.packageNotes;
      const { _note: _w, ...weeklyNotes } = config.reporting.weeklyNotes;
      const fromConfig = {
        ...packageNotes,
        ...Object.fromEntries(Object.entries(weeklyNotes).map(([c, t]) => [`weekly_${c}`, t])),
      };
      expect(Object.fromEntries(REFERENCE_WORDING.map((w) => [w.code, w.text]))).toEqual(
        fromConfig,
      );
    });

    it('no role writes a version of origin reference, and no command makes a version one', async () => {
      const contexts = [...ACTOR_NAMES.map(contextOf), EVERY_ROLE];
      for (const ctx of contexts) {
        for (const statement of [
          insertVersion({ origin: 'reference' }, null, null),
          insertVersion({ origin: 'reference', state: 'Draft' }, null, null),
          insertVersion({ origin: 'reference', state: 'Draft' }, ctx.userId, null),
          `update rpt.disclosure set origin = 'reference', written_by = null where id = '${ids.disclosureBasisGrossV2}'`,
          `update rpt.disclosure set origin = 'reference' where id = '${ids.disclosureClassificationDraft}'`,
        ])
          await refused(ctx, /row-level security|permission denied/, statement);
      }
    });

    it('keeps its wording: no role changes the code, version, text, scope or start of a reference version, and nor does the owner', async () => {
      const changes = [
        "text = 'Not calculable this quarter.'",
        "code = 'no_mark_v2'",
        'version = 2',
        `applies_to = '${JSON.stringify(GROSS_PACKAGE_NOTE)}'`,
        "effective_from = '2001-01-01'",
      ];
      for (const change of changes) {
        const statement = `update rpt.disclosure set ${change} where code = 'no_mark' and version = 1`;
        for (const ctx of [...ACTOR_NAMES.map(contextOf), EVERY_ROLE])
          await refused(ctx, /permission denied/, statement);
        await refused('owner', /never change/, statement);
      }
    });
  });

  describe('two people', () => {
    it('whoever wrote a version does not approve it, even holding both roles', async () => {
      await refused(
        EVERY_ROLE,
        /approver_is_not_author/,
        retire('classification', 1, '2024-06-30'),
        APPROVE_DRAFT,
      );
      await refused(
        'owner',
        /approver_is_not_author/,
        insertVersion({ from: '2025-01-01' }, IR_A, IR_A),
      );
      // Another approver approves it.
      await allowed(
        contextOf('approver'),
        retire('classification', 1, '2024-06-30'),
        APPROVE_DRAFT,
      );
    });

    it('an approver approves in their own name and no other', async () => {
      await refused(
        contextOf('approver'),
        /own name/,
        retire('classification', 1, '2024-06-30'),
        `update rpt.disclosure set state = 'Approved', approved_by = '${AUDITOR}', approved_at = now() where id = '${ids.disclosureClassificationDraft}'`,
      );
    });

    it('investor relations write a Draft and no other state, in their own name', async () => {
      const ir = contextOf('investor_relations(A)');
      await allowed(ir, insertVersion({ state: 'Draft' }, IR_A, null));
      await refused(ir, /row-level security/, insertVersion({ state: 'Draft' }, APPROVER, null));
      await refused(ir, /row-level security/, insertVersion({}, IR_A, APPROVER));
    });
  });

  describe('two Approved versions of one code cannot be in effect on one day', () => {
    it('a Draft is not approved while the version before it is in effect on its first day', async () => {
      const approver = contextOf('approver');
      await refused(approver, /in effect on one day/, APPROVE_DRAFT);
      // Ending the reference version on the Draft's first day still shares that day.
      await refused(
        approver,
        /in effect on one day/,
        retire('classification', 1, '2024-07-01'),
        APPROVE_DRAFT,
      );
      // Ending it the day before leaves no day shared.
      await allowed(approver, retire('classification', 1, '2024-06-30'), APPROVE_DRAFT);
    });

    it('holds for the owner too, and a Retired version counts for the days it was in effect', async () => {
      // Version 1 of basis_gross is Retired at 30 June 2024 and version 2 is in effect from 1 July.
      await refused(
        'owner',
        /in effect on one day/,
        insertVersion({ from: '2025-01-01' }, IR_A, APPROVER),
      );
      await refused(
        'owner',
        /in effect on one day/,
        retire('basis_gross', 2, '2024-12-31'),
        insertVersion({ from: '2024-06-30' }, IR_A, APPROVER),
      );
      await allowed(
        'owner',
        retire('basis_gross', 2, '2024-12-31'),
        insertVersion({ from: '2025-01-01' }, IR_A, APPROVER),
      );
      // A Draft is in effect on no day, so it never clashes.
      await allowed('owner', insertVersion({ from: '2024-08-01', state: 'Draft' }, IR_A, null));
    });
  });

  describe('the moves', () => {
    it('a Draft moves to Approved and to nothing else', async () => {
      await refused(
        contextOf('approver'),
        /only moves to Approved/,
        `update rpt.disclosure set state = 'Retired', effective_to = '2030-01-01' where id = '${ids.disclosureClassificationDraft}'`,
      );
    });

    it('an Approved version moves to Retired with an end on or after its start, and to nothing else', async () => {
      const approver = contextOf('approver');
      await refused(approver, /check constraint/, retire('no_mark', 1, '1999-12-31'));
      await allowed(approver, retire('no_mark', 1, '2000-01-01'));
      await refused(
        approver,
        /only moves to Retired/,
        `update rpt.disclosure set approved_at = now() where code = 'no_mark' and version = 1`,
      );
      await refused(
        approver,
        /check constraint/,
        `update rpt.disclosure set state = 'Retired' where code = 'no_mark' and version = 1`,
      );
    });

    it('nothing moves out of Retired, or changes in it, the owner neither', async () => {
      for (const change of [
        "state = 'Approved', effective_to = null",
        "effective_to = '2030-12-31'",
      ]) {
        const statement = `update rpt.disclosure set ${change} where code = 'basis_gross' and version = 1`;
        await refused(contextOf('approver'), /row-level security/, statement);
        await refused('owner', /Retired/, statement);
      }
    });

    it('Approved wording never changes, the owner neither: a change is a new version', async () => {
      for (const change of [
        "text = 'These figures are gross.'",
        'version = 5',
        `written_by = '${APPROVER}'`,
      ])
        await refused(
          'owner',
          /never change/,
          `update rpt.disclosure set ${change} where id = '${ids.disclosureBasisGrossV2}'`,
        );
    });

    it('nobody deletes a version, the owner neither', async () => {
      await refused(
        'owner',
        /immutable/,
        `delete from rpt.disclosure where id = '${ids.disclosureClassificationDraft}'`,
      );
    });
  });

  it('a Draft is read by investor relations and approvers alone, and its past image by approvers alone', async () => {
    const read = async (name: ActorName, table: string, where: string): Promise<number> =>
      withUserContext(handle.db, contextOf(name), async (tx) => {
        const r = await tx.execute<{ n: number }>(
          sql.raw(`select count(*)::int as n from ${table} where ${where}`),
        );
        return r.rows[0]?.n ?? -1;
      });
    for (const name of ACTOR_NAMES) {
      expect(
        await read(name, 'rpt.disclosure', `id = '${ids.disclosureClassificationDraft}'`),
        name,
      ).toBe(name === 'approver' || name === 'investor_relations(A)' ? 1 : 0);
      expect(
        await read(
          name,
          'rpt.disclosure_history',
          `row_id = '${ids.disclosureClassificationDraft}'`,
        ),
        name,
      ).toBe(name === 'approver' ? 1 : 0);
    }
  });
});

class Rollback extends Error {
  constructor() {
    super('rollback');
  }
}
