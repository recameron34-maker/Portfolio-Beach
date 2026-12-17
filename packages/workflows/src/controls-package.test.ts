import { describe, expect, it } from 'vitest';
import { attempt } from './machine.js';
import {
  PACKAGE_POSITIONS_UNREAD,
  PACKAGE_PRIOR_RELEASE_UNREAD,
  reportingPackageMachine,
} from './machines.js';
import type { ReportingPackageCommand, ReportingPackageState } from './machines.js';
import {
  PACKAGE_POSITIONS_PROBLEM,
  PACKAGE_PRIOR_RELEASE_PROBLEM,
  REVIEW_COPY_REFUSAL,
  packageCommandRecord,
  packageGenerationRefusal,
  packageHasReviewCopies,
  packagePlansFiles,
  packageStepIsInvestorRelations,
} from './controls-package.js';
import type { PackagePositionCounts, PackagePriorRelease } from './controls-package.js';

const STARTER = '10000000-0000-4000-8000-000000000001';
const SECOND = '10000000-0000-4000-8000-000000000002';
const THIRD = '10000000-0000-4000-8000-000000000003';
const APPROVER = '10000000-0000-4000-8000-000000000004';
const FOURTH = '10000000-0000-4000-8000-000000000006';

describe('packageCommandRecord: who prepared a package, as the machine reads it', () => {
  it('names whoever started it, everyone who ran a generation once each, and whoever submitted it', () => {
    expect(
      packageCommandRecord({
        preparedBy: STARTER,
        changeLog: [{ by: THIRD }, { by: SECOND }, { by: THIRD }],
        submittedBy: SECOND,
      }),
    ).toEqual({
      preparedBy: STARTER,
      generatedBy: [SECOND, THIRD],
      overriddenBy: [],
      submittedBy: SECOND,
      overriddenSinceGeneration: [],
      positionNames: [],
      readsEveryPosition: false,
      readsPriorRelease: false,
    });
    // A Draft: nobody generated it and nobody submitted it.
    expect(packageCommandRecord({ preparedBy: STARTER, changeLog: [], submittedBy: null })).toEqual(
      {
        preparedBy: STARTER,
        generatedBy: [],
        overriddenBy: [],
        submittedBy: null,
        overriddenSinceGeneration: [],
        positionNames: [],
        readsEveryPosition: false,
        readsPriorRelease: false,
      },
    );
  });

  it('names everyone who set or withdrew an override, and the elements overridden after the latest generation, by the order of the change log', () => {
    const one = 'realization:INV-0001';
    const two = 'realization:INV-0002';
    const changeLog = [
      { by: SECOND },
      { by: THIRD, elementId: one },
      { by: SECOND },
      { by: APPROVER, elementId: two },
      { by: THIRD, elementId: two },
    ];
    expect(packageCommandRecord({ preparedBy: STARTER, changeLog, submittedBy: null })).toEqual({
      preparedBy: STARTER,
      generatedBy: [SECOND],
      overriddenBy: [THIRD, APPROVER].sort(),
      submittedBy: null,
      overriddenSinceGeneration: [two],
      positionNames: [],
      readsEveryPosition: false,
      readsPriorRelease: false,
    });
    // The companies the caller names come back as pairs, in the order of the position numbers.
    expect(
      packageCommandRecord({
        preparedBy: STARTER,
        changeLog,
        submittedBy: null,
        positionNames: new Map([
          ['INV-0002', 'Harbor Logistics'],
          ['INV-0001', 'Tidewater Analytics'],
        ]),
      }).positionNames,
    ).toEqual([
      ['INV-0001', 'Tidewater Analytics'],
      ['INV-0002', 'Harbor Logistics'],
    ]);
    // Generated again, nothing is newer; before any generation, every override is.
    expect(
      packageCommandRecord({
        preparedBy: STARTER,
        changeLog: [...changeLog, { by: SECOND }],
        submittedBy: null,
      }).overriddenSinceGeneration,
    ).toEqual([]);
    expect(
      packageCommandRecord({
        preparedBy: STARTER,
        changeLog: changeLog.slice(1, 2),
        submittedBy: null,
      }).overriddenSinceGeneration,
    ).toEqual([one]);
  });

  it('gives the machine a record it refuses each of those people on, and nobody else', () => {
    // FOURTH set an override and the package was generated again since (decision 0031 D23).
    const record = packageCommandRecord({
      preparedBy: STARTER,
      changeLog: [{ by: FOURTH, elementId: 'realization:INV-0001' }, { by: SECOND }],
      submittedBy: THIRD,
    });
    const ok = (state: ReportingPackageState, command: ReportingPackageCommand, actorId: string) =>
      attempt(reportingPackageMachine, state, command, {
        actorId,
        actorRoles: ['approver'],
        reason: 'Agreed with the client',
        record: { ...record },
      }).ok;
    const people = [STARTER, SECOND, THIRD, FOURTH, APPROVER];
    expect(people.map((who) => ok('InReview', 'approve', who))).toEqual([
      false,
      false,
      false,
      false,
      true,
    ]);
    // Nobody has submitted a package whose checks failed: the submitter rule is approve's alone.
    expect(people.map((who) => ok('QAFailed', 'overrideQa', who))).toEqual([
      false,
      false,
      true,
      false,
      true,
    ]);
  });
});

