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

  it('is the column\u2019s against a title, a format or a fund\u2019s own currency, and that is said', () => {
    const column = { code: 'EUR', cell: 'F2' };
    const title = settle([{ row: 2, amounts: [amount('D2')], column }], {
      sheet: { value: 'USD', from: 'the title in A1' },
    });
    expect([codes(title), said(title)]).toEqual([['EUR'], ['currency_overruled']]);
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
      'Cell F4 names no currency, and the sheet has EUR and USD. Say which it is.',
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
      'Nothing in the row names a currency, and the sheet has EUR and GBP. Say which it is.',
    );
    expect(mixed.fixed).toBeNull();
  });
});
