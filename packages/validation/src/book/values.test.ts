import { describe, expect, it } from 'vitest';
import type { BookCell } from './reading.js';
import { bookField } from './kinds.js';
import type { BookField } from './kinds.js';
import { termOf, termWords } from './terms.js';
import {
  PLAIN_STYLE,
  dateEvidence,
  markEvidence,
  numberParts,
  readCell,
  shareStyleOf,
} from './values.js';
import type { CellReading, ColumnStyle } from './values.js';
import { LISTS } from './fixtures.js';

/* One cell to one canonical value (decision 0041, D7). Every name and figure is invented. */

const cell = (text: string, more: Partial<BookCell> = {}): BookCell => ({
  text,
  kind: text.trim() === '' ? 'empty' : 'text',
  percent: false,
  ...more,
});
const field = (type: BookField['type'], more: Partial<BookField> = {}): BookField => ({
  key: 'probe',
  label: 'Probe',
  type,
  ...more,
});
const context = { lists: LISTS, bookCurrency: 'USD', terms: new Map() };
const read = (
  type: BookField['type'] | BookField,
  source: string | BookCell,
  style: Partial<ColumnStyle> = {},
): CellReading =>
  readCell(
    typeof type === 'string' ? field(type) : type,
    typeof source === 'string' ? cell(source) : source,
    { ...PLAIN_STYLE, ...style },
    context,
  );
const value = (...args: Parameters<typeof read>): string | null => read(...args).value;

