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
 * What the team writes on its schedule itself (decision 0041 D50). Who reads and writes the two
 * tables is in the matrix; here is what they hold to themselves, whom an entry may name, and what
 * can never be changed.
 */
describe('the schedule of the team', () => {
  let handle: DbHandle;
  beforeAll(async () => {
    handle = await createTestDb();
    await loadFixture(handle);
  });
  afterAll(async () => {
    await handle.close();
  });

  class Rollback extends Error {}
  const attempt = async (name: ActorName | 'owner', ...statements: string[]): Promise<void> => {
    const run = async (tx: Tx): Promise<void> => {
      for (const statement of statements) await tx.execute(sql.raw(statement));
      throw new Rollback();
    };
    if (name === 'owner') return handle.db.transaction(run);
    await withUserContext(handle.db, contextOf(actors.find((actor) => actor.name === name)!), run);
  };
  const allowed = (name: ActorName | 'owner', ...statements: string[]): Promise<void> =>
    expect(attempt(name, ...statements)).rejects.toBeInstanceOf(Rollback);
  const refused = (
    name: ActorName | 'owner',
    pattern: RegExp,
    ...statements: string[]
  ): Promise<void> => expectDbRejection(attempt(name, ...statements), pattern);

  const ENTRY = 'f0970000-0000-4000-8000-0000000000e1';
  /** One day of a meeting about nothing, unless it is told otherwise. */
  const entry = (over: Record<string, string> = {}): string => {
    const columns: Record<string, string> = {
      id: `'${ENTRY}'`,
      kind: "'meeting'",
      title: "'Weekly call'",
      first_day: "'2024-10-07'",
      last_day: "'2024-10-07'",
      ...over,
    };
    return `insert into ops.schedule_entry (${Object.keys(columns).join(', ')}) values (${Object.values(columns).join(', ')})`;
  };
  const name = (person: string): string =>
    `insert into ops.schedule_person (entry_id, user_id) values ('${ENTRY}', '${person}')`;

  it('says what it is, but for time away, which asks for no reason', async () => {
    await allowed('operations', entry());
    await refused('operations', /schedule_entry_says_what/, entry({ title: 'null' }));
    await allowed('operations', entry({ kind: "'away'", title: 'null' }));
    await refused('operations', /schedule_entry_title_check/, entry({ title: "'  '" }));
    await refused('operations', /schedule_entry_kind_check/, entry({ kind: "'holiday'" }));
  });

  it('ends no earlier than it begins, takes a year at the most, and has an hour on one day only', async () => {
    await refused('operations', /schedule_entry_days/, entry({ last_day: "'2024-10-06'" }));
    await allowed('operations', entry({ last_day: "'2025-10-07'" }));
    await refused('operations', /schedule_entry_days/, entry({ last_day: "'2025-10-08'" }));
    await allowed('operations', entry({ starts_at: "'09:30'", ends_at: "'10:00'" }));
    for (const hours of [
      { starts_at: "'09:30'", ends_at: "'09:30'" },
      { ends_at: "'10:00'" },
      { starts_at: "'09:30'", last_day: "'2024-10-08'" },
    ])
      await refused('operations', /schedule_entry_times/, entry(hours));
  });

  it('comes again no sooner than it is over, and leaves nothing out of what comes once', async () => {
    const [weekly, fortnightly, monthly] = ["'weekly'", "'two_weekly'", "'monthly'"];
    await allowed('operations', entry({ repeats: weekly, last_day: "'2024-10-13'" }));
    for (const [repeats, last] of [
      [weekly, "'2024-10-14'"],
      [fortnightly, "'2024-10-21'"],
      [monthly, "'2024-11-04'"],
    ])
      await refused(
        'operations',
        /schedule_entry_repeats/,
        entry({ repeats: repeats!, last_day: last! }),
      );
    await refused(
      'operations',
      /schedule_entry_repeats/,
      entry({ repeats: weekly, repeats_until: "'2024-10-06'" }),
    );
    await refused('operations', /schedule_entry_repeats/, entry({ left_out: "'{2024-10-07}'" }));
    await refused('operations', /schedule_entry_repeats/, entry({ repeats_until: "'2024-12-31'" }));
    await refused(
      'operations',
      /schedule_entry_left_out_check/,
      entry({ repeats: weekly, left_out: "'{null}'" }),
    );
  });

  it('is about one record or about none, and time away about none: everybody sees who is away', async () => {
    const about = (id: string) => ({
      regarding_entity: "'core.investment'",
      regarding_id: id,
    });
    await allowed('operations', entry(about(`'${ids.investment1}'`)));
    await refused('owner', /schedule_entry_about_one/, entry(about('null')));
    await refused(
      'owner',
      /schedule_entry_about_one/,
      entry({ regarding_id: `'${ids.investment1}'` }),
    );
    await refused(
      'owner',
      /schedule_entry_away_alone/,
      entry({ ...about(`'${ids.investment1}'`), kind: "'away'" }),
    );
  });

  it('names people inside the wall of its record only', async () => {
    const walled = entry({
      regarding_entity: "'core.investment'",
      regarding_id: `'${ids.investmentWalled}'`,
    });
    const member = 'wall_member(deal_team)';
    await allowed(member, walled, name(ids.users.wallMember));
    await refused(member, /row-level security/, walled, name(ids.users.operations));
    // About no record, anybody can be named, whatever their role.
    await allowed('operations', entry(), name(ids.users.auditor), name(ids.users.wallMember));
    // Whoever cannot write on the schedule names nobody on it either.
    await refused(
      'auditor',
      /row-level security/,
      `insert into ops.schedule_person (entry_id, user_id) values ('${ids.scheduleOpen}', '${ids.users.auditor}')`,
    );
  });

  it('never changes what it is about, and is never deleted', async () => {
    const at = `where id = '${ids.scheduleWalled}'`;
    await refused(
      'wall_member(deal_team)',
      /permission denied/,
      `update ops.schedule_entry set regarding_entity = 'none', regarding_id = null ${at}`,
    );
    await refused(
      'operations',
      /permission denied/,
      `delete from ops.schedule_entry where id = '${ids.scheduleOpen}'`,
    );
    await allowed(
      'operations',
      `update ops.schedule_entry set cancelled_at = now(), cancelled_by = '${ids.users.operations}' where id = '${ids.scheduleOpen}'`,
    );
    await refused(
      'operations',
      /schedule_entry_cancelled/,
      `update ops.schedule_entry set cancelled_at = now() where id = '${ids.scheduleOpen}'`,
    );
  });

  it('keeps the days left out as dates, in and out', async () => {
    await withUserContext(
      handle.db,
      contextOf(actors.find((actor) => actor.name === 'operations')!),
      async (tx) => {
        await tx.execute(
          sql.raw(entry({ repeats: "'weekly'", left_out: "'{2024-10-14,2024-10-28}'" })),
        );
        const read = await tx.execute<{ days: string }>(
          sql.raw(`select left_out::text as days from ops.schedule_entry where id = '${ENTRY}'`),
        );
        expect(read.rows[0]?.days).toBe('{2024-10-14,2024-10-28}');
        throw new Rollback();
      },
    ).catch((error: unknown) => {
      if (!(error instanceof Rollback)) throw error;
    });
  });
});
