import { disclosureLibrary } from '@pb/contracts';
import type { DisclosureLibrary, DisclosureVersion } from '@pb/contracts';
import { PERSON } from './fixtures-valuations.js';

/*
 * The disclosure library as the Disclosures tab reads it (GET /api/v1/disclosures): synthetic
 * wording, the fixtures' people as authors and approvers.
 */

export const VID = {
  classOld: '00000000-0000-4000-8000-000000000901',
  classNow: '00000000-0000-4000-8000-000000000902',
  noMark: '00000000-0000-4000-8000-000000000903',
  staleRef: '00000000-0000-4000-8000-000000000904',
  staleDraft: '00000000-0000-4000-8000-000000000905',
  written: '00000000-0000-4000-8000-000000000906',
} as const;

export const CLASS_OLD =
  'Highly Confidential: client data, prepared for the client named in this package.';
export const CLASS_NOW =
  'Highly Confidential: client data, prepared for the client named in this package and no one else.';
export const STALE_REF = 'Carried at the mark of {markDate}, rolled forward for cash flows since.';
export const STALE_DRAFT =
  'Carried at the mark of {markDate}, rolled forward for the cash flows since.';

/** A version as the library answers it: the reference wording of a package code unless told otherwise. */
export function version(
  v: Pick<DisclosureVersion, 'id' | 'code' | 'version' | 'text'> & Partial<DisclosureVersion>,
): DisclosureVersion {
  return {
    effectiveFrom: '2000-01-01',
    effectiveTo: null,
    appliesTo: { reports: ['package'], bases: ['gross', 'net'], formats: ['xlsx', 'docx', 'pptx'] },
    state: 'Approved',
    origin: 'reference',
    writtenBy: null,
    approvedBy: null,
    approvedAt: null,
    rowVersion: 1,
    ...v,
  };
}

/**
 * Three codes: one whose written version 2 replaced the reference wording, one with no Approved
 * version left, and one whose Draft waits on its reference wording (Avery Mbeki wrote it).
 */
export function libraryFixture(): DisclosureLibrary {
  return disclosureLibrary.parse({
    codes: [
      {
        code: 'classification',
        versions: [
          version({
            id: VID.classNow,
            code: 'classification',
            version: 2,
            text: CLASS_NOW,
            effectiveFrom: '2025-07-01',
            origin: 'written',
            writtenBy: PERSON.opsTwo,
            approvedBy: PERSON.approver,
            approvedAt: '2025-07-02T09:00:00.000Z',
            rowVersion: 2,
          }),
          version({
            id: VID.classOld,
            code: 'classification',
            version: 1,
            text: CLASS_OLD,
            state: 'Retired',
            effectiveTo: '2025-06-30',
            rowVersion: 2,
          }),
        ],
      },
      {
        code: 'no_mark',
        versions: [
          version({
            id: VID.noMark,
            code: 'no_mark',
            version: 1,
            text: 'Not calculable: no locked mark on or before the end of the quarter.',
            state: 'Retired',
            effectiveTo: '2025-06-30',
            rowVersion: 2,
          }),
        ],
      },
      {
        code: 'stale_valuation',
        versions: [
          version({
            id: VID.staleDraft,
            code: 'stale_valuation',
            version: 2,
            text: STALE_DRAFT,
            effectiveFrom: '2026-01-01',
            state: 'Draft',
            origin: 'written',
            writtenBy: PERSON.ops,
          }),
          version({
            id: VID.staleRef,
            code: 'stale_valuation',
            version: 1,
            text: STALE_REF,
            rowVersion: 3,
          }),
        ],
      },
    ],
  });
}
