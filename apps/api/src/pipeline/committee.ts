import { and, desc, eq, inArray, ne } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import type { Principal } from '@pb/adapters';
import { icDecisionOutcome, icVoteChoice } from '@pb/contracts';
import type { Committee, DealVotes, GivenTo, IcVoteBody, Person } from '@pb/contracts';
import { SYSTEM_USER_ID, schema } from '@pb/db';
import type { Tx } from '@pb/db';
import {
  NOT_AT_IC_REFUSAL,
  NO_COMMITTEE_REFUSAL,
  VOTE_LATE_REFUSAL,
  attempt,
  icRoundStart,
  isRoundDecided,
  latestReopen,
  mayVoteAs,
  quorumAbove,
  tallyOf,
  tallyWords,
  voteRoundMachine,
  voteRoundStart,
} from '@pb/workflows';
import type { CommitteeRule, VoteGiven, VoteTally } from '@pb/workflows';
import { grouped } from '../common/grouped.js';
import { ProblemError, workflowProblem } from '../common/problem.js';
import { systemStep } from '../common/system-step.js';
import type { Desk } from '../composition.js';
import type { AuditWriter } from '../db/db.service.js';
import { isShutOut } from '../work/records.js';
import { NOT_VISIBLE, instantOf, loadMovesOf, loadStageMoves } from './rows.js';
import { loadSentPapers } from './sent-papers.js';

/*
 * A committee that votes (docs/18 section 4.2, decision 0041 D33, migration 0108): who sits on it,
 * what each of them said of a deal, and what the votes come to. A team with nobody on its
 * committee has none, and one recorded decision is its rule, as before. The rules are the shared
 * ones of @pb/workflows (controls-committee.ts); this reads and writes the rows they judge.
 */

type IcTally = schema.IcTally;
const seat = schema.committee;
const vote = schema.icVote;
const decision = schema.icDecision;
const { opportunity } = schema;
const setter = alias(schema.appUser, 'setter');
const member = alias(schema.appUser, 'member');

/** The names of people by their id; everybody signed in may read them. */
export async function loadPeople(tx: Tx): Promise<Map<string, string>> {
  const rows = await tx
    .select({ id: schema.appUser.id, name: schema.appUser.displayName })
    .from(schema.appUser);
  return new Map(rows.map((r) => [r.id, r.name]));
}
const named = (names: ReadonlyMap<string, string>, id: string): Person => ({
  id,
  name: names.get(id) ?? NOT_VISIBLE,
});

/** The committee as it was last set; null when nobody ever set one. */
async function lastSet(
  tx: Tx,
): Promise<{ members: string[]; quorum: number; setBy: Person; setAt: string } | null> {
  const row = (
    await tx
      .select({
        members: seat.members,
        quorum: seat.quorum,
        setById: seat.setBy,
        setByName: setter.displayName,
        setAt: seat.createdAt,
      })
      .from(seat)
      .leftJoin(setter, eq(setter.id, seat.setBy))
      .orderBy(desc(seat.createdAt), desc(seat.id))
      .limit(1)
  )[0];
  return row === undefined
    ? null
    : {
        members: row.members,
        quorum: row.quorum,
        setBy: { id: row.setById, name: row.setByName ?? NOT_VISIBLE },
        setAt: row.setAt.toISOString(),
      };
}

/** Who sits on the committee, for the page: empty for a team without one. */
export async function loadCommittee(tx: Tx, share: string): Promise<Committee> {
  const last = await lastSet(tx);
  const names = await loadPeople(tx);
  return {
    members: (last?.members ?? []).map((id) => named(names, id)),
    quorum: last?.quorum ?? 0,
    setBy: last?.setBy ?? null,
    setAt: last?.setAt ?? null,
    quorumAbove: share,
  };
}

/**
 * Sets who votes from now on, as a row of its own: a decision keeps the rule it stood on. Nobody
 * at all means one recorded decision is the rule again. Every member is a person on record who is
 * still active and no second seat of another, who would then have two votes; the quorum is the one
 * given, or more than the share config names.
 */
