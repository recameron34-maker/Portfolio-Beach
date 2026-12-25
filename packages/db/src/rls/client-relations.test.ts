import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { sql } from 'drizzle-orm';
import { createDb } from '../client.js';
import type { DbHandle } from '../client.js';
import type { Tx } from '../context.js';
import { loadMigrations, migrate } from '../migrate.js';
import { createTestDb } from '../testing.js';
import { expectDbRejection } from '../test-utils.js';
import { ids, loadFixture } from './fixture.js';

/** Thrown to undo a transaction whose statements all went through. */
class Rollback extends Error {}

/**
 * Migration 0102 (decision 0041 D40): what investor relations keeps about its clients. Who reads
 * and who writes is in the matrix; here is what each kind of record has to hold, and that a book
 * saved before the migration opens with it as it was.
 */
describe('what investor relations keeps of a client (migration 0102)', () => {
  let handle: DbHandle;
  beforeAll(async () => {
    handle = await createTestDb();
    await loadFixture(handle);
  });
  afterAll(async () => {
    await handle.close();
  });

  const attempt = async (...statements: string[]): Promise<void> => {
    await handle.db.transaction(async (tx: Tx): Promise<void> => {
      for (const statement of statements) await tx.execute(sql.raw(statement));
      throw new Rollback();
    });
  };
  const allowed = async (...statements: string[]): Promise<void> => {
    await expect(attempt(...statements)).rejects.toBeInstanceOf(Rollback);
  };
  const refused = (pattern: RegExp, ...statements: string[]): Promise<void> =>
    expectDbRejection(attempt(...statements), pattern);

  const insert = (table: string, values: Readonly<Record<string, string>>): string =>
    `insert into ${table} (${Object.keys(values).join(', ')})
      values (${Object.values(values)
        .map((value) => `'${value}'`)
        .join(', ')})`;
  const record = (kind: string, values: Readonly<Record<string, string>>): string =>
    insert('rel.client_record', { client_id: ids.clientA, kind, ...values });

  /** The least each kind has to say. */
  const LEAST = {
    meeting: {
      type_code: 'client_contact_kind.call',
      on_date: '2024-09-16',
      subject: 'The second quarter',
    },
    request: {
      on_date: '2024-09-16',
      subject: 'Our answers',
      status_code: 'client_request_status.open',
    },
    report: {
      type_code: 'client_report_kind.quarterly_report',
      how_often: 'client_how_often.quarterly',
    },
    term: { type_code: 'client_term_topic.fees', subject: 'A fee of 0.75%' },
    interest: { type_code: 'client_interest_stage.first_talk', about: 'Sample Beach III' },
    date: { on_date: '2025-02-10', subject: 'Meeting of their board' },
  };

  it('takes each kind with the least it has to say, and refuses it without any part of that', async () => {
    for (const [kind, values] of Object.entries(LEAST)) {
      await allowed(record(kind, values));
      for (const left of Object.keys(values)) {
        const rest = Object.fromEntries(Object.entries(values).filter(([key]) => key !== left));
        await refused(/client_record_says/, record(kind, rest));
      }
    }
    await refused(/kind_check/, record('gossip', LEAST.date));
  });

  it('takes a word from the list of its own kind alone', async () => {
    const topic = { type_code: 'client_term_topic.fees' };
    await refused(/client_record_says/, record('meeting', { ...LEAST.meeting, ...topic }));
    await refused(/client_record_says/, record('request', { ...LEAST.request, ...topic }));
    await refused(/client_record_says/, record('date', { ...LEAST.date, ...topic }));
    await refused(
      /foreign key/,
      record('term', { ...LEAST.term, type_code: 'client_term_topic.gifts' }),
    );
    const often = { how_often: 'client_date_repeats.quarterly' };
    await allowed(record('date', { ...LEAST.date, ...often }));
    await refused(/client_record_says/, record('report', { ...LEAST.report, ...often }));
  });

  it('has one person of a client for an address, who may be with another client too', async () => {
    const person = (client: string, email: string): string =>
      insert('rel.client_person', { client_id: client, full_name: 'Kim Example', email });
    await allowed(person(ids.clientB, 'jordan@alpha.example'));
    await refused(/client_person_email_key/, person(ids.clientA, 'jordan@alpha.example'));
    await refused(/email_check/, person(ids.clientA, 'Kim@alpha.example'));
    await refused(/email_check/, person(ids.clientA, 'nobody'));
  });

  it('keeps a client nobody gave a status, and takes words of the lists alone', async () => {
    const change = (set: string): string =>
      `update core.client set ${set} where id = '${ids.clientA}'`;
    await allowed(change("status_code = 'client_status.prospect', reporting_currency = 'EUR'"));
    await refused(/status_code_check/, change("status_code = 'client_term_topic.fees'"));
    await refused(/reporting_currency_check/, change("reporting_currency = 'eur'"));
    await refused(/smallest_commitment_check/, change('smallest_commitment = -1'));
    await refused(/city_check/, change("city = ' '"));
  });

  it('opens a book saved before it with every row as it was', async () => {
    const all = loadMigrations();
    const old = await createDb({ kind: 'pglite' });
    try {
      await migrate(
        old,
        all.filter((m) => m.id < '0102'),
      );
      await old.exec(`insert into core.client (id, name) values ('${ids.clientA}', 'Client Alpha');
        insert into core.vehicle (id, name, vehicle_type)
          values ('${ids.vehicle}', 'Sample Beach Co-Invest I', 'vehicle_type.co_invest');
        insert into core.lp_commitment (client_id, vehicle_id, amount, currency, commitment_date)
          values ('${ids.clientA}', '${ids.vehicle}', 25000000, 'USD', '2021-03-31');`);
      const [before] = await old.query<Record<string, unknown>>('select * from core.client');
      const done = await migrate(old, all);
      expect(done.applied).toContain('0102');
      const [after] = await old.query<Record<string, unknown>>('select * from core.client');
      expect(after).toMatchObject(before ?? {});
      const added = Object.entries(after ?? {}).filter(([key]) => !(key in (before ?? {})));
      expect(added).toHaveLength(16);
      expect(added.filter(([, value]) => value !== null)).toEqual([]);
    } finally {
      await old.close();
    }
  });
});
