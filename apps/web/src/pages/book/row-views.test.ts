import { describe, expect, it } from 'vitest';
import type { BookFinding, BookRow } from '@pb/contracts';
import {
  EFFECT_VIEWS,
  FILE_VIEWS,
  FROM_ANSWER,
  READING_VIEWS,
  saidOnce,
  STANDING_VIEWS,
  TO_CHECK,
  waitsFor,
} from './row-views.js';

const warned = (row: number, message: string, change: Partial<BookFinding> = {}): BookRow => ({
  id: null,
  sheet: 'Holdings',
  row,
  kind: 'holding',
  title: `Example Holding ${row}`,
  values: {},
  links: [],
  effect: 'new',
  changes: [],
  findings: [
    {
      code: 'deal_type_assumed',
      severity: 'warning',
      message,
      field: 'dealType',
      cell: null,
      ...change,
    },
  ],
  status: 'new',
});
const SAME = 'No deal type is given: Co-investment is used, from the type of the vehicle.';

describe('what is said once over many rows', () => {
  it('says the same warning once, with how many rows it is about', () => {
    expect(saidOnce([5, 6, 7, 8].map((row) => warned(row, SAME)))).toEqual([
      { about: 'deal_type_assumed', tone: 'watch', words: `4 rows: ${SAME}` },
    ]);
  });

  it('says once what many rows wait for, and leaves a row of its own to itself', () => {
    const needs = ['asOf', 'currency'].map((field) => ({
      field,
      label: field === 'asOf' ? 'As of' : 'Currency',
      reason: 'The sheet does not say.',
    }));
    const waiting = (row: number, ...fields: string[]): BookRow => ({
      ...warned(row, SAME),
      effect: 'problem',
      findings: fields.map((field) => ({
        code: 'missing',
        severity: 'error',
        message: `${field} is missing.`,
        field,
        cell: null,
      })),
    });
    const rows = [5, 6, 7, 8].map((row) => waiting(row, 'currency', 'asOf'));
    expect(saidOnce([...rows, waiting(9, 'currency')], needs)).toEqual([
      {
        about: 'As of and Currency',
        tone: 'bad',
        words: '4 rows wait for As of and Currency, asked above.',
      },
    ]);
    // Nothing is asked over the rows of a file taken in: each says for itself what it lacks.
    expect(saidOnce(rows)).toEqual([]);
    expect(waitsFor(waiting(9, 'currency'), needs)).toBe('Currency');
    expect(waitsFor(waiting(9, 'value'), needs)).toBeNull();
  });

  it('names the field of a word that is asked about, and warns of none of them again', () => {
    const needs = [
      { field: 'deal_type:club deal', label: 'Deal type "Club deal"', reason: 'Which is it?' },
    ];
    const word = (row: number, severity: BookFinding['severity']): BookRow =>
      warned(row, '"Club deal" is not on the list.', { code: 'unknown_term', severity });
    expect(waitsFor(word(5, 'error'), needs)).toBe('Deal type');
    expect(waitsFor(word(5, 'warning'), needs)).toBeNull();
    expect(
      saidOnce(
        [5, 6, 7, 8].map((row) => word(row, 'warning')),
        needs,
      ),
    ).toEqual([]);
    // Nothing asks about it any more once the file is taken in: then it is said.
    expect(saidOnce([5, 6, 7, 8].map((row) => word(row, 'warning')))).toHaveLength(1);
    // Another list is another question.
    expect(waitsFor(word(5, 'error'), [{ ...needs[0]!, field: 'sector:club deal' }])).toBeNull();
  });

  it('gives the first row as the example when each is worded for its own record', () => {
    const rows = [5, 6, 7, 8, 9].map((row) => warned(row, `Nobody names the sponsor of ${row}.`));
    expect(saidOnce(rows)[0]?.words).toBe(
      'Row 5, and 4 more like it: Nobody names the sponsor of 5.',
    );
  });

  it('leaves a few warnings beside their rows, and what holds a row always', () => {
    expect(saidOnce([5, 6, 7].map((row) => warned(row, SAME)))).toEqual([]);
    expect(
      saidOnce([5, 6, 7, 8, 9].map((row) => warned(row, SAME, { severity: 'error' }))),
    ).toEqual([]);
    expect(saidOnce([5, 6, 7, 8, 9].map((row) => warned(row, SAME, { severity: 'note' })))).toEqual(
      [],
    );
  });
});

describe('the ways to look at rows', () => {
  it('puts every row of a reading, and of a file taken in, under exactly one of them', () => {
    for (const effect of ['new', 'changed', 'unchanged', 'problem'] as const)
      expect(EFFECT_VIEWS.filter((view) => view.of({ ...warned(5, SAME), effect }))).toHaveLength(
        1,
      );
    for (const status of [
      'new',
      'validated',
      'flagged',
      'approved',
      'rejected',
      'promoted',
    ] as const)
      for (const effect of ['new', 'changed', 'unchanged', 'problem'] as const)
        expect(
          STANDING_VIEWS.filter((view) => view.of({ ...warned(5, SAME), effect, status })),
        ).toHaveLength(1);
  });

  it('finds the few rates that look like a slip among thousands', () => {
    const slip = { ...warned(1508, 'One JPY was worth 144.03 US dollars.'), kind: 'exchange_rate' };
    for (const views of [READING_VIEWS, FILE_VIEWS]) {
      const view = views.find(({ key }) => key === TO_CHECK);
      expect(view?.of(slip as BookRow)).toBe(true);
      expect(view?.of({ ...slip, findings: [] } as BookRow)).toBe(false);
      // A row of another kind is marked where it stands, as it always was.
      expect(view?.of(warned(5, SAME))).toBe(false);
    }
  });

  it('shows the payments an answer made by themselves, and not the holding they are of', () => {
    const from: BookFinding = {
      code: 'from_answer',
      severity: 'note',
      message: 'From the answer.',
      field: null,
      cell: null,
    };
    const holding = { ...warned(5, SAME), findings: [{ ...from, field: 'distributions' }] };
    for (const views of [READING_VIEWS, FILE_VIEWS]) {
      const view = views.find(({ key }) => key === FROM_ANSWER);
      expect(view?.of({ ...holding, kind: 'cash_flow', findings: [from] })).toBe(true);
      expect(view?.of(holding)).toBe(false);
    }
  });
});
