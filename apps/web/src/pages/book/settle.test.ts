import { describe, expect, it } from 'vitest';
import type { BookChoices, BookFinding, BookReading, BookRow } from '@pb/contracts';
import { bookReading } from '@pb/contracts';
import { askedBy, ownProblems, withMisreadColumns } from './book.js';
import type { NameItem } from './book.js';
import {
  sayColumn,
  sayExcept,
  sayFact,
  sayName,
  sayScale,
  saySheetKind,
  saySheetUsed,
} from './choices.js';
import {
  givenBy,
  groupsOf,
  isPair,
  oneOfEach,
  otherOf,
  openAnyway,
  problemReasons,
  questionsNow,
  reasonTitle,
  rowsAbout,
  rowsWithProblems,
  saidPair,
  sayPair,
  thingsToSettle,
  waitForNames,
} from './settle.js';
import type { ProblemReason } from './settle.js';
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
const now = (choices: BookChoices, reading = read(choices), readWith = choices): string[] =>
  questionsNow(asked, choices, reading, readWith).map(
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
    const before = now(choices, first, {});
    expect(before[0]).toBe('need|Commitments|asOf, settled');
    expect(now(choices)).toEqual(before);
    expect(now(choices)).toHaveLength(5);
  });

  it('asks again at once when an answer is taken back, before the file is read without it', () => {
    const choices = sayFact({}, sheet('Commitments'), 'asOf', '2026-09-30');
    // The person clears the field to type another day: the field stays under their hands.
    const cleared = sayFact(choices, sheet('Commitments'), 'asOf', null);
    expect(now(cleared, read(choices), choices)).toEqual(now({}, first));
    expect(now(cleared)).toEqual(now({}, first));
  });

  it('asks again when the answer did not settle it', () => {
    const choices = sayFact({}, sheet('Commitments'), 'currency', 'USD');
    // The reading holds the answer and still asks.
    expect(now(choices, first)[1]).toBe('need|Commitments|currency');
  });

  it('knows what the other rows give for a fact that some lack, when that is one thing', () => {
    const asOf = (...given: string[]) => {
      const rows = first.rows
        .filter((row) => row.sheet === 'Commitments')
        .map((row, at) => ({ ...row, values: { ...row.values, asOf: given[at] ?? null } }));
      return askedBy({ ...first, rows }).find((item) => item.key === 'need|Commitments|asOf');
    };
    expect(asOf('2026-09-30', '2026-09-30')).toHaveProperty('same', '2026-09-30');
    expect(asOf('2026-09-30', '2026-06-30')).not.toHaveProperty('same');
    expect(asOf()).not.toHaveProperty('same');
  });

  it('takes a column as the answer to what a sheet lacks', () => {
    const choices = sayColumn({}, sheet('Commitments'), 'J', 'asOf');
    expect(now(choices, first, {})[0]).toBe('need|Commitments|asOf, settled');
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

describe('a column that was read as what it is not', () => {
  // Dates taken for money: the reading refuses every cell, and nothing in the file is wrong.
  const choices: BookChoices = {
    sheets: [{ sheet: 'Holdings', use: true, columns: { G: 'paidIn' } }],
  };
  const raw = bookReading.parse(
    book.answer('POST', '/api/v1/book/readings', {
      fileName: STAND_IN_FILES.holdings,
      contentBase64: 'AAAA',
      choices,
    })?.body,
  );

  it('is asked about once, and its rows wait for that', () => {
    expect(rowsWithProblems(raw)).toBe(42);
    const reading = withMisreadColumns(raw);
    expect(askedBy(reading)[0]).toEqual({
      is: 'need',
      key: 'column|Holdings|G',
      sheet: 'Holdings',
      field: 'paidIn',
      label: 'Paid in to date',
      column: 'G',
      reason:
        'Column G, "Invested on", is read as paid in to date, and 42 of its cells do not fit: "2020-01-15" is not a number.',
    });
    expect(rowsWithProblems(reading)).toBe(0);
  });

  it('is settled by what the column holds, once the reading agrees', () => {
    const reading = withMisreadColumns(raw);
    const asks = askedBy(reading);
    const answered = (readWith: BookChoices): boolean | undefined =>
      questionsNow(asks, choices, reading, readWith)[0]?.answered;
    expect(answered({})).toBe(true);
    expect(answered(choices)).toBe(false);
  });

  it('is not asked about when most of its cells fit, or when one does not', () => {
    const [bad, other] = raw.rows;
    if (bad === undefined || other === undefined) throw new Error('the file has rows');
    const good = { ...bad, values: { ...bad.values, paidIn: '5000000.00' }, findings: [] };
    expect(withMisreadColumns({ ...raw, rows: [bad] }).sheets).toEqual(raw.sheets);
    expect(withMisreadColumns({ ...raw, rows: [bad, other, good, good] }).sheets).toEqual(
      raw.sheets,
    );
  });

  it('is not asked about when its cells only wait for how the file is written', () => {
    // "0.05" is that many percent or that share of one: the sheet is asked which, once.
    const rows = raw.rows.map((row) => ({
      ...row,
      findings: row.findings.map((said) => ({ ...said, code: 'asked' })),
    }));
    expect(withMisreadColumns({ ...raw, rows }).sheets).toEqual(raw.sheets);
  });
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
      questionsNow(questions, choices, reading, {}).find(({ item }) => item.key.endsWith('scale'))
        ?.answered;
    expect(state({})).toBe(false);
    expect(state(sayScale({}, sheet('Cash flows 2026'), '1000'))).toBe(true);
    expect(rowsWithProblems(reading)).toBe(1);
  });
});

