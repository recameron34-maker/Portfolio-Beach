import { describe, expect, it } from 'vitest';
import type { BookChoices, BookReading } from '@pb/contracts';
import { bookReading } from '@pb/contracts';
import { askedBy } from './book.js';
import { sayColumn, sayFact, sayName, saySheetKind, saySheetUsed } from './choices.js';
import { questionsNow, rowsWithProblems } from './settle.js';
import { standInBook, STAND_IN_FILES } from './test-api.js';

const book = standInBook();
const read = (choices: BookChoices = {}): BookReading =>
  bookReading.parse(
    book.answer('POST', '/api/v1/book/readings', {
      fileName: STAND_IN_FILES.tracker,
      contentBase64: 'AAAA',
      choices,
    })?.body,
  );
const first = read();
const asked = askedBy(first);
const sheet = (name: string) => {
  const found = first.sheets.find((one) => one.name === name);
  if (found === undefined) throw new Error(`the file has a sheet ${name}`);
  return found;
};
const now = (choices: BookChoices, reading = read(choices), settled = true): string[] =>
  questionsNow(asked, choices, reading, settled).map(
    ({ item, answered }) => `${item.key}${answered ? ', settled' : ''}`,
  );

describe('what a file still asks', () => {
  it('asks each thing once: a fact of a sheet, what a sheet is, a name', () => {
    expect(now({}, first)).toEqual([
      'need|Commitments|asOf',
      'need|Commitments|currency',
      'kind|People',
      'name|vehicle|Trial Primry Program 2021',
    ]);
  });

  it('keeps an answered question where it was, and counts the answer before it is read', () => {
    const choices = sayFact({}, sheet('Commitments'), 'asOf', '2026-09-30');
    const before = now(choices, first, false);
    expect(before[0]).toBe('need|Commitments|asOf, settled');
    expect(now(choices)).toEqual(before);
    expect(now(choices)).toHaveLength(4);
  });

  it('asks again when the answer did not settle it', () => {
    const choices = sayFact({}, sheet('Commitments'), 'currency', 'USD');
    // The reading holds the answer and still asks.
    expect(now(choices, first)[1]).toBe('need|Commitments|currency');
  });

  it('takes a column as the answer to what a sheet lacks', () => {
    const choices = sayColumn({}, sheet('Commitments'), 'J', 'asOf');
    expect(now(choices, first, false)[0]).toBe('need|Commitments|asOf, settled');
  });

  it('drops what a sheet needed once the sheet is left out', () => {
    const choices = saySheetUsed({}, sheet('Commitments'), false);
    expect(now(choices)).toEqual(['kind|People', 'name|vehicle|Trial Primry Program 2021']);
  });

  it('settles what a sheet is by its kind or by leaving it out', () => {
    const left = saySheetUsed({}, sheet('People'), false);
    expect(now(left)).toContain('kind|People, settled');
    const contacts = saySheetKind({}, sheet('People'), 'contact');
    expect(now(contacts)).toContain('kind|People, settled');
  });

  it('settles a name by the record it means or as a new one', () => {
    const link = first.rows.flatMap((row) => row.links).find((one) => one.state === 'near');
    if (link === undefined) throw new Error('a name is close to another');
    for (const id of [link.candidates[0]?.id ?? null, null]) {
      const choices = sayName({}, link.party, link.name, id);
      expect(now(choices)).toContain('name|vehicle|Trial Primry Program 2021, settled');
    }
  });

  it('counts rows with a problem of their own apart from those that wait for an answer', () => {
    expect(first.counts.problem).toBe(8);
    expect(rowsWithProblems(first)).toBe(1);
  });
});
