import definitions from '../../../../../config/definitions.json';
import papersFile from '../../../../../config/deal_papers.json';
import { D, ZERO } from '@pb/calc';
import {
  backgroundCheckBody,
  backgroundCheckCommandBody,
  conflictCheckBody,
  dealFollowUpBody,
  dealPapersConfig,
  icVoteBody,
  paperBody,
  paperDraftQuery,
  paperPartBody,
  sponsorContactList,
  splitBody,
  splitCommandBody,
  splitState,
  vehicleList,
} from '@pb/contracts';
import type {
  BackgroundSubject,
  ConflictMatch,
  DealBackground,
  DealConflicts,
  DealDossier,
  DealMemory,
  DealOffer,
  DealPapers,
  DealSplit,
  DealVotes,
  PooledMetrics,
  SharedBy,
  SplitPolicy,
  SplitVersion,
} from '@pb/contracts';
import { normalizeName } from '@pb/validation';
import {
  NEW_NAMES_REFUSAL,
  NOT_AT_IC_REFUSAL,
  NOT_PASSED_REFUSAL,
  NO_COMMITTEE_REFUSAL,
  NO_COMPANY_REFUSAL,
  NO_MORE_CHECKS_REFUSAL,
  NO_MORE_SPLITS_REFUSAL,
  SPLIT_WAITS_REFUSAL,
  VOTE_LATE_REFUSAL,
  amountToShare,
  askedInSplit,
  attempt,
  backgroundCheckMachine,
  conflictCheckMachine,
  conflictCommandOf,
  conflictStateOf,
  followsPolicy,
  isLiveStage,
  linesOfSplit,
  mayVoteAs,
  missingVehicleRefusal,
  newNames,
  proposeSplit,
  splitMachine,
  splitRefusal,
  tallyWords,
  voteRoundMachine,
} from '@pb/workflows';
import type { LineOnDeal } from '@pb/workflows';
import { dayOf } from '../../lib/day.js';
import { jsonResponse, problem, workflowProblem } from '../problems.js';
import { ensureClosings, nextEventKey } from '../state.js';
import type { SimActor, SimAuditEvent, SimOpportunity } from '../state.js';
import { NOT_VISIBLE, defineSimRoute, personOf, recordActivity } from './common.js';
import type { SimContext, SimRequest } from './common.js';
import {
  answersOf,
  byText,
  committeeOf,
  decisionInForce,
  earlierFundsOf,
  isFundDeal,
  opportunityFor,
  positionsOf,
  precondition,
  sponsorOf,
  tooManyDecimals,
  validation,
  voteRoundOf,
} from './deal-record.js';
import type { SimAnswer } from './deal-record.js';

/**
 * What stands beside a deal on its page, simulated the way apps/api/src/deals serves it (docs/04
 * M5, docs/18 section 4, decision 0041 D33): the terms offered, what we know from before,
 * conflicts, the committee's votes, the split, background checks and the words of the papers.
 *
 * Nothing of it is recorded. What the record says of a deal is worked out here from the reader's
 * own recordings (the sponsor with its funds and positions, the deals of the board), so a wall
 * hides here what it hides there; what was said in this session is held with the deal. The files
 * themselves are made by the API alone, and their routes say so.
 */

const { pipeline } = definitions;
const PAPERS = dealPapersConfig.parse(papersFile);
const POLICY: SplitPolicy = {
  order: pipeline.split.order.map((basis) => (basis === 'asked' ? 'asked' : 'capital_left')),
  roundTo: pipeline.split.roundTo,
};

const BACKGROUND_WORKSTREAM = 'diligence_workstream.background_check';
const BACKGROUND_TASKS: Record<BackgroundSubject, string> = {
  contact: 'Background check: sponsor contact',
  sponsor: 'Background check: sponsor',
  company: 'Background check: company',
};
/** Who hears of a background check: fewer people than read the deal. */
export const READS_BACKGROUND: readonly string[] = ['deal_team', 'approver', 'auditor', 'service'];
const READS_RESTRICTED: readonly string[] = ['approver', 'auditor', 'service'];
/** Why a paper cannot be opened here: its writers run in the API. */
const NO_FILE = 'The file is written by the API from the record; this preview has none to give.';

const has = (actor: SimActor, roles: readonly string[]): boolean =>
  actor.roles.some((role) => roles.includes(role));

