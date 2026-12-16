import { describe, expect, it } from 'vitest';
import {
  DISCLOSURE_REFUSALS,
  disclosureCodeWords,
  disclosureCommandBody,
  disclosureDraftBody,
  disclosureLibrary,
  disclosureScope,
  disclosureVersion,
} from './disclosures.js';
import { DISCLOSURE_ROUTES } from './routes-disclosures.js';
import { ROUTES } from './routes.js';

const SCOPE = { reports: ['package'], bases: ['gross', 'net'], formats: ['xlsx', 'docx', 'pptx'] };

/** The seeded reference version of classification, as the list answers it. */
const REFERENCE = {
  id: 'f1000000-0000-4000-8000-000000000001',
  code: 'classification',
  version: 1,
  text: 'Highly Confidential: client data, prepared for the client named in this package.',
  effectiveFrom: '2000-01-01',
  effectiveTo: null,
  appliesTo: SCOPE,
  state: 'Approved',
  origin: 'reference',
  writtenBy: null,
  approvedBy: null,
  approvedAt: null,
  rowVersion: 1,
};

describe('the disclosure library contract (docs/18 section 20, decision 0031 D25)', () => {
  it('says what a version may be cited for: reports, bases and formats, each a list of at least one known value, none twice', () => {
    expect(disclosureScope.parse(SCOPE)).toEqual(SCOPE);
    expect(
      disclosureScope.parse({ reports: ['weekly'], bases: ['gross'], formats: ['xlsx', 'pdf'] }),
    ).toEqual({ reports: ['weekly'], bases: ['gross'], formats: ['xlsx', 'pdf'] });
    for (const bad of [
      { ...SCOPE, reports: [] },
      { ...SCOPE, bases: ['gross', 'gross'] },
      { ...SCOPE, formats: ['csv'] },
      { ...SCOPE, reports: ['client'] },
      { reports: ['package'], bases: ['gross'] },
      { ...SCOPE, clients: ['all'] },
    ])
      expect(disclosureScope.safeParse(bad).success, JSON.stringify(bad)).toBe(false);
  });

  it('lists each code with its versions, each naming who wrote and who approved it as people', () => {
    const written = {
      ...REFERENCE,
      id: 'f1000000-0000-4000-8000-000000000002',
      version: 2,
      text: 'Highly Confidential: client data, prepared only for the client named in this package.',
      effectiveFrom: '2026-01-01',
      state: 'Draft',
      origin: 'written',
      writtenBy: { id: '10000000-0000-4000-8000-000000000005', name: 'IR One' },
    };
    const library = { codes: [{ code: 'classification', versions: [written, REFERENCE] }] };
    expect(disclosureLibrary.parse(library)).toEqual(library);
    expect(disclosureVersion.safeParse({ ...REFERENCE, state: 'Withdrawn' }).success).toBe(false);
    expect(disclosureVersion.safeParse({ ...REFERENCE, origin: 'imported' }).success).toBe(false);
    expect(disclosureVersion.safeParse({ ...REFERENCE, version: 0 }).success).toBe(false);
  });

  it('writes a Draft from a code, its words and its first day, and what it may be cited for when that changes', () => {
    const body = {
      code: 'classification',
      text: '  Highly Confidential: client data, prepared only for the client named.  ',
      effectiveFrom: '2026-01-01',
    };
    expect(disclosureDraftBody.parse(body)).toEqual({
      ...body,
      text: 'Highly Confidential: client data, prepared only for the client named.',
    });
    expect(disclosureDraftBody.parse({ ...body, appliesTo: SCOPE }).appliesTo).toEqual(SCOPE);
    for (const bad of [
      { ...body, text: '  ' },
      { ...body, text: 'x'.repeat(1001) },
      { ...body, text: 'Two lines\u0000' },
      { ...body, code: 'Classification' },
      { ...body, effectiveFrom: '2026-02-30' },
      // No author, origin, state, version or end is sent: the server sets each.
      { ...body, origin: 'reference' },
      { ...body, version: 7 },
      { ...body, effectiveTo: '2026-12-31' },
    ])
      expect(disclosureDraftBody.safeParse(bad).success, JSON.stringify(bad)).toBe(false);
  });

  it('refuses wording with an em dash or an en dash, in words, as every report prints it (rule 15)', () => {
    const body = { code: 'classification', effectiveFrom: '2026-01-01' };
    for (const dash of ['\u2014', '\u2013']) {
      const refused = disclosureDraftBody.safeParse({
        ...body,
        text: `Highly Confidential ${dash} prepared for the client named.`,
      });
      expect(refused.success, dash).toBe(false);
      expect(refused.error?.issues.map((i) => [i.path.join('.'), i.message])).toEqual([
        [
          'text',
          'Write the wording without a long dash: use a comma, colon, period or parentheses.',
        ],
      ]);
    }
    expect(
      disclosureDraftBody.safeParse({ ...body, text: 'Gross of fees - and carry.' }).success,
    ).toBe(true);
  });

  it('approves with no field and retires with an end date', () => {
    expect(disclosureCommandBody.parse({ command: 'approve' })).toEqual({ command: 'approve' });
    expect(disclosureCommandBody.parse({ command: 'retire', effectiveTo: '2025-12-31' })).toEqual({
      command: 'retire',
      effectiveTo: '2025-12-31',
    });
    for (const bad of [
      { command: 'retire' },
      { command: 'retire', effectiveTo: 'end of 2025' },
      { command: 'approve', approvedBy: REFERENCE.id },
      { command: 'edit', text: 'New words.' },
    ])
      expect(disclosureCommandBody.safeParse(bad).success, JSON.stringify(bad)).toBe(false);
  });

  it('words its refusals once, for the API and the static preview', () => {
    expect(DISCLOSURE_REFUSALS.unknownCode('house_view')).toBe(
      'The library holds no code house_view: a version is written for a code the library holds.',
    );
    // A code is named as the page names it, and a name in braces is called a field.
    expect(DISCLOSURE_REFUSALS.placeholders('stale_valuation', ['markDate'])).toBe(
      'The wording of Stale valuation must hold the field {markDate} exactly once and no other field, as its earlier versions do. A report fills the field in.',
    );
    expect(DISCLOSURE_REFUSALS.placeholders('stale_valuation', ['asOf', 'markDate'])).toBe(
      'The wording of Stale valuation must hold the fields {asOf} and {markDate} exactly once each and no other field, as its earlier versions do. A report fills the fields in.',
    );
    expect(DISCLOSURE_REFUSALS.placeholders('weekly_classification', [])).toBe(
      'The wording of Weekly classification has no field for a report to fill in, as its earlier versions have none. Write it without a name in braces.',
    );
    for (const fields of [[], ['markDate'], ['a', 'b', 'c']]) {
      const sentence = DISCLOSURE_REFUSALS.placeholders('stale_valuation', fields);
      expect(sentence).toMatch(/\.$/);
      expect(sentence).not.toMatch(/stale_valuation|placeholder/);
    }
    expect(disclosureCodeWords('entered_in_period')).toBe('Entered in period');
    expect(disclosureCodeWords('classification')).toBe('Classification');
  });

  it('is in the route table: a list for every signed-in role, a Draft for investor relations, commands for approvers', () => {
    expect(
      DISCLOSURE_ROUTES.map((r) => ({
        route: `${r.method} ${r.path}`,
        roles: [...r.roles],
        idempotent: r.idempotent === true,
        ifMatch: r.ifMatch ?? null,
        status: r.responseStatus ?? 200,
      })),
    ).toEqual([
      {
        route: 'GET /api/v1/disclosures',
        roles: [],
        idempotent: false,
        ifMatch: null,
        status: 200,
      },
      {
        route: 'POST /api/v1/disclosures',
        roles: ['investor_relations'],
        idempotent: true,
        ifMatch: null,
        status: 201,
      },
      {
        route: 'POST /api/v1/disclosures/{id}/commands',
        roles: ['approver'],
        idempotent: true,
        ifMatch: 'disclosure',
        status: 200,
      },
    ]);
    for (const r of DISCLOSURE_ROUTES) {
      expect(ROUTES, r.path).toContain(r);
      expect(r.response, r.path).toBe(r.method === 'GET' ? disclosureLibrary : disclosureVersion);
    }
  });
});