describe('amounts', () => {
  it('reads every way a team writes one', () => {
    const cases: [string, string][] = [
      ['4700000', '4700000.00'],
      ['$4,700,000', '4700000.00'],
      ['$ 4,700,000.50', '4700000.50'],
      ['USD 4.7m', '4700000.00'],
      ['4.5M', '4500000.00'],
      ['4.5 MM', '4500000.00'],
      ['4.7mn', '4700000.00'],
      ['4.7 million', '4700000.00'],
      ['\u20ac1.2bn', '1200000000.00'],
      ['850k', '850000.00'],
      ['US$ 850K', '850000.00'],
      ['4.7m EUR', '4700000.00'],
      ['4,700,000 USD', '4700000.00'],
      ['12.5 Mio. \u20ac', '12500000.00'],
      ['(1,250,000)', '-1250000.00'],
      ['$(1,250,000)', '-1250000.00'],
      ['($1,250,000)', '-1250000.00'],
      ['(1,250,000) ', '-1250000.00'],
      ['1,250,000-', '-1250000.00'],
      ['-$5,000', '-5000.00'],
      ['$-5,000', '-5000.00'],
      ['\u22125,000', '-5000.00'],
      ['\u20135,000', '-5000.00'],
      ['+5,000', '5000.00'],
      ['1.25E7', '12500000.00'],
      ['1,25E+7', '12500000.00'],
      ['3703703.6699999999', '3703703.67'],
      ['1\u00a0234\u00a0567.89', '1234567.89'],
      ['1\u202f234\u202f567,89', '1234567.89'],
      ['1.234.567,89', '1234567.89'],
      ["1'234'567.89", '1234567.89'],
      ['1,25,00,000', '12500000.00'],
      ['.5', '0.50'],
      ['1,250.', '1250.00'],
      ['0', '0.00'],
      ['0.00', '0.00'],
      ['-0', '0.00'],
      ['nil', '0.00'],
      ['~4.7m', '4700000.00'],
      ['4,700,000*', '4700000.00'],
      ['4,700,000 (1)', '4700000.00'],
      ['(4,700,000) (2)', '-4700000.00'],
      ['1,250', '1250.00'],
      ['000123', '123.00'],
    ];
    for (const [text, expected] of cases) expect(value('signed', text), text).toBe(expected);
  });

  it('takes a dash and the words for "nothing yet" as a gap, never a zero', () => {
    const gaps = [
      '',
      '  ',
      '-',
      '--',
      '\u2013',
      '\u2014',
      '$ -',
      '- ',
      'n/a',
      'N/A',
      'n.a.',
      'NM',
      'n.m.',
      'TBD',
      'tbc',
      '$-',
      '( - )',
      'not available',
      'n/m',
      '...',
      'none',
      '\u20ac\u2014',
      // What a program writes for nothing, and what people write of a source that does not say.
      'NaN',
      'NaT',
      '<NA>',
      'undefined',
      '#N/A N/A',
      '(blank)',
      '[none]',
      'Not provided',
      'not stated.',
      'Not given',
      'not specified',
      'Not yet available',
      'not found in the source',
      'Not disclosed by the GP',
      'No data',
      'none given',
      'missing',
      'to follow',
      // What an assistant writes for what it did not find.
      'Not in source',
      'Not in the source document',
      'Not in this file.',
      'not mentioned',
      'Not included in the source',
      'Not identified',
      'Not clear from the source',
      'Information not available',
      'data not provided',
      'No information',
      'No information available',
      'No data available',
      'Not explicitly stated',
      'Unavailable',
      'Unspecified',
      'Unclear',
      'Unable to determine',
      'Could not be determined',
      'cannot be determined from the source',
      'Could not find',
      'To be completed',
      'to be provided',
      '[Not stated in source]',
    ];
    for (const text of gaps) {
      expect(read('signed', text), JSON.stringify(text)).toEqual({ value: null });
    }
    // A remark that says who does not say is kept where the record keeps remarks.
    expect(value('text', 'Not disclosed by the GP')).toBe('Not disclosed by the GP');
    expect(value('text', 'Not provided')).toBeNull();
    expect(value('name', 'Missing Link Holdings')).toBe('Missing Link Holdings');
    for (const name of ['Clear Data Holdings', 'Source Partners', 'Not in My Back Yard Fund'])
      expect(value('name', name)).toBe(name);
    expect(value('signed', '-0-')).toBe('0.00');
  });

  it('takes "nil" for nought where there is a figure, and for nothing where there is a name or a day', () => {
    for (const type of ['amount', 'signed', 'multiple'] as const)
      expect(Number(value(type, 'nil')), type).toBe(0);
    for (const type of ['name', 'text', 'date', 'year', 'email', 'currency', 'flag'] as const)
      expect(read(type, 'Nil'), type).toEqual({ value: null });
    expect(value('name', 'Nil Desperandum Partners')).toBe('Nil Desperandum Partners');
  });

  it('reads a figure with a word in brackets, or marked as text', () => {
    const about = (text: string): CellReading['notes'] => [
      {
        code: 'approximate',
        message: `"${text}" is written as an approximate figure, and is read as it stands.`,
      },
    ];
    for (const text of ['12.5M (est.)', '12.5M (approx.)', '$12.5M estimated'])
      expect(read('signed', text), text).toEqual({
        value: '12500000.00',
        exact: '12500000',
        ...(text.startsWith('$') ? { currency: '$' } : {}),
        notes: about(text),
      });
    expect(read('signed', '12,500,000 (EUR)')).toMatchObject({
      value: '12500000.00',
      currency: 'EUR',
    });
    expect(value('signed', '(12.5M) (est.)')).toBe('-12500000.00');
    expect(read('signed', '12.5M (net of fees)').problem?.code).toBe('not_amount');
    // The mark a spreadsheet shows before a cell held as text, written out by a program.
    expect(value('signed', "'12500000")).toBe('12500000.00');
    expect(value('percent', "'12.5%")).toBe('0.125');
    expect(value('date', "'2026-09-30")).toBe('2026-09-30');
  });

  it('says what a cell holds when it is not an amount, and leaves the figure a gap', () => {
    const wrong = [
      'see note',
      '4.7 to 5.1',
      '4.7m (USD 5m)',
      '(4,700',
      '12.5%',
      '1,2,3',
      '1.2.3',
      '100+',
      '4.7 apples',
      '2026-09-30',
      '1.8x',
      '12,34,5',
      '--5--x',
    ];
    for (const text of wrong) {
      const reading = read('signed', text);
      expect(reading.value, text).toBeNull();
      expect(reading.problem?.code, text).toBe('not_amount');
      expect(reading.problem?.message, text).toContain(`"${text}"`);
    }
    expect(read('signed', cell('#REF!', { kind: 'error' })).problem).toEqual({
      code: 'cell_error',
      message:
        'The cell holds #REF!, an error of the spreadsheet. Put the figure right in the file and add it again.',
    });
    expect(
      read('signed', cell('(a formula with no saved result)', { kind: 'error' })).problem?.message,
    ).toBe(
      'The cell holds a formula whose result was never saved. Open the file in Excel, save it and add it again.',
    );
    expect(read('signed', cell('2026-09-30', { kind: 'date' })).problem?.code).toBe('not_amount');
    expect(read('signed', cell('TRUE', { kind: 'flag' })).problem?.code).toBe('not_amount');
    expect(read('signed', cell('0.125', { kind: 'number', percent: true })).problem?.code).toBe(
      'not_amount',
    );
    expect(read('signed', '1000000000000000000').problem?.code).toBe('too_large');
  });

  it('rounds half up to the cent and says so, and never calls binary noise a decimal', () => {
    expect(read('amount', '4700000.123456')).toMatchObject({
      value: '4700000.12',
      exact: '4700000.123456',
      notes: [
        {
          code: 'rounded',
          message: '4,700,000.123456 has more decimals than money: read as 4,700,000.12.',
        },
      ],
    });
    expect(value('signed', '-0.005')).toBe('-0.01');
    expect(value('amount', '0.005')).toBe('0.01');
    expect(read('amount', '3703703.6699999999').notes).toBeUndefined();
    expect(read('amount', '4.7123456m').notes).toBeUndefined();
    // Eighteen digits of a real amount are not noise.
    expect(value('amount', '1234567890123456.78')).toBe('1234567890123456.78');
  });

  it('applies the unit of the column, unless the cell states its own', () => {
    expect(value('amount', '4,700', { unit: '1000' })).toBe('4700000.00');
    expect(value('amount', '4.7', { unit: '1000000' })).toBe('4700000.00');
    expect(value('amount', '4.7m', { unit: '1000' })).toBe('4700000.00');
    expect(value('amount', '1.2', { unit: '1000000000' })).toBe('1200000000.00');
    // Shown in millions by its format, under a heading that says millions: the whole number is stored.
    const shown = cell('4700000', { kind: 'number', shown: { dividedBy: '1000000' } });
    expect(value('amount', shown, { unit: '1000000' })).toBe('4700000.00');
    expect(value('amount', shown)).toBe('4700000.00');
    expect(
      value('amount', cell('4700', { kind: 'number', shown: { dividedBy: '1000' } }), {
        unit: '1000000',
      }),
    ).toBe('4700000.00');
  });

  it('keeps an amount that cannot be negative from being one, unless the whole column is', () => {
    expect(read('amount', '(5,000)').problem).toEqual({
      code: 'negative',
      message:
        '"(5,000)" is negative, and this cannot be. Put the sign right in the file, or leave the column out.',
    });
    expect(value('amount', '(5,000)', { flip: true })).toBe('5000.00');
    expect(value('amount', '-', { flip: true })).toBeNull();
  });

  it('gives the currency a cell names, in its text or in its format', () => {
    expect(read('amount', '\u20ac5').currency).toBe('EUR');
    expect(read('amount', '$5').currency).toBe('$');
    expect(read('amount', '5 CHF').currency).toBe('CHF');
    expect(
      read('amount', cell('5', { kind: 'number', shown: { currency: '\u00a3' } })).currency,
    ).toBe('GBP');
    expect(read('amount', '5').currency).toBeUndefined();
  });

  it('asks about a mark that could be either, and reads it once it is settled', () => {
    expect(read('amount', '1.250')).toEqual({ value: null, question: 'decimalMark' });
    expect(value('amount', '1.250', { mark: 'comma' })).toBe('1250.00');
    expect(value('amount', '1.250', { mark: 'point' })).toBe('1.25');
    expect(value('amount', '1,250', { mark: 'comma' })).toBe('1.25');
    expect(value('amount', '1,250', { mark: 'point' })).toBe('1250.00');
    // What only one mark can read is read by it, whatever the column says.
    expect(value('amount', '1.234.567,89', { mark: 'point' })).toBe('1234567.89');
  });

  it('knows which mark a column uses from any cell that settles it', () => {
    const marks = (...texts: string[]): ReturnType<typeof markEvidence> =>
      markEvidence(texts.map((t) => cell(t)));
    expect(marks('1.250', '1.234.567')).toEqual({ point: false, comma: true, open: true });
    expect(marks('1.250', '4.5')).toEqual({ point: true, comma: false, open: true });
    expect(marks('1,250', '3,000')).toEqual({ point: false, comma: false, open: false });
    expect(marks('1.250', '2.500')).toEqual({ point: false, comma: false, open: true });
    expect(marks('n/a', '', 'Trial', '12')).toEqual({ point: false, comma: false, open: false });
    // A number cell of a workbook has no mark of its own to go by.
    expect(markEvidence([cell('1.25', { kind: 'number' })])).toEqual({
      point: false,
      comma: false,
      open: false,
    });
  });

  it('takes a number apart', () => {
    expect(numberParts('US$ (4.7) mm*')).toEqual({
      point: '-4.7',
      comma: null,
      currency: 'USD',
      unit: '1000000',
      suffix: null,
      dropped: '*',
      about: false,
    });
    expect(numberParts('no digits')).toBeNull();
  });

  it('says what was written beside a figure and is not part of it', () => {
    const about = (text: string): unknown => ({
      code: 'approximate',
      message: `"${text}" is written as an approximate figure, and is read as it stands.`,
    });
    expect(read('amount', '~$4.7m')).toEqual({
      value: '4700000.00',
      exact: '4700000',
      currency: '$',
      notes: [about('~$4.7m')],
    });
    expect(read('percent', 'c. 12%')).toEqual({ value: '0.12', notes: [about('c. 12%')] });
    expect(read('multiple', 'est. 1.8x')).toEqual({ value: '1.8', notes: [about('est. 1.8x')] });
    const mark = (text: string, sign: string): unknown => ({
      code: 'mark_dropped',
      message: `The mark "${sign}" in "${text}" is taken for a footnote and left off the figure.`,
    });
    expect(read('amount', '1,250.005 (1)').notes).toEqual([
      { code: 'rounded', message: '1,250.005 has more decimals than money: read as 1,250.01.' },
      mark('1,250.005 (1)', '(1)'),
    ]);
    expect(read('multiple', '1.8x*').notes).toEqual([mark('1.8x*', '*')]);
    expect(read('percent', '12%').notes).toBeUndefined();
  });
});