const NO_OFFER: DealOffer = {
  strategy: null,
  roundSize: null,
  offeredAmount: null,
  offeredFee: null,
  offeredCarry: null,
  offeredCostShare: null,
  termsFrom: null,
  sources: [],
};

const NO_POSITIONS: PooledMetrics = {
  count: 0,
  invested: null,
  distributions: null,
  nav: null,
  dpi: null,
  rvpi: null,
  tvpi: null,
  grossMoic: null,
  grossIrr: null,
  irrFlag: null,
  coverage: null,
};

/* ---- What the record says ---- */

/** How another deal is related to this one: by the sponsor, and by what it is into. */
function sharedWith({ row }: SimOpportunity, { row: other }: SimOpportunity): SharedBy[] {
  const shared: SharedBy[] = other.sponsor.id === row.sponsor.id ? ['sponsor'] : [];
  if (isFundDeal(row) !== isFundDeal(other)) return shared;
  if (isFundDeal(row) && row.sponsorFund !== null && row.sponsorFund.id === other.sponsorFund?.id)
    return [...shared, 'company'];
  return normalizeName(row.companyName) === normalizeName(other.companyName)
    ? [...shared, 'company_name']
    : shared;
}

function memoryOf(
  ctx: SimContext,
  credential: string,
  sim: SimOpportunity,
  answers: readonly SimAnswer[],
): DealMemory {
  const sponsor = sponsorOf(ctx, credential, sim.row.sponsor.id);
  return {
    deals: answers.flatMap(({ sim: other, answer, answeredOn, last }) => {
      const { row } = other;
      const sharedBy = row.id === sim.row.id ? [] : sharedWith(sim, other);
      return sharedBy.length === 0
        ? []
        : [
            {
              id: row.id,
              name: row.name,
              companyName: row.companyName,
              sponsor: row.sponsor,
              dealType: row.dealType,
              sharedBy,
              receivedDate: row.receivedDate,
              stage: row.stage,
              answer,
              answeredOn,
              passReasonCode: row.passReasonCode,
              passNote: other.passNote,
              conditions: last?.conditions ?? [],
              followUp: other.said.followUps[0] ?? null,
            },
          ];
    }),
    positions: sponsor?.positions ?? [],
    metrics: sponsor?.metrics ?? NO_POSITIONS,
  };
}

/** The positions and the other deals whose name is the deal's, as far as the reader may read them. */
function matchesOf(
  ctx: SimContext,
  credential: string,
  sim: SimOpportunity,
  answers: readonly SimAnswer[],
): ConflictMatch[] {
  const { row } = sim;
  const isFund = isFundDeal(row);
  const matched = isFund ? 'fund' : 'company';
  // The company of a deal into a fund only stands for the fund, once that is on record.
  const fund = isFund ? row.sponsorFund : null;
  const name = normalizeName(fund?.name ?? row.companyName);
  const deals = answers.flatMap(({ sim: other }): ConflictMatch[] => {
    const by = other.row.id === row.id ? [] : sharedWith(sim, other);
    const how = by.includes('company') ? 'record' : by.includes('company_name') ? 'name' : null;
    return how === null
      ? []
      : [
          {
            entity: 'opportunity',
            entityId: other.row.id,
            name: other.row.name,
            where: other.row.sponsor.name,
            on: other.row.receivedDate,
            matched,
            by: how,
            recordId: other.row.id,
          },
        ];
  });
  const positions = positionsOf(ctx, credential)
    .filter(
      (p) =>
        isFundDeal(p) === isFund &&
        normalizeName(isFund ? (p.sponsorFundName ?? p.companyName) : p.companyName) === name,
    )
    .map((p): ConflictMatch => ({
      entity: 'investment',
      entityId: p.id,
      name: isFund ? (p.sponsorFundName ?? p.companyName) : p.companyName,
      where: p.vehicleName,
      on: p.isActive ? null : p.exitDate,
      matched,
      by: fund === null ? 'name' : 'record',
      recordId: p.id,
    }));
  return [...positions, ...deals];
}

function conflictsOf(
  actor: SimActor,
  matches: ConflictMatch[],
  { said }: SimOpportunity,
): DealConflicts {
  // What somebody else had before them is named only as far as this reader may read it.
  const readable = new Set(matches.map((m) => m.entityId));
  return {
    isRequired: pipeline.conflictCheck.requiredForIc,
    matches,
    readsRestrictedNames: has(actor, READS_RESTRICTED),
    checks: said.checks.map((check) => ({
      ...check,
      matches: check.matches.filter((m) => readable.has(m.entityId)),
    })),
  };
}

