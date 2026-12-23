import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { whyNotBuilt } from '../../../scripts/branch-build.mjs';

const root = fileURLToPath(new URL('../../../', import.meta.url));
const script = `${root}scripts/branch-build.mjs`;

/** Runs the script as the host's build would, with only the variables a test names. */
const run = (variables) =>
  spawnSync(process.execPath, [script], {
    encoding: 'utf8',
    env: { PATH: process.env.PATH ?? '', ...variables },
  });

describe("the host's build of a branch that is not published (decision 0015)", () => {
  it('ends at once and says why', () => {
    const ended = run({ WORKERS_CI: '1', WORKERS_CI_BRANCH: 'pb/12-example' });
    expect(ended.status).toBe(1);
    expect(ended.stdout).toContain('pb/12-example is not built here: only main is published');
  });

  it('goes on for main, whether the host writes its name short or in full', () => {
    for (const branch of ['main', 'refs/heads/main', ' main '])
      expect(run({ WORKERS_CI: '1', WORKERS_CI_BRANCH: branch })).toMatchObject({
        status: 0,
        stdout: '',
      });
  });

  it('goes on where the host names no branch: a missing name must never stop main', () => {
    expect(whyNotBuilt({ WORKERS_CI: '1' })).toBeUndefined();
    expect(whyNotBuilt({ WORKERS_CI: '1', WORKERS_CI_BRANCH: '' })).toBeUndefined();
  });

  it('holds only a branch of exactly that name for main', () => {
    for (const branch of ['main-2', 'pb/main', 'Main'])
      expect(whyNotBuilt({ WORKERS_CI: '1', WORKERS_CI_BRANCH: branch })).toContain(branch);
  });

  it('says and stops nothing on any other machine', () => {
    expect(run({})).toMatchObject({ status: 0, stdout: '' });
    expect(run({ CI: 'true', WORKERS_CI_BRANCH: 'pb/12-example' }).status).toBe(0);
  });

  it('is asked before the workspace is installed, and again before it is built', () => {
    const { scripts } = JSON.parse(readFileSync(`${root}package.json`, 'utf8'));
    expect(scripts['pnpm:devPreinstall']).toBe('node scripts/branch-build.mjs');
    expect(scripts.build.startsWith('node scripts/branch-build.mjs && ')).toBe(true);
  });
});
