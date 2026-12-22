import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';

/*
 * What scripts/check-employer-data.sh takes for bank details. The samples are put together from
 * parts, because the guard reads this file too. Every identifier is made up.
 */

const SCRIPT = resolve(import.meta.dirname, '../../../scripts/check-employer-data.sh');
const folders: string[] = [];
afterEach(() => {
  for (const folder of folders.splice(0)) rmSync(folder, { recursive: true, force: true });
});

function guard(text: string): { status: number | null; says: string } {
  const folder = mkdtempSync(join(tmpdir(), 'pb-guard-'));
  folders.push(folder);
  const file = join(folder, 'sample.txt');
  writeFileSync(file, text);
  const { status, stdout } = spawnSync('bash', [SCRIPT, '--paths', file], { encoding: 'utf8' });
  return { status, says: stdout };
}

const LETTERS = ['QWER', 'TYUI'].join('');
const DIGITS = ['1234', '5678'].join('');

describe('the guard against bank details', () => {
  it.each([
    ['a code in capitals', `Swift: ${LETTERS}`],
    ['a code of digits', `aba ${DIGITS}9`],
    ['an account number', `Account number: ${DIGITS}`],
    ['letters and digits in small letters', `iban de${DIGITS}${DIGITS}`],
    ['digits behind letters', `routing abcd${DIGITS}`],
    [
      'one on a long line of a built file',
      `${'x=1;'.repeat(200_000)}"iban ${LETTERS}${DIGITS}"${';y=2'.repeat(200_000)}`,
    ],
  ])('stops at %s', (_what, text) => {
    const { status, says } = guard(text);
    expect(status).toBe(1);
    expect(says).toContain('possible bank details');
  });

  it('does not take the next word of a list for an identifier', () => {
    const words = ['routing', 'iban', 'swift', 'authorization', 'password'];
    expect(guard(`const keys=${JSON.stringify(words)};`)).toEqual({
      status: 0,
      says: 'check-employer-data: OK (1 files)\n',
    });
  });
});