function votesOf(
  ctx: SimContext,
  credential: string,
  sim: SimOpportunity,
  actor: SimActor,
): DealVotes {
  const round = voteRoundOf(ctx, credential, sim);
  const open = round !== null && sim.row.stage === 'IC' && !round.isDecided ? round : null;
  const counts = new Set(round?.tally.votes.map((v) => v.id));
  const names = new Map(committeeOf(ctx, credential).members.map((m) => [m.id, m]));
  return {
    mayVote: open !== null && open.rule.members.includes(actor.userId) && mayVoteAs(actor.roles),
    votes: sim.said.votes
      .map(({ memberId: _member, at: _at, ...vote }) => ({ ...vote, counts: counts.has(vote.id) }))
      .reverse(),
    tally:
      open === null
        ? null
        : {
            quorum: open.rule.quorum,
            members: open.rule.members.length,
            for: open.tally.for,
            against: open.tally.against,
            abstain: open.tally.abstain,
            aside: open.tally.aside,
            waiting: open.tally.waiting.map((id) => names.get(id) ?? { id, name: NOT_VISIBLE }),
            carries: open.tally.carries,
            says: tallyWords(open.rule, open.tally),
          },
  };
}

const linesOnDeal = (sim: SimOpportunity): LineOnDeal[] =>
  sim.allocations.map((l) => ({
    vehicleId: l.vehicle.id,
    vehicleName: l.vehicle.name,
    clientId: l.client?.id ?? null,
    requested: l.requested,
    received: l.received,
  }));

function splitOf(ctx: SimContext, sim: SimOpportunity): DealSplit {
  const closing =
    sim.closingId === null
      ? undefined
      : ensureClosings(ctx.state, ctx.recordings).get(sim.closingId);
  const decided = decisionInForce(sim);
  const amount = amountToShare({
    stage: sim.row.stage,
    closing: closing?.commitmentAmount ?? null,
    approved: decided?.decision === 'approved' ? decided.amount : null,
    offered: sim.said.given?.offer.offeredAmount ?? null,
    target: sim.row.targetCommitment,
  });
  const asked = new Map<string, { name: string; sum: typeof ZERO }>();
  for (const l of linesOnDeal(sim)) {
    const { sum } = asked.get(l.vehicleId) ?? { sum: ZERO };
    asked.set(l.vehicleId, { name: l.vehicleName, sum: sum.plus(l.requested) });
  }
  return {
    policy: POLICY,
    amount: amount?.amount ?? null,
    amountFrom: amount?.from ?? null,
    vehicles: [...asked]
      .map(([id, { name, sum }]) => ({ id, name, asked: sum.toFixed(2), capitalLeft: null }))
      .sort((a, b) => byText(a.name, b.name)),
    versions: sim.said.splits,
  };
}

function backgroundOf(
  ctx: SimContext,
  credential: string,
  sim: SimOpportunity,
  actor: SimActor,
): DealBackground | null {
  if (!has(actor, READS_BACKGROUND)) return null;
  const { sponsor } = sim.row;
  const contacts =
    ctx.recordings.read(
      credential,
      `/api/v1/sponsors/${encodeURIComponent(sponsor.id)}/contacts`,
      sponsorContactList,
    )?.items ?? [];
  const checks = sim.said.background;
  const open = new Set(
    checks.filter((c) => c.state === 'Open').map((c) => `${c.subject}|${c.name}`),
  );
  return {
    isRequired: pipeline.backgroundChecks.requiredForIc,
    subjects: [
      { kind: 'sponsor' as const, contactId: null, name: sponsor.name },
      // The company a deal into a fund names only stands for the fund.
      ...(isFundDeal(sim.row)
        ? []
        : [{ kind: 'company' as const, contactId: null, name: sim.row.companyName }]),
      ...contacts.map((c) => ({ kind: 'contact' as const, contactId: c.id, name: c.fullName })),
    ].filter((s) => !open.has(`${s.kind}|${s.name}`)),
    checks,
  };
}

