import { describe, expect, it } from 'vitest';
import { BOOK_KINDS, ROUTES } from '@pb/contracts';
import type { BookFinding, BookReading, BookRow, BookSheet } from '@pb/contracts';
import { bookField } from '@pb/validation';
import { MISSING } from '../../lib/format.js';
import {
  addable,
  approveBody,
  amountText,
  askedBy,
  BOOK_ROLES,
  canUse,
  mayEnterKind,
  cellOf,
  changesLocked,
  columnFindings,
  columnPlace,
  changeText,
  currencyOf,
  countOf,
  countsWords,
  fileWord,
  findingsInOrder,
  fixedFrom,
  hasOwnProblem,
  lockedSubject,
  matchesText,
  neededWords,
  notInBook,
  oneOfWords,
  openedByParty,
  pageOfFigures,
  placeOnPaper,
  readingSentence,
  readyRows,
  rowsNamed,
  sentence,
  sheetFindings,
  standingOfFile,
  leftWords,
  takenWords,
  TOLD_BY,
  toldColumns,
  totalsApart,
  turnedDownBy,
  valueText,
  wasWords,
  whatItIs,
  whyForApprover,
} from './book.js';
import { thingsToSettle } from './settle.js';

const sheet = (change: Partial<BookSheet> = {}): BookSheet => ({
  name: 'Holdings',
  use: true,
  kind: 'holding',
  confidence: 'sure',
  headerRow: 4,
  scale: '1',
  columns: [
    { letter: 'B', heading: 'Company', field: 'company', scale: '1', samples: [] },
    { letter: 'F', heading: 'Cost', field: 'cost', scale: '1', samples: [] },
  ],
  fixed: [{ field: 'asOf', value: '2026-09-30', from: 'the title in A2' }],
  needs: [],
  skipped: [],
  totals: [],
  findings: [],
  rowCount: 1,
  ...change,
});

const row = (change: Partial<BookRow> = {}): BookRow => ({
  id: null,
  sheet: 'Holdings',
  row: 5,
  kind: 'holding',
  title: 'Trial Cedar Holdings in Sample Beach Co-Invest I',
  values: {
    company: 'Trial Cedar Holdings',
    vehicle: 'Sample Beach Co-Invest I',
    asOf: '2026-09-30',
    cost: '12500000.00',
    value: '14100000.50',
    currency: 'USD',
  },
  links: [],
  effect: 'new',
  changes: [],
  findings: [],
  status: 'new',
  ...change,
});

const error = (field: string | null, code = 'not_an_amount', cell: string | null = 'F5') => ({
  code,
  severity: 'error' as const,
  message: 'This is not an amount.',
  field,
  cell,
});

const near = (name: string, party: 'fund' | 'sponsor' = 'fund') => ({
  party,
  name,
  state: 'near' as const,
  recordId: null,
  recordName: null,
  candidates: [{ id: '00000000-0000-4000-8000-000000000001', name: 'Example Growth Partners III' }],
});

describe('the place of a column', () => {
  it('is its letter, and the cell of a label on a page of labels', () => {
    expect(columnPlace('B')).toBe('column B');
    expect(columnPlace('XFD')).toBe('column XFD');
    expect(columnPlace('A7')).toBe('cell A7');
  });
});

describe('who may do what', () => {
  it("is the contract's own list wherever the route is in its table", () => {
    const paths = {
      read: ['POST', '/api/v1/book/readings'],
      take: ['POST', '/api/v1/book/files'],
      decide: ['POST', '/api/v1/book/files/{id}/commands'],
      enter: ['POST', '/api/v1/book/entries'],
      records: ['GET', '/api/v1/book/records/{kind}'],
    } as const;
    for (const [what, [method, path]] of Object.entries(paths)) {
      const route = ROUTES.find((r) => r.method === method && r.path === path);
      const mine = BOOK_ROLES[what as keyof typeof paths];
      expect(mine.length, what).toBeGreaterThan(0);
      // The list the pages were built to is the one the API was: a difference shows here.
      if (route !== undefined) expect([...mine].sort(), what).toEqual([...route.roles].sort());
    }
  });

  it('lets operations take a file in, the deal team read one, and an approver change a locked value', () => {
    expect(canUse(['operations'], 'take')).toBe(true);
    expect(canUse(['deal_team'], 'read')).toBe(true);
    expect(canUse(['deal_team'], 'take')).toBe(false);
    expect(canUse(['approver'], 'unlock')).toBe(true);
    expect(canUse(['operations'], 'unlock')).toBe(false);
    expect(canUse(['viewer'], 'records')).toBe(false);
  });

  it('offers the form of a base case to the deal team, and any other to whoever enters records', () => {
    for (const kind of ['base_case', 'base_case_year'] as const) {
      expect(mayEnterKind(['operations', 'deal_team'], kind)).toBe(true);
      expect(mayEnterKind(['operations'], kind)).toBe(false);
      expect(mayEnterKind(['approver'], kind)).toBe(false);
    }
    expect(mayEnterKind(['operations'], 'commitment_plan')).toBe(true);
    expect(mayEnterKind(['auditor'], 'holding')).toBe(false);
  });
});