describe('a word that no list has', () => {
  const wordsOf = (choices: BookChoices = {}): BookReading =>
    bookReading.parse(
      book.answer('POST', '/api/v1/book/readings', {
        fileName: STAND_IN_FILES.words,
        contentBase64: 'AAAA',
        choices,
      })?.body,
    );

  it('is asked about once for the whole file, and holds no row as wrong', () => {
    const reading = wordsOf();
    expect(askedBy(reading).map((item) => item.key)).toEqual([
      'need|Companies|sector:fintech',
      'need|Companies|sector:energy',
      'need|Payments|flow_type:wire',
    ]);
    // The two payments wait for what a wire is; correcting them in the file is not asked as well.
    expect(reading.counts.problem).toBe(2);
    expect(rowsWithProblems(reading)).toBe(0);
    expect(problemReasons(reading)).toEqual([]);
  });

  it('holds a row for the word when another sheet has the question', () => {
    const reading = wordsOf();
    const asks = reading.sheets.flatMap((one) => (one.name === 'Payments' ? one.needs : []));
    const elsewhere: BookReading = {
      ...reading,
      sheets: reading.sheets.map((one) =>
        one.name === 'Payments'
          ? { ...one, needs: [] }
          : { ...one, needs: [...one.needs, ...asks] },
      ),
    };
    expect(rowsWithProblems(elsewhere)).toBe(0);
  });

  it('does not stand for a cell that is empty', () => {
    const reading = wordsOf();
    const empty: BookFinding = {
      code: 'type_missing',
      severity: 'error',
      message: 'The type is missing.',
      field: 'flowType',
      cell: null,
    };
    const rows = reading.rows.map((row) =>
      row.sheet === 'Payments' && row.row === 2
        ? { ...row, effect: 'problem' as const, findings: [empty] }
        : row.sheet === 'Payments' && row.row === 3
          ? { ...row, findings: [...row.findings, { ...empty, cell: 'D3' }] }
          : row,
    );
    // Row 3 lacks its type because of the word; row 2 has none to ask about.
    expect(problemReasons({ ...reading, rows })).toEqual([
      expect.objectContaining({ rows: 1, words: 'The type is missing.' }),
    ]);
  });

  it('is settled by a value of the list, or by leaving it empty', () => {
    const choices = sayFact(
      sayFact(
        {},
        { name: 'Companies', use: true, columns: [] },
        'sector:fintech',
        'sector.software',
      ),
      { name: 'Companies', use: true, columns: [] },
      'sector:energy',
      'none',
    );
    const reading = wordsOf(choices);
    const sectors = reading.rows.flatMap((row) =>
      row.kind === 'company' ? [row.values.sector] : [],
    );
    expect(sectors).toEqual(['sector.software', 'sector.industrials', 'sector.software', null]);
    expect(
      questionsNow(askedBy(wordsOf()), choices, reading, choices).map(({ answered }) => answered),
    ).toEqual([true, true, false]);
  });
});

