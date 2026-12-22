/*
 * How the cells of a holdings source become the text the rules read (decision 0034, Option A,
 * slice A3). A rule reads text and nothing is ever passed through a float, so everything here
 * works on the characters of a number as its source wrote it:
 *
 * - A number as a source writes it ("20000.0000", "1.5E+3") becomes a plain decimal, exactly.
 * - A number cell of a workbook is read to the 15 significant digits a spreadsheet keeps. A
 *   workbook stores every number in binary, so the sum a formula left in a cell can be stored as
 *   3703703.6699999999 where the sheet shows 3,703,703.67. The fifteen digits are the number the
 *   workbook holds; what lies past them is how it was stored.
 * - A date cell of a workbook is a day number under a date format. In the column that carries the
 *   as-of date it becomes that calendar day, counted from the day the workbook counts from.
 *
 * Whatever is not plainly one of these stays the text it was, and a rule reports it: nothing is
 * guessed. Nothing here reads a file or contacts anything.
 */

/** The digits a spreadsheet keeps of a number (Microsoft, "Floating-point arithmetic may give inaccurate result in Excel"). */
export const WORKBOOK_SIGNIFICANT_DIGITS = 15;

/** A number as JSON and SpreadsheetML write one: digits, an optional fraction, an optional exponent. */
const NUMBER = /^(-?)(\d+)(?:\.(\d+))?(?:[eE]([+-]?\d{1,4}))?$/;
/** The furthest a decimal point may sit from the digits of a number made plain: beyond it the text is left as it was. */
const MAX_POINT_SHIFT = 60;

/** The decimal digits of a whole number, one more. */
function increment(digits: string): string {
  const out = [...digits];
  for (let i = out.length - 1; i >= 0; i -= 1) {
    if (out[i] !== '9') {
      out[i] = String(Number(out[i]) + 1);
      return out.join('');
    }
    out[i] = '0';
  }
  return `1${out.join('')}`;
}

/**
 * A number as a plain decimal (a sign, digits, a point and digits), worked out from its
 * characters alone, or null when the text is not a number or lies too far from the point to
 * write out. With `significantDigits`, a number of more digits is rounded to that many, half away
 * from zero. A number that is already plain and within the digits asked for is returned as it
 * was written, zeros included.
 */
export function plainDecimalOf(text: string, significantDigits?: number): string | null {
  const match = NUMBER.exec(text);
  if (match === null) return null;
  const [, sign = '', whole = '', fraction = '', exponent] = match;
  const all = whole + fraction;
  const leading = all.length - all.replace(/^0+/, '').length;
  let digits = all.slice(leading);
  // Where the decimal point sits, counted from the first digit that is not a zero.
  let point = whole.length - leading + (exponent === undefined ? 0 : Number(exponent));
  const tooMany = significantDigits !== undefined && digits.length > significantDigits;
  if (exponent === undefined && !tooMany) return text;
  if (tooMany) {
    const kept = digits.slice(0, significantDigits);
    const roundsUp = (digits[significantDigits] ?? '0') >= '5';
    digits = roundsUp ? increment(kept) : kept;
    // 999 rounded up is 1000: one more digit before the point.
    if (digits.length > kept.length) point += 1;
  }
  let end = digits.length;
  while (end > 0 && digits[end - 1] === '0') end -= 1;
  digits = digits.slice(0, end);
  if (digits === '') return '0';
  if (point > MAX_POINT_SHIFT || point < -MAX_POINT_SHIFT) return null;
  let plain: string;
  if (point <= 0) plain = `0.${'0'.repeat(-point)}${digits}`;
  else if (point >= digits.length) plain = digits + '0'.repeat(point - digits.length);
  else plain = `${digits.slice(0, point)}.${digits.slice(point)}`;
  return sign + plain;
}

const MS_PER_DAY = 86_400_000;
/** Day 0 of the 1900 count as it runs from 1 March 1900 on: 30 December 1899. */
const EPOCH_1900 = Date.UTC(1899, 11, 30);
/** Day 0 of the 1904 count: 1 January 1904. */
const EPOCH_1904 = Date.UTC(1904, 0, 1);
/**
 * The first day number of the 1900 count read as a date: 1 March 1900. A spreadsheet counts a
 * 29 February 1900 that never was, so an earlier day number names no certain day.
 */
const FIRST_DAY_1900 = 61;
const LAST_DAY = Date.UTC(9999, 11, 31);

/**
 * The calendar day (YYYY-MM-DD) of a workbook's day number, or null when the text is not a whole
 * day number or names no day between 1 March 1900 (1 January 1904 in a workbook that counts from
 * 1904) and the year 9999. Whole numbers only: a day number with a time of day is not a date.
 */
export function dateOfDayNumber(text: string, date1904: boolean): string | null {
  if (!/^\d{1,7}$/.test(text)) return null;
  const day = Number(text);
  if (!date1904 && day < FIRST_DAY_1900) return null;
  const ms = (date1904 ? EPOCH_1904 : EPOCH_1900) + day * MS_PER_DAY;
  if (ms > LAST_DAY) return null;
  return new Date(ms).toISOString().slice(0, 10);
}

/**
 * The letters a number format itself is written in: its first section, with what it shows
 * literally taken out (quoted text, an escaped character, a bracketed colour, condition or
 * locale, a padding or fill character).
 */
export function formatLetters(code: string): string {
  let bare = '';
  for (let i = 0; i < code.length; i += 1) {
    const c = code[i] ?? '';
    if (c === '"') {
      const close = code.indexOf('"', i + 1);
      i = close < 0 ? code.length : close;
    } else if (c === '[') {
      const close = code.indexOf(']', i + 1);
      i = close < 0 ? code.length : close;
    } else if (c === '\\' || c === '_' || c === '*') i += 1;
    else if (c === ';') break;
    else bare += c;
  }
  return bare;
}

/**
 * Whether a number format shows a calendar day: its own letters hold a year or a day. A format of
 * hours and minutes alone, a number format and General do not, and neither does a format the
 * workbook names only by a number its reader has no code for (`@pb/xlsx` writes that one as
 * "numFmtId" and the number): what such a format shows is not known here, so its cell stays a
 * number.
 */
export function isDateFormat(code: string): boolean {
  if (/^numFmtId \d+$/.test(code)) return false;
  return /[yd]/i.test(formatLetters(code));
}

/** What a workbook says of one cell beside its text: what it holds, and the number format it is shown under. */
export interface HoldingsCellKind {
  kind: 'text' | 'number' | 'empty' | 'other';
  numberFormat: string;
}

/**
 * The text a rule reads for one cell of a workbook. `text` is the cell as the workbook stores it
 * and `cell` what the workbook says of it (undefined for a cell the sheet does not write). A cell
 * that is not a number is its text. A number cell is its number to fifteen significant digits,
 * except in the column that carries the as-of date (`as` is "date"), where a whole day number
 * under a date format is that day. A day number under no date format, or with a time of day,
 * stays a number, and the date rule reports it.
 */
export function holdingsCellText(
  text: string,
  cell: HoldingsCellKind | undefined,
  as: 'date' | 'other',
  date1904: boolean,
): string {
  if (cell?.kind !== 'number') return text;
  const stored = text.trim();
  if (as === 'date' && isDateFormat(cell.numberFormat)) {
    const day = dateOfDayNumber(stored, date1904);
    if (day !== null) return day;
  }
  return plainDecimalOf(stored, WORKBOOK_SIGNIFICANT_DIGITS) ?? text;
}
