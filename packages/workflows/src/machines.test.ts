import { describe, expect, it } from 'vitest';
import {
  all,
  attempt,
  flag,
  forbiddenPairs,
  isAmong,
  notAmong,
  notSameAs,
  requireReason,
} from './machine.js';
import type { Check, Machine, TransitionContext, TransitionResult } from './machine.js';
import type {
  CapitalNoticeState,
  ClosingState,
  DealStage,
  ReportingPackageState,
} from './machines.js';
import {
  MACHINES,
  PACKAGE_POSITIONS_UNREAD,
  PACKAGE_PRIOR_RELEASE_UNREAD,
  SUPERSEDED_REASONS,
  capitalNoticeMachine,
  closingMachine,
  dealStageMachine,
  documentClassificationMachine,
  exceptionMachine,
  extractionRunMachine,
  nextStepMachine,
  rememberedLabelMachine,
  reportOverrideMachine,
  reportingPackageMachine,
  scheduleEntryMachine,
  stagingMachine,
  underwritingCaseMachine,
  valuationMachine,
  valuationSuggestionMachine,
  taskMachine,
  weeklyIssueMachine,
  wireInstructionMachine,
} from './machines.js';

const OPS = '10000000-0000-4000-8000-000000000003';
const OPS2 = '10000000-0000-4000-8000-000000000005';
const DEAL = '10000000-0000-4000-8000-000000000002';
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

/** The checks an all() keeps, so a test can prove their order. */
const checksOf = (precondition: Check | undefined): readonly Check[] =>
  (precondition as { checks?: readonly Check[] } | undefined)?.checks ?? [];

/** A context that satisfies every precondition in every machine, so allowed rows can be exercised generically. */
const happyRecord = {
  inputsComplete: true,
  validationPassed: true,
  preparedBy: OPS,
  lockHash: 'abc',
  edited: true,
  documentIndexed: true,
  bankFieldsExtracted: false,
  standsOut: false,
  ticketExists: true,
  ticketPreparedBy: OPS,
  wireVerified: true,
  wireChangedWithinHold: false,
  ticketApproved: true,
  // A payment that answers the notice is on record, and its money did not leave through our ticket.
  paymentOnRecord: true,
  fundedHere: false,
  passReasonCode: 'valuation',
  requiredTasksDone: true,
  icDecisionRecorded: true,
  closingRecordReady: true,
  closingChecklistComplete: true,
  allocationTiedOut: true,
  proposedBy: OPS,
  callbackConfirmed: true,
  newerVerifiedExists: true,
  requiredItemsComplete: true,
  confidenceAboveThreshold: true,
  sameHashAsExisting: true,
  schemaRetries: 0,
  transientRetries: 0,
  lastErrorKind: 'transient',
  appliedPeriod: '2025-06-30',
  enteredBy: DEAL,
  hasSource: true,
  correctedBySameDate: true,
  // A version carrying a suggested mark names its source reviewers; none of them acts below.
  sourceReviewers: [OPS2],
  hasValue: true,
  versionInProgress: false,
  draftOpen: true,
  supersededReason: 'better_source',
  // The preparer of a package reads every position of its client (decision 0031 S11).
  readsEveryPosition: true,
  readsPriorRelease: true,
  // A disclosure version another person wrote, clashing with no other version, retired in June.
  origin: 'written',
  writtenBy: OPS,
  clashingVersion: null,
  clashingSpan: null,
  effectiveFrom: '2025-01-01',
  endDate: '2025-06-30',
  // An override, on a package in Draft, of an element a template of its files marks, naming a
  // position its content holds; nobody acting set one before, and none is newer than the
  // latest generation (docs/18 sections 5 and 19).
  packageState: 'Draft',
  positionHeld: true,
  allowedValues: ['none', 'partial', 'full'],
  overrideValue: 'partial',
  elementWords: 'the realization of INV-0001',
  overriddenBy: [],
  overriddenSinceGeneration: [],
  // A statistic another person proposed as of March 2025, read in June 2025, expiring in 2030,
  // whose rule still counts its value at its as-of date.
  asOf: '2025-03-31',
  expiresAt: '2030-06-30',
  today: '2025-06-30',
  value: '12',
  recounted: '12',
  // A value a schedule states, for a date with none locked; a replaced one was reopened first.
  sourceNamed: true,
  valueLocked: false,
  lockedVersionReopened: true,
  // The person a next step is given to, and who wrote its note.
  people: [HEAD, DEAL],
  // A day of a repeated entry of the schedule that can be left out, or put back.
  dayFault: null,
  // A label that was tried on the papers on record and reads each as it was approved.
  readsWrong: false,
};

interface CtxOverrides {
  actorId?: string;
  /** null removes the reason entirely (the default context always carries one). */
  reason?: string | null;
  record?: TransitionContext['record'];
}

const ctx = (roles: string[], extra: CtxOverrides = {}): TransitionContext => {
  const out: TransitionContext = {
    actorId: extra.actorId ?? HEAD,
    actorRoles: roles,
    record: extra.record ?? happyRecord,
  };
  if (extra.reason !== null) out.reason = extra.reason ?? 'documented reason';
  return out;
};

describe('every machine in docs/18', () => {
  for (const [key, machine] of Object.entries(MACHINES) as [string, Machine<string, string>][]) {
    describe(`${key} (${machine.name})`, () => {
      it('declares states, commands, an initial state and terminal states consistently', () => {
        expect(machine.states).toContain(machine.initial);
        const entries = machine.entries ?? [machine.initial];
        expect(entries).toContain(machine.initial);
        for (const entry of entries) expect(machine.states).toContain(entry);
        for (const t of machine.terminal) expect(machine.states).toContain(t);
        for (const t of machine.transitions) {
          expect(machine.states, `${t.from} is not a state`).toContain(t.from);
          expect(machine.states, `${t.to} is not a state`).toContain(t.to);
          expect(machine.commands, `${t.command} is not a command`).toContain(t.command);
          expect(t.roles.length).toBeGreaterThan(0);
        }
      });

      it('has no transition out of a terminal state', () => {
        for (const t of machine.transitions)
          expect(machine.terminal, `${t.from} is terminal`).not.toContain(t.from);
      });

      for (const t of machine.transitions) {
        it(`allows ${t.from} --${t.command}--> ${t.to} for ${t.roles.join('|')}`, () => {
          const r = attempt(machine, t.from, t.command, ctx([...t.roles]));
          expect(r).toEqual({ ok: true, to: t.to });
        });
        it(`rejects ${t.from} --${t.command}--> for a role outside ${t.roles.join('|')}`, () => {
          // Outside every row of the move: a reader finishes the task that was given to them.
          const takes = machine.transitions
            .filter(({ from, command }) => from === t.from && command === t.command)
            .flatMap(({ roles }) => roles);
          const outside = takes.includes('viewer') ? 'service' : 'viewer';
          expect(takes).not.toContain(outside);
          const r = attempt(machine, t.from, t.command, ctx([outside]));
          expect(r.ok).toBe(false);
          if (!r.ok) expect(r.code).toBe('role');
        });
      }

      const forbidden = forbiddenPairs(machine);
      it(`rejects all ${forbidden.length} (state, command) pairs the table does not list`, () => {
        expect(forbidden.length).toBeGreaterThan(0);
        for (const { from, command } of forbidden) {
          // Even an actor holding every role is refused: the table, not the role, decides.
          const r = attempt(
            machine,
            from,
            command,
            ctx([
              'operations',
              'deal_team',
              'approver',
              'service',
              'investor_relations',
              'platform_admin',
            ]),
          );
          expect(r.ok, `${from} ${command} should be forbidden`).toBe(false);
          if (!r.ok) expect(r.code).toBe('forbidden');
        }
      });
    });
  }
});

describe('valuation preconditions (docs/18 section 1, SEC-5.6)', () => {
  it('needs complete inputs and passed validation to prepare', () => {
    const r = attempt(
      valuationMachine,
      'Draft',
      'prepare',
      ctx(['operations'], { record: { ...happyRecord, inputsComplete: false } }),
    );
    expect(r).toMatchObject({ ok: false, code: 'precondition' });
  });
  it('the preparer cannot approve or lock their own valuation', () => {
    expect(
      attempt(
        valuationMachine,
        'OpsPrepared',
        'dealTeamApprove',
        ctx(['deal_team'], { actorId: OPS }),
      ).ok,
    ).toBe(false);
    expect(
      attempt(valuationMachine, 'DealTeamApproved', 'lock', ctx(['approver'], { actorId: OPS })).ok,
    ).toBe(false);
    expect(
      attempt(
        valuationMachine,
        'OpsPrepared',
        'dealTeamApprove',
        ctx(['deal_team'], { actorId: DEAL }),
      ).ok,
    ).toBe(true);
  });
  it('locking needs a lock hash; sending back and reopening need a reason', () => {
    expect(
      attempt(
        valuationMachine,
        'DealTeamApproved',
        'lock',
        ctx(['approver'], { record: { ...happyRecord, lockHash: '' } }),
      ).ok,
    ).toBe(false);
    expect(
      attempt(valuationMachine, 'OpsPrepared', 'sendBack', ctx(['operations'], { reason: '  ' }))
        .ok,
    ).toBe(false);
    const reopen = attempt(
      valuationMachine,
      'Locked',
      'reopen',
      ctx(['approver'], { reason: null }),
    );
    expect(reopen).toMatchObject({
      ok: false,
      code: 'precondition',
      message: expect.stringContaining('reason') as string,
    });
  });
});

describe('valuation: the source reviewers of a suggested mark (docs/18 sections 1 and 14, SEC-5.6)', () => {
  const REFUSAL =
    'valuation: whoever approved or typed a figure behind the suggestion on this valuation cannot approve the valuation (SEC-5.6)';
  const approve = (actorId: string, record: Record<string, unknown>): TransitionResult<string> =>
    attempt(
      valuationMachine,
      'OpsPrepared',
      'dealTeamApprove',
      ctx(['deal_team'], { actorId, record: { ...happyRecord, ...record } }),
    );
  const lock = (actorId: string, record: Record<string, unknown>): TransitionResult<string> =>
    attempt(
      valuationMachine,
      'DealTeamApproved',
      'lock',
      ctx(['approver'], { actorId, record: { ...happyRecord, ...record } }),
    );

  it('refuses both approvals to every source reviewer, and to nobody else', () => {
    const sourceReviewers = [DEAL, HEAD];
    for (const actorId of sourceReviewers) {
      expect(approve(actorId, { sourceReviewers })).toEqual({
        ok: false,
        code: 'precondition',
        message: REFUSAL,
      });
      expect(lock(actorId, { sourceReviewers })).toEqual({
        ok: false,
        code: 'precondition',
        message: REFUSAL,
      });
    }
    // A second person on the deal team and an approver who reviewed nothing take them.
    expect(approve(OPS2, { sourceReviewers })).toEqual({ ok: true, to: 'DealTeamApproved' });
    expect(lock(OPS2, { sourceReviewers })).toEqual({ ok: true, to: 'Locked' });
  });

  it('bars nobody on a version that names no source reviewers', () => {
    const { sourceReviewers: _dropped, ...unnamed } = happyRecord;
    for (const record of [
      unnamed,
      { ...unnamed, sourceReviewers: [] },
      { ...unnamed, sourceReviewers: null },
    ]) {
      expect(
        attempt(
          valuationMachine,
          'OpsPrepared',
          'dealTeamApprove',
          ctx(['deal_team'], { actorId: DEAL, record }),
        ),
      ).toEqual({ ok: true, to: 'DealTeamApproved' });
      expect(
        attempt(valuationMachine, 'DealTeamApproved', 'lock', ctx(['approver'], { record })),
      ).toEqual({ ok: true, to: 'Locked' });
    }
  });

  it('never passes on a list it cannot read', () => {
    // A single id where the list belongs is a mistake of the caller, not a reason to approve.
    for (const sourceReviewers of [DEAL, { [DEAL]: true }, 0])
      expect(approve(OPS2, { sourceReviewers })).toEqual({
        ok: false,
        code: 'precondition',
        message: "valuation: the record's sourceReviewers must be a list of people",
      });
  });

  it('judges the preparer first, then the source reviewers, then the lock hash', () => {
    const record = { ...happyRecord, sourceReviewers: [OPS, HEAD], lockHash: '' };
    // The preparer who also reviewed a source is told they prepared it.
    expect(approve(OPS, record)).toEqual({
      ok: false,
      code: 'precondition',
      message: 'valuation: the preparer cannot approve their own valuation (SEC-5.6)',
    });
    // A source reviewer is refused before the missing hash is.
    expect(lock(HEAD, record)).toEqual({ ok: false, code: 'precondition', message: REFUSAL });
    const row = (command: string) =>
      valuationMachine.transitions.find((t) => t.command === command)?.precondition;
    expect(
      checksOf(row('dealTeamApprove')).map((c) => c(ctx(['deal_team'], { actorId: OPS, record }))),
    ).toEqual([
      'the preparer cannot approve their own valuation (SEC-5.6)',
      'whoever approved or typed a figure behind the suggestion on this valuation cannot approve the valuation (SEC-5.6)',
    ]);
    expect(
      checksOf(row('lock')).map((c) => c(ctx(['approver'], { actorId: OPS, record }))),
    ).toEqual([
      'the preparer cannot approve their own valuation (SEC-5.6)',
      'whoever approved or typed a figure behind the suggestion on this valuation cannot approve the valuation (SEC-5.6)',
      'lock hash must be computed over inputs and value',
    ]);
  });

  it('leaves preparing, sending back and reopening to a source reviewer', () => {
    // The rule is about the two approvals: a reviewer of the source may still do the other steps.
    const record = { ...happyRecord, sourceReviewers: [HEAD] };
    for (const [from, command, role] of [
      ['Draft', 'prepare', 'operations'],
      ['OpsPrepared', 'sendBack', 'operations'],
      ['Locked', 'reopen', 'approver'],
    ] as const)
      expect(
        attempt(valuationMachine, from, command, ctx([role], { actorId: HEAD, record })).ok,
        command,
      ).toBe(true);
  });
});

