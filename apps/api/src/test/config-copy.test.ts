import { existsSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { createTestDb } from '@pb/db/testing';
import { startOverConfig } from './config-copy.js';

describe('the copy of config the start tests build the runtime over', () => {
  it('holds the committed files and never config/local, and is removed whether the start goes on or stops', async () => {
    const committed = readdirSync(new URL('../../../../config/', import.meta.url))
      .filter((name) => name !== 'local')
      .sort();
    const copies: string[] = [];
    const db = await createTestDb();
    try {
      const started = await startOverConfig(db, (dir) => {
        copies.push(dir);
        expect(readdirSync(dir).sort()).toEqual(committed);
      });
      expect(started).toBeNull();
      const stopped = await startOverConfig(db, (dir) => {
        copies.push(dir);
        writeFileSync(join(dir, 'pacing.json'), '{}');
      });
      expect(stopped).toBeInstanceOf(Error);
    } finally {
      await db.close();
    }
    expect(copies).toHaveLength(2);
    // The copy and the scratch roots beside it are gone, so nothing of config outlives the test.
    for (const dir of copies) expect(existsSync(dirname(dir))).toBe(false);
  });
});
