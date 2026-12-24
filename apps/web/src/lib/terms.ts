import { D, addMonths, daysBetween } from '@pb/calc';
import type { FundTerms } from '@pb/contracts';
import { formatDate, plural } from './format.js';
import type { FileColumn } from './table-file.js';

/*
 * What a fund charges and when it, or one of our vehicles, stops investing and ends, in words. How
 * far off a day is counts from the date the page is shown for, never from the clock.
 */

/** How many months before its day an end is near enough to say how far off it is. */
const NEAR_MONTHS = 12;

/** How far off a day is: "in 5 months", "in 12 days", "today". Null for one that is not near. */
function untilWords(end: string, asOf: string): string | null {
  if (end > addMonths(asOf, NEAR_MONTHS)) return null;
  if (end === asOf) return 'today';
  let months = 0;
  while (addMonths(asOf, months + 1) <= end) months += 1;
  return `in ${months === 0 ? plural(daysBetween(asOf, end), 'day') : plural(months, 'month')}`;
}

/** "Term ends Mar 31, 2027, in 5 months", or that it ended. */
export function endWords(what: 'Investment period' | 'Term', end: string, asOf: string): string {
  if (end < asOf) return `${what} ended ${formatDate(end)}`;
  const until = untilWords(end, asOf);
  return `${what} ends ${formatDate(end)}${until === null ? '' : `, ${until}`}`;
}

/** When a vehicle or a fund stops investing and when it ends, of what is on record. */
export function fundEnds(
  { investmentPeriodEnd, termEnd }: Pick<FundTerms, 'investmentPeriodEnd' | 'termEnd'>,
  asOf: string,
): string[] {
  return [
    ...(investmentPeriodEnd === null
      ? []
      : [endWords('Investment period', investmentPeriodEnd, asOf)]),
    ...(termEnd === null ? [] : [endWords('Term', termEnd, asOf)]),
  ];
}

/** What a fund gives to pay a call, of what is on record, and when it stops investing and ends. */
export const fundDays = (terms: FundTerms, asOf: string): string[] => [
  ...(terms.noticeDays === null
    ? []
    : [`${plural(terms.noticeDays, 'business day')} to pay a call`]),
  ...fundEnds(terms, asOf),
];

/** The same in a file of a table, a column for each, under the words of a fund's record. */
export const termsColumns = <Row>(
  of: (row: Row) => FundTerms | null | undefined,
): FileColumn<Row>[] => [
  ['Management fee', 'percent', (row) => of(row)?.managementFee],
  ['Carried interest', 'percent', (row) => of(row)?.carriedInterest],
  ['Preferred return', 'percent', (row) => of(row)?.preferredReturn],
  ['Investment period end', 'day', (row) => of(row)?.investmentPeriodEnd],
  ['Term end', 'day', (row) => of(row)?.termEnd],
  ['Business days to pay a call', 'count', (row) => of(row)?.noticeDays],
];

/** A share with every decimal it was given: a fee of 1.75% is not one of 1.8%. */
const share = (value: string): string => `${D(value).mul('100').toFixed()}%`;

/** What a fund charges, of what is on record: "1.75% fee, 20% carry, 8% preferred return". Null when nothing is. */
export function chargesWords(terms: FundTerms): string | null {
  const parts = [
    ...(terms.managementFee === null ? [] : [`${share(terms.managementFee)} fee`]),
    ...(terms.carriedInterest === null ? [] : [`${share(terms.carriedInterest)} carry`]),
    ...(terms.preferredReturn === null ? [] : [`${share(terms.preferredReturn)} preferred return`]),
  ];
  return parts.length === 0 ? null : parts.join(', ');
}