const papersOf = ({ said }: SimOpportunity): DealPapers => ({
  parts: Object.entries(PAPERS.parts).map(
    ([part, { title, help }]) =>
      said.parts.find((p) => p.part === part) ?? {
        part,
        title,
        help,
        papers: (['committee', 'first_look'] as const).filter((kind) =>
          PAPERS.papers[kind].sections.includes(part),
        ),
        words: null,
        writtenBy: null,
        writtenAt: null,
        rowVersion: null,
      },
  ),
  versions: [],
});

function dossierOf(
  ctx: SimContext,
  credential: string,
  sim: SimOpportunity,
  actor: SimActor,
): DealDossier {
  const answers = answersOf(ctx, credential);
  return {
    opportunityId: sim.row.id,
    dealName: sim.row.name,
    asOf: sponsorOf(ctx, credential, sim.row.sponsor.id)?.asOf ?? dayOf(ctx.env.now()),
    offer: sim.said.given?.offer ?? NO_OFFER,
    askedAmount: null,
    receivedAmount: null,
    followUps: sim.said.followUps,
    memory: memoryOf(ctx, credential, sim, answers),
    earlierFunds: earlierFundsOf(ctx, credential, sim, answers),
    conflicts: conflictsOf(actor, matchesOf(ctx, credential, sim, answers), sim),
    committee: committeeOf(ctx, credential),
    votes: votesOf(ctx, credential, sim, actor),
    split: splitOf(ctx, sim),
    background: backgroundOf(ctx, credential, sim, actor),
    papers: papersOf(sim),
  };
}

/* ---- The routes ---- */

/** What a command changed, for the activity list of the session. */
type Said = Pick<SimAuditEvent, 'action' | 'entity' | 'entityId'> &
  Partial<Pick<SimAuditEvent, 'reason' | 'from' | 'to'>>;

/**
 * A command on a deal the credential can see: it says what it did or why not, and the answer is
 * the deal's record again.
 */
function say(
  req: SimRequest<unknown>,
  ctx: SimContext,
  run: (sim: SimOpportunity) => Said | Response | null,
  status = 201,
): Response {
  const sim = opportunityFor(ctx, req.credential, req.params.id ?? '', req.url.pathname);
  if (sim instanceof Response) return sim;
  const said = run(sim);
  if (said instanceof Response) return said;
  if (said !== null) {
    sim.changed = true;
    recordActivity(ctx, req.actor, { reason: null, from: null, to: null, ...said });
  }
  return jsonResponse(status, dossierOf(ctx, req.credential, sim, req.actor), { simulated: true });
}

const notFound = (instance: string, detail: string): Response =>
  problem(404, 'not-found', detail, { instance, simulated: true });
const today = (ctx: SimContext): string => dayOf(ctx.env.now());

/** GET /api/v1/opportunities/{id}/dossier: what stands beside the deal on its page. */
export const dossierRoute = defineSimRoute({
  method: 'GET',
  path: '/api/v1/opportunities/{id}/dossier',
  what: 'opportunity',
  body: null,
  handle: (req, ctx) => say(req, ctx, () => null, 200),
});

/** POST .../follow-ups: what became of a deal we passed on. */
export const followUpRoute = defineSimRoute({
  method: 'POST',
  path: '/api/v1/opportunities/{id}/follow-ups',
  what: 'line',
  body: dealFollowUpBody,
  idempotent: true,
  handle: (req, ctx) =>
    say(req, ctx, (sim) => {
      const { body, actor, url } = req;
      if (sim.row.stage !== 'Passed') return precondition(url.pathname, NOT_PASSED_REFUSAL);
      if (body.knownOn > today(ctx))
        return validation(url.pathname, 'knownOn', 'This day is still to come');
      const line = { id: ctx.env.newId(), ...body, recordedBy: personOf(actor) };
      sim.said.followUps = [line, ...sim.said.followUps].sort((a, b) =>
        byText(b.knownOn, a.knownOn),
      );
      return { action: 'pass_follow_up.record', entity: 'pass_follow_up', entityId: line.id };
    }),
});

