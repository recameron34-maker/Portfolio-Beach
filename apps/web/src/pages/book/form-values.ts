import { D, isCalendarDate, isQuarterEnd } from '@pb/calc';
import { countryNameOf, countryOf, placesOfQuantity, tooManyFor } from '@pb/validation';
import type { BookField } from '@pb/validation';
import { z } from 'zod';
import { groupThousands } from '../../lib/format.js';

/*
 * What a person types into a field, and the text it travels as (packages/validation/src/book/
 * kinds.ts says what that is for each type). A figure is worked from its digits, through D and
 * never through a float. What cannot be read one way only is refused with what to type instead:
 * "1.234,56" and "1,23" are not guessed at.
 */

/** A field's value as it travels, null for a gap; or what is wrong with what was typed. */
export type TypedValue = { value: string | null } | { problem: string };

type FieldType = Pick<BookField, 'type' | 'counts'>;

/** Texts that take more than a line, by field. */
export const LONG_TEXTS: ReadonlySet<string> = new Set([
  'note',
  'description',
  'commentary',
  'summary',
  'wantedToSee',
]);

const MAX_TEXT = 4000;
const MAX_NAME = 300;
/** The whole digits an amount on record can hold (numeric(20,2)). */
const MAX_WHOLE_DIGITS = 18;

const AMOUNT_HINT = 'Type the whole amount in digits, such as 12,500,000.';

/** Digits alone, or in threes with commas or with spaces between them. */
const WHOLE_NUMBER = /^(?:\d+|\d{1,3}(?:,\d{3})+|\d{1,3}(?: \d{3})+)$/;
/** The spaces a spreadsheet or a web page puts between groups: no-break, thin and narrow no-break. */
const SPACES = /[\u00a0\u2009\u202f]/g;
/** The minus sign of a typeset page, which is not the key on a keyboard. */
const MINUS = /^\u2212/;

/** The digits of a number typed with or without separators, as plain text, or null when it is not one. */
function plainNumber(typed: string): string | null {
  const [whole = '', fraction, ...more] = typed.split('.');
  if (more.length > 0) return null;
  if (fraction !== undefined && !/^\d*$/.test(fraction)) return null;
  if (whole === '') return fraction === undefined || fraction === '' ? null : `0.${fraction}`;
  if (!WHOLE_NUMBER.test(whole)) return null;
  const digits = whole.replace(/[, ]/g, '');
  return fraction === undefined || fraction === '' ? digits : `${digits}.${fraction}`;
}

/** A number with a sign, in the ways people write one: -5, (5), -$5, ($5). */
function signedNumber(typed: string): string | null {
  let text = typed.replace(SPACES, ' ').trim().replace(MINUS, '-');
  let negative = false;
  if (text.startsWith('(') && text.endsWith(')')) {
    negative = true;
    text = text.slice(1, -1).trim();
  } else if (text.startsWith('-')) {
    negative = true;
    text = text.slice(1).trim();
  }
  if (text.startsWith('$')) text = text.slice(1).trim();
  const digits = plainNumber(text);
  if (digits === null) return null;
  const value = D(digits);
  // Zero has no sign.
  return (negative && !value.isZero() ? value.negated() : value).toFixed();
}

function readAmount(typed: string, mayBeNegative: boolean): TypedValue {
  const value = signedNumber(typed);
  if (value === null) return { problem: AMOUNT_HINT };
  const amount = D(value);
  if (!mayBeNegative && amount.isNegative() && !amount.isZero())
    return { problem: 'This amount cannot be negative.' };
  if (amount.decimalPlaces() > 2) return { problem: 'Amounts go to the cent: two decimals.' };
  if (amount.abs().toFixed(0).length > MAX_WHOLE_DIGITS)
    return { problem: 'This amount is too large.' };
  return { value };
}

function readPercent(typed: string): TypedValue {
  const text = typed.replace(SPACES, ' ').trim();
  const value = signedNumber(text.endsWith('%') ? text.slice(0, -1) : text);
  if (value === null) return { problem: 'Type a percentage, such as 12.5.' };
  return { value: D(value).div(100).toFixed() };
}

function readMultiple(typed: string): TypedValue {
  const text = typed.replace(SPACES, ' ').trim();
  const value = plainNumber(/x$/i.test(text) ? text.slice(0, -1).trim() : text);
  if (value === null) return { problem: 'Type a multiple, such as 1.8.' };
  return { value: D(value).toFixed() };
}

const QUANTITY_HINT = {
  shares: 'Type the number in digits, without a currency sign, such as 1,250,000.',
  price: 'Type what one share costs, such as 10.00.',
  ratio: 'Type a ratio, such as 2:1.',
  rate: 'Type what one unit was worth in US dollars, such as 1.0832.',
} as const;
/** The fewest decimals a quantity is written with: a price has cents, and a rate is quoted to four. */
const LEAST_PLACES: Readonly<Record<keyof typeof QUANTITY_HINT, number>> = {
  shares: 0,
  price: 2,
  ratio: 0,
  rate: 4,
};

/**
 * Shares, what one costs ("$10.00"), how many it becomes ("2:1", and 2 alone means the same) or
 * what one unit of a currency was worth in US dollars.
 */
