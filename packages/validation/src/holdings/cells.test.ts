import { D } from '@pb/calc';
import { describe, expect, it } from 'vitest';
import {
  WORKBOOK_SIGNIFICANT_DIGITS,
  dateOfDayNumber,
  holdingsCellText,
  isDateFormat,
  plainDecimalOf,
} from './cells.js';

/*
 * How a cell of a source becomes the text a rule reads (decision 0034, slice A3). Every figure
 * below is invented for its case.
 */

/** A small seeded generator (fast-check belongs to packages/calc alone). */
function seeded(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 0x1_0000_0000;
  };
}

describe('plainDecimalOf', () => {
  it('returns a plain number as it was written, zeros included', () => {
    for (const text of ['20000.0000', '-0.50', '0', '1250000.5', '123456789012345678901234'])
      expect(plainDecimalOf(text), text).toBe(text);
  });

  it('writes a number in exponent form out exactly', () => {
    const cases: [string, string][] = [
      ['1.5E+3', '1500'],
      ['1e-7', '0.0000001'],
      ['-2.50e2', '-250'],
      ['1E0', '1'],
      ['1.25e1', '12.5'],
      ['12345e-2', '123.45'],
      ['0e5', '0'],
      ['-0.0E0', '0'],
      ['1e59', `1${'0'.repeat(59)}`],
      ['1e-60', `0.${'0'.repeat(59)}1`],
    ];
    for (const [text, plain] of cases) expect(plainDecimalOf(text), text).toBe(plain);
  });

  it('says null of text that is not a number, and of one too far from the point to write out', () => {
    const not = ['', 'abc', '1,000', '1.', '.5', '+1', '1e', '0x10', ' 1', '1 ', 'NaN', '1e60'];
    for (const text of [...not, 'Infinity', '1e-62', '1e12345', '--1', '1.2.3', '12 USD'])
      expect(plainDecimalOf(text), text).toBeNull();
  });

  it('reads a number of more digits than asked for to that many, half away from zero', () => {
    const cases: [string, string][] = [
      ['0.30000000000000004', '0.3'],
      ['3703703.6699999999', '3703703.67'],
      ['-2.5000000000000004', '-2.5'],
      ['999999999999999.9', '1000000000000000'],
      ['123456789012345678', '123456789012346000'],
      ['0.000012345678901234567', '0.0000123456789012346'],
      ['1.00000000000000049', '1'],
      ['1.000000000000005', '1.00000000000001'],
      ['-1.000000000000005', '-1.00000000000001'],
      ['4.9999999999999996E-2', '0.05'],
    ];
    for (const [text, plain] of cases)
      expect(plainDecimalOf(text, WORKBOOK_SIGNIFICANT_DIGITS), text).toBe(plain);
  });

  it('leaves a number within the digits asked for exactly as it was written', () => {
    for (const text of ['1250000.50', '0.1', '123456789012345', '1000000000000000000', '0.00'])
      expect(plainDecimalOf(text, WORKBOOK_SIGNIFICANT_DIGITS), text).toBe(text);
  });

  it('agrees with exact decimal arithmetic on 400 seeded numbers, plain and in exponent form', () => {
    const next = seeded(20261216);
    for (let i = 0; i < 400; i += 1) {
      const digits = 1 + Math.floor(next() * 22);
      let whole = '';
      for (let d = 0; d < digits; d += 1) whole += String(Math.floor(next() * 10));
      const cut = Math.floor(next() * (digits + 1));
      const mantissa =
        cut === 0 || cut === digits ? whole : `${whole.slice(0, cut)}.${whole.slice(cut)}`;
      const exponent = Math.floor(next() * 31) - 15;
      const text = `${next() < 0.5 ? '-' : ''}${mantissa}${next() < 0.5 ? 'E' : 'e'}${exponent}`;
      const exact = D(text);
      expect(plainDecimalOf(text), text).toBe(exact.isZero() ? '0' : exact.toFixed());
      const rounded = exact.toSignificantDigits(WORKBOOK_SIGNIFICANT_DIGITS);
      expect(plainDecimalOf(text, WORKBOOK_SIGNIFICANT_DIGITS), text).toBe(
        rounded.isZero() ? '0' : rounded.toFixed(),
      );
    }
  });
});

