import { addDays, daysBetween, latestQuarterEndOnOrBefore, previousQuarterEnd } from '@pb/calc';
import { FUND_COMMITMENT_DEAL_TYPE } from './controls-suggestion.js';

/*
 * What is late, judged by the quarter that is due (docs/04 M9, decision 0041 D15). Companies and
 * funds report by quarter, so the age of the newest figures says nothing by itself: 83 days after
 * the quarter end there is nothing newer to have. A quarter is due a set number of days after it
 * ends (config `watchlist.missingFinancialsDays` and `watchlist.missingValuationDays`), and a
 * position is late when the newest quarter on record is older than the one that is due.
 *
 * Written once for the watchlist and the Data health check of the API. It is a rule about what a
 * person should look at and works out no figure of docs/08, so it sits with the control rules and
 * has no Python twin. Two other places judge a date on purpose by another question and do not
 * call it: the document tracker asks whether a report has arrived (config `documents`), and a
 * report or a package asks whether a value is for its own quarter (docs/08 section 7).
 */

/** The quarter that is due on a day. */
export interface DueQuarter {
  /** The latest quarter end whose figures are expected by that day. */
  quarterEnd: string;
  /** The day they were expected from: the quarter end plus the days allowed. */
  since: string;
  /** The days allowed after a quarter ends. */
  days: number;
}

/** The latest quarter end at least `days` days before a day, and since when it has been due. */
export function dueQuarter(asOf: string, days: number): DueQuarter {
  const quarterEnd = latestQuarterEndOnOrBefore(addDays(asOf, -days));
  return { quarterEnd, since: addDays(quarterEnd, days), days };
}

/** What a position owes by quarter, and the newest of it on record. */
export interface QuarterlyRecord {
  /** `valuation`: the value of our holding. `financials`: the figures of the company or the loan. */
  item: 'valuation' | 'financials';
  dealType: string;
  /**
   * The day the position was entered, as a person or a file gave it; null while nobody has. The
   * first day the record knows of shows only that it was held by then, so it excuses no quarter.
   */
  entryDate: string | null;
  /** The period end of the newest one on record on or before the as-of date; null with none. */
  newest: string | null;
}

/**
 * - `on_time`: the quarter that is due is on record, or a newer one.
 * - `late`: it is owed, and the newest on record is for an older quarter.
 * - `none_on_record`: it is owed and there is nothing at all: a gap in what we hold, not a delay.
 * - `not_owed`: nothing is asked of the position for that quarter.
 */
export type QuarterlyStanding = 'on_time' | 'late' | 'none_on_record' | 'not_owed';

/**
 * Whether a position owes something for the quarter that is due. A value is asked for from the
 * first quarter end the position was held on, because the NAV of that day counts it. Figures are
 * asked for from the first full quarter it was held, the usual term of a reporting covenant. A
 * fund commitment has a value and no figures of a company.
 */
function owes({ item, dealType, entryDate }: QuarterlyRecord, quarterEnd: string): boolean {
  if (item === 'financials' && dealType === FUND_COMMITMENT_DEAL_TYPE) return false;
  if (entryDate === null) return true;
  const from = item === 'valuation' ? quarterEnd : addDays(previousQuarterEnd(quarterEnd), 1);
  return entryDate <= from;
}

/**
 * How a position stands to the quarter that is due. A period end up to `toleranceDays` before the
 * quarter end reports for that quarter (`priorYearPeriodEndToleranceDays`), so a sponsor that
 * closes its books a few days early is on time. ISO dates order as text.
 */
export function quarterlyStanding(
  record: QuarterlyRecord,
  due: DueQuarter,
  toleranceDays: number,
): QuarterlyStanding {
  const { newest } = record;
  if (newest !== null && daysBetween(newest, due.quarterEnd) <= toleranceDays) return 'on_time';
  if (!owes(record, due.quarterEnd)) return 'not_owed';
  return newest === null ? 'none_on_record' : 'late';
}
