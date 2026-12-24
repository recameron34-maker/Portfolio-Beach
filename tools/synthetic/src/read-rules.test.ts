import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { sql } from 'drizzle-orm';
import {
  asSystemActor,
  createDb,
  loadMigrations,
  loadSyntheticDataset,
  migrate,
  SYSTEM_USER_ID,
  withUserContext,
} from '@pb/db';
import type { DbHandle, Tx, UserContext } from '@pb/db';
import { generateDataset } from './generate.js';

/*
 * Migration 0068 asks the walls once for a query and not once for a row (docs/05 SEC-5.3, decision
 * 0041 D30). It may change what a read costs and nothing of what it answers. So a book of a real
 * size is read under the rules as they were, the migration is applied to it, and it is read again:
 * every table, every person of the book, row by row. This is also the way a book that was saved
 * before the migration meets it. What a read costs is counted too: how often the functions that ask
 * about one record are called, which must not grow with the rows of a table.
 */

const RULES = '0068';
const book = generateDataset({ profile: 'default', seed: 42 });

/** The tables whose rules the migration makes again, each with what names one row of it. */
const TABLES: Readonly<Record<string, 'id' | 'history_id'>> = {
  'core.investment': 'id',
  'core.commitment': 'id',
  'core.sponsor': 'id',
  'deal.opportunity': 'id',
  'mon.cash_flow': 'id',
  'mon.cash_flow_history': 'history_id',
  'mon.valuation': 'id',
  'mon.valuation_history': 'history_id',
  'mon.quarterly_performance': 'id',
  'mon.quarterly_performance_history': 'history_id',
  'mon.position_statement': 'id',
  'mon.position_statement_history': 'history_id',
  'mon.capital_notice': 'id',
  'mon.capital_notice_history': 'history_id',
  'mon.credit_performance': 'id',
  'mon.credit_performance_history': 'history_id',
  'mon.underwriting_case': 'id',
  'mon.underwriting_case_point': 'id',
  'deal.opportunity_stage_history': 'id',
  'deal.diligence_task': 'id',
  'deal.ic_decision': 'id',
  'deal.closing': 'id',
  'deal.closing_item': 'id',
  'deal.legal_term': 'id',
  'deal.allocation': 'id',
  'doc.document': 'id',
  'doc.expected_document': 'id',
  'doc.extraction_run': 'id',
  'stg.extracted_value': 'id',
  'stg.intake_file': 'id',
  'stg.intake_row': 'id',
  'stg.valuation': 'id',
};

const quoted = (value: string): string => `'${value}'`;
const oneOf = <T>(items: readonly T[], i: number): T => {
  const item = items[i % items.length];
  if (item === undefined) throw new Error('the book has none of these');
  return item;
};

/** Everybody of the book, somebody who was given no role, and the person who holds every one. */
const PEOPLE: Readonly<Record<string, UserContext>> = {
  ...Object.fromEntries(
    book.users.map((u) => [
      u.externalId,
      { userId: u.id, roles: u.roles, clientIds: u.clientIds } satisfies UserContext,
    ]),
  ),
  'nobody in particular': { userId: '0d000000-0000-4000-8000-000000000001', roles: [] },
  'the system': { userId: SYSTEM_USER_ID, roles: ['service'] },
  // systemStep of the API: the role is the system's and the name stays the person's.
  'the system, for somebody': {
    userId: oneOf(book.users, 0).id,
    roles: ['service'],
  },
  'the owner of a book': {
    userId: '0d000000-0000-4000-8000-000000000002',
    roles: [
      'operations',
      'deal_team',
      'investor_relations',
      'approver',
      'platform_admin',
      'auditor',
    ],
  },
};

const personOf = (externalId: string): UserContext => {
  const person = PEOPLE[externalId];
  if (person === undefined) throw new Error(`nobody is called ${externalId}`);
  return person;
};

