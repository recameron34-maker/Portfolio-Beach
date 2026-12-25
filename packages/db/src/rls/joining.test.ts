import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { sql } from 'drizzle-orm';
import { createTestDb } from '../testing.js';
import type { DbHandle } from '../client.js';
import { withUserContext } from '../context.js';
import type { Tx } from '../context.js';
import { expectDbRejection } from '../test-utils.js';
import { actors, contextOf, ids, loadFixture } from './fixture.js';
import { ACTOR_NAMES } from './matrix.js';
import type { ActorName } from './matrix.js';

/**
 * Migration 0095 (decision 0041 D39): two records that are one. In the step of a join that a second
 * person approved, what names the one is given the other and nothing else; undone, it goes back. The
 * request about two sponsors is read by whoever reads both.
 */
describe('two records that are one (migration 0095)', () => {
  const at = (n: number): string => `95000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
  const TWIN = at(1);
  const THIRD = at(2);
  const TWIN_FUND = at(3);
  const FUND_COMPANY = at(4);
  const TWIN_FUND_COMPANY = at(5);
  const TWIN_PERSON = at(6);
  const POSITION = at(7);
  const ASKED = at(10);
  const JOIN = at(11);
  const PART = at(12);
  const DONE = at(13);
  const FUNDS = at(14);
  const BEHIND_A_WALL = at(15);
  const PEOPLE = at(16);
  const STAND_IN = 'Stands for the fund in a fund commitment.';
  let handle: DbHandle;

  /** A request about a pair, as asked for by operations. */
  const pair = (
    id: string,
    kind: string,
    stays: string,
    leaves: string,
    what: 'join' | 'part' = 'join',
    undoes: string | null = null,
  ): string =>
    `insert into core.book_correction (id, kind, record_kind, stays_id, leaves_id, undoes, reason, shown, asked_by, asked_at)
      values ('${id}', '${what}', '${kind}', '${stays}', '${leaves}', ${undoes === null ? 'null' : `'${undoes}'`}, 'One and the same.', 'digest', '${ids.users.operations}', now())`;
  const approve = (id: string): string =>
    `update core.book_correction set state = 'Approved', decided_by = '${ids.users.approver}', decided_at = now() where id = '${id}'`;

  beforeAll(async () => {
    handle = await createTestDb();
    await loadFixture(handle);
    await handle.exec(`
      insert into core.sponsor (id, name, canonical_name, tier, description) values
        ('${TWIN}', 'Sample Twin Capital', 'sampletwincapital', 'sponsor_tier.core', 'As the twin says.'),
        ('${THIRD}', 'Third Example Capital', 'thirdexamplecapital', 'sponsor_tier.new', null);
      insert into core.sponsor_fund (id, sponsor_id, name, canonical_name, currency) values
        ('${TWIN_FUND}', '${ids.sponsor}', 'Sample Twin Fund', 'sampletwinfund', 'USD');
      insert into core.portfolio_company (id, name, canonical_name, description) values
        ('${FUND_COMPANY}', 'Stand-in One', 'standinone', '${STAND_IN}'),
        ('${TWIN_FUND_COMPANY}', 'Stand-in Two', 'standintwo', '${STAND_IN}');
      insert into rel.contact (id, sponsor_id, full_name, email) values
        ('${TWIN_PERSON}', '${ids.sponsor}', 'Sam Example', 'sam.example@twin.example');
      insert into core.investment (id, investment_number, vehicle_id, portfolio_company_id, sponsor_fund_id, sponsor_id, deal_type, entry_date, currency)
        select '${POSITION}', 'T-9500', vehicle_id, '${TWIN_FUND_COMPANY}', '${TWIN_FUND}', '${ids.sponsor}', 'deal_type.primary_fund', entry_date, currency
          from core.investment where id = '${ids.investment1}';
      ${pair(ASKED, 'client', ids.clientA, ids.clientC)};
      ${pair(JOIN, 'sponsor', ids.sponsor, TWIN)}; ${approve(JOIN)};
      ${pair(FUNDS, 'fund', ids.sponsorFund, TWIN_FUND)}; ${approve(FUNDS)};
      ${pair(BEHIND_A_WALL, 'sponsor', THIRD, ids.sponsorWalled)};
      ${pair(PEOPLE, 'contact', TWIN_PERSON, ids.contactOpen)};
      ${pair(DONE, 'sponsor', THIRD, TWIN)}; ${approve(DONE)};
      update core.book_correction set state = 'Done', result = '{}', moved = '{}' where id = '${DONE}';
      ${pair(PART, 'sponsor', THIRD, TWIN, 'part', DONE)}; ${approve(PART)};
    `);
  });
  afterAll(async () => {
    await handle.close();
  });

  const as = (name: ActorName) => {
    const actor = actors.find((a) => a.name === name);
    if (actor === undefined) throw new Error(`no actor ${name}`);
    return contextOf(actor);
  };
  const step = (correction: string): string =>
    `select set_config('app.correcting', 'on', true), set_config('app.correction', '${correction}', true)`;
  const run = (statements: string[]) => async (tx: Tx) => {
    for (const statement of statements) await tx.execute(sql.raw(statement));
    throw new Rollback();
  };
  const allowed = async (name: ActorName, ...statements: string[]): Promise<void> => {
    await expect(withUserContext(handle.db, as(name), run(statements))).rejects.toBeInstanceOf(
      Rollback,
    );
  };
  const refused = (name: ActorName, pattern: RegExp, ...statements: string[]): Promise<void> =>
    expectDbRejection(withUserContext(handle.db, as(name), run(statements)), pattern);
  const ONLY = /or the record it is joined with, and nothing else/;

  describe('what a step of a join may write', () => {
    const fund = (set: string, id = ids.sponsorFund): string =>
      `update core.sponsor_fund set ${set} where id = '${id}'`;

    it('gives what names the record that closes to the one that stays, and to no other', async () => {
      await handle.exec(fund(`sponsor_id = '${TWIN}'`));
      try {
        await allowed('service', step(JOIN), fund(`sponsor_id = '${ids.sponsor}'`));
        await refused('service', ONLY, step(JOIN), fund(`sponsor_id = '${THIRD}'`));
        await refused(
          'service',
          ONLY,
          step(JOIN),
          fund(`sponsor_id = '${ids.sponsor}', name = 'Another name'`),
        );
      } finally {
        await handle.exec(fund(`sponsor_id = '${ids.sponsor}'`));
      }
      // The other way round is no join of these two: that is what undoing it does.
      await refused('service', ONLY, step(JOIN), fund(`sponsor_id = '${TWIN}'`));
    });

    it('lets the record that stays take what the other says, and nothing it does not say', async () => {
      const sponsor = (set: string, id: string = ids.sponsor): string =>
        `update core.sponsor set ${set} where id = '${id}'`;
      await allowed(
        'service',
        step(JOIN),
        sponsor(`tier = 'sponsor_tier.core', description = 'As the twin says.'`),
      );
      await refused('service', ONLY, step(JOIN), sponsor(`description = 'Written here.'`));
      await refused(
        'service',
        ONLY,
        step(JOIN),
        sponsor(`description = 'As the twin says.'`, THIRD),
      );
    });

    it('parts them again: the link goes back, and so does a value the record had before', async () => {
      const contact = `update rel.contact set sponsor_id = '${TWIN}' where id = '${TWIN_PERSON}'`;
      await handle.exec(
        `update rel.contact set sponsor_id = '${THIRD}' where id = '${TWIN_PERSON}';
         update core.sponsor set tier = 'sponsor_tier.core' where id = '${THIRD}'`,
      );
      try {
        await allowed('service', step(PART), contact);
        await refused(
          'service',
          ONLY,
          step(PART),
          `update core.sponsor_fund set sponsor_id = '${TWIN}' where id = '${TWIN_FUND}'`,
        );
        const tier = (code: string): string =>
          `update core.sponsor set tier = '${code}' where id = '${THIRD}'`;
        await allowed('service', step(PART), tier('sponsor_tier.new'));
        await refused('service', ONLY, step(PART), tier('sponsor_tier.passive'));
      } finally {
        await handle.exec(
          `update rel.contact set sponsor_id = '${ids.sponsor}' where id = '${TWIN_PERSON}';
           update core.sponsor set tier = 'sponsor_tier.new' where id = '${THIRD}'`,
        );
      }
    });

    it('moves a position of a fund to the company that stands for the other fund, and to no real one', async () => {
      const position = (company: string): string =>
        `update core.investment set sponsor_fund_id = '${ids.sponsorFund}', portfolio_company_id = '${company}' where id = '${POSITION}'`;
      await allowed('service', step(FUNDS), position(FUND_COMPANY));
      await refused('service', ONLY, step(FUNDS), position(ids.company1));
      // Only when two funds are joined.
      await refused('service', ONLY, step(JOIN), position(FUND_COMPANY));
    });

    it('gives a person nothing by the settings alone, and not before a second person approved', async () => {
      const move = `update rel.interaction_attendee set contact_id = '${TWIN_PERSON}' where contact_id = '${ids.contactOpen}' returning id`;
      const moved = async (name: ActorName): Promise<number> => {
        let n = -1;
        await expect(
          withUserContext(handle.db, as(name), async (tx) => {
            await tx.execute(sql.raw(step(PEOPLE)));
            n = (await tx.execute(sql.raw(move))).rows.length;
            throw new Rollback();
          }),
        ).rejects.toBeInstanceOf(Rollback);
        return n;
      };
      expect(await moved('service')).toBe(0);
      await handle.exec(approve(PEOPLE));
      // Every call the person was on, the one about a deal behind a wall among them.
      expect(await moved('service')).toBe(3);
      for (const name of ['approver', 'deal_team', 'operations'] as const)
        expect(await moved(name), name).toBe(0);
    });
  });

  it('lets the application write every column that is moved, by a rule of its own table and a guard', async () => {
    const { rows } = await handle.db.execute<{
      name: string;
      granted: boolean;
      let: boolean;
      held: boolean;
    }>(sql`
      with moved (name, col) as (values
        ('core.commitment', 'sponsor_fund_id'), ('core.commitment', 'client_id'),
        ('core.company_alias', 'portfolio_company_id'), ('core.fund_alias', 'sponsor_fund_id'),
        ('core.fund_holding', 'sponsor_fund_id'), ('core.fund_holding', 'portfolio_company_id'),
        ('core.investment', 'sponsor_id'), ('core.investment', 'sponsor_fund_id'),
        ('core.investment', 'portfolio_company_id'), ('core.lp_commitment', 'client_id'),
        ('core.record_alias', 'sponsor_id'), ('core.record_alias', 'client_id'),
        ('core.sponsor_fund', 'sponsor_id'), ('deal.allocation', 'client_id'),
        ('deal.background_check', 'contact_id'), ('deal.opportunity', 'previous_fund_id'),
        ('deal.opportunity', 'sponsor_id'), ('deal.opportunity', 'sponsor_fund_id'),
        ('deal.opportunity', 'portfolio_company_id'), ('doc.document', 'sponsor_id'),
        ('doc.document', 'sponsor_fund_id'), ('doc.expected_document', 'sponsor_fund_id'),
        ('mon.capital_event', 'portfolio_company_id'), ('mon.capital_table', 'portfolio_company_id'),
        ('mon.capital_table_line', 'portfolio_company_id'), ('mon.class_list_statement', 'portfolio_company_id'),
        ('mon.fund_holding_value', 'sponsor_fund_id'), ('mon.fund_holding_value', 'portfolio_company_id'),
        ('mon.holding_movement', 'portfolio_company_id'), ('mon.security_class', 'portfolio_company_id'),
        ('mon.security_class_version', 'portfolio_company_id'), ('mon.security_right', 'portfolio_company_id'),
        ('mon.vehicle_interest', 'portfolio_company_id'), ('ops.data_exception', 'entity_id'),
        ('ops.task', 'regarding_id'), ('rel.contact', 'sponsor_id'), ('rel.interaction', 'sponsor_id'),
        ('rel.interaction_attendee', 'sponsor_id'), ('rel.interaction_attendee', 'contact_id'))
      select m.name || '.' || m.col as name,
             has_column_privilege('pb_app', m.name::regclass, m.col, 'UPDATE') as granted,
             exists (select 1 from pg_policy p where p.polrelid = m.name::regclass and p.polname = 'corrected') as "let",
             to_regclass(m.name || '_history') is null or exists (
               select 1 from pg_trigger t where t.tgrelid = m.name::regclass and t.tgname = 'put_back_only') as held
        from moved m order by 1`);
    expect(rows).toHaveLength(39);
    expect(rows.filter((row) => !row.granted || !row.let || !row.held)).toEqual([]);
  });

  it('opens no link to an ordinary rule of its table: outside that step it names what it named', async () => {
    const MOVES = /names another record only by a join that was approved/;
    // Operations may close what is open about a record's data, and an approver may withdraw what is
    // recorded of a company's securities: neither gives it to another record on the way.
    const about = (set: string): string =>
      `update ops.data_exception set ${set} where id = '${ids.exceptionOpenDocument}'`;
    await allowed('operations', about(`state = 'resolved'`));
    await refused('operations', MOVES, about(`entity_id = '${ids.company2}'`));
    await refused(
      'service',
      // Its own guard answers first.
      /changes its name or its type and nothing else/,
      `update mon.security_class set portfolio_company_id = '${ids.company2}' where investment_id = '${ids.investment1}'`,
    );
    const guarded = await handle.query<{ table: string; def: string }>(`
      select n.nspname || '.' || c.relname as "table", pg_get_triggerdef(t.oid) as def
        from pg_trigger t join pg_class c on c.oid = t.tgrelid join pg_namespace n on n.oid = c.relnamespace
       where t.tgname = 'moved_by_a_correction' order by 1`);
    expect(guarded.map(({ table }) => table)).toEqual([
      'deal.background_check',
      'doc.expected_reminder',
      'mon.capital_event',
      'mon.capital_table',
      'mon.capital_table_line',
      'mon.class_list_statement',
      'mon.holding_movement',
      'mon.security_class',
      'mon.security_class_version',
      'mon.security_right',
      'mon.vehicle_interest',
      'ops.comment',
      'ops.data_exception',
      'ops.schedule_entry',
      'rel.client_person',
      'rel.client_record',
      'rel.interaction_attendee',
    ]);
    const link = new Map([
      ['deal.background_check', ['contact_id']],
      ['doc.expected_reminder', ['sponsor_id', 'sponsor_fund_id', 'contact_id']],
      ['ops.comment', ['entity_id']],
      ['ops.data_exception', ['entity_id']],
      ['ops.schedule_entry', ['regarding_id']],
      ['rel.client_person', ['client_id']],
      ['rel.client_record', ['client_id']],
      ['rel.interaction_attendee', ['contact_id']],
    ]);
    for (const { table, def } of guarded)
      for (const column of link.get(table) ?? ['portfolio_company_id'])
        expect(def, table).toContain(`new.${column} IS DISTINCT FROM`);
  });

  it("gives two addresses of a person each other's place when the other one becomes the main one", async () => {
    const [main, other] = ['sam.example@twin.example', 'sam@third.example'];
    const now = async (): Promise<unknown> =>
      (
        await handle.query(
          `select email, other_emails as others from rel.contact where id = '${TWIN_PERSON}'`,
        )
      )[0];
    const write = (set: string): Promise<void> =>
      handle.exec(`update rel.contact set ${set} where id = '${TWIN_PERSON}'`);
    await write(`other_emails = '{${other},third@third.example}'`);
    await write(`email = '${other}', full_name = 'Sam Example'`);
    expect(await now()).toEqual({ email: other, others: [main, 'third@third.example'] });
    await write(`email = '${main}'`);
    expect(await now()).toEqual({ email: main, others: [other, 'third@third.example'] });
    // An address nobody knew takes the place of the main one, as it always did.
    await write(`email = 'new@third.example'`);
    expect(await now()).toEqual({
      email: 'new@third.example',
      others: [other, 'third@third.example'],
    });
    await write(`email = '${main}', other_emails = '{}'`);
  });

  it('keeps what never changes as it was outside that step', async () => {
    for (const [table, id] of [
      ['mon.capital_event', ids.eventIssueOpen],
      ['mon.vehicle_interest', ids.vehicleInterestOpen],
      ['mon.class_list_statement', ids.classListOpen],
    ] as const)
      await expectDbRejection(
        handle.exec(
          `begin; update ${table} set portfolio_company_id = '${ids.company2}' where id = '${id}'; rollback;`,
        ),
        /./,
      ).finally(() => handle.exec('rollback').catch(() => undefined));
  });

  describe('the request', () => {
    it('about two sponsors is read by whoever reads both, and about any other pair by who reads staged files', async () => {
      const read = async (id: string): Promise<string[]> => {
        const out: string[] = [];
        for (const name of ACTOR_NAMES) {
          const found = await withUserContext(
            handle.db,
            as(name),
            async (tx) =>
              (await tx.execute(sql.raw(`select id from core.book_correction where id = '${id}'`)))
                .rows,
          );
          if (found.length > 0) out.push(name);
        }
        return out.sort();
      };
      const everyone = ['approver', 'auditor', 'deal_team', 'operations', 'service'];
      for (const id of [JOIN, FUNDS, PEOPLE, ASKED])
        expect(await read(id), id).toEqual([...everyone, 'wall_member(deal_team)'].sort());
      expect(await read(BEHIND_A_WALL)).toEqual(['service', 'wall_member(deal_team)']);
      // Closed, the one that stays answers for both: here behind the same wall.
      await handle.exec(
        `insert into core.walled_record (wall_id, entity, entity_id) values ('${ids.wall}', 'sponsor', '${ids.sponsor}')`,
      );
      try {
        for (const id of [JOIN, FUNDS, PEOPLE])
          expect(await read(id), id).toEqual(['service', 'wall_member(deal_team)']);
      } finally {
        await handle.exec(
          `delete from core.walled_record where entity = 'sponsor' and entity_id = '${ids.sponsor}'`,
        );
      }
    });

    it('leaves a sponsor that was closed behind the wall of the one that stands for it', async () => {
      const row = at(30);
      await handle.exec(`
        insert into stg.intake_row (id, intake_file_id, row_no, natural_key, target_entity, payload) values
          ('${row}', '${ids.intakeFile}', 9500, 'sponsor: as it was', 'core.sponsor', '{"about": [{"entity": "sponsor", "id": "${TWIN}"}]}')`);
      const reads = async (name: ActorName): Promise<number> =>
        await withUserContext(
          handle.db,
          as(name),
          async (tx) =>
            (await tx.execute(sql.raw(`select id from stg.intake_row where id = '${row}'`))).rows
              .length,
        );
      const everyone = ['operations', 'approver', 'wall_member(deal_team)'] as const;
      for (const name of everyone) expect(await reads(name), name).toBe(1);
      await handle.exec(
        `insert into core.walled_record (wall_id, entity, entity_id) values ('${ids.wall}', 'sponsor', '${THIRD}')`,
      );
      try {
        // The two were joined: what a file said of the one is about the other.
        for (const name of ['operations', 'approver'] as const)
          expect(await reads(name), name).toBe(0);
        expect(await reads('wall_member(deal_team)')).toBe(1);
        // Undone, they are two again, and only the one stands behind the wall.
        await handle.exec(
          `update core.book_correction set state = 'Done', result = '{}' where id = '${PART}'`,
        );
        for (const name of everyone) expect(await reads(name), name).toBe(1);
      } finally {
        await handle.exec(
          `delete from core.walled_record where entity = 'sponsor' and entity_id = '${THIRD}'`,
        );
      }
    });

    it('names a kind and two records, or a file, and never both', async () => {
      const wrong = (columns: string, values: string): Promise<void> =>
        expectDbRejection(
          handle.exec(
            `insert into core.book_correction (reason, shown, asked_by, asked_at, ${columns}) values ('Why.', 'digest', '${ids.users.operations}', now(), ${values})`,
          ),
          /book_correction_(about|undoes|record_kind_check)/,
        );
      const [a, b] = [`'${ids.company1}'`, `'${ids.company2}'`];
      await wrong('kind', `'take_back'`);
      await wrong('kind', `'join'`);
      await wrong('kind, record_kind, stays_id', `'join', 'company', ${a}`);
      await wrong('kind, record_kind, stays_id, leaves_id', `'join', 'company', ${a}, ${a}`);
      await wrong('kind, record_kind, stays_id, leaves_id', `'join', 'vehicle', ${a}, ${b}`);
      await wrong(
        'kind, record_kind, stays_id, leaves_id, rest_only',
        `'join', 'company', ${a}, ${b}, true`,
      );
      await wrong('kind, record_kind, stays_id, leaves_id', `'part', 'company', ${a}, ${b}`);
      await wrong(
        'kind, record_kind, stays_id, leaves_id, intake_file_id',
        `'join', 'company', ${a}, ${b}, '${ids.intakeFile}'`,
      );
    });

    it('waits once for a pair, whichever of the two would stay', async () => {
      const [a, b] = [ids.company1, ids.company2];
      await handle.exec(pair(at(20), 'company', a, b));
      await expectDbRejection(
        handle.exec(pair(at(21), 'company', b, a)),
        /book_correction_one_open_pair_idx/,
      );
      await handle.exec(
        `update core.book_correction set state = 'Withdrawn', apart = true, decided_by = asked_by, decided_at = now() where id = '${at(20)}'`,
      );
      await handle.exec(pair(at(21), 'company', b, a));
      // That they are two is said of a request that was let go or refused, never of one that waits.
      await expectDbRejection(
        handle.exec(`update core.book_correction set apart = true where id = '${at(21)}'`),
        /does not become|book_correction_apart/,
      );
      await expectDbRejection(
        handle.exec(
          `${approve(at(21))}, apart = true`.replace(
            / where (.*), apart = true$/,
            ', apart = true where $1',
          ),
        ),
        /book_correction_apart/,
      );
    });

    it('keeps what a join did with it, and is undone once', async () => {
      await handle.exec(approve(at(21)));
      await expectDbRejection(
        handle.exec(
          `update core.book_correction set state = 'Done', result = '{}' where id = '${at(21)}'`,
        ),
        /book_correction_moved/,
      );
      await handle.exec(
        `update core.book_correction set state = 'Done', result = '{}', moved = '{}' where id = '${at(21)}'`,
      );
      const [a, b] = [ids.company1, ids.company2];
      const part = (id: string): string => pair(id, 'company', b, a, 'part', at(21));
      const done = (id: string): string =>
        `update core.book_correction set state = 'Done', result = '{}' where id = '${id}'`;
      await handle.exec(`${part(at(22))}; ${approve(at(22))}; ${done(at(22))}`);
      await handle.exec(`${part(at(23))}; ${approve(at(23))}`);
      await expectDbRejection(handle.exec(done(at(23))), /book_correction_undone_once_idx/);
    });
  });
});

/** Undoes a transaction whose statements were all accepted. */
class Rollback extends Error {}
