import type { ReportDays } from '@pb/workflows';
import { configInteger } from '../common/definitions.js';
import { documentSettingsOf } from '../documents/settings.js';

/*
 * What My work and the calendar read of config/definitions.json (rule 9). Both say when a value, a
 * paper and a report to a client is due, so both read the days here.
 */

export interface WorkSettings {
  capitalActivity?: unknown;
  /** What the way to the committee needs (pipeline/settings.ts). */
  pipeline?: unknown;
  watchlist?: { missingValuationDays?: unknown };
  priorYearPeriodEndToleranceDays?: unknown;
  reporting?: { clientReportDueDays?: { quarter?: unknown; yearEnd?: unknown } };
}

export interface WorkDays {
  /** After a quarter ends, until the value of a position is due. */
  values: number;
  /** After a quarter ends, until the reports to clients are. */
  reports: ReportDays;
  /** How many days before a quarter end a period may close and still report for it. */
  tolerance: number;
  /** The longest that anything of a quarter may take. */
  longest: number;
}

export function workDaysOf(definitions: WorkSettings): WorkDays {
  const { expectedDueDaysAfterQuarterEnd, fundReportDueDays } = documentSettingsOf(definitions);
  const { fund, fundOfFunds } = fundReportDueDays;
  const due = definitions.reporting?.clientReportDueDays;
  const values = configInteger(
    definitions.watchlist?.missingValuationDays,
    'watchlist.missingValuationDays',
  );
  const reports = {
    quarter: configInteger(due?.quarter, 'reporting.clientReportDueDays.quarter'),
    yearEnd: configInteger(due?.yearEnd, 'reporting.clientReportDueDays.yearEnd'),
  };
  return {
    values,
    reports,
    tolerance: configInteger(
      definitions.priorYearPeriodEndToleranceDays,
      'priorYearPeriodEndToleranceDays',
    ),
    longest: Math.max(
      values,
      expectedDueDaysAfterQuarterEnd,
      ...[reports, fund, fundOfFunds].flatMap(({ quarter, yearEnd }) => [quarter, yearEnd]),
    ),
  };
}
