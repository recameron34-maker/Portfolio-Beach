import definitions from '../../../../../config/definitions.json';
import { D } from '@pb/calc';
import {
  comingBackList,
  committee,
  fundComingBack,
  investmentPage,
  sponsorDetail,
} from '@pb/contracts';
import type {
  Committee,
  EarlierFunds,
  FundComingBack,
  FundLastDecision,
  IcDecision,
  InvestmentSummary,
  OpportunityRow,
  Person,
  SponsorDetail,
} from '@pb/contracts';
import {
  FUND_COMMITMENT_DEAL_TYPE,
  answerGiven,
  dealDue,
  fundsBefore,
  decisionsNewestFirst,
  icGateDecision,
  icRoundStart,
  isRoundDecided,
  tallyOf,
  voteRoundStart,
} from '@pb/workflows';
import type { CommitteeRule, DealAnswer, RoundDecision, StageMove, VoteTally } from '@pb/workflows';
import { BOOK_CURRENCY } from '../../lib/currency-words.js';
import { dayOf } from '../../lib/day.js';
import { problem } from '../problems.js';
import { ensureOpportunities, eventKey } from '../state.js';
import type { SimOpportunity } from '../state.js';
import { canOpenDeal } from './common.js';
import type { SimContext } from './common.js';

/**
 * A deal as every simulated route of it reads it: whether the credential may see it, the order of
 * what happened to it, what it is due, what it was answered, the funds before it and where the
 * votes of a committee stand. The rules are the ones the API follows (@pb/workflows); this only
 * lays the session's records and the reader's own recordings before them.
 */

const NOT_FOUND = 'Opportunity not found';

export const byText = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

export const validation = (instance: string, path: string, message: string): Response =>
  problem(400, 'validation', 'Invalid body', {
    instance,
    simulated: true,
    errors: [{ path, message }],
  });

export const precondition = (instance: string, detail: string): Response =>
  problem(422, 'workflow-precondition', detail, { instance, simulated: true });

/** A money value from a body must fit the record's two decimals; more is a validation problem. */
export const tooManyDecimals = (value: string | undefined): boolean =>
  value !== undefined && D(value).decimalPlaces() > 2;

/** Whether the credential may see the deal: created this session (no wall), or its own recorded detail answered 200. */
export function opportunityVisibleTo(
  ctx: SimContext,
  credential: string,
  sim: SimOpportunity,
): boolean {
  return canOpenDeal(ctx, credential, sim.row.id);
}

/** The deal for a command, or the 404 answer when the credential cannot see it. */
export function opportunityFor(
  ctx: SimContext,
  credential: string,
  id: string,
  instance: string,
): SimOpportunity | Response {
  const sim = ensureOpportunities(ctx.state, ctx.recordings).get(id);
  if (sim === undefined || !opportunityVisibleTo(ctx, credential, sim))
    return problem(404, 'not-found', NOT_FOUND, { instance, simulated: true });
  return sim;
}

/** The stage history with the session's order key of each row, as the gate rules read it. */
export const stageMoves = (sim: SimOpportunity): StageMove[] =>
  sim.stageHistory.map((h, i) => ({
    fromStage: h.fromStage,
    toStage: h.toStage,
    at: sim.order.history[i] ?? eventKey(0),
  }));

/** The decisions of a deal with what puts them in order: the session's key of each, and whether members voted. */
const roundDecisions = (sim: SimOpportunity): (RoundDecision & IcDecision)[] =>
  sim.decisions.map((decision) => ({
    ...decision,
    recordedAt: sim.order.decisions.get(decision.id) ?? eventKey(0),
    onVotes: sim.said.decided.has(decision.id),
  }));

/** The decisions of a deal as the API lists them: the one the gate reads first. */
export const decisionsInOrder = (sim: SimOpportunity): IcDecision[] =>
  decisionsNewestFirst(roundDecisions(sim), stageMoves(sim)).map(
    ({ recordedAt: _recordedAt, onVotes: _onVotes, ...decision }) => decision,
  );

