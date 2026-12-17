import { describe, expect, it } from 'vitest';
import { attempt, forbiddenPairs } from './machine.js';
import type { TransitionContext } from './machine.js';
import { MACHINES, disclosureMachine } from './machines.js';
import {
  citeDisclosure,
  disclosureCiter,
  disclosureClash,
  disclosureCommandRecord,
  disclosureInEffect,
  disclosureClashRefusal,
  disclosureFieldsToKeep,
  disclosurePlaceholders,
  disclosureUnapprovableFrom,
  nextDisclosureVersion,
} from './controls-disclosure.js';
import type {
  DisclosureLibraryVersion,
  DisclosureUse,
  DisclosureVersionDates,
} from './controls-disclosure.js';

const IR = '10000000-0000-4000-8000-000000000005';
const HEAD = '10000000-0000-4000-8000-000000000004';
const EVERY_ROLE = [
  'viewer',
  'deal_team',
  'operations',
  'approver',
  'investor_relations',
  'platform_admin',
  'auditor',
  'service',
];

/** A Draft written by investor relations, clashing with nothing, from 1 January 2025. */
const RECORD = {
  origin: 'written',
  writtenBy: IR,
  clashingVersion: null,
  clashingSpan: null,
  effectiveFrom: '2025-01-01',
  endDate: '2025-06-30',
};
const ctx = (
  roles: string[],
  over: Record<string, unknown> = {},
  actorId = HEAD,
): TransitionContext => ({ actorId, actorRoles: roles, record: { ...RECORD, ...over } });