describe('a staged row with a problem (docs/18 section 2)', () => {
  it('reads well again once it was edited, or compared again with the record', () => {
    const again = (role: string, record: TransitionContext['record']) =>
      attempt(stagingMachine, 'flagged', 'revalidate', ctx([role], { record }));
    for (const record of [{ edited: true }, { comparedAgain: true }]) {
      expect(again('operations', record)).toEqual({ ok: true, to: 'validated' });
      for (const role of EVERY_ROLE.filter((r) => r !== 'operations'))
        expect(again(role, record).ok, role).toBe(false);
    }
    for (const record of [{}, { edited: false }, { edited: false, comparedAgain: 'yes' }])
      expect(again('operations', record)).toEqual({
        ok: false,
        code: 'precondition',
        message: 'staging: a flagged row must be edited before revalidation',
      });
  });
});

describe('capital notice preconditions (docs/18 section 3, SEC-12)', () => {
  it('a notice is read from its document, or was read in the row a person approved', () => {
    const extract = (role: string, record: TransitionContext['record']) =>
      attempt(capitalNoticeMachine, 'Received', 'extract', ctx([role], { record }));
    const unread = { ...happyRecord, documentIndexed: false };
    for (const record of [
      unread,
      { ...unread, rowApproved: false },
      { ...unread, rowApproved: 'yes' },
    ])
      expect(extract('service', record)).toEqual({
        ok: false,
        code: 'precondition',
        message: 'capital_notice: the notice document must be indexed first',
      });
    expect(extract('service', { ...unread, rowApproved: true })).toEqual({
      ok: true,
      to: 'Extracted',
    });
    // It stays a step of the system, whoever approved the row.
    for (const role of EVERY_ROLE.filter((r) => r !== 'service'))
      expect(extract(role, { ...unread, rowApproved: true }).ok, role).toBe(false);
  });
  it('a notice with extracted bank fields can never be reviewed', () => {
    expect(
      attempt(
        capitalNoticeMachine,
        'Extracted',
        'review',
        ctx(['operations'], { record: { ...happyRecord, bankFieldsExtracted: true } }),
      ).ok,
    ).toBe(false);
  });
  it('a notice that stands out is reviewed with the reason why it is right, and no other needs one', () => {
    const review = (record: TransitionContext['record'], reason: string | null = null) =>
      attempt(capitalNoticeMachine, 'Extracted', 'review', ctx(['operations'], { record, reason }));
    const { standsOut: _known, ...unknown } = happyRecord;
    // What nobody looked at is no notice that fits.
    for (const record of [
      { ...happyRecord, standsOut: true },
      { ...happyRecord, standsOut: 'no' },
      unknown,
    ]) {
      for (const reason of [null, '', '   '])
        expect(review(record, reason)).toEqual({
          ok: false,
          code: 'precondition',
          message:
            'capital_notice: something about this notice stands out: a reason is required that says why it is right',
        });
      expect(review(record, 'The other vehicle joined at the second closing.')).toEqual({
        ok: true,
        to: 'Reviewed',
      });
    }
    expect(review(happyRecord)).toEqual({ ok: true, to: 'Reviewed' });
    // The reason opens no other gate.
    expect(
      review({ ...happyRecord, standsOut: true, bankFieldsExtracted: true }, 'It is right.').ok,
    ).toBe(false);
  });
  it('a ticket needs a different approver, a verified wire and no recent change', () => {
    expect(
      attempt(
        capitalNoticeMachine,
        'TicketDrafted',
        'approveTicket',
        ctx(['approver'], { actorId: OPS }),
      ).ok,
    ).toBe(false);
    expect(
      attempt(
        capitalNoticeMachine,
        'TicketDrafted',
        'approveTicket',
        ctx(['approver'], { record: { ...happyRecord, wireVerified: false } }),
      ).ok,
    ).toBe(false);
    expect(
      attempt(
        capitalNoticeMachine,
        'TicketDrafted',
        'approveTicket',
        ctx(['approver'], { record: { ...happyRecord, wireChangedWithinHold: true } }),
      ).ok,
    ).toBe(false);
    expect(
      attempt(capitalNoticeMachine, 'TicketDrafted', 'approveTicket', ctx(['approver'])).ok,
    ).toBe(true);
  });
  it('a wire change sends an approved ticket back to draft', () => {
    expect(
      attempt(capitalNoticeMachine, 'TicketApproved', 'wireChanged', ctx(['service'])),
    ).toEqual({ ok: true, to: 'TicketDrafted' });
  });
  it('approval is refused first when no trade ticket is drafted, whoever asks', () => {
    const noTicket = { ...happyRecord, ticketExists: false, wireVerified: false };
    for (const [role, actorId] of [
      ['approver', OPS],
      ['approver', HEAD],
      ['operations', OPS2],
    ] as const) {
      expect(
        attempt(
          capitalNoticeMachine,
          'TicketDrafted',
          'approveTicket',
          ctx([role], { actorId, record: noTicket }),
        ),
      ).toEqual({
        ok: false,
        code: 'precondition',
        message: 'capital_notice: no trade ticket is drafted',
      });
    }
    // A record that says nothing about a ticket has none.
    const { ticketExists: _dropped, ...silent } = happyRecord;
    expect(
      attempt(
        capitalNoticeMachine,
        'TicketDrafted',
        'approveTicket',
        ctx(['approver'], { record: silent }),
      ).ok,
    ).toBe(false);
    // The ticket check comes before the dual-control and wire checks, and every check stays listed.
    const approve = capitalNoticeMachine.transitions.find((t) => t.command === 'approveTicket');
    expect(
      checksOf(approve?.precondition).map((c) =>
        c(ctx(['approver'], { record: { ...happyRecord, ticketExists: false } })),
      ),
    ).toEqual(['no trade ticket is drafted', null, null, null, null, null]);
  });
  it('inside the hold window after a verified change the release needs a third person (SEC-12.3)', () => {
    const approve = (actorId: string, record: Record<string, unknown>): TransitionResult<string> =>
      attempt(
        capitalNoticeMachine,
        'TicketDrafted',
        'approveTicket',
        ctx(['approver', 'operations'], { actorId, record: { ...happyRecord, ...record } }),
      );
    // The person whose callback verified the change is the second person, never the third.
    expect(
      approve(OPS2, { wireProposedByWithinHold: DEAL, wireVerifiedByWithinHold: OPS2 }),
    ).toEqual({
      ok: false,
      code: 'precondition',
      message:
        'capital_notice: the wire instruction changed recently: the person who verified the change cannot approve the release, a third person must (SEC-12.3)',
    });
    // Nor is the person who proposed the change.
    expect(
      approve(OPS2, { wireProposedByWithinHold: OPS2, wireVerifiedByWithinHold: DEAL }),
    ).toEqual({
      ok: false,
      code: 'precondition',
      message:
        'capital_notice: the wire instruction changed recently: the person who proposed the change cannot approve the release, a third person must (SEC-12.3)',
    });
    expect(
      approve(HEAD, { wireProposedByWithinHold: DEAL, wireVerifiedByWithinHold: OPS2 }),
    ).toEqual({
      ok: true,
      to: 'TicketApproved',
    });
    // No change inside the window (null), or a record that names none: the dual control rule stands.
    expect(
      approve(OPS2, { wireProposedByWithinHold: null, wireVerifiedByWithinHold: null }),
    ).toEqual({ ok: true, to: 'TicketApproved' });
    expect(approve(OPS2, {})).toEqual({ ok: true, to: 'TicketApproved' });
    // The preparer, the verified instruction and a pending change are judged first.
    const row = capitalNoticeMachine.transitions.find((t) => t.command === 'approveTicket');
    expect(
      checksOf(row?.precondition).map((c) =>
        c(
          ctx(['operations'], {
            actorId: OPS2,
            record: {
              ...happyRecord,
              wireProposedByWithinHold: OPS2,
              wireVerifiedByWithinHold: OPS2,
            },
          }),
        ),
      ),
    ).toEqual([
      null,
      null,
      null,
      null,
      'the wire instruction changed recently: the person who proposed the change cannot approve the release, a third person must (SEC-12.3)',
      'the wire instruction changed recently: the person who verified the change cannot approve the release, a third person must (SEC-12.3)',
    ]);
  });
  it('funding is confirmed only against an approved ticket', () => {
    expect(
      attempt(
        capitalNoticeMachine,
        'TicketApproved',
        'confirmFunding',
        ctx(['operations'], { record: { ...happyRecord, ticketApproved: false } }),
      ),
    ).toEqual({
      ok: false,
      code: 'precondition',
      message: 'capital_notice: the ticket is not approved',
    });
    expect(
      attempt(capitalNoticeMachine, 'TicketApproved', 'confirmFunding', ctx(['operations'])),
    ).toEqual({ ok: true, to: 'Funded' });
    for (const role of EVERY_ROLE.filter((r) => r !== 'operations'))
      expect(
        attempt(capitalNoticeMachine, 'TicketApproved', 'confirmFunding', ctx([role])),
      ).toMatchObject({ ok: false, code: 'role' });
  });
});

