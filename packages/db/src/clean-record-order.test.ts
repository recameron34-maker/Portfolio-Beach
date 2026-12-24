import { afterEach, describe, expect, it } from 'vitest';
import { createDb } from './client.js';
import type { DbHandle } from './client.js';
import { loadMigrations, migrate } from './migrate.js';
import type { Migration } from './migrate.js';
import { madeOf } from './test-utils.js';

/*
 * What is taken back, joined and compared (migrations 0092, 0095 and 0099, decision 0041 D39) comes
 * to a saved book after every step it has, also after those with a higher number that were released
 * before the three, and to an empty one in order. The database must be the same each time, and a
 * book that has rows must open: 0092 makes the unique keys again so that they count the rows in the
 * book alone, and another step may have given one of them a column.
 */

const OURS = ['0092', '0095', '0099'];
/** The last step that was released before the three. A later one comes after them in every book, and builds on them. */
const RELEASED = '0100';
const all = loadMigrations();
const isOurs = ({ id }: Migration): boolean => OURS.includes(id);
const later = all.flatMap(({ id }) => (id > RELEASED ? id : []));

/**
 * A step of another part, as it may be numbered between them: a key with one column more, and a new
 * key. It is the last of the steps of others, so that it finds the same key in either order.
 */
const BETWEEN: Migration = {
  id: 'trial',
  name: 'between',
  hash: 'trial',
  sql: `
    alter table doc.expected_document add column trial_id uuid;
    drop index doc.expected_document_sponsor_fund_key;
    create unique index expected_document_sponsor_fund_key
      on doc.expected_document (sponsor_fund_id, trial_id, period_end, doc_type) nulls not distinct
      where sponsor_fund_id is not null;
    create unique index expected_document_trial_key on doc.expected_document (trial_id);`,
};

/** Two papers that are one thing to the key as it was first, and two to the key that step made of it. */
const fill = `
  insert into core.sponsor (id, name, canonical_name, tier)
    values ('a2000000-0000-4000-8000-000000000001', 'Trial Sponsor', 'trial sponsor', 'sponsor_tier.new');
  insert into core.sponsor_fund (id, sponsor_id, name, canonical_name)
    values ('a2000000-0000-4000-8000-000000000002', 'a2000000-0000-4000-8000-000000000001', 'Trial Fund II', 'trial fund ii');
  insert into doc.expected_document (sponsor_fund_id, trial_id, period_end, doc_type, due_date)
    select 'a2000000-0000-4000-8000-000000000002', ('a200000' || n || '-0000-4000-8000-000000000003')::uuid,
           '2025-03-31', (select code from core.taxonomy_term where code like 'doc_type.%' order by code limit 1), '2025-05-15'
      from generate_series(1, 2) n;`;

const open: DbHandle[] = [];
const fresh = async (): Promise<DbHandle> => {
  const db = await createDb({ kind: 'pglite' });
  open.push(db);
  return db;
};
afterEach(async () => {
  for (const db of open.splice(0)) await db.close();
});

describe('a clean record joins a book in whatever order it takes its steps (0092, 0095, 0099)', () => {
  it('last, over a book that has rows, or in order on an empty one: one database', async () => {
    const inOrder = await fresh();
    await migrate(inOrder, [
      ...all.filter(({ id }) => id < '0099'),
      BETWEEN,
      ...all.filter(({ id }) => id >= '0099'),
    ]);

    const filled = await fresh();
    await migrate(filled, [...all.filter((m) => !isOurs(m) && m.id <= RELEASED), BETWEEN]);
    await filled.exec(fill);
    expect((await migrate(filled, all)).applied).toEqual([...OURS, ...later]);

    const made = await madeOf(filled);
    expect(made).toEqual(await madeOf(inOrder));
    // Each key keeps the columns it was given, and counts the rows in the book alone.
    const key = (name: string): string | undefined =>
      made.indexes?.[`doc.expected_document_${name}`];
    expect(key('sponsor_fund_key')).toMatch(
      /\(sponsor_fund_id, trial_id, period_end, doc_type\) NULLS NOT DISTINCT WHERE .*taken_out_by IS NULL/,
    );
    expect(key('investment_key')).toMatch(/investment_id IS NOT NULL.*taken_out_by IS NULL/);
    expect(key('trial_key')).toMatch(/\(trial_id\) WHERE \(taken_out_by IS NULL\)/);
    expect(
      await filled.query(
        `select count(*)::int as n from doc.expected_document where taken_out_by is null`,
      ),
    ).toEqual([{ n: 2 }]);
  });
});