describe('percentages and multiples', () => {
  it('reads a share as a decimal, by its sign, by its format or by its column', () => {
    expect(value('percent', '12.5%')).toBe('0.125');
    expect(value('percent', '(3.2%)')).toBe('-0.032');
    expect(value('percent', '12,5 %')).toBe('0.125');
    expect(value('percent', '150 bps')).toBe('0.015');
    expect(value('percent', cell('0.125', { kind: 'number', percent: true }))).toBe('0.125');
    expect(value('percent', cell('0.12500000000000003', { kind: 'number', percent: true }))).toBe(
      '0.125',
    );
    expect(value('percent', '12.5', { share: 'points' })).toBe('0.125');
    expect(value('percent', '0.125', { share: 'fraction' })).toBe('0.125');
    expect(read('percent', '12.5')).toEqual({ value: null, question: 'percentStyle' });
    expect(value('percent', '0')).toBe('0');
    expect(value('percent', 'n.m.')).toBeNull();
    expect(read('percent', 'high').problem?.code).toBe('not_percent');
    expect(read('percent', '1.8x').problem?.code).toBe('not_percent');
    expect(read('percent', '$5').problem?.code).toBe('not_percent');
  });

  it('refuses a share of more than the whole, and a return below minus one hundred percent', () => {
    expect(read(field('percent', { key: 'ownership' }), '120%').problem?.code).toBe('out_of_range');
    expect(read(field('percent', { key: 'ownership' }), '-5%').problem?.code).toBe('out_of_range');
    // A fee, a share of the profit and a preferred return are shares of one too.
    for (const key of ['managementFee', 'carriedInterest', 'preferredReturn']) {
      expect(read(field('percent', { key }), '1.75%').value, key).toBe('0.0175');
      expect(read(field('percent', { key }), '120%').problem?.code, key).toBe('out_of_range');
      expect(read(field('percent', { key }), '-1%').problem?.code, key).toBe('out_of_range');
    }
    expect(read(field('percent', { key: 'statedIrr' }), '120%').value).toBe('1.2');
    expect(read(field('percent', { key: 'statedIrr' }), '-120%').problem?.code).toBe(
      'out_of_range',
    );
  });

  it('tells from the whole column whether 12.5 is points or 0.125 is a share', () => {
    const styleOf = (key: string, ...texts: string[]): string | null =>
      shareStyleOf(
        key,
        texts.map((t) => cell(t)),
      );
    expect(styleOf('ownership', '0.125', '0.4', '1')).toBe('fraction');
    expect(styleOf('ownership', '12.5', '0.4')).toBe('points');
    expect(styleOf('ownership', '1', '1')).toBeNull();
    // A fee of 0.75 is three quarters of a percent, or three quarters: a question, never a guess.
    expect(styleOf('managementFee', '1.75', '0.75', '0.5')).toBe('points');
    expect(styleOf('managementFee', '0.0175', '0.015')).toBe('fraction');
    expect(styleOf('managementFee', '0.75', '0.5')).toBeNull();
    expect(styleOf('carriedInterest', '0.2', '0.15')).toBe('fraction');
    expect(styleOf('statedIrr', '0.18', '1.25', '0.22', '0.31')).toBe('fraction');
    expect(styleOf('statedIrr', '18.2', '0.9', '22', '-4', '31')).toBe('points');
    expect(styleOf('statedIrr', '0.18', '22')).toBeNull();
    expect(styleOf('statedIrr', '12%', 'n/a', '')).toBeNull();
  });

  it('reads a multiple with or without its x, and never a mark in it as a thousand', () => {
    expect(value('multiple', '1.8x')).toBe('1.8');
    expect(value('multiple', '1,8 x')).toBe('1.8');
    expect(value('multiple', '1.80')).toBe('1.8');
    expect(value('multiple', '2')).toBe('2');
    expect(value('multiple', '1.250x')).toBe('1.25');
    expect(value('multiple', '1.8\u00d7')).toBe('1.8');
    expect(value('multiple', cell('1.8', { kind: 'number', percent: true }))).toBe('1.8');
    expect(value('multiple', '180%')).toBe('1.8');
    expect(value('multiple', 'NM')).toBeNull();
    expect(read('multiple', 'about double').problem?.code).toBe('not_multiple');
    expect(read('multiple', '-1.8x').problem?.code).toBe('negative');
  });
});

