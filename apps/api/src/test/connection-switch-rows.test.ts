import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it, onTestFinished } from 'vitest';
import { StartRefusedError } from '@pb/adapters';
import { connectionsConfig } from '@pb/contracts';
import type { ConnectionsConfig } from '@pb/contracts';
import { createTestDb } from '@pb/db/testing';
import { missingSwitchRows } from '../connections/selection.js';
import { startOverConfig } from './config-copy.js';

/*
 * The refusal of slice S7 (decision 0028; specification section 4.6): every switch the registry
 * names has its row once the database is migrated, and a start where one is missing stops,
 * naming the connection and its switch.
 */

const CONFIG_DIR = new URL('../../../../config/', import.meta.url).pathname;
const committed = (): ConnectionsConfig =>
  connectionsConfig.parse(
    JSON.parse(readFileSync(join(CONFIG_DIR, 'connections.json'), 'utf8')) as unknown,
  );

describe('every switch the registry names has a row (S7)', () => {
  it('holds for the committed registry on a freshly migrated database', async () => {
    const db = await createTestDb();
    onTestFinished(() => db.close());
    const rows = await db.query<{ key: string }>('select key from ops.feature_flag');
    const switches = committed()
      .connections.map((entry) => entry.killSwitch)
      .filter((key): key is string => key !== null);
    expect(switches.length).toBeGreaterThan(0);
    expect(missingSwitchRows(committed(), new Set(rows.map((r) => r.key)))).toEqual([]);
    for (const key of switches) expect(rows.map((r) => r.key)).toContain(key);
  });

  it('names each connection whose switch has no row, in the order of the registry', () => {
    expect(missingSwitchRows(committed(), new Set(['adapter.mail']))).toEqual([
      'Sign-in: its switch adapter.identity has no row in the database after migration, so whether it is on cannot be read.',
      'Document store: its switch adapter.documents has no row in the database after migration, so whether it is on cannot be read.',
    ]);
  });

  it('stops a start whose database lost the row of a switch', async () => {
    const db = await createTestDb();
    onTestFinished(() => db.close());
    await db.exec("delete from ops.feature_flag where key = 'adapter.identity'");
    const refusal = await startOverConfig(db, () => undefined);
    expect(refusal).toBeInstanceOf(StartRefusedError);
    expect((refusal as StartRefusedError).offenders).toEqual([
      'Sign-in: its switch adapter.identity has no row in the database after migration, so whether it is on cannot be read.',
    ]);
  });
});
