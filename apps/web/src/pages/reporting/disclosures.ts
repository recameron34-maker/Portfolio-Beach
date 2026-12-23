import { addDays } from '@pb/calc';
import {
  DISCLOSURE_BASES,
  DISCLOSURE_FORMATS,
  DISCLOSURE_REFUSALS,
  DISCLOSURE_REPORTS,
  disclosureCodeWords,
  isoDate,
} from '@pb/contracts';
import type {
  DisclosureDraftBody,
  DisclosureScope,
  DisclosureVersion,
  Principal,
} from '@pb/contracts';
import {
  DISCLOSURE_FORMAT_WORDS,
  disclosureClashingVersion,
  disclosureClashRefusal,
  disclosureFieldsToKeep,
  disclosurePlaceholders,
} from '@pb/workflows';
import type { Tone } from '../../components/ui.js';
import { dayOf } from '../../lib/day.js';
import { formatDate, joinList } from '../../lib/format.js';

/*
 * The disclosure library in words (docs/04 M19, docs/18 section 20, decision 0031): a version's
 * state, days, origin and approval as the Disclosures tab writes them, who may do what to it, and
 * the form that writes a new one. The API judges every write again; the page only spares the
 * person a request it can already tell would be refused.
 */

/** A Draft waits for an approver, the Approved version is what reports print, a Retired one is history. */
export const DISCLOSURE_TONES: Readonly<Record<DisclosureVersion['state'], Tone>> = {
  Draft: 'watch',
  Approved: 'good',
  Retired: 'neutral',
};

/** A code as a person reads it: "stale_valuation" is "Stale valuation", as a refusal names it too. */
export const codeTitle = disclosureCodeWords;

/** The days a version is (or will be) in effect, both ends included. */
export function versionDays(v: DisclosureVersion): string {
  const from = formatDate(v.effectiveFrom);
  if (v.state === 'Draft') return `To be in effect from ${from} once approved`;
  return v.effectiveTo === null
    ? `In effect from ${from}, with no end date`
    : `In effect from ${from} to ${formatDate(v.effectiveTo)}`;
}

/** The seeded reference wording has no author; every other version names who wrote it. */
export const versionOrigin = (v: DisclosureVersion): string =>
  v.writtenBy === null
    ? 'Reference wording that came with the library'
    : `Written by ${v.writtenBy.name}`;

/** Who approved a version and when; what a Draft waits for; nothing for the reference wording. */
export function versionApproval(v: DisclosureVersion): string | null {
  if (v.state === 'Draft') return 'Waiting for an approver who did not write it';
  if (v.approvedBy === null) return null;
  const on = v.approvedAt === null ? '' : ` on ${formatDate(dayOf(v.approvedAt))}`;
  return `Approved by ${v.approvedBy.name}${on}`;
}

export const REPORT_LABELS: Readonly<Record<DisclosureScope['reports'][number], string>> = {
  package: 'Client packages',
  weekly: 'Weekly report',
};
export const BASIS_LABELS: Readonly<Record<DisclosureScope['bases'][number], string>> = {
  gross: 'Gross',
  net: 'Net',
};
const REPORT_WORDS: Readonly<Record<DisclosureScope['reports'][number], string>> = {
  package: 'client packages',
  weekly: 'the weekly report',
};

/** The values of a list in their canonical order, so a scope reads the same however it was stored. */
const inOrder = <T extends string>(all: readonly T[], chosen: readonly string[]): T[] =>
  all.filter((value) => chosen.includes(value));

/** What a version may be cited for: "For client packages, gross and net, as Excel, Word and PowerPoint." */
export function scopeWords(scope: DisclosureScope): string {
  const reports = inOrder(DISCLOSURE_REPORTS, scope.reports).map((r) => REPORT_WORDS[r]);
  const bases = inOrder(DISCLOSURE_BASES, scope.bases).map((b) => BASIS_LABELS[b].toLowerCase());
  const formats = inOrder(DISCLOSURE_FORMATS, scope.formats).map(
    (f) => DISCLOSURE_FORMAT_WORDS[f] ?? f,
  );
  return `For ${joinList(reports)}, ${joinList(bases)}, as ${joinList(formats)}.`;
}

/**
 * Who may do what (docs/18 section 20): investor relations write a version; an approver approves
 * a Draft somebody else wrote (SEC-5.6, even holding both roles) and retires an Approved version.
 * Nothing is offered until the reader's roles are known.
 */
export interface DisclosureRights {
  write: boolean;
  approve: (v: DisclosureVersion) => boolean;
  retire: (v: DisclosureVersion) => boolean;
}

export function disclosureRights(me: Principal | undefined): DisclosureRights {
  const roles = me?.roles ?? [];
  const approver = roles.includes('approver');
  return {
    write: roles.includes('investor_relations'),
    approve: (v) => approver && v.state === 'Draft' && v.writtenBy?.id !== me?.userId,
    retire: (v) => approver && v.state === 'Approved',
  };
}

/**
 * Why a Draft cannot be approved as the library stands, or null: another version of its code is
 * in effect on one of its days. The library on the page decides it, so Approve is not offered and
 * the page says, beside it, the sentence the approval would be refused with (docs/18 section 20).
 */
export function approvalHeld(
  v: DisclosureVersion,
  versions: readonly DisclosureVersion[],
): string | null {
  if (v.state !== 'Draft') return null;
  const clash = disclosureClashingVersion(
    { id: v.id, effectiveFrom: v.effectiveFrom, effectiveTo: null },
    versions,
  );
  return clash === null ? null : disclosureClashRefusal(clash, v.effectiveFrom);
}

