import { alignedQuarterEnd } from '@pb/calc';

/*
 * The Locked marks of the latest quarter, written once for the Data health check of the API and
 * the static preview's count of it (docs/08 section 7, "Which mark is a quarter's"). A version
 * reports for the calendar quarter end it is dated within the tolerance of (`alignedQuarterEnd`,
 * `priorYearPeriodEndToleranceDays`), so a sponsor that closes its books a few days off the
 * quarter end counts in its quarter on every page.
 *
 * The valuation board reads the same alignment by its own path and does not call this function:
 * the API gives each row of the board the quarter its period end reports for
 * (`alignedQuarterEnd`), and the page opens on the latest of them and counts it (`latestFirst`
 * and `periodCounts` of the board). Two tests hold the two paths to one answer: the board's
 * functions against this one on the same versions (apps/web, the board's tests), and the API's
 * two answers for three readers of the seeded book (apps/api, the data pages' tests).
 */

/** A valuation version as the count reads it: its period end (YYYY-MM-DD) and its state. */
export interface DatedVersion {
  periodEnd: string;
  state: string;
}

export interface LatestQuarterMarks {
  /**
   * The latest quarter end a version dated on or before the as-of date reports for, which is the
   * period the valuation board opens on; null when there is no such version.
   */
  quarterEnd: string | null;
  /** The versions that report for that quarter, in any state. */
  versions: number;
  /** Those of them that are Locked. */
  locked: number;
}

const LOCKED = 'Locked';

/**
 * The latest quarter among the versions a reader reads and the Locked marks in it. A version
 * dated after the as-of date is not read: it is not known yet. ISO dates order as text.
 */
export function latestQuarterMarks(
  versions: readonly DatedVersion[],
  asOf: string,
  toleranceDays: number,
): LatestQuarterMarks {
  let quarterEnd: string | null = null;
  let count = 0;
  let locked = 0;
  for (const version of versions) {
    if (version.periodEnd > asOf) continue;
    const reportsFor = alignedQuarterEnd(version.periodEnd, toleranceDays);
    if (quarterEnd === null || reportsFor > quarterEnd) {
      quarterEnd = reportsFor;
      count = 0;
      locked = 0;
    }
    if (reportsFor !== quarterEnd) continue;
    count += 1;
    if (version.state === LOCKED) locked += 1;
  }
  return { quarterEnd, versions: count, locked };
}