describe('a capital notice settled by its payment (docs/18 section 3, decision 0041 D14)', () => {
  const BEFORE_APPROVAL = ['Received', 'Extracted', 'Reviewed', 'TicketDrafted'] as const;
  const MAY = ['service', 'operations'];
  const settle = (from: CapitalNoticeState, roles: string[], record = {}) =>
    attempt(
      capitalNoticeMachine,
      from,
      'settle',
      ctx(roles, { reason: null, record: { ...happyRecord, ...record } }),
    );
  const reopen = (from: CapitalNoticeState, roles: string[], extra: CtxOverrides = {}) =>
    attempt(capitalNoticeMachine, from, 'reopen', ctx(roles, extra));

  it('is settled from every state before its ticket is approved, by the system or operations', () => {
    for (const from of BEFORE_APPROVAL) {
      for (const role of MAY)
        expect(settle(from, [role]), `${from} ${role}`).toEqual({ ok: true, to: 'Reconciled' });
      for (const role of EVERY_ROLE.filter((r) => !MAY.includes(r)))
        expect(settle(from, [role]), `${from} ${role}`).toMatchObject({ ok: false, code: 'role' });
    }
  });
  it('is settled only by a payment on record', () => {
    for (const from of BEFORE_APPROVAL)
      for (const paymentOnRecord of [false, undefined, null, 'yes'])
        expect(settle(from, ['service'], { paymentOnRecord })).toEqual({
          ok: false,
          code: 'precondition',
          message:
            'capital_notice: no payment on record answers this notice: it takes an approved cash flow of the same investment or commitment, the same way, for the whole amount',
        });
  });
  it('is never settled once its ticket is approved: funding goes on as it did', () => {
    for (const from of ['TicketApproved', 'Funded', 'Reconciled'] as const)
      expect(settle(from, EVERY_ROLE), from).toEqual({
        ok: false,
        code: 'forbidden',
        message: `capital_notice: settle is not allowed from ${from}`,
      });
  });
  it('opens again to be reviewed, with a reason, when its payment is not one any more', () => {
    for (const role of MAY)
      expect(reopen('Reconciled', [role])).toEqual({ ok: true, to: 'Extracted' });
    for (const role of EVERY_ROLE.filter((r) => !MAY.includes(r)))
      expect(reopen('Reconciled', [role])).toMatchObject({ ok: false, code: 'role' });
    for (const reason of [null, '', '  '])
      expect(reopen('Reconciled', ['operations'], { reason })).toEqual({
        ok: false,
        code: 'precondition',
        message: 'capital_notice: a reason is required',
      });
  });
  it('a notice funded through its ticket never opens again, and nothing else does either', () => {
    for (const fundedHere of [true, undefined, null])
      expect(reopen('Reconciled', EVERY_ROLE, { record: { ...happyRecord, fundedHere } })).toEqual({
        ok: false,
        code: 'precondition',
        message:
          'capital_notice: this notice was funded through its trade ticket, so it stays reconciled',
      });
    for (const from of capitalNoticeMachine.states.filter((s) => s !== 'Reconciled'))
      expect(reopen(from, EVERY_ROLE), from).toMatchObject({ ok: false, code: 'forbidden' });
  });
  it('releases no money: only an approval reaches TicketApproved, only operations fund (SEC-12.3)', () => {
    const into = (state: CapitalNoticeState) =>
      capitalNoticeMachine.transitions
        .filter((t) => t.to === state)
        .map((t) => `${t.from} ${t.command} ${t.roles.join('|')}`);
    expect(into('TicketApproved')).toEqual(['TicketDrafted approveTicket approver|operations']);
    expect(into('Funded')).toEqual(['TicketApproved confirmFunding operations']);
  });
});

describe('deal stage preconditions (docs/18 section 4)', () => {
  it('passing needs a reason code from any live stage; Closed cannot be passed', () => {
    expect(
      attempt(
        dealStageMachine,
        'Diligence',
        'pass',
        ctx(['deal_team'], { record: { ...happyRecord, passReasonCode: '' } }),
      ).ok,
    ).toBe(false);
    expect(attempt(dealStageMachine, 'Diligence', 'pass', ctx(['deal_team']))).toEqual({
      ok: true,
      to: 'Passed',
    });
    expect(attempt(dealStageMachine, 'Closed', 'pass', ctx(['deal_team']))).toMatchObject({
      ok: false,
      code: 'forbidden',
    });
  });
  it('the IC gate needs required tasks done, or an Approver override with a reason', () => {
    const open = { ...happyRecord, requiredTasksDone: false };
    expect(
      attempt(dealStageMachine, 'Diligence', 'advance', ctx(['deal_team'], { record: open })).ok,
    ).toBe(false);
    expect(
      attempt(
        dealStageMachine,
        'Diligence',
        'advance',
        ctx(['approver'], { record: open, reason: null }),
      ).ok,
    ).toBe(false);
    expect(
      attempt(
        dealStageMachine,
        'Diligence',
        'advance',
        ctx(['approver'], { record: open, reason: 'Outstanding item is immaterial' }),
      ),
    ).toEqual({ ok: true, to: 'IC' });
  });
  it('closing needs the checklist complete and allocations tied out', () => {
    expect(
      attempt(
        dealStageMachine,
        'Closing',
        'advance',
        ctx(['operations'], { record: { ...happyRecord, closingChecklistComplete: false } }),
      ).ok,
    ).toBe(false);
    expect(
      attempt(
        dealStageMachine,
        'Closing',
        'advance',
        ctx(['operations'], { record: { ...happyRecord, allocationTiedOut: false } }),
      ).ok,
    ).toBe(false);
    expect(attempt(dealStageMachine, 'Closing', 'advance', ctx(['deal_team'])).ok).toBe(false);
  });
  it('opening closing needs a closing record with a close date and a commitment', () => {
    for (const role of ['deal_team', 'operations']) {
      expect(
        attempt(
          dealStageMachine,
          'Approved',
          'advance',
          ctx([role], { record: { ...happyRecord, closingRecordReady: false } }),
        ),
      ).toEqual({
        ok: false,
        code: 'precondition',
        message: 'deal_stage: a close date and commitment are required to open closing',
      });
      expect(attempt(dealStageMachine, 'Approved', 'advance', ctx([role]))).toEqual({
        ok: true,
        to: 'Closing',
      });
    }
    for (const role of EVERY_ROLE.filter((r) => r !== 'deal_team' && r !== 'operations'))
      expect(attempt(dealStageMachine, 'Approved', 'advance', ctx([role]))).toMatchObject({
        ok: false,
        code: 'role',
      });
  });
  it('walks Sourced to Closed in order', () => {
    const path: string[] = [];
    let state: DealStage = 'Sourced';
    const roles = ['deal_team', 'approver', 'operations'];
    while (state !== 'Closed') {
      const r: TransitionResult<DealStage> = attempt(
        dealStageMachine,
        state,
        'advance',
        ctx(roles),
      );
      if (!r.ok) throw new Error(r.message);
      state = r.to;
      path.push(state);
    }
    expect(path).toEqual([
      'Screening',
      'Prescreen',
      'Diligence',
      'IC',
      'Approved',
      'Closing',
      'Closed',
    ]);
  });
});