/** What the committee said in the round the deal is in, as the gate from IC reads it; null before that. */
export const decisionInForce = (
  sim: SimOpportunity,
): (RoundDecision & Pick<IcDecision, 'amount'>) | null =>
  icGateDecision(roundDecisions(sim), stageMoves(sim));

/**
 * What the deal is due first, with the days ahead of config. The dates of a recorded deal were
 * counted from the day of the recorded book, so that day is today for them; one made in this
 * session is due by the reader's own clock.
 */
export const dueOf = (
  ctx: SimContext,
  row: OpportunityRow,
  origin: SimOpportunity['origin'],
  /** The day its closing says, for a deal that has one. */
  closeDate: string | null,
): OpportunityRow['due'] =>
  dealDue(
    { ...row, closeDate },
    origin === 'created' ? dayOf(ctx.env.now()) : ctx.recordings.asOf,
    definitions.pipeline.reminders.dueSoonDays,
  );

export const isFundDeal = ({ dealType }: { dealType: string }): boolean =>
  dealType === FUND_COMMITMENT_DEAL_TYPE;

export interface SimAnswer {
  sim: SimOpportunity;
  answer: DealAnswer;
  answeredOn: string | null;
  /** Who recorded the approval of a deal taken, or passed one; null for one brought in with its answer. */
  answeredBy: Person | null;
  /** The committee's last decision on it. */
  last: IcDecision | null;
}

/** Every deal the credential may see with what it was answered, newest received first. */
export const answersOf = (ctx: SimContext, credential: string): SimAnswer[] =>
  [...ensureOpportunities(ctx.state, ctx.recordings).values()]
    .filter((sim) => opportunityVisibleTo(ctx, credential, sim))
    .sort(({ row: a }, { row: b }) => byText(b.receivedDate, a.receivedDate) || byText(b.id, a.id))
    .map((sim) => {
      const last = sim.decisions[0] ?? null;
      const approval = last?.decision === 'approved' ? last : null;
      const { stage, outcome, decidedOn, stageEnteredOn, receivedDate } = sim.row;
      const given = answerGiven({
        stage,
        outcome,
        decidedOn,
        stageEnteredOn: stageEnteredOn ?? receivedDate,
        approvedOn: approval?.decisionDate ?? null,
      });
      const by = {
        open: null,
        taken: approval?.recordedBy,
        passed: sim.stageHistory.findLast(({ command }) => command === 'pass')?.changedBy,
      };
      return {
        sim,
        last,
        ...given,
        answeredBy: outcome === null ? (by[given.answer] ?? null) : null,
      };
    });

/* ---- What the reader's own recordings say of the sponsor and of what is held ---- */

export const sponsorOf = (
  ctx: SimContext,
  credential: string,
  id: string,
): SponsorDetail | undefined =>
  ctx.recordings.read(credential, `/api/v1/sponsors/${encodeURIComponent(id)}`, sponsorDetail);

export const positionsOf = (ctx: SimContext, credential: string): readonly InvestmentSummary[] =>
  ctx.recordings.read(credential, '/api/v1/investments?limit=200', investmentPage)?.items ?? [];

/** How the last deal into each fund was answered, of those that are no longer open. */
export function lastDecisions(answers: readonly SimAnswer[]): Map<string, FundLastDecision> {
  const out = new Map<string, FundLastDecision>();
  const decided = answers
    .filter(({ sim, answer }) => answer !== 'open' && isFundDeal(sim.row))
    .sort((a, b) => byText(b.answeredOn ?? '', a.answeredOn ?? ''));
  for (const { sim, answer, answeredOn, answeredBy, last } of decided) {
    const fundId = sim.row.sponsorFund?.id;
    if (fundId === undefined || out.has(fundId)) continue;
    out.set(fundId, {
      opportunityId: sim.row.id,
      dealName: sim.row.name,
      answer,
      decidedOn: answeredOn,
      recordedBy: answeredBy,
      conditions: last?.conditions ?? [],
      passReasonCode: sim.row.passReasonCode,
    });
  }
  return out;
}