describe('disclosure (docs/18 section 20)', () => {
  it('is registered with its states, its commands and Retired as the end', () => {
    expect(MACHINES.disclosure).toBe(disclosureMachine);
    expect(disclosureMachine.name).toBe('disclosure');
    expect(disclosureMachine.states).toEqual(['NotWritten', 'Draft', 'Approved', 'Retired']);
    expect(disclosureMachine.commands).toEqual(['write', 'approve', 'retire', 'edit']);
    expect(disclosureMachine.initial).toBe('NotWritten');
    expect(disclosureMachine.terminal).toEqual(['Retired']);
  });

  it('lists three moves: investor relations write, an approver approves and retires', () => {
    expect(
      disclosureMachine.transitions.map(
        (t) => `${t.from} ${t.command} ${t.to}: ${t.roles.join(', ')}`,
      ),
    ).toEqual([
      'NotWritten write Draft: investor_relations',
      'Draft approve Approved: approver',
      'Approved retire Retired: approver',
    ]);
  });

  it('writes a Draft of origin written as investor relations, and never one of origin reference', () => {
    expect(
      attempt(disclosureMachine, 'NotWritten', 'write', ctx(['investor_relations'], {}, IR)),
    ).toEqual({ ok: true, to: 'Draft' });
    expect(
      attempt(
        disclosureMachine,
        'NotWritten',
        'write',
        ctx(['investor_relations'], { origin: 'reference' }, IR),
      ),
    ).toEqual({
      ok: false,
      code: 'precondition',
      message:
        'disclosure: no command writes a version of origin reference: the reference wording is seeded by the migration',
    });
    for (const role of EVERY_ROLE.filter((r) => r !== 'investor_relations'))
      expect(attempt(disclosureMachine, 'NotWritten', 'write', ctx([role])).ok, role).toBe(false);
  });

  it('is approved by an approver who did not write it, even one who holds both roles', () => {
    expect(attempt(disclosureMachine, 'Draft', 'approve', ctx(['approver']))).toEqual({
      ok: true,
      to: 'Approved',
    });
    expect(
      attempt(
        disclosureMachine,
        'Draft',
        'approve',
        ctx(['investor_relations', 'approver'], {}, IR),
      ),
    ).toEqual({
      ok: false,
      code: 'precondition',
      message: 'disclosure: whoever wrote a version does not approve it (SEC-5.6)',
    });
    for (const role of EVERY_ROLE.filter((r) => r !== 'approver'))
      expect(attempt(disclosureMachine, 'Draft', 'approve', ctx([role])).ok, role).toBe(false);
  });

  it('is not approved while another version of its code is in effect on one of its days', () => {
    const clashing = (clashingSpan: unknown, over: Record<string, unknown> = {}) =>
      attempt(
        disclosureMachine,
        'Draft',
        'approve',
        ctx(['approver'], { clashingVersion: 1, clashingSpan, ...over }),
      );
    // The version in effect started before this one and has no end: an approver retires it.
    expect(clashing({ effectiveFrom: '2000-01-01', effectiveTo: null })).toEqual({
      ok: false,
      code: 'precondition',
      message:
        'disclosure: Version 1 of this code has no last day, so it is in effect on Jan 1, 2025, the first day of this version, and a code has one version in effect on any day. An approver can retire version 1 with a last day before Jan 1, 2025. This version can be approved after that.',
    });
    // A retired version still in effect on this version's first day: its last day never changes.
    expect(clashing({ effectiveFrom: '2000-01-01', effectiveTo: '2025-03-31' })).toEqual({
      ok: false,
      code: 'precondition',
      message:
        'disclosure: Version 1 of this code is in effect to Mar 31, 2025, on or after the first day of this version (Jan 1, 2025), and a code has one version in effect on any day. The last day of a retired version never changes, so this version cannot be approved. Investor relations can write a new version that starts after Mar 31, 2025.',
    });
    // A version in effect that starts on or after this version's first day: no end clears it.
    for (const effectiveFrom of ['2025-01-01', '2025-02-01'])
      expect(clashing({ effectiveFrom, effectiveTo: null })).toEqual({
        ok: false,
        code: 'precondition',
        message: `disclosure: Version 1 of this code is in effect from ${effectiveFrom === '2025-01-01' ? 'Jan 1, 2025' : 'Feb 1, 2025'}, on or after the first day of this version (Jan 1, 2025), and a code has one version in effect on any day. No last day of version 1 makes room for this version, so it cannot be approved. Investor relations can write a new version that starts after ${effectiveFrom === '2025-01-01' ? 'Jan 1, 2025' : 'Feb 1, 2025'}.`,
      });
    // A record that does not say whether the version clashes never passes, nor one that names
    // a clashing version without its days or without this version's first day.
    expect(
      attempt(
        disclosureMachine,
        'Draft',
        'approve',
        ctx(['approver'], { clashingVersion: undefined }),
      ).ok,
    ).toBe(false);
    for (const span of [null, undefined, 'Jan 1', {}, { effectiveFrom: '2000-01-01' }])
      expect(clashing(span), JSON.stringify(span)).toEqual({
        ok: false,
        code: 'precondition',
        message:
          "disclosure: the record's clashingSpan and effectiveFrom must be the days of the two versions",
      });
    expect(
      clashing({ effectiveFrom: '2000-01-01', effectiveTo: null }, { effectiveFrom: 'soon' }).ok,
    ).toBe(false);
  });

  it('words the refusal of a clash once, for the machine and the page: each sentence ends with a period and names no key', () => {
    const sentences = [
      disclosureClashRefusal(
        { version: 1, effectiveFrom: '2000-01-01', effectiveTo: null },
        '2025-01-01',
      ),
      disclosureClashRefusal(
        { version: 2, effectiveFrom: '2000-01-01', effectiveTo: '2025-03-31' },
        '2025-01-01',
      ),
      disclosureClashRefusal(
        { version: 3, effectiveFrom: '2025-06-01', effectiveTo: null },
        '2025-01-01',
      ),
    ];
    for (const sentence of sentences) {
      expect(sentence).toMatch(/^Version \d of this code (is in effect |has no last day, ).*\.$/);
      expect(sentence).not.toMatch(/[a-z][A-Z]|_|: /);
    }
  });

  it('is retired by an approver with an end date on or after its first day', () => {
    expect(attempt(disclosureMachine, 'Approved', 'retire', ctx(['approver']))).toEqual({
      ok: true,
      to: 'Retired',
    });
    // Its first day is its last: still in effect for one day.
    expect(
      attempt(disclosureMachine, 'Approved', 'retire', ctx(['approver'], { endDate: '2025-01-01' }))
        .ok,
    ).toBe(true);
    const refusal = {
      ok: false,
      code: 'precondition',
      message: 'disclosure: a version is retired with an end date on or after its first day',
    };
    for (const endDate of ['2024-12-31', undefined, null, '31 March 2025'])
      expect(
        attempt(disclosureMachine, 'Approved', 'retire', ctx(['approver'], { endDate })),
        String(endDate),
      ).toEqual(refusal);
    for (const role of EVERY_ROLE.filter((r) => r !== 'approver'))
      expect(attempt(disclosureMachine, 'Approved', 'retire', ctx([role])).ok, role).toBe(false);
  });

  it('is never edited, nothing leaves Retired and no version is written twice', () => {
    expect(forbiddenPairs(disclosureMachine)).toEqual([
      { from: 'NotWritten', command: 'approve' },
      { from: 'NotWritten', command: 'retire' },
      { from: 'NotWritten', command: 'edit' },
      { from: 'Draft', command: 'write' },
      { from: 'Draft', command: 'retire' },
      { from: 'Draft', command: 'edit' },
      { from: 'Approved', command: 'write' },
      { from: 'Approved', command: 'approve' },
      { from: 'Approved', command: 'edit' },
      { from: 'Retired', command: 'write' },
      { from: 'Retired', command: 'approve' },
      { from: 'Retired', command: 'retire' },
      { from: 'Retired', command: 'edit' },
    ]);
    for (const { from, command } of forbiddenPairs(disclosureMachine))
      expect(attempt(disclosureMachine, from, command, ctx(EVERY_ROLE))).toEqual({
        ok: false,
        code: 'forbidden',
        message: `disclosure: ${command} is not allowed from ${from}`,
      });
  });
});

