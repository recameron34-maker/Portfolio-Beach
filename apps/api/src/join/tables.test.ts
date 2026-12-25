import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { DoubleKind } from '@pb/contracts';
import { createTestDb } from '@pb/db/testing';
import type { DbHandle } from '@pb/db';
import { bookFieldsOf } from '@pb/validation';
import { isNamed } from '../audit/records.js';
import { FIELDS, MEETINGS, NAMES_IN, RECORD_TABLE, linkName, linksOf } from './tables.js';

/*
 * The list of what a join moves is held against the database: a column that names a sponsor, a fund,
 * a company, a client or a person and is not in it stops every join of a record that is named there,
 * so whoever adds one learns of it here and not from a team that cannot join two sponsors.
 */

/** Named and left as it is, on purpose: with a row here the record stays (docs/18 section 28). */
const NEVER_MOVED: readonly string[] = [
  'mon.wire_instruction.sponsor_fund_id',
  'rpt.package.client_id',
];
/** Columns without a key that name a record of any kind; what is said here of a wall is asked by itself. */
const OF_ANY_KIND = ['entity_id', 'regarding_id'];
const ASKED_ELSEWHERE: readonly string[] = [
  'core.walled_record.entity_id',
  // What an approver had before them when they looked for a conflict stays as it was.
  'deal.conflict_match.entity_id',
];
/** What a form asks for that nobody chooses between: names and addresses are all kept, and whose it is is the same. */
const NO_CHOICE = new Set([
  'sponsor',
  'fund',
  'company',
  'client',
  'alsoKnownAs',
  'fullName',
  'email',
]);
const KINDS = Object.keys(RECORD_TABLE).filter((kind): kind is DoubleKind => kind in RECORD_TABLE);

let db: DbHandle;
beforeAll(async () => {
  db = await createTestDb();
}, 250_000);
afterAll(async () => {
  await db.close();
});

const namesIn = async (text: string, values: unknown[] = []): Promise<string[]> =>
  (await db.query<{ name: string }>(text, values)).map(({ name }) => name);

describe('what a join moves', () => {
  it.each(KINDS)('names every column with a key to a %s', async (kind) => {
    // A key may hold two columns, a person with their sponsor: the one that points to the id counts.
    const keys = await namesIn(
      `select n.nspname || '.' || c.relname || '.' || a.attname as name
         from pg_constraint k
         join pg_class c on c.oid = k.conrelid
         join pg_namespace n on n.oid = c.relnamespace
         cross join lateral unnest(k.conkey, k.confkey) as pair (own, other)
         join pg_attribute a on a.attrelid = k.conrelid and a.attnum = pair.own
         join pg_attribute id on id.attrelid = k.confrelid and id.attnum = pair.other
        where k.contype = 'f' and k.confrelid = $1::regclass and id.attname = 'id'
        order by 1`,
      [RECORD_TABLE[kind]],
    );
    const listed = new Set(linksOf(kind).map(linkName));
    expect(keys.filter((name) => !listed.has(name) && !NEVER_MOVED.includes(name))).toEqual([]);
    expect(keys.length).toBeGreaterThan(0);
  });

  it.each(KINDS)('lets the %s that stays take every value its form has', (kind) => {
    const taken = new Set(FIELDS[kind].flatMap(({ fields }) => Object.keys(fields)));
    const left = bookFieldsOf(kind).filter(({ key }) => !taken.has(key) && !NO_CHOICE.has(key));
    expect(left.map(({ key }) => key)).toEqual([]);
  });

  it('moves only rows the audit trail has a name for, so each move says of what it was', () => {
    const tables = KINDS.flatMap((kind) => [...linksOf(kind), ...MEETINGS[kind]]).map(
      ({ table }) => table,
    );
    expect([...new Set(tables)].filter((table) => !isNamed(table))).toEqual([]);
  });

  it('names every column that may hold a record of any kind', async () => {
    const found = await namesIn(
      `select n.nspname || '.' || c.relname || '.' || a.attname as name
         from pg_attribute a
         join pg_class c on c.oid = a.attrelid
         join pg_namespace n on n.oid = c.relnamespace
        where c.relkind = 'r' and a.attnum > 0 and not a.attisdropped
          and n.nspname in ('core', 'deal', 'doc', 'mon', 'ops', 'rel', 'rpt')
          and a.attname = any ($1::text[]) and c.relname not like '%\\_history'
        order by 1`,
      [OF_ANY_KIND],
    );
    const listed = new Set(linksOf('sponsor').map(linkName));
    expect(found.filter((name) => !listed.has(name) && !ASKED_ELSEWHERE.includes(name))).toEqual(
      [],
    );
    expect(found.length).toBeGreaterThan(ASKED_ELSEWHERE.length);
  });

  it.each(KINDS)('is let through for a %s by the rules of each table', async (kind) => {
    const shut: string[] = [];
    for (const { table, column } of linksOf(kind)) {
      const [may] = await db.query<{ may: boolean }>(
        `select has_column_privilege('pb_app', $1, $2, 'UPDATE') as may`,
        [table, column],
      );
      if (may?.may !== true) shut.push(linkName({ table, column }));
    }
    expect(shut).toEqual([]);
  });

  it('knows what becomes of two rows wherever a key would refuse the second', async () => {
    const met = new Set(
      KINDS.flatMap((kind) => [
        ...MEETINGS[kind].map(({ table }) => `${kind} ${table}`),
        // Another name the one that stays has already is not given to it again.
        ...(NAMES_IN[kind] === null ? [] : [`${kind} ${NAMES_IN[kind].table}`]),
      ]),
    );
    const unmet: string[] = [];
    for (const kind of KINDS)
      for (const { table, column } of linksOf(kind)) {
        const keys = await db.query<{ columns: string[] }>(
          `select array(select a.attname::text from pg_attribute a
                         where a.attrelid = i.indrelid and a.attnum = any (i.indkey::int2[])) as columns
             from pg_index i where i.indrelid = $1::regclass and i.indisunique and not i.indisprimary`,
          [table],
        );
        // A key that holds a row's own id, or its version, never meets another row's.
        const canMeet = keys.some(
          ({ columns }) =>
            columns.includes(column) && !columns.includes('id') && !columns.includes('version'),
        );
        if (canMeet && !met.has(`${kind} ${table}`)) unmet.push(`${kind} ${table}`);
      }
    expect(unmet).toEqual([]);
  });
});