describe('packageCommandRecord: whether the preparer reads every position of the client (decision 0031 S11)', () => {
  // No release on record and none read: the package ties to nothing, and both reads agree.
  const NO_RELEASE: PackagePriorRelease = { onRecord: null, read: null };
  const recordOf = (positions?: PackagePositionCounts) =>
    packageCommandRecord(
      { preparedBy: STARTER, changeLog: [], submittedBy: null },
      positions,
      NO_RELEASE,
    );
  const generation = (positions?: PackagePositionCounts, roles = ['investor_relations']) =>
    attempt(reportingPackageMachine, 'Draft', 'generate', {
      actorId: STARTER,
      actorRoles: roles,
      record: { ...recordOf(positions) },
    });

  it('says so when the preparer read exactly as many positions as are on record', () => {
    expect(recordOf({ onRecord: 6, read: 6 }).readsEveryPosition).toBe(true);
    expect(recordOf({ onRecord: 0, read: 0 }).readsEveryPosition).toBe(true);
  });

  it('does not when the two counts differ either way, or when a count is missing or is no count', () => {
    for (const positions of [
      { onRecord: 6, read: 5 },
      // Both counts come from one snapshot, so a read longer than the count on record is the
      // count gone wrong (a definer that reads no row answers zero): refused, never passed.
      { onRecord: 5, read: 6 },
      { onRecord: 0, read: 4 },
      { onRecord: null, read: 6 },
      { onRecord: 6.5, read: 7 },
      { onRecord: -1, read: 0 },
      { onRecord: Number.NaN, read: 0 },
      { onRecord: 2, read: Number.POSITIVE_INFINITY },
      undefined,
    ])
      expect(recordOf(positions).readsEveryPosition, String(positions?.onRecord)).toBe(false);
  });

  it('answers the refusal of a generation whose preparer does not read every position with a problem of its own, and leaves every other result to the machine', () => {
    const refused = {
      ok: false,
      code: 'precondition',
      message: `reporting_package: ${PACKAGE_POSITIONS_UNREAD}`,
    } as const;
    expect(packageGenerationRefusal(refused)).toEqual({
      status: 422,
      code: PACKAGE_POSITIONS_PROBLEM,
      detail: PACKAGE_POSITIONS_UNREAD,
    });
    expect(PACKAGE_POSITIONS_PROBLEM).toBe('package-positions-unread');
    // The sentence says who must prepare the package, and names nothing and counts nothing.
    expect(PACKAGE_POSITIONS_UNREAD).toContain('a member of each wall on them');
    expect(PACKAGE_POSITIONS_UNREAD).not.toMatch(/\d/);
    for (const other of [
      { ok: true, to: 'Generated' },
      { ...refused, code: 'role' },
      { ...refused, message: 'reporting_package: another rule' },
      { ...refused, message: `capital_notice: ${PACKAGE_POSITIONS_UNREAD}` },
    ] as const)
      expect(packageGenerationRefusal(other)).toBeNull();
  });

  it('gives the machine a record it refuses a generation on, answered with a problem of its own whose sentence names nothing', () => {
    const refused = generation({ onRecord: 6, read: 5 });
    expect(refused).toEqual({
      ok: false,
      code: 'precondition',
      message: `reporting_package: ${PACKAGE_POSITIONS_UNREAD}`,
    });
    expect(packageGenerationRefusal(refused)).toEqual({
      status: 422,
      code: PACKAGE_POSITIONS_PROBLEM,
      detail: PACKAGE_POSITIONS_UNREAD,
    });
    expect(PACKAGE_POSITIONS_PROBLEM).toBe('package-positions-unread');
    // A preparer who reads every position generates as before.
    const passed = generation({ onRecord: 6, read: 6 });
    expect(passed).toEqual({ ok: true, to: 'Generated' });
    expect(packageGenerationRefusal(passed)).toBeNull();
    // Every other refusal is the machine's own, answered as before.
    expect(packageGenerationRefusal(generation({ onRecord: 6, read: 5 }, ['viewer']))).toBeNull();
    expect(
      packageGenerationRefusal(
        attempt(reportingPackageMachine, 'InReview', 'approve', {
          actorId: STARTER,
          actorRoles: ['approver'],
          record: { preparedBy: STARTER },
        }),
      ),
    ).toBeNull();
  });
});