describe('reporting package, documents and extraction (docs/18 sections 5 to 7)', () => {
  it('a failed QA check can only be overridden by an approver with a reason', () => {
    expect(
      attempt(reportingPackageMachine, 'QAFailed', 'overrideQa', ctx(['investor_relations'])).ok,
    ).toBe(false);
    expect(
      attempt(reportingPackageMachine, 'QAFailed', 'overrideQa', ctx(['approver'], { reason: '' }))
        .ok,
    ).toBe(false);
    expect(attempt(reportingPackageMachine, 'QAFailed', 'overrideQa', ctx(['approver']))).toEqual({
      ok: true,
      to: 'QAPassed',
    });
    expect(
      attempt(reportingPackageMachine, 'InReview', 'approve', ctx(['approver'], { actorId: OPS }))
        .ok,
    ).toBe(false);
  });
  it('refuses the approval of whoever started the package, ran one of its generations or submitted it (SEC-5.6)', () => {
    // OPS started it, OPS2 and DEAL each ran a generation, HEAD submitted it.
    const record = { preparedBy: OPS, generatedBy: [OPS2, DEAL], submittedBy: HEAD };
    const approve = (actorId: string, over: Record<string, unknown> = {}) =>
      attempt(
        reportingPackageMachine,
        'InReview',
        'approve',
        ctx(['approver', 'investor_relations'], { actorId, record: { ...record, ...over } }),
      );
    expect(approve(OPS)).toEqual({
      ok: false,
      code: 'precondition',
      message: 'reporting_package: the package preparer cannot approve it (SEC-5.6)',
    });
    for (const generator of [OPS2, DEAL])
      expect(approve(generator)).toEqual({
        ok: false,
        code: 'precondition',
        message:
          'reporting_package: whoever ran a generation of the package cannot approve it (SEC-5.6)',
      });
    expect(approve(HEAD)).toEqual({
      ok: false,
      code: 'precondition',
      message:
        'reporting_package: whoever submitted the package for review cannot approve it (SEC-5.6)',
    });
    // A fifth person approves; so does the submitter of another package.
    const OTHER = '10000000-0000-4000-8000-000000000009';
    expect(approve(OTHER)).toEqual({ ok: true, to: 'Approved' });
    expect(approve(HEAD, { submittedBy: OTHER })).toEqual({ ok: true, to: 'Approved' });
    // A list that cannot be read is refused: the control never passes by default.
    expect(approve(OTHER, { generatedBy: OPS2 })).toMatchObject({
      ok: false,
      code: 'precondition',
    });
  });
  it('refuses the override of whoever started the package or ran one of its generations, reason or not (SEC-5.6)', () => {
    const record = { preparedBy: OPS, generatedBy: [OPS, OPS2] };
    const override = (actorId: string, reason: string | null = 'Agreed with the client') =>
      attempt(
        reportingPackageMachine,
        'QAFailed',
        'overrideQa',
        ctx(['approver', 'investor_relations'], { actorId, record, reason }),
      );
    for (const reason of ['Agreed with the client', null])
      expect(override(OPS, reason)).toEqual({
        ok: false,
        code: 'precondition',
        message:
          'reporting_package: the package preparer cannot override its failed checks (SEC-5.6)',
      });
    expect(override(OPS2)).toEqual({
      ok: false,
      code: 'precondition',
      message:
        'reporting_package: whoever ran a generation of the package cannot override its failed checks (SEC-5.6)',
    });
    // An approver who prepared nothing of it overrides, with a reason and never without one.
    expect(override(HEAD)).toEqual({ ok: true, to: 'QAPassed' });
    expect(override(HEAD, null)).toEqual({
      ok: false,
      code: 'precondition',
      message: 'reporting_package: a reason is required',
    });
  });
  it('sends a package back to Draft with a reason: from QA passed by investor relations or an approver, from In review and Approved by an approver (D18)', () => {
    const sendBack = (
      from: ReportingPackageState,
      roles: string[],
      reason: string | null = 'The cover letter names the wrong quarter',
    ) => attempt(reportingPackageMachine, from, 'sendBack', ctx(roles, { reason }));
    expect(sendBack('QAPassed', ['investor_relations'])).toEqual({ ok: true, to: 'Draft' });
    expect(sendBack('QAPassed', ['approver'])).toEqual({ ok: true, to: 'Draft' });
    for (const from of ['InReview', 'Approved'] as const) {
      expect(sendBack(from, ['approver'])).toEqual({ ok: true, to: 'Draft' });
      for (const role of ['investor_relations', 'operations', 'deal_team', 'auditor', 'service'])
        expect(sendBack(from, [role]), `${from} ${role}`).toEqual({
          ok: false,
          code: 'role',
          message: `reporting_package: sendBack from ${from} requires one of: approver`,
        });
    }
    // The override's blank rule: no reason, an empty one or spaces alone are refused.
    for (const from of ['QAPassed', 'InReview', 'Approved'] as const)
      for (const reason of [null, '', '   '])
        expect(sendBack(from, ['approver', 'investor_relations'], reason)).toEqual({
          ok: false,
          code: 'precondition',
          message: 'reporting_package: a reason is required',
        });
    // Sending back takes no second person: the approver who found it wrong may approve it later.
    const record = { preparedBy: OPS, generatedBy: [OPS2], submittedBy: DEAL };
    expect(
      attempt(reportingPackageMachine, 'Approved', 'sendBack', ctx(['approver'], { record })),
    ).toEqual({ ok: true, to: 'Draft' });
  });
  it('refuses the override and the approval of whoever set or withdrew an override of the package (SEC-5.6, decision 0031 D23)', () => {
    const record = { preparedBy: OPS, generatedBy: [OPS2], overriddenBy: [DEAL], submittedBy: OPS };
    const as = (actorId: string, from: ReportingPackageState, command: 'overrideQa' | 'approve') =>
      attempt(reportingPackageMachine, from, command, ctx(['approver'], { actorId, record }));
    expect(as(DEAL, 'QAFailed', 'overrideQa')).toEqual({
      ok: false,
      code: 'precondition',
      message:
        'reporting_package: whoever set or withdrew an override of the package cannot override its failed checks (SEC-5.6)',
    });
    expect(as(DEAL, 'InReview', 'approve')).toEqual({
      ok: false,
      code: 'precondition',
      message:
        'reporting_package: whoever set or withdrew an override of the package cannot approve it (SEC-5.6)',
    });
    expect(as(HEAD, 'QAFailed', 'overrideQa')).toEqual({ ok: true, to: 'QAPassed' });
    expect(as(HEAD, 'InReview', 'approve')).toEqual({ ok: true, to: 'Approved' });
  });
  it('refuses the override of failed checks and the submission while an override is newer than the latest generation, naming it', () => {
    const newer = (overriddenSinceGeneration: unknown) => ({
      preparedBy: OPS,
      generatedBy: [OPS2],
      overriddenBy: [DEAL],
      overriddenSinceGeneration,
    });
    const step = (from: ReportingPackageState, command: 'overrideQa' | 'submit', since: unknown) =>
      attempt(
        reportingPackageMachine,
        from,
        command,
        ctx(['approver', 'investor_relations'], { record: newer(since) }),
      );
    expect(step('QAFailed', 'overrideQa', ['realization:INV-0001'])).toEqual({
      ok: false,
      code: 'precondition',
      message:
        'reporting_package: The override of the realization box of INV-0001 was set or withdrawn after the package was last generated, so no file shows the change yet. Investor relations entitled to this client must generate the package again. An approver can override the checks that still fail after that.',
    });
    expect(step('QAPassed', 'submit', ['realization:INV-0001', 'realization:INV-0002'])).toEqual({
      ok: false,
      code: 'precondition',
      message:
        'reporting_package: The overrides of the realization box of INV-0001 and the realization box of INV-0002 were set or withdrawn after the package was last generated, so no file shows the change yet. The package must be sent back to Draft and generated again by investor relations entitled to this client. It can be submitted after that.',
    });
    // A record that names the companies of its positions names each box as the page does; a
    // list of names that cannot be read names none, and the refusal stands.
    const named = (positionNames: unknown) =>
      attempt(
        reportingPackageMachine,
        'QAFailed',
        'overrideQa',
        ctx(['approver'], {
          record: { ...newer(['realization:INV-0001']), positionNames },
        }),
      );
    expect(named([['INV-0001', 'Tidewater Analytics']])).toMatchObject({
      ok: false,
      message: expect.stringContaining(
        'The override of the realization box of INV-0001 Tidewater Analytics was set or withdrawn',
      ) as unknown,
    });
    for (const unreadable of ['INV-0001', [['INV-0001', 7]], [null], { 'INV-0001': 'A' }])
      expect(named(unreadable), JSON.stringify(unreadable)).toMatchObject({
        ok: false,
        message: expect.stringContaining('the realization box of INV-0001 was set') as unknown,
      });
    // Generated again, no override is newer; a list that cannot be read is refused.
    expect(step('QAFailed', 'overrideQa', [])).toEqual({ ok: true, to: 'QAPassed' });
    expect(step('QAPassed', 'submit', [])).toEqual({ ok: true, to: 'InReview' });
    expect(step('QAPassed', 'submit', 'realization:INV-0001')).toMatchObject({
      ok: false,
      code: 'precondition',
    });
  });
  it('never sends back from Draft, Generated, QA failed (which has regenerate) or Released (a correction is a new version)', () => {
    for (const from of ['Draft', 'Generated', 'QAFailed', 'Released'] as const)
      expect(attempt(reportingPackageMachine, from, 'sendBack', ctx(EVERY_ROLE))).toEqual({
        ok: false,
        code: 'forbidden',
        message: `reporting_package: sendBack is not allowed from ${from}`,
      });
  });
  it('generates a package only for a preparer who reads every position of its client on the period end (decision 0031 S11)', () => {
    const generation = (
      from: 'Draft' | 'QAFailed',
      record: Record<string, unknown>,
      roles: string[] = ['investor_relations'],
    ) =>
      attempt(
        reportingPackageMachine,
        from,
        from === 'Draft' ? 'generate' : 'regenerate',
        ctx(roles, { record }),
      );
    for (const from of ['Draft', 'QAFailed'] as const) {
      expect(generation(from, { readsEveryPosition: true, readsPriorRelease: true })).toEqual({
        ok: true,
        to: 'Generated',
      });
      // Fewer positions read than are on record, and a record that does not say so: refused,
      // so the control never passes by default.
      for (const record of [{ readsEveryPosition: false }, {}, { readsEveryPosition: 'yes' }])
        expect(
          generation(from, { ...record, readsPriorRelease: true }),
          `${from} ${JSON.stringify(record)}`,
        ).toEqual({
          ok: false,
          code: 'precondition',
          message: `reporting_package: ${PACKAGE_POSITIONS_UNREAD}`,
        });
      // The release the package ties to is the last one on record, read by its preparer
      // (decision 0031, "Amended: S11, the prior release"): a record that does not say so is
      // refused as well, so neither control passes by default.
      for (const record of [{ readsPriorRelease: false }, {}, { readsPriorRelease: 'yes' }])
        expect(
          generation(from, { ...record, readsEveryPosition: true }),
          `${from} ${JSON.stringify(record)}`,
        ).toEqual({
          ok: false,
          code: 'precondition',
          message: `reporting_package: ${PACKAGE_PRIOR_RELEASE_UNREAD}`,
        });
      // The system actor is held to the same rule.
      expect(generation(from, {}, ['service']).ok).toBe(false);
      // Whoever may not generate at all is told that first.
      expect(generation(from, { readsEveryPosition: false }, ['approver'])).toMatchObject({
        ok: false,
        code: 'role',
      });
    }
    // The sentence says who must prepare the package. It names no position, company, deal or
    // wall, and gives no count.
    expect(PACKAGE_POSITIONS_UNREAD).toBe(
      "Some of this client's positions are behind a deal wall you are not on. The package must be prepared by someone who can read every one of them (a member of each wall on them).",
    );
    expect(PACKAGE_POSITIONS_UNREAD).not.toMatch(/\d/);
  });
  it('auto-classification needs confidence above the threshold; duplicates need a matching hash', () => {
    expect(
      attempt(
        documentClassificationMachine,
        'Received',
        'autoClassify',
        ctx(['service'], { record: { ...happyRecord, confidenceAboveThreshold: false } }),
      ).ok,
    ).toBe(false);
    expect(
      attempt(
        documentClassificationMachine,
        'Received',
        'markDuplicate',
        ctx(['service'], { record: { ...happyRecord, sameHashAsExisting: false } }),
      ).ok,
    ).toBe(false);
  });
  it('extraction retries once for schema failures and three times for transient ones', () => {
    expect(
      attempt(
        extractionRunMachine,
        'Running',
        'scheduleRetry',
        ctx(['service'], { record: { ...happyRecord, lastErrorKind: 'schema', schemaRetries: 1 } }),
      ).ok,
    ).toBe(false);
    expect(
      attempt(
        extractionRunMachine,
        'Running',
        'scheduleRetry',
        ctx(['service'], { record: { ...happyRecord, lastErrorKind: 'schema', schemaRetries: 0 } }),
      ).ok,
    ).toBe(true);
    expect(
      attempt(
        extractionRunMachine,
        'Running',
        'scheduleRetry',
        ctx(['service'], {
          record: { ...happyRecord, lastErrorKind: 'transient', transientRetries: 3 },
        }),
      ).ok,
    ).toBe(false);
  });
});

describe('task (docs/18 section 26)', () => {
  const people = ['deal_team', 'operations', 'approver', 'investor_relations'];

  it('is changed, finished and opened again by whoever works on the book', () => {
    expect(MACHINES.task).toBe(taskMachine);
    for (const role of people) {
      expect(attempt(taskMachine, 'open', 'change', ctx([role]))).toEqual({ ok: true, to: 'open' });
      expect(attempt(taskMachine, 'open', 'done', ctx([role]))).toEqual({ ok: true, to: 'done' });
      expect(attempt(taskMachine, 'done', 'reopen', ctx([role]))).toEqual({ ok: true, to: 'open' });
    }
    for (const t of taskMachine.transitions)
      expect(attempt(taskMachine, t.from, t.command, ctx(['service']))).toMatchObject({
        ok: false,
        code: 'role',
      });
  });

  it('is finished and opened again by whom it was given to, who never changes it by that', () => {
    for (const role of ['viewer', 'auditor', 'platform_admin']) {
      const of = (...given: (string | null)[]) => ctx([role], { record: { people: given } });
      expect(attempt(taskMachine, 'open', 'done', of(HEAD))).toEqual({ ok: true, to: 'done' });
      expect(attempt(taskMachine, 'done', 'reopen', of(HEAD))).toEqual({ ok: true, to: 'open' });
      for (const [from, command] of [
        ['open', 'done'],
        ['done', 'reopen'],
      ] as const)
        for (const other of [of('somebody else'), of(null), of()])
          expect(attempt(taskMachine, from, command, other), role).toMatchObject({
            ok: false,
            code: 'precondition',
          });
      expect(attempt(taskMachine, 'open', 'change', of(HEAD)), role).toMatchObject({
        ok: false,
        code: 'role',
      });
    }
  });

  it('refuses a change of a task that is done, a second finish and opening one that is open', () => {
    expect(forbiddenPairs(taskMachine)).toEqual([
      { from: 'open', command: 'reopen' },
      { from: 'done', command: 'change' },
      { from: 'done', command: 'done' },
    ]);
    for (const { from, command } of forbiddenPairs(taskMachine))
      expect(attempt(taskMachine, from, command, ctx(EVERY_ROLE))).toMatchObject({
        ok: false,
        code: 'forbidden',
      });
  });
});

describe('entry of the team schedule (docs/18 section 26)', () => {
  const of = (record: TransitionContext['record']): TransitionContext =>
    ctx(['operations'], { record });

  it('is changed, loses one day, gets it back and is cancelled by whoever works on the book', () => {
    expect(MACHINES.scheduleEntry).toBe(scheduleEntryMachine);
    for (const t of scheduleEntryMachine.transitions) {
      for (const role of ['deal_team', 'operations', 'approver', 'investor_relations'])
        expect(attempt(scheduleEntryMachine, t.from, t.command, ctx([role]))).toEqual({
          ok: true,
          to: t.to,
        });
      for (const role of ['viewer', 'auditor', 'platform_admin', 'service'])
        expect(attempt(scheduleEntryMachine, t.from, t.command, ctx([role])), role).toMatchObject({
          ok: false,
          code: 'role',
        });
    }
  });

  it('leaves out and puts back only a day that was looked up, and says what is wrong with it', () => {
    for (const command of ['leave_out', 'put_back'] as const) {
      expect(
        attempt(
          scheduleEntryMachine,
          'planned',
          command,
          of({ dayFault: 'It is not on that day.' }),
        ),
      ).toMatchObject({
        ok: false,
        code: 'precondition',
        message: expect.stringContaining('It is not on that day.') as string,
      });
      expect(attempt(scheduleEntryMachine, 'planned', command, of({}))).toMatchObject({
        ok: false,
        code: 'precondition',
      });
    }
    // A change and a cancelling are of every day: no day is asked for.
    for (const command of ['change', 'cancel'] as const)
      expect(attempt(scheduleEntryMachine, 'planned', command, of({})).ok).toBe(true);
  });

  it('refuses everything of one that was cancelled', () => {
    expect(forbiddenPairs(scheduleEntryMachine)).toEqual(
      scheduleEntryMachine.commands.map((command) => ({ from: 'cancelled', command })),
    );
    for (const { from, command } of forbiddenPairs(scheduleEntryMachine))
      expect(attempt(scheduleEntryMachine, from, command, ctx(EVERY_ROLE))).toMatchObject({
        ok: false,
        code: 'forbidden',
      });
  });
});