const NOTHING_SAID_OF_FUND: FundComingBack = {
  nextRaiseOn: null,
  investedShare: null,
  investedAsOf: null,
  decidedBy: null,
  wantedToSee: null,
};

/** The list of funds that come back, as the build records it for each person. */
export const COMING_BACK_PATH = '/api/v1/deals/coming-back';

/** What the reader's own recording says of a fund: when its manager raises the next one. */
export function saidOfFunds(
  ctx: SimContext,
  credential: string,
): (fundId: string) => FundComingBack {
  const recorded = ctx.recordings.read(credential, COMING_BACK_PATH, comingBackList)?.items ?? [];
  const said = new Map(recorded.map((row) => [row.fund.id, fundComingBack.parse(row)]));
  return (fundId) => said.get(fundId) ?? NOTHING_SAID_OF_FUND;
}

/** The record of the earlier funds beside a deal into a fund; null for a deal into a company. */
export function earlierFundsOf(
  ctx: SimContext,
  credential: string,
  { row, said }: SimOpportunity,
  answers: readonly SimAnswer[],
): EarlierFunds | null {
  if (!isFundDeal(row)) return null;
  const sponsor = sponsorOf(ctx, credential, row.sponsor.id);
  const { previousId, previousBy, funds } = fundsBefore(
    row.sponsorFund?.id ?? null,
    said.given?.previousFundId ?? null,
    sponsor?.funds ?? [],
  );
  const last = lastDecisions(answers);
  const saidOf = saidOfFunds(ctx, credential);
  return {
    previousBy,
    funds: funds.map((fund) => ({
      ...saidOf(fund.id),
      id: fund.id,
      name: fund.name,
      vintage: fund.vintage,
      strategy: fund.strategy,
      size: fund.sizeFinal ?? fund.sizeTarget,
      currency: fund.currency,
      isPrevious: fund.id === previousId,
      lastDecision: last.get(fund.id) ?? null,
      // The made-up book commits in its own currency alone.
      commitments: (sponsor?.commitments ?? [])
        .filter((c) => c.sponsorFundId === fund.id)
        .map((c) => ({ ...c, currency: BOOK_CURRENCY })),
    })),
  };
}

/* ---- The committee ---- */

const NO_COMMITTEE: Committee = {
  members: [],
  quorum: 0,
  setBy: null,
  setAt: null,
  quorumAbove: definitions.pipeline.committee.quorumAbove,
};

/** Who votes: as it was set in this session, else as recorded. */
export const committeeOf = (ctx: SimContext, credential: string): Committee =>
  ctx.state.committee ??
  ctx.recordings.read(credential, '/api/v1/committee', committee) ??
  NO_COMMITTEE;

export interface SimVoteRound {
  rule: CommitteeRule;
  tally: VoteTally;
  isDecided: boolean;
}

/** The round of votes a deal is in; null for a team without a committee. */
export function voteRoundOf(
  ctx: SimContext,
  credential: string,
  sim: SimOpportunity,
): SimVoteRound | null {
  const { members, quorum } = committeeOf(ctx, credential);
  if (members.length === 0) return null;
  const rule = { members: members.map((m) => m.id), quorum };
  const decisions = sim.decisions.map((d) => ({
    decision: d.decision,
    at: sim.order.decisions.get(d.id) ?? eventKey(0),
  }));
  const since = voteRoundStart(icRoundStart(stageMoves(sim)), decisions);
  return {
    rule,
    tally: tallyOf(rule, sim.said.votes, since),
    isDecided: isRoundDecided(decisions, since),
  };
}
