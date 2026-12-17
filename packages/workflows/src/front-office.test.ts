import { describe, expect, it } from 'vitest';
import { attempt, forbiddenPairs } from './machine.js';
import type { TransitionContext } from './machine.js';
import {
  BACKGROUND_CHECK_OPEN_STATES,
  BACKGROUND_CHECK_STAGES,
  BACKGROUND_CHECK_TASK_TITLES,
  backgroundCheckMachine,
  backgroundCheckTaskStatusAfterReview,
  backgroundCheckTaskTitle,
  isOpenBackgroundCheck,
} from './front-office.js';
import type { BackgroundCheckCommand, BackgroundCheckState } from './front-office.js';

/**
 * docs/18 section 25.1 (decision 0040, D6 to D10): the background check. Every move the table
 * lists is allowed for its roles and refused for every other; every pair it does not list is
 * refused; and the preconditions refuse what 25.1 forbids.
 */
const REQUESTER = 'u-deal-team';
const REVIEWER = 'u-approver';

const okRecord = {
  dealStage: 'Diligence',
  subjectValid: true,
  openCheckOnSubject: false,
  switchOn: true,
  resultWritten: true,
  outcome: 'clear',
  requestedBy: REQUESTER,
};

const ctx = (
  roles: string[],
  extra: { actorId?: string; reason?: string | null; record?: Record<string, unknown> } = {},
): TransitionContext => {
  const out: TransitionContext = {
    actorId: extra.actorId ?? REVIEWER,
    actorRoles: roles,
    record: { ...okRecord, ...(extra.record ?? {}) },
  };
  if (extra.reason !== null) out.reason = extra.reason ?? 'a documented reason';
  return out;
};

const ROLES = [
  'viewer',
  'deal_team',
  'operations',
  'approver',
  'investor_relations',
  'platform_admin',
  'auditor',
  'service',
] as const;