export async function setCommittee(
  tx: Tx,
  audit: AuditWriter,
  body: { memberIds: readonly string[]; quorum?: number | undefined },
  actorId: string,
  share: string,
  desk: Pick<Desk, 'isSecondSeat'>,
): Promise<void> {
  const refuse = (path: string, message: string): ProblemError =>
    new ProblemError(400, 'validation', 'Invalid body', [{ path, message }]);
  const active = new Map(
    (
      await tx
        .select({ id: schema.appUser.id, externalId: schema.appUser.externalId })
        .from(schema.appUser)
        .where(and(eq(schema.appUser.isActive, true), ne(schema.appUser.id, SYSTEM_USER_ID)))
    ).map((r) => [r.id, r.externalId]),
  );
  const members = [...new Set(body.memberIds)];
  if (members.length !== body.memberIds.length)
    throw refuse('memberIds', 'A member may be named once');
  members.forEach((id, i) => {
    const seatOf = active.get(id);
    if (seatOf === undefined) throw refuse(`memberIds.${i}`, 'Not a person who works here now');
    if (desk.isSecondSeat(seatOf))
      throw refuse(`memberIds.${i}`, 'A second look is the same person: name the person once');
  });
  if (body.quorum !== undefined && body.quorum > members.length)
    throw refuse('quorum', 'The quorum is more than the members');
  const before = await lastSet(tx);
  const quorum = members.length === 0 ? 0 : (body.quorum ?? quorumAbove(members.length, share));
  const written = (
    await tx.insert(seat).values({ members, quorum, setBy: actorId }).returning()
  )[0];
  await audit({
    action: 'committee.set',
    entity: 'deal.committee',
    entityId: written?.id ?? null,
    details: {
      members: { before: before?.members ?? [], after: members },
      quorum: { before: before?.quorum ?? 0, after: quorum },
    },
  });
}

/** The votes of a deal at the committee: the rule in force, and what it makes of them. */
export interface VoteRound {
  rule: CommitteeRule;
  /** When the votes of this round began to count; null when the deal never came to the committee. */
  since: string | null;
  tally: VoteTally;
  isDecided: boolean;
  /** The members who cannot open the deal: they have left, or stand outside its wall. */
  shutOut: ReadonlySet<string>;
}

/** The round of votes each of these deals is in; none for a team without a committee. */
export async function loadVoteRounds(
  tx: Tx,
  opportunityIds: readonly string[],
): Promise<ReadonlyMap<string, VoteRound>> {
  const last = opportunityIds.length === 0 ? null : await lastSet(tx);
  if (last === null || last.members.length === 0) return new Map();
  const rule = { members: last.members, quorum: last.quorum };
  const ids = [...opportunityIds];
  const moves = await loadMovesOf(tx, ids);
  const decisions = grouped(
    await tx
      .select({
        dealId: decision.opportunityId,
        decision: decision.decision,
        at: instantOf(decision.createdAt),
      })
      .from(decision)
      .where(inArray(decision.opportunityId, ids)),
    ({ dealId }) => dealId,
    (made) => made,
  );
  const votes = grouped(
    await tx
      .select({
        dealId: vote.opportunityId,
        id: vote.id,
        memberId: vote.memberId,
        vote: vote.vote,
        at: instantOf(vote.createdAt),
      })
      .from(vote)
      .where(inArray(vote.opportunityId, ids)),
    ({ dealId }) => dealId,
    ({ dealId: _dealId, ...given }): VoteGiven => ({
      ...given,
      vote: icVoteChoice.parse(given.vote),
    }),
  );
  const shutOut = grouped(
    await tx
      .select({ dealId: opportunity.id, memberId: member.id })
      .from(opportunity)
      .innerJoin(member, inArray(member.id, rule.members))
      .where(
        and(inArray(opportunity.id, ids), isShutOut(member, 'deal.opportunity', opportunity.id)),
      ),
    ({ dealId }) => dealId,
    ({ memberId }) => memberId,
  );
  return new Map(
    ids.map((id) => {
      const made = decisions.get(id) ?? [];
      const since = voteRoundStart(icRoundStart(moves.get(id) ?? []), made);
      return [
        id,
        {
          rule,
          since,
          tally: tallyOf(rule, votes.get(id) ?? [], since),
          isDecided: isRoundDecided(made, since),
          shutOut: new Set(shutOut.get(id)),
        },
      ];
    }),
  );
}

export const loadVoteRound = async (tx: Tx, opportunityId: string): Promise<VoteRound | null> =>
  (await loadVoteRounds(tx, [opportunityId])).get(opportunityId) ?? null;

/** The members with no vote yet, each with whether they can give one at all. */
export const waitedFor = (
  { tally, shutOut }: VoteRound,
  names: ReadonlyMap<string, string>,
): GivenTo[] =>
  tally.waiting.map((id) => ({
    ...named(names, id),
    ...(shutOut.has(id) ? { gone: true } : {}),
  }));

/** What a decision keeps of the votes it stood on: the rule as it was, and the vote of each member. */
export const tallyKept = ({ rule, tally }: VoteRound): IcTally => ({
  members: [...rule.members],
  quorum: rule.quorum,
  votes: tally.votes.map(({ id, memberId, vote: said }) => ({ id, memberId, vote: said })),
});

/**
 * The paper the committee has before it: the one sent to it last since the deal was last reopened.
 * A deal that comes back is decided anew, and no vote stands on what was written the time before.
 * Null when none was sent.
 */
export async function paperInForce(tx: Tx, opportunityId: string): Promise<string | null> {
  const since = latestReopen(await loadStageMoves(tx, opportunityId));
  const papers = await loadSentPapers(tx, opportunityId);
  return (
    papers.find((paper) => paper.kind === 'committee' && (since === null || paper.at > since))
      ?.id ?? null
  );
}