describe('the sentence over a file', () => {
  it('says what the file is, its rows and what they would do', () => {
    const rows = Array.from({ length: 42 }, () => row());
    expect(
      readingSentence({
        fileName: 'schedule.xlsx',
        sheets: [sheet({ rowCount: 42 })],
        rows,
        counts: { new: 38, changed: 3, unchanged: 0, problem: 1 },
        findings: [],
      }),
    ).toBe('Holdings schedule, 42 rows: 38 new, 3 changed, 1 to settle.');
  });

  it('counts the payments an answer made apart from the rows of the file', () => {
    const made = row({
      kind: 'cash_flow',
      findings: [
        { code: 'from_answer', severity: 'note', message: 'From it.', field: null, cell: null },
      ],
    });
    const said = (rows: BookRow[]): string =>
      readingSentence({
        fileName: 'schedule.xlsx',
        sheets: [sheet({ rowCount: 3 })],
        rows,
        counts: { new: rows.length, changed: 0, unchanged: 0, problem: 0 },
        findings: [],
      });
    expect(said([row(), row(), row(), made])).toBe(
      'Holdings schedule, 3 rows and 1 payment from an answer: 4 new.',
    );
    // A holding with a figure from an answer is a row of the file all the same.
    expect(said([row({ findings: made.findings })])).toBe('Holdings schedule, 1 row: 1 new.');
  });

  it('says so when everything is on record already, and when nothing could be read', () => {
    expect(
      readingSentence({
        fileName: 'schedule.xlsx',
        sheets: [sheet()],
        rows: [row({ effect: 'unchanged' })],
        counts: { new: 0, changed: 0, unchanged: 1, problem: 0 },
        findings: [],
      }),
    ).toBe('Holdings schedule, 1 row: it is on record already.');
    expect(readingSentence(nothing())).toBe('No row of this file could be read as a record.');
  });

  /** A reading without a row, and what it says of that. */
  const nothing = (code?: string, message = ''): Parameters<typeof readingSentence>[0] => ({
    fileName: 'schedule.xlsx',
    sheets: [],
    rows: [],
    counts: { new: 0, changed: 0, unchanged: 0, problem: 0 },
    findings:
      code === undefined ? [] : [{ code, severity: 'error', message, field: null, cell: null }],
  });

  it('gives the reason of the reading when a file gave no row', () => {
    const many = 'The file has 12000 rows to take in, and one file can have 10000.';
    const unknown = [sheet({ use: false, kind: null, confidence: 'unsure', rowCount: 0 })];
    expect(readingSentence(nothing('no_rows', 'No row was read.'))).toBe('No row was read.');
    expect(readingSentence(nothing('too_many_rows', many))).toBe(many);
    // A sheet that waits for its answer may give rows yet; one file with too many of them does not.
    expect(readingSentence({ ...nothing('no_rows', 'No row was read.'), sheets: unknown })).toBe(
      'Say what its rows are, and they are read.',
    );
    expect(readingSentence({ ...nothing('too_many_rows', many), sheets: unknown })).toBe(many);
    // Rows that are read and are not for this reader are no fault of the file.
    const kept = '1 row of this file is not shown to you. Someone who may see it reviews it.';
    const walled = nothing('rows_not_shown', kept);
    const note = walled.findings.map((finding) => ({ ...finding, severity: 'note' as const }));
    expect(readingSentence({ ...walled, findings: note })).toBe(kept);
  });

  it('says what a PDF is as a document, and names its rows only where it has several', () => {
    const paper = (kind: BookSheet['kind'], rowCount = 1) =>
      sheet({ name: 'A paper', kind, headerRow: null, rowCount });
    const said = (sheets: BookSheet[], effect: BookRow['effect'] = 'new'): string => {
      const rows = sheets.flatMap(({ rowCount }) =>
        Array.from({ length: rowCount }, () => row({ effect })),
      );
      const counts = { new: 0, changed: 0, unchanged: 0, problem: 0, [effect]: rows.length };
      return readingSentence({ fileName: 'Statement.PDF', sheets, rows, counts, findings: [] });
    };
    expect(said([paper('statement')])).toBe('Capital account statement: 1 new.');
    expect(said([paper('notice')], 'problem')).toBe(
      'Capital call or distribution notice: 1 to settle.',
    );
    expect(said([paper('quarter')], 'unchanged')).toBe(
      'Quarterly report of a company: it is on record already.',
    );
    expect(said([paper('fund_holding', 4)])).toBe('Quarterly report of a fund, 4 rows: 4 new.');
    expect(said([paper('statement'), paper('statement')])).toBe(
      '2 capital account statements: 2 new.',
    );
    expect(said([paper('statement'), paper('notice')])).toBe(
      '1 capital account statement and 1 capital call or distribution notice: 2 new.',
    );
    // Not told what it is, it says what the reader says of it, which is what to do.
    const why = 'Nothing on this paper says what it is. Choose what it is.';
    const unknown = sheet({
      use: false,
      kind: null,
      confidence: 'unsure',
      headerRow: null,
      rowCount: 0,
      findings: [
        { code: 'not_recognized', severity: 'warning', message: why, field: null, cell: null },
      ],
    });
    expect(
      readingSentence({
        ...nothing('no_rows', 'No row was read.'),
        fileName: 'a.pdf',
        sheets: [unknown],
      }),
    ).toBe(why);
  });

  it('names every kind of a workbook of several, up to three', () => {
    const of = (kind: BookSheet['kind']) => sheet({ kind, name: String(kind) });
    expect(whatItIs([of('commitment'), of('cash_flow')])).toBe('Fund commitments and cash flows');
    expect(whatItIs([of('commitment'), of('cash_flow'), of('mark')])).toBe(
      'Fund commitments, cash flows and values',
    );
    expect(whatItIs([of('commitment'), of('cash_flow'), of('mark'), of('notice')])).toBe(
      'Fund commitments, cash flows and 2 more kinds',
    );
    // A sheet left out, or with nothing on it, is not what the file is.
    expect(whatItIs([sheet({ use: false }), of('contact'), sheet({ rowCount: 0 })])).toBe(
      'Contact list',
    );
  });

  it('has a word for a file of every kind and a count for every record', () => {
    for (const kind of BOOK_KINDS) {
      expect(fileWord(kind), kind).toMatch(/^[A-Z]/);
      expect(countOf(kind, 1), kind).toMatch(/^1 [a-z]/);
    }
    expect(countOf('company', 2)).toBe('2 companies');
    expect(countOf('statement', 1)).toBe('1 capital account statement');
    // The sheet is one plan, and each of its rows is a year of it.
    expect(countOf('commitment_plan', 1)).toBe('1 planned year');
    expect(countOf('commitment_plan', 12)).toBe('12 planned years');
  });

  it('never counts a zero', () => {
    expect(countsWords({ new: 2, changed: 0, unchanged: 3, problem: 0 })).toBe(
      '2 new, 3 already on record',
    );
  });
});

