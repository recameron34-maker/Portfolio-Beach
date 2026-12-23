import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createDb } from '../client.js';
import type { DbHandle } from '../client.js';
import type { UserContext } from '../context.js';
import { loadMigrations, migrate } from '../migrate.js';
import type { AppRole } from '../roles.js';
import { createTestDb } from '../testing.js';
import { actors, contextOf, ids, loadFixture } from './fixture.js';

/*
 * Migration 0068 asks the walls once for a query and not once for a row. It may change what that
 * costs and nothing of who may do what. So everybody reads every table it writes a rule of anew,
 * and tries to add, change and delete rows of it, in a book that was made without the migration;
 * it is applied to that book, and everybody tries the same again.
 *
 * What a book of a real size gives to read is compared in tools/synthetic (read-rules.test.ts).
 * Here are the writes: a row that is being added is not there yet for a rule that looks its table
 * up, which no reading shows.
 */

const RULES = '0068';
const upTo = (id: string) => loadMigrations().filter((m) => m.id <= id);

const { clientA, clientB, users } = ids;
/** The roles of the seats of the private portal (apps/engine/src/seats.ts); its reader is a viewer. */
const OWNER: readonly AppRole[] = [
  'operations',
  'deal_team',
  'investor_relations',
  'approver',
  'platform_admin',
  'auditor',
];
const EDITOR: readonly AppRole[] = ['operations', 'deal_team', 'investor_relations'];
const REVIEWER: readonly AppRole[] = ['deal_team', 'approver'];
/** Each role on its own, each seat, the system, and nobody in particular. */
const PEOPLE: Readonly<Record<string, UserContext>> = {
  ...Object.fromEntries(actors.map((actor) => [actor.name, contextOf(actor)])),
  owner: { userId: users.operations2, roles: OWNER, clientIds: [clientA, clientB] },
  'owner inside the wall': { userId: users.wallMember, roles: OWNER, clientIds: [clientA] },
  editor: { userId: users.operations2, roles: EDITOR, clientIds: [clientA, clientB] },
  reviewer: { userId: users.operations2, roles: REVIEWER },
  'operations inside the wall': { userId: users.wallMember, roles: ['operations'] },
  // A step of the system keeps the name of the person it runs for.
  'the system for a person': { userId: users.operations, roles: ['service'] },
  nobody: { userId: users.viewer, roles: [] },
};

/** Every position, manager and deal, numbered through. */
const RECORDS = `select entity, id, row_number() over (partition by entity order by id) as n from (
  select 'investment' as entity, id from core.investment
  union all select 'sponsor', id from core.sponsor
  union all select 'opportunity', id from deal.opportunity) r`;
/** How the walls stand while everybody tries. */
const WALLS: Readonly<Record<string, string>> = {
  'the walls of the fixture': '',
  'no wall': 'delete from core.walled_record;',
  'walls round the records that were open, by turns with somebody inside and with nobody': `
    delete from core.walled_record;
    insert into core.walled_record (wall_id, entity, entity_id)
      select case when n % 4 = 1 then '${ids.wall}'::uuid else '${ids.wallOther}'::uuid end, entity, id
        from (${RECORDS}) r where n % 2 = 1;`,
};

const GONE = 'eeeeeeee-0000-4000-8000-000000000001';
const about = (entity: string, id: string): string => JSON.stringify({ about: [{ entity, id }] });
/** What a rule goes by that is no foreign key: what a staged row says it is about. */
const SAID: Readonly<Record<string, Readonly<Record<string, readonly string[]>>>> = {
  'stg.intake_row': {
    payload: [
      '{}',
      about('investment', ids.investment1),
      about('investment', ids.investmentWalled),
      about('sponsor', ids.sponsorWalled),
      about('opportunity', ids.opportunityWalled),
      about('investment', GONE),
      JSON.stringify({ link: { investmentId: ids.investmentWalled } }),
    ],
  },
};