const PERIOD = field('date', { key: 'asOf' });

describe('shares, what one costs and how many it becomes', () => {
  const price = field('quantity', { counts: 'price' });
  const ratio = field('quantity', { counts: 'ratio' });
  const number = (text: string, more: Partial<BookCell> = {}): BookCell =>
    cell(text, { kind: 'number', ...more });

  it('reads a number of shares, whole or in part, in any way a team writes one', () => {
    const cases: [string | BookCell, string][] = [
      ['1250000', '1250000'],
      ['1,250,000', '1250000'],
      ['1,250,000 shares', '1250000'],
      ['1.25m', '1250000'],
      ['1,250,000.12345678', '1250000.12345678'],
      ['0', '0'],
      ['nil', '0'],
      [number('1250000.5'), '1250000.5'],
      [number('0.123456789'), '0.12345679'],
    ];
    for (const [source, expected] of cases)
      expect(value('quantity', source), JSON.stringify(source)).toBe(expected);
    expect(value('quantity', '-')).toBeNull();
    expect(read('quantity', '-')).toEqual({ value: null });
    expect(value('quantity', '1.250', { mark: 'comma' })).toBe('1250');
    expect(read('quantity', '1.250').question).toBe('decimalMark');
  });

  it('reads the unit of the shares from their own heading alone', () => {
    expect(value('quantity', number('1250'), { unit: '1000' })).toBe('1250000');
    expect(value('quantity', '1.25m', { unit: '1000' })).toBe('1250000');
  });

  it('reads what one share costs to the places it is written with', () => {
    const cases: [string | BookCell, string][] = [
      ['10', '10'],
      ['$10.00', '10'],
      ['USD 7.1428571429', '7.1428571429'],
      ['$1,000', '1000'],
      ['$10.00 per share', '10'],
      ['$10.00/share', '10'],
      [number('0.0833333333333333'), '0.0833333333'],
    ];
    for (const [source, expected] of cases)
      expect(value(price, source), JSON.stringify(source)).toBe(expected);
    expect(read(price, '$10.00').currency).toBe('$');
    expect(read(price, '10.00 EUR').currency).toBe('EUR');
    expect(read(price, number('10', { shown: { currency: 'EUR' } })).currency).toBe('EUR');
    expect(read(price, '1.250').question).toBe('decimalMark');
  });

  it('takes a number of the workbook itself as it stands, however its text writes one', () => {
    // 1.293 typed into a cell is one number, and no figure in the thousands.
    const all = [
      field('quantity'),
      price,
      ratio,
      field('quantity', { counts: 'rate' }),
      field('multiple'),
    ];
    for (const mark of [null, 'point', 'comma'] as const)
      for (const one of all)
        expect(read(one, number('1.293'), { mark }), `${one.counts ?? one.type}, ${mark}`).toEqual({
          value: '1.293',
        });
    expect(value('percent', number('0.125'), { mark: 'comma', share: 'fraction' })).toBe('0.125');
    expect(value('percent', number('12.125'), { mark: 'comma', share: 'points' })).toBe('0.12125');
  });

  it('reads a ratio as shares for one share, however it is written', () => {
    const cases: [string | BookCell, string][] = [
      ['2', '2'],
      ['2:1', '2'],
      ['2 : 1', '2'],
      ['1:1', '1'],
      ['3:2', '1.5'],
      ['1.25:1', '1.25'],
      ['2 for 1', '2'],
      ['2-for-1', '2'],
      ['2 to 1', '2'],
      ['2.0x', '2'],
      ['1.333', '1.333'],
      ['2:3', '0.6666666667'],
      [number('1.3333333333333333'), '1.3333333333'],
    ];
    for (const [source, expected] of cases)
      expect(value(ratio, source), JSON.stringify(source)).toBe(expected);
    expect(read(ratio, '1,333').question).toBe('decimalMark');
    expect(value(ratio, '1,333', { mark: 'comma' })).toBe('1.333');
  });

  it('knows a ratio that the spreadsheet turned into a time of day, and says so', () => {
    // 2:1 typed into a cell is one minute past two, and 1:1 one minute past one.
    for (const [text, written, expected] of [
      ['0.0840277777777778', '2:1', '2'],
      ['0.0423611111111111', '1:1', '1'],
      ['0.126388888888889', '3:2', '1.5'],
      ['0.417361111111111', '10:1', '10'],
    ] as const) {
      const found = read(ratio, number(text));
      expect(found.value, text).toBe(expected);
      expect(found.notes?.map(({ code, message }) => [code, message])).toEqual([
        [
          'time_of_day',
          `The spreadsheet turned ${written} into a time of day, which it keeps as ${text}: read as ${written}.`,
        ],
      ]);
    }
    // Written by hand, or a true fraction: nobody typed a time.
    expect(value(ratio, number('0.084'))).toBe('0.084');
    expect(value(ratio, number('0.777777777777778'))).toBe('0.7777777778');
    expect(value('quantity', number('0.0840277777777778'))).toBe('0.08402778');
  });

  it('reads shares written as money as the face amount of a note, and says so', () => {
    const cells: [string | BookCell, string, string][] = [
      ['$5,000,000', '5000000', '$'],
      ['EUR 2.5m', '2500000', 'EUR'],
      [number('1250000', { shown: { currency: 'USD' } }), '1250000', 'USD'],
    ];
    for (const [source, expected, currency] of cells) {
      const found = read('quantity', source);
      expect([found.value, found.currency]).toEqual([expected, currency]);
      expect(found.notes?.map(({ code }) => code)).toEqual(['face_amount']);
      expect(found.notes?.[0]?.message).toMatch(/read as the face amount of a note/);
    }
  });

  it('refuses what is no such number, and says how to write it', () => {
    const cases: [BookField, string | BookCell, string, RegExp][] = [
      [field('quantity'), '-5,000', 'negative', /cannot be negative/],
      [field('quantity'), '2:1', 'not_shares', /is not a number of shares/],
      [field('quantity'), '12%', 'not_shares', /is not a number of shares/],
      [field('quantity'), number('0.12', { percent: true }), 'not_shares', /not a number/],
      [field('quantity'), 'all of them', 'not_shares', /Write it in digits, such as 1250000/],
      [field('quantity'), '100000000000000000', 'too_large', /larger than/],
      [price, '2:1', 'not_price', /is not what one share costs/],
      [price, '1.2m', 'not_price', /is not what one share costs/],
      [price, '5%', 'not_price', /is not what one share costs/],
      [ratio, '$2', 'not_ratio', /is not a ratio/],
      [ratio, '2:0', 'not_ratio', /is not a ratio/],
      [ratio, '2:1:1', 'not_ratio', /is not a ratio/],
      [ratio, '50%', 'not_ratio', /Write 2 for 2:1/],
    ];
    for (const [of, source, code, words] of cases) {
      const found = read(of, source);
      expect(found.value, JSON.stringify(source)).toBeNull();
      expect(found.problem?.code, JSON.stringify(source)).toBe(code);
      expect(found.problem?.message).toMatch(words);
    }
  });
});