describe('values as a person reads them', () => {
  it('writes an amount in full in its own currency, with cents only where it has some', () => {
    expect(amountText('12500000.00', 'USD')).toBe('$12,500,000');
    expect(amountText('12500000.50', 'USD')).toBe('$12,500,000.50');
    expect(amountText('-1250000', 'EUR')).toBe('-EUR 1,250,000');
    // No currency is known, so none is claimed.
    expect(amountText('1250000', null)).toBe('1,250,000');
    expect(amountText('about 5m', 'USD')).toBe('about 5m');
  });

  it('keeps every digit of a share and of a multiple', () => {
    expect(valueText({ type: 'percent' }, '0.125', null)).toBe('12.5%');
    expect(valueText({ type: 'percent' }, '0.12', null)).toBe('12.0%');
    expect(valueText({ type: 'percent' }, '0.33333333', null)).toBe('33.333333%');
    expect(valueText({ type: 'multiple' }, '1.8', null)).toBe('1.80x');
    expect(valueText({ type: 'multiple' }, '1.8473', null)).toBe('1.8473x');
  });

  it('writes dates in words and shows a gap as the placeholder, never as a zero', () => {
    expect(valueText({ type: 'date' }, '2026-09-30', null)).toBe('Sep 30, 2026');
    expect(valueText({ type: 'date' }, '31/13/2026', null)).toBe('31/13/2026');
    expect(valueText({ type: 'amount' }, null, 'USD')).toBe('-');
    expect(valueText({ type: 'amount' }, undefined, 'USD')).toBe('-');
    expect(valueText({ type: 'amount' }, '0', 'USD')).toBe('$0');
  });

  it('writes two amounts that are compared to the same places', () => {
    const change = { label: 'Cost', field: 'cost', before: '12500000.00', after: '12500000.25' };
    expect(changeText(change, row())).toEqual({
      before: '$12,500,000.00',
      after: '$12,500,000.25',
    });
    expect(changeText({ ...change, after: '13000000' }, row())).toEqual({
      before: '$12,500,000',
      after: '$13,000,000',
    });
    expect(changeText({ ...change, before: null }, row())).toEqual({
      before: '-',
      after: '$12,500,000.25',
    });
  });

  it('gives a column to each fact a row is told by, where a row states it', () => {
    const { values } = row();
    const stated = toldColumns('holding', (key) => values[key] !== undefined);
    expect(stated.map((field) => field.label)).toEqual(['As of', 'Cost', 'Value']);
  });

  it('tells no row by a fact its kind does not have, whose column would be left out unseen', () => {
    for (const kind of BOOK_KINDS)
      expect(
        TOLD_BY[kind].filter((key) => bookField(kind, key) === undefined),
        kind,
      ).toEqual([]);
  });

  it('finds the cell of a value by its column and its row', () => {
    expect(cellOf(sheet(), row(), 'cost')).toBe('F5');
    // Given once for the whole sheet: it has no cell of its own.
    expect(cellOf(sheet(), row(), 'asOf')).toBeNull();
    expect(cellOf(undefined, row(), 'cost')).toBeNull();
    // A row says where a value stands that is not in its own line.
    const at = (cell: string): BookRow['cells'] => ({
      vehicle: { column: null, page: null, cell, words: null },
    });
    expect(cellOf(sheet(), row({ cells: at('A2') }), 'vehicle')).toBe('A2');
    expect(cellOf(sheet(), row({ cells: at('A2') }), 'cost')).toBe('F5');
  });

  it('finds the page of a figure and the words it was read from', () => {
    const paper = sheet({
      columns: [
        { letter: 'A', heading: 'Fees', field: 'fees', scale: '1', samples: ['Fees 10'], page: 2 },
        { letter: 'B', heading: 'Costs', field: 'fees', scale: '1', samples: ['Costs 5'], page: 3 },
      ],
    });
    const own = { fees: { column: 'Fees', page: 4, cell: null, words: 'Fees (10)' } };
    expect(placeOnPaper(paper, row({ cells: own }), 'fees')).toEqual({
      page: 4,
      words: 'Fees (10)',
    });
    // A file taken in before each figure kept its own place has that of the reading.
    expect(placeOnPaper(paper, row(), 'fees')).toEqual({ page: 2, words: 'Fees 10; Costs 5' });
    // Behind a wall the reading says no words: what the figure is called there still finds it.
    const walled = { fees: { column: 'Fees', page: 4, cell: null, words: null } };
    expect(placeOnPaper(undefined, row({ cells: walled }), 'fees')).toEqual({
      page: 4,
      words: 'Fees',
    });
    expect(placeOnPaper(paper, row(), 'value')).toEqual({ page: null, words: null });
  });

  it('turns to the page that holds most of the figures of a row', () => {
    const on = (page: number | null) => ({ column: null, page, cell: null, words: null });
    const cells = { company: on(1), cost: on(2), value: on(2), asOf: on(1) };
    expect(pageOfFigures(row({ cells }))).toBe(2);
    expect(pageOfFigures(row())).toBeNull();
  });
});