interface Table {
  name: string;
  columns: string[];
  /** The columns that name a row. */
  key: string[];
  /** The texts of which no two rows have the same. */
  own: string[];
  /** The references a rule of the table goes by, each with the table it names. */
  references: Record<string, string>;
}
const TABLES = `
  select t.oid::regclass::text as name,
         array(select a.attname::text from pg_attribute a where a.attrelid = t.oid and a.attnum > 0
                 and not a.attisdropped and a.attgenerated = '' order by a.attnum) as columns,
         array(select a.attname::text from pg_index i join pg_attribute a on a.attrelid = t.oid and a.attnum = any (i.indkey)
                where i.indrelid = t.oid and i.indisprimary) as key,
         array(select distinct a.attname::text from pg_index i join pg_attribute a on a.attrelid = t.oid and a.attnum = any (i.indkey)
                where i.indrelid = t.oid and i.indisunique and a.atttypid = 'text'::regtype) as own,
         (select coalesce(json_object_agg(a.attname, f.confrelid::regclass::text), '{}')
            from pg_constraint f join pg_attribute a on a.attrelid = t.oid and a.attnum = f.conkey[1]
           where f.conrelid = t.oid and f.contype = 'f' and cardinality(f.conkey) = 1
             and exists (select 1 from pg_policies p where p.schemaname || '.' || p.tablename = t.oid::regclass::text
                            and concat(p.qual, ' ', p.with_check) ~ ('\\m' || a.attname || '\\M'))) as "references"
    from pg_class t where t.relkind = 'r' and t.relrowsecurity order by 1`;

/**
 * Runs each command by itself and answers what came of it: its one value, the number of rows, or
 * the code of the error. Nothing of it stays, except where it says so.
 */
const RUN = `
  create schema trial;
  grant usage on schema trial to pb_app;
  create function trial.run(commands text[], stays boolean default false) returns text[] language plpgsql as $$
  declare answers text[] := '{}'; command text; answer text; rows bigint;
  begin
    foreach command in array commands loop
      begin
        if command like 'select %' or command like 'with %' then
          execute command into answer;
        else
          execute command;
          get diagnostics rows = row_count;
          answer := rows;
        end if;
        if not stays then raise exception using errcode = 'P0999', message = coalesce(answer, 'none'); end if;
      exception when others then
        answer := case when sqlstate = 'P0999' then sqlerrm else sqlstate end;
      end;
      answers := answers || answer;
    end loop;
    return answers;
  end $$;`;

const quoted = (value: string): string => `'${value.replaceAll("'", "''")}'`;

/** The rules of each table, in their words. */
const RULES_OF = `
  select format('%I.%I', schemaname, tablename)::regclass::text as name,
         string_agg(concat_ws(' ', policyname, cmd, roles, qual, 'check', with_check), '; ' order by policyname) as said
    from pg_policies group by 1`;

/**
 * The rows of the access matrix, in a book as it stood before the migration (what later steps
 * added to a table, or as a table, is left aside, with the rows that are about something of it),
 * and the tables that have another rule since.
 */
async function bookBefore(): Promise<{ db: DbHandle; tables: Table[] }> {
  const now = await createTestDb();
  await loadFixture(now);
  const before = await createDb({ kind: 'pglite' });
  await migrate(
    before,
    upTo(RULES).filter(({ id }) => id !== RULES),
  );
  await before.exec('set session_replication_role = replica');
  const all = await before.query<Table>(TABLES);
  for (const { name, columns } of all) {
    const [{ rows } = { rows: '[]' }] = await now.query<{ rows: string }>(
      `select coalesce(jsonb_agg(to_jsonb(t)), '[]')::text as rows from ${name} t where not exists (
         select 1 from jsonb_each(to_jsonb(t)) said
          where said.key like '%\\_id' and said.value <> 'null' and said.key <> all ($1::text[]))`,
      [columns],
    );
    await before.query(
      `insert into ${name} (${columns.join(', ')}) overriding system value
         select ${columns.join(', ')} from jsonb_populate_recordset(null::${name}, $1::jsonb) on conflict do nothing`,
      [rows],
    );
  }
  interface Rules {
    name: string;
    said: string;
  }
  const rules = new Map(
    (await now.query<Rules>(RULES_OF)).map(({ name, said }) => [name, said] as const),
  );
  const same = new Set(
    (await before.query<Rules>(RULES_OF)).flatMap(({ name, said }) =>
      rules.get(name) === said ? [name] : [],
    ),
  );
  await now.close();
  return { db: before, tables: all.filter(({ name }) => !same.has(name)) };
}

