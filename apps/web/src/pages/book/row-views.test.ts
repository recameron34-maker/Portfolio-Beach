import { describe, expect, it } from 'vitest';
import type { BookFinding, BookRow } from '@pb/contracts';
import { EFFECT_VIEWS, saidOnce, STANDING_VIEWS, waitsFor } from './row-views.js';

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
    for (const status of ['new', 'validated', 'flagged', 'rejected', 'promoted'] as const)
      for (const effect of ['new', 'changed', 'unchanged', 'problem'] as const)
        expect(
          STANDING_VIEWS.filter((view) => view.of({ ...warned(5, SAME), effect, status })),
        ).toHaveLength(1);
  });
});
