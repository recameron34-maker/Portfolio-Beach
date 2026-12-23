import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { dayIn, knowsZone } from '@pb/calc';
import type { DbHandle } from '@pb/db';
import { createTestDb } from '@pb/db/testing';
import { buildRuntime } from '../composition.js';
import type { Runtime } from '../composition.js';
import { loadConfig } from '../config.js';

describe('the time zone the server counts its days in (decision 0041, D47)', () => {
  let db: DbHandle;
  let scratch: string;
  beforeAll(async () => {
    db = await createTestDb();
    scratch = mkdtempSync(join(tmpdir(), 'pb-zone-'));
  });
  afterAll(async () => {
    await db.close();
    rmSync(scratch, { recursive: true, force: true });
  });

  /** A server on settings as an installation gives them; `over` stands in for its database. */
  const start = (settings: NodeJS.ProcessEnv, over = db): Promise<Runtime> =>
    buildRuntime(
      loadConfig({
        NODE_ENV: 'test',
        PB_LOG_LEVEL: 'silent',
        PB_CONFIG_DIR: fileURLToPath(new URL('../../../../config/', import.meta.url)),
        PB_DOCUMENT_ROOT: join(scratch, 'documents'),
        PB_ACCOUNTING_ROOT: join(scratch, 'accounting'),
        PB_DROP_ROOT: join(scratch, 'drops'),
        ...settings,
      }),
      { db: over, mockUsers: [] },
    );

  it('is UTC when nobody names one', async () => {
    const { clock } = (await start({})).adapters;
    expect(clock.zone).toBe('UTC');
    expect(clock.dayOf('2025-07-01T01:00:00Z')).toBe('2025-07-01');
  });

  it('is the one of PB_TIME_ZONE', async () => {
    const { clock } = (await start({ PB_TIME_ZONE: 'America/Chicago' })).adapters;
    expect(clock.zone).toBe('America/Chicago');
    expect(clock.dayOf('2025-07-01T01:00:00Z')).toBe('2025-06-30');
  });

  it('has one name for one place: what the database says of a day is what the clock says', async () => {
    // Every half hour of a day in winter and of a day in summer, so every midnight shows.
    const moments = ['2025-01-15', '2025-07-15'].flatMap((day) =>
      Array.from({ length: 48 }, (_, n) =>
        new Date(Date.parse(`${day}T00:00:00Z`) + n * 1_800_000).toISOString(),
      ),
    );
    // Both lists of the database: the names of its zones, and the letters it reads as hours.
    const known = await db.query<{ name: string }>(
      'select name from pg_timezone_names union select abbrev from pg_timezone_abbrevs order by 1',
    );
    const taken = known.map(({ name }) => name).filter(knowsZone);
    expect(taken).toEqual(expect.arrayContaining(['UTC', 'America/Chicago', 'EST5EDT']));
    const read = await db.query<{ name: string; days: string }>(
      `select name, string_agg((at at time zone name)::date::text, ' ' order by at) as days
       from unnest($1::text[]) as name, unnest($2::timestamptz[]) as at group by name order by name`,
      [taken, moments],
    );
    expect(read).toHaveLength(taken.length);
    const apart = read.filter(
      ({ name, days }) => days !== moments.map((at) => dayIn(at, name)).join(' '),
    );
    expect(apart.map(({ name }) => name)).toEqual([]);
  });

  // An offset is no name, and nor are letters alone: a database reads both in a way of its own.
  it.each(['Mars/Base', '+05:30', 'IST', ''])(
    'cannot be "%s", and the setting is named',
    (zone) => {
      expect(() => loadConfig({ PB_TIME_ZONE: zone })).toThrow(
        /PB_TIME_ZONE[^]*time zone by its name/,
      );
    },
  );

  it('stops the server where the database does not know it: the two would count other days', async () => {
    const older: DbHandle = {
      ...db,
      query: () =>
        Promise.reject(
          Object.assign(new Error('time zone "America/Chicago" not recognized'), { code: '22023' }),
        ),
    };
    await expect(start({ PB_TIME_ZONE: 'America/Chicago' }, older)).rejects.toThrow(
      'The database does not know the time zone America/Chicago (PB_TIME_ZONE)',
    );
  });
});
