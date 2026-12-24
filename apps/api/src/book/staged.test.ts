import { describe, expect, it } from 'vitest';
import type { BookSheet } from '@pb/contracts';
import { cellsIn } from './staged.js';

const sheet = (columns: BookSheet['columns']): BookSheet => ({
  name: 'Holdings',
  use: true,
  kind: 'holding',
  confidence: 'sure',
  headerRow: 4,
  scale: '1',
  columns,
  fixed: [],
  needs: [],
  skipped: [],
  totals: [],
  findings: [],
  rowCount: 1,
});
const column = (
  letter: string,
  heading: string,
  field: string | null,
  sample?: string,
): BookSheet['columns'][number] => ({
  letter,
  heading,
  field,
  scale: '1',
  samples: sample === undefined ? [] : [sample],
});

describe('where the values of a row stand', () => {
  const cells = { company: 'B12', cost: 'F12' };

  it('is left to the columns for a value under its heading in its own line', () => {
    const at = cellsIn([sheet([column('B', 'Company', 'company'), column('F', 'Cost', 'cost')])]);
    expect(at({ sheet: 'Holdings', row: 12, cells })).toEqual({});
  });

  it('is a cell for a value of another line or another column of the same field', () => {
    const at = cellsIn([
      sheet([
        column('A', 'Vehicle', 'vehicle'),
        column('E', 'Cost to date', 'cost'),
        column('F', 'Cost', 'cost'),
      ]),
    ]);
    expect(
      at({ sheet: 'Holdings', row: 12, cells: { vehicle: 'A7', cost: 'F12', currency: 'C2' } }),
    ).toEqual({
      cells: {
        vehicle: { column: 'Vehicle', page: null, cell: 'A7', words: null },
        cost: { column: 'Cost', page: null, cell: 'F12', words: null },
        currency: { column: null, page: null, cell: 'C2', words: null },
      },
    });
  });

  it('is the cell beside its label for a value of a page of labels', () => {
    const at = cellsIn([
      sheet([
        column('A7', 'Invested capital', 'paidIn'),
        column('A70', 'Fair value', 'value'),
        column('A8', 'Hurdle', null),
      ]),
    ]);
    expect(
      at({ sheet: 'Holdings', row: 7, cells: { paidIn: 'B7', value: 'B70', asOf: 'A2' } }),
    ).toEqual({
      cells: {
        paidIn: { column: 'Invested capital', page: null, cell: 'B7', words: null },
        value: { column: 'Fair value', page: null, cell: 'B70', words: null },
        asOf: { column: null, page: null, cell: 'A2', words: null },
      },
    });
  });

  it('is a page of a paper, with what the figure is called there and its words', () => {
    const at = cellsIn([
      sheet([
        column('A', 'Ending balance', 'value', 'Ending balance $ 1,075,000'),
        column('B', 'Management fees', 'feesInPeriod', 'Management fees 1,000'),
        column('C', 'Partnership expenses', 'feesInPeriod', 'Partnership expenses 500'),
      ]),
    ]);
    const paper = { sheet: 'Holdings', row: 1, cells: { value: 'page 2', feesInPeriod: 'page 3' } };
    const fees = 'Management fees 1,000; Partnership expenses 500';
    const said = {
      cells: {
        value: {
          column: 'Ending balance',
          page: 2,
          cell: null,
          words: 'Ending balance $ 1,075,000',
        },
        feesInPeriod: {
          column: 'Management fees and Partnership expenses',
          page: 3,
          cell: null,
          words: fees,
        },
      },
    };
    // A row staged before the words were kept has those of the figures as the reading shows them.
    expect(at(paper)).toEqual(said);
    const own = { value: 'Ending balance $ 1,075,001' };
    expect(at({ ...paper, words: own }).cells?.value?.words).toBe(own.value);
  });

  it('is a place on that page where it is known, and says when a person pointed at it', () => {
    const at = cellsIn([sheet([column('A', 'Ending balance', 'value', 'Ending balance 1,075')])]);
    const place = { left: 484.4, right: 540, up: 544, size: 10 };
    const cells = { value: 'page 2', committed: 'page 1' };
    const row = { sheet: 'Holdings', row: 1, cells, places: { value: place }, pointed: ['value'] };
    expect(at(row).cells?.value).toEqual({
      column: 'Ending balance',
      page: 2,
      cell: null,
      words: 'Ending balance 1,075',
      place,
      pointed: true,
    });
    expect(at(row).cells?.committed).toEqual({ column: null, page: 1, cell: null, words: null });
  });

  it('is nowhere for what was typed into a form', () => {
    expect(cellsIn([])({ sheet: '', row: 1, cells: {} })).toEqual({});
  });
});