describe('two new names of one file that are close', () => {
  const item = asked.find((one) => one.key === 'name|fund|Example Lagoon Fund I');

  it('are asked about, in the words of the reading, and settled as two', () => {
    expect(item).toMatchObject({ is: 'name', candidates: [] });
    expect(item).toHaveProperty(
      'reason',
      '"Example Lagoon Fund I" is close to "Example Lagon Fund I" in row 8: they are opened as two fund records.',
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

describe('names that are written in two ways', () => {
  const near = (name: string, otherName: string, row: number): BookRow => {
    const [any] = first.rows;
    if (any === undefined) throw new Error('the file has rows');
    const message = `"${name}" is close to "${otherName}" in row 2: they are opened as two company records.`;
    return {
      ...any,
      kind: 'cash_flow',
      row,
      effect: 'new',
      values: { company: name },
      links: [],
      findings: [
        {
          code: 'near_in_file',
          severity: 'warning',
          message,
          field: 'company',
          cell: null,
          otherName,
        },
      ],
    };
  };
  const pairs = ['One', 'Two', 'Three', 'Four'].map((name, at) =>
    near(`Trial The ${name} Works`, `Trial ${name} Works`, 10 + at),
  );
  const reading: BookReading = { ...first, sheets: [], rows: pairs };
  const items = askedBy(reading);

  it('name the other one, and can be said to be it', () => {
    const [item] = items;
    if (item?.is !== 'name') throw new Error('a name is asked about');
    expect(item).toMatchObject({ candidates: [], otherName: 'Trial One Works' });
    const same = sayPair({}, item, true);
    expect(same.names).toEqual([
      { party: 'company', name: 'Trial The One Works', recordId: null, sameAs: 'Trial One Works' },
    ]);
    expect(saidPair(same, item)).toBe('same');
    const two = sayPair(same, item, false);
    expect(two.names).toEqual([{ party: 'company', name: 'Trial The One Works', recordId: null }]);
    expect(saidPair(two, item)).toBe('two');
    expect(saidPair({}, item)).toBeNull();
  });

  it('are asked together once they are many, and count as one thing', () => {
    const questions = questionsNow(items, {}, reading, {});
    const [together, ...others] = groupsOf(questions);
    expect(others).toEqual([]);
    expect(together).toMatchObject({ pairs: questions });
    expect(thingsToSettle(reading, {})).toBe(1);
    // A few stand one by one.
    expect(groupsOf(questions.slice(0, 3))).toEqual(questions.slice(0, 3));
    expect(thingsToSettle({ ...reading, rows: pairs.slice(0, 3) }, {})).toBe(3);
  });

  it('hold the rows that no investment is known for only because of them', () => {
    const lost = (name: string, row: number, more: BookRow['findings'] = []): BookRow => ({
      ...near(name, '', row),
      effect: 'problem',
      links: [
        { party: 'company', name, state: 'new', recordId: null, recordName: null, candidates: [] },
      ],
      findings: [
        {
          code: 'no_investment',
          severity: 'error',
          message: `${name} is not on record as an investment of Trial Fund.`,
          field: 'company',
          cell: null,
        },
        ...more,
      ],
    });
    const rows = [...pairs, lost('Trial The One Works', 40), lost('Trial The Two Works', 41)];
    // Nobody has said yet whether the names are one, so the question about them is the only one.
    expect(problemReasons({ ...reading, rows })).toEqual([]);
    expect(waitForNames({ ...reading, rows })).toHaveLength(2);
    expect(thingsToSettle({ ...reading, rows }, {})).toBe(1);
    // Another company has no such name, and what else is wrong with a row is still said.
    const other = lost('Trial Reef Works', 42);
    const wrong = lost('Trial The One Works', 43, [
      { code: 'missing', severity: 'error', message: 'No amount.', field: 'amount', cell: null },
    ]);
    expect(problemReasons({ ...reading, rows: [...rows, other, wrong] })).toMatchObject([
      { code: 'no_investment', rows: 1, about: [other] },
      { code: 'missing', rows: 1, about: [wrong] },
    ]);
    // Once the names are said to be two, there is no such investment.
    const said = rows.slice(pairs.length);
    expect(problemReasons({ ...reading, rows: said })).toMatchObject([
      { code: 'no_investment', rows: 2 },
    ]);
  });

  it('count as one question that holds nothing back', () => {
    expect(openAnyway(reading, {})).toBe(1);
    expect(openAnyway({ ...reading, rows: pairs.slice(0, 2) }, {})).toBe(2);
  });

  it('are the one on record when there is one', () => {
    const item: NameItem = {
      is: 'name',
      key: 'name|vehicle|Trial Primry Program',
      party: 'vehicle',
      name: 'Trial Primry Program',
      candidates: [{ id: '7d8f0c1e-0000-4000-8000-000000000001', name: 'Trial Primary Program' }],
    };
    expect(otherOf(item)).toBe('Trial Primary Program');
    expect(sayPair({}, item, true).names).toEqual([
      { party: 'vehicle', name: item.name, recordId: '7d8f0c1e-0000-4000-8000-000000000001' },
    ]);
    expect(isPair({ ...item, candidates: [...item.candidates, ...item.candidates] })).toBe(false);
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
    const of = (readWith: BookChoices) =>
      questionsNow(asked, choices, refused, readWith).find((one) => one.item.key.endsWith(name));
    expect(of(choices)).toMatchObject({ answered: false, notTaken: kept });
    // Until it is read again the answer counts, and nothing is said against it.
    expect(of({})).toEqual({ item: expect.anything(), answered: true });
  });
});

describe('what a file asks about its totals', () => {
  const readOnce = (choices: BookChoices = {}): BookReading =>
    bookReading.parse(
      book.answer('POST', '/api/v1/book/readings', {
        fileName: STAND_IN_FILES.once,
        contentBase64: 'AAAA',
        choices,
      })?.body,
    );
  const [holdings] = readOnce().sheets;
  if (holdings === undefined) throw new Error('the file has a sheet');
  const ALL = [4, 5, 6, 7, 8, 9, 10];
  const numbers = (rows: readonly { row: number }[]): number[] => rows.map(({ row }) => row);
  const about = (question: 'noneReceived' | 'paidOnce', rows: number[], choices: BookChoices) =>
    numbers(rowsAbout(question, { sheet: 'Holdings', rows }, readOnce(choices).rows));

  it('is about the rows it names, and holds none of them', () => {
    const reading = readOnce();
    expect(askedBy(reading)).toMatchObject([
      { key: 'need|Holdings|noneReceived', field: 'noneReceived', rows: ALL },
    ]);
    expect(reading.rows.every((row) => ownProblems(row, reading.sheets).length === 0)).toBe(true);
    expect(about('noneReceived', ALL, {})).toEqual(ALL);
    expect(givenBy('noneReceived', 'Holdings', reading.rows)).toEqual([]);
  });

  it('is about what the answer reached as well, once another answer brought more rows to it', () => {
    const none = sayFact({}, holdings, 'noneReceived', 'yes');
    const some = sayExcept(none, holdings, 'noneReceived', 6, true);
    const once = sayFact(some, holdings, 'paidOnce', 'yes');
    // Asked while row 6 was apart: it is not among the rows the question named.
    const named = ALL.filter((row) => row !== 6);
    expect(about('paidOnce', named, once)).toEqual(named);
    const back = sayExcept(once, holdings, 'noneReceived', 6, false);
    expect(about('paidOnce', named, back)).toEqual(ALL);
    expect(numbers(givenBy('paidOnce', 'Holdings', readOnce(back).rows))).toEqual(ALL);
    // One taken out of the answer is still one of those it is about.
    const apart = sayExcept(back, holdings, 'paidOnce', 6, true);
    expect(about('paidOnce', named, apart)).toEqual(ALL);
    expect(numbers(givenBy('paidOnce', 'Holdings', readOnce(apart).rows))).toEqual(named);
    expect(givenBy('paidOnce', 'Another sheet', readOnce(apart).rows)).toEqual([]);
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
    expect(problemReasons(flows)).toMatchObject([
      { rows: 1, words: '"2026-13-02" is not a date.', help: 'file' },
      { rows: 1, words: '"see note" is not a number.', help: 'file' },
    ]);
    // The same thing on many rows is one reason, in the words of the first.
    const [bad] = flows.rows.filter((row) => row.effect === 'problem');
    if (bad === undefined) throw new Error('a row of the file cannot be read');
    const many = { ...flows, rows: [bad, { ...bad, row: 300 }, { ...bad, row: 301 }] };
    expect(problemReasons(many)).toMatchObject([
      { rows: 3, words: '"2026-13-02" is not a date.', help: 'file', about: many.rows },
    ]);
  });

  it('keeps the first or the last of figures that are given twice', () => {
    const [any] = first.rows;
    if (any === undefined) throw new Error('the file has rows');
    const twice = (row: number, other: number, kind: BookRow['kind'] = 'mark'): BookRow => ({
      ...any,
      kind,
      sheet: 'Values',
      row,
      effect: 'problem',
      links: [],
      findings: [
        {
          code: 'rows_disagree',
          severity: 'error',
          message: `Row ${other} gives another value.`,
          field: 'value',
          cell: null,
          otherRow: { sheet: 'Values', row: other },
        },
      ],
    });
    const of = (...rows: BookRow[]) => {
      const [reason] = problemReasons({ ...first, sheets: [], rows });
      if (reason === undefined) throw new Error('they are held back');
      return { title: reasonTitle(reason), kept: oneOfEach(reason) };
    };
    const at = (...rows: number[]) => rows.map((row) => ({ sheet: 'Values', row }));
    // Rows 9 and 12 say something else than row 5, and row 20 than row 14.
    expect(of(twice(9, 5), twice(12, 5), twice(20, 14))).toEqual({
      title: '3 rows give another value than a row before them.',
      kept: { first: at(9, 12, 20), last: at(5, 9, 14) },
    });
    // A row of a holding says more than the one figure: none of it is thrown away for that.
    expect(of(twice(9, 5, 'holding')).kept).toBeNull();
  });

  it('is said in plain words for the ones that hold many rows', () => {
    const title = (code: string, field: string | null, rows = 2): string =>
      reasonTitle({ code, field, kind: 'cash_flow', rows });
    expect(title('no_investment', 'company')).toBe(
      '2 rows are about an investment that is not on record.',
    );
    expect(title('no_commitment', 'fund', 1)).toBe(
      '1 row is about a commitment that is not on record.',
    );
    expect(title('missing', 'date')).toBe('2 rows have no date.');
    expect(title('missing', null, 1)).toBe('1 row lacks a figure or a name.');
    expect(title('sign_differs', 'amount')).toBe(
      '2 rows have another sign than the rest of their sheet.',
    );
    expect(title('not_date', 'date')).toBe('2 rows cannot be added as they are.');
  });

  it('is not said of rows that a question above settles', () => {
    const [any] = first.rows;
    if (any === undefined) throw new Error('the file has rows');
    const row: BookRow = {
      ...any,
      kind: 'mark',
      sheet: 'Values',
      effect: 'problem',
      links: [],
      findings: [
        {
          code: 'no_investment',
          severity: 'error',
          message: 'It is not on record.',
          field: 'company',
          cell: null,
          askedAs: 'openHeld',
        },
      ],
    };
    const sheet = first.sheets[0];
    if (sheet === undefined) throw new Error('the file has a sheet');
    const need = { field: 'openHeld', label: 'Open them?', reason: 'They are in no list.' };
    // Asked under the first sheet that names one of them, for every sheet that does.
    const sheets = [
      { ...sheet, name: 'Cash flows', use: true, needs: [need] },
      { ...sheet, name: 'Values', use: true, needs: [] },
    ];
    expect(problemReasons({ ...first, sheets, rows: [row] })).toEqual([]);
    // Once it is answered with no, they are held back like any other.
    const without = sheets.map((one) => ({ ...one, needs: [] }));
    expect(problemReasons({ ...first, sheets: without, rows: [row] })).toHaveLength(1);
  });

  it('tells a record that is missing from a cell to correct', () => {
    const statement = bookReading.parse(
      book.answer('POST', '/api/v1/book/readings', {
        fileName: STAND_IN_FILES.doubtful,
        contentBase64: 'AAAA',
        choices: {
          sheets: [{ sheet: 'statement-to-check', use: true, fixed: { asPrinted: 'yes' } }],
        },
      })?.body,
    );
    expect(problemReasons(statement)).toMatchObject([
      { rows: 1, words: expect.stringMatching(/^No commitment to /), help: 'record' },
    ]);
    const [row] = statement.rows;
    if (row === undefined) throw new Error('the paper is a record');
    const held = (code: string, message: string, field: string | null): ProblemReason[] => {
      const why: BookFinding = { code, severity: 'error', message, field, cell: null };
      return problemReasons({ ...statement, rows: [{ ...row, findings: [why] }] });
    };
    // A kind that is not taken in is no mistake of the file: there is nothing to correct in it.
    const notYet = 'This kind of record is not taken in yet.';
    expect(held('kind', notYet, null)).toMatchObject([{ rows: 1, words: notYet, help: 'nothing' }]);
    // An amount in another currency than its investment is given again in the investment's own.
    const inPounds = 'Trial Alder Works is kept in EUR and this row says GBP.';
    expect(held('currency', inPounds, 'currency')).toMatchObject([
      { rows: 1, words: inPounds, help: 'file' },
    ]);
  });
});