/** POST .../conflict-checks: what an approver who does not lead the deal says of a conflict. */
export const conflictCheckRoute = defineSimRoute({
  method: 'POST',
  path: '/api/v1/opportunities/{id}/conflict-checks',
  what: 'answer',
  body: conflictCheckBody,
  idempotent: true,
  handle: (req, ctx) =>
    say(req, ctx, (sim) => {
      const { body, actor, url, credential } = req;
      const before = sim.said.conflict;
      const words = body.conditions ?? body.note;
      const result = attempt(
        conflictCheckMachine,
        conflictStateOf(sim.row.stage, before),
        conflictCommandOf(body.result),
        {
          actorId: actor.userId,
          actorRoles: actor.roles,
          ...(words === undefined ? {} : { reason: words }),
          record: { leadId: sim.row.owner?.id ?? null },
        },
      );
      if (!result.ok) return workflowProblem(result, { instance: url.pathname, simulated: true });
      const id = ctx.env.newId();
      const matches = matchesOf(ctx, credential, sim, answersOf(ctx, credential));
      if (newNames(matches, body.seen ?? matches).length > 0)
        return problem(409, 'conflict', NEW_NAMES_REFUSAL, {
          instance: url.pathname,
          simulated: true,
        });
      sim.said.checks = [
        {
          id,
          result: body.result,
          conditions: body.conditions ?? null,
          note: body.note ?? null,
          checkedBy: personOf(actor),
          checkedAt: ctx.env.now(),
          matches: matches.map(({ entity, entityId }) => ({ entity, entityId })),
        },
        ...sim.said.checks,
      ];
      sim.said.conflict = body.result;
      return {
        action: 'conflict_check.record',
        entity: 'conflict_check',
        entityId: id,
        from: before,
        to: body.result,
      };
    }),
});

/** POST .../votes: one member's vote while the deal is at the committee; a later one takes its place. */
export const voteRoute = defineSimRoute({
  method: 'POST',
  path: '/api/v1/opportunities/{id}/votes',
  what: 'vote',
  body: icVoteBody,
  idempotent: true,
  handle: (req, ctx) =>
    say(req, ctx, (sim) => {
      const { body, actor, url, credential } = req;
      const instance = url.pathname;
      const round = voteRoundOf(ctx, credential, sim);
      if (round === null) return precondition(instance, NO_COMMITTEE_REFUSAL);
      if (sim.row.stage !== 'IC') return precondition(instance, NOT_AT_IC_REFUSAL);
      if (round.isDecided)
        return problem(409, 'workflow-transition', VOTE_LATE_REFUSAL, {
          instance,
          simulated: true,
        });
      const result = attempt(voteRoundMachine, 'Voting', 'vote', {
        actorId: actor.userId,
        actorRoles: actor.roles,
        record: { isMember: round.rule.members.includes(actor.userId) },
      });
      if (!result.ok) return workflowProblem(result, { instance, simulated: true });
      const earlier = round.tally.votes.find((v) => v.memberId === actor.userId);
      const id = ctx.env.newId();
      sim.said.votes.push({
        id,
        memberId: actor.userId,
        vote: body.vote,
        at: nextEventKey(sim.order),
        member: personOf(actor),
        comment: body.comment,
        votedAt: ctx.env.now(),
        paperVersion: null,
      });
      return {
        action: 'ic_vote.cast',
        entity: 'ic_vote',
        entityId: id,
        from: earlier?.vote ?? null,
        to: body.vote,
      };
    }),
});

/** Writes the lines of the deal from a split that is in force from now on, or says why it cannot. */
function putInForce(
  ctx: SimContext,
  sim: SimOpportunity,
  split: Pick<SplitVersion, 'lines'>,
): string | null {
  const names = new Map(split.lines.map((l) => [l.vehicle.id, l.vehicle.name]));
  const clients = new Map(
    sim.allocations.flatMap((l) => (l.client === null ? [] : [[l.client.id, l.client] as const])),
  );
  const after = linesOfSplit(
    linesOnDeal(sim),
    split.lines.map((l) => ({ vehicleId: l.vehicle.id, asked: l.asked, amount: l.amount })),
  );
  if (!after.ok) return after.why;
  sim.allocations = after.lines
    .map(({ vehicleId, clientId, requested, received }) => ({
      id: ctx.env.newId(),
      vehicle: { id: vehicleId, name: names.get(vehicleId) ?? NOT_VISIBLE },
      client: clientId === null ? null : (clients.get(clientId) ?? null),
      requested,
      received,
    }))
    .sort(
      (a, b) =>
        byText(a.vehicle.name, b.vehicle.name) || byText(a.client?.id ?? '', b.client?.id ?? ''),
    );
  sim.recordedTotals = null;
  return null;
}

