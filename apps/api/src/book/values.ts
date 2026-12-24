import { z } from 'zod';
import { D, isCalendarDate } from '@pb/calc';
import type { BookFinding, BookKind, BookValues } from '@pb/contracts';
import {
  BOOK_KIND_SPECS,
  bookField,
  countryOf,
  normalizeName,
  opensAlone,
  placesOfQuantity,
  tooManyFor,
} from '@pb/validation';
import type { BookField, BookLists } from '@pb/validation';
import { isNotStated } from './model.js';

/*
 * Every value is checked once more before it is compared or written, whether a file's reader or a
 * form gave it: the record never holds a value its columns would cut, turn or refuse. A value that
 * does not pass becomes a gap with an error beside it, never the nearest thing to it.
 */

const MAX_TEXT = 4000;
const MAX_NAME = 300;
/** numeric(20,2) holds eighteen digits before the point. */
const AMOUNT = /^-?\d{1,18}(?:\.\d{1,2})?$/;
const NUMBER = /^-?\d{1,18}(?:\.\d{1,30})?$/;
/**
 * Characters no keyboard types into a field, and half a character (what a text cut in the middle
 * of one ends with): they come from a damaged file. Line breaks and tabs stay.
 */
// eslint-disable-next-line no-control-regex
const CONTROL = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f\ud800-\udfff]/u;
/** Those of them that no text of the database takes at all. */
// eslint-disable-next-line no-control-regex
const UNKEPT = /[\u0000\ud800-\udfff]/gu;
const FIRST_YEAR = 1980;
const LAST_YEAR = 2100;
const FIRST_DAY = '1950-01-01';
const LAST_DAY = '2100-12-31';
const email = z.email().max(200);

type Checked = { value: string } | { problem: string };

const amount = (text: string, signed: boolean): Checked => {
  if (!AMOUNT.test(text))
    return { problem: 'Write it in digits, to the cent at most, such as 1250000.50' };
  if (!signed && D(text).isNegative() && !D(text).isZero())
    return { problem: 'It cannot be negative' };
  return { value: D(text).toFixed(2) };
};

const number = (text: string, places: number, below: string, hint: string): Checked => {
  if (!NUMBER.test(text)) return { problem: hint };
  const value = D(text).toDecimalPlaces(places);
  if (value.abs().gte(below)) return { problem: 'It is too large to be right' };
  return { value: value.toFixed() };
};

const whole = (text: string, from: number, to: number, hint: string): Checked =>
  /^\d{1,9}$/.test(text) && Number(text) >= from && Number(text) <= to
    ? { value: String(Number(text)) }
    : { problem: hint };

const checkOf = (field: BookField, text: string, lists: BookLists): Checked => {
  switch (field.type) {
    case 'text':
      return text.length > MAX_TEXT
        ? { problem: `It is longer than ${MAX_TEXT} characters` }
        : { value: text };
    case 'name':
      if (text.length > MAX_NAME)
        return { problem: `It is longer than ${MAX_NAME} characters, too long for a name` };
      return normalizeName(text) === ''
        ? { problem: 'It holds no letter and no digit, so it names nothing' }
        : { value: text.replace(/\s+/g, ' ') };
    case 'amount':
      return amount(text, false);
    case 'signed':
      return amount(text, true);
    case 'percent':
      return number(text, 8, '10000', 'Write a share as a decimal: 0.125 is 12.5%');
    case 'multiple':
      return number(text, 6, '1000000', 'Write a multiple in digits: 1.8');
    case 'quantity': {
      const hint =
        field.counts === 'ratio' ? 'Write 2 for 2:1' : 'Write it in digits, such as 1250000';
      const kept = number(text, placesOfQuantity(field), tooManyFor(field), hint);
      return 'value' in kept && D(kept.value).isNegative()
        ? { problem: 'It cannot be negative' }
        : kept;
    }
    case 'count':
      return whole(text, 1, 1000, 'Write a whole number from 1 to 1000');
    case 'year':
      return whole(
        text,
        FIRST_YEAR,
        LAST_YEAR,
        `Write a year from ${FIRST_YEAR} to ${LAST_YEAR}, such as 2021`,
      );
    case 'date':
    case 'quarter_end':
      if (!isCalendarDate(text))
        return { problem: 'It is not a day of the calendar. Write it as 2026-09-30' };
      return text < FIRST_DAY || text > LAST_DAY
        ? { problem: 'The year does not look right' }
        : { value: text };
    case 'currency':
      return /^[A-Z]{3}$/.test(text)
        ? { value: text }
        : { problem: 'Write the three letters of the currency, such as USD' };
    case 'country':
      return countryOf(text) === text
        ? { value: text }
        : { problem: 'Write the two letters of the country, such as US' };
    case 'flag':
      return text === 'true' || text === 'false' ? { value: text } : { problem: 'Write yes or no' };
    case 'term': {
      const terms = lists.get(field.domain ?? '') ?? [];
      return terms.some((term) => term.code === text)
        ? { value: text }
        : { problem: `Choose one of: ${terms.map((term) => term.label).join(', ')}` };
    }
    case 'email':
      return email.safeParse(text).success
        ? { value: text.toLowerCase() }
        : { problem: 'It is not an email address' };
  }
};

