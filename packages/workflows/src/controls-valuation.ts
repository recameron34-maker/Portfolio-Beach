import { alignedQuarterEnd, isQuarterEnd } from '@pb/calc';

/*
 * The Locked marks of the latest quarter, written once for the Data health check of the API and
 * the static preview's count of it (docs/08 section 7, "Which mark is a quarter's"). A version
 * reports for the calendar quarter end it is dated within the tolerance of (`alignedQuarterEnd`,
 * `priorYearPeriodEndToleranceDays`), so a sponsor that closes its books a few days off the
 * quarter end counts in its quarter on every page.
 *
 * The valuation board counts by its own path: the API gives each row of the board the quarter its
 * period end reports for (`alignedQuarterEnd`), and the page opens on the latest quarter of them
 * (`latestQuarterOf`, the rule both share) and counts it (`periodCounts` of the board). Two tests
 * hold the two paths to one answer: the board's functions against this one on the same versions
 * (apps/web, the board's tests), and the API's two answers for three readers of the seeded book
 * (apps/api, the data pages' tests).
 */

/** A valuation version as the count reads it: its period end (YYYY-MM-DD) and its state. */
export interface DatedVersion {
  periodEnd: string;
  state: string;
}

export interface LatestQuarterMarks {
  /**
   * The latest quarter end a version dated on or before the as-of date reports for
   * (`latestQuarterOf`), which is the period the valuation board opens on; null when there is no
   * such version.
   */
  quarterEnd: string | null;
  /** The versions that report for that quarter, in any state. */
  versions: number;
  /** Those of them that are Locked. */
  locked: number;
}

const LOCKED = 'Locked';

/**
 * The period a page opens on, of those the marks report for: the latest quarter end. A mark dated
 * off every quarter end is a period of its own, a deal valued on the day it was bought for one.
 * It speaks for its own position and no other, so it is the period only where no mark reports for
 * a quarter end: otherwise one new deal leaves the whole quarter before it out of the count, and
 * every other position without a mark. ISO dates order as text.
 */
export function latestQuarterOf(periods: readonly string[]): string | null {
  const ends = periods.filter(isQuarterEnd);
  return (ends.length > 0 ? ends : [...periods]).sort().at(-1) ?? null;
}

/**
 * The latest quarter among the versions a reader reads and the Locked marks in it. A version
 * dated after the as-of date is not read: it is not known yet.
 */
export function latestQuarterMarks(
  versions: readonly DatedVersion[],
  asOf: string,
  toleranceDays: number,
): LatestQuarterMarks {
  const read = versions
    .filter(({ periodEnd }) => periodEnd <= asOf)
    .map(({ periodEnd, state }) => ({
      state,
      reportsFor: alignedQuarterEnd(periodEnd, toleranceDays),
    }));
  const quarterEnd = latestQuarterOf(read.map(({ reportsFor }) => reportsFor));
  const ofQuarter = read.filter(({ reportsFor }) => reportsFor === quarterEnd);
  return {
    quarterEnd,
    versions: ofQuarter.length,
    locked: ofQuarter.filter(({ state }) => state === LOCKED).length,
  };
}

/**
 * What a value dated on a day is the one value of (docs/18 section 1): the quarter the day reports
 * for; or the day alone when the position was sold on it, all of it or a part. That value says what
 * was owed and what was left from then on, so the quarter keeps its own beside it: a sale of the
 * third of July is no second value of June. The answer names the period and nothing else: two days
 * share a value when it is the same.
 */
export function periodOfValue(
  day: string,
  saleDays: ReadonlySet<string>,
  toleranceDays: number,
): string {
  return saleDays.has(day) ? `sale of ${day}` : alignedQuarterEnd(day, toleranceDays);
}