describe('dates', () => {
  it('reads every way a team writes a day', () => {
    const writings = [
      '2026-09-30',
      '2026/09/30',
      '2026.09.30',
      '20260930',
      '9/30/2026',
      '9/30/26',
      '30/9/2026',
      '30.09.2026',
      '30-09-2026',
      '30-Sep-2026',
      '30-Sep-26',
      '30 September 2026',
      '30 Sept. 2026',
      'Sep 30, 2026',
      'September 30th, 2026',
      'Sep. 30 2026',
      '30th of September 2026',
      'Wed, 30 Sep 2026',
      'Wednesday, September 30, 2026',
      '2026-09-30 00:00:00',
      '9/30/2026 12:00 AM',
      '2026-09-30T00:00:00Z',
      '2026-Sep-30',
      '30. September 2026',
      '30 septembre 2026',
      '30 de septiembre de 2026',
      '30 settembre 2026',
      "30 Sep '26",
      'as of 30 Sep 2026',
    ];
    for (const text of writings) expect(value('date', text), text).toBe('2026-09-30');
    expect(value('date', cell('2026-09-30', { kind: 'date' }))).toBe('2026-09-30');
    expect(value('date', '31. M\u00e4rz 2026')).toBe('2026-03-31');
    expect(value('date', '1 ao\u00fbt 2026')).toBe('2026-08-01');
    expect(value('date', '5/5/2026')).toBe('2026-05-05');
    expect(value('date', '1-Jan-99')).toBe('1999-01-01');
  });

  it('asks which way round a date is when nothing settles it', () => {
    expect(read('date', '3/4/2026')).toEqual({ value: null, question: 'dateOrder' });
    expect(value('date', '3/4/2026', { order: 'day first' })).toBe('2026-04-03');
    expect(value('date', '3/4/2026', { order: 'month first' })).toBe('2026-03-04');
    // A day that settles itself does so whatever the column says.
    expect(value('date', '9/30/2026', { order: 'day first' })).toBe('2026-09-30');
  });

  it('knows which way round a column writes its dates', () => {
    const orders = (...texts: string[]): ReturnType<typeof dateEvidence> =>
      dateEvidence(texts.map((t) => cell(t)));
    expect(orders('3/4/2026', '30/6/2026')).toEqual({
      dayFirst: true,
      monthFirst: false,
      open: true,
    });
    expect(orders('3/4/2026', '6/30/2026')).toEqual({
      dayFirst: false,
      monthFirst: true,
      open: true,
    });
    expect(orders('3/4/2026', '5/5/2026', 'n/a', '')).toEqual({
      dayFirst: false,
      monthFirst: false,
      open: true,
    });
    expect(orders('2026-04-03', '30 Sep 2026')).toEqual({
      dayFirst: false,
      monthFirst: false,
      open: false,
    });
  });

  it('reads a day number where a date belongs, and says so once', () => {
    const reading = read('date', cell('46295', { kind: 'number' }));
    expect(reading.value).toBe('2026-09-30');
    expect(reading.notes).toEqual([
      {
        code: 'day_number',
        once: true,
        message: '46295 is the number a spreadsheet keeps for a day: read as Sep 30, 2026.',
      },
    ]);
    expect(value('date', '46295')).toBe('2026-09-30');
    expect(read('date', '462950').problem?.code).toBe('not_date');
    expect(read('date', cell('0', { kind: 'number' })).value).toBeNull();
    expect(read('date', cell('0', { kind: 'number' })).problem).toBeUndefined();
  });

  it('takes the last day of a period only where a period belongs', () => {
    const cases: [string, string][] = [
      ['Sep-26', '2026-09-30'],
      ['Sep 2026', '2026-09-30'],
      ['September 2026', '2026-09-30'],
      ['Q3 2026', '2026-09-30'],
      ['3Q26', '2026-09-30'],
      ['3Q 2026', '2026-09-30'],
      ["Q3'26", '2026-09-30'],
      ['Q3-26', '2026-09-30'],
      ['2026 Q3', '2026-09-30'],
      ['2026Q3', '2026-09-30'],
      ['Q326', '2026-09-30'],
      ['H1 2026', '2026-06-30'],
      ['1H26', '2026-06-30'],
      ['FY2026', '2026-12-31'],
      ['FY26', '2026-12-31'],
      ['FY 2026', '2026-12-31'],
      ['Quarter ended 30 September 2026', '2026-09-30'],
      ['2026-09', '2026-09-30'],
      ['09/2026', '2026-09-30'],
      ['Q4 FY26', '2026-12-31'],
      ['Third quarter 2026', '2026-09-30'],
      ['Feb-24', '2024-02-29'],
      ['2026', '2026-12-31'],
    ];
    for (const [text, expected] of cases) {
      expect(value(PERIOD, text), text).toBe(expected);
      const elsewhere = read('date', text);
      if (text.startsWith('Quarter ended')) continue;
      expect(elsewhere.value, text).toBeNull();
      expect(elsewhere.problem?.code, text).toBe('no_day');
    }
    expect(read(PERIOD, 'FY2026').notes?.[0]).toEqual({
      code: 'period_end',
      once: true,
      message: '"FY2026" is read as its last day, Dec 31, 2026.',
    });
  });

  it('reads a cell that shows only its month as the month it shows', () => {
    const shown = cell('2026-09-01', { kind: 'date', shown: { monthOnly: true } });
    expect(value(PERIOD, shown)).toBe('2026-09-30');
    expect(read(PERIOD, shown).notes?.[0]?.code).toBe('period_end');
    const entry = read('date', shown);
    expect(entry.value).toBe('2026-09-01');
    expect(entry.notes?.[0]).toMatchObject({ code: 'month_shown', once: true });
    // A day past the first was typed by someone, so it stands.
    expect(
      read(PERIOD, cell('2026-09-17', { kind: 'date', shown: { monthOnly: true } })).value,
    ).toBe('2026-09-17');
  });

  it('says what is no date', () => {
    for (const text of [
      '31/31/2026',
      '2026-02-30',
      'soon',
      '12.5',
      '1850-01-01',
      '30 Smarch 2026',
      '1/2/3/4',
    ]) {
      const reading = read('date', text);
      expect(reading.value, text).toBeNull();
      expect(reading.problem?.code, text).toMatch(/not_date|no_day/);
    }
    // "Feb-28" is a day of a year not named, or a month of 2028: it is never guessed which.
    for (const text of ['30 Sep', '9/30', 'Sept 30', 'Sep-30', 'Feb-28', 'Q3', 'June']) {
      expect(read('date', text).value, text).toBeNull();
      expect(read('date', text).problem?.code, text).toBe('no_year');
      expect(read(PERIOD, text).problem?.code, text).toBe('no_year');
    }
    expect(value('date', 'TBD')).toBeNull();
    expect(read('date', 'TBD').problem).toBeUndefined();
    expect(read(field('date', { key: 'exitDate' }), 'Unrealized')).toEqual({ value: null });
    expect(read('date', 'Unrealized').problem?.code).toBe('not_date');
    expect(read('date', cell('#N/A', { kind: 'error' })).problem?.code).toBe('cell_error');
  });

  it('holds a quarter to its last day, and says when it moved one', () => {
    const quarter = (text: string, more: Partial<BookCell> = {}): CellReading =>
      read('quarter_end', cell(text, more));
    expect(quarter('2026-09-30')).toEqual({ value: '2026-09-30' });
    expect(quarter('Q3 2026').value).toBe('2026-09-30');
    expect(quarter('2026-09-28')).toEqual({
      value: '2026-09-30',
      notes: [
        {
          code: 'quarter_aligned',
          once: true,
          message: 'Sep 28, 2026 is read as the end of its quarter, Sep 30, 2026.',
        },
      ],
    });
    expect(quarter('2026-10-03').value).toBe('2026-09-30');
    expect(quarter('2026-09-01').value).toBe('2026-09-30');
    expect(quarter('2026-09-01', { kind: 'date', shown: { monthOnly: true } }).value).toBe(
      '2026-09-30',
    );
    expect(quarter('2026-07-01').problem?.code).toBe('not_quarter_end');
    expect(quarter('2026-08-15').problem?.code).toBe('not_quarter_end');
    expect(quarter('Aug-26').problem?.code).toBe('not_quarter_end');
  });
});

