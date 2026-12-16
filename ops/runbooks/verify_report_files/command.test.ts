import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createDb, migrate } from '@pb/db';
import { command } from './command.js';
import { KeptFilesFixture, WORKBOOK, idOf } from './fixtures.js';
import { RUNBOOK, renderersFromConfig } from './verify_report_files.js';

/*
 * The command of verify_report_files (`pnpm runbook:verify-report-files`), run as an agent runs
 * it: against the seeded database of the tests, kept in a folder as a PGlite database is, and
 * named by the environment alone.
 */

const CONFIG_DIR = new URL('../../../config/', import.meta.url).pathname;
let root: string;
let dir: string;

/** Runs the command with an environment, keeping each line it prints. */
async function run(
  env: NodeJS.ProcessEnv,
): Promise<{ code: number; out: string[]; err: string[] }> {
  const out: string[] = [];
  const err: string[] = [];
  const code = await command(env, { out: (line) => out.push(line), err: (line) => err.push(line) });
  return { code, out, err };
}

beforeAll(async () => {
  root = mkdtempSync(join(tmpdir(), 'pb-runbook-'));
  dir = join(root, 'db');
  const handle = await createDb({ kind: 'pglite', dataDir: dir });
  await migrate(handle);
  await KeptFilesFixture.seed(handle, renderersFromConfig(CONFIG_DIR));
  await handle.close();
});
afterAll(() => {
  rmSync(root, { recursive: true, force: true });
});

describe('the command of verify_report_files', () => {
  it('runs against the seeded database of the tests: one line of JSON, and exit 0 when nothing is wrong', async () => {
    const { code, out, err } = await run({ PB_PGLITE_DIR: dir, PB_CONFIG_DIR: CONFIG_DIR });
    expect(err).toEqual([]);
    expect(out).toHaveLength(1);
    expect(JSON.parse(out[0]!)).toMatchObject({ runbook: RUNBOOK, files: 0, ok: true });
    expect(code).toBe(0);
  });

  it('exits 1 when a kept file is wrong, and names it by its id', async () => {
    const handle = await createDb({ kind: 'pglite', dataDir: dir });
    const fixture = KeptFilesFixture.of(handle, renderersFromConfig(CONFIG_DIR));
    const id = await fixture.draftPackage('2025-03-31');
    const kept = await fixture.approve(
      id,
      fixture.packageContent('2025-03-31', '400000.00', '4400000.00'),
      '2025-05-12T15:00:00.000Z',
      { wrongHash: [WORKBOOK, null] },
    );
    await handle.close();
    const { code, out, err } = await run({ PB_PGLITE_DIR: dir, PB_CONFIG_DIR: CONFIG_DIR });
    expect(err).toEqual([]);
    expect(JSON.parse(out[0]!)).toMatchObject({
      files: 4,
      hashMismatched: [idOf(kept, WORKBOOK)],
      rendered: 4,
      renderMatched: 4,
      ok: false,
    });
    expect(code).toBe(1);
  });

  it('exits 2 and checks nothing when no database is named, or the folder named holds none, and makes none', async () => {
    const none = await run({ PB_CONFIG_DIR: CONFIG_DIR });
    expect(none.code).toBe(2);
    expect(none.out).toEqual([]);
    expect(none.err.join('\n')).toMatch(/PB_DATABASE_URL or PB_PGLITE_DIR/);
    const missing = join(root, 'missing');
    const absent = await run({ PB_PGLITE_DIR: missing, PB_CONFIG_DIR: CONFIG_DIR });
    expect(absent.code).toBe(2);
    expect(absent.out).toEqual([]);
    expect(existsSync(missing)).toBe(false);
    // A folder that exists and holds no database is left as it was found: empty.
    const bare = join(root, 'bare');
    mkdirSync(bare);
    const empty = await run({ PB_PGLITE_DIR: bare, PB_CONFIG_DIR: CONFIG_DIR });
    expect(empty.code).toBe(2);
    expect(empty.out).toEqual([]);
    expect(empty.err.join('\n')).toMatch(/PB_PGLITE_DIR names a folder that holds no database/);
    expect(readdirSync(bare)).toEqual([]);
  });

  it('exits 2 when config cannot be read, naming the file and no value', async () => {
    const { code, out, err } = await run({ PB_PGLITE_DIR: dir, PB_CONFIG_DIR: root });
    expect(code).toBe(2);
    expect(out).toEqual([]);
    expect(err.join('\n')).toMatch(/config\/report_templates\.json cannot be read/);
  });
});
