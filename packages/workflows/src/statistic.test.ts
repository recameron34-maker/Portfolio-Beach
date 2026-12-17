import { describe, expect, it } from 'vitest';
import { attempt, forbiddenPairs } from './machine.js';
import type { TransitionContext } from './machine.js';
import { MACHINES, approvedStatisticMachine } from './machines.js';
import { statisticCommandRecord, statisticExpired } from './controls-statistic.js';

const IR = '10000000-0000-4000-8000-000000000005';
const HEAD = '10000000-0000-4000-8000-000000000004';
const REASON = 'The count was taken a quarter early.';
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

/**
 * Investor relations proposed it as of 31 March 2025, expiring 30 June 2030, with the value 12,
 * and the rule still counts 12 at that date; the clock reads 30 June 2025.
 */
const RECORD = statisticCommandRecord(
  { proposedBy: IR, asOf: '2025-03-31', expiresAt: '2030-06-30', value: '12' },
  '2025-06-30',
  '12',
);
const ctx = (
  roles: string[],
  over: Record<string, unknown> = {},
  actorId = HEAD,
  reason?: string,
): TransitionContext => ({
  actorId,
  actorRoles: roles,
  record: { ...RECORD, ...over },
  ...(reason === undefined ? {} : { reason }),
});
const refusal = (message: string) => ({
  ok: false,
  code: 'precondition',
  message: `approved_statistic: ${message}`,
});

