import { dateWords } from '@pb/calc';

/*
 * The rules of the disclosure library (docs/18 section 20, decision 0031 D25), written once for
 * the API and for the static preview's routes: the next version number of a code, when a version
 * is in effect, which other version of its code shares a day with it, the placeholders a text
 * holds, the record the disclosure machine reads for a command, and the version a report cites.
 * The database keeps the rule of one version a day as well (migration 0034); this is the check
 * that answers with a sentence.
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

/** The days of a version in effect: its first day, and its last once it is retired (null while it has no end). */
export interface DisclosureSpan {
  effectiveFrom: string;
  effectiveTo: string | null;
}

/** The record keys the disclosure machine reads (docs/18 section 20). */
export interface DisclosureCommandRecord {
  origin: string;
  writtenBy: string | null;
  /** The first other version of the code in effect on a day of this one, or null. */
  clashingVersion: number | null;
  /** The days of that version, for the sentence that refuses the approval; null with none. */
  clashingSpan: DisclosureSpan | null;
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
export function disclosureClashingVersion<V extends DisclosureVersionDates>(
  candidate: { id: string; effectiveFrom: string; effectiveTo: string | null },
  versions: readonly V[],
): V | null {
  return versions
    .filter((v) => v.id !== candidate.id && counts(v) && shareADay(v, candidate))
    .reduce<V | null>(
      (first, v) => (first === null || v.version < first.version ? v : first),
      null,
    );
}

/** The number of that version (disclosureClashingVersion), or null when there is none. */
export function disclosureClash(
  candidate: { id: string; effectiveFrom: string; effectiveTo: string | null },
  versions: readonly DisclosureVersionDates[],
): number | null {
  return disclosureClashingVersion(candidate, versions)?.version ?? null;
}

/**
 * The sentences that refuse the approval of a Draft while another version of its code is in
 * effect on one of its days, worded once for the machine (the API and the static preview) and for
 * the page, which shows them beside the Approve it does not offer. They say which version is in
 * the way and who can do what next. An Approved version that started before the Draft's first
 * day is retired with a last day before it. No other clash can be cleared for this Draft, since
 * a retired version's last day never changes and an end is never before a first day: a new
 * version is written to start after the days in the way.
 */
export function disclosureClashRefusal(
  clash: { version: number } & DisclosureSpan,
  draftFrom: string,
): string {
  const lead = `Version ${clash.version} of this code is in effect`;
  const rule = 'a code has one version in effect on any day';
  if (clash.effectiveTo !== null)
    return `${lead} to ${dateWords(clash.effectiveTo)}, on or after the first day of this version (${dateWords(draftFrom)}), and ${rule}. The last day of a retired version never changes, so this version cannot be approved. Investor relations can write a new version that starts after ${dateWords(clash.effectiveTo)}.`;
  if (clash.effectiveFrom < draftFrom)
    return `Version ${clash.version} of this code has no last day, so it is in effect on ${dateWords(draftFrom)}, the first day of this version, and ${rule}. An approver can retire version ${clash.version} with a last day before ${dateWords(draftFrom)}. This version can be approved after that.`;
  return `${lead} from ${dateWords(clash.effectiveFrom)}, on or after the first day of this version (${dateWords(draftFrom)}), and ${rule}. No last day of version ${clash.version} makes room for this version, so it cannot be approved. Investor relations can write a new version that starts after ${dateWords(clash.effectiveFrom)}.`;
}

/**
 * Why a version first in effect on a day could never be approved, or null when it could: an
 * approval has no end and a Retired version's last day never changes, so a new version starts
 * after the first day of the Approved version (which is then retired before it) and after the
 * last day of every Retired one. A write is refused with this sentence (review finding 12), so
 * no Draft is kept that no approver can ever approve.
 */
export function disclosureUnapprovableFrom(
  effectiveFrom: string,
  versions: readonly DisclosureVersionDates[],
): string | null {
  const blocking = versions
    .filter(counts)
    .map((v) => ({ v, day: v.effectiveTo ?? v.effectiveFrom }))
    .filter(({ day }) => effectiveFrom <= day)
    .sort((a, b) => (a.day < b.day ? 1 : a.day > b.day ? -1 : 0))[0];
  if (blocking === undefined) return null;
  const { v, day } = blocking;
  const lead =
    v.effectiveTo === null
      ? `Version ${v.version} of this code is in effect from ${dateWords(day)}. No last day of it makes room for a version that starts on or before that day, so such a version could never be approved.`
      : `Version ${v.version} of this code is in effect to ${dateWords(day)}. The last day of a retired version never changes, so a version that starts on or before it could never be approved.`;
  return `${lead} Write a version that starts after ${dateWords(day)}.`;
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
 * Whether a new wording keeps the fields of its code's latest version, each as often as that
 * version holds it and no other: null when it does, else the fields it must hold, each once. The
 * one check of a write, for the API, the static preview and the form that writes a version; the
 * sentence that refuses is DISCLOSURE_REFUSALS.placeholders in @pb/contracts.
 */
export function disclosureFieldsToKeep(latestText: string, text: string): string[] | null {
  const kept = disclosurePlaceholders(latestText);
  return disclosurePlaceholders(text).join() === kept.join() ? null : [...new Set(kept)];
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
  const clash = disclosureClashingVersion(
    { id: target.id, effectiveFrom: target.effectiveFrom, effectiveTo: null },
    versions,
  );
  return {
    origin: target.origin,
    writtenBy: target.writtenBy,
    clashingVersion: clash?.version ?? null,
    clashingSpan:
      clash === null
        ? null
        : { effectiveFrom: clash.effectiveFrom, effectiveTo: clash.effectiveTo },
    effectiveFrom: target.effectiveFrom,
    endDate,
  };
}

/** What a report cites a version for (decision 0031, As built: Group E). */
export interface DisclosureUse {
  report: 'package' | 'weekly';
  /** The basis of the report's figures; null when it has none, and no basis is then asked. */
  basis: 'gross' | 'net' | null;
  /** The formats of the files the report is made in; none for a report that becomes no file. */
  formats: readonly string[];
}

/** A version of the library as a citation reads it: its dates and state, its words and its scope. */
export interface DisclosureLibraryVersion extends DisclosureVersionDates {
  code: string;
  text: string;
  /** The reports, bases and formats it may be cited for (`applies_to`). */
  appliesTo: { reports: readonly string[]; bases: readonly string[]; formats: readonly string[] };
}

/** A note as a report cites it, or the sentence that refuses the report, naming the code. */
export type DisclosureCitation =
  { code: string; version: number; text: string } | { refused: string };

/** The formats of a file in words, as a person names them. */
export const DISCLOSURE_FORMAT_WORDS: Readonly<Record<string, string>> = {
  xlsx: 'Excel',
  docx: 'Word',
  pptx: 'PowerPoint',
  pdf: 'PDF',
};

/**
 * What every refusal of a report for something it must cite says, a disclosure or a statistic: a
 * page that shows one can tell it apart and lead to the page where both are settled.
 */
export const CANNOT_CITE = 'cannot cite it';
export const isCitationRefusal = (sentence: string): boolean => sentence.includes(CANNOT_CITE);

/** Words joined as a sentence lists them: "a", "a and b", "a, b and c". */
const listed = (words: readonly string[]): string =>
  words.length <= 1
    ? (words[0] ?? '')
    : `${words.slice(0, -1).join(', ')} and ${words[words.length - 1] ?? ''}`;

/** What of a use a version's scope does not cover, in words, or null when it covers all of it. */
function outsideScope(
  scope: DisclosureLibraryVersion['appliesTo'],
  use: DisclosureUse,
): string | null {
  const noun = use.report === 'package' ? 'package' : 'weekly report';
  if (!scope.reports.includes(use.report))
    return use.report === 'package' ? 'a client package' : 'the weekly report';
  if (use.basis !== null && !scope.bases.includes(use.basis)) return `a ${use.basis} ${noun}`;
  const missing = use.formats.filter((f) => !scope.formats.includes(f));
  return missing.length === 0
    ? null
    : `${listed(missing.map((f) => DISCLOSURE_FORMAT_WORDS[f] ?? f))} files`;
}

/**
 * The version of a code a report cites on a day (decision 0031 D25): the Approved or Retired
 * version in effect on that day, when what it may be cited for covers the use, with its number
 * and its words. Otherwise the sentence that refuses the report, naming the code: there is no
 * other wording to fall back on (rule 10). A package cites at its period end, a weekly issue at
 * its as-of date.
 */
export function citeDisclosure(
  versions: readonly DisclosureLibraryVersion[],
  code: string,
  day: string,
  use: DisclosureUse,
): DisclosureCitation {
  const inEffect = disclosureInEffect(
    versions.filter((v) => v.code === code),
    day,
  );
  const report = use.report === 'package' ? 'the package' : 'the weekly report';
  if (inEffect === null)
    return {
      refused: `No Approved version of ${code} is in effect on ${dateWords(day)}, so ${report} ${CANNOT_CITE}. An approver approves one in the disclosure library first.`,
    };
  const outside = outsideScope(inEffect.appliesTo, use);
  if (outside !== null)
    return {
      refused: `Version ${inEffect.version} of ${code}, in effect on ${dateWords(day)}, is not written for ${outside}, so ${report} ${CANNOT_CITE}. An approver approves a version written for it first.`,
    };
  return { code, version: inEffect.version, text: inEffect.text };
}

/** A library read once, as the citer generation and an issue are handed: each code on a day, for a use. */
export const disclosureCiter =
  (versions: readonly DisclosureLibraryVersion[]) =>
  (code: string, day: string, use: DisclosureUse): DisclosureCitation =>
    citeDisclosure(versions, code, day, use);