describe('what the papers of a manager call a figure (docs/18 section 29)', () => {
  const MOVES = [
    ['none', 'propose', 'proposed'],
    ['proposed', 'approve', 'in_use'],
    ['proposed', 'turn_down', 'off'],
    ['proposed', 'turn_down', 'off'],
    ['in_use', 'switch_off', 'off'],
    ['off', 'switch_on', 'in_use'],
  ];
  const of = (
    roles: string[],
    record: TransitionContext['record'],
    { actorId = OPS, reason = null }: { actorId?: string; reason?: string | null } = {},
  ) => ctx(roles, { actorId, record, reason });
  const WHY = 'The words mean something else now';

  it('is proposed, put in use, switched off and on again, and nothing else', () => {
    expect(MACHINES.rememberedLabel).toBe(rememberedLabelMachine);
    expect(rememberedLabelMachine.transitions.map((t) => [t.from, t.command, t.to])).toEqual(MOVES);
    expect(forbiddenPairs(rememberedLabelMachine)).toHaveLength(4 * 5 - 5);
    for (const { from, command } of forbiddenPairs(rememberedLabelMachine))
      expect(attempt(rememberedLabelMachine, from, command, ctx(EVERY_ROLE))).toMatchObject({
        ok: false,
        code: 'forbidden',
      });
  });

  it('is proposed by whoever adds papers and put in use by an approver alone', () => {
    const allowed = (from: (typeof rememberedLabelMachine.states)[number], command: string) =>
      EVERY_ROLE.filter(
        (role) =>
          attempt(
            rememberedLabelMachine,
            from,
            command as (typeof rememberedLabelMachine.commands)[number],
            of([role], { readsWrong: false, people: [OPS] }, { reason: WHY }),
          ).ok,
      );
    expect(allowed('none', 'propose')).toEqual(['deal_team', 'operations']);
    expect(allowed('proposed', 'approve')).toEqual(['approver']);
    expect(allowed('proposed', 'turn_down')).toEqual(['deal_team', 'operations', 'approver']);
    expect(allowed('in_use', 'switch_off')).toEqual(['deal_team', 'operations', 'approver']);
    expect(allowed('off', 'switch_on')).toEqual(['approver']);
  });

  it('comes into use only when it was tried and reads no paper on record otherwise', () => {
    for (const [from, command] of [
      ['none', 'propose'],
      ['proposed', 'approve'],
      ['off', 'switch_on'],
    ] as const)
      for (const record of [{ readsWrong: true }, {}, { readsWrong: null }])
        expect(
          attempt(rememberedLabelMachine, from, command, of(EVERY_ROLE, record)),
        ).toMatchObject({ ok: false, code: 'precondition' });
  });

  it('is taken out of use at once, with a reason for whoever would use it again', () => {
    for (const [from, command] of [
      ['in_use', 'switch_off'],
      ['proposed', 'turn_down'],
    ] as const) {
      const step = (reason: string | null) =>
        attempt(
          rememberedLabelMachine,
          from,
          command,
          of(['approver'], { people: [OPS] }, { actorId: OPS2, reason }),
        );
      expect(step(WHY)).toEqual({ ok: true, to: 'off' });
      expect(step(null)).toMatchObject({ code: 'precondition' });
      expect(step(' ')).toMatchObject({ code: 'precondition' });
    }
  });

  it('is taken back by whoever proposed it, and by nobody else who adds papers', () => {
    const takenBack = (actorId: string, roles: string[], reason: string | null = null) =>
      attempt(
        rememberedLabelMachine,
        'proposed',
        'turn_down',
        of(roles, { people: [OPS] }, { actorId, reason }),
      );
    expect(takenBack(OPS, ['operations']).ok).toBe(true);
    expect(takenBack(OPS, ['operations', 'approver']).ok).toBe(true);
    expect(takenBack(OPS2, ['operations'], WHY)).toMatchObject({ code: 'precondition' });
    expect(takenBack(OPS2, ['operations', 'approver'])).toMatchObject({ code: 'precondition' });
    expect(takenBack(OPS2, ['operations', 'approver'], WHY).ok).toBe(true);
    // Whoever proposed it may put it in use, when they approve what goes on record as well.
    expect(
      attempt(
        rememberedLabelMachine,
        'proposed',
        'approve',
        of(['operations', 'approver'], { people: [OPS], readsWrong: false }),
      ).ok,
    ).toBe(true);
  });
});

describe('data exception (docs/18 section 9)', () => {
  it('is in the machine registry under its table name, with resolved and wont_fix terminal', () => {
    expect(MACHINES.exception).toBe(exceptionMachine);
    expect(exceptionMachine.name).toBe('data_exception');
    expect(exceptionMachine.initial).toBe('open');
    expect(exceptionMachine.terminal).toEqual(['resolved', 'wont_fix']);
    expect(exceptionMachine.commands).not.toContain('set_ticket');
  });
  it('operations acknowledges an open exception; no one else does', () => {
    expect(attempt(exceptionMachine, 'open', 'acknowledge', ctx(['operations']))).toEqual({
      ok: true,
      to: 'acknowledged',
    });
    for (const role of ['deal_team', 'approver', 'auditor', 'platform_admin', 'service', 'viewer'])
      expect(attempt(exceptionMachine, 'open', 'acknowledge', ctx([role]))).toMatchObject({
        ok: false,
        code: 'role',
      });
  });
  it('resolving or closing needs a reason, from open and from acknowledged', () => {
    for (const from of ['open', 'acknowledged'] as const) {
      for (const [command, to] of [
        ['resolve', 'resolved'],
        ['wont_fix', 'wont_fix'],
      ] as const) {
        expect(attempt(exceptionMachine, from, command, ctx(['operations']))).toEqual({
          ok: true,
          to,
        });
        expect(
          attempt(exceptionMachine, from, command, ctx(['operations'], { reason: null })),
        ).toMatchObject({
          ok: false,
          code: 'precondition',
          message: expect.stringContaining('reason') as string,
        });
        expect(
          attempt(exceptionMachine, from, command, ctx(['operations'], { reason: '   ' })).ok,
        ).toBe(false);
      }
    }
    // The reason is the whole precondition, so the web's command options can ask for one.
    for (const t of exceptionMachine.transitions.filter((x) => x.command !== 'acknowledge'))
      expect(t.precondition).toBe(requireReason);
  });
  it('rejects every move out of a terminal state and a second acknowledgement', () => {
    const every = ['operations', 'deal_team', 'approver', 'service', 'platform_admin'];
    for (const from of ['resolved', 'wont_fix'] as const)
      for (const command of exceptionMachine.commands)
        expect(attempt(exceptionMachine, from, command, ctx(every))).toMatchObject({
          ok: false,
          code: 'forbidden',
        });
    expect(attempt(exceptionMachine, 'acknowledged', 'acknowledge', ctx(every))).toMatchObject({
      ok: false,
      code: 'forbidden',
    });
    expect(forbiddenPairs(exceptionMachine)).toHaveLength(7);
  });
});

describe('wire instruction (docs/18 section 11, SEC-12.2)', () => {
  it('is in the registry under its table name; Rejected and Superseded are terminal', () => {
    expect(MACHINES.wireInstruction).toBe(wireInstructionMachine);
    expect(wireInstructionMachine.name).toBe('wire_instruction');
    expect(wireInstructionMachine.states).toEqual([
      'Proposed',
      'Verified',
      'Rejected',
      'Superseded',
    ]);
    expect(wireInstructionMachine.commands).toEqual(['verify', 'reject', 'supersede']);
    expect(wireInstructionMachine.initial).toBe('Proposed');
    expect(wireInstructionMachine.terminal).toEqual(['Rejected', 'Superseded']);
  });

  it('verifies only through a confirming callback made by someone other than the proposer', () => {
    const verify = (roles: string[], extra: CtxOverrides = {}): TransitionResult<string> =>
      attempt(wireInstructionMachine, 'Proposed', 'verify', ctx(roles, extra));
    // The proposer is refused even when the callback confirmed the instruction.
    for (const role of ['operations', 'approver'])
      expect(verify([role], { actorId: OPS })).toEqual({
        ok: false,
        code: 'precondition',
        message:
          'wire_instruction: the callback must be made by a person other than the proposer (SEC-12.2)',
      });
    // A callback that did not confirm, or was never made, verifies nothing.
    expect(verify(['approver'], { record: { ...happyRecord, callbackConfirmed: false } })).toEqual({
      ok: false,
      code: 'precondition',
      message: 'wire_instruction: the callback did not confirm the instruction (SEC-12.2)',
    });
    const { callbackConfirmed: _dropped, ...noCallback } = happyRecord;
    expect(verify(['operations'], { actorId: OPS2, record: noCallback }).ok).toBe(false);
    // The second-person check comes first and both checks stay listed.
    const row = wireInstructionMachine.transitions.find((t) => t.command === 'verify');
    expect(
      checksOf(row?.precondition).map((c) =>
        c(
          ctx(['operations'], {
            actorId: OPS,
            record: { ...happyRecord, callbackConfirmed: false },
          }),
        ),
      ),
    ).toEqual([
      'the callback must be made by a person other than the proposer (SEC-12.2)',
      'the callback did not confirm the instruction (SEC-12.2)',
      null,
    ]);
    // A second operations person or an approver verifies it.
    expect(verify(['operations'], { actorId: OPS2 })).toEqual({ ok: true, to: 'Verified' });
    expect(verify(['approver'], { actorId: HEAD })).toEqual({ ok: true, to: 'Verified' });
  });

  it('never verifies an older Proposed version over a newer Verified one: it is rejected instead', () => {
    const verify = (olderThanVerified: boolean): TransitionResult<string> =>
      attempt(
        wireInstructionMachine,
        'Proposed',
        'verify',
        ctx(['operations'], { actorId: OPS2, record: { ...happyRecord, olderThanVerified } }),
      );
    expect(verify(true)).toEqual({
      ok: false,
      code: 'precondition',
      message:
        'wire_instruction: a newer version of this counterparty is already Verified; reject this older version instead (SEC-12.2)',
    });
    expect(verify(false)).toEqual({ ok: true, to: 'Verified' });
    // Rejecting it stays open.
    expect(
      attempt(
        wireInstructionMachine,
        'Proposed',
        'reject',
        ctx(['operations'], { actorId: OPS2, record: { ...happyRecord, olderThanVerified: true } }),
      ),
    ).toEqual({ ok: true, to: 'Rejected' });
  });

  it('rejecting needs a reason, from operations or an approver', () => {
    for (const role of ['operations', 'approver']) {
      expect(attempt(wireInstructionMachine, 'Proposed', 'reject', ctx([role]))).toEqual({
        ok: true,
        to: 'Rejected',
      });
      for (const reason of [null, '', '   '])
        expect(
          attempt(wireInstructionMachine, 'Proposed', 'reject', ctx([role], { reason })),
        ).toEqual({
          ok: false,
          code: 'precondition',
          message: 'wire_instruction: a reason is required',
        });
    }
    const row = wireInstructionMachine.transitions.find((t) => t.command === 'reject');
    expect(row?.precondition).toBe(requireReason);
  });

  it('a Verified version is superseded only by a newer Verified one', () => {
    for (const role of ['service', 'operations']) {
      expect(attempt(wireInstructionMachine, 'Verified', 'supersede', ctx([role]))).toEqual({
        ok: true,
        to: 'Superseded',
      });
      expect(
        attempt(
          wireInstructionMachine,
          'Verified',
          'supersede',
          ctx([role], { record: { ...happyRecord, newerVerifiedExists: false } }),
        ),
      ).toEqual({
        ok: false,
        code: 'precondition',
        message: 'wire_instruction: only a newer Verified version supersedes this one',
      });
    }
  });

  it('refuses every role the row does not name, on every row', () => {
    for (const t of wireInstructionMachine.transitions)
      for (const role of EVERY_ROLE.filter((r) => !t.roles.includes(r)))
        expect(
          attempt(wireInstructionMachine, t.from, t.command, ctx([role], { actorId: OPS2 })),
          `${role} ${t.command} from ${t.from}`,
        ).toMatchObject({ ok: false, code: 'role' });
  });

  it('rejects the nine (state, command) pairs the table does not list, for an actor holding every role', () => {
    const forbidden = forbiddenPairs(wireInstructionMachine);
    expect(forbidden).toEqual([
      { from: 'Proposed', command: 'supersede' },
      { from: 'Verified', command: 'verify' },
      { from: 'Verified', command: 'reject' },
      { from: 'Rejected', command: 'verify' },
      { from: 'Rejected', command: 'reject' },
      { from: 'Rejected', command: 'supersede' },
      { from: 'Superseded', command: 'verify' },
      { from: 'Superseded', command: 'reject' },
      { from: 'Superseded', command: 'supersede' },
    ]);
    for (const { from, command } of forbidden)
      expect(
        attempt(wireInstructionMachine, from, command, ctx(EVERY_ROLE, { actorId: OPS2 })),
      ).toEqual({
        ok: false,
        code: 'forbidden',
        message: `wire_instruction: ${command} is not allowed from ${from}`,
      });
  });
});