describe('the other types', () => {
  it('reads a year, a count, a currency and a flag', () => {
    expect(['2021', "'21", 'FY21', '2021.0', '21'].map((t) => value('year', t))).toEqual([
      '2021',
      '2021',
      '2021',
      '2021',
      '2021',
    ]);
    expect(value('year', cell('2021-01-01', { kind: 'date' }))).toBe('2021');
    expect(read('year', '2019/2020').problem?.code).toBe('not_year');
    expect(read('year', '1875').problem?.code).toBe('not_year');
    expect(
      ['1', '1st', 'First', 'Close 2', '#3', 'Second close', '4.0'].map((t) => value('count', t)),
    ).toEqual(['1', '1', '1', '2', '3', '2', '4']);
    expect(read('count', 'final').problem?.code).toBe('not_count');
    expect(
      ['usd', '\u20ac', '$', 'US Dollars', 'Euro', ' GBP '].map((t) => value('currency', t)),
    ).toEqual(['USD', 'EUR', 'USD', 'USD', 'EUR', 'GBP']);
    expect(
      [
        'USD ($)',
        'US Dollar (USD)',
        'GBP - British pound',
        'EUR / \u20ac',
        '$ USD',
        'British pound',
        'Swedish krona',
        'Canadian Dollar',
      ].map((t) => value('currency', t)),
    ).toEqual(['USD', 'USD', 'GBP', 'EUR', 'USD', 'GBP', 'SEK', 'CAD']);
    // Two currencies, or a unit beside one: which is meant is not this cell's to settle.
    for (const text of ['USD/EUR', 'USD M', 'Local'])
      expect(read('currency', text).problem?.code, text).toBe('unknown_currency');
    expect(read('currency', 'XQZ').problem).toEqual({
      code: 'unknown_currency',
      message:
        '"XQZ" is not a currency this can read. Use its three-letter code, such as USD or EUR.',
    });
    expect(['Yes', 'n', 'TRUE', 'x', '0'].map((t) => value('flag', t))).toEqual([
      'true',
      'false',
      'true',
      'true',
      'false',
    ]);
    expect(read('flag', 'maybe').problem?.code).toBe('not_flag');
  });

  it('keeps names and text as written, without what the sheet hung on them', () => {
    expect(value('name', '  Trial   Cedar\u00a0Holdings ')).toBe('Trial Cedar Holdings');
    expect(read('name', 'Trial Cedar Holdings (1)')).toEqual({
      value: 'Trial Cedar Holdings',
      notes: [
        {
          code: 'mark_dropped',
          message:
            'The mark "(1)" after "Trial Cedar Holdings" is taken for a footnote and left off the name.',
        },
      ],
    });
    expect(read('name', 'Trial Cedar, LLC (a)(b)*')).toEqual({
      value: 'Trial Cedar, LLC',
      notes: [
        {
          code: 'mark_dropped',
          message:
            'The marks "(a)(b)*" after "Trial Cedar, LLC" are taken for footnotes and left off the name.',
        },
      ],
    });
    expect(read('name', 'Trial Cedar Holdings (1)', { keepMarks: true }).value).toBe(
      'Trial Cedar Holdings (1)',
    );
    expect(value('name', 'Trial Cedar*')).toBe('Trial Cedar');
    expect(value('name', 'n/a')).toBeNull();
    expect(value('name', cell('1908', { kind: 'number' }))).toBe('1908');
    expect(read('name', 'x'.repeat(301)).problem?.code).toBe('too_long');
    expect(value('text', 'Two\nlines ')).toBe('Two\nlines');
    expect(value('text', '-')).toBeNull();
    const long = read('text', 'y'.repeat(4001));
    expect(long.value).toHaveLength(4000);
    expect(long.notes?.[0]?.code).toBe('shortened');
    // An answer the firm has approved is another one without its end.
    const answer = bookField('client_answer', 'answer')!;
    expect(value(answer, 'y'.repeat(4000))).toHaveLength(4000);
    expect(read(answer, 'y'.repeat(4001))).toMatchObject({
      value: null,
      problem: {
        code: 'too_long',
        message:
          'The text has 4001 characters, more than the 4000 the record holds. Make two rows of it.',
      },
    });
    expect(value('email', 'Ana Probe <ana@example.com>')).toBe('ana@example.com');
    expect(value('email', 'mailto:ana@example.com')).toBe('ana@example.com');
    expect(read('email', 'ana at example').problem?.code).toBe('not_email');
    expect(read('email', 'a@example.com; b@example.com').problem?.code).toBe('not_email');
  });
});

