import { CalcError } from './decimal.js';

/**
 * Calendar dates as ISO strings (YYYY-MM-DD). All arithmetic is done on day numbers computed from
 * the civil calendar, so no JS Date or time zone is ever involved (docs/03 section 1).
 */
export type IsoDate = string;

/** The shape of an ISO date (four digits, two, two); whether it names a day is judged by the calendar below. */
export const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

export interface CivilDate {
  year: number;
  month: number;
  day: number;
}

/** The fields of a string of the ISO shape, not yet judged against the calendar; null for any other shape. */
function fieldsOf(iso: string): CivilDate | null {
  if (!ISO_DATE.test(iso)) return null;
  return {
    year: Number(iso.slice(0, 4)),
    month: Number(iso.slice(5, 7)),
    day: Number(iso.slice(8, 10)),
  };
}

/** True when the month and the day exist in that year (February 29 in a leap year only). */
function onCalendar(d: CivilDate): boolean {
  return d.month >= 1 && d.month <= 12 && d.day >= 1 && d.day <= daysInMonth(d.year, d.month);
}

export function parseIso(iso: IsoDate): CivilDate {
  const d = fieldsOf(iso);
  if (d === null) throw new CalcError(`invalid ISO date: ${iso}`, 'invalid_date');
  if (!onCalendar(d)) throw new CalcError(`invalid calendar date: ${iso}`, 'invalid_date');
  return d;
}

/**
 * True when a string names a day that exists on the calendar, never throwing: the ISO shape, a
 * month and a day within that year, and a year from 1 on (the calendar has no year 0, and neither
 * does the database). The one calendar check the contracts, the validators and the models share,
 * so a period end is judged the same way at every boundary (CLAUDE.md rule 7).
 */
export function isCalendarDate(value: string): boolean {
  const d = fieldsOf(value);
  return d !== null && d.year >= 1 && onCalendar(d);
}

/** True when a calendar date is the last day of a quarter (March 31, June 30, September 30 or December 31). */
export function isQuarterEnd(value: string): boolean {
  if (!isCalendarDate(value)) return false;
  const { year, month, day } = parseIso(value);
  return month % 3 === 0 && day === daysInMonth(year, month);
}

export function formatIso(d: CivilDate): IsoDate {
  const mm = String(d.month).padStart(2, '0');
  const dd = String(d.day).padStart(2, '0');
  return `${String(d.year).padStart(4, '0')}-${mm}-${dd}`;
}

export function isLeapYear(year: number): boolean {
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
}

export function daysInMonth(year: number, month: number): number {
  const table = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  if (month === 2 && isLeapYear(year)) return 29;
  return table[month - 1] ?? 31;
}

/** Days since 1970-01-01 (Howard Hinnant's days_from_civil). */
export function toDayNumber(iso: IsoDate): number {
  const { year, month, day } = parseIso(iso);
  const y = month <= 2 ? year - 1 : year;
  const era = Math.floor((y >= 0 ? y : y - 399) / 400);
  const yoe = y - era * 400;
  const mp = (month + 9) % 12;
  const doy = Math.floor((153 * mp + 2) / 5) + day - 1;
  const doe = yoe * 365 + Math.floor(yoe / 4) - Math.floor(yoe / 100) + doy;
  return era * 146097 + doe - 719468;
}

export function fromDayNumber(dayNumber: number): IsoDate {
  const z = dayNumber + 719468;
  const era = Math.floor((z >= 0 ? z : z - 146096) / 146097);
  const doe = z - era * 146097;
  const yoe = Math.floor(
    (doe - Math.floor(doe / 1460) + Math.floor(doe / 36524) - Math.floor(doe / 146096)) / 365,
  );
  const y = yoe + era * 400;
  const doy = doe - (365 * yoe + Math.floor(yoe / 4) - Math.floor(yoe / 100));
  const mp = Math.floor((5 * doy + 2) / 153);
  const day = doy - Math.floor((153 * mp + 2) / 5) + 1;
  const month = mp < 10 ? mp + 3 : mp - 9;
  return formatIso({ year: month <= 2 ? y + 1 : y, month, day });
}

/** b minus a in whole days (negative when b is earlier). */
export function daysBetween(a: IsoDate, b: IsoDate): number {
  return toDayNumber(b) - toDayNumber(a);
}