describe('closing (docs/18 section 12, M8)', () => {
  it('is in the registry under its table name, with no terminal state', () => {
    expect(MACHINES.closing).toBe(closingMachine);
    expect(closingMachine.name).toBe('closing');
    expect(closingMachine.states).toEqual(['Open', 'OpsConfirmed']);
    expect(closingMachine.commands).toEqual(['confirm', 'changeCloseDate', 'reopen']);
    expect(closingMachine.initial).toBe('Open');
    expect(closingMachine.terminal).toEqual([]);
  });

  it('operations confirms once every required item is in and the allocations tie out', () => {
    expect(attempt(closingMachine, 'Open', 'confirm', ctx(['operations']))).toEqual({
      ok: true,
      to: 'OpsConfirmed',
    });
    expect(
      attempt(
        closingMachine,
        'Open',
        'confirm',
        ctx(['operations'], { record: { ...happyRecord, requiredItemsComplete: false } }),
      ),
    ).toEqual({
      ok: false,
      code: 'precondition',
      message: 'closing: a required closing document is missing (M8)',
    });
    expect(
      attempt(
        closingMachine,
        'Open',
        'confirm',
        ctx(['operations'], { record: { ...happyRecord, allocationTiedOut: false } }),
      ),
    ).toEqual({
      ok: false,
      code: 'precondition',
      message: 'closing: allocations do not tie to the closing commitment (M22)',
    });
    // The missing document is the first refusal when both fail; both checks stay listed.
    const row = closingMachine.transitions.find((t) => t.command === 'confirm');
    expect(
      checksOf(row?.precondition).map((c) =>
        c(
          ctx(['operations'], {
            record: { ...happyRecord, requiredItemsComplete: false, allocationTiedOut: false },
          }),
        ),
      ),
    ).toEqual([
      'a required closing document is missing (M8)',
      'allocations do not tie to the closing commitment (M22)',
    ]);
    for (const role of EVERY_ROLE.filter((r) => r !== 'operations'))
      expect(attempt(closingMachine, 'Open', 'confirm', ctx([role]))).toMatchObject({
        ok: false,
        code: 'role',
      });
  });

  it('a close date change after confirmation needs a reason and reopens the closing for confirmation again', () => {
    for (const reason of [null, '', '   '])
      expect(
        attempt(closingMachine, 'OpsConfirmed', 'changeCloseDate', ctx(['operations'], { reason })),
      ).toEqual({ ok: false, code: 'precondition', message: 'closing: a reason is required' });
    const row = closingMachine.transitions.find((t) => t.command === 'changeCloseDate');
    expect(row?.precondition).toBe(requireReason);
    for (const role of EVERY_ROLE.filter((r) => r !== 'operations'))
      expect(attempt(closingMachine, 'OpsConfirmed', 'changeCloseDate', ctx([role]))).toMatchObject(
        { ok: false, code: 'role' },
      );
    // Open > OpsConfirmed > Open > OpsConfirmed: nothing is terminal.
    const path: ClosingState[] = [];
    let state: ClosingState = 'Open';
    for (const command of ['confirm', 'changeCloseDate', 'confirm'] as const) {
      const r: TransitionResult<ClosingState> = attempt(
        closingMachine,
        state,
        command,
        ctx(['operations']),
      );
      if (!r.ok) throw new Error(r.message);
      state = r.to;
      path.push(state);
    }
    expect(path).toEqual(['OpsConfirmed', 'Open', 'OpsConfirmed']);
  });

  it('operations reopen a confirmed closing with a reason, and so does the system step when a deal returns to Closing', () => {
    for (const role of ['operations', 'service'])
      expect(
        attempt(
          closingMachine,
          'OpsConfirmed',
          'reopen',
          ctx([role], { reason: 'a second vehicle takes part of the allocation' }),
        ),
      ).toEqual({ ok: true, to: 'Open' });
    for (const reason of [null, '', '   '])
      expect(
        attempt(closingMachine, 'OpsConfirmed', 'reopen', ctx(['operations'], { reason })),
      ).toEqual({ ok: false, code: 'precondition', message: 'closing: a reason is required' });
    const row = closingMachine.transitions.find((t) => t.command === 'reopen');
    expect(row?.precondition).toBe(requireReason);
    expect(row?.roles).toEqual(['operations', 'service']);
    // The deal team hands the closing to operations and never reopens a confirmation themselves.
    for (const role of EVERY_ROLE.filter((r) => r !== 'operations' && r !== 'service'))
      expect(
        attempt(closingMachine, 'OpsConfirmed', 'reopen', ctx([role], { reason: 'a reason' })),
      ).toEqual({
        ok: false,
        code: 'role',
        message: 'closing: reopen from OpsConfirmed requires one of: operations, service',
      });
    // Reopened, the closing is confirmed again like any Open one.
    expect(attempt(closingMachine, 'Open', 'confirm', ctx(['operations']))).toEqual({
      ok: true,
      to: 'OpsConfirmed',
    });
  });

  it('rejects the three (state, command) pairs the table does not list', () => {
    const forbidden = forbiddenPairs(closingMachine);
    expect(forbidden).toEqual([
      { from: 'Open', command: 'changeCloseDate' },
      { from: 'Open', command: 'reopen' },
      { from: 'OpsConfirmed', command: 'confirm' },
    ]);
    for (const { from, command } of forbidden)
      expect(attempt(closingMachine, from, command, ctx(EVERY_ROLE))).toEqual({
        ok: false,
        code: 'forbidden',
        message: `closing: ${command} is not allowed from ${from}`,
      });
  });
});

