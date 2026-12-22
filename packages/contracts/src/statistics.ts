import { compareIso, dateWords } from '@pb/calc';
import { z } from 'zod';
import * as s from './schemas.js';
import type { AppRole } from './schemas.js';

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
export const statisticUnit = z.enum(STATISTIC_UNITS);
export type StatisticUnit = z.infer<typeof statisticUnit>;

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

/**
 * A statistic's name in words: the register's label, or the name itself for one the register no
 * longer holds (stored content keeps what it cited and reads by its name).
 */
export const statisticLabel = (name: string): string => registeredStatistic(name)?.label ?? name;

/** Who reads the register (decision 0031, As built: Group E); anyone else gets 404 and sees no statistics. */
export const STATISTIC_READERS = [
  'investor_relations',
  'approver',
  'operations',
  'auditor',
] as const satisfies readonly AppRole[];

export const STATISTIC_STATES = ['Proposed', 'Approved', 'Withdrawn'] as const;
export const statisticState = z.enum(STATISTIC_STATES);
export type StatisticState = z.infer<typeof statisticState>;

/** A statistic of the register as its readers see it (docs/18 section 21). */
export const approvedStatistic = z
  .object({
    id: s.uuid,
    /** The register's name for it when it was proposed. */
    name: z.string(),
    queryCode: z.string(),
    value: s.decimalString,
    unit: statisticUnit,
    asOf: s.isoDate,
    /** The last day a document may cite it. */
    expiresAt: s.isoDate,
    state: statisticState,
    proposedBy: s.person,
    proposedAt: z.string(),
    approvedBy: s.person.nullable(),
    approvedAt: z.string().nullable(),
    withdrawnBy: s.person.nullable(),
    withdrawnAt: z.string().nullable(),
    withdrawReason: z.string().nullable(),
    rowVersion: z.number().int(),
  })
  .strict();
export type ApprovedStatistic = z.infer<typeof approvedStatistic>;

/**
 * The register, the newest as-of date first, with the clock's day it was read on: what a page
 * judges a statistic's expiry against and counts the expiry it offers from, never the browser's
 * own clock.
 */
export const statisticRegister = z
  .object({ asOf: s.isoDate, statistics: z.array(approvedStatistic) })
  .strict();
export type StatisticRegister = z.infer<typeof statisticRegister>;

/** A proposal names a statistic of the register, a quarter end and an expiry; the server computes the value. */
export const statisticProposalBody = z
  .object({ name: statisticName, asOf: s.quarterEndDate, expiresAt: s.isoDate })
  .strict();
export type StatisticProposalBody = z.infer<typeof statisticProposalBody>;

/** approve takes nothing; withdraw takes a reason. No command takes a value. */
export const statisticCommandBody = z.discriminatedUnion('command', [
  z.object({ command: z.literal('approve') }).strict(),
  z.object({ command: z.literal('withdraw'), reason: s.trimmedText(500).min(3) }).strict(),
]);
export type StatisticCommandBody = z.infer<typeof statisticCommandBody>;

/** The refusals the transition table does not word, once for the API and the static preview. */
export const STATISTIC_REFUSALS = {
  live: (name: string, asOf: string): string =>
    `${registeredStatistic(name)?.label ?? name} as of ${dateWords(asOf)} is already proposed or approved: an approver withdraws it before it is proposed again.`,
  undated: (name: string, asOf: string, count: string, most: string): string =>
    `${registeredStatistic(name)?.label ?? name} as of ${dateWords(asOf)} cannot be stated: ${count} are on record by that date, and it would be ${most} if every position with no investment date on record had been bought by then. Give those dates first.`,
  raced: 'The statistic was moved at the same time: read the register again.',
  notFound: 'Approved statistic not found',
} as const;