describe('approved statistic (docs/18 section 21)', () => {
  it('is registered with its states, its commands and Withdrawn as the end', () => {
    expect(MACHINES.approvedStatistic).toBe(approvedStatisticMachine);
    expect(approvedStatisticMachine.name).toBe('approved_statistic');
    expect(approvedStatisticMachine.states).toEqual([
      'NotProposed',
      'Proposed',
      'Approved',
      'Withdrawn',
    ]);
    expect(approvedStatisticMachine.commands).toEqual(['propose', 'approve', 'withdraw', 'edit']);
    expect(approvedStatisticMachine.initial).toBe('NotProposed');
    expect(approvedStatisticMachine.terminal).toEqual(['Withdrawn']);
  });

  it('lists four moves: investor relations propose, an approver approves and withdraws', () => {
    expect(
      approvedStatisticMachine.transitions.map(
        (t) => `${t.from} ${t.command} ${t.to}: ${t.roles.join(', ')}`,
      ),
    ).toEqual([
      'NotProposed propose Proposed: investor_relations',
      'Proposed approve Approved: approver',
      'Proposed withdraw Withdrawn: approver',
      'Approved withdraw Withdrawn: approver',
    ]);
  });

  it('is proposed by investor relations as of a day that has ended, expiring after it and not before today', () => {
    const propose = (over: Record<string, unknown>) =>
      attempt(
        approvedStatisticMachine,
        'NotProposed',
        'propose',
        ctx(['investor_relations'], over, IR),
      );
    expect(propose({})).toEqual({ ok: true, to: 'Proposed' });
    // Expiring on the clock's own day: not yet expired.
    expect(propose({ asOf: '2024-12-31', expiresAt: '2025-06-30' }).ok).toBe(true);
    // The clock's own day has not ended, so a close booked later that day would change the count.
    const unended = refusal(
      'a statistic is proposed as of a day that has ended, never today or a day still to come',
    );
    expect(propose({ asOf: '2025-06-30', expiresAt: '2025-07-01' })).toEqual(unended);
    expect(propose({ asOf: '2025-09-30' })).toEqual(unended);
    expect(propose({ asOf: '2025-03-31', expiresAt: '2025-03-31' })).toEqual(
      refusal('a statistic expires after its as-of date'),
    );
    expect(propose({ expiresAt: '2025-06-29' })).toEqual(
      refusal('a statistic is proposed with an expiry of today or later'),
    );
    // A record whose dates cannot be read never passes.
    for (const over of [{ today: undefined }, { asOf: '31 March 2025' }, { expiresAt: null }])
      expect(propose(over), JSON.stringify(over)).toEqual(
        refusal(
          'a statistic is proposed as of a day that has ended, and expires after that day and not before today',
        ),
      );
    for (const role of EVERY_ROLE.filter((r) => r !== 'investor_relations'))
      expect(
        attempt(approvedStatisticMachine, 'NotProposed', 'propose', ctx([role])).ok,
        role,
      ).toBe(false);
  });

  it('is approved by an approver who did not propose it, even one who holds both roles, while its expiry has not passed', () => {
    const approve = (roles: string[], over: Record<string, unknown> = {}, actorId = HEAD) =>
      attempt(approvedStatisticMachine, 'Proposed', 'approve', ctx(roles, over, actorId));
    expect(approve(['approver'])).toEqual({ ok: true, to: 'Approved' });
    expect(approve(['investor_relations', 'approver'], {}, IR)).toEqual(
      refusal('whoever proposed a statistic does not approve it (SEC-5.6)'),
    );
    const expired = refusal(
      'a statistic is not approved once its expiry date has passed: withdraw it and propose it again with a later expiry',
    );
    // On its expiry day it may still be approved; the day after, it may not.
    expect(approve(['approver'], { today: '2030-06-30' }).ok).toBe(true);
    expect(approve(['approver'], { today: '2030-07-01' })).toEqual(expired);
    for (const over of [{ expiresAt: undefined }, { today: '1 July 2030' }])
      expect(approve(['approver'], over), JSON.stringify(over)).toEqual(expired);
    // Counted again at its as-of date when it is approved: a count that moved since the proposal
    // (a close booked late) refuses it, and a record not counted again never passes.
    const moved = refusal(
      'a statistic is approved only while the rule still gives its value at its as-of date: withdraw it and propose it again',
    );
    expect(approve(['approver'], { recounted: '12.0' }).ok).toBe(true);
    expect(approve(['approver'], { recounted: '13' })).toEqual(moved);
    for (const over of [{ recounted: undefined }, { value: undefined }, { recounted: 'twelve' }])
      expect(approve(['approver'], over), JSON.stringify(over)).toEqual(moved);
    for (const role of EVERY_ROLE.filter((r) => r !== 'approver'))
      expect(approve([role]).ok, role).toBe(false);
  });

  it('is withdrawn by an approver with a reason, Proposed or Approved, expired or not', () => {
    for (const from of ['Proposed', 'Approved'] as const) {
      const withdraw = (roles: string[], over: Record<string, unknown>, reason?: string) =>
        attempt(approvedStatisticMachine, from, 'withdraw', ctx(roles, over, HEAD, reason));
      expect(withdraw(['approver'], {}, REASON)).toEqual({ ok: true, to: 'Withdrawn' });
      expect(withdraw(['approver'], { today: '2031-01-01' }, REASON).ok).toBe(true);
      for (const reason of [undefined, '   '])
        expect(withdraw(['approver'], {}, reason), `${from} ${String(reason)}`).toEqual(
          refusal('a reason is required'),
        );
      for (const role of EVERY_ROLE.filter((r) => r !== 'approver'))
        expect(withdraw([role], {}, REASON).ok, `${from} ${role}`).toBe(false);
    }
    // The proposer may withdraw their own proposal when they hold the approver role too.
    expect(
      attempt(
        approvedStatisticMachine,
        'Proposed',
        'withdraw',
        ctx(['investor_relations', 'approver'], {}, IR, REASON),
      ),
    ).toEqual({ ok: true, to: 'Withdrawn' });
  });

  it('is never edited, nothing leaves Withdrawn and nothing is approved or proposed twice', () => {
    expect(forbiddenPairs(approvedStatisticMachine)).toEqual([
      { from: 'NotProposed', command: 'approve' },
      { from: 'NotProposed', command: 'withdraw' },
      { from: 'NotProposed', command: 'edit' },
      { from: 'Proposed', command: 'propose' },
      { from: 'Proposed', command: 'edit' },
      { from: 'Approved', command: 'propose' },
      { from: 'Approved', command: 'approve' },
      { from: 'Approved', command: 'edit' },
      { from: 'Withdrawn', command: 'propose' },
      { from: 'Withdrawn', command: 'approve' },
      { from: 'Withdrawn', command: 'withdraw' },
      { from: 'Withdrawn', command: 'edit' },
    ]);
    for (const { from, command } of forbiddenPairs(approvedStatisticMachine))
      expect(
        attempt(approvedStatisticMachine, from, command, ctx(EVERY_ROLE, {}, HEAD, REASON)),
      ).toEqual({
        ok: false,
        code: 'forbidden',
        message: `approved_statistic: ${command} is not allowed from ${from}`,
      });
  });
});

describe('the rule of expiry, written once for the API and the static preview', () => {
  it('has expired once its expiry date is before the day, and not on the day itself', () => {
    expect(statisticExpired('2030-06-30', '2025-06-30')).toBe(false);
    expect(statisticExpired('2030-06-30', '2030-06-30')).toBe(false);
    expect(statisticExpired('2030-06-30', '2030-07-01')).toBe(true);
  });

  it('reads the proposer, the dates and the clock day into the record the machine reads', () => {
    expect(RECORD).toEqual({
      proposedBy: IR,
      asOf: '2025-03-31',
      expiresAt: '2030-06-30',
      today: '2025-06-30',
      value: '12',
      recounted: '12',
    });
    // A proposal has no value yet: the record holds none.
    expect(
      statisticCommandRecord(
        { proposedBy: IR, asOf: '2025-03-31', expiresAt: '2030-06-30' },
        '2025-06-30',
      ),
    ).toEqual({ proposedBy: IR, asOf: '2025-03-31', expiresAt: '2030-06-30', today: '2025-06-30' });
  });
});