/** Every vote on a deal, newest first, with what the present round comes to. */
export async function loadDealVotes(
  tx: Tx,
  deal: { id: string; stage: string },
  principal: Principal,
): Promise<DealVotes> {
  const round = await loadVoteRound(tx, deal.id);
  const rows = await tx
    .select({
      id: vote.id,
      memberId: vote.memberId,
      memberName: member.displayName,
      vote: vote.vote,
      comment: vote.comment,
      votedAt: vote.createdAt,
      paperId: vote.paperId,
    })
    .from(vote)
    .leftJoin(member, eq(member.id, vote.memberId))
    .where(eq(vote.opportunityId, deal.id))
    .orderBy(desc(vote.createdAt), desc(vote.id));
  const versions = new Map((await loadSentPapers(tx, deal.id)).map((p) => [p.id, p.version]));
  const inForce = new Set(round?.tally.votes.map((v) => v.id));
  const isOpen = round !== null && deal.stage === 'IC' && !round.isDecided;
  const names = isOpen ? await loadPeople(tx) : new Map<string, string>();
  return {
    mayVote: isOpen && round.rule.members.includes(principal.userId) && mayVoteAs(principal.roles),
    votes: rows.map((r) => ({
      id: r.id,
      member: { id: r.memberId, name: r.memberName ?? NOT_VISIBLE },
      vote: icVoteChoice.parse(r.vote),
      comment: r.comment,
      votedAt: r.votedAt.toISOString(),
      paperVersion: versions.get(r.paperId ?? '') ?? null,
      counts: inForce.has(r.id),
    })),
    tally: !isOpen
      ? null
      : {
          quorum: round.rule.quorum,
          members: round.rule.members.length,
          for: round.tally.for,
          against: round.tally.against,
          abstain: round.tally.abstain,
          aside: round.tally.aside,
          waiting: waitedFor(round, names),
          carries: round.tally.carries,
          says: tallyWords(round.rule, round.tally),
        },
  };
}

/**
 * One member's vote, in their own name and with a comment, while the deal is at the committee. A
 * later vote is a second row and takes the place of the first. One that comes once the decision is
 * recorded is late and refused: a deferral, or a later decision of the approver, opens it again.
 * The member need not be somebody who may change the deal, so it is locked as a system step, for
 * a decision on its way to be seen here and not passed by.
 */
export async function castVote(
  tx: Tx,
  audit: AuditWriter,
  opportunityId: string,
  body: IcVoteBody,
  principal: Principal,
): Promise<void> {
  const locked = (
    await systemStep(tx, principal, () =>
      tx
        .select({ stage: opportunity.stage })
        .from(opportunity)
        .where(eq(opportunity.id, opportunityId))
        .for('update'),
    )
  )[0];
  const round = await loadVoteRound(tx, opportunityId);
  if (round === null) throw new ProblemError(422, 'workflow-precondition', NO_COMMITTEE_REFUSAL);
  if (locked?.stage !== 'IC')
    throw new ProblemError(422, 'workflow-precondition', NOT_AT_IC_REFUSAL);
  if (round.isDecided) throw new ProblemError(409, 'workflow-transition', VOTE_LATE_REFUSAL);
  const result = attempt(voteRoundMachine, 'Voting', 'vote', {
    actorId: principal.userId,
    actorRoles: principal.roles,
    record: { isMember: round.rule.members.includes(principal.userId) },
  });
  if (!result.ok) throw workflowProblem(result);
  const earlier = round.tally.votes.find((v) => v.memberId === principal.userId) ?? null;
  const written = (
    await tx
      .insert(vote)
      .values({
        opportunityId,
        memberId: principal.userId,
        vote: body.vote,
        comment: body.comment,
        paperId: await paperInForce(tx, opportunityId),
      })
      .returning()
  )[0];
  await audit({
    action: 'ic_vote.cast',
    entity: 'deal.ic_vote',
    entityId: written?.id ?? null,
    details: {
      opportunityId,
      vote: { before: earlier?.vote ?? null, after: body.vote },
      replaces: earlier?.id ?? null,
    },
  });
}

/** Of a decision's kept votes, how many said what: for the list of decisions and the minute. */
export function votesCounted(tally: IcTally | null): {
  for: number;
  against: number;
  abstain: number;
  aside: number;
} | null {
  if (tally === null) return null;
  const count = (choice: string): number => tally.votes.filter((v) => v.vote === choice).length;
  return {
    for: count('for'),
    against: count('against'),
    abstain: count('abstain'),
    aside: count('aside'),
  };
}

/** A decision's outcome as the contract names it. */
export const outcomeOf = (value: string): 'approved' | 'declined' | 'deferred' =>
  icDecisionOutcome.parse(value);