describe('who may do what, before and after the walls are asked once for a query', () => {
  let db: DbHandle;
  const commands: string[] = [];

  beforeAll(async () => {
    const before = await bookBefore();
    db = before.db;
    // The rules alone decide here: what a role is granted beside them is in the matrix.
    await db.exec(`${RUN}
      do $$ declare s text; begin
        for s in select distinct schemaname from pg_policies loop
          execute format('grant select, insert, update, delete on all tables in schema %I to pb_app', s);
        end loop;
      end $$;`);
    const some = new Map<string, string[]>();
    for (const target of new Set(before.tables.flatMap((t) => Object.values(t.references)))) {
      const found = await db.query<{ id: string }>(`select id from ${target} order by id limit 3`);
      some.set(target, [...found.map(({ id }) => quoted(id)), quoted(GONE), 'null']);
    }
    for (const { name, columns, key, own, references } of before.tables) {
      const copy = `trial."${name}"`;
      await db.exec(`create table ${copy} as select * from ${name} order by ctid limit 1`);
      const row = key.map((column) => `${column}::text`).join(` || '/' || `);
      /** The first row of the table once more, with this in one column of it. */
      const added = (column?: string, value?: string): string =>
        `insert into ${name} (${columns.join(', ')}) overriding system value select ${columns
          .map((c) => {
            if (c === column) return value;
            if (c === 'id') return 'gen_random_uuid()';
            return own.includes(c) ? `${c} || gen_random_uuid()` : c;
          })
          .join(', ')} from ${copy}`;
      const moves = [
        ...Object.entries(references).map(([column, to]) => [column, some.get(to) ?? []] as const),
        ...Object.entries(SAID[name] ?? {}).map(([c, said]) => [c, said.map(quoted)] as const),
      ].flatMap(([column, values]) => values.map((value) => [column, value] as const));
      // What the fixture has no row of, such as a document of a deal.
      const rows = moves.map(([column, value]) => added(column, value));
      await db.query('select trial.run($1, true)', [rows]);
      const [kept = { rows: [] }] = await db.query<{ rows: string[] }>(
        `select array(select ${row} from ${name} order by 1 limit 6) as rows`,
      );
      const listed = `select string_agg(row, ' ' order by row)`;
      const change = columns.find((c) => !key.includes(c)) ?? columns[0];
      commands.push(
        `${listed} from (select ${row} as row from ${name}) t`,
        `with t as (delete from ${name} returning ${row} as row) ${listed} from t`,
        `delete from ${name}`,
        ...kept.rows.map((r) => `update ${name} set ${change} = ${change} where ${row} = '${r}'`),
        added(),
        `with t as (${added()} returning 1) select count(*) from t`,
        ...rows,
        ...rows.map((command) => `with t as (${command} returning 1) select count(*) from t`),
        ...moves.map(
          ([column, value]) =>
            `with t as (update ${name} set ${column} = ${value} returning 1) select count(*) from t`,
        ),
      );
    }
    await db.exec(`grant select on all tables in schema trial to pb_app`);
  }, 120_000);
  afterAll(async () => {
    await db.close();
  });

  /** What everybody is answered to every command, under each arrangement of the walls. */
  async function everybody(): Promise<Map<string, string[]>> {
    const answers = new Map<string, string[]>();
    for (const [walls, statement] of Object.entries(WALLS)) {
      await db.exec(
        `begin; set local session_replication_role = replica; ${statement} set local role pb_app;`,
      );
      for (const [name, { userId, roles, clientIds = [] }] of Object.entries(PEOPLE)) {
        await db.query(
          `select set_config('app.user_id', $1, true), set_config('app.roles', $2, true), set_config('app.client_ids', $3, true)`,
          [userId, roles.join(','), clientIds.join(',')],
        );
        const [said] = await db.query<{ run: string[] }>('select trial.run($1)', [commands]);
        answers.set(`${name}, ${walls}`, said?.run ?? []);
      }
      await db.exec('rollback');
    }
    return answers;
  }

  it('is the same for every table with a new rule, every person and every arrangement of the walls', async () => {
    const before = await everybody();
    await migrate(db, upTo(RULES));
    const now = await everybody();
    const differ = [...before].flatMap(([who, answers]) =>
      answers.flatMap((answer, i) =>
        now.get(who)?.[i] === answer
          ? []
          : [`${who}: ${commands[i]}: ${answer}, then ${now.get(who)?.[i]}`],
      ),
    );
    expect(differ).toEqual([]);
    // Rows were written and rows were refused, or nothing was compared.
    expect([...before.values()].flat()).toEqual(expect.arrayContaining(['1', '42501']));
  }, 240_000);
});