describe('the background check machine (docs/18 section 25.1)', () => {
  it('declares the states, commands, initial and terminal states of 25.1', () => {
    expect(backgroundCheckMachine.name).toBe('background_check');
    expect(backgroundCheckMachine.states).toEqual([
      'none',
      'requested',
      'submitted',
      'in_progress',
      'failed',
      'complete',
      'reviewed',
      'cancelled',
    ]);
    expect(backgroundCheckMachine.commands).toEqual([
      'request',
      'submit',
      'accept',
      'fail',
      'resubmit',
      'complete',
      'review',
      'cancel',
    ]);
    expect(backgroundCheckMachine.initial).toBe('none');
    expect(backgroundCheckMachine.terminal).toEqual(['reviewed', 'cancelled']);
    for (const t of backgroundCheckMachine.transitions) {
      expect(backgroundCheckMachine.terminal).not.toContain(t.from);
      expect(backgroundCheckMachine.states).toContain(t.to);
    }
  });

  it('lists exactly the moves of 25.1, each with its roles', () => {
    const rows = backgroundCheckMachine.transitions.map(
      (t) => `${t.from} ${t.command} ${t.to} ${[...t.roles].sort().join('|')}`,
    );
    expect(rows.sort()).toEqual(
      [
        'none request requested approver|deal_team',
        'requested submit submitted service',
        'submitted accept in_progress service',
        'submitted fail failed service',
        'in_progress fail failed service',
        'failed resubmit submitted approver|deal_team|service',
        'in_progress complete complete service',
        'complete review reviewed approver',
        'requested cancel cancelled approver|deal_team',
        'submitted cancel cancelled approver|deal_team',
        'in_progress cancel cancelled approver|deal_team',
        'failed cancel cancelled approver|deal_team',
      ].sort(),
    );
  });

  for (const t of backgroundCheckMachine.transitions) {
    for (const role of ROLES) {
      const allowed = t.roles.includes(role);
      it(`${allowed ? 'allows' : 'refuses'} ${t.from} --${t.command}--> for ${role}`, () => {
        const r = attempt(backgroundCheckMachine, t.from, t.command, ctx([role]));
        if (allowed) expect(r).toEqual({ ok: true, to: t.to });
        else expect(r).toMatchObject({ ok: false, code: 'role' });
      });
    }
  }

  const forbidden = forbiddenPairs(backgroundCheckMachine);
  it(`refuses all ${forbidden.length} (state, command) pairs 25.1 does not list, for every role`, () => {
    expect(forbidden.length).toBe(8 * 8 - 12);
    for (const { from, command } of forbidden) {
      const r = attempt(backgroundCheckMachine, from, command, ctx([...ROLES]));
      expect(r, `${from} ${command}`).toMatchObject({ ok: false, code: 'forbidden' });
    }
  });

  it('lets nothing leave reviewed or cancelled, and never cancels a complete check', () => {
    for (const from of ['reviewed', 'cancelled'] as BackgroundCheckState[]) {
      for (const command of backgroundCheckMachine.commands) {
        expect(attempt(backgroundCheckMachine, from, command, ctx([...ROLES])).ok).toBe(false);
      }
    }
    expect(attempt(backgroundCheckMachine, 'complete', 'cancel', ctx([...ROLES]))).toMatchObject({
      ok: false,
      code: 'forbidden',
    });
  });

  it('keeps the provider steps to the service and the decisions to people', () => {
    const people = ['deal_team', 'approver'];
    for (const command of ['submit', 'accept', 'fail', 'complete'] as BackgroundCheckCommand[]) {
      for (const t of backgroundCheckMachine.transitions.filter((x) => x.command === command)) {
        expect(attempt(backgroundCheckMachine, t.from, command, ctx(people)).ok).toBe(false);
      }
    }
    for (const command of ['request', 'review', 'cancel'] as BackgroundCheckCommand[]) {
      for (const t of backgroundCheckMachine.transitions.filter((x) => x.command === command)) {
        expect(attempt(backgroundCheckMachine, t.from, command, ctx(['service'])).ok).toBe(false);
      }
    }
  });

  describe('request', () => {
    it('is allowed while the deal is in Screening, Prescreen, Diligence or IC, and in no other stage', () => {
      expect(BACKGROUND_CHECK_STAGES).toEqual(['Screening', 'Prescreen', 'Diligence', 'IC']);
      for (const stage of ['Sourced', 'Approved', 'Closing', 'Closed', 'Passed', undefined]) {
        const r = attempt(
          backgroundCheckMachine,
          'none',
          'request',
          ctx(['deal_team'], { record: { dealStage: stage } }),
        );
        expect(r, String(stage)).toMatchObject({ ok: false, code: 'precondition' });
      }
      for (const stage of BACKGROUND_CHECK_STAGES) {
        expect(
          attempt(
            backgroundCheckMachine,
            'none',
            'request',
            ctx(['deal_team'], { record: { dealStage: stage } }),
          ).ok,
        ).toBe(true);
      }
    });

    it('refuses a subject that is not valid for the deal, and a second open check on one subject', () => {
      expect(
        attempt(
          backgroundCheckMachine,
          'none',
          'request',
          ctx(['deal_team'], { record: { subjectValid: false } }),
        ),
      ).toMatchObject({ ok: false, code: 'precondition' });
      expect(
        attempt(
          backgroundCheckMachine,
          'none',
          'request',
          ctx(['deal_team'], { record: { openCheckOnSubject: true } }),
        ),
      ).toMatchObject({ ok: false, code: 'precondition' });
    });
  });

  it('submits and resubmits only with the switch on', () => {
    for (const [from, command, roles] of [
      ['requested', 'submit', ['service']],
      ['failed', 'resubmit', ['deal_team']],
      ['failed', 'resubmit', ['service']],
    ] as const) {
      const off = attempt(
        backgroundCheckMachine,
        from,
        command,
        ctx([...roles], { record: { switchOn: false } }),
      );
      expect(off, `${from} ${command}`).toMatchObject({ ok: false, code: 'precondition' });
    }
  });

  it('completes only with the result written', () => {
    expect(
      attempt(
        backgroundCheckMachine,
        'in_progress',
        'complete',
        ctx(['service'], { record: { resultWritten: false } }),
      ),
    ).toMatchObject({ ok: false, code: 'precondition' });
  });

  describe('review', () => {
    it('needs an outcome of the three, and a reason unless the outcome is clear', () => {
      for (const outcome of [undefined, null, '', 'passed']) {
        expect(
          attempt(
            backgroundCheckMachine,
            'complete',
            'review',
            ctx(['approver'], { record: { outcome } }),
          ),
          String(outcome),
        ).toMatchObject({ ok: false, code: 'precondition' });
      }
      expect(
        attempt(
          backgroundCheckMachine,
          'complete',
          'review',
          ctx(['approver'], { reason: null, record: { outcome: 'clear' } }),
        ),
      ).toEqual({ ok: true, to: 'reviewed' });
      for (const outcome of ['accepted_with_conditions', 'not_accepted']) {
        expect(
          attempt(
            backgroundCheckMachine,
            'complete',
            'review',
            ctx(['approver'], { reason: null, record: { outcome } }),
          ),
        ).toMatchObject({ ok: false, code: 'precondition' });
        expect(
          attempt(
            backgroundCheckMachine,
            'complete',
            'review',
            ctx(['approver'], { reason: '  ', record: { outcome } }),
          ),
        ).toMatchObject({ ok: false, code: 'precondition' });
        expect(
          attempt(
            backgroundCheckMachine,
            'complete',
            'review',
            ctx(['approver'], { record: { outcome } }),
          ),
        ).toEqual({ ok: true, to: 'reviewed' });
      }
    });

    it('is refused to the approver who requested the check (SEC-5.6), even one who is deal team too', () => {
      const r = attempt(
        backgroundCheckMachine,
        'complete',
        'review',
        ctx(['deal_team', 'approver'], { actorId: REQUESTER }),
      );
      expect(r).toMatchObject({ ok: false, code: 'precondition' });
    });
  });

  it('cancels only with a reason', () => {
    for (const from of ['requested', 'submitted', 'in_progress', 'failed'] as const) {
      expect(
        attempt(backgroundCheckMachine, from, 'cancel', ctx(['deal_team'], { reason: null })),
      ).toMatchObject({ ok: false, code: 'precondition' });
      expect(
        attempt(backgroundCheckMachine, from, 'cancel', ctx(['approver'], { reason: '' })),
      ).toMatchObject({ ok: false, code: 'precondition' });
    }
  });
});

