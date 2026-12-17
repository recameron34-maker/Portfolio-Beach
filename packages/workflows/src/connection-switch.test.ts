import { describe, expect, it } from 'vitest';
import { attempt, forbiddenPairs } from './machine.js';
import type { TransitionContext } from './machine.js';
import { MACHINES, connectionSwitchMachine } from './machines.js';
import type { ConnectionSwitchCommand, ConnectionSwitchState } from './machines.js';

/**
 * The connection switch (docs/18 section 16; decision 0028, D10): every forbidden pair and every
 * refusal by role or condition has its rejection test.
 */
const ADMIN = '10000000-0000-4000-8000-000000000006';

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

/** A switch of the document store, or of sign-in, with a reason and the operator named. */
const ctx = (
  roles: string[],
  over: { reason?: string | null; isSignIn?: boolean; operator?: unknown } = {},
): TransitionContext => {
  const record: Record<string, unknown> = { isSignIn: over.isSignIn ?? false };
  if (over.operator !== undefined) record.operator = over.operator;
  const out: TransitionContext = { actorId: ADMIN, actorRoles: roles, record };
  if (over.reason !== null) out.reason = over.reason ?? 'The share is being moved tonight.';
  return out;
};
const signIn = (roles: string[], over: { reason?: string | null; operator?: unknown } = {}) =>
  ctx(roles, { operator: 'Example Operator', ...over, isSignIn: true });

const run = (from: ConnectionSwitchState, command: ConnectionSwitchCommand, c: TransitionContext) =>
  attempt(connectionSwitchMachine, from, command, c);

describe('connection switch (docs/18 section 16)', () => {
  it('is the registered table of section 16', () => {
    expect(MACHINES.connectionSwitch).toBe(connectionSwitchMachine);
    expect(connectionSwitchMachine.name).toBe('connection_switch');
    expect(connectionSwitchMachine.states).toEqual(['On', 'Off']);
    expect(connectionSwitchMachine.commands).toEqual([
      'switchOff',
      'switchOn',
      'closeSignIn',
      'reopenSignIn',
    ]);
    expect(connectionSwitchMachine.initial).toBe('Off');
    expect(connectionSwitchMachine.terminal).toEqual([]);
  });

  it('forbids exactly the four pairs that would leave the state as it is', () => {
    expect(forbiddenPairs(connectionSwitchMachine)).toEqual([
      { from: 'On', command: 'switchOn' },
      { from: 'On', command: 'reopenSignIn' },
      { from: 'Off', command: 'switchOff' },
      { from: 'Off', command: 'closeSignIn' },
    ]);
    for (const { from, command } of forbiddenPairs(connectionSwitchMachine)) {
      const r = run(from, command, signIn(EVERY_ROLE));
      expect(r).toEqual({
        ok: false,
        code: 'forbidden',
        message: `connection_switch: ${command} is not allowed from ${from}`,
      });
    }
  });

  it('a platform admin or the system actor switches a connection off, with a reason', () => {
    expect(run('On', 'switchOff', ctx(['platform_admin']))).toEqual({ ok: true, to: 'Off' });
    expect(run('On', 'switchOff', ctx(['service']))).toEqual({ ok: true, to: 'Off' });
  });

  it('only a platform admin switches a connection on: never the system actor', () => {
    expect(run('Off', 'switchOn', ctx(['platform_admin']))).toEqual({ ok: true, to: 'On' });
    const r = run('Off', 'switchOn', ctx(['service']));
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.code).toBe('role');
  });

  it('refuses every other role, the auditor included, for every command', () => {
    const others = EVERY_ROLE.filter((role) => role !== 'platform_admin' && role !== 'service');
    for (const role of others) {
      for (const t of connectionSwitchMachine.transitions) {
        const r = run(t.from, t.command, signIn([role]));
        expect(r.ok, `${role} ${t.command}`).toBe(false);
        if (!r.ok) expect(r.code).toBe('role');
      }
    }
  });

  it('a platform admin cannot close or reopen sign-in: only the command line can', () => {
    for (const [from, command] of [
      ['On', 'closeSignIn'],
      ['Off', 'reopenSignIn'],
    ] as const) {
      const r = run(from, command, signIn(['platform_admin']));
      expect(r.ok).toBe(false);
      if (!r.ok) expect(r.code).toBe('role');
    }
  });

  it('a reason of 3 to 500 characters is required for every command', () => {
    for (const t of connectionSwitchMachine.transitions) {
      const roles = [...t.roles];
      for (const reason of [null, '', '   ', 'ok', 'x'.repeat(501)]) {
        const r = run(t.from, t.command, signIn(roles, { reason }));
        expect(r.ok, `${t.command} with ${JSON.stringify(reason)}`).toBe(false);
        if (!r.ok) expect(r.code).toBe('precondition');
      }
      expect(run(t.from, t.command, signIn(roles, { reason: 'abc' })).ok).toBe(true);
      expect(run(t.from, t.command, signIn(roles, { reason: 'x'.repeat(500) })).ok).toBe(true);
    }
  });

  it('the sign-in commands refuse any other connection', () => {
    for (const [from, command] of [
      ['On', 'closeSignIn'],
      ['Off', 'reopenSignIn'],
    ] as const) {
      const r = run(from, command, ctx(['service'], { operator: 'Example Operator' }));
      expect(r).toEqual({
        ok: false,
        code: 'precondition',
        message:
          'connection_switch: only sign-in is closed and reopened this way; any other connection is switched off and on',
      });
    }
  });

  it('the sign-in commands refuse a run with no operator named', () => {
    for (const [from, command, to] of [
      ['On', 'closeSignIn', 'Off'],
      ['Off', 'reopenSignIn', 'On'],
    ] as const) {
      for (const operator of [undefined, '', '  ', 7]) {
        const c = signIn(['service']);
        const record = { ...c.record };
        if (operator === undefined) delete record.operator;
        else record.operator = operator;
        const r = run(from, command, { ...c, record });
        expect(r).toEqual({
          ok: false,
          code: 'precondition',
          message: 'connection_switch: the operator who runs this must be named',
        });
      }
      expect(run(from, command, signIn(['service']))).toEqual({ ok: true, to });
    }
  });
});