function readQuantity(field: FieldType, typed: string): TypedValue {
  const refused = { problem: QUANTITY_HINT[field.counts ?? 'shares'] };
  const text = typed.replace(SPACES, ' ').trim();
  const sides = field.counts === 'ratio' ? text.split(':') : [text];
  const inDollars = field.counts === 'price' || field.counts === 'rate';
  const [many = null, one = '1', ...more] = sides.map((side) =>
    plainNumber((inDollars ? side.replace(/^\$/, '') : side).trim()),
  );
  if (many === null || one === null || more.length > 0 || D(one).isZero()) return refused;
  const places = placesOfQuantity(field);
  if (D(many).decimalPlaces() > places)
    return { problem: `This goes to ${places} decimals at most.` };
  const value = D(many).div(one).toDecimalPlaces(places);
  if (field.counts === 'rate' && value.isZero()) return { problem: 'A rate is above zero.' };
  return value.gte(tooManyFor(field))
    ? { problem: 'This number is too large.' }
    : { value: value.toFixed() };
}

/** A year no record of ours carries is a slip of the keyboard: a date field takes the year 0026. */
const plausibleYear = (iso: string): boolean => iso >= '1900-01-01' && iso < '2200-01-01';

export function readDate(typed: string, quarterEnd = false): TypedValue {
  const text = typed.trim();
  if (!isCalendarDate(text)) return { problem: 'Give the whole date.' };
  if (!plausibleYear(text)) return { problem: 'Check the year of this date.' };
  if (quarterEnd && !isQuarterEnd(text))
    return { problem: 'Give the last day of a quarter: Mar 31, Jun 30, Sep 30 or Dec 31.' };
  return { value: text };
}

function readWords(typed: string, most: number): TypedValue {
  const text = typed.trim();
  return text.length > most
    ? { problem: `This is too long: ${groupThousands(String(most))} characters at most.` }
    : { value: text };
}

/** What a field holds once typed: its value, a gap when it is empty, or what is wrong with it. */
export function readTyped(field: FieldType, typed: string): TypedValue {
  if (typed.trim() === '') return { value: null };
  switch (field.type) {
    case 'amount':
      return readAmount(typed, false);
    case 'signed':
      return readAmount(typed, true);
    case 'percent':
      return readPercent(typed);
    case 'multiple':
      return readMultiple(typed);
    case 'quantity':
      return readQuantity(field, typed);
    case 'count': {
      const value = plainNumber(typed.trim());
      return value === null || !/^\d{1,9}$/.test(value)
        ? { problem: 'Type a whole number, such as 3.' }
        : { value: D(value).toFixed() };
    }
    case 'year':
      return /^(?:19|20|21)\d{2}$/.test(typed.trim())
        ? { value: typed.trim() }
        : { problem: 'Type a year, such as 2024.' };
    case 'date':
      return readDate(typed);
    case 'quarter_end':
      return readDate(typed, true);
    case 'currency':
      return /^[A-Za-z]{3}$/.test(typed.trim())
        ? { value: typed.trim().toUpperCase() }
        : { problem: 'Type the three-letter code, such as USD.' };
    case 'country': {
      const code = countryOf(typed);
      return code === null
        ? { problem: 'Type a country by its name or its two-letter code, such as Germany or DE.' }
        : { value: code };
    }
    case 'email':
      return z.email().safeParse(typed.trim()).success
        ? { value: typed.trim() }
        : { problem: 'Type a whole email address.' };
    case 'name':
      return readWords(typed, MAX_NAME);
    case 'flag':
    case 'term':
    case 'text':
      return readWords(typed, MAX_TEXT);
  }
}

/** A decimal's digits with separators between the thousands, its decimals as they are. */
function withSeparators(value: string): string {
  const [whole = '0', fraction] = value.split('.');
  // "-0.50": the sign belongs to the figure, and the zero alone has none to group.
  return fraction === undefined ? groupThousands(whole) : `${groupThousands(whole)}.${fraction}`;
}

/** A value on record as the field shows it, ready to be typed over: the reverse of readTyped. */
export function asTyped(field: FieldType, value: string | null): string {
  if (value === null) return '';
  switch (field.type) {
    case 'amount':
    case 'signed': {
      const amount = D(value);
      return withSeparators(amount.toFixed(amount.isInteger() ? 0 : 2));
    }
    case 'percent':
      return D(value).times(100).toFixed();
    case 'multiple':
      return D(value).toFixed();
    case 'country':
      return countryNameOf(value);
    case 'quantity': {
      const figure = D(value);
      if (field.counts === 'ratio') return `${figure.toFixed()}:1`;
      const least = LEAST_PLACES[field.counts ?? 'shares'];
      return withSeparators(figure.toFixed(Math.max(least, figure.decimalPlaces())));
    }
    case 'text':
    case 'name':
    case 'count':
    case 'year':
    case 'date':
    case 'quarter_end':
    case 'currency':
    case 'flag':
    case 'term':
    case 'email':
      return value;
  }
}

/** What was typed, tidied once the person leaves the field: "12500000" becomes "12,500,000". */
export function tidied(field: FieldType, typed: string): string {
  const read = readTyped(field, typed);
  return 'problem' in read ? typed : asTyped(field, read.value);
}
