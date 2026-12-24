import { describe, expect, it } from 'vitest';
import { settleCurrencies } from './row-currency.js';
import type { AmountSaid, CurrenciesSettled, CurrencyInput, RowSaid } from './row-currency.js';

/* Which currency each row of a sheet is in, and when that must be asked (decision 0041, D7). */

const amount = (cell: string, said: Partial<AmountSaid> = {}): AmountSaid => ({
  cell,
  typed: null,
  heading: null,
  shown: null,
  ...said,
});
const settle = (rows: RowSaid[], input: Partial<CurrencyInput> = {}): CurrenciesSettled =>
  settleCurrencies({ rows, bookCurrency: 'USD', sheet: null, local: false, ...input });
const codes = (found: CurrenciesSettled): (string | null)[] => found.rows.map(({ code }) => code);
const said = (found: CurrenciesSettled): string[] => found.findings.map(({ code }) => code);

describe('the currency of a row', () => {
  it('is the book\u2019s when nothing in the file names one', () => {
    const found = settle([{ row: 2, amounts: [amount('D2')] }]);
    expect(codes(found)).toEqual(['USD']);
    expect(found.fixed).toEqual({
      value: 'USD',
      from: 'the currency of the book, because the file names none',
    });
    expect(said(found)).toEqual(['currency_assumed']);
    expect(found.question).toBeNull();
  });

  it('is what a column, a sign, a heading, a format or a title says', () => {
    const euro = { named: 'EUR', cell: 'D1' };
    const cases: [RowSaid[], Partial<CurrencyInput>, string | null][] = [
      [[{ row: 2, amounts: [amount('D2')], column: { code: 'EUR', cell: 'F2' } }], {}, null],
      [[{ row: 2, amounts: [amount('D2', { typed: 'EUR' })] }], {}, 'the signs beside the amounts'],
      [[{ row: 2, amounts: [amount('D2', { heading: euro })] }], {}, 'the heading in D1'],
      [
        [{ row: 2, amounts: [amount('D2', { shown: 'EUR' })] }],
        {},
        'the signs the amounts are shown with',
      ],
      [
        [{ row: 2, amounts: [amount('D2')] }],
        { sheet: { value: 'EUR', from: 'the title in A1' } },
        'the title in A1',
      ],
    ];
    for (const [rows, input, from] of cases) {
      const found = settle(rows, input);
      expect(codes(found), from ?? 'a column').toEqual(['EUR']);
      expect(found.fixed).toEqual(from === null ? null : { value: 'EUR', from });
      expect(found.findings).toEqual([]);
    }
  });

  it('is not the one another sheet has the investment in, and is asked when nothing else is said', () => {
    const beside = (code: string, cell: string) => ({ code, sheet: 'Deal Facts', cell });
    const unsaid = settle([
      { row: 2, amounts: [amount('D2')], beside: beside('USD', 'E2') },
      { row: 3, amounts: [amount('D3')], beside: beside('EUR', 'E3') },
    ]);
    expect(codes(unsaid)).toEqual(['USD', null]);
    expect(unsaid.question).toBe(
      'In row 3 cell E3 of the sheet "Deal Facts" says EUR for this investment, and nothing here says what its amounts are in.',
    );
    // The two agree, so nothing is assumed.
    const same = settle([{ row: 2, amounts: [amount('D2')], beside: beside('USD', 'E2') }]);
    expect(same.fixed).toEqual({ value: 'USD', from: 'the sheet "Deal Facts"' });
    expect(same.findings).toEqual([]);

    const heading = { named: 'USD', cell: 'D1' };
    const stated = settle([
      { row: 2, amounts: [amount('D2', { heading })], beside: beside('USD', 'E2') },
      { row: 3, amounts: [amount('D3', { heading })], beside: beside('EUR', 'E3') },
      { row: 4, amounts: [amount('D4', { heading })], beside: beside('EUR', 'E4') },
    ]);
    expect(codes(stated)).toEqual(['USD', 'USD', 'USD']);
    expect(stated.question).toBeNull();
    expect(stated.findings.map(({ severity, message }) => `${severity}: ${message}`)).toEqual([
      'warning: The sheet "Deal Facts" says EUR for 2 rows whose amounts here are in USD. That is taken for the currency of the investment itself, and the amounts stay in USD.',
    ]);
  });

  it('is the book\u2019s dollar, or the one the file names, under a bare dollar sign', () => {
    const dollar = amount('D2', { typed: '$' });
    expect(codes(settle([{ row: 2, amounts: [dollar] }]))).toEqual(['USD']);
    expect(codes(settle([{ row: 2, amounts: [dollar] }], { bookCurrency: 'CAD' }))).toEqual([
      'CAD',
    ]);
    const canadian = settle([{ row: 2, amounts: [dollar], column: { code: 'CAD', cell: 'F2' } }]);
    expect(codes(canadian)).toEqual(['CAD']);
    expect(canadian.findings).toEqual([]);
  });

  it('is asked when two places cannot both be right', () => {
    const cases: [RowSaid, Partial<CurrencyInput>, string][] = [
      [
        { row: 2, amounts: [amount('D2', { typed: 'EUR' })], column: { code: 'USD', cell: 'F2' } },
        {},
        'Cell F2 says USD and cell D2 says EUR. Say which it is.',
      ],
      [
        { row: 2, amounts: [amount('D2', { typed: '$' }), amount('E2', { typed: 'GBP' })] },
        {},
        'Cell E2 says GBP and cell D2 says $. Say which it is.',
      ],
      [
        {
          row: 2,
          amounts: [amount('D2', { heading: { named: 'EUR', cell: 'D1' } }), amount('E2')],
        },
        { sheet: { value: 'USD', from: 'the title in A1' } },
        'The heading in D1 says EUR and the title in A1 says USD. Say which it is.',
      ],
      [
        { row: 2, amounts: [amount('D2', { shown: 'EUR' })] },
        { sheet: { value: 'USD', from: 'the title in A1' } },
        'The title in A1 says USD and the format of cell D2 says EUR. Say which it is.',
      ],
      [
        { row: 2, amounts: [amount('D2', { shown: 'EUR' }), amount('E2', { shown: 'GBP' })] },
        {},
        'The format of cell D2 says EUR and the format of cell E2 says GBP. Say which it is.',
      ],
    ];
    for (const [row, input, message] of cases) {
      const found = settle([row, { ...row, row: 3 }], input);
      expect(codes(found)).toEqual([null, null]);
      expect(found.rows[0]?.finding).toMatchObject({
        code: 'currency_unsure',
        severity: 'error',
        field: 'currency',
        message,
      });
      expect(found.fixed).toBeNull();
      expect(found.question).toMatch(/^In row 2 .* The same is so in 1 more row\.$/);
    }
  });

  it('is asked once when a title or a heading says that it is of no one currency', () => {
    const open = { value: 'Amounts in local currency', from: 'the title in A1' };
    const rows = [2, 3].map((row) => ({ row, amounts: [amount(`D${row}`)] }));
    const title = settle(rows, { open });
    expect(codes(title)).toEqual([null, null]);
    expect(title.question).toBe(
      'The title in A1 says "Amounts in local currency", and that names no one currency.',
    );
    const heading = { value: 'Cost (local)', from: 'the heading in D1' };
    const local = settle(
      rows.map(({ row }) => ({ row, amounts: [amount(`D${row}`, { open: heading })] })),
      { sheet: { value: 'USD', from: 'the title in A1' } },
    );
    expect(codes(local)).toEqual([null, null]);
    expect(local.question).toBe(
      'The heading in D1 says "Cost (local)", and that names no one currency.',
    );
    // What a row says of itself is enough: its column, a sign, or a sign somebody chose to show.
    const said = settle(
      [
        { row: 2, amounts: [amount('D2')], column: { code: 'GBP', cell: 'F2' } },
        { row: 3, amounts: [amount('D3', { typed: 'EUR', open: heading })] },
        { row: 4, amounts: [amount('D4', { shown: 'CHF', open: heading })] },
        { row: 5, amounts: [amount('D5', { shown: '$' })] },
      ],
      { open },
    );
    expect(codes(said)).toEqual(['GBP', 'EUR', 'CHF', null]);
  });

  it('is only asked of the whole sheet where one answer can be right for every row', () => {
    const cell = (row: number, code: string | null): RowSaid => ({
      row,
      amounts: [amount(`D${row}`)],
      column: { code, cell: `F${row}` },
    });
    // An answer stands above the column, so it would turn the pounds of row 3 into euros.
    const two = settle([cell(2, 'EUR'), cell(3, 'GBP'), cell(4, null)]);
    expect(codes(two)).toEqual(['EUR', 'GBP', null]);
    expect(two.question).toBeNull();
    expect(two.rows[2]?.finding?.message).toBe(
      'Cell F4 names no currency, and the sheet has EUR and GBP. Write it in the file, and add the file again.',
    );
    const open = { value: 'Amounts in local currency', from: 'the title in A1' };
    const one = settle([cell(2, 'EUR'), cell(3, 'EUR'), cell(4, null)], { open });
    expect(codes(one)).toEqual(['EUR', 'EUR', null]);
    expect(one.question).toBe(
      'The title in A1 says "Amounts in local currency", and that names no one currency. The other 2 rows are in EUR, and an answer here is for every row.',
    );
    expect(one.rows[2]?.finding?.message).toBe(
      'The title in A1 says "Amounts in local currency", and that names no one currency. Say which it is.',
    );
  });

  it('is left open where its cell cannot be read, whatever the other rows say', () => {
    const cell = (code: string | null, row: number, unread = false): RowSaid => ({
      row,
      amounts: [amount(`D${row}`)],
      column: { code, cell: `F${row}`, unread },
    });
    const found = settle([cell('USD', 2), cell(null, 3, true), cell(null, 4)], {
      sheet: { value: 'USD', from: 'the title in A1' },
    });
    expect(codes(found)).toEqual(['USD', null, 'USD']);
    // The cell has its own word about it, so nothing more is said or asked.
    expect(found.rows[1]?.finding).toBeNull();
    expect([found.question, said(found)]).toEqual([null, []]);
  });

  it('is the column\u2019s against a title, a format or a fund\u2019s own currency, and that is said', () => {
    const column = { code: 'EUR', cell: 'F2' };
    const under = (said: Partial<CurrencyInput>): CurrenciesSettled =>
      settle([{ row: 2, amounts: [amount('D2')], column }], {
        sheet: { value: 'USD', from: 'the title in A1' },
        ...said,
      });
    // In the entry workbook the column is of the amounts. In any other list a person says so.
    const title = under({ isOfAmounts: true });
    expect([codes(title), said(title)]).toEqual([['EUR'], ['currency_overruled']]);
    expect([codes(under({ answer: 'each' })), said(under({ answer: 'each' }))]).toEqual([
      ['EUR'],
      [],
    ]);
    expect([codes(under({})), under({}).whetherOne]).toEqual([
      [null],
      'The title in A1 says USD, and the currency column says EUR in 1 row. Are the amounts all in one currency already, or each in its own? One would be USD, as the title in A1 says.',
    ]);
    const format = settle([{ row: 2, amounts: [amount('D2', { shown: '$' })], column }]);
    expect([codes(format), said(format)]).toEqual([['EUR'], ['currency_shown']]);
    // The heading says what these amounts are in; the column says what the fund reports in.
    const local = settle(
      [{ row: 2, amounts: [amount('D2', { heading: { named: 'USD', cell: 'D1' } })], column }],
      { local: true },
    );
    expect([codes(local), said(local)]).toEqual([['USD'], []]);
    // A dollar sign is how cells look until someone changes it.
    const looks = settle([{ row: 2, amounts: [amount('D2', { shown: '$' })] }], {
      sheet: { value: 'EUR', from: 'the title in A1' },
    });
    expect([codes(looks), said(looks)]).toEqual([['EUR'], ['currency_shown']]);
  });

  it('is that of the other rows where one is blank, unless they differ', () => {
    const rows = (...given: (string | null)[]): RowSaid[] =>
      given.map((code, i) => ({
        row: i + 2,
        amounts: [amount(`D${i + 2}`)],
        column: { code, cell: `F${i + 2}` },
      }));
    const one = settle(rows('EUR', null));
    expect(codes(one)).toEqual(['EUR', 'EUR']);
    expect(one.rows[1]?.finding).toMatchObject({
      code: 'currency_blank',
      severity: 'warning',
      cell: 'F3',
    });
    const two = settle(rows('EUR', 'USD', null));
    expect(codes(two)).toEqual(['EUR', 'USD', null]);
    expect(two.rows[2]?.finding?.message).toBe(
      'Cell F4 names no currency, and the sheet has EUR and USD. Write it in the file, and add the file again.',
    );
    // The sign stands on the first row and under the line, as accountants write it.
    const signs = settle([
      { row: 2, amounts: [amount('D2', { typed: 'EUR' })] },
      { row: 3, amounts: [amount('D3')] },
    ]);
    expect([codes(signs), said(signs)]).toEqual([['EUR', 'EUR'], ['currency_of_others']]);
    const mixed = settle([
      { row: 2, amounts: [amount('D2', { typed: 'EUR' })] },
      { row: 3, amounts: [amount('D3', { typed: 'GBP' })] },
      { row: 4, amounts: [amount('D4')] },
    ]);
    expect(codes(mixed)).toEqual(['EUR', 'GBP', null]);
    expect(mixed.rows[2]?.finding?.message).toBe(
      'Nothing in the row names a currency, and the sheet has EUR and GBP. Write it in the file, and add the file again.',
    );
    expect(mixed.fixed).toBeNull();
  });
});