describe('where a fact of a sheet came from', () => {
  const from = (...facts: BookSheet['fixed']): (string | null)[] =>
    ['asOf', 'currency', 'vehicle'].map((field) => fixedFrom(sheet({ fixed: facts }), field));

  it('is said in the words of the reader, and an answer as an answer', () => {
    expect(
      from(
        { field: 'asOf', value: '2026-09-30', from: 'the title in A2' },
        { field: 'currency', value: 'USD', from: 'you' },
      ),
    ).toEqual(['The title in A2', 'Your answer', null]);
  });
});

describe('what is asked of the person', () => {
  const need = { field: 'currency', label: 'Currency', reason: 'This sheet names no currency.' };

  it('asks for a fact once for a sheet and for a name once for the file', () => {
    const reading = {
      sheets: [sheet({ needs: [need] })],
      rows: [
        row({ effect: 'problem', links: [near('Example Growth Prtnrs III')] }),
        row({ row: 6, effect: 'problem', links: [near('Example Growth Prtnrs III')] }),
      ],
    };
    expect(askedBy(reading).map((item) => item.key)).toEqual([
      'need|Holdings|currency',
      'name|fund|Example Growth Prtnrs III',
    ]);
  });

  const readingOf = (change: Partial<BookReading>): BookReading => ({
    fileName: 'a.xlsx',
    contentHash: 'x',
    fileId: null,
    sheets: [sheet()],
    rows: [],
    counts: { new: 0, changed: 0, unchanged: 0, problem: 0 },
    opens: [],
    findings: [],
    ...change,
  });
  const unsure = sheet({
    name: 'People',
    use: false,
    kind: null,
    confidence: 'unsure',
    rowCount: 0,
    findings: [
      {
        code: 'not_recognized',
        severity: 'warning',
        message: 'The headings do not say what the rows are.',
        field: null,
        cell: null,
      },
    ],
  });

  it('asks what the rows of a sheet are when the reader cannot say, and not of one it knows', () => {
    const notes = sheet({ name: 'Read me', use: false, kind: null, confidence: 'sure' });
    const reading = readingOf({ sheets: [notes, unsure] });
    expect(askedBy(reading).map((item) => item.key)).toEqual(['kind|People']);
    expect(thingsToSettle(reading, {})).toBe(1);
    // A sheet the person left out is settled, whatever the reader still makes of it.
    expect(thingsToSettle(reading, { sheets: [{ sheet: 'People', use: false }] })).toBe(0);
    expect(readingSentence(reading)).toBe('Say what its rows are, and they are read.');
    // Read with a guess the person can change, it asks nothing.
    expect(askedBy(readingOf({ sheets: [{ ...unsure, use: true, kind: 'contact' }] }))).toEqual([]);
  });

  it('counts each reason that holds rows back as one more thing to settle', () => {
    const reading = readingOf({
      rows: [
        row({ effect: 'problem', links: [near('Example Growth Prtnrs III')] }),
        row({ row: 6, effect: 'problem', findings: [error('cost')] }),
        row({ row: 7, effect: 'problem', findings: [error('cost')] }),
        row({ row: 8, effect: 'problem', findings: [error('value')] }),
      ],
    });
    // A name, two rows whose cost is wrong and one whose value is.
    expect(thingsToSettle(reading, {})).toBe(3);
  });

  it('counts what a row must give one of as asked, once one of them is asked for', () => {
    const lacks: BookFinding = {
      code: 'missing',
      severity: 'error',
      message: 'Give at least one of: cost, paid in to date, value or commitment.',
      field: null,
      cell: null,
    };
    const needs = [{ field: 'cost', label: 'Cost', reason: 'It was not found on the paper.' }];
    const rows = [row({ effect: 'problem', findings: [lacks] })];
    expect(hasOwnProblem(rows[0] ?? row(), [sheet({ needs })])).toBe(false);
    expect(hasOwnProblem(rows[0] ?? row(), [sheet()])).toBe(true);
  });

  it('does not count a row twice for the question asked above it', () => {
    const asked = [sheet({ needs: [need] })];
    expect(hasOwnProblem(row({ effect: 'problem', findings: [error('currency')] }), asked)).toBe(
      false,
    );
    expect(
      hasOwnProblem(
        row({
          effect: 'problem',
          links: [near('Example Growth Prtnrs III')],
          findings: [error('fund', 'near_name'), error(null, 'near_name')],
        }),
        [sheet()],
      ),
    ).toBe(false);
    expect(
      hasOwnProblem(
        row({
          effect: 'problem',
          links: [near('Example Growth Prtnrs III')],
          findings: [error('cost')],
        }),
        [sheet()],
      ),
    ).toBe(true);
    // A problem nobody has put into words is still a problem.
    expect(hasOwnProblem(row({ effect: 'problem' }), [sheet()])).toBe(true);
    expect(hasOwnProblem(row(), asked)).toBe(false);
  });
});