describe('the rules of the library, written once for the API and the static preview', () => {
  const version = (
    n: number,
    state: DisclosureVersionDates['state'],
    effectiveFrom: string,
    effectiveTo: string | null = null,
  ): DisclosureVersionDates => ({ id: `v${n}`, version: n, state, effectiveFrom, effectiveTo });

  it('gives a new version the number after the highest of its code, and 1 to a code with none', () => {
    expect(nextDisclosureVersion([])).toBe(1);
    expect(nextDisclosureVersion([{ version: 1 }, { version: 3 }, { version: 2 }])).toBe(4);
  });

  it('finds the first other Approved or Retired version in effect on a day of a version, both ends included', () => {
    const draft = { id: 'v9', effectiveFrom: '2024-07-01', effectiveTo: null };
    expect(disclosureClash(draft, [version(1, 'Approved', '2000-01-01')])).toBe(1);
    expect(disclosureClash(draft, [version(1, 'Retired', '2000-01-01', '2024-06-30')])).toBeNull();
    expect(disclosureClash(draft, [version(1, 'Retired', '2000-01-01', '2024-07-01')])).toBe(1);
    // A Draft is in effect on no day, and a version never clashes with itself.
    expect(disclosureClash(draft, [version(2, 'Draft', '2024-01-01')])).toBeNull();
    expect(
      disclosureClash(draft, [{ ...version(9, 'Approved', '2024-07-01'), id: 'v9' }]),
    ).toBeNull();
    // A later version that starts after this one has ended shares no day with it.
    expect(
      disclosureClash({ id: 'v9', effectiveFrom: '2024-01-01', effectiveTo: '2024-03-31' }, [
        version(3, 'Approved', '2024-04-01'),
        version(2, 'Retired', '2023-01-01', '2024-01-01'),
      ]),
    ).toBe(2);
  });

  it('refuses to write a version no approval could ever put in effect (review finding 12)', () => {
    const approved = version(1, 'Approved', '2000-01-01');
    // On or before the first day of the Approved version: no last day of it makes room.
    expect(disclosureUnapprovableFrom('1999-12-31', [approved])).toMatch(
      /^Version 1 of this code is in effect from Jan 1, 2000\..* starts after Jan 1, 2000\.$/,
    );
    expect(disclosureUnapprovableFrom('2000-01-01', [approved])).not.toBeNull();
    expect(disclosureUnapprovableFrom('2000-01-02', [approved])).toBeNull();
    // On or before the last day of a Retired version, which never changes.
    const retired = version(1, 'Retired', '2000-01-01', '2025-12-31');
    expect(disclosureUnapprovableFrom('2025-06-01', [retired])).toMatch(
      /^Version 1 of this code is in effect to Dec 31, 2025\..* starts after Dec 31, 2025\.$/,
    );
    expect(disclosureUnapprovableFrom('2025-12-31', [retired])).not.toBeNull();
    expect(disclosureUnapprovableFrom('2026-01-01', [retired])).toBeNull();
    // A Draft is in effect on no day and stands in the way of nothing.
    expect(
      disclosureUnapprovableFrom('1999-01-01', [version(2, 'Draft', '2030-01-01')]),
    ).toBeNull();
  });

  it('says which version is in effect on a day: Approved or Retired, with the day within its dates', () => {
    const versions = [
      version(1, 'Retired', '2000-01-01', '2024-06-30'),
      version(2, 'Approved', '2024-07-01'),
      version(3, 'Draft', '2025-01-01'),
    ];
    expect(disclosureInEffect(versions, '1999-12-31')).toBeNull();
    expect(disclosureInEffect(versions, '2024-06-30')?.version).toBe(1);
    expect(disclosureInEffect(versions, '2024-07-01')?.version).toBe(2);
    expect(disclosureInEffect(versions, '2026-03-31')?.version).toBe(2);
  });

  it('reads the placeholders a text holds, as often as it holds them', () => {
    expect(
      disclosurePlaceholders(
        'Carried at the mark of {markDate}, rolled forward for cash flows since.',
      ),
    ).toEqual(['markDate']);
    expect(disclosurePlaceholders('These figures are gross of fees and carry.')).toEqual([]);
    expect(disclosurePlaceholders('{b} and {a}, then {a}')).toEqual(['a', 'a', 'b']);
  });

  it('checks that a new wording keeps the fields of the latest version, each as often and no other', () => {
    const latest = 'Carried at the mark of {markDate}, rolled forward for cash flows since.';
    expect(disclosureFieldsToKeep(latest, 'Marked as of {markDate}.')).toBeNull();
    // Missing, twice, or another field beside it: the fields to keep, each once.
    for (const text of ['Marked.', 'From {markDate} to {markDate}.', '{markDate} and {asOf}.'])
      expect(disclosureFieldsToKeep(latest, text), text).toEqual(['markDate']);
    expect(disclosureFieldsToKeep('{b} and {a}, then {a}', '{a} {b}')).toEqual(['a', 'b']);
    // A code whose wording has no field takes none.
    expect(disclosureFieldsToKeep('Gross of fees.', 'Gross of fees and carry.')).toBeNull();
    expect(disclosureFieldsToKeep('Gross of fees.', 'Gross as of {asOf}.')).toEqual([]);
  });

  it('builds the record the machine reads for a command on a version', () => {
    const draft = {
      ...version(2, 'Draft', '2024-07-01'),
      origin: 'written',
      writtenBy: IR,
    };
    const others = [version(1, 'Approved', '2000-01-01'), draft];
    expect(disclosureCommandRecord(draft, others)).toEqual({
      origin: 'written',
      writtenBy: IR,
      clashingVersion: 1,
      clashingSpan: { effectiveFrom: '2000-01-01', effectiveTo: null },
      effectiveFrom: '2024-07-01',
      endDate: null,
    });
    expect(disclosureCommandRecord(draft, others, '2024-12-31').endDate).toBe('2024-12-31');
    // With nothing in the way the record names no version and no days.
    expect(disclosureCommandRecord(draft, [draft])).toMatchObject({
      clashingVersion: null,
      clashingSpan: null,
    });
    // A retired version in the way is named with its last day.
    expect(
      disclosureCommandRecord(draft, [version(1, 'Retired', '2000-01-01', '2024-07-01'), draft]),
    ).toMatchObject({
      clashingVersion: 1,
      clashingSpan: { effectiveFrom: '2000-01-01', effectiveTo: '2024-07-01' },
    });
  });
});