describe('coded values', () => {
  const term = (
    kind: 'holding' | 'cash_flow' | 'vehicle' | 'notice' | 'mark' | 'commitment',
    key: string,
    text: string,
  ): CellReading => read(bookField(kind, key) ?? field('term'), text);

  it('finds a value by its code, its label and what people write', () => {
    const cases: [Parameters<typeof term>[0], string, string, string][] = [
      ['holding', 'dealType', 'Co-Invest', 'deal_type.co_invest_equity'],
      ['holding', 'dealType', 'Co-investment (equity)', 'deal_type.co_invest_equity'],
      ['holding', 'dealType', 'cv_single_asset', 'deal_type.cv_single_asset'],
      ['holding', 'dealType', 'deal_type.private_credit', 'deal_type.private_credit'],
      ['holding', 'dealType', 'Continuation Fund', 'deal_type.cv_single_asset'],
      ['holding', 'dealType', 'Direct co-invest', 'deal_type.co_invest_equity'],
      ['holding', 'dealType', 'Fund Investment', 'deal_type.primary_fund'],
      ['holding', 'sector', 'Tech', 'sector.software'],
      ['holding', 'sector', 'Technology / Software', 'sector.software'],
      ['holding', 'sector', 'Software & Services', 'sector.software'],
      ['holding', 'sector', 'Health Care', 'sector.healthcare'],
      ['holding', 'geography', 'U.S.', 'geography.north_america'],
      ['holding', 'geography', 'Europe', 'geography.europe'],
      ['holding', 'geography', 'Asia-Pacific', 'geography.asia_pacific'],
      ['cash_flow', 'flowType', 'Capital Call', 'flow_type.contribution'],
      ['cash_flow', 'flowType', 'Contribution', 'flow_type.contribution'],
      ['cash_flow', 'flowType', 'Drawdown', 'flow_type.contribution'],
      ['cash_flow', 'flowType', 'Return of Capital', 'flow_type.distribution'],
      ['cash_flow', 'flowType', 'Dividend', 'flow_type.distribution'],
      ['cash_flow', 'flowType', 'Mgmt Fee', 'flow_type.fee'],
      ['vehicle', 'vehicleType', 'SMA', 'vehicle_type.client_sma'],
      ['notice', 'noticeType', 'Drawdown Notice', 'notice_type.capital_call'],
      ['mark', 'method', 'GP Mark', 'valuation_method.sponsor_mark'],
      ['commitment', 'strategy', 'Growth Equity', 'strategy.growth'],
    ];
    for (const [kind, key, text, code] of cases)
      expect(term(kind, key, text).value, text).toBe(code);
  });

  it('knows the usual words of German and French files', () => {
    const cases: [string, string, string][] = [
      ['geography', 'Deutschland', 'geography.europe'],
      ['geography', 'Österreich', 'geography.europe'],
      ['geography', 'États-Unis', 'geography.north_america'],
      ['sector', 'Gesundheitswesen', 'sector.healthcare'],
      ['sector', 'Industrie', 'sector.industrials'],
      ['flow_type', 'Kapitalabruf', 'flow_type.contribution'],
      ['flow_type', 'Ausschüttung', 'flow_type.distribution'],
      ['valuation_method', 'Market comps', 'valuation_method.market_multiple'],
    ];
    for (const [domain, text, code] of cases)
      expect(termOf(text, termWords(LISTS, domain))?.code, text).toBe(code);
  });

  it("says once how a word was read when it is not the list's own", () => {
    expect(term('holding', 'sector', 'Tech').notes).toEqual([
      { code: 'read_as', once: true, message: '"Tech" is read as Software.' },
    ]);
    expect(term('holding', 'sector', 'software').notes).toBeUndefined();
  });

  it('keeps a value with no home as a word about it, never the nearest', () => {
    expect(term('holding', 'sector', 'Space mining')).toEqual({
      value: null,
      problem: {
        code: 'unknown_term',
        message:
          '"Space mining" is not on the list for this field, so it is left empty. The list has: Software, Healthcare, Industrials, Consumer, Business services, Financial services, Energy transition.',
      },
    });
    expect(term('holding', 'sector', 'Healthcare / Consumer').problem?.code).toBe('unknown_term');
    expect(term('holding', 'sector', 'TBD')).toEqual({ value: null });
  });

  it('takes "None" for an answer where the list has it, and for a gap anywhere else', () => {
    const protection = field('term', { domain: 'anti_dilution' });
    expect(read(protection, 'None')).toEqual({ value: 'anti_dilution.none' });
    expect(read(protection, 'none')).toEqual({ value: 'anti_dilution.none' });
    expect(value(protection, 'n/a')).toBeNull();
    expect(read(field('term', { domain: 'sector' }), 'None')).toEqual({ value: null });
  });

  it('gives no home to a word whose value was taken off the list on record', () => {
    const short = new Map([['sector', [{ code: 'sector.healthcare', label: 'Healthcare' }]]]);
    expect(termOf('Tech', termWords(short, 'sector'))).toBeNull();
    expect(termOf('Health', termWords(short, 'sector'))?.code).toBe('sector.healthcare');
    expect(termWords(short, 'geography').size).toBe(0);
  });
});