/** The write form as the person fills it in; the scope lists hold the values ticked. */
export interface DraftForm {
  code: string;
  text: string;
  effectiveFrom: string;
  reports: string[];
  bases: string[];
  formats: string[];
}

export type DraftField = 'code' | 'text' | 'effectiveFrom' | 'reports' | 'bases' | 'formats';

export const EMPTY_DRAFT: DraftForm = {
  code: '',
  text: '',
  effectiveFrom: '',
  reports: [],
  bases: [],
  formats: [],
};

/** The form for a code, from the wording and the scope of its latest version, newest first. */
export function draftFor(code: string, latest: DisclosureVersion | undefined): DraftForm {
  return {
    ...EMPTY_DRAFT,
    code,
    text: latest?.text ?? '',
    reports: [...(latest?.appliesTo.reports ?? [])],
    bases: [...(latest?.appliesTo.bases ?? [])],
    formats: [...(latest?.appliesTo.formats ?? [])],
  };
}

/**
 * What each field still needs, in the person's words; the scope is asked for once a code is
 * chosen. With the wording of the code's latest version (`latestText`), the wording is checked
 * for the fields a report fills in by the function the API checks a write with, and the problem
 * is the sentence the API would refuse it with.
 */
export function draftProblems(
  form: DraftForm,
  latestText?: string,
): Partial<Record<DraftField, string>> {
  const problems: Partial<Record<DraftField, string>> = {};
  const text = form.text.trim();
  if (form.code === '') problems.code = 'Choose a code.';
  if (text.length < 3) problems.text = 'Write the wording, at least 3 characters.';
  else if (text.length > 1000) problems.text = 'Keep the wording to 1,000 characters or fewer.';
  else if (form.code !== '' && latestText !== undefined) {
    const fields = disclosureFieldsToKeep(latestText, text);
    if (fields !== null) problems.text = DISCLOSURE_REFUSALS.placeholders(form.code, fields);
  }
  if (!isoDate.safeParse(form.effectiveFrom).success)
    problems.effectiveFrom = 'Give the first day as a date.';
  if (form.code !== '') {
    if (form.reports.length === 0) problems.reports = 'Choose at least one report.';
    if (form.bases.length === 0) problems.bases = 'Choose at least one basis.';
    if (form.formats.length === 0) problems.formats = 'Choose at least one format.';
  }
  return problems;
}

/** The body POST /disclosures takes: the wording trimmed, the scope in its canonical order. */
export function draftBody(form: DraftForm): DisclosureDraftBody {
  return {
    code: form.code,
    text: form.text.trim(),
    effectiveFrom: form.effectiveFrom,
    appliesTo: {
      reports: inOrder(DISCLOSURE_REPORTS, form.reports),
      bases: inOrder(DISCLOSURE_BASES, form.bases),
      formats: inOrder(DISCLOSURE_FORMATS, form.formats),
    },
  };
}

/** The fields a new version keeps, as its code's earlier versions hold them: a name in braces a report fills in. */
export function placeholderHint(latestText: string): string {
  const names = [...new Set(disclosurePlaceholders(latestText))].map((name) => `{${name}}`);
  if (names.length === 0) return 'Up to 1,000 characters, with no field in braces.';
  return names.length === 1
    ? `Keep the field ${names[0] ?? ''} exactly once: a report fills it in.`
    : `Keep the fields ${joinList(names)} exactly once each: a report fills them in.`;
}

/**
 * The last day that lets the next Draft of a code be approved: the day before the one Draft that
 * starts after this version's first day. Null when none waits on it, or when more than one does:
 * a Draft is never withdrawn, so with two the approver names the end rather than the page.
 */
export function endForDraft(
  versions: readonly DisclosureVersion[],
  v: DisclosureVersion,
): { day: string; draft: DisclosureVersion } | null {
  const waiting = versions.filter((d) => d.state === 'Draft' && d.effectiveFrom > v.effectiveFrom);
  const next = waiting.length === 1 ? waiting[0] : undefined;
  return next === undefined ? null : { day: addDays(next.effectiveFrom, -1), draft: next };
}

/**
 * What a report citing a code meets on the days no version covers (docs/18 section 20), one
 * sentence each: a gap between two versions, which no later approval can fill since a version is
 * approved with no end, and the days after the last version ends. A Draft covers no day; a code
 * with no other version has nothing approved. Versions never share a day (migration 0034).
 */
export function coverageNotices(versions: readonly DisclosureVersion[]): string[] {
  const spans = versions
    .filter((v) => v.state !== 'Draft')
    .sort((a, b) => a.effectiveFrom.localeCompare(b.effectiveFrom));
  if (spans.length === 0)
    return [
      'No version of this code is approved, so a report that cites it is refused until an approver approves one.',
    ];
  const notices: string[] = [];
  for (const [i, v] of spans.entries()) {
    if (v.effectiveTo === null) continue;
    const from = addDays(v.effectiveTo, 1);
    const next = spans[i + 1];
    if (next === undefined)
      notices.push(
        `No version is in effect from ${formatDate(from)}: a report for a day from then is refused until an approver approves one.`,
      );
    else if (next.effectiveFrom > from)
      notices.push(
        `No version is in effect from ${formatDate(from)} to ${formatDate(addDays(next.effectiveFrom, -1))}: a report for a day in between is refused.`,
      );
  }
  return notices;
}

/** Why a last day cannot be sent, or null: a date on or after the version's first day. */
export function retireProblem(v: DisclosureVersion, day: string): string | null {
  if (!isoDate.safeParse(day).success) return 'Give the last day as a date.';
  if (day < v.effectiveFrom)
    return `Give a day on or after ${formatDate(v.effectiveFrom)}, its first day.`;
  return null;
}