describe('what can be added', () => {
  const locked = row({
    row: 8,
    effect: 'changed',
    findings: [
      { code: 'value_locked', severity: 'warning', message: 'Locked.', field: 'value', cell: 'H8' },
    ],
  });
  const rows = [
    row(),
    row({ row: 6, effect: 'changed' }),
    row({ row: 7, effect: 'problem' }),
    locked,
    row({ row: 9, effect: 'unchanged' }),
  ];

  it('leaves a problem waiting, and a locked value for an approver', () => {
    const forOperations = addable(rows, ['operations']);
    expect(forOperations.rows.map((r) => r.row)).toEqual([5, 6]);
    expect(forOperations.forApprover.map((r) => r.row)).toEqual([8]);
    expect(forOperations.toSettle.map((r) => r.row)).toEqual([7]);
    expect(forOperations.unchanged.map((r) => r.row)).toEqual([9]);
    const forApprover = addable(rows, ['operations', 'approver']);
    expect(forApprover.rows.map((r) => r.row)).toEqual([5, 6, 8]);
    expect(forApprover.forApprover).toEqual([]);
  });

  it('leaves a restricted name for an approver, and says which rows wait for which reason', () => {
    const name = row({ row: 10, kind: 'restricted_name' });
    const left = addable([...rows, name], ['operations', 'deal_team']).forApprover;
    expect(left.map((r) => r.row)).toEqual([8, 10]);
    expect(whyForApprover(left)).toEqual({
      locked: [locked],
      ofKind: [{ n: 1, words: '1 restricted name' }],
    });
    expect(addable([name], ['approver']).rows).toEqual([name]);
  });

  it('leaves a base case for the deal team, which alone records one', () => {
    const cases = [
      row({ row: 2, kind: 'base_case' }),
      row({ row: 3, kind: 'base_case_year' }),
      row({ row: 4, kind: 'base_case', effect: 'problem' }),
      row({ row: 5, kind: 'commitment_plan' }),
    ];
    const forOperations = addable(cases, ['operations', 'approver']);
    expect(forOperations.rows.map((r) => r.row)).toEqual([5]);
    expect(forOperations.forDealTeam.map((r) => r.row)).toEqual([2, 3]);
    expect(forOperations.toSettle.map((r) => r.row)).toEqual([4]);
    expect(readyRows(forOperations)).toBe(3);
    const forDealTeam = addable(cases, ['deal_team']);
    expect(forDealTeam.rows.map((r) => r.row)).toEqual([2, 3, 5]);
    expect(forDealTeam.forDealTeam).toEqual([]);
  });

  it('knows a locked value by the finding on the row, and only where it changes', () => {
    expect(changesLocked(locked)).toBe(true);
    expect(changesLocked({ ...locked, effect: 'unchanged' })).toBe(false);
    expect(changesLocked(row({ effect: 'changed' }))).toBe(false);
  });

  it('says what a changed value was, and never of the new figure that it was not given', () => {
    expect(wasWords('$7,250,000')).toBe('was $7,250,000');
    expect(wasWords(MISSING)).toBe('not on record before');
  });

  it('names the locked values a reason is asked for, with what each is and was', () => {
    const change = (before: string | null, after: string) => ({
      field: 'value',
      label: 'Value',
      before,
      after,
    });
    const one = { ...locked, changes: [change('14000000.00', '14100000.50')] };
    expect(lockedSubject([rows[0] ?? one, one])).toBe(
      '1 row changes a value that is locked. Trial Cedar Holdings in Sample Beach Co-Invest I: value $14,100,000.50, was $14,000,000.00. Your reason is kept with the change.',
    );
    const many = [1, 2, 3, 4, 5].map((n) => ({
      ...locked,
      title: `Trial ${n}`,
      changes: [change(n === 1 ? null : '1000000.00', '2000000.00')],
    }));
    expect(lockedSubject(many)).toBe(
      '5 rows change values that are locked. Trial 1: value $2,000,000, not on record before. Trial 2: value $2,000,000, was $1,000,000. Trial 3: value $2,000,000, was $1,000,000. And 2 more. Your reason is kept with the change.',
    );
  });

  it('lists what will be opened by sort, in the order a book is filled', () => {
    expect(
      openedByParty([
        { party: 'company', name: 'Trial Cedar Holdings' },
        { party: 'vehicle', name: 'Sample Beach Co-Invest I' },
        { party: 'company', name: 'Example Dune Foods' },
      ]),
    ).toEqual([
      { party: 'vehicle', names: ['Sample Beach Co-Invest I'] },
      { party: 'company', names: ['Trial Cedar Holdings', 'Example Dune Foods'] },
    ]);
  });
});

