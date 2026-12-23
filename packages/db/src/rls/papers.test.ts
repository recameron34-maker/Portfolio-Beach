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
 * Migration 0064 (decision 0041 D24): the papers of a deal, and what a person writes down about a
 * call or a meeting. Who reads and writes each table is in the matrix; here is what the tables
 * themselves hold to, and every way round the wall of a deal.
 */
describe('the papers of a deal and what is written down by hand (migration 0064)', () => {
  let handle: DbHandle;
  beforeAll(async () => {
    handle = await createTestDb();
    await loadFixture(handle);
  });
  afterAll(async () => {
    await handle.close();
  });

  type As = UserContext | 'owner';
  /** Runs statements in one transaction that is rolled back, so each case starts from the fixture. */
  const attempt = async (ctx: As, ...statements: string[]): Promise<void> => {
    const run = async (tx: Tx): Promise<void> => {
      for (const statement of statements) await tx.execute(sql.raw(statement));
      throw new Rollback();
    };
    await (ctx === 'owner' ? handle.db.transaction(run) : withUserContext(handle.db, ctx, run));
  };
  const allowed = async (ctx: As, ...statements: string[]): Promise<void> => {
    await expect(attempt(ctx, ...statements)).rejects.toBeInstanceOf(Rollback);
  };
  const refused = (ctx: As, pattern: RegExp, ...statements: string[]): Promise<void> =>
    expectDbRejection(attempt(ctx, ...statements), pattern);
  /** What a person reads after `before` was done by the owner, all of it rolled back. */
  const readAfter = async (
    ctx: UserContext,
    before: readonly string[],
    query: string,
  ): Promise<Record<string, unknown>[]> => {
    let found: Record<string, unknown>[] = [];
    await expect(
      handle.db.transaction(async (tx) => {
        for (const statement of before) await tx.execute(sql.raw(statement));
        await tx.execute(sql`select set_config('app.user_id', ${ctx.userId}, true)`);
        await tx.execute(sql`select set_config('app.roles', ${ctx.roles.join(',')}, true)`);
        await tx.execute(sql`set local role pb_app`);
        found = (await tx.execute(sql.raw(query))).rows;
        throw new Rollback();
      }),
    ).rejects.toBeInstanceOf(Rollback);
    return found;
  };

  const as = (name: ActorName): UserContext => {
    const actor = actors.find((a) => a.name === name);
    if (actor === undefined) throw new Error(`no actor ${name}`);
    return contextOf(actor);
  };
  const dealTeam = as('deal_team');
  const operations = as('operations');
  const member = as('wall_member(deal_team)');
  const insertInto =
    (table: string) =>
    (columns: Record<string, string>): string =>
      `insert into ${table} (${Object.keys(columns).join(', ')}) values (${Object.values(columns).join(', ')})`;

  const paper = (more: Record<string, string>): string =>
    insertInto('doc.document')({
      source_system: "'local_folder'",
      source_item_id: "'uploads/one.docx'",
      file_name: "'one.docx'",
      folder: "'uploads'",
      title: "'one'",
      content_hash: "'one-hash'",
      size_bytes: '10',
      received_at: 'now()',
      ...more,
    });
  const ofDeal = (deal: string): Record<string, string> => ({ opportunity_id: `'${deal}'` });

  describe('doc.document', () => {
    it('has one home: a deal, or a position with its fund, never both', async () => {
      await allowed('owner', paper(ofDeal(ids.opportunityOpen)));
      for (const other of [
        { investment_id: `'${ids.investment1}'` },
        { sponsor_fund_id: `'${ids.sponsorFund}'` },
      ])
        await refused(
          'owner',
          /document_one_home/,
          paper({ ...ofDeal(ids.opportunityOpen), ...other }),
        );
    });

    it('keeps the same content once for each deal and once for everything else', async () => {
      const everywhere = [
        paper({}),
        paper(ofDeal(ids.opportunityOpen)),
        paper(ofDeal(ids.opportunityWalled)),
      ];
      await allowed('owner', ...everywhere);
      await refused('owner', /document_source_item_key/, ...everywhere, paper({}));
      await refused(
        'owner',
        /document_source_item_key/,
        ...everywhere,
        paper(ofDeal(ids.opportunityWalled)),
      );
    });

    it('does not tell somebody outside the wall that a deal has the same file', async () => {
      // The key is the only thing in the database that could: their own copy goes in beside it.
      await handle.exec('begin');
      try {
        await handle.exec(paper(ofDeal(ids.opportunityWalled)));
        await handle.exec('savepoint before_theirs');
        await handle.exec(paper({}));
      } finally {
        await handle.exec('rollback');
      }
    });
  });

  describe('what is read from a document', () => {
    const run = 'f6400000-0000-4000-8000-0000000000a1';
    const reading = (document: string): string[] => [
      insertInto('doc.extraction_run')({
        id: `'${run}'`,
        document_id: `'${document}'`,
        schema_id: "'quarterly_financials'",
        prompt_id: "'quarterly_extraction'",
        prompt_version: "'1'",
      }),
      insertInto('stg.extracted_value')({
        run_id: `'${run}'`,
        field: "'revenue_ltm'",
        value: "'1.00'",
        unit: "'USD_M'",
        page: '1',
        quote: "'LTM revenue 1.00'",
      }),
    ];
    const seen = `select (select count(*)::int from doc.extraction_run where id = '${run}') as runs,
      (select count(*)::int from stg.extracted_value where run_id = '${run}') as figures`;

    it('is read where the document is: a reading of a walled deal and its figures stay inside', async () => {
      expect(await readAfter(dealTeam, reading(ids.documentDealWalled), seen)).toEqual([
        { runs: 0, figures: 0 },
      ]);
      expect(await readAfter(member, reading(ids.documentDealWalled), seen)).toEqual([
        { runs: 1, figures: 1 },
      ]);
      expect(await readAfter(dealTeam, reading(ids.documentDealOpen), seen)).toEqual([
        { runs: 1, figures: 1 },
      ]);
    });

    it('an exception about a paper of a walled deal is read inside the wall', async () => {
      const exception = insertInto('ops.data_exception')({
        source: "'documents'",
        entity: "'doc.document'",
        entity_id: `'${ids.documentDealWalled}'`,
        rule_id: "'DOC-READ-01'",
        severity: "'exception_severity.high'",
      });
      const count = `select count(*)::int as n from ops.data_exception where entity_id = '${ids.documentDealWalled}'`;
      expect(await readAfter(operations, [exception], count)).toEqual([{ n: 0 }]);
      expect(await readAfter(member, [exception], count)).toEqual([{ n: 1 }]);
    });
  });

  describe('rel.interaction', () => {
    const written = (more: Record<string, string> = {}): string =>
      insertInto('rel.interaction')({
        sponsor_id: `'${ids.sponsor}'`,
        type: "'meeting'",
        occurred_at: "'2024-10-01T12:00:00Z'",
        note: "'They will send the letter.'",
        captured_by: `'${ids.users.dealTeam}'`,
        ...more,
      });
    const captured = (more: Record<string, string> = {}): string =>
      insertInto('rel.interaction')({
        sponsor_id: `'${ids.sponsor}'`,
        type: "'email'",
        occurred_at: "'2024-10-01T12:00:00Z'",
        subject_hash: "repeat('c', 64)",
        captured_by: `'${ids.users.dealTeam}'`,
        source_message_id: "'papers-message'",
        ...more,
      });

    it('takes a call, a meeting and a note by hand, with words of 1 to 4,000 characters', async () => {
      for (const type of ['call', 'meeting', 'note'])
        await allowed('owner', written({ type: `'${type}'` }));
      await allowed('owner', written({ note: "repeat('x', 4000)" }));
      await refused('owner', /note_check/, written({ note: "repeat('x', 4001)" }));
      await refused('owner', /note_check|by_hand/, written({ note: "''" }));
      await refused('owner', /interaction_by_hand/, written({ note: 'null' }));
    });

    it('takes no mail and no event by hand: those are captured or they are not here', async () => {
      for (const type of ['email', 'event'])
        await refused('owner', /interaction_by_hand/, written({ type: `'${type}'` }));
    });

    it('holds no text of a captured message, whatever its kind (rule 4, SEC-6.4)', async () => {
      for (const type of ['email', 'event', 'call', 'meeting']) {
        await allowed('owner', captured({ type: `'${type}'` }));
        await refused(
          'owner',
          /interaction_captured/,
          captured({ type: `'${type}'`, note: "'The body of the message.'" }),
        );
      }
      await refused('owner', /interaction_captured/, captured({ type: "'note'" }));
      await refused('owner', /interaction_captured/, captured({ subject_hash: 'null' }));
      // Nor afterwards: a captured message changes only by being removed.
      await refused(
        dealTeam,
        /changes only by being removed/,
        `update rel.interaction set note = 'The body of the message.' where id = '${ids.interactionOpen}'`,
      );
    });

    it('carries nothing a model wrote', async () => {
      await refused(
        'owner',
        /interaction_by_hand/,
        written({
          ai_summary: "'A summary.'",
          prompt_id: "'interaction_summary'",
          prompt_version: "'1'",
          model_id: "'mock'",
        }),
      );
    });

    it('is about its sponsor and at most one deal or one position', async () => {
      const deal = { opportunity_id: `'${ids.opportunityOpen}'` };
      const position = { investment_id: `'${ids.investment1}'` };
      await allowed('owner', written(deal));
      await allowed('owner', written(position));
      await refused('owner', /interaction_about_one/, written({ ...deal, ...position }));
    });

    it('is corrected by its writer: the kind, the day and the words, and nothing else', async () => {
      const set = (what: string): string =>
        `update rel.interaction set ${what} where id = '${ids.noteDealOpen}'`;
      await allowed(
        dealTeam,
        set("type = 'meeting', occurred_at = '2024-09-11T12:00:00Z', note = 'In November.'"),
      );
      for (const what of [
        `captured_by = '${ids.users.operations}'`,
        'opportunity_id = null',
        `opportunity_id = null, investment_id = '${ids.investment1}'`,
        "source_message_id = 'made-up', subject_hash = repeat('d', 64), note = null",
      ])
        await refused('owner', /keeps its writer and what it is about/, set(what));
    });

    it('keeps the earlier words of a corrected note, for whoever reads the note', async () => {
      const id = ids.noteDealWalled;
      const corrected = `update rel.interaction set note = 'A longer one.' where id = '${id}'`;
      const words = `select op, row_image->>'note' as note from rel.interaction_history where row_id = '${id}' order by history_id`;
      expect(await readAfter(member, [corrected], words)).toEqual([
        { op: 'INSERT', note: 'The seller asked for a shorter exclusivity.' },
        { op: 'UPDATE', note: 'A longer one.' },
      ]);
      expect(await readAfter(dealTeam, [corrected], words)).toEqual([]);
      expect(await readAfter(operations, [corrected], words)).toEqual([]);
    });

    it('a removed note keeps no words on its row, and nobody but its writer finds it', async () => {
      const removed = `update rel.interaction set removed_at = now(), note = null where id = '${ids.noteDealOpen}'`;
      await refused(
        dealTeam,
        /interaction_by_hand/,
        `update rel.interaction set removed_at = now() where id = '${ids.noteDealOpen}'`,
      );
      const count = `select count(*)::int as n from rel.interaction where id = '${ids.noteDealOpen}'`;
      const images = `select count(*)::int as n from rel.interaction_history where row_id = '${ids.noteDealOpen}'`;
      const step = `select count(*)::int as n from ops.task where id = '${ids.nextStepOpen}'`;
      for (const query of [count, images, step]) {
        expect(await readAfter(operations, [], query), query).toEqual([{ n: 1 }]);
        expect(await readAfter(operations, [removed], query), query).toEqual([{ n: 0 }]);
      }
      expect(await readAfter(dealTeam, [removed], count)).toEqual([{ n: 1 }]);
      await refused(
        dealTeam,
        /was removed and cannot change/,
        removed,
        `update rel.interaction set note = 'Back again.', removed_at = null where id = '${ids.noteDealOpen}'`,
      );
    });

    it('keeps no history of a captured message, so nothing of one that is removed is left (SEC-13.2)', async () => {
      const images = `select count(*)::int as n from rel.interaction_history where row_id = '${ids.interactionOpen}'`;
      const removed = `update rel.interaction set removed_at = now(), ai_summary = null, subject_hash = null where id = '${ids.interactionOpen}'`;
      expect(await handle.query(images)).toEqual([{ n: 0 }]);
      await allowed(dealTeam, removed);
      expect(await readAfter(dealTeam, [captured(), removed], images)).toEqual([{ n: 0 }]);
    });

    it('is inside the wall of its position as it is inside the wall of its deal', async () => {
      const about = written({
        id: "'f6400000-0000-4000-8000-0000000000b1'",
        investment_id: `'${ids.investmentWalled}'`,
        captured_by: `'${ids.users.wallMember}'`,
      });
      const count =
        "select count(*)::int as n from rel.interaction where id = 'f6400000-0000-4000-8000-0000000000b1'";
      expect(await readAfter(dealTeam, [about], count)).toEqual([{ n: 0 }]);
      expect(await readAfter(member, [about], count)).toEqual([{ n: 1 }]);
    });
  });

  it('a task about anything else is read where its record is (migration 0096)', async () => {
    const task = insertInto('ops.task')({
      id: "'f6400000-0000-4000-8000-0000000000c1'",
      regarding_entity: "'mon.valuation'",
      regarding_id: `'${ids.valuationLocked}'`,
      title: "'Look at the value'",
    });
    const count =
      "select count(*)::int as n from ops.task where id = 'f6400000-0000-4000-8000-0000000000c1'";
    expect(await readAfter(as('viewer'), [task], count)).toEqual([{ n: 1 }]);
  });
});

class Rollback extends Error {
  constructor() {
    super('rollback');
  }
}
