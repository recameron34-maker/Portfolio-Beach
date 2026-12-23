import { describe, expect, it } from 'vitest';
import { attempt } from './machine.js';
import type { TransitionContext, TransitionResult } from './machine.js';
import { MACHINES, stagingMachine, statedValueMachine } from './machines.js';
import type { StagingCommand, StagingState, StatedValueCommand } from './machines.js';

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

/** A value a schedule states for a date that has none, its lock hash computed. */
const RECORD = {
  sourceNamed: true,
  valueLocked: false,
  lockedVersionReopened: true,
  versionInProgress: false,
  lockHash: 'abc',
};

interface Over {
  record?: Record<string, unknown>;
  reason?: string;
}
const ctx = (roles: readonly string[], over: Over = {}): TransitionContext => ({
  actorId: HEAD,
  actorRoles: roles,
  record: { ...RECORD, ...over.record },
  ...(over.reason === undefined ? {} : { reason: over.reason }),
});
const refusal = (message: string): TransitionResult<string> => ({
  ok: false,
  code: 'precondition',
  message: `stated value: ${message}`,
});

describe('a value others state (docs/18 section 1, decision 0041 D9)', () => {
  const step = (command: StatedValueCommand, roles: readonly string[], over: Over = {}) =>
    attempt(statedValueMachine, 'Stated', command, ctx(roles, over));

  it('is registered, starts as stated and ends locked', () => {
    expect(MACHINES.statedValue).toBe(statedValueMachine);
    expect(statedValueMachine.states).toEqual(['Stated', 'Locked']);
    expect(statedValueMachine.initial).toBe('Stated');
    expect(statedValueMachine.terminal).toEqual(['Locked']);
    expect(
      statedValueMachine.transitions.map(
        (t) => `${t.from} ${t.command} ${t.to}: ${t.roles.join(', ')}`,
      ),
    ).toEqual([
      'Stated record Locked: operations, deal_team, approver',
      'Stated replace Locked: approver',
    ]);
  });

  it('lets the three roles that take in a record lock a first value, and nobody else', () => {
    for (const role of EVERY_ROLE) {
      const allowed = ['operations', 'deal_team', 'approver'].includes(role);
      const r = step('record', [role]);
      expect(r.ok, role).toBe(allowed);
      if (!r.ok) expect(r.code, role).toBe('role');
    }
  });

  it('never locks over a value on record: that is another step, an approver’s, with a reason', () => {
    expect(step('record', ['approver'], { record: { valueLocked: true } })).toEqual(
      refusal(
        'a value is already locked for this date: changing it takes an approver and a reason',
      ),
    );
    for (const role of EVERY_ROLE) {
      const r = step('replace', [role], { reason: 'The manager restated the quarter' });
      expect(r.ok, role).toBe(role === 'approver');
      if (!r.ok) expect(r.code, role).toBe('role');
    }
    expect(step('replace', ['approver'])).toEqual(refusal('a reason is required'));
    expect(step('replace', ['approver'], { reason: '  ' })).toEqual(
      refusal('a reason is required'),
    );
  });

  it('takes the place of a locked value only after that version was reopened', () => {
    expect(
      step('replace', ['approver'], {
        reason: 'Restated',
        record: { lockedVersionReopened: false },
      }),
    ).toEqual(refusal('the locked version is reopened before another takes its place'));
  });

  it('is refused without a source, beside a version in progress, and without its lock hash', () => {
    const both: [StatedValueCommand, Over][] = [
      ['record', {}],
      ['replace', { reason: 'Restated' }],
    ];
    for (const [command, over] of both) {
      const withRecord = (record: Record<string, unknown>) =>
        step(command, ['approver'], { ...over, record });
      expect(withRecord({ sourceNamed: false }), command).toEqual(
        refusal('a value others state names where it comes from'),
      );
      expect(withRecord({ versionInProgress: true }), command).toEqual(
        refusal(
          'a valuation for this date is being prepared: finish it, or take the value into it there',
        ),
      );
      for (const lockHash of ['', undefined, 1])
        expect(withRecord({ lockHash }), command).toEqual(
          refusal('lock hash must be computed over inputs and value'),
        );
    }
  });
});

describe('a staged row and its reviewers (docs/18 section 2)', () => {
  const may = (from: StagingState, command: StagingCommand, reason?: string): string[] =>
    EVERY_ROLE.filter(
      (role) =>
        attempt(stagingMachine, from, command, {
          actorId: HEAD,
          actorRoles: [role],
          record: {},
          ...(reason === undefined ? {} : { reason }),
        }).ok,
    );

  it('lets an approver take in a row that reads well, as operations and the deal team do', () => {
    expect(may('validated', 'approve')).toEqual(['deal_team', 'operations', 'approver']);
  });

  // `service` is the step that takes the row's file back (docs/18 section 28): no person holds it.
  it('lets a reviewer turn down a row that reads well, with a reason', () => {
    expect(may('validated', 'reject', 'Not ours')).toEqual([
      'deal_team',
      'operations',
      'approver',
      'service',
    ]);
    expect(
      attempt(stagingMachine, 'validated', 'reject', {
        actorId: HEAD,
        actorRoles: ['approver'],
        record: {},
      }),
    ).toEqual({ ok: false, code: 'precondition', message: 'staging: a reason is required' });
  });

  it('leaves a row with a problem to operations', () => {
    expect(may('flagged', 'reject', 'Not ours')).toEqual(['operations', 'service']);
    expect(may('flagged', 'approve')).toEqual([]);
  });
});
