import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { ESLint } from 'eslint';
import { describe, expect, it } from 'vitest';
import { LINT_PARTS, partsAtOnce } from '../../../scripts/lint-parts.mjs';

const root = fileURLToPath(new URL('../../../', import.meta.url));
const GB = 1024 ** 3;

/** What a part is called with, as ESLint reads it: the folders, and the patterns it leaves out. */
const read = ({ args }) => ({
  folders: args.filter(
    (arg, i) => arg !== '--ignore-pattern' && args[i - 1] !== '--ignore-pattern',
  ),
  ignored: args.filter((_, i) => args[i - 1] === '--ignore-pattern'),
});

describe('pnpm lint in parts (issue 92)', () => {
  it('reads every file ESLint has rules for in one part and in one part only', async () => {
    const files = execFileSync('git', ['ls-files', '*.ts', '*.tsx', '*.js', '*.mjs', '*.cjs'], {
      cwd: root,
      encoding: 'utf8',
      maxBuffer: 64 * 1024 * 1024,
    })
      .split('\n')
      .filter((file) => file !== '');
    const whole = new ESLint({ cwd: root });
    const parts = LINT_PARTS.map((part) => {
      const { folders, ignored } = read(part);
      return { folders, eslint: new ESLint({ cwd: root, ignorePatterns: ignored }) };
    });
    const elsewhere = [];
    let linted = 0;
    for (const file of files) {
      if (await whole.isPathIgnored(file)) continue;
      linted += 1;
      let times = 0;
      for (const { folders, eslint } of parts)
        if (
          folders.some((folder) => folder === '.' || file.startsWith(`${folder}/`)) &&
          !(await eslint.isPathIgnored(file))
        )
          times += 1;
      if (times !== 1) elsewhere.push(`${file}: read ${times} times`);
    }
    expect(linted).toBeGreaterThan(1000);
    expect(elsewhere).toEqual([]);
  }, 60_000);

  it('reads two parts at once where the machine has the memory for two, and one on a small runner', () => {
    expect(partsAtOnce(16 * GB)).toBe(2);
    expect(partsAtOnce(15.6 * GB)).toBe(2);
    expect(partsAtOnce(8 * GB)).toBe(1);
    expect(partsAtOnce(4 * GB)).toBe(1);
  });
});