describe('packageCommandRecord: whether the preparer reads the release the package ties to (decision 0031, Amended: S11)', () => {
  const EVERY: PackagePositionCounts = { onRecord: 6, read: 6 };
  const Q1 = { periodEnd: '2025-03-31', version: 1 };
  const recordOf = (prior?: PackagePriorRelease, positions: PackagePositionCounts = EVERY) =>
    packageCommandRecord(
      { preparedBy: STARTER, changeLog: [], submittedBy: null },
      positions,
      prior,
    );
  const generation = (
    prior?: PackagePriorRelease,
    command: 'generate' | 'regenerate' = 'generate',
    positions: PackagePositionCounts = EVERY,
    roles = ['investor_relations'],
  ) =>
    attempt(reportingPackageMachine, command === 'generate' ? 'Draft' : 'QAFailed', command, {
      actorId: STARTER,
      actorRoles: roles,
      record: { ...recordOf(prior, positions) },
    });

  it('says so when the release the preparer reads last is the last release on record, or neither read finds one', () => {
    expect(recordOf({ onRecord: Q1, read: { ...Q1 } }).readsPriorRelease).toBe(true);
    expect(recordOf({ onRecord: null, read: null }).readsPriorRelease).toBe(true);
  });

  it('does not when the preparer reads an older release, or none, or a release the record does not hold, or was not asked', () => {
    for (const prior of [
      // The last release is behind a wall the preparer is outside: their read finds none.
      { onRecord: Q1, read: null },
      // Or an older one, or an earlier version of the same quarter.
      { onRecord: Q1, read: { periodEnd: '2024-12-31', version: 1 } },
      { onRecord: { ...Q1, version: 2 }, read: Q1 },
      // A read that finds a release the record does not hold is the record's read gone wrong.
      { onRecord: null, read: Q1 },
      { onRecord: Q1, read: { ...Q1, version: 2 } },
      // What is no release is never one.
      { onRecord: { periodEnd: '', version: 1 }, read: { periodEnd: '', version: 1 } },
      { onRecord: { ...Q1, version: 0 }, read: { ...Q1, version: 0 } },
      { onRecord: { ...Q1, version: 1.5 }, read: { ...Q1, version: 1.5 } },
      { onRecord: { ...Q1, version: Number.NaN }, read: { ...Q1, version: Number.NaN } },
      undefined,
    ])
      expect(recordOf(prior).readsPriorRelease, JSON.stringify(prior)).toBe(false);
  });

  it('gives the machine a record it refuses generate and regenerate on, answered with a problem of its own whose sentence names nothing', () => {
    for (const command of ['generate', 'regenerate'] as const) {
      const refused = generation({ onRecord: Q1, read: null }, command);
      expect(refused, command).toEqual({
        ok: false,
        code: 'precondition',
        message: `reporting_package: ${PACKAGE_PRIOR_RELEASE_UNREAD}`,
      });
      expect(packageGenerationRefusal(refused), command).toEqual({
        status: 422,
        code: PACKAGE_PRIOR_RELEASE_PROBLEM,
        detail: PACKAGE_PRIOR_RELEASE_UNREAD,
      });
      // A preparer who reads the last release generates as before.
      const passed = generation({ onRecord: Q1, read: Q1 }, command);
      expect(passed, command).toEqual({ ok: true, to: 'Generated' });
      expect(packageGenerationRefusal(passed)).toBeNull();
      // A preparer who reads neither every position nor the last release is told of the
      // positions: that is the first thing to put right.
      expect(
        packageGenerationRefusal(
          generation({ onRecord: Q1, read: null }, command, { onRecord: 6, read: 5 }),
        ),
        command,
      ).toEqual({
        status: 422,
        code: PACKAGE_POSITIONS_PROBLEM,
        detail: PACKAGE_POSITIONS_UNREAD,
      });
      // Whoever may not generate at all is told that first, by the machine.
      const noRole = generation({ onRecord: Q1, read: null }, command, EVERY, ['viewer']);
      expect(noRole).toMatchObject({ ok: false, code: 'role' });
      expect(packageGenerationRefusal(noRole)).toBeNull();
    }
    expect(PACKAGE_PRIOR_RELEASE_PROBLEM).toBe('package-prior-release-unread');
    // The sentence says who must prepare the package. It names no position, company, deal,
    // wall, quarter or version, and gives no count.
    expect(PACKAGE_PRIOR_RELEASE_UNREAD).toBe(
      'The package last released to this client on this basis, for an earlier quarter, holds a position behind a deal wall you are not on. This package ties to that release, so it must be prepared by someone who can read it (a member of each wall on its positions).',
    );
    expect(PACKAGE_PRIOR_RELEASE_UNREAD).not.toMatch(/\d/);
    // Only the package machine's own sentence is answered so.
    expect(
      packageGenerationRefusal({
        ok: false,
        code: 'precondition',
        message: `capital_notice: ${PACKAGE_PRIOR_RELEASE_UNREAD}`,
      }),
    ).toBeNull();
  });
});