describe('underwritten base case (docs/18 section 13, SEC-5.6, SEC-9.1, SEC-9.4)', () => {
  const DEAL2 = '10000000-0000-4000-8000-00000000000a';
  const confirm = (roles: string[], extra: CtxOverrides = {}): TransitionResult<string> =>
    attempt(underwritingCaseMachine, 'Draft', 'confirm', ctx(roles, extra));

  it('is in the registry under its table name; Superseded and Withdrawn are terminal', () => {
    expect(MACHINES.underwritingCase).toBe(underwritingCaseMachine);
    expect(underwritingCaseMachine.name).toBe('underwriting_case');
    expect(underwritingCaseMachine.states).toEqual([
      'Draft',
      'Confirmed',
      'Superseded',
      'Withdrawn',
    ]);
    expect(underwritingCaseMachine.commands).toEqual([
      'confirm',
      'withdraw',
      'supersede',
      'retire',
    ]);
    expect(underwritingCaseMachine.initial).toBe('Draft');
    expect(underwritingCaseMachine.terminal).toEqual(['Superseded', 'Withdrawn']);
  });

  it('lists exactly the four moves of the table, each with its roles', () => {
    expect(
      underwritingCaseMachine.transitions.map(
        (t) => `${t.from} ${t.command} ${t.to}: ${t.roles.join(', ')}`,
      ),
    ).toEqual([
      'Draft confirm Confirmed: deal_team, approver',
      'Draft withdraw Withdrawn: deal_team',
      'Confirmed supersede Superseded: service',
      'Confirmed retire Withdrawn: approver',
    ]);
  });

  it('is confirmed by a second person: the deal team or an approver, never the last editor', () => {
    // The person who entered the figures is refused, whatever role they hold.
    for (const role of ['deal_team', 'approver'])
      expect(confirm([role], { actorId: DEAL })).toEqual({
        ok: false,
        code: 'precondition',
        message:
          'underwriting_case: the person who last changed the figures cannot confirm them (SEC-5.6)',
      });
    expect(confirm(['deal_team'], { actorId: DEAL2 })).toEqual({ ok: true, to: 'Confirmed' });
    expect(confirm(['approver'], { actorId: HEAD })).toEqual({ ok: true, to: 'Confirmed' });
  });

  it('A creates, B edits, B confirms: refused, because every edit makes its editor the last one', () => {
    // enteredBy is the last person to change the figures, not the first: the record after each step.
    const created = { ...happyRecord, enteredBy: DEAL };
    const edited = { ...created, enteredBy: DEAL2 };
    // Before the edit B is a second person and may confirm what A entered.
    expect(confirm(['deal_team'], { actorId: DEAL2, record: created })).toEqual({
      ok: true,
      to: 'Confirmed',
    });
    // After it B confirms nothing: the figures are B's.
    expect(confirm(['deal_team'], { actorId: DEAL2, record: edited })).toEqual({
      ok: false,
      code: 'precondition',
      message:
        'underwriting_case: the person who last changed the figures cannot confirm them (SEC-5.6)',
    });
    // A is now the second person for B's figures, and an approver always was.
    expect(confirm(['deal_team'], { actorId: DEAL, record: edited })).toEqual({
      ok: true,
      to: 'Confirmed',
    });
    expect(confirm(['approver'], { actorId: HEAD, record: edited })).toEqual({
      ok: true,
      to: 'Confirmed',
    });
  });

  it('is confirmed only once it names its source', () => {
    const noSource = {
      ok: false,
      code: 'precondition',
      message:
        'underwriting_case: a base case names its source before it is confirmed: a document of the position or a note on where the model is held (SEC-9.4)',
    };
    expect(confirm(['approver'], { record: { ...happyRecord, hasSource: false } })).toEqual(
      noSource,
    );
    const { hasSource: _dropped, ...unknownSource } = happyRecord;
    expect(confirm(['approver'], { record: unknownSource })).toEqual(noSource);
    // The second-person check comes first, and both stay listed.
    const row = underwritingCaseMachine.transitions.find((t) => t.command === 'confirm');
    expect(
      checksOf(row?.precondition).map((c) =>
        c(ctx(['deal_team'], { actorId: DEAL, record: { ...happyRecord, hasSource: false } })),
      ),
    ).toEqual([
      'the person who last changed the figures cannot confirm them (SEC-5.6)',
      'a base case names its source before it is confirmed: a document of the position or a note on where the model is held (SEC-9.4)',
    ]);
  });

  it('withdrawing a Draft and retiring a Confirmed case each need a reason', () => {
    for (const [from, command, role] of [
      ['Draft', 'withdraw', 'deal_team'],
      ['Confirmed', 'retire', 'approver'],
    ] as const) {
      expect(attempt(underwritingCaseMachine, from, command, ctx([role]))).toEqual({
        ok: true,
        to: 'Withdrawn',
      });
      for (const reason of [null, '', '   '])
        expect(attempt(underwritingCaseMachine, from, command, ctx([role], { reason }))).toEqual({
          ok: false,
          code: 'precondition',
          message: 'underwriting_case: a reason is required',
        });
      const row = underwritingCaseMachine.transitions.find((t) => t.command === command);
      expect(row?.precondition).toBe(requireReason);
    }
  });

  it('the person who entered a Draft may withdraw it: withdrawing takes no second person', () => {
    expect(
      attempt(underwritingCaseMachine, 'Draft', 'withdraw', ctx(['deal_team'], { actorId: DEAL })),
    ).toEqual({ ok: true, to: 'Withdrawn' });
  });

  it('a Confirmed case is superseded only by the confirmation of a correction, as a system step', () => {
    const supersede = (roles: string[], correctedBySameDate: boolean): TransitionResult<string> =>
      attempt(
        underwritingCaseMachine,
        'Confirmed',
        'supersede',
        ctx(roles, { record: { ...happyRecord, correctedBySameDate } }),
      );
    expect(supersede(['service'], true)).toEqual({ ok: true, to: 'Superseded' });
    // A re-underwriting on a later date leaves the case as it is.
    expect(supersede(['service'], false)).toEqual({
      ok: false,
      code: 'precondition',
      message:
        'underwriting_case: only the confirmation of a later version with the same case date supersedes a base case',
    });
    // Never a caller's command: no sign-in carries the service role.
    for (const role of EVERY_ROLE.filter((r) => r !== 'service'))
      expect(supersede([role], true), role).toEqual({
        ok: false,
        code: 'role',
        message: 'underwriting_case: supersede from Confirmed requires one of: service',
      });
  });

  it('refuses every role the row does not name, on every row', () => {
    for (const t of underwritingCaseMachine.transitions)
      for (const role of EVERY_ROLE.filter((r) => !t.roles.includes(r)))
        expect(
          attempt(underwritingCaseMachine, t.from, t.command, ctx([role])),
          `${role} ${t.command} from ${t.from}`,
        ).toMatchObject({ ok: false, code: 'role' });
    // The moves a role might expect and does not have.
    expect(attempt(underwritingCaseMachine, 'Draft', 'withdraw', ctx(['approver']))).toMatchObject({
      ok: false,
      code: 'role',
    });
    expect(
      attempt(underwritingCaseMachine, 'Confirmed', 'retire', ctx(['deal_team'])),
    ).toMatchObject({ ok: false, code: 'role' });
    expect(attempt(underwritingCaseMachine, 'Draft', 'confirm', ctx(['operations']))).toMatchObject(
      { ok: false, code: 'role' },
    );
  });

  it('rejects the twelve (state, command) pairs the table does not list, for an actor holding every role', () => {
    const forbidden = forbiddenPairs(underwritingCaseMachine);
    expect(forbidden).toEqual([
      { from: 'Draft', command: 'supersede' },
      { from: 'Draft', command: 'retire' },
      { from: 'Confirmed', command: 'confirm' },
      { from: 'Confirmed', command: 'withdraw' },
      { from: 'Superseded', command: 'confirm' },
      { from: 'Superseded', command: 'withdraw' },
      { from: 'Superseded', command: 'supersede' },
      { from: 'Superseded', command: 'retire' },
      { from: 'Withdrawn', command: 'confirm' },
      { from: 'Withdrawn', command: 'withdraw' },
      { from: 'Withdrawn', command: 'supersede' },
      { from: 'Withdrawn', command: 'retire' },
    ]);
    for (const { from, command } of forbidden)
      expect(attempt(underwritingCaseMachine, from, command, ctx(EVERY_ROLE))).toEqual({
        ok: false,
        code: 'forbidden',
        message: `underwriting_case: ${command} is not allowed from ${from}`,
      });
  });

  it('never moves a case back: no row leads to Draft and none leaves a terminal state', () => {
    for (const t of underwritingCaseMachine.transitions) {
      expect(t.to).not.toBe('Draft');
      expect(['Superseded', 'Withdrawn']).not.toContain(t.from);
    }
  });
});

describe('valuation suggestion (docs/18 section 14, SEC-9.1)', () => {
  const act = (
    command: 'accept' | 'applyToDraft' | 'dismiss' | 'supersede',
    roles: string[],
    extra: CtxOverrides = {},
  ): TransitionResult<string> =>
    attempt(valuationSuggestionMachine, 'Open', command, ctx(roles, extra));
  const refusal = (message: string) => ({
    ok: false,
    code: 'precondition',
    message: `valuation_suggestion: ${message}`,
  });
  const NO_VALUE = 'the suggestion has no value, so there is nothing to put on a valuation';

  it('is in the registry under its table name; every decided state is terminal', () => {
    expect(MACHINES.valuationSuggestion).toBe(valuationSuggestionMachine);
    expect(valuationSuggestionMachine.name).toBe('valuation_suggestion');
    expect(valuationSuggestionMachine.states).toEqual([
      'Open',
      'Accepted',
      'Dismissed',
      'Superseded',
    ]);
    expect(valuationSuggestionMachine.commands).toEqual([
      'accept',
      'applyToDraft',
      'dismiss',
      'supersede',
    ]);
    expect(valuationSuggestionMachine.initial).toBe('Open');
    expect(valuationSuggestionMachine.terminal).toEqual(['Accepted', 'Dismissed', 'Superseded']);
  });

  it('lists exactly the four moves of the table, each with its roles', () => {
    expect(
      valuationSuggestionMachine.transitions.map(
        (t) => `${t.from} ${t.command} ${t.to}: ${t.roles.join(', ')}`,
      ),
    ).toEqual([
      'Open accept Accepted: operations',
      'Open applyToDraft Accepted: operations',
      'Open dismiss Dismissed: operations',
      'Open supersede Superseded: service',
    ]);
  });

  it('is accepted only with a value and with no version in progress for the quarter', () => {
    expect(act('accept', ['operations'])).toEqual({ ok: true, to: 'Accepted' });
    expect(act('accept', ['operations'], { record: { ...happyRecord, hasValue: false } })).toEqual(
      refusal(NO_VALUE),
    );
    // The valuation workflow's own sentence for a second version of a quarter.
    const inProgress = refusal(
      'a version for this investment and quarter is already in progress; continue that version',
    );
    expect(
      act('accept', ['operations'], { record: { ...happyRecord, versionInProgress: true } }),
    ).toEqual(inProgress);
    // A record that does not say is not taken for a quarter with no version.
    const { versionInProgress: _dropped, ...silent } = happyRecord;
    expect(act('accept', ['operations'], { record: silent })).toEqual(inProgress);
    // The value is judged first, and both checks stay listed.
    const row = valuationSuggestionMachine.transitions.find((t) => t.command === 'accept');
    expect(
      checksOf(row?.precondition).map((c) =>
        c(ctx(['operations'], { record: { hasValue: false, versionInProgress: true } })),
      ),
    ).toEqual([
      NO_VALUE,
      'a version for this investment and quarter is already in progress; continue that version',
    ]);
  });

  it('is put on a draft only with a value and with a Draft open for the quarter', () => {
    expect(act('applyToDraft', ['operations'])).toEqual({ ok: true, to: 'Accepted' });
    expect(
      act('applyToDraft', ['operations'], { record: { ...happyRecord, hasValue: false } }),
    ).toEqual(refusal(NO_VALUE));
    const noDraft = refusal(
      'no Draft is open for this investment and quarter; only a Draft can take a suggested value',
    );
    expect(
      act('applyToDraft', ['operations'], { record: { ...happyRecord, draftOpen: false } }),
    ).toEqual(noDraft);
    const { draftOpen: _dropped, ...silent } = happyRecord;
    expect(act('applyToDraft', ['operations'], { record: silent })).toEqual(noDraft);
    // A Draft in progress takes the value through applyToDraft, never through accept.
    const withDraft = { ...happyRecord, versionInProgress: true, draftOpen: true };
    expect(act('applyToDraft', ['operations'], { record: withDraft })).toEqual({
      ok: true,
      to: 'Accepted',
    });
    expect(act('accept', ['operations'], { record: withDraft }).ok).toBe(false);
  });

  it('is dismissed only with a reason', () => {
    expect(act('dismiss', ['operations'])).toEqual({ ok: true, to: 'Dismissed' });
    for (const reason of [null, '', '   '])
      expect(act('dismiss', ['operations'], { reason })).toEqual(refusal('a reason is required'));
    const row = valuationSuggestionMachine.transitions.find((t) => t.command === 'dismiss');
    expect(row?.precondition).toBe(requireReason);
  });

  it('with no value can be dismissed or superseded, never put on a valuation', () => {
    // "Not calculable" is data, not a state: such a suggestion is Open like any other.
    const record = { ...happyRecord, hasValue: false };
    expect(act('dismiss', ['operations'], { record })).toEqual({ ok: true, to: 'Dismissed' });
    expect(act('supersede', ['service'], { record })).toEqual({ ok: true, to: 'Superseded' });
    expect(act('accept', ['operations'], { record })).toEqual(refusal(NO_VALUE));
    expect(act('applyToDraft', ['operations'], { record })).toEqual(refusal(NO_VALUE));
  });

  it('is superseded only as a system step, and only for one of the four reasons', () => {
    expect(SUPERSEDED_REASONS).toEqual([
      'better_source',
      'figures_changed',
      'mark_locked',
      'position_closed',
    ]);
    for (const supersededReason of SUPERSEDED_REASONS)
      expect(
        act('supersede', ['service'], { record: { ...happyRecord, supersededReason } }),
        supersededReason,
      ).toEqual({ ok: true, to: 'Superseded' });
    const unnamed = refusal(
      'a superseded suggestion names why: a better source, changed figures, a Locked mark or a closed position',
    );
    const { supersededReason: _dropped, ...silent } = happyRecord;
    for (const record of [
      silent,
      { ...silent, supersededReason: null },
      { ...silent, supersededReason: '' },
      { ...silent, supersededReason: 'dismissed' },
      { ...silent, supersededReason: ['better_source'] },
    ])
      expect(act('supersede', ['service'], { record })).toEqual(unnamed);
    // Never a caller's command: no sign-in carries the service role.
    for (const role of EVERY_ROLE.filter((r) => r !== 'service'))
      expect(act('supersede', [role]), role).toEqual({
        ok: false,
        code: 'role',
        message: 'valuation_suggestion: supersede from Open requires one of: service',
      });
  });

  it('refuses every role the row does not name, on every row', () => {
    for (const t of valuationSuggestionMachine.transitions)
      for (const role of EVERY_ROLE.filter((r) => !t.roles.includes(r)))
        expect(
          attempt(valuationSuggestionMachine, t.from, t.command, ctx([role])),
          `${role} ${t.command} from ${t.from}`,
        ).toMatchObject({ ok: false, code: 'role' });
    // The readers of a suggestion decide nothing, and the system actor decides nothing for a person.
    for (const role of ['deal_team', 'approver', 'auditor', 'service'])
      for (const command of ['accept', 'applyToDraft', 'dismiss'] as const)
        expect(act(command, [role]), `${role} ${command}`).toEqual({
          ok: false,
          code: 'role',
          message: `valuation_suggestion: ${command} from Open requires one of: operations`,
        });
  });

  it('rejects the twelve (state, command) pairs the table does not list, for an actor holding every role', () => {
    const forbidden = forbiddenPairs(valuationSuggestionMachine);
    expect(forbidden).toEqual(
      (['Accepted', 'Dismissed', 'Superseded'] as const).flatMap((from) =>
        (['accept', 'applyToDraft', 'dismiss', 'supersede'] as const).map((command) => ({
          from,
          command,
        })),
      ),
    );
    expect(forbidden).toHaveLength(12);
    for (const { from, command } of forbidden)
      expect(attempt(valuationSuggestionMachine, from, command, ctx(EVERY_ROLE))).toEqual({
        ok: false,
        code: 'forbidden',
        message: `valuation_suggestion: ${command} is not allowed from ${from}`,
      });
  });

  it('never reopens a decided suggestion: every row leaves Open and none returns to it', () => {
    for (const t of valuationSuggestionMachine.transitions) {
      expect(t.from).toBe('Open');
      expect(t.to).not.toBe('Open');
    }
  });
});