describe('what a file leaves open of the currency of a row', () => {
  const at = (row: number, said: Omit<Partial<RowSaid>, 'row'> = {}): RowSaid => ({
    row,
    amounts: [amount(`D${row}`)],
    ...said,
  });
  const cell = (row: number, code: string | null): RowSaid =>
    at(row, { column: { code, cell: `F${row}` } });
  const open = (found: CurrenciesSettled): unknown[] => found.rows.map(({ unsaid }) => unsaid);

  it('is said on the row, with what the reader did instead', () => {
    expect(open(settle([at(2), at(3)]))).toEqual([{ by: 'book' }, { by: 'book' }]);
    expect(open(settle([cell(2, 'EUR'), cell(3, null)]))).toEqual([
      undefined,
      { by: 'blank', named: 'EUR' },
    ]);
    // A bare sign in the column is the dollar of the book.
    expect(open(settle([cell(2, '$'), cell(3, null)]))).toEqual([
      undefined,
      { by: 'blank', named: 'USD' },
    ]);
    expect(open(settle([cell(2, 'EUR'), cell(3, 'GBP'), cell(4, null)]))).toEqual([
      undefined,
      undefined,
      { by: 'asked' },
    ]);
  });

  it('holds what a name or another sheet says the investment is in', () => {
    const name = { code: 'EUR', cell: 'A2' };
    expect(open(settle([at(2, { name })]))).toEqual([{ by: 'asked', named: 'EUR' }]);
    const beside = { code: 'GBP', sheet: 'Deal Facts', cell: 'E2' };
    expect(open(settle([at(2, { beside })]))).toEqual([{ by: 'asked', named: 'GBP' }]);
    // What they say is the currency of the book: that settles it.
    expect(open(settle([at(2, { name: { ...name, code: 'USD' } })]))).toEqual([undefined]);
  });

  it('is so under words that leave each amount in its own, and under no others', () => {
    const under = (value: string): unknown[] =>
      open(settle([at(2)], { open: { value, from: 'the title in A1' } }));
    for (const words of ['Amounts in local currency', 'In the currency of each investment'])
      expect(under(words), words).toEqual([{ by: 'asked' }]);
    // These name one currency for all of them, and do not say which.
    for (const words of ['In fund currency', 'Reporting currency', 'Amounts in foreign currency'])
      expect(under(words), words).toEqual([undefined]);
    const heading = { value: 'Cost (local currency)', from: 'the heading in D1' };
    const local = settle([{ row: 2, amounts: [amount('D2', { open: heading })] }]);
    expect(open(local)).toEqual([{ by: 'asked' }]);
    const over = { named: null, words: 'Local currency', cell: 'A1' };
    expect(open(settle([at(2, { over })]))).toEqual([{ by: 'asked' }]);
  });

  it('is nothing where one amount carries the sign for all of them, or a cell cannot be read', () => {
    const signs = settle([{ row: 2, amounts: [amount('D2', { typed: 'EUR' })] }, at(3)]);
    expect(open(signs)).toEqual([undefined, undefined]);
    const unread = at(3, { column: { code: null, cell: 'F3', unread: true } });
    expect(open(settle([cell(2, 'EUR'), unread]))).toEqual([undefined, undefined]);
    // Two places that cannot both be right are for a person, whatever the record says.
    const two = at(2, {
      amounts: [amount('D2', { typed: 'EUR' })],
      column: { code: 'USD', cell: 'F2' },
    });
    expect(open(settle([two]))).toEqual([undefined]);
  });
});
