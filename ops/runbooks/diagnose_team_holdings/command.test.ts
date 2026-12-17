import {
  copyFileSync,
  cpSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { command } from './command.js';
import { RUNBOOK } from './diagnose_team_holdings.js';

/*
 * The command of diagnose_team_holdings (`pnpm runbook:diagnose-team-holdings`), run as IT runs
 * it, with the two words the page shows, against a copy of the committed registry in a folder of
 * its own, so the test can see that nothing in it changes.
 */

const CONFIG_DIR = new URL('../../../config/', import.meta.url).pathname;
let root: string;
let config: string;

/** Runs the command, keeping each line it prints. */
function run(
  args: string[],
  env: NodeJS.ProcessEnv = { PB_CONFIG_DIR: config },
): { code: number; out: string[]; err: string[] } {
  const out: string[] = [];
  const err: string[] = [];
  const code = command(args, env, { out: (line) => out.push(line), err: (line) => err.push(line) });
  return { code, out, err };
}

/** Every file of a folder with its bytes and its last change, to compare before and after. */
const snapshot = (dir: string): string =>
  JSON.stringify(
    readdirSync(dir).map((name) => [
      name,
      readFileSync(join(dir, name), 'utf8'),
      statSync(join(dir, name)).mtimeMs,
    ]),
  );

beforeAll(() => {
  root = mkdtempSync(join(tmpdir(), 'pb-runbook-'));
  config = join(root, 'config');
  mkdirSync(config);
  copyFileSync(join(CONFIG_DIR, 'connections.json'), join(config, 'connections.json'));
});
afterAll(() => {
  rmSync(root, { recursive: true, force: true });
});

describe('the command of diagnose_team_holdings', () => {
  it('prints one line of JSON naming the registry step, and exits 1 when a step is named', () => {
    const { code, out, err } = run(['team_tables', 'consent']);
    expect(err).toEqual([]);
    expect(out).toHaveLength(1);
    const report = JSON.parse(out[0]!) as Record<string, unknown>;
    expect(report).toMatchObject({
      runbook: RUNBOOK,
      connection: 'team_tables',
      outcome: 'consent',
      record: { outcome: 'failed', reason: 'refused' },
      failure: 'consent',
      fix: true,
    });
    expect(report.steps).toEqual([
      expect.objectContaining({ step: 2, who: 'it_admin' }) as unknown,
    ]);
    expect(code).toBe(1);
  });

  it("exits 1 for a cancelled sign-in, since it names the step of the firm's agreement", () => {
    const { code, out } = run(['team_workbooks', 'sign_in_cancelled']);
    expect(JSON.parse(out[0]!)).toMatchObject({ failure: 'reader', fix: true });
    expect(code).toBe(1);
  });

  it('exits 0 when there is nothing to change', () => {
    for (const args of [
      ['team_workbooks', 'connected'],
      ['team_tables', 'signed_out'],
      ['team_workbooks', 'busy'],
    ]) {
      const { code, out } = run(args);
      expect(JSON.parse(out[0]!)).toMatchObject({ fix: false, steps: [] });
      expect(code).toBe(0);
    }
  });

  it('exits 2 and diagnoses nothing on words the page does not show, without repeating them', () => {
    for (const args of [
      [],
      ['team_tables'],
      ['team_tables', 'consent', 'extra'],
      ['power_bi', 'consent'],
      ['team_tables', 'reader@synthetic-team.example'],
    ]) {
      const { code, out, err } = run(args);
      expect(code, args.join(' ')).toBe(2);
      expect(out).toEqual([]);
      expect(err).toHaveLength(1);
      expect(err[0]).not.toContain('synthetic-team');
      expect(err[0]).not.toContain('power_bi');
    }
  });

  it('exits 2 when the registry cannot be read or no longer holds the steps it names', () => {
    const missing = run(['team_tables', 'consent'], { PB_CONFIG_DIR: join(root, 'missing') });
    expect(missing.code).toBe(2);
    expect(missing.err.join('\n')).toMatch(/cannot be read/);

    const broken = join(root, 'broken');
    cpSync(config, broken, { recursive: true });
    writeFileSync(join(broken, 'connections.json'), '{');
    expect(run(['team_tables', 'consent'], { PB_CONFIG_DIR: broken }).code).toBe(2);

    const reordered = join(root, 'reordered');
    cpSync(config, reordered, { recursive: true });
    const registry = JSON.parse(readFileSync(join(config, 'connections.json'), 'utf8')) as {
      connections: { key: string; connectSteps: unknown[] }[];
    };
    registry.connections.find((entry) => entry.key === 'team_tables')?.connectSteps.reverse();
    writeFileSync(join(reordered, 'connections.json'), JSON.stringify(registry));
    const stale = run(['team_tables', 'consent'], { PB_CONFIG_DIR: reordered });
    expect(stale.code).toBe(2);
    expect(stale.err.join('\n')).toMatch(/update the runbook with the registry/);
  });

  it('changes nothing in its config folder and asks nothing of a network', () => {
    const fetch = vi.spyOn(globalThis, 'fetch');
    const before = snapshot(config);
    for (const args of [
      ['team_tables', 'denied'],
      ['team_workbooks', 'cors'],
      ['team_workbooks', 'sign_in_cors'],
    ])
      expect(run(args).code).toBe(1);
    expect(snapshot(config)).toBe(before);
    expect(fetch).not.toHaveBeenCalled();
    fetch.mockRestore();
  });
});