/** POST .../splits: how the deal is shared; what the policy gives is in force at once, any other waits for an approver. */
export const splitRoute = defineSimRoute({
  method: 'POST',
  path: '/api/v1/opportunities/{id}/splits',
  what: 'split',
  body: splitBody,
  idempotent: true,
  handle: (req, ctx) =>
    say(req, ctx, (sim) => {
      const { body, actor, url, credential } = req;
      const instance = url.pathname;
      if (!isLiveStage(sim.row.stage)) return precondition(instance, NO_MORE_SPLITS_REFUSAL);
      if (sim.said.splits.some((s) => s.state === 'Sent'))
        return problem(409, 'conflict', SPLIT_WAITS_REFUSAL, { instance, simulated: true });
      if (tooManyDecimals(body.amount))
        return validation(instance, 'amount', 'At most two decimal places');
      const vehicles = ctx.recordings.read(credential, '/api/v1/vehicles', vehicleList)?.items;
      const { vehicles: onDeal, amount } = splitOf(ctx, sim);
      const lines: Pick<SplitVersion['lines'][number], 'vehicle' | 'asked' | 'amount'>[] = [];
      for (const [i, l] of body.lines.entries()) {
        if (lines.some((given) => given.vehicle.id === l.vehicleId))
          return validation(instance, `lines.${i}.vehicleId`, 'A vehicle may appear once');
        for (const path of ['amount', 'asked'] as const)
          if (tooManyDecimals(l[path]))
            return validation(instance, `lines.${i}.${path}`, 'At most two decimal places');
        const vehicle = vehicles?.find((v) => v.id === l.vehicleId);
        if (vehicles !== undefined && vehicle === undefined)
          return validation(instance, `lines.${i}.vehicleId`, 'Unknown vehicle');
        const said = askedInSplit(onDeal.find((v) => v.id === l.vehicleId)?.asked, l.asked);
        if (!said.ok) return validation(instance, `lines.${i}.asked`, said.why);
        lines.push({
          vehicle: { id: l.vehicleId, name: vehicle?.name ?? NOT_VISIBLE },
          asked: said.asked,
          amount: l.amount,
        });
      }
      const difference = splitRefusal(body.amount, body.lines);
      if (difference !== null) return validation(instance, 'lines', difference);
      const missing = missingVehicleRefusal(linesOnDeal(sim), body.lines);
      if (missing !== null) return precondition(instance, missing);
      const proposal = proposeSplit(
        body.amount,
        lines.map((l) => ({ id: l.vehicle.id, asked: l.asked, capitalLeft: null })),
        POLICY,
      );
      const follows =
        amount !== null && D(amount).eq(body.amount) && followsPolicy(proposal, body.lines);
      const command = follows ? 'use' : 'send';
      const result = attempt(splitMachine, 'New', command, {
        actorId: actor.userId,
        actorRoles: actor.roles,
        ...(body.reason === undefined ? {} : { reason: body.reason }),
        record: { followsPolicy: follows },
      });
      if (!result.ok) return workflowProblem(result, { instance, simulated: true });
      const state = splitState.parse(result.to);
      const proposed = new Map(
        proposal.ok ? proposal.lines.map((l) => [l.vehicleId, l.amount] as const) : [],
      );
      const version: SplitVersion = {
        id: ctx.env.newId(),
        version: (sim.said.splits[0]?.version ?? 0) + 1,
        state,
        amount: body.amount,
        basis: proposal.ok ? proposal.basis : null,
        followsPolicy: follows,
        reason: body.reason ?? null,
        lines: lines
          .map((l) => ({ ...l, capitalLeft: null, proposed: proposed.get(l.vehicle.id) ?? null }))
          .sort((a, b) => byText(a.vehicle.name, b.vehicle.name)),
        preparedBy: personOf(actor),
        preparedAt: ctx.env.now(),
        decidedBy: null,
        decidedAt: null,
        decisionNote: null,
      };
      if (version.state === 'Approved') {
        const why = putInForce(ctx, sim, version);
        if (why !== null) return precondition(instance, why);
      }
      sim.said.splits = [version, ...sim.said.splits];
      return {
        action: `split.${command}`,
        entity: 'split',
        entityId: version.id,
        reason: body.reason ?? null,
        to: version.state,
      };
    }),
});

