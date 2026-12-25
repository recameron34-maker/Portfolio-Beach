import { all, flag, notSameAs, requireReason } from './machine.js';
import type { Check, Machine } from './machine.js';

/*
 * What a deal has beside its stage (docs/18 sections 4.1 to 4.5, decision 0041 D33).
 */

// ---- 4.1 Is there a conflict? -----------------------------------------------------------------
export type ConflictState =
  'Unchecked' | 'Clear' | 'ClearedWithConditions' | 'NotCleared' | 'Settled';
export type ConflictCommand = 'clear' | 'clearWithConditions' | 'refuse';

const notLead = notSameAs('leadId', 'somebody other than the deal lead looks for a conflict');

/**
 * What was said of a conflict last. Each look is a row of its own and the newest is in force; the
 * way to the committee needs Clear or ClearedWithConditions (section 4). A deal that is closed or
 * passed is not looked at again.
 */
export const conflictCheckMachine: Machine<ConflictState, ConflictCommand> = {
  name: 'conflict_check',
  states: ['Unchecked', 'Clear', 'ClearedWithConditions', 'NotCleared', 'Settled'],
  commands: ['clear', 'clearWithConditions', 'refuse'],
  initial: 'Unchecked',
  terminal: ['Settled'],
  transitions: (['Unchecked', 'Clear', 'ClearedWithConditions', 'NotCleared'] as const).flatMap(
    (from) => [
      { from, to: 'Clear', command: 'clear', roles: ['approver'], precondition: notLead } as const,
      {
        from,
        to: 'ClearedWithConditions',
        command: 'clearWithConditions',
        roles: ['approver'],
        precondition: all(notLead, requireReason),
      } as const,
      {
        from,
        to: 'NotCleared',
        command: 'refuse',
        roles: ['approver'],
        precondition: all(notLead, requireReason),
      } as const,
    ],
  ),
};

// ---- 4.2 The votes of the committee -----------------------------------------------------------
export type VoteRoundState = 'Voting' | 'Decided';
export type VoteRoundCommand = 'vote' | 'decide' | 'defer';

/** The refusal is where the votes stand, in words (tallyWords). */
const votesCarry: Check = (ctx) =>
  ctx.record.votesCarry === true
    ? null
    : typeof ctx.record.votesSay === 'string'
      ? ctx.record.votesSay
      : 'the votes do not carry this decision';

/**
 * A round of votes on a deal at the committee, for a team that has one. An approver records what
 * the votes carry; a deferral begins the next round, in which every member votes anew.
 */
export const voteRoundMachine: Machine<VoteRoundState, VoteRoundCommand> = {
  name: 'ic_vote',
  states: ['Voting', 'Decided'],
  commands: ['vote', 'decide', 'defer'],
  initial: 'Voting',
  terminal: [],
  transitions: [
    {
      from: 'Voting',
      to: 'Voting',
      command: 'vote',
      roles: ['deal_team', 'operations', 'approver', 'investor_relations'],
      precondition: flag('isMember', true, 'only a member of the committee votes'),
      note: 'Each vote is a row of its own; a later one of the same member takes its place.',
    },
    {
      from: 'Voting',
      to: 'Decided',
      command: 'decide',
      roles: ['approver'],
      precondition: votesCarry,
    },
    { from: 'Voting', to: 'Voting', command: 'defer', roles: ['approver'] },
    {
      from: 'Decided',
      to: 'Decided',
      command: 'decide',
      roles: ['approver'],
      precondition: votesCarry,
      note: 'Puts right the date, the amount or the conditions of a decision, on the same votes.',
    },
    { from: 'Decided', to: 'Voting', command: 'defer', roles: ['approver'] },
  ],
};

/** Whether somebody has a role that votes: a member of the committee without one only reads. */
export const mayVoteAs = (roles: readonly string[]): boolean =>
  voteRoundMachine.transitions.some(
    (t) => t.command === 'vote' && t.roles.some((role) => roles.includes(role)),
  );

// ---- 4.3 How a deal is shared between our vehicles --------------------------------------------
export type SplitState = 'New' | 'Sent' | 'Approved' | 'Returned' | 'Withdrawn';
export type SplitCommand = 'use' | 'send' | 'approve' | 'return' | 'withdraw';

