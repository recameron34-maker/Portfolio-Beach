import { describe, expect, it } from 'vitest';
import { attempt } from './machine.js';
import {
  backgroundCheckMachine,
  conflictCheckMachine,
  splitMachine,
  voteRoundMachine,
} from './machines-deal.js';
import { dealStageMachine } from './machines.js';

const [ANA, BEN] = ['ana', 'ben'];
const ask = (roles: string[], record: Record<string, unknown>, reason?: string, actorId = ANA) => ({
  actorId,
  actorRoles: roles,
  record,
  ...(reason === undefined ? {} : { reason }),
});

describe('the way to the committee (docs/18 section 4)', () => {
  const advance = (record: Record<string, unknown>, roles = ['deal_team'], reason?: string) =>
    attempt(dealStageMachine, 'Diligence', 'advance', ask(roles, record, reason));
  const ready = { requiredTasksDone: true, conflictCleared: true };

  it('needs the tasks and somebody else to have looked for a conflict', () => {
    expect(advance(ready)).toEqual({ ok: true, to: 'IC' });
    expect(advance({ ...ready, conflictCleared: false })).toMatchObject({
      ok: false,
      code: 'precondition',
    });
  });

  it('lets an approver go past an open task with a reason, and never past the conflict', () => {
    const roles = ['approver'];
    expect(advance({ ...ready, requiredTasksDone: false }, roles, 'the paper came late').ok).toBe(
      true,
    );
    expect(
      advance({ requiredTasksDone: false, conflictCleared: false }, roles, 'we are in a hurry'),
    ).toMatchObject({ ok: false, code: 'precondition' });
  });

  it('asks for the look at each step from there to the close, after what the step asks of its own', () => {
    const steps = [
      ['IC', 'approver', { icDecisionRecorded: true }, /IC decision/],
      ['Approved', 'operations', { closingRecordReady: true }, /close date/],
      [
        'Closing',
        'operations',
        { closingChecklistComplete: true, allocationTiedOut: true },
        /checklist/,
      ],
    ] as const;
    for (const [from, role, own, itsOwn] of steps) {
      const step = (record: Record<string, unknown>) =>
        attempt(dealStageMachine, from, 'advance', ask([role], record, 'it cannot wait'));
      expect(step({ ...own, conflictCleared: true }).ok, from).toBe(true);
      expect(step({ ...own, conflictCleared: false }), from).toMatchObject({
        ok: false,
        code: 'precondition',
        message: expect.stringMatching(/somebody other than the deal lead/) as string,
      });
      expect(step({ conflictCleared: false }), from).toMatchObject({
        message: expect.stringMatching(itsOwn) as string,
      });
    }
  });
});

describe('a look for a conflict (docs/18 section 4.1)', () => {
  it('is not taken by the deal lead, whatever they say', () => {
    for (const command of ['clear', 'clearWithConditions', 'refuse'] as const)
      expect(
        attempt(
          conflictCheckMachine,
          'Unchecked',
          command,
          ask(['approver'], { leadId: ANA }, 'x'),
        ),
      ).toMatchObject({ ok: false, code: 'precondition' });
  });
  it('stands for a deal nobody leads, and says its conditions or its reason', () => {
    const free = { leadId: null };
    expect(attempt(conflictCheckMachine, 'Unchecked', 'clear', ask(['approver'], free)).ok).toBe(
      true,
    );
    for (const command of ['clearWithConditions', 'refuse'] as const)
      expect(
        attempt(conflictCheckMachine, 'Clear', command, ask(['approver'], free)),
      ).toMatchObject({ ok: false, code: 'precondition' });
  });
  it('is over with the deal', () => {
    expect(
      attempt(conflictCheckMachine, 'Settled', 'clear', ask(['approver'], { leadId: BEN })),
    ).toMatchObject({ ok: false, code: 'forbidden' });
  });
});

describe('a round of votes (docs/18 section 4.2)', () => {
  it('takes no vote once it is decided, and no vote of somebody else', () => {
    const member = ask(['deal_team'], { isMember: true });
    expect(attempt(voteRoundMachine, 'Voting', 'vote', member)).toEqual({ ok: true, to: 'Voting' });
    expect(attempt(voteRoundMachine, 'Decided', 'vote', member)).toMatchObject({
      code: 'forbidden',
    });
    expect(
      attempt(voteRoundMachine, 'Voting', 'vote', ask(['deal_team'], { isMember: false })),
    ).toMatchObject({ code: 'precondition' });
  });
  it('is decided by what the votes carry, and the refusal says where they stand', () => {
    const refused = attempt(
      voteRoundMachine,
      'Voting',
      'decide',
      ask(['approver'], { votesCarry: false, votesSay: '2 of 5 members voted and 3 are needed.' }),
    );
    expect(refused).toMatchObject({
      ok: false,
      message: 'ic_vote: 2 of 5 members voted and 3 are needed.',
    });
    expect(attempt(voteRoundMachine, 'Decided', 'defer', ask(['approver'], {}))).toEqual({
      ok: true,
      to: 'Voting',
    });
  });
});

describe('a split (docs/18 section 4.3)', () => {
  it('that is the policy is used by who prepares it; another one goes to somebody else', () => {
    const desk = ['deal_team'];
    expect(attempt(splitMachine, 'New', 'use', ask(desk, { followsPolicy: true })).ok).toBe(true);
    expect(attempt(splitMachine, 'New', 'use', ask(desk, { followsPolicy: false }))).toMatchObject({
      code: 'precondition',
    });
    expect(attempt(splitMachine, 'New', 'send', ask(desk, {}))).toMatchObject({
      code: 'precondition',
    });
    expect(
      attempt(splitMachine, 'Sent', 'approve', ask(['approver'], { preparedBy: ANA })),
    ).toMatchObject({ code: 'precondition' });
    expect(
      attempt(splitMachine, 'Sent', 'return', ask(['approver'], { preparedBy: BEN })),
    ).toMatchObject({ code: 'precondition' });
  });
});

describe('a background check (docs/18 section 4.4)', () => {
  it('is recorded by somebody other than who asked for it', () => {
    const record = (requestedBy: string) =>
      attempt(backgroundCheckMachine, 'Open', 'record', ask(['approver'], { requestedBy }));
    expect(record(BEN).ok).toBe(true);
    expect(record(ANA)).toMatchObject({ code: 'precondition' });
  });
});
