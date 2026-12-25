// What the check of the checked-in browser code calls wrong, and what it only mentions.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { compare, recordOf, recordText } from './bundles.mjs';

const page = (text, source) => [{ texts: { 'page.txt': text }, sources: { 'page.jsx': source } }];
const asBuilt = page('built', 'as it was');
const records = asBuilt.map(recordOf);
const outcome = (built, kept) => compare(built, { 'page.txt': kept }, records);

test('a page that is what its files give is in order, and so is one with older shared parts', () => {
  assert.deepEqual(outcome(asBuilt, 'built'), { wrong: [], older: [] });
  // Only the full portal's stylesheet changed: nothing in this folder did.
  assert.deepEqual(outcome(page('built with new styles', 'as it was'), 'built'), {
    wrong: [],
    older: ['page.txt'],
  });
});

test('a change that was not built, a file edited by hand and a page without a record are wrong', () => {
  const late = ['page.txt was built before a change in page.jsx.'];
  assert.deepEqual(outcome(page('built anew', 'changed'), 'built').wrong, late);
  // Only a comment changed. Left as it is, it would stop whoever changes a shared part next.
  assert.deepEqual(outcome(page('built', 'with a comment'), 'built').wrong, late);
  assert.deepEqual(outcome(asBuilt, 'edited').wrong, ['page.txt is not as it was built.']);
  assert.deepEqual(compare(asBuilt, { 'page.txt': 'other' }, []).wrong, [
    'page.txt is not as it was built.',
  ]);
});

test('after a merge the page of one side is not enough, when both sides changed and built it', () => {
  const built = (text, first, last) => [
    {
      texts: { 'page.txt': text },
      sources: { 'a.jsx': first, 'b.mjs': '', 'c.mjs': '', 'd.jsx': last },
    },
  ];
  const folder = mkdtempSync(join(tmpdir(), 'pb-bundles-'));
  try {
    // Git joins what it can, and where the two sides meet a person takes the first.
    const sides = {
      ours: built('ours', 'new', 'old'),
      base: built('base', 'old', 'old'),
      theirs: built('theirs', 'old', 'new'),
    };
    const files = Object.entries(sides).map(([side, pages]) => {
      writeFileSync(join(folder, side), recordText(pages));
      return join(folder, side);
    });
    const { stdout } = spawnSync('git', ['merge-file', '-p', '--ours', ...files], {
      encoding: 'utf8',
    });
    const { wrong } = compare(
      built('both', 'new', 'new'),
      { 'page.txt': 'ours' },
      JSON.parse(stdout),
    );
    assert.deepEqual(wrong, ['page.txt was built before a change in d.jsx.']);
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
});

test('the words of these pages are as large as those of the full portal', () => {
  const styles = readFileSync(new URL('pe-app-styles.txt', import.meta.url), 'utf8');
  assert.ok(/--pb-text-md: ?0?\.9375rem/.test(styles), 'the words are still as small as drawn');
  assert.deepEqual(styles.match(/font-size:\d+px/g) ?? [], []);
});

test('a page that checks what it is given never tries to make a program of a text', () => {
  // Its policy forbids that, and zod tries it once unless it was told before anything else ran.
  const entry = readFileSync(new URL('portal/app.jsx', import.meta.url), 'utf8');
  assert.equal(/^import .*$/m.exec(entry)?.[0], "import '../../../apps/web/src/app/no-eval.ts';");
});

test('after a refusal the field stands in a small phone, where the picture stood', () => {
  const styles = readFileSync(new URL('team/styles.txt', import.meta.url), 'utf8');
  assert.match(
    styles,
    /@media \(max-width: 899px\) and \(max-height: 760px\) \{\s*\.gate\.sheet:has\(\[role='alert'\]\) > figure \{\s*display: none;/,
  );
});