/** Ids of what is made here, by kind and number. */
const made = (kind: string, n: number): string =>
  `${kind}000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
/** An investment and a deal that were on record once and are not any more. */
const GONE = { investment: made('9a', 1), deal: made('9b', 1) };
const FILE = made('9c', 1);

/** What a staged row may say it is about, in every way the rule tells apart. */
function staged(): string[] {
  const about = (...items: [entity: string, id: string][]): string =>
    JSON.stringify({ about: items.map(([entity, id]) => ({ entity, id })) });
  const { investments, sponsors, opportunities } = book;
  return [
    '{}',
    '{"about": []}',
    '{"about": null}',
    '{"about": "everything"}',
    '{"about": {"entity": "investment"}}',
    '{"about": [null]}',
    '{"about": ["investment"]}',
    '{"about": [{"entity": "investment"}]}',
    '{"about": [{"entity": "sponsor"}]}',
    '{"about": [{"entity": "opportunity", "id": null}]}',
    '{"about": [{"entity": "vehicle", "id": "not an id"}]}',
    '{"link": null}',
    '{"link": {"investmentId": null}, "about": []}',
    about(['investment', GONE.investment]),
    about(['opportunity', GONE.deal]),
    about(['sponsor', GONE.investment]),
    JSON.stringify({ link: { investmentId: GONE.investment } }),
    ...investments.map(({ id }) => JSON.stringify({ link: { investmentId: id } })),
    ...investments.map(({ id }) => about(['investment', id])),
    ...investments.map(({ id, sponsorId }) => about(['investment', id], ['sponsor', sponsorId])),
    ...investments.map(({ id }, i) =>
      JSON.stringify({
        link: { investmentId: id },
        about: [{ entity: 'investment', id: oneOf(investments, i + 1).id }],
      }),
    ),
    ...sponsors.map(({ id }) => about(['sponsor', id])),
    ...opportunities.map(({ id }) => about(['opportunity', id])),
    ...opportunities.map(({ id, sponsorId }, i) =>
      about(
        ['sponsor', sponsorId],
        ['opportunity', id],
        ['investment', oneOf(investments, i).id],
        ['sponsor', oneOf(sponsors, i).id],
      ),
    ),
  ];
}

/** What the generator has none of: statements, documents with what was read of them, staged rows. */
function more(): string {
  const rows = staged();
  // Everything that can be about a position, and the same about none.
  const positions = `(select id from core.investment where id <> '${GONE.investment}' union all select null) as i`;
  return `
    insert into core.investment (id, investment_number, vehicle_id, portfolio_company_id, sponsor_id, deal_type, entry_date)
      select '${GONE.investment}', 'TRIAL-GONE', vehicle_id, portfolio_company_id, sponsor_id, deal_type, entry_date
        from core.investment order by id limit 1;
    insert into deal.opportunity (id, name, company_name, sponsor_id, deal_type, received_date)
      select '${GONE.deal}', 'Trial Cedar', 'Trial Cedar Holdings', sponsor_id, deal_type, received_date
        from deal.opportunity order by id limit 1;
    -- A pooled commitment with a position of its own, and a closing with no deal.
    insert into core.investment (investment_number, vehicle_id, portfolio_company_id, sponsor_id, sponsor_fund_id, deal_type, entry_date)
      select 'TRIAL-FUND ' || c.id, c.vehicle_id, (select id from core.portfolio_company order by id limit 1), f.sponsor_id, f.id,
             'deal_type.primary_fund', '2020-01-01'
        from core.commitment c join core.sponsor_fund f on f.id = c.sponsor_fund_id where c.client_id is null;
    update core.commitment c set position_id = i.id
      from core.investment i where i.investment_number = 'TRIAL-FUND ' || c.id;
    insert into deal.closing (investment_id, close_date, commitment_amount)
      select id, '2020-01-01', 1 from core.investment where investment_number like 'TRIAL-FUND %';
    insert into deal.closing_item (closing_id, item_code, label, required)
      select id, 'trial', 'Trial item', true from deal.closing;
    insert into mon.position_statement (investment_id, as_of, source_kind, value)
      select id, '2025-03-31', 'schedule', 1 from core.investment;
    insert into mon.position_statement (commitment_id, as_of, source_kind, value)
      select id, '2025-03-31', 'capital_account', 1 from core.commitment;
    insert into doc.document (source_system, source_item_id, file_name, folder, title, content_hash, size_bytes, received_at, investment_id)
      select 'trial', coalesce(i.id::text, 'none'), 'sample.pdf', 'Sample', 'Sample report', md5(coalesce(i.id::text, '')), 1, '2025-06-30', i.id
        from ${positions};
    insert into doc.extraction_run (document_id, investment_id, schema_id, prompt_id, prompt_version)
      select id, investment_id, 'trial', 'trial', '1' from doc.document where source_system = 'trial';
    insert into stg.extracted_value (run_id, investment_id, field)
      select r.id, r.investment_id, f from doc.extraction_run r cross join unnest(array['revenue', 'ebitda']) f;
    insert into doc.expected_document (investment_id, sponsor_fund_id, period_end, doc_type, due_date)
      select i.id, null, date '2020-03-31', 'doc_type.quarterly_financials', date '2020-05-15' from ${positions} where i.id is not null
      union all
      select null, id, date '2020-03-31', 'doc_type.quarterly_financials', date '2020-05-15' from core.sponsor_fund;
    insert into stg.intake_file (id, source, file_name, content_hash, row_count, status)
      values ('${FILE}', 'book', 'sample-holdings.csv', 'trial', ${rows.length}, 'validated');
    insert into stg.intake_row (intake_file_id, row_no, natural_key, target_entity, payload, status)
      select '${FILE}', n, 'row ' || n, 'trial', payload::jsonb, 'validated'
        from unnest(array[${rows.map(quoted).join(', ')}]) with ordinality as r(payload, n);
    -- A securities file holds the rows of one position and is read by whoever reads a row of it;
    -- one that was refused whole holds none.
    insert into stg.intake_file (id, source, file_name, content_hash, row_count)
      select md5('classes ' || i.id)::uuid,
             (array['securities_form', 'securities_template', 'securities_reading'])[1 + row_number() over (order by i.id) % 3],
             'sample-classes', 'trial ' || i.id, 1 from ${positions} where i.id is not null
      union all
      select md5('refused')::uuid, 'securities_form', 'sample-classes', 'trial refused', 0;
    insert into stg.intake_row (intake_file_id, row_no, natural_key, target_entity, payload, status)
      select md5('classes ' || i.id)::uuid, 1, 'class ' || i.id, 'trial',
             jsonb_build_object('link', jsonb_build_object('investmentId', i.id)), 'validated'
        from ${positions} where i.id is not null;
    insert into stg.valuation (intake_file_id, row_no, report_date, investment_number, investment_id)
      select '${FILE}', row_number() over (order by i.id), '2025-06-30', 'TRIAL', i.id from ${positions};
    -- Gone again, while a history and a staged row still name them: neither holds a key to them.
    set session_replication_role = replica;
    delete from mon.position_statement where investment_id = '${GONE.investment}';
    delete from core.investment where id = '${GONE.investment}';
    delete from deal.opportunity where id = '${GONE.deal}';
    reset session_replication_role;
    analyze;`;
}

/** The keys of the rows somebody reads, table by table, each as one text. */
type Seen = Record<string, string>;
/** What several people read, or one at several moments. */
type Reading = Record<string, Seen>;

const keysOf = (table: string, key: string): string =>
  `(select coalesce(string_agg(${key}::text, ' ' order by ${key}), '') from ${table}) as "${table}"`;
const EVERYTHING = `select ${Object.entries(TABLES)
  .map(([table, key]) => keysOf(table, key))
  .join(', ')}`;

async function seen(tx: Tx): Promise<Seen> {
  const read = await tx.execute<Seen>(sql.raw(EVERYTHING));
  return oneOf(read.rows, 0);
}

const rowsOf = (keys = ''): string[] => (keys === '' ? [] : keys.split(' '));

/** Who reads what otherwise than before, in a sentence each. */
function differences(before: Reading, now: Reading): string[] {
  expect(Object.keys(now)).toEqual(Object.keys(before));
  return Object.entries(before).flatMap(([who, tables]) =>
    Object.entries(tables).flatMap(([table, keys]) => {
      if (now[who]?.[table] === keys) return [];
      const [then, today] = [new Set(rowsOf(keys)), new Set(rowsOf(now[who]?.[table]))];
      const more = [...today].filter((k) => !then.has(k));
      const fewer = [...then].filter((k) => !today.has(k));
      return [
        `${who} reads ${more.length} rows of ${table} more and ${fewer.length} fewer, such as ${[...more, ...fewer].slice(0, 3).join(', ')}`,
      ];
    }),
  );
}

/** Something the database's owner does in the middle of a person's transaction. */
async function asOwner(tx: Tx, statements: string): Promise<void> {
  await tx.execute(sql`reset role`);
  await tx.execute(sql.raw(`do $do$ begin ${statements} end $do$`));
  await tx.execute(sql`set local role pb_app`);
}

const wall = (
  n: number,
  members: readonly string[],
  records: readonly (readonly [entity: string, id: string])[],
): string =>
  [
    `insert into core.wall (id, name) values ('${made('9d', n)}', 'Trial wall ${n}');`,
    ...members.map(
      (m) =>
        `insert into core.wall_member (wall_id, user_id) values ('${made('9d', n)}', '${personOf(m).userId}');`,
    ),
    ...records.map(
      ([entity, id]) =>
        `insert into core.walled_record (wall_id, entity, entity_id) values ('${made('9d', n)}', '${entity}', '${id}');`,
    ),
  ].join('\n');

/** The positions that stand behind no wall of the book. */
const walled = new Set(book.walls.flatMap((w) => w.records.map((r) => r.entityId)));
const open = book.investments.filter((i) => !walled.has(i.id));
const third = oneOf(open, 17).id;

/** Every tenth of a list, from one of them on. */
const tenth = <T extends { id: string }>(
  entity: string,
  items: readonly T[],
  from: number,
): (readonly [entity: string, id: string])[] =>
  items.flatMap(({ id }, i) => (i % 10 === from ? [[entity, id] as const] : []));

/**
 * Round managers, deals and positions; round the same positions twice; round the position of a
 * commitment; and one that nobody is inside.
 */
const WALLS = [
  wall(1, ['deal.one'], [...tenth('sponsor', book.sponsors, 3), ...tenth('investment', open, 1)]),
  wall(2, ['deal.two', 'ops.one'], tenth('investment', open, 1)),
  wall(3, [], tenth('investment', open, 2)),
  wall(4, ['viewer.one', 'audit.one'], tenth('opportunity', book.opportunities, 5)),
  `insert into core.walled_record (wall_id, entity, entity_id)
     select '${made('9d', 2)}', 'investment', position_id from core.commitment
      where position_id is not null order by id limit 9;`,
].join('\n');

/**
 * The rules of the staged rows in the words they had until a migration. A later one says them again
 * in the words of this one (0092, for what was taken out of the book), and those are not how they
 * were before.
 */
async function rulesUntil(migration: string): Promise<string[]> {
  const then = await createDb({ kind: 'pglite' });
  try {
    await migrate(
      then,
      loadMigrations().filter((m) => m.id < migration),
    );
    const found = await then.query<{ rule: string }>(
      `select format('alter policy %I on %I.%I', policyname, schemaname, tablename)
              || coalesce(' using (' || qual || ')', '')
              || coalesce(' with check (' || with_check || ')', '') as rule
         from pg_policies where schemaname = 'stg' and tablename = 'intake_row' order by 1`,
    );
    return found.map(({ rule }) => rule);
  } finally {
    await then.close();
  }
}

class Undone extends Error {}

const NO_WALL = 'delete from core.walled_record;';
/** The staged rows once more, for what a write costs when there are twice as many. */
const TWICE = `insert into stg.intake_row (intake_file_id, row_no, natural_key, target_entity, payload, status)
  select intake_file_id, row_no + 100000, natural_key, target_entity, payload, status from stg.intake_row;`;

describe('who reads what, before and after the walls are asked once for a query', () => {
  let db: DbHandle;

  /** Does something as somebody, answers what it answers, and leaves the book as it was. */
  async function undone<T>(who: UserContext, step: (tx: Tx) => Promise<T>): Promise<T> {
    const undo = new Undone();
    let answer: { is: T } | undefined;
    await withUserContext(db.db, who, async (tx) => {
      answer = { is: await step(tx) };
      throw undo;
    }).catch((error: unknown) => {
      if (error !== undo) throw error;
    });
    if (answer === undefined) throw new Error('the step did not end');
    return answer.is;
  }

  const forEverybody = async (step: (tx: Tx) => Promise<Seen>): Promise<Reading> => {
    const out: Reading = {};
    for (const [name, who] of Object.entries(PEOPLE)) out[name] = await undone(who, step);
    return out;
  };

  /** What everybody reads, after something was done to the book. */
  const everybody = (change = ''): Promise<Reading> =>
    forEverybody(async (tx) => {
      if (change !== '') await asOwner(tx, change);
      return seen(tx);
    });

  /** What a person reads before and after something happens to one position in the same transaction. */
  const between = (change: string): Promise<Reading> =>
    undone(personOf('ops.one'), async (tx) => {
      const first = await seen(tx);
      await asOwner(tx, change);
      const then = await seen(tx);
      for (const table of ['core.investment', 'mon.valuation', 'stg.intake_row'])
        expect(rowsOf(then[table]).length, table).toBeLessThan(rowsOf(first[table]).length);
      return { first, then };
    });

  /** Every reading that is compared, by what it is about. */
  const READINGS: Readonly<Record<string, () => Promise<Reading>>> = {
    'the book with its own wall': () => everybody(),
    'a book with no wall at all': () => everybody(NO_WALL),
    'walls of every kind, one of them empty and two round one position': () => everybody(WALLS),
    'somebody taken out of the wall and somebody else let in': () =>
      everybody(`delete from core.wall_member where user_id = '${personOf('deal.three').userId}';
        insert into core.wall_member (wall_id, user_id) select id, '${personOf('deal.one').userId}' from core.wall;`),
    'a wall put up between two reads of one transaction': () =>
      between(wall(5, [], [['investment', third]])),
    'a position deleted between two reads of one transaction': () =>
      between(`set local session_replication_role = replica;
        delete from core.investment where id = '${third}';
        set local session_replication_role = origin;`),
    'the system actor in the middle of a transaction of somebody outside the wall': () =>
      undone(personOf('ops.two'), async (tx) => {
        const theirs = await seen(tx);
        const whole = await asSystemActor(tx, seen);
        expect(await seen(tx)).toEqual(theirs);
        return { theirs, whole };
      }),
    'the staged files and rows a write reaches': () =>
      forEverybody(async (tx) => {
        const reached: Seen = {};
        for (const table of ['stg.intake_file', 'stg.intake_row']) {
          const written = await tx.execute<{ key: string }>(
            sql.raw(`update ${table} set status = status returning id::text as key`),
          );
          reached[table] = written.rows
            .map((r) => r.key)
            .sort()
            .join(' ');
        }
        return reached;
      }),
  };

  /** Every rule of every table, in its words. */
  const rules = async (): Promise<Map<string, string>> => {
    const found = await db.query<{ name: string; rule: string }>(
      `select schemaname || '.' || tablename || ' ' || policyname as name,
              cmd || ' ' || permissive || ' ' || coalesce(qual, '') || ' check ' || coalesce(with_check, '') as rule
         from pg_policies order by 1`,
    );
    return new Map(found.map(({ name, rule }) => [name, rule]));
  };

  /**
   * How often a statement calls the functions that ask about one record, by the server's own
   * count. The trigger that stamps a written row asks nothing about it and is not one of them.
   */
  async function callsOf(who: UserContext, statement: string, change = ''): Promise<number> {
    await db.exec(`select pg_stat_reset(); set track_functions = 'all';`);
    await undone(who, async (tx) => {
      if (change !== '') await asOwner(tx, change);
      await tx.execute(sql.raw(statement));
    });
    await db.exec(`set track_functions = 'none'; select pg_stat_force_next_flush();`);
    const [counted] = await db.query<{ calls: number }>(
      `select coalesce(sum(s.calls), 0)::int as calls
         from pg_stat_user_functions s join pg_proc p on p.oid = s.funcid
        where s.schemaname = 'pb' and p.prorettype <> 'trigger'::regtype`,
    );
    return counted?.calls ?? 0;
  }

  let rulesBefore: Map<string, string>;
  let callsBefore: number;
  const before = new Map<string, Reading>();

  beforeAll(async () => {
    const migrations = loadMigrations();
    const rulesOnce = migrations.filter((m) => m.id === RULES);
    // Every other one, but for the later ones that rest on it: they ask its function, or one that
    // does, or they work on a table that one of those made.
    const asking = migrations.filter((m) => /pb\.(?:sees_all_walled|record_visible)/.test(m.sql));
    const theirs = asking.flatMap((m) => m.sql.match(/(?<=^create table )[\w.]+/gm) ?? []);
    const others = migrations.filter(
      (m) => !asking.includes(m) && !theirs.some((table) => m.sql.includes(table)),
    );
    db = await createDb({ kind: 'pglite' });
    await migrate(db, others);
    for (const rule of await rulesUntil(RULES)) await db.exec(rule);
    await loadSyntheticDataset(db, book);
    await db.exec(more());
    rulesBefore = await rules();
    callsBefore = await callsOf(personOf('ops.one'), 'select count(*) from mon.valuation');
    for (const [what, read] of Object.entries(READINGS)) before.set(what, await read());
    await migrate(db, rulesOnce);
  }, 900_000);
  afterAll(async () => {
    await db.close();
  });

  it('is asked of every table whose rules the migration makes again, and no rule is lost or added', async () => {
    const now = await rules();
    const changed = [...now].filter(([name, rule]) => rulesBefore.get(name) !== rule);
    expect([...new Set(changed.map(([name]) => name.split(' ')[0]))].sort()).toEqual(
      Object.keys(TABLES).sort(),
    );
    expect([...now.keys()]).toEqual([...rulesBefore.keys()]);
  });

  it('is not an empty question: walls keep rows of every table from somebody, and nobody reads without a role', () => {
    const walls = before.get('walls of every kind, one of them empty and two round one position');
    const outside = walls?.['the owner of a book'];
    const noWall = before.get('a book with no wall at all')?.['the owner of a book'];
    // The plain histories are open to three roles and know no wall (docs/05 SEC-5.1).
    const byRole = Object.entries(TABLES)
      .filter(([table, key]) => key === 'history_id' && table !== 'mon.position_statement_history')
      .map(([table]) => table);
    for (const table of Object.keys(TABLES)) {
      const kept = rowsOf(noWall?.[table]).length - rowsOf(outside?.[table]).length;
      if (byRole.includes(table)) expect(rowsOf(outside?.[table]).length, table).toBeGreaterThan(0);
      else expect(kept, table).toBeGreaterThan(0);
    }
    expect(Object.values(walls?.['nobody in particular'] ?? {}).join('')).toBe('');
    const written = before.get('the staged files and rows a write reaches');
    expect(written?.['viewer.one']).toEqual({ 'stg.intake_file': '', 'stg.intake_row': '' });
    expect(rowsOf(written?.['ops.one']?.['stg.intake_file']).length).toBeGreaterThan(1);
  });

  for (const [what, read] of Object.entries(READINGS))
    it(`is the same for everybody, row by row: ${what}`, async () => {
      expect(differences(before.get(what) ?? {}, await read())).toEqual([]);
    }, 300_000);

  /*
   * What a read costs, in questions and not in milliseconds. Asked a row, the values alone took
   * two calls each. With no wall the answer is worked out once for a rule and a kind of record;
   * with walls, a record that can stand behind one is asked about once, however many rows are
   * about it.
   */
  it('asks no more when a table has more rows', async () => {
    const values = rowsOf(before.get('a book with no wall at all')?.['ops.one']?.['mon.valuation']);
    expect(callsBefore).toBeGreaterThan(values.length);
    const who = personOf('ops.one');
    const canBeWalled = book.investments.length + book.sponsors.length + book.opportunities.length;
    for (const table of Object.keys(TABLES)) {
      if (table === 'stg.intake_file') continue;
      const read = `select count(*) from ${table}`;
      expect(await callsOf(who, read, NO_WALL), `${table}, with no wall`).toBeLessThan(10);
      expect(await callsOf(who, read, WALLS), `${table}, with walls`).toBeLessThan(2 * canBeWalled);
    }
    // The rule of a securities file and those of its rows would ask each other in the open, so the
    // file asks about its rows through a function, one file at a time. No other file asks at all.
    const files = 'select count(*) from stg.intake_file';
    const more = `insert into stg.intake_file (source, file_name, content_hash)
      select 'book', 'sample-holdings.csv', 'more ' || n from generate_series(1, 1000) as n;`;
    for (const walls of [NO_WALL, WALLS]) {
      const few = await callsOf(who, files, walls);
      expect((await callsOf(who, files, walls + more)) - few).toBeLessThan(10);
    }
    // A write meets the rules of the read and its own, for the row before and the row after. With
    // twice the rows only one about a manager who was not found, behind a wall or gone, asks again.
    // (A row of a securities file asks for its file, by itself like the file.)
    const write = `update stg.intake_row set status = status where intake_file_id = '${FILE}'`;
    for (const walls of [NO_WALL, WALLS]) {
      const once = await callsOf(who, write, walls);
      const twice = await callsOf(who, write, walls + TWICE);
      expect(twice - once).toBeLessThan(staged().length / 4);
    }
  }, 300_000);
});
