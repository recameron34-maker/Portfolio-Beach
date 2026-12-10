import { describe, expect, it } from 'vitest';
import type { DisclosureVersion, Principal } from '@pb/contracts';
import { libraryFixture, STALE_DRAFT, STALE_REF } from '../../test/fixtures-disclosures.js';
import { rolePrincipal, USER_ID } from '../../test/fixtures-valuations.js';
import {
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
      'Reference wording',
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

  it('names the placeholders a new version keeps', () => {
    expect(placeholderHint(STALE_REF)).toBe('Keep {markDate} once: a report fills it in.');
    expect(placeholderHint('From {b} to {a}.')).toBe(
      'Keep {a} and {b} once each: a report fills them in.',
    );
    expect(placeholderHint('Plain words.')).toBe('Up to 1,000 characters, with no placeholder.');
  });

  it('offers the end that lets a Draft be approved, and refuses an end before the first day', () => {
    expect(endForDraft(versionsOf('stale_valuation'), staleRef)).toEqual({
      day: '2025-12-31',
      draft: staleDraft,
    });
    expect(endForDraft(versionsOf('classification'), classNow)).toBeNull();
    expect(retireProblem(staleRef, '')).toBe('Give the last day as a date.');
    expect(retireProblem(staleRef, '1999-12-31')).toBe(
      'Give a day on or after Jan 1, 2000, its first day.',
    );
    expect(retireProblem(staleRef, '2000-01-01')).toBeNull();
  });
});
