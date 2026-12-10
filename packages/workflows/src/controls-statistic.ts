import { dateWords } from '@pb/calc';

/*
 * The rules of the approved statistics register (docs/18 section 21, decision 0031 D26 and "As
 * built: Group E, S29 and S30"), written once for the API and for the static preview's routes:
 * when a statistic has expired, the record the statistic machine reads for a command, which
 * statistic a report cites, and the register judged again at a package's approval. The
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

/** A statistic of the register as the citation rule reads it. */
export interface RegisterStatistic {
  id: string;
  name: string;
  /** The figure, as decimal text; a person never types it (decision 1). */
  value: string;
  unit: string;
  asOf: string;
  expiresAt: string;
  state: string;
}

/** A statistic as a report's content records it (decision 4). */
export interface CitedStatistic {
  id: string;
  name: string;
  value: string;
  unit: string;
  asOf: string;
  expiresAt: string;
}

/** A statistic as a report cites it, or the sentence that refuses the report, naming it. */
export type StatisticCitation = CitedStatistic | { refused: string };

/** A registry statistic's name in words, handed in by the caller from the registry. */
export type StatisticLabel = (name: string) => string;

const citedOf = ({
  id,
  name,
  value,
  unit,
  asOf,
  expiresAt,
}: RegisterStatistic): CitedStatistic => ({
  id,
  name,
  value,
  unit,
  asOf,
  expiresAt,
});

/**
 * The statistic a report cites for a period end (decision 2): the Approved statistic of the name
 * with the latest as-of date not after that day. None, or the latest expired on the clock's day,
 * refuses the report with a sentence naming it: an earlier statistic never stands in (rule 10).
 */
export function citeStatistic(
  register: readonly RegisterStatistic[],
  name: string,
  day: string,
  today: string,
  labelOf: StatisticLabel,
): StatisticCitation {
  const latest = register
    .filter((s) => s.name === name && s.state === 'Approved' && s.asOf <= day)
    .reduce<RegisterStatistic | null>(
      (best, s) => (best === null || s.asOf > best.asOf ? s : best),
      null,
    );
  const label = labelOf(name);
  if (latest === null)
    return {
      refused: `${label}: no Approved statistic is as of ${dateWords(day)} or an earlier day, so the package cannot cite it. Investor relations propose one and another person approves it first.`,
    };
  if (statisticExpired(latest.expiresAt, today))
    return {
      refused: `${label} as of ${dateWords(latest.asOf)} expired on ${dateWords(latest.expiresAt)}, so the package cannot cite it. Investor relations propose it again with a later expiry and another person approves it first.`,
    };
  return citedOf(latest);
}

/** A register read once, as generation is handed it: each statistic for a period end. */
export const statisticCiter =
  (register: readonly RegisterStatistic[], today: string, labelOf: StatisticLabel) =>
  (name: string, day: string): StatisticCitation =>
    citeStatistic(register, name, day, today, labelOf);

/**
 * The register judged again at a package's approval (decision 2, the M19 criterion): each
 * statistic the content cites must still be Approved and not expired on the clock's day, or the
 * approval is refused with a sentence naming it. A later statistic approved since does not
 * refuse: the package cites the one it was generated with.
 */
export function citedStatisticRefusals(
  cited: readonly CitedStatistic[],
  register: readonly RegisterStatistic[],
  today: string,
  labelOf: StatisticLabel,
): string[] {
  return cited.flatMap((c) => {
    const now = register.find((s) => s.id === c.id);
    const named = `${labelOf(c.name)} as of ${dateWords(c.asOf)}`;
    if (now?.state !== 'Approved')
      return [
        `${named} is no longer Approved: it was withdrawn after the package cited it. Send the package back and generate it again to cite the statistic approved now.`,
      ];
    if (statisticExpired(now.expiresAt, today))
      return [
        `${named} expired on ${dateWords(now.expiresAt)}, after the package cited it. Send the package back and generate it again to cite one that has not expired.`,
      ];
    return [];
  });
}