const PREPARES = ['deal_team', 'operations'] as const;
const notPreparer = notSameAs('preparedBy', 'somebody other than the person who sent it answers');

/** One version of a split. Approved writes the allocation lines of the deal; nothing before it does. */
export const splitMachine: Machine<SplitState, SplitCommand> = {
  name: 'split',
  states: ['New', 'Sent', 'Approved', 'Returned', 'Withdrawn'],
  commands: ['use', 'send', 'approve', 'return', 'withdraw'],
  initial: 'New',
  terminal: ['Approved', 'Returned', 'Withdrawn'],
  transitions: [
    {
      from: 'New',
      to: 'Approved',
      command: 'use',
      roles: [...PREPARES],
      precondition: flag(
        'followsPolicy',
        true,
        'a split that is not the one the policy gives goes to an approver, with a reason',
      ),
    },
    { from: 'New', to: 'Sent', command: 'send', roles: [...PREPARES], precondition: requireReason },
    {
      from: 'Sent',
      to: 'Approved',
      command: 'approve',
      roles: ['approver'],
      precondition: notPreparer,
    },
    {
      from: 'Sent',
      to: 'Returned',
      command: 'return',
      roles: ['approver'],
      precondition: all(notPreparer, requireReason),
    },
    {
      from: 'Sent',
      to: 'Withdrawn',
      command: 'withdraw',
      roles: [...PREPARES],
      precondition: flag('isOwn', true, 'the person who sent it is the one who withdraws it'),
    },
  ],
};

// ---- 4.4 That a background check was made -----------------------------------------------------
export type BackgroundCheckState = 'New' | 'Open' | 'Recorded' | 'Cancelled';
export type BackgroundCheckCommand = 'request' | 'record' | 'cancel';

const CHECKS = ['deal_team', 'approver'] as const;

/** Its task on the deal is done with it, waived when it is cancelled, and stays open when the outcome is "not accepted". */
export const backgroundCheckMachine: Machine<BackgroundCheckState, BackgroundCheckCommand> = {
  name: 'background_check',
  states: ['New', 'Open', 'Recorded', 'Cancelled'],
  commands: ['request', 'record', 'cancel'],
  initial: 'New',
  terminal: ['Recorded', 'Cancelled'],
  transitions: [
    { from: 'New', to: 'Open', command: 'request', roles: [...CHECKS] },
    {
      from: 'Open',
      to: 'Recorded',
      command: 'record',
      roles: [...CHECKS],
      precondition: notSameAs(
        'requestedBy',
        'the outcome is recorded by somebody other than the person who asked for the check',
      ),
    },
    { from: 'Open', to: 'Cancelled', command: 'cancel', roles: [...CHECKS] },
  ],
};

// ---- 4.5 A deal brought in with its answer ----------------------------------------------------
export type DealAnswerState = 'Open' | 'Taken' | 'Passed';
export type DealAnswerCommand = 'take' | 'pass';

/** Whoever takes a row of a file in (docs/18 section 2). */
const TAKES_IN = ['operations', 'deal_team', 'approver'] as const;
const isNew = flag(
  'isNew',
  true,
  'a deal the pipeline holds is answered in the pipeline, step by step',
);

/** The answer of a deal that was over before it was on record: said once, and put right by a later row. */
export const dealAnswerMachine: Machine<DealAnswerState, DealAnswerCommand> = {
  name: 'deal_answer',
  states: ['Open', 'Taken', 'Passed'],
  commands: ['take', 'pass'],
  initial: 'Open',
  terminal: [],
  transitions: [
    { from: 'Open', to: 'Taken', command: 'take', roles: [...TAKES_IN], precondition: isNew },
    { from: 'Open', to: 'Passed', command: 'pass', roles: [...TAKES_IN], precondition: isNew },
    {
      from: 'Taken',
      to: 'Passed',
      command: 'pass',
      roles: [...TAKES_IN],
      note: 'Puts right what a file said of a finished deal. The deal moves to Passed with it.',
    },
    {
      from: 'Passed',
      to: 'Taken',
      command: 'take',
      roles: [...TAKES_IN],
      note: 'Puts right what a file said of a finished deal. The deal moves to Closed with it.',
    },
  ],
};
