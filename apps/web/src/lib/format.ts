import { conversionRatioWords, D, dayIn } from '@pb/calc';
import type { Decimal } from '@pb/calc';
import { DECIMAL_PATTERN } from '@pb/contracts';
import { listCodeWords } from '@pb/report-engine';
import brand from '../../../../config/brand.json' with { type: 'json' };
import { zoneOfPerson } from './day.js';

/** Display rules from docs/06 section 3. Inputs are decimal strings or null; null renders the missing placeholder. */
export const MISSING: string = brand.missingValue;

/**
 * A formatted figure with its sign in front: "+$5.0M", "-7.2%". One that rounds to nothing
 * carries none ("+0.0%" would claim a direction the figure does not show), and the placeholder
 * stays the placeholder. Every signed figure on a page goes through here, so one page has one rule.
 */
export function withSign(text: string): string {
  if (text === MISSING) return text;
  if (!/[1-9]/.test(text)) return text.replace(/^-/, '');
  return text.startsWith('-') ? text : `+${text}`;
}

/** Words that begin a line, for the middle of a sentence. */
export const lowerFirst = (text: string): string => text.charAt(0).toLowerCase() + text.slice(1);
/** Words of the middle of a sentence, to begin a line. */
export const upperFirst = (text: string): string => text.charAt(0).toUpperCase() + text.slice(1);

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** Text that is a number as that number, digit for digit; null for a gap and for other text. */
function numberIn(value: string | null | undefined): Decimal | null {
  const text = value?.trim() ?? '';
  return text === '' || !Number.isFinite(Number(text)) ? null : D(text);
}

/**
 * A whole number's digits in groups of three: "1234567" is "1,234,567", a minus sign stays in
 * front. Text that is not a whole number (an exponent, say) is returned as it came. Built in one
 * pass over the digits, so the time taken grows with their number and no faster.
 */
export function groupThousands(whole: string): string {
  const sign = whole.startsWith('-') ? '-' : '';
  const digits = whole.slice(sign.length);
  if (!/^\d+$/.test(digits)) return whole;
  let grouped = '';
  for (let i = 0; i < digits.length; i += 1) {
    if (i > 0 && (digits.length - i) % 3 === 0) grouped += ',';
    grouped += digits.charAt(i);
  }
  return sign + grouped;
}

/**
 * A figure to the places asked, half away from zero (docs/08 section 1), its thousands grouped.
 * Rounded from its digits and never through a float: 1.005 is a little less than itself there,
 * and would lose its half. One that rounds to nothing carries no sign.
 */
function withGrouping(figure: Decimal, places: number): string {
  const rounded = figure.toDecimalPlaces(places);
  const fixed = (rounded.isZero() ? rounded.abs() : rounded).toFixed(places);
  const [whole = '0', frac] = fixed.split('.');
  const grouped = groupThousands(whole);
  return frac === undefined ? grouped : `${grouped}.${frac}`;
}

/** Dollars as $M: the sign in front, the figure grouped, to the places asked. */
function moneyM(value: string | null | undefined, places: number): string {
  const figure = numberIn(value);
  if (figure === null) return MISSING;
  const sign = figure.lt(0) ? '-' : '';
  return `${sign}$${withGrouping(figure.abs().div(1_000_000), places)}M`;
}

/** Dollars as $M with one decimal: 12,345,678.90 -> "$12.3M". */
export function formatMoneyM(value: string | null | undefined): string {
  return moneyM(value, 1);
}

/**
 * Dollars as $M with two decimals: 7,831,632.54 -> "$7.83M". For a sentence that sets two close
 * figures side by side, where one decimal would show them as the same number; tables keep one.
 */
export function formatMoneyM2(value: string | null | undefined): string {
  return moneyM(value, 2);
}

/**
 * Dollars in full to the whole dollar: 21,632.54 -> "$21,633". For a difference too small to
 * read in millions. An amount that rounds to nothing carries no sign.
 */
export function formatWholeDollars(value: string | null | undefined): string {
  const figure = numberIn(value);
  if (figure === null) return MISSING;
  const whole = withGrouping(figure.abs(), 0);
  return `${figure.lt(0) && /[1-9]/.test(whole) ? '-' : ''}$${whole}`;
}

/** A string of digits plus one: "199" is "200", "999" is "1000". One pass from the last digit. */
function addOne(digits: string): string {
  let out = '';
  let carry = true;
  for (let i = digits.length - 1; i >= 0; i -= 1) {
    const digit: number = digits.charCodeAt(i) - 48 + (carry ? 1 : 0);
    carry = digit === 10;
    out = String(carry ? 0 : digit) + out;
  }
  return carry ? `1${out}` : out;
}

/** Digits without the zeros in front of them; the last digit stays when every one is a zero. */
function withoutLeadingZeros(digits: string): string {
  let start = 0;
  while (start < digits.length - 1 && digits.charAt(start) === '0') start += 1;
  return digits.slice(start);
}