const marked = (given: unknown): unknown => {
  if (typeof given === 'string') return given.replace(UNKEPT, '\ufffd');
  if (Array.isArray(given)) return given.map(marked);
  if (typeof given !== 'object' || given === null) return given;
  return Object.fromEntries(Object.entries(given).map(([key, held]) => [key, marked(held)]));
};

/**
 * What is said beside the values (a sheet's name, a heading, a reason) with the usual mark in the
 * place of what no database keeps, so one odd character never costs a whole file.
 */
export const legible = <T>(given: T): T => marked(given) as T;

export interface CheckedValues {
  /** Every field of the kind, null where nothing is given or what is given cannot be kept. */
  values: BookValues;
  findings: BookFinding[];
}

/** The values of one row, each as the record keeps it, with an error for each that it cannot keep. */
export const checkValues = (
  kind: BookKind,
  given: BookValues,
  lists: BookLists,
  cells: Readonly<Record<string, string>> = {},
): CheckedValues => {
  const { fields, label } = BOOK_KIND_SPECS[kind];
  return checkFields({ fields, of: label.toLowerCase() }, given, lists, cells);
};

/** The same for any set of fields; `of` is what they are the fields of. */
export function checkFields(
  { fields, of }: { fields: readonly BookField[]; of: string },
  given: BookValues,
  lists: BookLists,
  cells: Readonly<Record<string, string>> = {},
): CheckedValues {
  const values: BookValues = {};
  const findings: BookFinding[] = [];
  const refuse = (field: string, label: string, problem: string): void => {
    findings.push({
      code: 'value',
      severity: 'error',
      message: `${label}: ${problem}.`,
      field,
      cell: cells[field] ?? null,
    });
  };
  for (const key of Object.keys(given))
    if (!fields.some((field) => field.key === key) && given[key] !== null)
      refuse(key, key, `a ${of} has no such field`);
  for (const field of fields) {
    const text = given[field.key]?.trim() ?? '';
    values[field.key] = null;
    if (text === '' || (field.key === 'sponsor' && isNotStated(text))) continue;
    const checked: Checked = CONTROL.test(text)
      ? { problem: 'It holds characters that cannot be read. Type it again' }
      : checkOf(field, text, lists);
    if ('value' in checked) values[field.key] = checked.value;
    else refuse(field.key, field.label, checked.problem);
  }
  return { values, findings };
}

/** What is said of a field that has to be given and is not. */
export const fieldMissing = ({ key, label }: BookField): BookFinding => ({
  code: 'missing',
  severity: 'error',
  message: `${label} is missing.`,
  field: key,
  cell: null,
});

const labelsOf = (kind: BookKind, keys: readonly string[]): string => {
  const labels = keys.map((key) => (bookField(kind, key)?.label ?? key).toLowerCase());
  const last = labels.pop() ?? '';
  return labels.length === 0 ? last : `${labels.join(', ')} or ${last}`;
};

/**
 * What a row of a kind cannot do without and does not give. A field that already has an error is
 * not said to be missing as well, and an investment that is only opened needs no figure and no date.
 */
export function missingFrom(
  kind: BookKind,
  values: BookValues,
  said: readonly BookFinding[],
  isOpenedAlone = opensAlone,
): BookFinding[] {
  const spec = BOOK_KIND_SPECS[kind];
  const wrong = new Set(said.filter((f) => f.severity === 'error').map((f) => f.field));
  const absent = (key: string): boolean => (values[key] ?? null) === null;
  const findings: BookFinding[] = [];
  const isAlone = isOpenedAlone(kind, (key) => !absent(key) || wrong.has(key));
  for (const field of spec.fields) {
    const isNeeded = field.required === true && !(isAlone && field.key === 'asOf');
    if (isNeeded && absent(field.key) && !wrong.has(field.key)) findings.push(fieldMissing(field));
  }
  if (isAlone) return findings;
  for (const group of spec.oneOf ?? [])
    if (group.every((key) => absent(key) && !wrong.has(key)) && !wrong.has(null))
      findings.push({
        code: 'missing',
        severity: 'error',
        message: `Give at least one of: ${labelsOf(kind, group)}.`,
        field: null,
        cell: null,
      });
  return findings;
}
