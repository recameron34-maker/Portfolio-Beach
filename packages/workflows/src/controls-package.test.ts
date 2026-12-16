import { describe, expect, it } from 'vitest';
import { attempt } from './machine.js';
import { PACKAGE_POSITIONS_UNREAD, reportingPackageMachine } from './machines.js';
import type { ReportingPackageCommand, ReportingPackageState } from './machines.js';
import {
  PACKAGE_POSITIONS_PROBLEM,
  REVIEW_COPY_REFUSAL,
  packageCommandRecord,
  packageHasReviewCopies,
  packagePlansFiles,
  packagePositionsRefusal,
  packageStepIsInvestorRelations,
} from './controls-package.js';
import type { PackagePositionCounts } from './controls-package.js';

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
  const recordOf = (positions?: PackagePositionCounts) =>
    packageCommandRecord({ preparedBy: STARTER, changeLog: [], submittedBy: null }, positions);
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
    expect(packagePositionsRefusal(refused)).toEqual({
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
      expect(packagePositionsRefusal(other)).toBeNull();
  });

  it('gives the machine a record it refuses a generation on, answered with a problem of its own whose sentence names nothing', () => {
    const refused = generation({ onRecord: 6, read: 5 });
    expect(refused).toEqual({
      ok: false,
      code: 'precondition',
      message: `reporting_package: ${PACKAGE_POSITIONS_UNREAD}`,
    });
    expect(packagePositionsRefusal(refused)).toEqual({
      status: 422,
      code: PACKAGE_POSITIONS_PROBLEM,
      detail: PACKAGE_POSITIONS_UNREAD,
    });
    expect(PACKAGE_POSITIONS_PROBLEM).toBe('package-positions-unread');
    // A preparer who reads every position generates as before.
    const passed = generation({ onRecord: 6, read: 6 });
    expect(passed).toEqual({ ok: true, to: 'Generated' });
    expect(packagePositionsRefusal(passed)).toBeNull();
    // Every other refusal is the machine's own, answered as before.
    expect(packagePositionsRefusal(generation({ onRecord: 6, read: 5 }, ['viewer']))).toBeNull();
    expect(
      packagePositionsRefusal(
        attempt(reportingPackageMachine, 'InReview', 'approve', {
          actorId: STARTER,
          actorRoles: ['approver'],
          record: { preparedBy: STARTER },
        }),
      ),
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