describe('notAmong: the actor is not one of the people a record lists', () => {
  const check = notAmong('reviewers', 'a reviewer cannot approve');
  const as = (actorId: string, record: TransitionContext['record']): string | null =>
    check({ actorId, actorRoles: [], record });

  it('refuses a person on the list and passes anyone else', () => {
    expect(as('a', { reviewers: ['a', 'b'] })).toBe('a reviewer cannot approve');
    expect(as('b', { reviewers: ['a', 'b'] })).toBe('a reviewer cannot approve');
    expect(as('c', { reviewers: ['a', 'b'] })).toBeNull();
  });

  it('bars nobody with an absent list or an empty one, as notSameAs passes an absent key', () => {
    expect(as('a', {})).toBeNull();
    expect(as('a', { reviewers: undefined })).toBeNull();
    expect(as('a', { reviewers: null })).toBeNull();
    expect(as('a', { reviewers: [] })).toBeNull();
    expect(as('a', { others: ['a'] })).toBeNull();
    const same = notSameAs('reviewer', 'the reviewer cannot approve');
    expect(same({ actorId: 'a', actorRoles: [], record: {} })).toBeNull();
    // With nothing done yet the rule has nothing to say, as a page listing the rules expects.
    expect(as('', {})).toBeNull();
  });

  it('refuses a value that is there and is not a list, whoever asks', () => {
    for (const reviewers of ['a', 'a,b', { a: true }, 1, true])
      for (const actorId of ['a', 'c'])
        expect(as(actorId, { reviewers })).toBe("the record's reviewers must be a list of people");
  });
});

describe('a combined precondition', () => {
  const ctx: TransitionContext = { actorId: 'a', actorRoles: [], record: {} };

  it('refuses with the first failing check and keeps every check listed', () => {
    const both = all(flag('done', true, 'not done'), requireReason);
    expect(both(ctx)).toBe('not done');
    expect(both({ ...ctx, record: { done: true } })).toBe('a reason is required');
    expect(both({ ...ctx, record: { done: true }, reason: 'why' })).toBeNull();
    expect(both.checks.map((c) => c(ctx))).toEqual(['not done', 'a reason is required']);
  });
});

describe('the next step of a note (docs/18 section 27)', () => {
  const MOVES = [
    ['open', 'complete', 'done'],
    ['open', 'cancel', 'cancelled'],
    ['done', 'reopen', 'open'],
    ['cancelled', 'reopen', 'open'],
  ] as const;
  const people = { record: { people: [DEAL, OPS] } };

  it('is finished, dropped or taken up again, and never moved in another way', () => {
    expect(MACHINES.nextStep).toBe(nextStepMachine);
    expect(nextStepMachine.transitions.map((t) => [t.from, t.command, t.to])).toEqual(MOVES);
    expect(forbiddenPairs(nextStepMachine)).toEqual([
      { from: 'open', command: 'reopen' },
      { from: 'done', command: 'complete' },
      { from: 'done', command: 'cancel' },
      { from: 'cancelled', command: 'complete' },
      { from: 'cancelled', command: 'cancel' },
    ]);
  });

  it('is the business of its person and of who wrote the note, and of nobody else', () => {
    for (const [from, command, to] of MOVES) {
      for (const actorId of [DEAL, OPS])
        expect(
          attempt(nextStepMachine, from, command, ctx(['deal_team'], { actorId, ...people })),
        ).toEqual({ ok: true, to });
      expect(
        attempt(nextStepMachine, from, command, ctx(['approver'], { actorId: HEAD, ...people })),
      ).toEqual({
        ok: false,
        code: 'precondition',
        message:
          'next_step: only the person the step is given to, or who wrote the note, can change it',
      });
      // A step that names nobody is nobody's.
      expect(
        attempt(nextStepMachine, from, command, ctx(['deal_team'], { actorId: DEAL, record: {} }))
          .ok,
      ).toBe(false);
    }
  });

  it('is changed by the roles that write notes, and not by those that only read them', () => {
    for (const role of EVERY_ROLE)
      expect(
        attempt(nextStepMachine, 'open', 'complete', ctx([role], { actorId: DEAL, ...people })).ok,
        role,
      ).toBe(['deal_team', 'approver', 'operations'].includes(role));
  });
});

describe('a rule about whose something is', () => {
  const mine = isAmong('people', 'not yours');
  const of = (people: unknown): string | null =>
    mine({ actorId: DEAL, actorRoles: [], record: { people } });

  it('passes for the people the record lists, and for nobody when it lists none', () => {
    expect(of([DEAL])).toBeNull();
    for (const none of [[OPS], [], null, undefined, DEAL]) expect(of(none)).toBe('not yours');
  });
});

describe('weekly issue (docs/18 section 23)', () => {
  it('is registered with its two states, its one command and Issued as the end', () => {
    expect(MACHINES.weeklyIssue).toBe(weeklyIssueMachine);
    expect(weeklyIssueMachine.name).toBe('weekly_issue');
    expect(weeklyIssueMachine.states).toEqual(['NotIssued', 'Issued']);
    expect(weeklyIssueMachine.commands).toEqual(['issue']);
    expect(weeklyIssueMachine.initial).toBe('NotIssued');
    expect(weeklyIssueMachine.terminal).toEqual(['Issued']);
  });

  it('lists exactly one move: operations issue the report', () => {
    expect(
      weeklyIssueMachine.transitions.map(
        (t) => `${t.from} ${t.command} ${t.to}: ${t.roles.join(', ')}`,
      ),
    ).toEqual(['NotIssued issue Issued: operations']);
    expect(attempt(weeklyIssueMachine, 'NotIssued', 'issue', ctx(['operations']))).toEqual({
      ok: true,
      to: 'Issued',
    });
    // A person who holds operations beside another role issues as operations.
    expect(
      attempt(weeklyIssueMachine, 'NotIssued', 'issue', ctx(['viewer', 'operations'])).ok,
    ).toBe(true);
  });

  it('is issued by no other role, the system actor and the approver included', () => {
    for (const role of EVERY_ROLE.filter((r) => r !== 'operations'))
      expect(attempt(weeklyIssueMachine, 'NotIssued', 'issue', ctx([role]))).toEqual({
        ok: false,
        code: 'role',
        message: 'weekly_issue: issue from NotIssued requires one of: operations',
      });
  });

  it('never changes once Issued: a second issue of a date is a new version, not a move', () => {
    expect(forbiddenPairs(weeklyIssueMachine)).toEqual([{ from: 'Issued', command: 'issue' }]);
    for (const role of EVERY_ROLE)
      expect(attempt(weeklyIssueMachine, 'Issued', 'issue', ctx([role]))).toEqual({
        ok: false,
        code: 'forbidden',
        message: 'weekly_issue: issue is not allowed from Issued',
      });
  });
});

describe('report override (docs/18 section 19, decision 0031 D23)', () => {
  const record = {
    packageState: 'QAFailed',
    positionHeld: true,
    allowedValues: ['none', 'partial', 'full'],
    overrideValue: 'full',
    elementWords: 'the realization of INV-0001',
  };
  const step = (
    from: 'NotSet' | 'Set' | 'Withdrawn',
    command: 'set' | 'withdraw',
    over: Record<string, unknown> = {},
    reason: string | null = 'The sponsor signed the sale of the company',
  ) =>
    attempt(
      reportOverrideMachine,
      from,
      command,
      ctx(['investor_relations'], { record: { ...record, ...over }, reason }),
    );
  const refused = (message: string) => ({
    ok: false,
    code: 'precondition',
    message: `report_override: ${message}`,
  });

  it('investor relations set an override and withdraw it while the package is Draft or QA failed, each with a reason', () => {
    for (const packageState of ['Draft', 'QAFailed']) {
      expect(step('NotSet', 'set', { packageState })).toEqual({ ok: true, to: 'Set' });
      expect(step('Set', 'withdraw', { packageState })).toEqual({ ok: true, to: 'Withdrawn' });
    }
    for (const reason of [null, '', '   ']) {
      expect(step('NotSet', 'set', {}, reason)).toEqual(refused('a reason is required'));
      expect(step('Set', 'withdraw', {}, reason)).toEqual(refused('a reason is required'));
    }
    for (const role of EVERY_ROLE.filter((r) => r !== 'investor_relations'))
      expect(
        attempt(reportOverrideMachine, 'NotSet', 'set', ctx([role], { record })),
        role,
      ).toMatchObject({ ok: false, code: 'role' });
  });

  it('changes nothing while the package is in any other state', () => {
    const closed = refused(
      'an override is set or withdrawn only while the package is Draft or QA failed',
    );
    for (const packageState of [
      'Generated',
      'QAPassed',
      'InReview',
      'Approved',
      'Released',
      null,
    ]) {
      expect(step('NotSet', 'set', { packageState }), String(packageState)).toEqual(closed);
      expect(step('Set', 'withdraw', { packageState }), String(packageState)).toEqual(closed);
    }
  });

  it('refuses, in words, a position the content does not hold, an element no template marks and a value outside its list', () => {
    expect(step('NotSet', 'set', { positionHeld: false })).toEqual(
      refused(
        "the realization of INV-0001 names a position the package's latest content does not hold",
      ),
    );
    expect(step('NotSet', 'set', { allowedValues: null })).toEqual(
      refused('the templates of this package do not let the realization of INV-0001 be overridden'),
    );
    expect(step('NotSet', 'set', { overrideValue: 'sold' })).toEqual(
      refused(
        'sold is not a value of the realization of INV-0001, which takes none, partial or full',
      ),
    );
    // The package's state first, then the position, the mark, the value and the reason.
    const row = reportOverrideMachine.transitions.find((t) => t.command === 'set');
    const failing = { packageState: 'Generated', positionHeld: false, allowedValues: null };
    expect(
      checksOf(row?.precondition).map((c) =>
        c(ctx(['investor_relations'], { record: { ...record, ...failing }, reason: null })),
      ),
    ).toEqual([
      'an override is set or withdrawn only while the package is Draft or QA failed',
      "the realization of INV-0001 names a position the package's latest content does not hold",
      'the templates of this package do not let the realization of INV-0001 be overridden',
      'the templates of this package do not let the realization of INV-0001 be overridden',
      'a reason is required',
    ]);
  });

  it('refuses a second live override of one element and a withdrawn override set again: a new override is a new row', () => {
    for (const [from, command] of [
      ['Set', 'set'],
      ['Withdrawn', 'set'],
      ['Withdrawn', 'withdraw'],
      ['NotSet', 'withdraw'],
    ] as const)
      expect(step(from, command)).toEqual({
        ok: false,
        code: 'forbidden',
        message: `report_override: ${command} is not allowed from ${from}`,
      });
  });
});
