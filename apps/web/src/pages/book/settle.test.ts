import { describe, expect, it } from 'vitest';
import type { BookChoices, BookFinding, BookReading } from '@pb/contracts';
import { bookReading } from '@pb/contracts';
import { askedBy, ownProblems } from './book.js';
import { sayColumn, sayFact, sayName, sayScale, saySheetKind, saySheetUsed } from './choices.js';
import { problemReasons, questionsNow, rowsWithProblems } from './settle.js';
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
      'name|fund|Example Lagoon Fund I',
      'name|vehicle|Trial Primry Program 2021',
    ]);
  });

  it('keeps an answered question where it was, and counts the answer before it is read', () => {
    const choices = sayFact({}, sheet('Commitments'), 'asOf', '2026-09-30');
    const before = now(choices, first, false);
    expect(before[0]).toBe('need|Commitments|asOf, settled');
    expect(now(choices)).toEqual(before);
    expect(now(choices)).toHaveLength(5);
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
    // The name only that sheet holds goes with it.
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

/** The first reading with one sheet asking something about how it is written. */
const asking = (field: string, finding: Partial<BookFinding>): BookReading => ({
  ...first,
  sheets: first.sheets.map((one) =>
    one.name === 'Cash flows 2026'
      ? {
          ...one,
          needs: [{ field, label: 'How it is written', reason: 'It can be read two ways.' }],
        }
      : one,
  ),
  rows: first.rows.map((row) =>
    row.sheet === 'Cash flows 2026' && row.row === 3
      ? {
          ...row,
          effect: 'problem' as const,
          findings: [
            {
              code: 'asked',
              severity: 'error' as const,
              message: '"05/06/2026" could have the day or the month first.',
              field: 'date',
              cell: 'A3',
              ...finding,
            },
          ],
        }
      : row,
  ),
});

describe('what a file asks about how it is written', () => {
  it('is asked once over the rows, and no row counts as wrong for it', () => {
    const reading = asking('dateOrder', {});
    expect(askedBy(reading).map((item) => item.key)).toContain('need|Cash flows 2026|dateOrder');
    expect(rowsWithProblems(reading)).toBe(1);
  });

  it('takes the unit of the amounts as answered wherever it is said', () => {
    const reading = asking('scale', { code: 'unit_unsure', field: 'scale', cell: null });
    const questions = askedBy(reading);
    const state = (choices: BookChoices): boolean | undefined =>
      questionsNow(questions, choices, reading, false).find(({ item }) =>
        item.key.endsWith('scale'),
      )?.answered;
    expect(state({})).toBe(false);
    expect(state(sayScale({}, sheet('Cash flows 2026'), '1000'))).toBe(true);
    expect(rowsWithProblems(reading)).toBe(1);
  });
});

describe('two new names of one file that are close', () => {
  const item = asked.find((one) => one.key === 'name|fund|Example Lagoon Fund I');

  it('are asked about, in the words of the reading, and settled as two', () => {
    expect(item).toMatchObject({ is: 'name', candidates: [] });
    expect(item).toHaveProperty(
      'reason',
      '"Example Lagoon Fund I" is close to "Example Lagon Fund I" in row 8. They are opened as two fund records. If they are one, write the same name in both rows.',
    );
    expect(now(sayName({}, 'fund', 'Example Lagoon Fund I', null))).toContain(
      'name|fund|Example Lagoon Fund I, settled',
    );
  });

  it('do not hold their rows', () => {
    const row = first.rows.find((one) => one.values.fund === 'Example Lagoon Fund I');
    if (row === undefined) throw new Error('the file names it');
    expect(ownProblems(row, first.sheets)).toEqual([]);
  });
});

describe('an answer the reading does not take', () => {
  it('is asked again, with why in the words of the reading', () => {
    const name = 'Trial Primry Program 2021';
    const link = first.rows.flatMap((row) => row.links).find((one) => one.name === name);
    const choices = sayName({}, 'vehicle', name, link?.candidates[0]?.id ?? null);
    const kept = `"${name}" is never read as Trial Primary Program 2021 (two programs). Say it is a new vehicle.`;
    const refused: BookReading = {
      ...first,
      rows: first.rows.map((row) => ({
        ...row,
        findings: row.findings.map((finding) =>
          finding.code === 'near_name' ? { ...finding, message: kept } : finding,
        ),
      })),
    };
    const of = (settled: boolean) =>
      questionsNow(asked, choices, refused, settled).find((one) => one.item.key.endsWith(name));
    expect(of(true)).toMatchObject({ answered: false, notTaken: kept });
    // Until it is read again the answer counts, and nothing is said against it.
    expect(of(false)).toEqual({ item: expect.anything(), answered: true });
  });
});

describe('why rows cannot be added', () => {
  it('says each reason once, with how many rows it holds', () => {
    const flows = bookReading.parse(
      book.answer('POST', '/api/v1/book/readings', {
        fileName: STAND_IN_FILES.flows,
        contentBase64: 'AAAA',
      })?.body,
    );
    expect(problemReasons(flows)).toEqual([
      { rows: 1, words: '"2026-13-02" is not a date.' },
      { rows: 1, words: '"see note" is not a number.' },
    ]);
    // The same thing on many rows is one reason, in the words of the first.
    const [bad] = flows.rows.filter((row) => row.effect === 'problem');
    if (bad === undefined) throw new Error('a row of the file cannot be read');
    const many = { ...flows, rows: [bad, { ...bad, row: 300 }, { ...bad, row: 301 }] };
    expect(problemReasons(many)).toEqual([{ rows: 3, words: '"2026-13-02" is not a date.' }]);
  });
});