describe('the rules a check shares with its task (decision 0040, D6, D10)', () => {
  it('counts a check as open from requested to complete, and closed once reviewed or cancelled', () => {
    expect(BACKGROUND_CHECK_OPEN_STATES).toEqual([
      'requested',
      'submitted',
      'in_progress',
      'failed',
      'complete',
    ]);
    expect(isOpenBackgroundCheck('complete')).toBe(true);
    expect(isOpenBackgroundCheck('reviewed')).toBe(false);
    expect(isOpenBackgroundCheck('cancelled')).toBe(false);
  });

  it("titles a check's task by the subject's kind only, one of three fixed titles", () => {
    expect(backgroundCheckTaskTitle('contact')).toBe('Background check: sponsor contact');
    expect(backgroundCheckTaskTitle('sponsor')).toBe('Background check: sponsor');
    expect(backgroundCheckTaskTitle('company')).toBe('Background check: company');
    expect(Object.values(BACKGROUND_CHECK_TASK_TITLES)).toEqual([
      'Background check: sponsor contact',
      'Background check: sponsor',
      'Background check: company',
    ]);
  });

  it('marks the task done for clear and accepted with conditions, and leaves it open when not accepted', () => {
    expect(backgroundCheckTaskStatusAfterReview('clear')).toBe('done');
    expect(backgroundCheckTaskStatusAfterReview('accepted_with_conditions')).toBe('done');
    expect(backgroundCheckTaskStatusAfterReview('not_accepted')).toBe('open');
  });
});