describe('dateOfDayNumber', () => {
  it('reads a day number of the 1900 count as its calendar day', () => {
    // Microsoft's own example: 5 July 2011 is day 40729 counted from 1900 and 39267 from 1904.
    expect(dateOfDayNumber('40729', false)).toBe('2011-07-05');
    expect(dateOfDayNumber('61', false)).toBe('1900-03-01');
    expect(dateOfDayNumber('46022', false)).toBe('2025-12-31');
    expect(dateOfDayNumber('45351', false)).toBe('2024-02-29');
    expect(dateOfDayNumber('2958465', false)).toBe('9999-12-31');
  });

  it('reads a day number of the 1904 count from 1 January 1904', () => {
    expect(dateOfDayNumber('39267', true)).toBe('2011-07-05');
    expect(dateOfDayNumber('0', true)).toBe('1904-01-01');
    expect(dateOfDayNumber('44560', true)).toBe('2025-12-31');
  });

  it('says null of a day before 1 March 1900, where the 1900 count names no certain day', () => {
    for (const text of ['0', '1', '59', '60'])
      expect(dateOfDayNumber(text, false), text).toBeNull();
  });

  it('says null of anything that is not a whole day number up to the year 9999', () => {
    for (const text of ['46022.5', '46022.0', '-1', '', 'abc', '4.6022E4', '2958466', '12345678'])
      expect(dateOfDayNumber(text, false), text).toBeNull();
    expect(dateOfDayNumber('2957004', true)).toBeNull();
  });
});

describe('isDateFormat', () => {
  it('knows a format that shows a calendar day', () => {
    for (const code of [
      'mm-dd-yy',
      'd-mmm-yy',
      'mmm-yy',
      'm/d/yy h:mm',
      'yyyy-mm-dd',
      'DD/MM/YYYY',
    ])
      expect(isDateFormat(code), code).toBe(true);
    expect(isDateFormat('[$-409]d\\ mmmm\\ yyyy;@')).toBe(true);
  });

  it('does not take a number, a time of day or literal text for one', () => {
    const not = ['General', '0', '0.00', '#,##0.00', '0%', '0.00E+00', '@', 'h:mm', 'mm:ss'];
    for (const code of [...not, '[h]:mm:ss', '#,##0 ;[Red](#,##0)', '0.00 "paid"', '0\\d', '0_d'])
      expect(isDateFormat(code), code).toBe(false);
  });

  it('does not guess at a format the workbook names only by a number', () => {
    expect(isDateFormat('numFmtId 27')).toBe(false);
  });
});

describe('holdingsCellText', () => {
  const number = (numberFormat: string) => ({ kind: 'number' as const, numberFormat });

  it('leaves a cell that is not a number as its text', () => {
    const text = { kind: 'text' as const, numberFormat: 'mm-dd-yy' };
    expect(holdingsCellText('46022', text, 'date', false)).toBe('46022');
    expect(holdingsCellText('0.30000000000000004', text, 'other', false)).toBe(
      '0.30000000000000004',
    );
    expect(
      holdingsCellText('TRUE', { kind: 'other', numberFormat: 'General' }, 'other', false),
    ).toBe('TRUE');
    expect(holdingsCellText('Meridian', undefined, 'other', false)).toBe('Meridian');
  });

  it('reads a number cell to the fifteen digits a workbook keeps', () => {
    expect(holdingsCellText('3703703.6699999999', number('#,##0.00'), 'other', false)).toBe(
      '3703703.67',
    );
    expect(holdingsCellText('1.25E+6', number('General'), 'other', false)).toBe('1250000');
    expect(holdingsCellText('1250000.5', number('#,##0.00'), 'other', false)).toBe('1250000.5');
  });

  it('reads a date cell of the as-of column as its day, by the count the workbook uses', () => {
    expect(holdingsCellText('46022', number('mm-dd-yy'), 'date', false)).toBe('2025-12-31');
    expect(holdingsCellText('44560', number('yyyy-mm-dd'), 'date', true)).toBe('2025-12-31');
  });

  it('leaves a day number a number when nothing says it is a date, so the date rule reports it', () => {
    // Under a number format, with a time of day, or in another column.
    expect(holdingsCellText('46022', number('General'), 'date', false)).toBe('46022');
    expect(holdingsCellText('46022.5', number('mm-dd-yy'), 'date', false)).toBe('46022.5');
    expect(holdingsCellText('46022', number('mm-dd-yy'), 'other', false)).toBe('46022');
    expect(holdingsCellText('46022', number('numFmtId 30'), 'date', false)).toBe('46022');
  });
});
