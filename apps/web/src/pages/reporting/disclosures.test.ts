import { describe, expect, it } from 'vitest';
import type { DisclosureVersion, Principal } from '@pb/contracts';
import { libraryFixture, STALE_DRAFT, STALE_REF } from '../../test/fixtures-disclosures.js';
import { rolePrincipal, USER_ID } from '../../test/fixtures-valuations.js';
import {
  approvalHeld,
  coverageNotices,
  disclosureRights,
  draftBody,
  draftFor,
  draftProblems,
  EMPTY_DRAFT,
  endForDraft,
  placeholderHint,
  retireProblem,
  scopeWords,
  versionApproval,
  versionDays,
  versionOrigin,
} from './disclosures.js';

const versionsOf = (code: string): DisclosureVersion[] =>
  libraryFixture().codes.find((c) => c.code === code)?.versions ?? [];

function versionOf(code: string, version: number): DisclosureVersion {
  const found = versionsOf(code).find((v) => v.version === version);
  if (found === undefined) throw new Error(`no version ${version} of ${code}`);
  return found;
}

const staleDraft = versionOf('stale_valuation', 2);
const staleRef = versionOf('stale_valuation', 1);
const classNow = versionOf('classification', 2);
const classOld = versionOf('classification', 1);

describe('the disclosure library in words', () => {
  it('words a version: its days, who wrote it and who approved it and when', () => {
    const shown = [staleDraft, classNow, classOld];
    expect(shown.map(versionDays)).toEqual([
      'To be in effect from Jan 1, 2026 once approved',
      'In effect from Jul 1, 2025, with no end date',
      'In effect from Jan 1, 2000 to Jun 30, 2025',
    ]);
    expect(shown.map(versionOrigin)).toEqual([
      'Written by Avery Mbeki',
      'Written by Rowan Castellanos',
      'Reference wording that came with the library',
    ]);
    expect(shown.map(versionApproval)).toEqual([
      'Waiting for an approver who did not write it',
      'Approved by Morgan Lindqvist on Jul 2, 2025',
      null,
    ]);
  });

  it('words a scope in the order of its lists, however it was stored', () => {
    expect(
      scopeWords({
        reports: ['weekly', 'package'],
        bases: ['net', 'gross'],
        formats: ['pdf', 'xlsx'],
      }),
    ).toBe('For client packages and the weekly report, gross and net, as Excel and PDF.');
    expect(scopeWords(classNow.appliesTo)).toBe(
      'For client packages, gross and net, as Excel, Word and PowerPoint.',
    );
  });

  it('offers each action only to who may take it, the author of a Draft never its approval', () => {
    const as = (roles: Principal['roles'], userId: string = USER_ID.ops): Principal => ({
      ...rolePrincipal(roles),
      userId,
    });
    const offered = (me: Principal | undefined): boolean[] => {
      const r = disclosureRights(me);
      return [
        r.write,
        r.approve(staleDraft),
        r.retire(classNow),
        r.retire(classOld),
        r.approve(classNow),
      ];
    };
    expect(offered(undefined)).toEqual([false, false, false, false, false]);
    expect(offered(as(['viewer']))).toEqual([false, false, false, false, false]);
    expect(offered(as(['investor_relations']))).toEqual([true, false, false, false, false]);
    expect(offered(as(['approver'], USER_ID.approver))).toEqual([false, true, true, false, false]);
    // Avery Mbeki wrote the Draft: as an approver, and even holding both roles, never its approver.
    expect(offered(as(['approver']))).toEqual([false, false, true, false, false]);
    expect(offered(as(['investor_relations', 'approver']))).toEqual([
      true,
      false,
      true,
      false,
      false,
    ]);
  });

  it('asks for what a new version needs, its scope once a code is chosen', () => {
    expect(draftProblems(EMPTY_DRAFT)).toEqual({
      code: 'Choose a code.',
      text: 'Write the wording, at least 3 characters.',
      effectiveFrom: 'Give the first day as a date.',
    });
    // A code starts from the wording and the scope of its latest version, the Draft here.
    const form = draftFor('stale_valuation', versionsOf('stale_valuation')[0]);
    expect(form).toEqual({
      code: 'stale_valuation',
      text: STALE_DRAFT,
      effectiveFrom: '',
      reports: ['package'],
      bases: ['gross', 'net'],
      formats: ['xlsx', 'docx', 'pptx'],
    });
    expect(
      draftProblems({ ...form, text: 'x'.repeat(1001), effectiveFrom: '2026-02-30', formats: [] }),
    ).toEqual({
      text: 'Keep the wording to 1,000 characters or fewer.',
      effectiveFrom: 'Give the first day as a date.',
      formats: 'Choose at least one format.',
    });
    expect(
      draftBody({
        ...form,
        text: ` ${STALE_DRAFT}  `,
        effectiveFrom: '2026-04-01',
        bases: ['net', 'gross'],
      }),
    ).toEqual({
      code: 'stale_valuation',
      text: STALE_DRAFT,
      effectiveFrom: '2026-04-01',
      appliesTo: {
        reports: ['package'],
        bases: ['gross', 'net'],
        formats: ['xlsx', 'docx', 'pptx'],
      },
    });
  });

  it('names the fields a new version keeps', () => {
    expect(placeholderHint(STALE_REF)).toBe(
      'Keep the field {markDate} exactly once: a report fills it in.',
    );
    expect(placeholderHint('From {b} to {a}.')).toBe(
      'Keep the fields {a} and {b} exactly once each: a report fills them in.',
    );
    expect(placeholderHint('Plain words.')).toBe(
      'Up to 1,000 characters, with no field in braces.',
    );
  });

  it('checks the wording for the fields of the latest version, in the sentence the API refuses a write with', () => {
    const form = {
      ...draftFor('stale_valuation', versionsOf('stale_valuation')[0]),
      effectiveFrom: '2026-04-01',
    };
    // The wording as the latest version holds it: nothing to put right.
    expect(draftProblems(form, STALE_DRAFT)).toEqual({});
    const refusal =
      'The wording of Stale valuation must hold the field {markDate} exactly once and no other field, as its earlier versions do. A report fills the field in.';
    for (const text of [
      'Carried at an earlier mark.',
      'Carried at the mark of {markDate}, as of {markDate}.',
      'Carried at the mark of {markDate} for {client}.',
    ])
      expect(draftProblems({ ...form, text }, STALE_DRAFT), text).toEqual({ text: refusal });
    // A code whose wording has no field takes none.
    expect(
      draftProblems({ ...form, code: 'no_mark', text: 'No mark before {markDate}.' }, 'Plain.'),
    ).toEqual({
      text: 'The wording of No mark has no field for a report to fill in, as its earlier versions have none. Write it without a name in braces.',
    });
    // The length is said first, and nothing is checked before a code is chosen or without a latest version.
    expect(draftProblems({ ...form, text: 'x' }, STALE_DRAFT).text).toBe(
      'Write the wording, at least 3 characters.',
    );
    expect(draftProblems({ ...form, text: 'Plain words.' })).toEqual({});
  });

  it('says why a Draft cannot be approved as the library stands, in the sentence of the refusal', () => {
    const versions = versionsOf('stale_valuation');
    const draft = staleDraft;
    expect(approvalHeld(draft, versions)).toBe(
      'Version 1 of this code has no last day, so it is in effect on Jan 1, 2026, the first day of this version, and a code has one version in effect on any day. An approver can retire version 1 with a last day before Jan 1, 2026. This version can be approved after that.',
    );
    // Once version 1 ends before the Draft starts, nothing is in its way.
    const cleared = versions.map((v) =>
      v.id === staleRef.id ? { ...v, state: 'Retired' as const, effectiveTo: '2025-12-31' } : v,
    );
    expect(approvalHeld(draft, cleared)).toBeNull();
    // Only a Draft is approved: nothing is said of any other version.
    expect(approvalHeld(staleRef, versions)).toBeNull();
  });

  it('offers the end that lets a Draft be approved, and refuses an end before the first day', () => {
    expect(endForDraft(versionsOf('stale_valuation'), staleRef)).toEqual({
      day: '2025-12-31',
      draft: staleDraft,
    });
    expect(endForDraft(versionsOf('classification'), classNow)).toBeNull();
    // With two Drafts waiting, no day is offered: the approver names the end themselves.
    const another = { ...staleDraft, id: 'stale-v3', version: 3, effectiveFrom: '2026-04-01' };
    expect(endForDraft([another, ...versionsOf('stale_valuation')], staleRef)).toBeNull();
    expect(retireProblem(staleRef, '')).toBe('Give the last day as a date.');
    expect(retireProblem(staleRef, '1999-12-31')).toBe(
      'Give a day on or after Jan 1, 2000, its first day.',
    );
    expect(retireProblem(staleRef, '2000-01-01')).toBeNull();
  });

  it('names the days no version covers: a gap between versions, and the days after the last one ends', () => {
    const at = (
      version: number,
      state: DisclosureVersion['state'],
      effectiveFrom: string,
      effectiveTo: string | null,
    ): DisclosureVersion => ({
      ...classNow,
      id: `v${version}`,
      version,
      state,
      effectiveFrom,
      effectiveTo,
    });
    expect(coverageNotices(versionsOf('classification'))).toEqual([]);
    expect(coverageNotices(versionsOf('stale_valuation'))).toEqual([]);
    expect(coverageNotices(versionsOf('no_mark'))).toEqual([
      'No version is in effect from Jul 1, 2025: a report for a day from then is refused until an approver approves one.',
    ]);
    // Version 1 retired while version 2 still waits as a Draft: a report up to the end generates.
    expect(
      coverageNotices([
        at(2, 'Draft', '2025-01-01', null),
        at(1, 'Retired', '2000-01-01', '2024-12-31'),
      ]),
    ).toEqual([
      'No version is in effect from Jan 1, 2025: a report for a day from then is refused until an approver approves one.',
    ]);
    // Version 1 ended with June 2024 and version 2 starts in 2025: the days between are refused.
    expect(
      coverageNotices([
        at(2, 'Approved', '2025-01-01', null),
        at(1, 'Retired', '2000-01-01', '2024-06-30'),
      ]),
    ).toEqual([
      'No version is in effect from Jul 1, 2024 to Dec 31, 2024: a report for a day in between is refused.',
    ]);
    // A Draft covers no day: a code with nothing else has no approved version.
    expect(coverageNotices([at(1, 'Draft', '2026-01-01', null)])).toEqual([
      'No version of this code is approved, so a report that cites it is refused until an approver approves one.',
    ]);
  });
});
