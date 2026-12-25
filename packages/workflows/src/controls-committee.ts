import { D } from '@pb/calc';

/*
 * The votes of a committee (docs/18 section 4.2, decision 0041 D33): which of them count, what
 * they come to, and what an approver may record on them. Pure functions, which the API, the page
 * and the minute read alike.
 */

export type VoteChoice = 'for' | 'against' | 'abstain' | 'aside';

export interface VoteGiven {
  id: string;
  memberId: string;
  vote: VoteChoice;
  /** The instant it was given, as text that sorts. */
  at: string;
}

export interface CommitteeRule {
  members: readonly string[];
  /** How many members must be present: a member who steps aside is not. */
  quorum: number;
}

export interface VoteTally {
  /** The one in force of each member who voted, in the order of the members. */
  votes: VoteGiven[];
  for: number;
  against: number;
  abstain: number;
  aside: number;
  /** Members with no vote yet. */
  waiting: string[];
  /** What the votes carry; null when they decide nothing yet. */
  carries: 'approved' | 'declined' | null;
}

/** The quorum of a committee when nobody says another: the fewest members that are more than this share. */
export function quorumAbove(members: number, share: string): number {
  if (members === 0) return 0;
  return Math.min(members, D(String(members)).times(D(share)).floor().toNumber() + 1);
}

/**
 * The votes in force: the last one each member gave since the round began. A vote of somebody who
 * is not a member, and one from before the round, counts for nothing. A round begins when the deal
 * comes to the committee, and again when a decision is deferred.
 */
export function votesInForce(
  members: readonly string[],
  votes: readonly VoteGiven[],
  since: string | null,
): VoteGiven[] {
  const last = new Map<string, VoteGiven>();
  for (const vote of votes) {
    if (since !== null && vote.at <= since) continue;
    const held = last.get(vote.memberId);
    if (held === undefined || vote.at > held.at || (vote.at === held.at && vote.id > held.id))
      last.set(vote.memberId, vote);
  }
  return [...new Set(members)].flatMap((id) => {
    const vote = last.get(id);
    return vote === undefined ? [] : [vote];
  });
}

/**
 * What the votes come to. They decide once the quorum is there and more members are for than
 * against, or more against than for: an abstention counts for being there and for neither side,
 * and a tie decides nothing.
 */
export function tallyOf(
  rule: CommitteeRule,
  votes: readonly VoteGiven[],
  since: string | null,
): VoteTally {
  const inForce = votesInForce(rule.members, votes, since);
  const count = (choice: VoteChoice): number => inForce.filter((v) => v.vote === choice).length;
  const [yes, no, abstain, aside] = [
    count('for'),
    count('against'),
    count('abstain'),
    count('aside'),
  ];
  const voted = new Set(inForce.map((v) => v.memberId));
  const isQuorate = yes + no + abstain >= rule.quorum;
  return {
    votes: inForce,
    for: yes,
    against: no,
    abstain,
    aside,
    waiting: [...new Set(rule.members)].filter((id) => !voted.has(id)),
    carries: !isQuorate || yes === no ? null : yes > no ? 'approved' : 'declined',
  };
}

/** Where the votes stand, in words: for the page, and for the refusal of a decision they do not carry. */
export function tallyWords(rule: CommitteeRule, tally: VoteTally): string {
  const present = tally.for + tally.against + tally.abstain;
  const members = new Set(rule.members).size;
  if (tally.carries === 'approved')
    return `${tally.for} for and ${tally.against} against: the votes approve it.`;
  if (tally.carries === 'declined')
    return `${tally.against} against and ${tally.for} for: the votes decline it.`;
  if (members - tally.aside < rule.quorum)
    return `${tally.aside} of ${members} members stepped aside, so the ${rule.quorum} needed cannot be reached. Defer it, or set the committee anew.`;
  if (present < rule.quorum)
    return `${present} of ${members} members voted and ${rule.quorum} are needed.`;
  return `${tally.for} for and ${tally.against} against decides nothing. A member can vote again, or the decision is deferred.`;
}

/** Why the votes do not carry the decision an approver would record; null when they do. A deferral needs none. */
export function decisionRefusal(
  rule: CommitteeRule,
  tally: VoteTally,
  decision: string,
): string | null {
  if (decision === 'deferred' || tally.carries === decision) return null;
  return tallyWords(rule, tally);
}

/**
 * When the votes of a round began to count: when the deal came to the committee, or the last
 * deferral since, whichever is later.
 */
export function voteRoundStart(
  icRoundStart: string | null,
  decisions: readonly { decision: string; at: string }[],
): string | null {
  return decisions
    .filter((d) => d.decision === 'deferred')
    .map((d) => d.at)
    .reduce((max, at) => (max === null || at > max ? at : max), icRoundStart);
}

/** Whether the round has its decision: an approval or a refusal recorded since it began. */
export function isRoundDecided(
  decisions: readonly { decision: string; at: string }[],
  since: string | null,
): boolean {
  return decisions.some((d) => d.decision !== 'deferred' && (since === null || d.at > since));
}