describe('packageStepIsInvestorRelations: the steps a person takes as investor relations alone', () => {
  const is = (
    state: ReportingPackageState,
    command: ReportingPackageCommand,
    roles: string[],
  ): boolean => packageStepIsInvestorRelations(state, command, roles);

  it('is every step the table gives to investor relations, whatever second role the person holds', () => {
    for (const second of ['approver', 'operations', 'deal_team', 'auditor']) {
      const roles = ['investor_relations', second];
      expect(is('Draft', 'generate', roles), second).toBe(true);
      expect(is('QAFailed', 'regenerate', roles), second).toBe(true);
      expect(is('QAPassed', 'submit', roles), second).toBe(true);
    }
    expect(is('Draft', 'generate', ['investor_relations'])).toBe(true);
  });

  it('is not a step the person may take under another role of the table', () => {
    // An approver overrides and approves for every client.
    expect(is('QAFailed', 'overrideQa', ['investor_relations', 'approver'])).toBe(false);
    expect(is('InReview', 'approve', ['investor_relations', 'approver'])).toBe(false);
    // Operations release for every client; investor relations for their own.
    expect(is('Approved', 'release', ['investor_relations', 'operations'])).toBe(false);
    expect(is('Approved', 'release', ['operations'])).toBe(false);
    expect(is('Approved', 'release', ['investor_relations', 'approver'])).toBe(true);
    expect(is('Approved', 'release', ['investor_relations'])).toBe(true);
  });

  it('is a send back from QA passed by investor relations alone, never one an approver takes (D18)', () => {
    expect(is('QAPassed', 'sendBack', ['investor_relations'])).toBe(true);
    expect(is('QAPassed', 'sendBack', ['investor_relations', 'operations'])).toBe(true);
    expect(is('QAPassed', 'sendBack', ['investor_relations', 'approver'])).toBe(false);
    expect(is('QAPassed', 'sendBack', ['approver'])).toBe(false);
    // In review and Approved are an approver's alone, so the machine answers investor relations.
    expect(is('InReview', 'sendBack', ['investor_relations'])).toBe(false);
    expect(is('Approved', 'sendBack', ['investor_relations', 'approver'])).toBe(false);
  });

  it('leaves to the machine a command the table refuses and a person who holds none of its roles', () => {
    expect(is('Released', 'generate', ['investor_relations'])).toBe(false);
    expect(is('Draft', 'submit', ['investor_relations', 'approver'])).toBe(false);
    expect(is('Draft', 'generate', ['approver', 'operations'])).toBe(false);
    expect(is('Generated', 'qaPass', ['investor_relations'])).toBe(false);
  });
});

