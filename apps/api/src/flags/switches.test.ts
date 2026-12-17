import { describe, expect, it } from 'vitest';
import type { DbHandle } from '@pb/db';
import { SWITCH_CACHE_MS, SwitchCache } from './switches.js';

/**
 * A database whose readings the test answers by hand, one at a time, so a reading can be held
 * open: on the in-process database a reading made while a transaction is open waits for the
 * transaction, and a guarded call inside a transaction would then wait for itself.
 */
function heldDb(): {
  db: DbHandle;
  asked: () => number;
  answer: (rows: { key: string; enabled: boolean }[]) => void;
} {
  const pending: ((rows: { key: string; enabled: boolean }[]) => void)[] = [];
  let asked = 0;
  const db = {
    query: () =>
      new Promise((resolve) => {
        asked += 1;
        pending.push(resolve);
      }),
  } as unknown as DbHandle;
  return {
    db,
    asked: () => asked,
    answer: (rows) => {
      const next = pending.shift();
      if (next === undefined) throw new Error('no reading is waiting');
      next(rows);
    },
  };
}

const on = [{ key: 'adapter.documents', enabled: true }];
const off = [{ key: 'adapter.documents', enabled: false }];

describe('SwitchCache', () => {
  it('waits for the first reading, and reads a key with no row as off', async () => {
    const held = heldDb();
    const cache = new SwitchCache(held.db);
    const first = cache.isEnabled('adapter.documents', 0);
    held.answer(on);
    expect(await first).toBe(true);
    expect(await cache.isEnabled('adapter.unknown', 1)).toBe(false);
    expect(held.asked()).toBe(1);
  });

  it('once older than its five seconds, answers with the last reading and reads again behind it, never waiting on the database', async () => {
    const held = heldDb();
    const cache = new SwitchCache(held.db);
    const first = cache.isEnabled('adapter.documents', 0);
    held.answer(on);
    await first;
    // The database does not answer (as inside an open transaction on the in-process database):
    // the call is still answered, from the last reading.
    expect(await cache.isEnabled('adapter.documents', SWITCH_CACHE_MS + 1)).toBe(true);
    expect(await cache.isEnabled('adapter.documents', SWITCH_CACHE_MS + 2)).toBe(true);
    expect(held.asked()).toBe(2);
    held.answer(off);
    await Promise.resolve();
    await Promise.resolve();
    expect(await cache.isEnabled('adapter.documents', SWITCH_CACHE_MS + 3)).toBe(false);
  });

  it('after a change, reads again at once, and a reading begun before the change never overwrites the newer one', async () => {
    const held = heldDb();
    const cache = new SwitchCache(held.db);
    const first = cache.isEnabled('adapter.documents', 0);
    held.answer(on);
    await first;
    // A reading begun before the change (the cache had grown old)...
    expect(await cache.isEnabled('adapter.documents', SWITCH_CACHE_MS + 1)).toBe(true);
    // ...then the switch is turned off and the cache told.
    cache.invalidate();
    expect(held.asked()).toBe(3);
    const after = cache.isEnabled('adapter.documents', SWITCH_CACHE_MS + 2);
    held.answer(on); // the old reading comes back late with the value from before the change
    held.answer(off);
    expect(await after).toBe(false);
    expect(await cache.isEnabled('adapter.documents', SWITCH_CACHE_MS + 3)).toBe(false);
  });
});