describe('what a person can do with a file taken in', () => {
  const at = (n: number, change: Partial<BookRow>): BookRow =>
    row({
      row: n,
      id: `00000000-0000-4000-8000-0000000000${String(n).padStart(2, '0')}`,
      ...change,
    });
  const locked = at(8, {
    status: 'validated',
    effect: 'changed',
    findings: [
      { code: 'value_locked', severity: 'warning', message: 'Locked.', field: 'value', cell: 'H8' },
    ],
  });
  const rows = [
    at(5, { status: 'validated' }),
    at(6, { status: 'validated', effect: 'unchanged' }),
    at(7, { status: 'flagged', effect: 'problem' }),
    locked,
    at(9, { status: 'promoted' }),
    at(10, { status: 'rejected' }),
  ];
  const numbers = (list: readonly BookRow[]): number[] => list.map((one) => one.row);

  it('asks for every row that waits, and leaves the choice of who adds which to the API', () => {
    expect(approveBody()).toEqual({ command: 'approve' });
    expect(approveBody('A restated mark')).toEqual({
      command: 'approve',
      reason: 'A restated mark',
    });
  });

  it('turns down what waits, and what is to be settled only for operations', () => {
    expect(numbers(turnedDownBy(rows, ['deal_team', 'approver']))).toEqual([5, 8]);
    expect(numbers(turnedDownBy(rows, ['operations']))).toEqual([5, 7, 8]);
    expect(numbers(turnedDownBy(rows, ['auditor']))).toEqual([]);
  });
});