describe('packageHasReviewCopies: the states a package has review copies in (docs/18 section 18)', () => {
  it('is QA passed and In review, and no other state of the machine', () => {
    expect(reportingPackageMachine.states.filter(packageHasReviewCopies)).toEqual([
      'QAPassed',
      'InReview',
    ]);
  });

  it('is every state a package is submitted or approved from: its content is the one an approval would lock', () => {
    const towardApproval = reportingPackageMachine.transitions
      .filter((t) => t.command === 'submit' || t.command === 'approve')
      .map((t) => t.from);
    expect(reportingPackageMachine.states.filter(packageHasReviewCopies)).toEqual(towardApproval);
    expect(REVIEW_COPY_REFUSAL).toBe(
      'A review copy is made only while the package is QA passed or In review.',
    );
  });
});

describe('packagePlansFiles: the states whose page names the files the package will become (decision 0031, S25 decision 8)', () => {
  it('is every state from Generated to In review: its content is generated and not yet approved', () => {
    expect(reportingPackageMachine.states.filter(packagePlansFiles)).toEqual([
      'Generated',
      'QAFailed',
      'QAPassed',
      'InReview',
    ]);
  });

  it('is the state a generation lands in and every state reached from it before the approval, and holds every state with review copies', () => {
    const reached = new Set<ReportingPackageState>(
      reportingPackageMachine.transitions.filter((t) => t.command === 'generate').map((t) => t.to),
    );
    for (let grew = true; grew;) {
      grew = false;
      for (const t of reportingPackageMachine.transitions)
        if (reached.has(t.from) && t.to !== 'Draft' && t.to !== 'Approved' && !reached.has(t.to)) {
          reached.add(t.to);
          grew = true;
        }
    }
    expect(new Set(reportingPackageMachine.states.filter(packagePlansFiles))).toEqual(reached);
    for (const state of reportingPackageMachine.states.filter(packageHasReviewCopies))
      expect(packagePlansFiles(state), state).toBe(true);
    // In Draft a content kept from before a send back is about to be built anew; from Approved on
    // the package has the files themselves.
    for (const state of ['Draft', 'Approved', 'Released'] as const)
      expect(packagePlansFiles(state), state).toBe(false);
  });
});
