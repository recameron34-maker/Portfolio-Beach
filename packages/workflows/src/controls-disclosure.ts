/*
 * The rules of the disclosure library (docs/18 section 20, decision 0031 D25), written once for
 * the API and for the static preview's routes when they come (slice S28): the next version number
 * of a code, when a version is in effect, which other version of its code shares a day with it,
 * the placeholders a text holds, and the record the disclosure machine reads for a command. The
 * database keeps the rule of one version a day as well (migration 0034); this is the check that
 * answers with a sentence.
 */

/** A version of a code as the rules read it: its dates and its state. Dates are YYYY-MM-DD. */
export interface DisclosureVersionDates {
  id: string;
  version: number;
  state: 'Draft' | 'Approved' | 'Retired';
  effectiveFrom: string;
  /** The last day it is in effect, set by a retirement; null while it has no end. */
  effectiveTo: string | null;
}

/** The record keys the disclosure machine reads (docs/18 section 20). */
export interface DisclosureCommandRecord {
  origin: string;
  writtenBy: string | null;
  /** The first other version of the code in effect on a day of this one, or null. */
  clashingVersion: number | null;
  effectiveFrom: string;
  /** The end date a retirement names; null for any other command. */
  endDate: string | null;
}

/** The day after every date the library holds: a span with no end runs to it. */
const NO_END = '9999-12-31';

/** The next version number of a code: one more than the highest it holds, or 1 for a code with none. */
export function nextDisclosureVersion(versions: readonly { version: number }[]): number {
  return versions.reduce((highest, v) => Math.max(highest, v.version), 0) + 1;
}

/** Whether two spans of days share a day, both ends included. ISO dates order as text. */
const shareADay = (
  a: { effectiveFrom: string; effectiveTo: string | null },
  b: { effectiveFrom: string; effectiveTo: string | null },
): boolean =>
  a.effectiveFrom <= (b.effectiveTo ?? NO_END) && b.effectiveFrom <= (a.effectiveTo ?? NO_END);

/** Approved and Retired versions are in effect for their dates; a Draft is in effect on no day. */
const counts = (v: DisclosureVersionDates): boolean => v.state !== 'Draft';

/**
 * The first version, by number, among the versions of a code other than the candidate, that is
 * Approved or Retired and in effect on one of the candidate's days; null when there is none. A
 * candidate with no end runs on, as a Draft does once it is approved.
 */
export function disclosureClash(
  candidate: { id: string; effectiveFrom: string; effectiveTo: string | null },
  versions: readonly DisclosureVersionDates[],
): number | null {
  const clashing = versions
    .filter((v) => v.id !== candidate.id && counts(v) && shareADay(v, candidate))
    .map((v) => v.version);
  return clashing.length === 0 ? null : Math.min(...clashing);
}

/** The version of a code in effect on a day: Approved or Retired, with the day within its dates. */
export function disclosureInEffect<V extends DisclosureVersionDates>(
  versions: readonly V[],
  day: string,
): V | null {
  return (
    versions.find((v) => counts(v) && shareADay(v, { effectiveFrom: day, effectiveTo: day })) ??
    null
  );
}

/** The placeholders a text holds, such as {markDate}, as often as it holds them, sorted. */
export function disclosurePlaceholders(text: string): string[] {
  return [...text.matchAll(/\{([A-Za-z][A-Za-z0-9]*)\}/g)].map((m) => m[1] ?? '').sort();
}

/**
 * The record of a version as the machine reads it for approve or retire: its origin and author,
 * the first other version of its code that would share a day with it once it is Approved with no
 * end (the versions of its code may include the version itself), its first day, and the end date
 * a retirement names.
 */
export function disclosureCommandRecord(
  target: DisclosureVersionDates & { origin: string; writtenBy: string | null },
  versions: readonly DisclosureVersionDates[],
  endDate: string | null = null,
): DisclosureCommandRecord {
  return {
    origin: target.origin,
    writtenBy: target.writtenBy,
    clashingVersion: disclosureClash(
      { id: target.id, effectiveFrom: target.effectiveFrom, effectiveTo: null },
      versions,
    ),
    effectiveFrom: target.effectiveFrom,
    endDate,
  };
}