/** POST .../splits/{splitId}/commands: an approver's answer, or the preparer's withdrawal. */
export const splitCommandRoute = defineSimRoute({
  method: 'POST',
  path: '/api/v1/opportunities/{id}/splits/{splitId}/commands',
  what: 'command',
  body: splitCommandBody,
  idempotent: true,
  handle: (req, ctx) =>
    say(
      req,
      ctx,
      (sim) => {
        const { body, actor, url, params } = req;
        const instance = url.pathname;
        const held = sim.said.splits.find((s) => s.id === params.splitId);
        if (held === undefined) return notFound(instance, 'Split not found');
        const note = body.command === 'withdraw' ? undefined : body.note;
        const result = attempt(splitMachine, held.state, body.command, {
          actorId: actor.userId,
          actorRoles: actor.roles,
          ...(note === undefined ? {} : { reason: note }),
          record: { preparedBy: held.preparedBy.id, isOwn: held.preparedBy.id === actor.userId },
        });
        if (!result.ok) return workflowProblem(result, { instance, simulated: true });
        if (body.command === 'approve') {
          const why = isLiveStage(sim.row.stage)
            ? putInForce(ctx, sim, held)
            : NO_MORE_SPLITS_REFUSAL;
          if (why !== null) return precondition(instance, why);
        }
        const from = held.state;
        held.state = splitState.parse(result.to);
        held.decidedBy = personOf(actor);
        held.decidedAt = ctx.env.now();
        held.decisionNote = note ?? null;
        return {
          action: `split.${body.command}`,
          entity: 'split',
          entityId: held.id,
          reason: note ?? null,
          from,
          to: held.state,
        };
      },
      200,
    ),
});

/** POST .../background-checks: asks for a check, with the one task of the deal that waits for it. */
export const backgroundCheckRoute = defineSimRoute({
  method: 'POST',
  path: '/api/v1/opportunities/{id}/background-checks',
  what: 'check',
  body: backgroundCheckBody,
  idempotent: true,
  handle: (req, ctx) =>
    say(req, ctx, (sim) => {
      const { body, actor, url, credential } = req;
      const instance = url.pathname;
      if (!isLiveStage(sim.row.stage)) return precondition(instance, NO_MORE_CHECKS_REFUSAL);
      const result = attempt(backgroundCheckMachine, 'New', 'request', {
        actorId: actor.userId,
        actorRoles: actor.roles,
        record: {},
      });
      if (!result.ok) return workflowProblem(result, { instance, simulated: true });
      if (body.subject === 'company' && isFundDeal(sim.row))
        return precondition(instance, NO_COMPANY_REFUSAL);
      const people = ctx.recordings.read(
        credential,
        `/api/v1/sponsors/${encodeURIComponent(sim.row.sponsor.id)}/contacts`,
        sponsorContactList,
      )?.items;
      const contact = people?.find((c) => c.id === body.contactId);
      if (body.subject === 'contact' && contact === undefined)
        return validation(instance, 'contactId', 'Not a contact of the sponsor of this deal');
      const name =
        body.subject === 'company'
          ? sim.row.companyName
          : (contact?.fullName ?? sim.row.sponsor.name);
      if (
        sim.said.background.some(
          (c) => c.state === 'Open' && c.subject === body.subject && c.name === name,
        )
      )
        return problem(409, 'conflict', 'a check on them is asked for already', {
          instance,
          simulated: true,
        });
      const id = ctx.env.newId();
      sim.said.background = [
        {
          id,
          subject: body.subject,
          name,
          state: 'Open',
          madeBy: null,
          madeOn: null,
          outcome: null,
          requestedBy: personOf(actor),
          reviewedBy: null,
        },
        ...sim.said.background,
      ];
      // The task has the id of its check: it closes through it alone.
      sim.tasks.push({
        id,
        workstream: BACKGROUND_WORKSTREAM,
        title: BACKGROUND_TASKS[body.subject],
        owner: personOf(actor),
        dueDate: null,
        status: 'open',
        requiredForIc: pipeline.backgroundChecks.requiredForIc,
        evidenceDocumentId: null,
        waivedReason: null,
        comments: 0,
        isBackgroundCheck: true,
      });
      sim.order.tasks.set(id, nextEventKey(sim.order));
      return {
        action: 'background_check.request',
        entity: 'background_check',
        entityId: id,
        to: 'Open',
      };
    }),
});