export function compareIso(a: IsoDate, b: IsoDate): number {
  return toDayNumber(a) - toDayNumber(b);
}

/** The later of two dates. */
export const laterOf = (a: IsoDate, b: IsoDate): IsoDate => (a > b ? a : b);
/** The earlier of two dates. */
export const earlierOf = (a: IsoDate, b: IsoDate): IsoDate => (a < b ? a : b);

export function addDays(iso: IsoDate, days: number): IsoDate {
  return fromDayNumber(toDayNumber(iso) + days);
}

/** Adds calendar months, clamping the day to the end of the target month (Jan 31 + 1 month = Feb 28/29). */
export function addMonths(iso: IsoDate, months: number): IsoDate {
  const d = parseIso(iso);
  const index = d.year * 12 + (d.month - 1) + months;
  const year = Math.floor(index / 12);
  const month = (index % 12) + 1;
  const day = Math.min(d.day, daysInMonth(year, month));
  return formatIso({ year, month, day });
}

export function addYears(iso: IsoDate, years: number): IsoDate {
  return addMonths(iso, years * 12);
}

const MONTH_WORDS = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
];

/**
 * A date in words, as a sentence, a page and a file print it (docs/06 section 3): 2025-03-31
 * gives "Mar 31, 2025". Throws on what is not a date on the calendar; it never prints a guess.
 */
export function dateWords(iso: IsoDate): string {
  const d = parseIso(iso);
  return `${MONTH_WORDS[d.month - 1] ?? ''} ${d.day}, ${d.year}`;
}

/** The calendar quarter a date falls in, in words: 2025-06-30 gives "Q2 2025". */
export function quarterWords(iso: IsoDate): string {
  return `Q${quarterOf(iso)} ${yearOf(iso)}`;
}

/** Calendar quarter (1 to 4) of a date. Fiscal calendars that differ are mapped before calling calc. */
export function quarterOf(iso: IsoDate): number {
  return Math.floor((parseIso(iso).month - 1) / 3) + 1;
}

export function yearOf(iso: IsoDate): number {
  return parseIso(iso).year;
}

const quarterEndOf = (year: number, month: number): IsoDate =>
  formatIso({ year, month, day: daysInMonth(year, month) });

/** The last day of the calendar quarter that contains a date: 2025-02-10 gives 2025-03-31. */
export function containingQuarterEnd(date: IsoDate): IsoDate {
  const { year, month } = parseIso(date);
  return quarterEndOf(year, Math.ceil(month / 3) * 3);
}

/** The end of the calendar quarter after the one containing a date: 2025-02-10 and 2025-03-31 give 2025-06-30. */
export function nextQuarterEnd(date: IsoDate): IsoDate {
  return containingQuarterEnd(addMonths(date, 3));
}

/** The calendar quarter end on or before a date. */
export function latestQuarterEndOnOrBefore(date: IsoDate): IsoDate {
  const { year, month } = parseIso(date);
  const endMonth = Math.ceil(month / 3) * 3;
  const candidate = quarterEndOf(year, endMonth);
  if (candidate <= date) return candidate;
  return endMonth === 3 ? quarterEndOf(year - 1, 12) : quarterEndOf(year, endMonth - 3);
}

/**
 * The calendar quarter end a period end reports for: the nearest quarter end when the period end
 * is within toleranceDays of it (a sponsor that closes its books a few days early, the tolerance of
 * the prior-year match in docs/08 section 5), otherwise the period end as reported.
 */
export function alignedQuarterEnd(periodEnd: IsoDate, toleranceDays: number): IsoDate {
  const floor = latestQuarterEndOnOrBefore(periodEnd);
  if (floor === periodEnd) return periodEnd;
  const { year, month } = parseIso(floor);
  const ceil = month === 12 ? quarterEndOf(year + 1, 3) : quarterEndOf(year, month + 3);
  const toFloor = daysBetween(floor, periodEnd);
  const toCeil = daysBetween(periodEnd, ceil);
  const nearest = toFloor <= toCeil ? floor : ceil;
  return Math.min(toFloor, toCeil) <= toleranceDays ? nearest : periodEnd;
}
