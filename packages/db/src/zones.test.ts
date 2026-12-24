import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createDb } from './client.js';
import type { DbHandle } from './client.js';
import { knowsTimeZone } from './zones.js';

describe('the time zones a database knows (decision 0041, D47)', () => {
  let db: DbHandle;
  beforeAll(async () => {
    db = await createDb({ kind: 'pglite' });
  });
  afterAll(async () => {
    await db.close();
  });

  it.each(['UTC', 'America/Chicago', 'Asia/Kolkata', 'Etc/GMT+12'])('knows %s', async (zone) => {
    expect(await knowsTimeZone(db, zone)).toBe(true);
  });

  it('does not know one that is on no map, and answers the next question', async () => {
    expect(await knowsTimeZone(db, 'Mars/Base')).toBe(false);
    expect(await knowsTimeZone(db, 'UTC')).toBe(true);
  });

  it('is not said to know none when it did not answer', async () => {
    const lost: DbHandle = { ...db, query: () => Promise.reject(new Error('no line')) };
    await expect(knowsTimeZone(lost, 'UTC')).rejects.toThrow('no line');
  });
});