/**
 * Dollars in full to the cent: 12,450,950.25 -> "$12,450,950.25". For figures that are compared
 * with each other, such as what a report check expected and what it found, where a rounded
 * million would hide the very difference the check is about. Worked from the digits of the
 * decimal string and never through a float, so an amount of any size keeps every digit. More
 * places than cents round half away from zero; an amount that rounds to nothing carries no sign.
 */
export function formatUsdExact(value: string | null | undefined): string {
  if (value === null || value === undefined || !DECIMAL_PATTERN.test(value)) return MISSING;
  const negative = value.startsWith('-');
  const [whole = '0', fraction = ''] = (negative ? value.slice(1) : value).split('.');
  // The amount in cents as digits, and one cent more when the third place is five or above.
  const truncated = whole + fraction.padEnd(2, '0').slice(0, 2);
  const rounded = fraction.charAt(2) >= '5' ? addOne(truncated) : truncated;
  const cents = withoutLeadingZeros(rounded).padStart(3, '0');
  const text = `$${groupThousands(cents.slice(0, -2))}.${cents.slice(-2)}`;
  return negative && /[1-9]/.test(cents) ? `-${text}` : text;
}

/** A decimal string as a figure to write out; null for a gap, and for what is no figure. */
const figureOf = (value: string | null | undefined): Decimal | null =>
  value === null || value === undefined || !DECIMAL_PATTERN.test(value) ? null : D(value);

/**
 * A figure of a share: its thousands grouped, with `least` decimals and up to four when it has
 * more. One too small to show in four is written in full: nothing is not what it is.
 */
function ofAShare(figure: Decimal, least: number): string {
  const four = figure.toDecimalPlaces(4);
  const [whole = '0', fraction = ''] = (four.isZero() ? figure : four).toFixed().split('.');
  const decimals = fraction.padEnd(least, '0');
  return groupThousands(whole) + (decimals === '' ? '' : `.${decimals}`);
}

/** Dollars a share: cents, and up to four places when it has more: "$25.00", "$9.0909". */
export function formatPerShare(value: string | null | undefined): string {
  const figure = figureOf(value);
  if (figure === null) return MISSING;
  return `${figure.isNegative() && !figure.isZero() ? '-' : ''}$${ofAShare(figure.abs(), 2)}`;
}

/** A number of shares in full: "1,250,000", and four places at most of a fraction: "250.5". */
export function formatShares(value: string | null | undefined): string {
  const figure = figureOf(value);
  return figure === null ? MISSING : ofAShare(figure, 0);
}

/** A preference or its cap: "1.0x", "1.5x", and "1.25x" when the second place says something. */
export function formatPreference(value: string | null | undefined): string {
  const figure = figureOf(value);
  if (figure === null) return MISSING;
  return `${figure.toFixed(Math.min(2, Math.max(1, figure.decimalPlaces())))}x`;
}

/** The shares one share converts into: "2:1" when whole, else to four places: "1.0870:1". */
export function formatRatio(value: string | null | undefined): string {
  const figure = figureOf(value);
  return figure === null ? MISSING : conversionRatioWords(figure);
}

/**
 * What a formatter wrote with a dollar sign, in the currency the amounts are in: dollars as they
 * are, any other currency with its code in place of the sign ("$21,633" is "EUR 21,633"). For one
 * amount, or a whole sentence about the amounts of one record, with what it says of a dollar of
 * them ("a dollar of face value" is "1 EUR of face value"). No figure is ever converted here.
 */
export const inItsCurrency = (text: string, currency: string): string =>
  currency === 'USD'
    ? text
    : text.replaceAll('$', `${currency} `).replaceAll('a dollar of', `1 ${currency} of`);

/** formatMoneyM for an amount in its own currency: "$2.5M", "EUR 2.5M". */
export const formatMoneyMIn = (value: string | null | undefined, currency: string): string =>
  inItsCurrency(formatMoneyM(value), currency);

/**
 * $M label for a number the chart kit hands back (axis tooltips and table twins). The number is
 * the API's decimal string passed through Number for geometry, never the result of arithmetic.
 */
export function moneyLabel(value: number): string {
  return formatMoneyM(value.toFixed(2));
}

/** MOIC with two decimals and an "x". */
export function formatMoic(value: string | null | undefined): string {
  const figure = numberIn(value);
  return figure === null ? MISSING : `${withGrouping(figure, 2)}x`;
}

/** Multiples (EV/EBITDA, leverage, coverage) with one decimal and an "x". */
export function formatMultiple(value: string | null | undefined): string {
  const figure = numberIn(value);
  return figure === null ? MISSING : `${withGrouping(figure, 1)}x`;
}

/** Rates as percentages: IRR one decimal; yields and spreads two decimals (docs/06). */
export function formatPct(value: string | null | undefined, places = 1): string {
  const figure = numberIn(value);
  return figure === null ? MISSING : `${withGrouping(figure.times(100), places)}%`;
}

