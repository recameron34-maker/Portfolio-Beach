import { afterEach, describe, expect, it } from 'vitest';
import { createDb } from './client.js';
import type { DbHandle } from './client.js';
import { loadMigrations, migrate } from './migrate.js';
import type { Migration } from './migrate.js';
import { madeOf } from './test-utils.js';

/*
 * Migrations 0060 to 0062 recreate policies of the two staging tables (stg.intake_file and
 * stg.intake_row) that others wrote before them. A saved book takes the steps it lacks after all
 * the ones it has, so the three may run last over a full book, before a lower number that was
 * added later, or in order on an empty one: the database must be the same each time (decision
 * 0041, D21). A step with a higher number was made on top of the three and comes after them in
 * every book, so it is left out here.
 */

const all = loadMigrations().filter((m) => m.id <= '0062');
const ours = (m: Migration): boolean => m.id >= '0060' && m.id <= '0062';

const open: DbHandle[] = [];
const fresh = async (): Promise<DbHandle> => {
  const db = await createDb({ kind: 'pglite' });
  open.push(db);
  return db;
};
afterEach(async () => {
  for (const db of open.splice(0)) await db.close();
});

/** Files taken in before the three ran, a row each, as an accounting import and the book leave them. */
const FILES = ['accounting', 'valuation', 'book', 'entry'];
const fill = FILES.map(
  (source, i) => `
    insert into stg.intake_file (id, source, file_name, content_hash, row_count, status)
      values ('a100000${i}-0000-4000-8000-000000000001', '${source}', 'Trial file ${i}', 'trial-${i}', 1, 'validated');
    insert into stg.intake_row (intake_file_id, row_no, natural_key, target_entity, payload, status)
      values ('a100000${i}-0000-4000-8000-000000000001', 1, 'trial|${i}', 'investment', '{"about": []}', 'validated');`,
).join('');
const staged = `select f.source, r.natural_key, r.status::text as status, r.row_version
  from stg.intake_file f join stg.intake_row r on r.intake_file_id = f.id order by r.natural_key`;

describe('the securities of a company join a book in whatever order it takes them (0060 to 0062)', () => {
  it('last, over a book filled before them, or in order on an empty one: one database', async () => {
    const inOrder = await fresh();
    await migrate(inOrder, all);
    const expected = await madeOf(inOrder);
    for (const [part, names] of Object.entries(expected))
      expect(Object.keys(names).length, part).toBeGreaterThan(5);
    expect(Object.keys(expected.policies!)).toContain('mon.security_class read_working_roles');

    const before = all.filter((m) => !ours(m));
    const filled = await fresh();
    await migrate(filled, before);
    await filled.exec(fill);
    const rows = await filled.query(staged);
    expect(rows.length).toBe(FILES.length);
    const without = await madeOf(filled);
    const joined = await migrate(filled, all);
    expect(joined.applied).toEqual(['0060', '0061', '0062']);
    const made = await madeOf(filled);
    expect(made).toEqual(expected);
    // Of what was there before, the three change these policies and nothing else.
    const changed = Object.entries(without).flatMap(([part, names]) =>
      Object.entries(names)
        .filter(([name, was]) => made[part]![name] !== was)
        .map(([name]) => `${part}: ${name}`),
    );
    expect(changed).toEqual([
      'policies: ops.data_exception read_all',
      'policies: ops.data_exception write_update',
      'policies: stg.intake_file read_review',
      'policies: stg.intake_file review_update',
      'policies: stg.intake_file write_update',
      'policies: stg.intake_row review_update',
      'policies: stg.intake_row write_insert',
      'policies: stg.intake_row write_update',
    ]);
    // What was staged before is as it was.
    expect(await filled.query(staged)).toEqual(rows);

    // Before every step that is numbered between the book's (0055) and these, too.
    const first = await fresh();
    await migrate(
      first,
      all.filter((m) => m.id <= '0055' || ours(m)),
    );
    await migrate(first, all);
    expect(await madeOf(first)).toEqual(expected);
  });
});
