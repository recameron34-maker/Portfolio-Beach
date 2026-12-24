import { expect, it } from 'vitest';
import { takenBackWords } from './take-back.js';

it.each([
  ['A test file', ': "A test file".'],
  ['A test file.', ': "A test file."'],
  [null, '.'],
])('gives the reason a file was taken back for as it was written: %s', (reason, words) => {
  const takenBack = { at: '2026-12-21T15:00:00.000Z', by: 'Operations One', reason, isPart: false };
  expect(takenBackWords(takenBack, 'book')).toBe(
    `What this file wrote was taken back on Dec 21, 2026, as Operations One had asked${words} Nothing of it is in the book any more.`,
  );
});
