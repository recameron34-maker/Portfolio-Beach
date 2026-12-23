import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { sql } from 'drizzle-orm';
import { createTestDb } from '../testing.js';
import type { DbHandle } from '../client.js';
import { withUserContext } from '../context.js';
import type { Tx } from '../context.js';
import { expectDbRejection } from '../test-utils.js';
import { actors, contextOf, ids, loadFixture } from './fixture.js';
import type { ActorName } from './matrix.js';

/**
 * Migration 0096 (decision 0041 D32): tasks, comments and reminders follow the record they are
 * about. Who reads and writes each table is in the matrix; here is what the tables hold to
 * themselves, the kinds a task can be about, and the question of the walls about another person.
 */
describe('my work: tasks, comments and reminders (migration 0096)', () => {
  let handle: DbHandle;
  beforeAll(async () => {
    handle = await createTestDb();
    await loadFixture(handle);
  });
  afterAll(async () => {
    await handle.close();
  });

  class Rollback extends Error {}
  const as = (name: ActorName) => {
    const actor = actors.find((a) => a.name === name);
    if (actor === undefined) throw new Error(`no actor ${name}`);
    return contextOf(actor);
  };
  const attempt = async (name: ActorName | 'owner', ...statements: string[]): Promise<void> => {
    const run = async (tx: Tx): Promise<void> => {
      for (const statement of statements) await tx.execute(sql.raw(statement));
      throw new Rollback();
    };
    await (name === 'owner'
      ? handle.db.transaction(run)
      : withUserContext(handle.db, as(name), run));
  };
  const allowed = (name: ActorName | 'owner', ...statements: string[]): Promise<void> =>
    expect(attempt(name, ...statements)).rejects.toBeInstanceOf(Rollback);
  const refused = (
    name: ActorName | 'owner',
    pattern: RegExp,
    ...statements: string[]
  ): Promise<void> => expectDbRejection(attempt(name, ...statements), pattern);
  const answer = async (name: ActorName, expression: string): Promise<unknown> =>
    withUserContext(handle.db, as(name), async (tx) => {
      const result = await tx.execute<{ answer: unknown }>(
        sql.raw(`select ${expression} as answer`),
      );
      return result.rows[0]?.answer;
    });

  const task = (entity: string, id: string | null, extra = ''): string =>
    `insert into ops.task (regarding_entity, regarding_id, title${extra === '' ? '' : ', asked_by, asked_on'})
     values ('${entity}', ${id === null ? 'null' : `'${id}'`}, 'Do it'${extra})`;

  it('is about one record or about none, and never about another task', async () => {
    await allowed('operations', task('none', null));
    await refused('owner', /task_about_one/, task('none', ids.investment1));
    await refused('owner', /task_about_one/, task('core.investment', null));
    await refused('owner', /task_not_about_a_task/, task('ops.task', ids.taskOpen));
  });

  it('keeps who asked for a client only, and what was written for a task that is done', async () => {
    const asked = `, 'Their controller', '2024-10-07'`;
    await allowed('operations', task('core.client', ids.clientA, asked));
    await refused('owner', /task_question/, task('core.investment', ids.investment1, asked));
    const close = `closed_by = '${ids.users.operations}', closed_at = now(), closing_note = 'Sent.'`;
    await allowed(
      'operations',
      `update ops.task set state = 'done', ${close} where id = '${ids.taskOpen}'`,
      // Opened again, it still says what was answered.
      `update ops.task set state = 'open' where id = '${ids.taskOpen}'`,
    );
    await refused(
      'owner',
      /task_closed/,
      `update ops.task set state = 'done', closing_note = 'Sent.' where id = '${ids.taskOpen}'`,
    );
  });

  it('answers for every kind of record it knows, and nothing for one it does not', async () => {
    const open: [string, string][] = [
      ['core.vehicle', ids.vehicle],
      ['core.client', ids.clientA],
      ['core.portfolio_company', ids.company1],
      ['core.sponsor', ids.sponsor],
      ['core.sponsor_fund', ids.sponsorFund],
      ['core.investment', ids.investment1],
      ['core.commitment', ids.commitmentPooled],
      ['deal.opportunity', ids.opportunityOpen],
      ['deal.diligence_task', ids.diligenceTaskOpen],
      ['deal.closing', ids.closingOpen],
      ['mon.valuation', ids.valuationLocked],
      ['mon.capital_notice', ids.capitalNoticeOpen],
      ['mon.deal_change_request', ids.changeRequestOpen],
      ['mon.underwriting_case', ids.underwritingCaseOpen],
      ['doc.document', ids.documentOpen],
      ['rpt.package', ids.packageA],
      ['rel.interaction', ids.interactionOpen],
    ];
    for (const [entity, id] of open)
      expect(
        await answer('deal_team', `pb.record_visible('${entity}', '${id}')`),
        `${entity} for the deal team`,
      ).toBe(true);
    // A kind the list does not hold is closed, whatever id is given. A task is one: nothing is said
    // about it but its own words.
    expect(await answer('deal_team', `pb.record_visible('core.wall', '${ids.wall}')`)).toBe(false);
    expect(await answer('deal_team', `pb.record_visible('ops.task', '${ids.taskOpen}')`)).toBe(
      false,
    );
    await refused(
      'deal_team',
      /row-level security/,
      `insert into ops.comment (entity, entity_id, body, created_by) values ('ops.task', '${ids.taskOpen}', 'Done soon.', '${ids.users.dealTeam}')`,
    );
    expect(
      await answer('deal_team', `pb.record_visible('core.vehicle', '${ids.investment1}')`),
    ).toBe(false);
    expect(await answer('deal_team', `pb.record_visible('core.vehicle', null)`)).toBe(false);
  });

  it('is closed for everything behind the wall to whoever is outside it, and open inside', async () => {
    const walled: [string, string][] = [
      ['core.portfolio_company', ids.company2],
      ['core.sponsor', ids.sponsorWalled],
      ['core.investment', ids.investmentWalled],
      // On no wall of its own: its sponsor is.
      ['core.investment', ids.investmentSponsorWalled],
      ['core.commitment', ids.commitmentFundWalled],
      ['deal.opportunity', ids.opportunityWalled],
      ['deal.diligence_task', ids.diligenceTaskWalled],
      ['deal.closing', ids.closingWalled],
      ['mon.valuation', ids.valuationWalledDraft],
      ['mon.capital_notice', ids.capitalNoticeWalled],
      ['mon.capital_notice', ids.capitalNoticeFundWalled],
      ['mon.deal_change_request', ids.changeRequestWalled],
      ['mon.underwriting_case', ids.underwritingCaseWalled],
      ['doc.document', ids.documentWalled],
      ['rpt.package', ids.packageWalledA],
      ['rel.interaction', ids.interactionWalled],
    ];
    for (const [entity, id] of walled) {
      const asked = `pb.record_visible('${entity}', '${id}')`;
      expect(await answer('operations', asked), `${entity} ${id} outside`).toBe(false);
      expect(await answer('wall_member(deal_team)', asked), `${entity} ${id} inside`).toBe(true);
    }
  });

  it('says of another person whether the walls of a record let them in', async () => {
    const outside = ids.users.operations;
    const inside = ids.users.wallMember;
    const of = (entity: string, id: string, person: string): string =>
      `pb.person_inside('${entity}', '${id}', '${person}')`;
    const walled: [string, string][] = [
      ['core.investment', ids.investmentWalled],
      ['core.investment', ids.investmentSponsorWalled],
      ['core.commitment', ids.commitmentFundWalled],
      ['core.portfolio_company', ids.company2],
      ['deal.opportunity', ids.opportunityWalled],
      ['deal.diligence_task', ids.diligenceTaskWalled],
      ['mon.valuation', ids.valuationWalledDraft],
      ['mon.capital_notice', ids.capitalNoticeFundWalled],
      ['doc.document', ids.documentWalled],
    ];
    for (const [entity, id] of walled) {
      expect(await answer('wall_member(deal_team)', of(entity, id, inside)), entity).toBe(true);
      expect(await answer('wall_member(deal_team)', of(entity, id, outside)), entity).toBe(false);
      // Whoever is outside is told no of everybody, which is what they are told of a record that is not there.
      expect(await answer('operations', of(entity, id, inside)), entity).toBe(false);
    }
    expect(await answer('operations', of('core.investment', ids.investment1, outside))).toBe(true);
    expect(await answer('operations', of('core.vehicle', ids.vehicle, outside))).toBe(true);
  });

  it('asks each question of the walls with one plan, however deep it goes', async () => {
    // Without "offset 0" the planner makes two of every "exists", and two of each inside it: the
    // names that wait for a person took twelve seconds to plan, for no row at all.
    const { rows } = await handle.db.execute<{ policy: string; rule: string }>(
      sql.raw(`select tablename || '.' || policyname as policy, coalesce(qual, '') || coalesce(with_check, '') as rule
        from pg_policies where schemaname = 'ops' and tablename in ('task', 'comment', 'comment_mention')
        order by 1`),
    );
    const asked = (rule: string, what: RegExp): number => rule.match(what)?.length ?? 0;
    const deep = rows.filter(({ rule }) => asked(rule, /EXISTS/g) > 0);
    expect(deep.map(({ policy }) => policy)).toEqual([
      'comment.read_with_record',
      'comment.say_it',
      'comment_mention.name_someone',
      'comment_mention.read_with_comment',
      'task.follows_record',
    ]);
    for (const { policy, rule } of deep)
      expect(asked(rule, /OFFSET 0/g), policy).toBe(asked(rule, /EXISTS/g));
  });

  it('keeps a comment as it was written', async () => {
    const say = (body: string): string =>
      `insert into ops.comment (entity, entity_id, body, created_by) values ('core.investment', '${ids.investment1}', ${body}, '${ids.users.operations}')`;
    await allowed('operations', say(`repeat('a', 2000)`));
    await refused('operations', /comment_check|comment_body_check/, say(`repeat('a', 2001)`));
    await refused('operations', /comment_check|comment_body_check/, say(`'   '`));
    // Nobody at all, the owner of the tables included.
    await refused(
      'owner',
      /./,
      `update ops.comment set body = 'Otherwise' where id = '${ids.commentOpen}'`,
    );
    await refused('owner', /./, `delete from ops.comment where id = '${ids.commentOpen}'`);
    await refused(
      'deal_team',
      /permission denied/,
      `delete from ops.comment where id = '${ids.commentOpen}'`,
    );
  });

  it('is opened once, by the person it names', async () => {
    const open = `update ops.comment_mention set opened_at = now() where comment_id = '${ids.commentOpen}'`;
    await withUserContext(handle.db, as('operations'), async (tx) => {
      const first = await tx.execute(sql.raw(`${open} returning user_id`));
      expect(first.rows).toHaveLength(1);
      const second = await tx.execute(sql.raw(`${open} returning user_id`));
      expect(second.rows).toHaveLength(0);
      throw new Rollback();
    }).catch((error: unknown) => {
      if (!(error instanceof Rollback)) throw error;
    });
  });

  it('asks a fund for one statement of each commitment and one tax form for each vehicle', async () => {
    const row = (columns: string, values: string): string =>
      `insert into doc.expected_document (${columns}, period_end, due_date) values (${values}, '2024-12-31', '2025-04-30')`;
    const statement = row(
      'commitment_id, doc_type',
      `'${ids.commitmentPooled}', 'doc_type.capital_account_statement'`,
    );
    await allowed('owner', statement);
    await refused('owner', /expected_document_commitment_key/, statement, statement);
    const tax = row(
      'sponsor_fund_id, vehicle_id, doc_type',
      `'${ids.sponsorFund}', '${ids.vehicle}', 'doc_type.k1'`,
    );
    const accounts = row(
      'sponsor_fund_id, doc_type',
      `'${ids.sponsorFund}', 'doc_type.audited_financials'`,
    );
    await allowed('owner', tax, accounts);
    await refused('owner', /expected_document_sponsor_fund_key/, tax, tax);
    await refused('owner', /expected_document_sponsor_fund_key/, accounts, accounts);
    await refused(
      'owner',
      /expected_document_from_one/,
      row(
        'commitment_id, investment_id, doc_type',
        `'${ids.commitmentPooled}', '${ids.investment1}', 'doc_type.k1'`,
      ),
    );
    await refused(
      'owner',
      /expected_document_vehicle_of_fund/,
      row(
        'investment_id, vehicle_id, doc_type',
        `'${ids.investment1}', '${ids.vehicle}', 'doc_type.k1'`,
      ),
    );
  });
});