/** "Jan 15, 2026" from an ISO date, with no time zone involved. */
export function formatDate(iso: string | null | undefined): string {
  if (iso === null || iso === undefined) return MISSING;
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (!m) return MISSING;
  return `${MONTHS[Number(m[2]) - 1] ?? '?'} ${Number(m[3])}, ${m[1]}`;
}

/** "January 2026" for investment dates. */
export function formatMonthYear(iso: string | null | undefined): string {
  if (iso === null || iso === undefined) return MISSING;
  const m = /^(\d{4})-(\d{2})-\d{2}$/.exec(iso);
  if (!m) return MISSING;
  const long = [
    'January',
    'February',
    'March',
    'April',
    'May',
    'June',
    'July',
    'August',
    'September',
    'October',
    'November',
    'December',
  ];
  return `${long[Number(m[2]) - 1] ?? '?'} ${m[1]}`;
}

/**
 * "Jun 2025" for chart axes, where full month names run into each other at phone width. The
 * missing placeholder for anything that is not an ISO date with a real month.
 */
export function formatMonthYearShort(iso: string | null | undefined): string {
  if (iso === null || iso === undefined) return MISSING;
  const m = /^(\d{4})-(\d{2})-\d{2}$/.exec(iso);
  const month = m === null ? undefined : MONTHS[Number(m[2]) - 1];
  return m === null || month === undefined ? MISSING : `${month} ${m[1]}`;
}

/**
 * "Q2 2025" from a quarter-end date ("2025-06-30"): the calendar quarter it falls in. Short enough
 * that every tick of a quarterly chart stays readable at phone width; the missing placeholder when
 * the value is not an ISO date with a real month.
 */
export function formatQuarter(iso: string | null | undefined): string {
  if (iso === null || iso === undefined) return MISSING;
  const m = /^(\d{4})-(\d{2})-\d{2}$/.exec(iso);
  const month = Number(m?.[2]);
  if (m === null || !(month >= 1 && month <= 12)) return MISSING;
  return `Q${Math.ceil(month / 3)} ${m[1]}`;
}

/** "2.0 years" from the API's holding period in years (docs/08 section 2); the missing placeholder for null. */
export function formatYears(value: string | null | undefined): string {
  if (value === null || value === undefined || !DECIMAL_PATTERN.test(value)) return MISSING;
  return `${Number(value).toFixed(1)} years`;
}

/** "1 quarter", "3 quarters": a count with its noun, plural by adding s. */
export function plural(n: number, noun: string): string {
  return `${n} ${noun}${n === 1 ? '' : 's'}`;
}

/** "A", "A and B", "A, B and C". */
export function joinList(items: readonly string[]): string {
  if (items.length <= 1) return items[0] ?? '';
  return `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}`;
}

/** Labels from GET /api/v1/taxonomy, registered once by the app shell (useTaxonomyLabels). */
const TAXONOMY_LABELS = new Map<string, string>();

export function registerTaxonomyLabels(terms: Iterable<{ code: string; label: string }>): void {
  for (const t of terms) TAXONOMY_LABELS.set(t.code, t.label);
}

/** Test helper: forget the registered labels. */
export function clearTaxonomyLabels(): void {
  TAXONOMY_LABELS.clear();
}

/**
 * Taxonomy codes ("deal_type.co_invest_equity") to labels for display: the taxonomy's own label
 * when the shell has loaded it, otherwise one generated from the code.
 */
export function labelOf(code: string | null | undefined): string {
  if (code === null || code === undefined) return MISSING;
  const known = TAXONOMY_LABELS.get(code);
  if (known !== undefined) return known;
  // The words a file prints for a code with no label of its own (rule 7: one home).
  return listCodeWords(code);
}

/** IRR display per docs/06 and docs/08: short holds and multiple roots show NM, never a misleading number. */
export function irrDisplay(row: { grossIrr: string | null; irrFlag: string | null }): string {
  if (row.irrFlag === 'short_period' || row.irrFlag === 'multiple_irr') return 'NM';
  return formatPct(row.grossIrr);
}

/** What tells the time of day in each zone: made once, for a list asks for the time of many moments. */
const clocks = new Map<string, Intl.DateTimeFormat>();
function clockIn(zone: string): Intl.DateTimeFormat {
  const kept = clocks.get(zone);
  if (kept !== undefined) return kept;
  const made = new Intl.DateTimeFormat('en-US', {
    timeZone: zone,
    hourCycle: 'h23',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    timeZoneName: 'short',
  });
  clocks.set(zone, made);
  return made;
}

/**
 * "Jun 30, 2025 07:00:00 CDT" from a moment: its day and time where the person is, and the name of
 * that zone, without which a time says nothing to anybody elsewhere (decision 0041, D47). What
 * people in several places read against each other is told in UTC. Text that names no moment stays
 * as it is written.
 */
export function formatDateTime(moment: string, zone = zoneOfPerson()): string {
  try {
    const day = dayIn(moment, zone);
    // A date has no time of day.
    return day === moment ? moment : `${formatDate(day)} ${clockIn(zone).format(new Date(moment))}`;
  } catch {
    return moment;
  }
}