describe('the version a report cites (decision 0031 D25, As built: Group E)', () => {
  const PACKAGE_SCOPE = {
    reports: ['package'],
    bases: ['gross', 'net'],
    formats: ['xlsx', 'docx', 'pptx'],
  };
  const cited = (
    n: number,
    state: DisclosureVersionDates['state'],
    effectiveFrom: string,
    effectiveTo: string | null = null,
    appliesTo: DisclosureLibraryVersion['appliesTo'] = PACKAGE_SCOPE,
  ): DisclosureLibraryVersion => ({
    id: `c${n}`,
    code: 'classification',
    version: n,
    text: `Wording ${n}.`,
    state,
    effectiveFrom,
    effectiveTo,
    appliesTo,
  });
  const grossPackage: DisclosureUse = {
    report: 'package',
    basis: 'gross',
    formats: ['xlsx', 'docx', 'pptx'],
  };
  /** Version 1 retired on the last day of June, version 2 in effect from the first of July, a Draft after. */
  const library = [
    cited(1, 'Retired', '2000-01-01', '2025-06-30'),
    cited(2, 'Approved', '2025-07-01'),
    cited(3, 'Draft', '2025-08-01'),
    { ...cited(1, 'Approved', '2000-01-01'), id: 'b1', code: 'basis_gross', text: 'Gross.' },
  ];

  it('cites the Approved or Retired version in effect on the day, with its number and words, and never a Draft', () => {
    expect(citeDisclosure(library, 'classification', '2025-06-30', grossPackage)).toEqual({
      code: 'classification',
      version: 1,
      text: 'Wording 1.',
    });
    expect(citeDisclosure(library, 'classification', '2025-07-01', grossPackage)).toEqual({
      code: 'classification',
      version: 2,
      text: 'Wording 2.',
    });
    expect(citeDisclosure(library, 'classification', '2025-09-30', grossPackage)).toEqual({
      code: 'classification',
      version: 2,
      text: 'Wording 2.',
    });
    // Each code is read on its own: another code's version is never cited for it.
    expect(citeDisclosure(library, 'basis_gross', '2025-09-30', grossPackage)).toEqual({
      code: 'basis_gross',
      version: 1,
      text: 'Gross.',
    });
    expect(disclosureCiter(library)('classification', '2025-07-01', grossPackage)).toEqual(
      citeDisclosure(library, 'classification', '2025-07-01', grossPackage),
    );
  });

  it('refuses by name a code with no Approved version in effect on the day, and offers no other wording', () => {
    expect(citeDisclosure(library, 'classification', '1999-12-31', grossPackage)).toEqual({
      refused:
        'No Approved version of classification is in effect on Dec 31, 1999, so the package cannot cite it. An approver approves one in the disclosure library first.',
    });
    // A Draft is in effect on no day, and a code the library does not hold has no version.
    const drafts = [cited(1, 'Draft', '2000-01-01')];
    expect(citeDisclosure(drafts, 'classification', '2025-06-30', grossPackage)).toHaveProperty(
      'refused',
    );
    expect(
      citeDisclosure(library, 'no_mark', '2025-06-30', { ...grossPackage, report: 'weekly' }),
    ).toEqual({
      refused:
        'No Approved version of no_mark is in effect on Jun 30, 2025, so the weekly report cannot cite it. An approver approves one in the disclosure library first.',
    });
  });

  it('refuses a version in effect that is not written for the report, its basis or a format of its files, naming what', () => {
    const only = (appliesTo: DisclosureLibraryVersion['appliesTo']) => [
      cited(1, 'Approved', '2000-01-01', null, appliesTo),
    ];
    const tail =
      'so the package cannot cite it. An approver approves a version written for it first.';
    expect(
      citeDisclosure(
        only({ reports: ['weekly'], bases: ['gross'], formats: ['xlsx', 'pdf'] }),
        'classification',
        '2025-06-30',
        grossPackage,
      ),
    ).toEqual({
      refused: `Version 1 of classification, in effect on Jun 30, 2025, is not written for a client package, ${tail}`,
    });
    expect(
      citeDisclosure(only({ ...PACKAGE_SCOPE, bases: ['gross'] }), 'classification', '2025-06-30', {
        ...grossPackage,
        basis: 'net',
        formats: [],
      }),
    ).toEqual({
      refused: `Version 1 of classification, in effect on Jun 30, 2025, is not written for a net package, ${tail}`,
    });
    expect(
      citeDisclosure(
        only({ ...PACKAGE_SCOPE, formats: ['xlsx'] }),
        'classification',
        '2025-06-30',
        grossPackage,
      ),
    ).toEqual({
      refused: `Version 1 of classification, in effect on Jun 30, 2025, is not written for Word and PowerPoint files, ${tail}`,
    });
    // A package that becomes no file asks no format of a version, and one with no basis no basis.
    expect(
      citeDisclosure(
        only({ ...PACKAGE_SCOPE, bases: ['net'], formats: ['pdf'] }),
        'classification',
        '2025-06-30',
        { report: 'package', basis: null, formats: [] },
      ),
    ).toEqual({ code: 'classification', version: 1, text: 'Wording 1.' });
  });
});
