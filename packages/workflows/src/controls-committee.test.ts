import { describe, expect, it } from 'vitest';
import {
  decisionRefusal,
  isRoundDecided,
  quorumAbove,
  tallyOf,
  tallyWords,
  voteRoundStart,
  votesInForce,
} from './controls-committee.js';
import type { VoteChoice, VoteGiven } from './controls-committee.js';

const MEMBERS = ['ana', 'ben', 'cho', 'dee', 'eli'];
let made = 0;
const vote = (memberId: string, choice: VoteChoice, at = '10:00'): VoteGiven => {
  made += 1;
  return { id: `v${String(made).padStart(3, '0')}`, memberId, vote: choice, at };
};
const rule = { members: MEMBERS, quorum: 3 };

describe('the quorum nobody set', () => {
  it('is the fewest members that are more than the share', () => {
    expect([0, 1, 2, 3, 4, 5, 6].map((n) => quorumAbove(n, '0.5'))).toEqual([0, 1, 2, 2, 3, 3, 4]);
  });
  it('is never more than there are members', () => {
    expect(quorumAbove(3, '1')).toBe(3);
  });
});

describe('the votes in force', () => {
  it('are the last of each member, and the earlier ones count for nothing', () => {
    const first = vote('ana', 'against', '10:00');
    const second = vote('ana', 'for', '10:05');
    expect(votesInForce(MEMBERS, [second, first], null)).toEqual([second]);
  });

  it('leave out somebody who is not a member, and what was said before the round', () => {
    const before = vote('ben', 'for', '09:00');
    const guest = vote('guest', 'for', '10:00');
    const now = vote('cho', 'for', '10:00');
    expect(votesInForce(MEMBERS, [before, guest, now], '09:00')).toEqual([now]);
  });

  it('settle two of the same instant by their id, so every reader counts the same one', () => {
    const [a, b] = [vote('ana', 'for'), vote('ana', 'against')];
    expect(votesInForce(MEMBERS, [b, a], null)).toEqual([b]);
  });
});

describe('what the votes come to', () => {
  const tally = (...votes: VoteGiven[]) => tallyOf(rule, votes, null);

  it('is nothing before the quorum, whichever way they went', () => {
    const t = tally(vote('ana', 'for'), vote('ben', 'for'));
    expect(t).toMatchObject({ for: 2, carries: null, waiting: ['cho', 'dee', 'eli'] });
    expect(tallyWords(rule, t)).toBe('2 of 5 members voted and 3 are needed.');
    expect(decisionRefusal(rule, t, 'approved')).toBe('2 of 5 members voted and 3 are needed.');
  });

  it('approves with more for than against, and declines the other way round', () => {
    const yes = tally(vote('ana', 'for'), vote('ben', 'for'), vote('cho', 'against'));
    expect(yes.carries).toBe('approved');
    expect(decisionRefusal(rule, yes, 'approved')).toBeNull();
    expect(decisionRefusal(rule, yes, 'declined')).toBe(
      '2 for and 1 against: the votes approve it.',
    );
    const no = tally(vote('ana', 'against'), vote('ben', 'abstain'), vote('cho', 'abstain'));
    expect(no.carries).toBe('declined');
    expect(decisionRefusal(rule, no, 'declined')).toBeNull();
    expect(decisionRefusal(rule, no, 'approved')).toBe(
      '1 against and 0 for: the votes decline it.',
    );
  });

  it('decides nothing on a tie, and it can always be deferred', () => {
    const t = tally(vote('ana', 'for'), vote('ben', 'against'), vote('cho', 'abstain'));
    expect(t.carries).toBeNull();
    for (const decision of ['approved', 'declined'])
      expect(decisionRefusal(rule, t, decision)).toBe(
        '1 for and 1 against decides nothing. A member can vote again, or the decision is deferred.',
      );
    expect(decisionRefusal(rule, t, 'deferred')).toBeNull();
  });

  it('counts an abstention for being there, and a member who steps aside not at all', () => {
    expect(tally(vote('ana', 'for'), vote('ben', 'abstain'), vote('cho', 'abstain')).carries).toBe(
      'approved',
    );
    const aside = tally(vote('ana', 'for'), vote('ben', 'for'), vote('cho', 'aside'));
    expect(aside).toMatchObject({ aside: 1, carries: null });
  });

  it('says when the quorum cannot be reached any more', () => {
    const t = tally(vote('ana', 'aside'), vote('ben', 'aside'), vote('cho', 'aside'));
    expect(tallyWords(rule, t)).toBe(
      '3 of 5 members stepped aside, so the 3 needed cannot be reached. Defer it, or set the committee anew.',
    );
  });

  it('follows a vote that was changed', () => {
    const votes = [vote('ana', 'for'), vote('ben', 'for'), vote('cho', 'against')];
    expect(tallyOf(rule, votes, null).carries).toBe('approved');
    const changed = [...votes, vote('ben', 'against', '11:00')];
    expect(tallyOf(rule, changed, null).carries).toBe('declined');
  });

  it('counts a member named twice once', () => {
    const twice = { members: ['ana', 'ana', 'ben'], quorum: 2 };
    expect(tallyOf(twice, [vote('ana', 'for')], null)).toMatchObject({
      for: 1,
      waiting: ['ben'],
      carries: null,
    });
  });
});

describe('a round of votes', () => {
  const decisions = [
    { decision: 'deferred', at: '11:00' },
    { decision: 'approved', at: '09:00' },
  ];
  it('begins when the deal comes to the committee, and again with a deferral', () => {
    expect(voteRoundStart('10:00', [])).toBe('10:00');
    expect(voteRoundStart('10:00', decisions)).toBe('11:00');
    expect(voteRoundStart('12:00', decisions)).toBe('12:00');
    expect(voteRoundStart(null, [])).toBeNull();
  });
  it('is decided by an approval or a refusal recorded in it, never by a deferral', () => {
    expect(isRoundDecided(decisions, '10:00')).toBe(false);
    expect(isRoundDecided(decisions, null)).toBe(true);
    expect(isRoundDecided([{ decision: 'declined', at: '12:00' }], '11:00')).toBe(true);
  });
});
