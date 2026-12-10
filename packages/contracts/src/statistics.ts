import { compareIso } from '@pb/calc';
import { z } from 'zod';

/*
 * The approved statistics register (docs/04 M19, docs/18 section 21, decision 0031 D26 and "As
 * built: Group E, S29 and S30"). A statistic is a number a client document states about the
 * firm, such as how many co-investments it has completed. The register is closed: each statistic
 * is one entry here, a named and pure rule over the positions, and a person never types a value.
 * Proposing one names an entry and an as-of date, and its value is the rule's result at that
 * date, computed when it is proposed. The API passes the rule the rows it reads through
 * packages/db and the static preview passes its fixture rows, so both give the same value. Each
 * further statistic is one more entry, and a pull request.
 */

/** What a rule reads of a position: its kind, the day it was entered and whether a wall covers it. */
export interface StatisticPosition {
  dealType: string;
  entryDate: string;
  walled: boolean;
}

/** The units a statistic is stated in. */
export const STATISTIC_UNITS = ['count'] as const;
export type StatisticUnit = (typeof STATISTIC_UNITS)[number];

/** One entry of the register. */
export interface RegisteredStatistic {
  name: string;
  /** Names the rule and its version; each statistic keeps the code of the rule that computed it. */
  queryCode: string;
  /** How a page and a document name it, in a few plain words. */
  label: string;
  unit: StatisticUnit;
  /** The value at an as-of date, as a decimal string. */
  valueAt: (positions: readonly StatisticPosition[], asOf: string) => string;
}

/**
 * The co-investments completed by an as-of date: the positions of the co-investment kind entered
 * on or before it, held still or sold since. Only positions on no wall count, so the value is the
 * same whoever proposes it and a client document never counts a position behind a wall
 * (SEC-5.3).
 */
export function coInvestmentsCompleted(
  positions: readonly StatisticPosition[],
  asOf: string,
): string {
  const count = positions.filter(
    (p) =>
      p.dealType === 'deal_type.co_invest_equity' &&
      !p.walled &&
      compareIso(p.entryDate, asOf) <= 0,
  ).length;
  return String(count);
}

/** The register: every statistic a client document may cite, by name. */
export const STATISTIC_REGISTRY = {
  co_investments_completed: {
    name: 'co_investments_completed',
    queryCode: 'co_investments_completed_v1',
    label: 'Co-investments completed',
    unit: 'count',
    valueAt: coInvestmentsCompleted,
  },
} as const satisfies Record<string, RegisteredStatistic>;

export type StatisticName = keyof typeof STATISTIC_REGISTRY;
export const STATISTIC_NAMES = Object.keys(STATISTIC_REGISTRY) as StatisticName[];

/** A name of the register; any other name is refused. */
export const statisticName = z.enum(STATISTIC_NAMES as [StatisticName, ...StatisticName[]]);

/** The register's entry of that name, or null for a name outside the register. */
export function registeredStatistic(name: string): RegisteredStatistic | null {
  return Object.hasOwn(STATISTIC_REGISTRY, name) ? STATISTIC_REGISTRY[name as StatisticName] : null;
}