describe('a file taken in', () => {
  const taken = (status: BookRow['status'], effect: BookRow['effect'] = 'new'): BookRow =>
    row({ status, effect });

  it('says how many rows were added, wait, need settling or were turned down', () => {
    const rows = [
      taken('promoted'),
      taken('promoted', 'changed'),
      taken('validated'),
      taken('flagged', 'problem'),
      taken('rejected'),
    ];
    expect(takenWords(rows)).toBe('2 added, 1 waiting, 1 to settle, 1 turned down');
    expect(takenWords([])).toBe('No rows');
  });

  it('never counts a row that was on record already as added or as waiting', () => {
    expect(
      takenWords([
        taken('promoted'),
        taken('promoted', 'unchanged'),
        taken('validated', 'unchanged'),
      ]),
    ).toBe('1 added, 2 already on record');
  });

  it('says in the list where a file stands and what is left to do, without a number it cannot know', () => {
    const counts = { new: 0, validated: 0, flagged: 0, approved: 0, rejected: 0, promoted: 0 };
    expect(leftWords({ ...counts, promoted: 41 })).toEqual({ words: 'Added', tone: 'good' });
    // What could be added is in the book: the one row left does not make it a file nobody added.
    expect(leftWords({ ...counts, promoted: 41, flagged: 1 })).toEqual({
      words: 'Added, 1 to settle',
      tone: 'watch',
    });
    expect(leftWords({ ...counts, flagged: 1 })).toEqual({ words: '1 to settle', tone: 'watch' });
    // A row on record already is counted with the ones that wait: no number of them is said.
    expect(leftWords({ ...counts, validated: 1998, new: 2, flagged: 3 })).toEqual({
      words: 'Not added yet, 3 to settle',
      tone: 'watch',
    });
    expect(leftWords({ ...counts, validated: 1, promoted: 40 })).toEqual({
      words: 'Partly added',
      tone: 'watch',
    });
    expect(leftWords({ ...counts, promoted: 40, rejected: 2 })).toEqual({
      words: 'Added, 2 turned down',
      tone: 'good',
    });
    expect(leftWords({ ...counts, rejected: 2 })).toEqual({
      words: 'Turned down',
      tone: 'neutral',
    });
    expect(leftWords(counts)).toEqual({ words: 'No rows', tone: 'neutral' });
  });

  it('says of a file with rows nobody has added yet that they are not in the book', () => {
    const file = (...status: BookRow['status'][]) =>
      notInBook(standingOfFile(status.map((one) => ({ status: one }))));
    expect(file('validated', 'validated')).toBe(
      'Its rows are not in the book until someone adds them.',
    );
    expect(file('validated')).toBe('It is not in the book until someone adds it.');
    expect(file('promoted', 'validated')).toBe(
      'Some of its rows are not in the book until someone adds them.',
    );
    expect(file('promoted', 'rejected', 'flagged')).toBeNull();
  });
});