/** POST .../background-checks/{checkId}/commands: the outcome in one word, or the end of a check nobody needs. */
export const backgroundCheckCommandRoute = defineSimRoute({
  method: 'POST',
  path: '/api/v1/opportunities/{id}/background-checks/{checkId}/commands',
  what: 'command',
  body: backgroundCheckCommandBody,
  idempotent: true,
  handle: (req, ctx) =>
    say(
      req,
      ctx,
      (sim) => {
        const { body, actor, url, params } = req;
        const instance = url.pathname;
        const held = sim.said.background.find((c) => c.id === params.checkId);
        if (held === undefined) return notFound(instance, 'Background check not found');
        const from = held.state;
        const result = attempt(backgroundCheckMachine, from, body.command, {
          actorId: actor.userId,
          actorRoles: actor.roles,
          record: { requestedBy: held.requestedBy.id },
        });
        if (!result.ok) return workflowProblem(result, { instance, simulated: true });
        const task = sim.tasks.find((t) => t.id === held.id);
        if (body.command === 'record') {
          if (body.madeOn > today(ctx))
            return validation(
              instance,
              'madeOn',
              'A check is recorded once it is made: this day is still to come',
            );
          held.state = 'Recorded';
          held.madeBy = body.madeBy;
          held.madeOn = body.madeOn;
          held.outcome = body.outcome;
          held.reviewedBy = personOf(actor);
          // "Not accepted" leaves the task open: only an approver's reason takes the deal on.
          if (task !== undefined && body.outcome !== 'not_accepted') task.status = 'done';
        } else {
          held.state = 'Cancelled';
          if (task !== undefined) {
            task.status = 'waived';
            task.waivedReason = 'Background check cancelled';
          }
        }
        sim.order.tasks.set(held.id, nextEventKey(sim.order));
        return {
          action: `background_check.${body.command}`,
          entity: 'background_check',
          entityId: held.id,
          from,
          to: held.state,
        };
      },
      200,
    ),
});

/** PUT .../paper-parts/{part}: the words of one part, refused when somebody else wrote it since. */
export const paperPartRoute = defineSimRoute({
  method: 'PUT',
  path: '/api/v1/opportunities/{id}/paper-parts/{part}',
  what: 'part',
  body: paperPartBody,
  idempotent: true,
  handle: (req, ctx) =>
    say(
      req,
      ctx,
      (sim) => {
        const { body, actor, url, params } = req;
        const instance = url.pathname;
        const held = papersOf(sim).parts.find((p) => p.part === params.part);
        if (held === undefined) return notFound(instance, 'No paper has a part of this name');
        if (held.rowVersion !== body.basedOn)
          return problem(
            409,
            'conflict',
            'paper part: another command changed the record first; open it again',
            { instance, simulated: true },
          );
        if ((held.words ?? '') === body.words) return null;
        sim.said.parts = [
          ...sim.said.parts.filter((p) => p.part !== held.part),
          {
            ...held,
            words: body.words,
            writtenBy: personOf(actor),
            writtenAt: ctx.env.now(),
            rowVersion: (held.rowVersion ?? 0) + 1,
          },
        ];
        return { action: 'paper_part.write', entity: 'paper_part', entityId: sim.row.id };
      },
      200,
    ),
});

/** The files of a deal: written by the API alone, so each of these says that it is not here. */
const noFile = (req: { url: URL }): Response =>
  problem(501, 'not-implemented', NO_FILE, { instance: req.url.pathname, simulated: true });

export const sendPaperRoute = defineSimRoute({
  method: 'POST',
  path: '/api/v1/opportunities/{id}/papers',
  what: 'paper',
  body: paperBody,
  idempotent: true,
  handle: noFile,
});
export const paperDraftRoute = defineSimRoute({
  method: 'GET',
  path: '/api/v1/opportunities/{id}/papers/draft',
  what: 'paper',
  body: null,
  query: paperDraftQuery,
  handle: noFile,
});
export const minuteRoute = defineSimRoute({
  method: 'GET',
  path: '/api/v1/opportunities/{id}/ic-decisions/{decisionId}/minute',
  what: 'minute',
  body: null,
  handle: noFile,
});
export const paperFileRoute = defineSimRoute({
  method: 'GET',
  path: '/api/v1/opportunities/{id}/papers/{paperId}/file',
  what: 'paper',
  body: null,
  handle: noFile,
});
export const closingMemoRoute = defineSimRoute({
  method: 'GET',
  path: '/api/v1/closings/{id}/memo',
  what: 'memo',
  body: null,
  handle: noFile,
});
