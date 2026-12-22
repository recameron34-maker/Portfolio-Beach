// What the check of the checked-in browser code calls wrong, and what it only mentions.
import test from 'node:test';
import assert from 'node:assert/strict';
import { compare, recordOf } from './bundles.mjs';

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
  // A comment changed, and the page came out the same.
  assert.deepEqual(outcome(page('built', 'with a comment'), 'built'), { wrong: [], older: [] });
});

test('a change that was not built, a file edited by hand and a page without a record are wrong', () => {
  assert.deepEqual(outcome(page('built anew', 'changed'), 'built').wrong, [
    'page.txt was built before a change in page.jsx.',
  ]);
  assert.deepEqual(outcome(asBuilt, 'edited').wrong, ['page.txt is not as it was built.']);
  assert.deepEqual(compare(asBuilt, { 'page.txt': 'other' }, []).wrong, [
    'page.txt is not as it was built.',
  ]);
});
