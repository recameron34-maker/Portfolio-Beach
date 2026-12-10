/*
 * The rules of the approved statistics register (docs/18 section 21, decision 0031 D26 and "As
 * built: Group E, S29 and S30"), written once for the API and for the static preview's routes:
 * when a statistic has expired, and the record the statistic machine reads for a command. The
 * database keeps the dates as well (migration 0037: a quarter end, and an expiry after it); this
 * is the check that answers with a sentence.
 */

/**
 * Whether a statistic has expired on a day: its expiry date is before that day, so it may still
 * be cited on the day itself. Dates are YYYY-MM-DD, which order as text.
 */
export const statisticExpired = (expiresAt: string, day: string): boolean => expiresAt < day;

/** The record keys the statistic machine reads (docs/18 section 21). */
export interface StatisticCommandRecord {
  /** Who proposed it; for a proposal, the person proposing. */
  proposedBy: string;
  asOf: string;
  expiresAt: string;
  /** The clock's day the command is taken on. */
  today: string;
}

/** A statistic as the machine reads it on the clock's day. */
export const statisticCommandRecord = (
  statistic: { proposedBy: string; asOf: string; expiresAt: string },
  today: string,
): StatisticCommandRecord => ({
  proposedBy: statistic.proposedBy,
  asOf: statistic.asOf,
  expiresAt: statistic.expiresAt,
  today,
});