describe('what is said of a column', () => {
  const note = (cell: string | null, message: string, field: string | null = null) => ({
    code: 'column_not_read',
    severity: 'note' as const,
    message,
    field,
    cell,
  });

  it('is the finding on the cell of its heading, and never one about a cell of another column', () => {
    const of = sheet({
      findings: [
        note(null, 'About the sheet.'),
        note('BB4', 'Of another column.'),
        // The heading is two rows deep: the finding names the upper one.
        note('B3', 'A holding has no place for it.'),
        note('F47', 'Of a figure under the heading.'),
      ],
    });
    expect(columnFindings(of, 'B').map((finding) => finding.message)).toEqual([
      'A holding has no place for it.',
    ]);
    expect(columnFindings(of, 'F')).toEqual([]);
    expect(sheetFindings(of).map((finding) => finding.message)).toEqual([
      'About the sheet.',
      'Of another column.',
      'Of a figure under the heading.',
    ]);
  });

  it('is the finding on the cell of a label, on a page of labels', () => {
    const of = sheet({
      headerRow: null,
      columns: ['A7', 'A70'].map((letter) => ({
        letter,
        heading: 'Hurdle',
        field: null,
        scale: '1',
        samples: ['8%'],
      })),
      findings: [note('A7', 'A holding has no place for it.'), note('B7', 'Of the value.')],
    });
    expect(columnFindings(of, 'A7').map((finding) => finding.message)).toEqual([
      'A holding has no place for it.',
    ]);
    expect(columnFindings(of, 'A70')).toEqual([]);
    expect(sheetFindings(of).map((finding) => finding.message)).toEqual(['Of the value.']);
  });

  it('leaves what is said of a total to the total, and tells rounding from a missing row', () => {
    const total = (row: number, agrees = false) => ({
      row,
      field: 'cost',
      label: 'Total',
      stated: '100.00',
      added: '99.00',
      agrees,
    });
    const said = (code: string, row: number, severity: 'note' | 'warning') => ({
      ...note(`F${row}`, code, 'cost'),
      code,
      severity,
    });
    const of = sheet({
      totals: [total(47), total(48), total(49), total(50, true)],
      findings: [
        said('total_rounded', 47, 'note'),
        said('total_disagrees', 48, 'warning'),
        said('hidden_rows', 49, 'note'),
      ],
    });
    // Row 48 by what is said of it, row 49 because nothing explains it.
    expect(totalsApart([of])).toBe(2);
    expect(sheetFindings(of).map((finding) => finding.code)).toEqual(['hidden_rows']);
    expect(totalsApart([{ ...of, use: false }])).toBe(0);
  });

  it('names rows by their stretches, and counts them once there are many', () => {
    expect(rowsNamed([4])).toBe('row 4');
    expect(rowsNamed([12, 7, 8, 9, 4])).toBe('rows 4, 7 to 9 and 12');
    expect(rowsNamed([4, 5])).toBe('rows 4 and 5');
    expect(rowsNamed([3, 5, 7, 9, 11, 13, 15])).toBe('rows 3, 5, 7, 9, 11, 13 and 15');
    expect(rowsNamed([3, 5, 7, 9, 11, 13, 15, 17, 1_204])).toBe(
      'rows 3, 5, 7, 9, 11, 13 and 3 more',
    );
  });

  it('ends a sentence once', () => {
    expect(sentence('a total')).toBe('a total.');
    expect(sentence('It is a total.')).toBe('It is a total.');
    expect(sentence('  ')).toBe('');
  });
});

describe('finding a row and what is said of it', () => {
  it('finds a row by its title or by any of its values', () => {
    expect(matchesText(row(), 'cedar')).toBe(true);
    expect(matchesText(row(), '12500000')).toBe(true);
    expect(matchesText(row(), 'nothing like it')).toBe(false);
    expect(matchesText(row(), '  ')).toBe(true);
  });

  it('puts what stops a row before what it only points out', () => {
    const said = findingsInOrder({
      findings: [
        { ...error(null), severity: 'note', code: 'c' },
        { ...error(null), severity: 'warning', code: 'b' },
        { ...error(null), code: 'a' },
      ],
    });
    expect(said.map((finding) => finding.code)).toEqual(['a', 'b', 'c']);
  });
});

describe('what a record must say', () => {
  it('names the required fields, then one of each group', () => {
    expect(neededWords('holding')).toBe(
      'Company, Vehicle, As of and one of Cost, Paid in to date, Value or Commitment',
    );
    expect(neededWords('client')).toBe('Name');
    expect(oneOfWords('quarter', ['investmentNumber', 'company'])).toBe(
      'Investment number or Company',
    );
  });
});

describe('the currency an amount of a record is in', () => {
  it.each([
    ['the one of the record', { currency: 'EUR' }, 'EUR'],
    ['the one named beside the amount a client may commit', { inCurrency: 'GBP' }, 'GBP'],
    ['the one a client reports in, for the sizes it commits', { reportingCurrency: 'CHF' }, 'CHF'],
    ['not known where nothing says it', { currency: null }, null],
  ])('is %s', (_, values, currency) => {
    expect(currencyOf({ values })).toBe(currency);
  });
});
