import { D } from '@pb/calc';
import definitions from '../../../../../config/definitions.json';
import templatesConfig from '../../../../../config/diligence_templates.json';
import {
  OFFER_TERMS,
  allocationsPutBody,
  asOfQuery,
  clientList,
  commitmentList,
  diligenceTaskCommandBody,
  diligenceTaskCreateBody,
  diligenceTemplateFor,
  diligenceTemplates,
  icDecisionBody,
  investmentDetail,
  investmentPage,
  opportunityCommandBody,
  opportunityCreateBody,
  opportunityFit,
  opportunityListQuery,
  opportunityPage,
  sponsorPage,
  vehicleList,
} from '@pb/contracts';
import type {
  AllocationRow,
  DealOffer,
  DealPosition,
  DiligenceTask,
  DiligenceTaskCommandBody,
  DiligenceTemplates,
  IcConditionInput,
  IcDecision,
  InvestmentDetail,
  OpportunityBoardRow,
  OpportunityCreateBody,
  OpportunityDetail,
  OpportunityGates,
  OpportunityPage,
  OpportunityRow,
} from '@pb/contracts';
import {
  ALLOCATIONS_FIXED_REFUSAL,
  BACKGROUND_TASK_REFUSAL,
  CLOSING_NOT_CONFIRMED_REFUSAL,
  CLOSING_REENTERED_REASON,
  DECISION_TO_COME_REFUSAL,
  FUND_COMMITMENT_DEAL_TYPE,
  attempt,
  closingGate,
  closingMachine,
  conflictGate,
  dealEntry,
  dealEntryRefusal,
  dealStageMachine,
  decisionRefusal,
  diligenceGate,
  fitFlagApplies,
  fundCommitmentGate,
  icConditionTasks,
  isDealEntryStage,
  largestShare,
  offSplitRefusal,
  opportunityMatches,
  tieOutFromTotals,
  totalsForReader,
  vehicleShares,
  voteRoundMachine,
} from '@pb/workflows';
import type { FundCommitmentGate, StageMove } from '@pb/workflows';
import { BOOK_CURRENCY } from '../../lib/currency-words.js';
import { dayOf } from '../../lib/day.js';
import { getKey } from '../keys.js';
import { recordMiss } from '../monitor.js';
import { overlayRecordedBody } from '../overlay.js';
import { jsonResponse, problem, workflowProblem } from '../problems.js';
import {
  OPPORTUNITIES_PATH,
  createdInvestmentVisible,
  ensureClosings,
  ensureOpportunities,
  eventKey,
  nextEventKey,
  nothingSaid,
  readAny,
} from '../state.js';
import type { SimActor, SimClosing, SimOpportunity } from '../state.js';
import {
  checklistOf,
  closingConfirmed,
  closingSummaryOf,
  linesShownTo,
  totalsOfOpportunity,
} from './closings.js';
import {
  NOT_VISIBLE,
  decodeCursor,
  defineSimRoute,
  documentRefusal,
  encodeCursor,
  knownCode,
  personOf,
  recordActivity,
  staleIfMatch,
} from './common.js';
import type { SimContext } from './common.js';
import {
  byText,
  decisionInForce,
  decisionsInOrder,
  dueOf,
  opportunityFor,
  opportunityVisibleTo,
  precondition,
  stageMoves,
  tooManyDecimals,
  validation,
  voteRoundOf,
} from './deal-record.js';
import { commentsCounted } from './tasks.js';

/**
 * The pipeline (docs/04 M5 skeleton, M7, docs/18 section 4, decision 0013) simulated the way
 * apps/api/src/pipeline/pipeline.service.ts serves it: opportunities with their stage commands
 * through dealStageMachine, the gates read from the same rows the detail shows (the diligence
 * tasks, the latest IC decision of the current round, the closing's checklist, its tie-out on
 * received amounts and its confirmation). Entering Diligence creates the template tasks of the
 * deal type (config/diligence_templates.json); Approved to Closing opens the closing record with
 * the checklist, or, for a deal that was passed and reopened, rewrites the record it had and
 * returns it to Open so operations confirm again; Closing to Closed converts the deal into a
 * position for each vehicle that took part, with the data captured once, which the portfolio lists
 * and the one-pager then show. A walled deal is 404 outside its wall, and so is each position it
 * becomes; a name the caller may not read shows as "Not visible" while the id travels. The gates themselves are the rules the
 * API uses (controls-closing.ts in @pb/workflows), read over the session's own order of events
 * (SimEventOrder in state.ts), since the contract carries no instant for a task or a decision.
 */

/** Where a condition of an IC approval is filed as a task (config/definitions.json, rule 9). */
const IC_CONDITION_TASK = definitions.pipeline.icConditionTask;

const TASK_NOT_FOUND = 'Diligence task not found';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** The status moves a task command makes; a command from any other status is a 409. */
const TASK_MOVES: Record<
  DiligenceTaskCommandBody['command'],
  { from: readonly string[]; to: DiligenceTask['status'] }
> = {
  complete: { from: ['open'], to: 'done' },
  waive: { from: ['open'], to: 'waived' },
  reopen: { from: ['done', 'waived'], to: 'open' },
  assign: { from: ['open'], to: 'open' },
};

/** The templates: the book's copy when the preview carries one, else the bundled config. */
export function templatesOf(ctx: SimContext): DiligenceTemplates {
  return ctx.book?.diligenceTemplates ?? diligenceTemplates.parse(templatesConfig);
}

/**
 * The gate of a deal into a fund, with the vehicles on it that already have a commitment of their
 * own to the fund: as the reader's own list shows them, or as a deal of this session made them. A
 * vehicle whose line says it received nothing takes no part.
 */
function fundGateOf(
  ctx: SimContext,
  sim: SimOpportunity,
  actor: SimActor,
): FundCommitmentGate | null {
  const deal = {
    dealType: sim.row.dealType,
    stage: sim.row.stage,
    sponsorFundId: sim.row.sponsorFund?.id ?? null,
  };
  const recorded = ctx.recordings.read(actor.externalId, '/api/v1/commitments', commitmentList);
  const committed = new Set([
    ...(recorded?.items ?? [])
      .filter((c) => c.clientName === null && c.sponsorFundId === deal.sponsorFundId)
      .map((c) => c.vehicleId),
    ...[...ctx.state.investments.values()]
      .filter(
        ({ detail }) =>
          detail.dealType === FUND_COMMITMENT_DEAL_TYPE &&
          detail.sponsorFundId === deal.sponsorFundId,
      )
      .map(({ detail }) => detail.vehicleId),
  ]);
  const names = sim.allocations
    .filter((l) => committed.has(l.vehicle.id) && (l.received === null || D(l.received).gt(0)))
    .map((l) => l.vehicle.name);
  return fundCommitmentGate({ ...deal, committed: [...new Set(names)].sort(byText) });
}

/** The gate of the look for a conflict: a deal of the preview is never called otherwise. */
const conflictGateOf = (
  { row, said }: SimOpportunity,
  history: StageMove[],
): OpportunityGates['conflict'] =>
  conflictGate(
    row.stage,
    said.conflict === null ? null : { result: said.conflict, isOfNow: true },
    history,
    definitions.pipeline.conflictCheck.requiredForIc,
  );

const gatesOf = (ctx: SimContext, sim: SimOpportunity, actor: SimActor): OpportunityGates => {
  const closing =
    sim.closingId === null
      ? undefined
      : ensureClosings(ctx.state, ctx.recordings).get(sim.closingId);
  const history = stageMoves(sim);
  return {
    diligence: diligenceGate(
      sim.tasks.map((t) => ({
        status: t.status,
        requiredForIc: t.requiredForIc,
        changedAt: sim.order.tasks.get(t.id) ?? null,
      })),
      history,
    ),
    conflict: conflictGateOf(sim, history),
    icDecision: { ok: decisionInForce(sim)?.decision === 'approved' },
    closing: closingGate(
      closing === undefined
        ? null
        : {
            state: closing.state,
            items: closing.items,
            // The deal's tie-out, over every line: the gate reads the same for every reader.
            tiedOut: tieOutFromTotals(closing.commitmentAmount, totalsOfOpportunity(sim)).tiedOut,
          },
    ),
    fundCommitment: fundGateOf(ctx, sim, actor),
  };
};

/**
 * The deal as one reader is given it: the lines that reader may read (a client line follows the
 * client's entitlement), the totals of every line with the number not shown, and the closing
 * summary and the gates, which are the deal's and the same for every reader.
 */
export function opportunityDetailOf(
  ctx: SimContext,
  sim: SimOpportunity,
  actor: SimActor,
): OpportunityDetail {
  const closing =
    sim.closingId === null
      ? undefined
      : ensureClosings(ctx.state, ctx.recordings).get(sim.closingId);
  const allocations = linesShownTo(actor, sim.allocations);
  return {
    ...sim.row,
    source: sim.source,
    passNote: sim.passNote,
    stageHistory: sim.stageHistory,
    diligenceTasks: sim.tasks.map((task) => ({
      ...task,
      comments: commentsCounted(ctx, { entity: 'deal.diligence_task', id: task.id }, actor),
    })),
    icDecisions: sim.decisions,
    allocations,
    allocationTotals: totalsForReader(totalsOfOpportunity(sim), allocations.length),
    closing: closing === undefined ? null : closingSummaryOf(ctx, closing, actor),
    gates: gatesOf(ctx, sim, actor),
    positions: sim.positions.map((position) => ({
      ...position,
      hasValue: position.hasValue || lockedHere(ctx, position.investmentId),
    })),
  };
}

/** Whether a value of the position was locked in this session. */
const lockedHere = (ctx: SimContext, investmentId: string): boolean =>
  [...(ctx.state.valuations?.values() ?? [])].some(
    ({ row }) => row.investmentId === investmentId && row.state === 'Locked',
  );

const answer = (ctx: SimContext, actor: SimActor, sim: SimOpportunity, status = 200): Response =>
  jsonResponse(status, opportunityDetailOf(ctx, sim, actor), {
    simulated: true,
    etag: sim.row.rowVersion,
  });

/**
 * GET /api/v1/opportunities: the board's rows the credential can see, newest received first, by
 * stage and deal lead, and searched as the route asks by the shared rule (opportunityMatches).
 */
export const opportunitiesRoute = defineSimRoute({
  method: 'GET',
  path: '/api/v1/opportunities',
  what: 'query',
  body: null,
  query: opportunityListQuery,
  handle: (req, ctx) => {
    const instance = req.url.pathname;
    const { stage, ownerId, limit, cursor, ...search } = req.query;
    // The fund-fit flag is the API's and the reader's own (decision 0033): what this credential's
    // recorded board says of a deal still in flight, and none for a deal made in the preview.
    const recorded = new Map(
      (ctx.recordings.read(req.credential, OPPORTUNITIES_PATH, opportunityPage)?.items ?? []).map(
        (r) => [r.id, r.fitFlags],
      ),
    );
    const rows: OpportunityBoardRow[] = [...ensureOpportunities(ctx.state, ctx.recordings).values()]
      .filter(
        (o) =>
          opportunityVisibleTo(ctx, req.credential, o) &&
          (stage === undefined || o.row.stage === stage) &&
          (ownerId === undefined || o.row.owner?.id === ownerId) &&
          opportunityMatches(o.row, search),
      )
      .map((o) => ({
        ...o.row,
        fitFlags: fitFlagApplies(o.row.stage) ? (recorded.get(o.row.id) ?? null) : null,
      }))
      .sort((a, b) => byText(b.receivedDate, a.receivedDate) || byText(b.id, a.id));
    let start = 0;
    if (cursor !== undefined) {
      const key = decodeCursor(cursor);
      const at = key === null ? -1 : rows.findIndex((r) => r.id === key.id);
      if (key === null || at < 0)
        return problem(400, 'validation', 'Invalid cursor', { instance, simulated: true });
      start = at + 1;
    }
    const page = rows.slice(start, start + limit);
    const last = page[page.length - 1];
    const body: OpportunityPage = {
      items: page,
      nextCursor:
        rows.length > start + limit && last !== undefined
          ? encodeCursor({ at: `${last.receivedDate}T00:00:00Z`, id: last.id })
          : null,
    };
    return jsonResponse(200, body, { simulated: true });
  },
});

/** GET /api/v1/opportunities/{id}: the deal with its history, tasks, decisions, allocations, closing and gates. */
export const opportunityRoute = defineSimRoute({
  method: 'GET',
  path: '/api/v1/opportunities/{id}',
  what: 'opportunity',
  body: null,
  handle: (req, ctx) => {
    const sim = opportunityFor(ctx, req.credential, req.params.id ?? '', req.url.pathname);
    return sim instanceof Response ? sim : answer(ctx, req.actor, sim);
  },
});

/** Why a deal made in the preview has no fit to show. */
const FIT_NOT_RECORDED =
  'Portfolio fit is worked out by the API; a deal created in this preview has none recorded';

/**
 * GET /api/v1/opportunities/{id}/fit: how the deal sits against the portfolio (docs/08 section 8,
 * decision 0018). The scores are the API's and nothing here works one out. A recorded deal
 * answers what the API answered this credential, as of the recorded date and whatever has moved
 * in this session since; a deal created in the preview has no recording, and says so with a 501
 * the card words for the reader. A deal the credential cannot see is 404, as its detail is.
 */
export const opportunityFitRoute = defineSimRoute({
  method: 'GET',
  path: '/api/v1/opportunities/{id}/fit',
  what: 'opportunity',
  body: null,
  query: asOfQuery,
  handle: (req, ctx) => {
    const instance = req.url.pathname;
    const sim = opportunityFor(ctx, req.credential, req.params.id ?? '', instance);
    if (sim instanceof Response) return sim;
    const recorded = ctx.recordings.byKey(getKey(req.credential, instance));
    if (recorded === undefined)
      return problem(501, 'not-implemented', FIT_NOT_RECORDED, { instance, simulated: true });
    const fit =
      recorded.status === 200
        ? ctx.recordings.read(req.credential, instance, opportunityFit)
        : undefined;
    // One date was recorded: the fit as of any other is outside the preview.
    if (fit !== undefined && req.query.asOf !== undefined && req.query.asOf !== fit.asOf)
      return problem(404, 'not-found', 'This request is outside the recorded preview', {
        instance,
      });
    return new Response(recorded.text, {
      status: recorded.status,
      headers: { 'content-type': recorded.contentType, 'x-request-id': 'preview' },
    });
  },
});

/** The terms a new deal was given, each with where it was read. */
function offerGiven(body: OpportunityCreateBody, on: string): DealOffer {
  const from = body.termsFrom ?? null;
  return {
    strategy: body.strategy ?? null,
    roundSize: body.roundSize ?? null,
    offeredAmount: body.offeredAmount ?? null,
    offeredFee: body.offeredFee ?? null,
    offeredCarry: body.offeredCarry ?? null,
    offeredCostShare: body.offeredCostShare ?? null,
    termsFrom: from,
    sources: OFFER_TERMS.filter((term) => body[term] !== undefined).map((term) => ({
      term,
      from,
      fileName: null,
      sheet: null,
      row: null,
      on,
    })),
  };
}

/** POST /api/v1/opportunities (deal team): a new deal at the stage it stands at, led by the creator or whom they name, with its first stage history row. */
export const createOpportunityRoute = defineSimRoute({
  method: 'POST',
  path: '/api/v1/opportunities',
  what: 'opportunity',
  body: opportunityCreateBody,
  idempotent: true,
  handle: (req, ctx) => {
    const instance = req.url.pathname;
    const body = req.body;
    for (const path of ['targetCommitment', 'roundSize', 'offeredAmount'] as const)
      if (tooManyDecimals(body[path]))
        return validation(instance, path, 'At most two decimal places');
    for (const [path, code] of [
      ['dealType', body.dealType],
      ['sector', body.sector],
      ['geography', body.geography],
      ['strategy', body.strategy],
    ] as const) {
      if (code !== undefined && !knownCode(ctx, req.credential, code))
        return validation(instance, path, 'Unknown code');
    }
    const sponsors = ctx.recordings.read(req.credential, '/api/v1/sponsors?limit=200', sponsorPage);
    const sponsor = sponsors?.items.find((s) => s.id === body.sponsorId);
    if (sponsors !== undefined && sponsor === undefined)
      return validation(instance, 'sponsorId', 'Unknown sponsor');
    const fund =
      body.sponsorFundId === undefined
        ? undefined
        : ctx.book?.sponsorFunds.find((f) => f.id === body.sponsorFundId);
    if (body.sponsorFundId !== undefined && ctx.book !== null && fund?.sponsorId !== body.sponsorId)
      return validation(instance, 'sponsorFundId', 'Not a fund of the sponsor');
    const { previousFundId = null } = body;
    const previous = ctx.book?.sponsorFunds.find((f) => f.id === previousFundId);
    if (previousFundId !== null && ctx.book !== null && previous?.sponsorId !== body.sponsorId)
      return validation(instance, 'previousFundId', 'Not a fund of the sponsor');
    const lead = ctx.recordings.users.find((u) => u.userId === body.ownerId);
    if (body.ownerId !== undefined && lead === undefined)
      return validation(instance, 'ownerId', 'Unknown user');
    const stage = body.stage ?? 'Sourced';
    if (!isDealEntryStage(stage)) return precondition(instance, dealEntryRefusal(stage));
    const { reason, ...entered } = dealEntry(stage, body.note ?? null);
    const now = ctx.env.now();
    const today = dayOf(now);
    const row: OpportunityRow = {
      id: ctx.env.newId(),
      name: body.name,
      companyName: body.companyName,
      sponsor: { id: body.sponsorId, name: sponsor?.name ?? NOT_VISIBLE },
      sponsorFund:
        body.sponsorFundId === undefined
          ? null
          : { id: body.sponsorFundId, name: fund?.name ?? NOT_VISIBLE },
      dealType: body.dealType,
      sector: body.sector ?? null,
      geography: body.geography ?? null,
      stage,
      owner: lead === undefined ? personOf(req.actor) : { id: lead.userId, name: lead.displayName },
      receivedDate: body.receivedDate,
      targetCommitment: body.targetCommitment ?? null,
      currency: body.currency ?? BOOK_CURRENCY,
      // The first stage history row is written with the deal, today.
      stageEnteredOn: today,
      broughtIn: stage !== 'Sourced',
      daysInStage: 0,
      passReasonCode: entered.passReasonCode,
      investmentId: null,
      rowVersion: 1,
      answerBy: body.answerBy ?? null,
      expectedClose: body.expectedClose ?? null,
      nextStep: body.nextStep ?? null,
      parkedUntil: body.parkedUntil ?? null,
      due: null,
      outcome: entered.outcome,
      decidedOn: null,
    };
    row.due = dueOf(ctx, row, 'created', null);
    const sim: SimOpportunity = {
      row,
      source: body.source ?? null,
      passNote: entered.passNote,
      stageHistory: [
        {
          fromStage: null,
          toStage: stage,
          command: 'create',
          reason,
          changedBy: personOf(req.actor),
          changedAt: now,
        },
      ],
      tasks: [],
      decisions: [],
      allocations: [],
      recordedTotals: null,
      closingId: null,
      positions: [],
      order: { count: 1, history: [eventKey(1)], tasks: new Map(), decisions: new Map() },
      said: { ...nothingSaid(), given: { offer: offerGiven(body, today), previousFundId } },
      origin: 'created',
      changed: true,
    };
    if (stage === 'Diligence') createTemplateTasks(ctx, sim);
    ensureOpportunities(ctx.state, ctx.recordings).set(row.id, sim);
    recordActivity(ctx, req.actor, {
      action: 'opportunity.create',
      entity: 'opportunity',
      entityId: row.id,
      reason,
      from: null,
      to: stage,
    });
    return answer(ctx, req.actor, sim, 201);
  },
});

/** The template tasks of the deal type, created when the deal has none yet; the deal lead owns them. */
function createTemplateTasks(ctx: SimContext, sim: SimOpportunity): number {
  if (sim.tasks.length > 0) return 0;
  const template = diligenceTemplateFor(templatesOf(ctx), sim.row.dealType);
  // The template tasks are written together, with the stage change that creates them.
  const at = nextEventKey(sim.order);
  for (const t of template) {
    const id = ctx.env.newId();
    sim.tasks.push({
      id,
      workstream: t.workstream,
      title: t.title,
      owner: sim.row.owner,
      dueDate: null,
      status: 'open',
      requiredForIc: t.requiredForIc,
      evidenceDocumentId: null,
      waivedReason: null,
      isBackgroundCheck: false,
      comments: 0,
    });
    sim.order.tasks.set(id, at);
  }
  return template.length;
}

/** The highest INV-nnnn on record, across the book, every recorded list and the positions created this session. */
function highestInvestmentNumber(ctx: SimContext): number {
  let highest = 0;
  const note = (n: string): void => {
    const m = /^INV-(\d+)$/.exec(n);
    if (m !== null) highest = Math.max(highest, Number(m[1]));
  };
  for (const i of ctx.book?.investments ?? []) note(i.investmentNumber);
  for (const query of ['limit=200', 'active=false&limit=200', 'active=true&limit=200']) {
    const page = readAny(ctx.recordings, `/api/v1/investments?${query}`, investmentPage);
    for (const i of page?.items ?? []) note(i.investmentNumber);
  }
  for (const s of ctx.state.investments.values()) note(s.detail.investmentNumber);
  return highest;
}

/**
 * Closing to Closed: a position for each vehicle that received something of the deal, by vehicle
 * name, from the deal as captured (docs/04 M5 AC: data captured once), its entry date the
 * closing's close date. The closing is stamped with the largest (a write to the closing row, so
 * its row version moves). The one-pager's figures stay null: no flow or mark is on record yet, and
 * nothing is invented (rule 10). Each position sits behind the walls of its deal
 * (createdInvestmentVisible).
 */
function convert(
  ctx: SimContext,
  actor: SimActor,
  sim: SimOpportunity,
  closing: SimClosing,
  instance: string,
): DealPosition[] | Response {
  const shares = vehicleShares(sim.allocations);
  const largest = largestShare(shares);
  if (largest === undefined)
    return precondition(
      instance,
      'no vehicle received anything of this deal, so there is no position to open (M22)',
    );
  const companyId = ctx.env.newId();
  const highest = highestInvestmentNumber(ctx);
  const positions = shares.map(({ vehicle, amount }, i): DealPosition => {
    const detail: InvestmentDetail = {
      id: ctx.env.newId(),
      investmentNumber: `INV-${String(highest + 1 + i).padStart(4, '0')}`,
      companyName: sim.row.companyName,
      sponsorId: sim.row.sponsor.id,
      sponsorName: sim.row.sponsor.name,
      sponsorFundName: sim.row.sponsorFund?.name ?? null,
      vehicleId: vehicle.id,
      vehicleName: vehicle.name,
      dealType: sim.row.dealType,
      sector: sim.row.sector,
      geography: sim.row.geography,
      // An opportunity records no head office; the new position has none until someone records it.
      hq: null,
      vintage: Number(closing.closeDate.slice(0, 4)),
      entryDate: closing.closeDate,
      entryDateKnown: true,
      exitDate: null,
      isActive: true,
      holdingPeriodYears: null,
      invested: null,
      distributions: null,
      // Nothing is paid in yet, which is known: no payment is missing.
      payments: 'dated',
      stated: null,
      nav: null,
      navDate: null,
      reported: null,
      grossMoic: null,
      grossIrr: null,
      irrFlag: 'no_valuation',
      // The commitment a deal into a fund becomes is not simulated, so none is linked here.
      commitmentId: null,
      // As the API answers it: the strategy of the fund, for a fund commitment's position only.
      fundStrategy:
        sim.row.dealType === FUND_COMMITMENT_DEAL_TYPE
          ? (ctx.book?.sponsorFunds.find((f) => f.id === sim.row.sponsorFund?.id)?.strategy ?? null)
          : null,
      calcVersion: 'preview',
      companyId,
      sponsorFundId: sim.row.sponsorFund?.id ?? null,
      closeDate: closing.closeDate,
      opportunityId: sim.row.id,
      closingId: closing.id,
      companyDescription: null,
      latestPeriodEnd: null,
      cashFlows: [],
      valuations: [],
      credit: null,
      operating: null,
      statements: [],
      // The preview takes no class of shares in, so it does not say whether there are any.
      heldAs: null,
    };
    ctx.state.investments.set(detail.id, {
      detail,
      opportunityId: sim.row.id,
      closingId: closing.id,
    });
    if (vehicle.id === largest.vehicle.id) closing.investmentId = detail.id;
    recordActivity(ctx, actor, {
      action: 'investment.create',
      entity: 'investment',
      entityId: detail.id,
      reason: null,
      from: null,
      to: 'active',
    });
    return {
      investmentId: detail.id,
      investmentNumber: detail.investmentNumber,
      commitmentId: null,
      vehicle,
      amount,
      hasPayments: false,
      hasValue: false,
    };
  });
  closing.rowVersion += 1;
  closing.changed = true;
  return positions;
}

/**
 * POST /api/v1/opportunities/{id}/commands: advance through the gates, pass with a reason code,
 * reopen with a reason; Approved to Closing opens the closing record (or rewrites the one a
 * reopened deal already has and returns it to Open), Closing to Closed converts the deal once
 * operations confirmed the closing.
 */
export const opportunityCommandRoute = defineSimRoute({
  method: 'POST',
  path: '/api/v1/opportunities/{id}/commands',
  what: 'command',
  body: opportunityCommandBody,
  idempotent: true,
  handle: (req, ctx) => {
    const instance = req.url.pathname;
    const body = req.body;
    if (body.command === 'advance' && tooManyDecimals(body.commitmentAmount))
      return validation(instance, 'commitmentAmount', 'At most two decimal places');
    const sim = opportunityFor(ctx, req.credential, req.params.id ?? '', instance);
    if (sim instanceof Response) return sim;
    const stale = staleIfMatch(req.headers, sim.row.rowVersion, instance);
    if (stale !== null) return stale;
    const from = sim.row.stage;
    const closings = ensureClosings(ctx.state, ctx.recordings);
    const closing = sim.closingId === null ? undefined : closings.get(sim.closingId);
    const gates = gatesOf(ctx, sim, req.actor);
    const reason = body.command === 'pass' ? body.note : body.reason;
    const result = attempt(dealStageMachine, from, body.command, {
      actorId: req.actor.userId,
      actorRoles: req.actor.roles,
      ...(reason !== undefined ? { reason } : {}),
      record: {
        requiredTasksDone: gates.diligence.ok,
        conflictCleared: gates.conflict.ok,
        icDecisionRecorded: gates.icDecision.ok,
        closingChecklistComplete: gates.closing.checklistComplete,
        allocationTiedOut: gates.closing.allocationTiedOut,
        closingRecordReady:
          body.command === 'advance' &&
          body.closeDate !== undefined &&
          body.commitmentAmount !== undefined,
        ...(body.command === 'pass' ? { passReasonCode: body.passReasonCode } : {}),
      },
    });
    if (!result.ok) return workflowProblem(result, { instance, simulated: true });
    const to = result.to;
    if (body.command === 'advance' && gates.fundCommitment?.ok === false)
      return precondition(instance, gates.fundCommitment.reason ?? '');

    const next: OpportunityRow = {
      ...sim.row,
      stage: to,
      stageEnteredOn: dayOf(ctx.env.now()),
      broughtIn: false,
      daysInStage: 0,
      rowVersion: sim.row.rowVersion + 1,
    };
    let passNote = sim.passNote;
    if (body.command === 'pass') {
      if (!knownCode(ctx, req.credential, body.passReasonCode))
        return validation(instance, 'passReasonCode', 'Unknown code');
      next.passReasonCode = body.passReasonCode;
      passNote = body.note ?? null;
    } else if (body.command === 'reopen') {
      next.passReasonCode = null;
      passNote = null;
      // The answer a deal was brought in with is taken back, and a conflict is looked for anew.
      next.outcome = null;
      next.decidedOn = null;
      sim.said.conflict = null;
    } else if (from === 'Approved' && to === 'Closing') {
      if (body.closeDate === undefined || body.commitmentAmount === undefined)
        return precondition(instance, 'a close date and commitment are required to open closing');
      if (closing !== undefined) {
        // A deal that reaches Closing again keeps the record it had, with the new date and
        // commitment. A confirmation given for the old ones does not carry over: a confirmed
        // closing returns to Open through closingMachine, as the system step its reopen row
        // names, so operations confirm again; the checklist items stay as they are.
        const before = closing.state;
        if (before === 'OpsConfirmed') {
          const moved = attempt(closingMachine, before, 'reopen', {
            actorId: req.actor.userId,
            actorRoles: ['service'],
            reason: CLOSING_REENTERED_REASON,
            record: {},
          });
          if (!moved.ok) return workflowProblem(moved, { instance, simulated: true });
          closing.state = moved.to;
          closing.opsConfirmedBy = null;
          closing.opsConfirmedAt = null;
        }
        closing.closeDate = body.closeDate;
        closing.commitmentAmount = body.commitmentAmount;
        closing.rowVersion += 1;
        closing.changed = true;
        recordActivity(ctx, req.actor, {
          action: 'closing.reuse',
          entity: 'closing',
          entityId: closing.id,
          reason: closing.state === before ? null : CLOSING_REENTERED_REASON,
          from: before,
          to: closing.state,
        });
      } else {
        const opened: SimClosing = {
          id: ctx.env.newId(),
          opportunityId: sim.row.id,
          investmentId: null,
          closeDate: body.closeDate,
          commitmentAmount: body.commitmentAmount,
          currency: sim.row.currency,
          state: 'Open',
          opsConfirmedBy: null,
          opsConfirmedAt: null,
          items: checklistOf(ctx).items.map((i) => ({
            id: ctx.env.newId(),
            itemCode: i.code,
            label: i.label,
            required: i.required,
            documentId: null,
            status: 'open',
            waivedReason: null,
            signedBy: null,
            signedOn: null,
          })),
          legalTerms: [],
          allocations: [],
          rowVersion: 1,
          origin: 'created',
          changed: true,
        };
        closings.set(opened.id, opened);
        sim.closingId = opened.id;
        recordActivity(ctx, req.actor, {
          action: 'closing.open',
          entity: 'closing',
          entityId: opened.id,
          reason: null,
          from: null,
          to: 'Open',
        });
      }
    } else if (from === 'Closing' && to === 'Closed') {
      if (closing?.state !== 'OpsConfirmed')
        return precondition(instance, CLOSING_NOT_CONFIRMED_REFUSAL);
      const opened = convert(ctx, req.actor, sim, closing, instance);
      if (opened instanceof Response) return opened;
      sim.positions = opened;
      next.investmentId = closing.investmentId;
    }
    if (to === 'Diligence') createTemplateTasks(ctx, sim);

    const closes = sim.closingId === null ? undefined : closings.get(sim.closingId);
    next.due = dueOf(ctx, next, sim.origin, closes?.closeDate ?? null);
    sim.row = next;
    sim.passNote = passNote;
    sim.stageHistory.push({
      fromStage: from,
      toStage: to,
      command: body.command,
      reason: reason ?? null,
      changedBy: personOf(req.actor),
      changedAt: ctx.env.now(),
    });
    sim.order.history.push(nextEventKey(sim.order));
    sim.changed = true;
    recordActivity(ctx, req.actor, {
      action: `opportunity.${body.command}`,
      entity: 'opportunity',
      entityId: sim.row.id,
      reason: reason ?? null,
      from,
      to,
    });
    return answer(ctx, req.actor, sim);
  },
});

/** POST /api/v1/opportunities/{id}/diligence-tasks (deal team): a task beside the template ones. */
export const createDiligenceTaskRoute = defineSimRoute({
  method: 'POST',
  path: '/api/v1/opportunities/{id}/diligence-tasks',
  what: 'task',
  body: diligenceTaskCreateBody,
  idempotent: true,
  handle: (req, ctx) => {
    const instance = req.url.pathname;
    const sim = opportunityFor(ctx, req.credential, req.params.id ?? '', instance);
    if (sim instanceof Response) return sim;
    const body = req.body;
    if (!knownCode(ctx, req.credential, body.workstream))
      return validation(instance, 'workstream', 'Unknown code');
    const owner =
      body.ownerId === undefined
        ? undefined
        : ctx.recordings.users.find((u) => u.userId === body.ownerId);
    if (body.ownerId !== undefined && owner === undefined)
      return validation(instance, 'ownerId', 'Unknown user');
    const task: DiligenceTask = {
      id: ctx.env.newId(),
      workstream: body.workstream,
      title: body.title,
      owner: owner === undefined ? null : { id: owner.userId, name: owner.displayName },
      dueDate: body.dueDate ?? null,
      status: 'open',
      requiredForIc: body.requiredForIc,
      evidenceDocumentId: null,
      waivedReason: null,
      isBackgroundCheck: false,
      comments: 0,
    };
    sim.tasks.push(task);
    sim.order.tasks.set(task.id, nextEventKey(sim.order));
    sim.changed = true;
    recordActivity(ctx, req.actor, {
      action: 'diligence_task.create',
      entity: 'diligence_task',
      entityId: task.id,
      reason: null,
      from: null,
      to: 'open',
    });
    return answer(ctx, req.actor, sim, 201);
  },
});

/** POST /api/v1/opportunities/{id}/diligence-tasks/{taskId}/commands: complete (evidence optional), waive (reason) or reopen a task. */
export const diligenceTaskCommandRoute = defineSimRoute({
  method: 'POST',
  path: '/api/v1/opportunities/{id}/diligence-tasks/{taskId}/commands',
  what: 'command',
  body: diligenceTaskCommandBody,
  idempotent: true,
  handle: (req, ctx) => {
    const instance = req.url.pathname;
    const sim = opportunityFor(ctx, req.credential, req.params.id ?? '', instance);
    if (sim instanceof Response) return sim;
    const taskId = req.params.taskId ?? '';
    const task = UUID.test(taskId) ? sim.tasks.find((t) => t.id === taskId) : undefined;
    if (task === undefined)
      return problem(404, 'not-found', TASK_NOT_FOUND, { instance, simulated: true });
    if (task.isBackgroundCheck) return precondition(instance, BACKGROUND_TASK_REFUSAL);
    const body = req.body;
    const move = TASK_MOVES[body.command];
    if (!move.from.includes(task.status))
      return problem(
        409,
        'workflow-transition',
        `diligence task: ${body.command} is not allowed from ${task.status}`,
        { instance, simulated: true },
      );
    if (body.command === 'complete' && body.evidenceDocumentId !== undefined) {
      const refusal = documentRefusal(ctx, req.credential, body.evidenceDocumentId, sim.row.id);
      if (refusal !== null) return precondition(instance, `evidenceDocumentId: ${refusal}`);
      task.evidenceDocumentId = body.evidenceDocumentId;
    }
    if (body.command === 'assign') {
      const owner = ctx.recordings.users.find((u) => u.userId === body.ownerId);
      if (typeof body.ownerId === 'string' && owner === undefined)
        return validation(instance, 'ownerId', 'Unknown user');
      if (body.ownerId !== undefined)
        task.owner = owner === undefined ? null : { id: owner.userId, name: owner.displayName };
      if (body.dueDate !== undefined) task.dueDate = body.dueDate;
    }
    const before = task.status;
    task.status = move.to;
    task.waivedReason = body.command === 'waive' ? body.reason : null;
    sim.order.tasks.set(task.id, nextEventKey(sim.order));
    sim.changed = true;
    recordActivity(ctx, req.actor, {
      action: `diligence_task.${body.command}`,
      entity: 'diligence_task',
      entityId: task.id,
      reason: body.command === 'waive' ? body.reason : null,
      from: before,
      to: move.to,
    });
    return answer(ctx, req.actor, sim);
  },
});

/** A condition as it was given: its words, and who sees to it by when, where somebody said so. */
const conditionOf = (
  given: IcConditionInput,
): { text: string; ownerId?: string | undefined; dueDate?: string | undefined } =>
  typeof given === 'string' ? { text: given } : given;

/**
 * POST /api/v1/opportunities/{id}/ic-decisions (approver): the committee's decision while the deal
 * is at IC; one per date, and where the team has a committee the one its votes carry, on any date
 * (docs/18 section 4.2). The conditions of an approval become open diligence tasks with it.
 */
export const icDecisionRoute = defineSimRoute({
  method: 'POST',
  path: '/api/v1/opportunities/{id}/ic-decisions',
  what: 'decision',
  body: icDecisionBody,
  idempotent: true,
  handle: (req, ctx) => {
    const instance = req.url.pathname;
    const sim = opportunityFor(ctx, req.credential, req.params.id ?? '', instance);
    if (sim instanceof Response) return sim;
    const body = req.body;
    if (sim.row.stage !== 'IC')
      return precondition(
        instance,
        'an IC decision is recorded while the deal is at IC (docs/18 section 4)',
      );
    if (body.decisionDate > dayOf(ctx.env.now()))
      return validation(instance, 'decisionDate', DECISION_TO_COME_REFUSAL);
    if (tooManyDecimals(body.amount))
      return validation(instance, 'amount', 'At most two decimal places');
    const round = voteRoundOf(ctx, req.credential, sim);
    if (round !== null) {
      const says = decisionRefusal(round.rule, round.tally, body.decision);
      const result = attempt(
        voteRoundMachine,
        round.isDecided ? 'Decided' : 'Voting',
        body.decision === 'deferred' ? 'defer' : 'decide',
        {
          actorId: req.actor.userId,
          actorRoles: req.actor.roles,
          record: { votesCarry: says === null, votesSay: says },
        },
      );
      if (!result.ok) return workflowProblem(result, { instance, simulated: true });
    }
    const conditions = body.conditions.map(conditionOf);
    const isSameDay = ({ id, decisionDate }: IcDecision): boolean =>
      decisionDate === body.decisionDate && !sim.said.decided.has(id);
    if (round === null && sim.decisions.some(isSameDay))
      return problem(
        409,
        'conflict',
        'a decision is already recorded for that date; a decision on another date supersedes it',
        { instance, simulated: true },
      );
    if (body.memoDocumentId !== undefined) {
      const refusal = documentRefusal(ctx, req.credential, body.memoDocumentId, sim.row.id);
      if (refusal !== null) return precondition(instance, `memoDocumentId: ${refusal}`);
    }
    const decision = {
      id: ctx.env.newId(),
      decisionDate: body.decisionDate,
      decision: body.decision,
      amount: body.amount ?? null,
      conditions: conditions.map((c) => c.text),
      memoDocumentId: body.memoDocumentId ?? null,
      recordedBy: personOf(req.actor),
    };
    sim.decisions = [decision, ...sim.decisions];
    sim.order.decisions.set(decision.id, nextEventKey(sim.order));
    if (round !== null) {
      const { for: ayes, against, abstain, aside } = round.tally;
      sim.said.decided.set(decision.id, { for: ayes, against, abstain, aside });
    }
    sim.decisions = decisionsInOrder(sim);
    sim.changed = true;
    recordActivity(ctx, req.actor, {
      action: 'ic_decision.record',
      entity: 'ic_decision',
      entityId: decision.id,
      reason: null,
      from: null,
      to: body.decision,
    });
    // The conditions of an approval become open tasks of whoever they name, else of the deal lead,
    // once only, by the rule the API follows (icConditionTasks, decision 0033); each is recorded as
    // a task created.
    const made = icConditionTasks(
      decision,
      sim.tasks.map((t) => t.title),
      IC_CONDITION_TASK,
    );
    for (const { title, condition } of made) {
      const { ownerId, dueDate } = conditions[condition] ?? {};
      const owner = ctx.recordings.users.find((u) => u.userId === ownerId);
      const task: DiligenceTask = {
        id: ctx.env.newId(),
        workstream: IC_CONDITION_TASK.workstream,
        title,
        owner: owner === undefined ? sim.row.owner : { id: owner.userId, name: owner.displayName },
        dueDate: dueDate ?? null,
        status: 'open',
        requiredForIc: false,
        evidenceDocumentId: null,
        waivedReason: null,
        isBackgroundCheck: false,
        comments: 0,
      };
      sim.tasks.push(task);
      sim.order.tasks.set(task.id, nextEventKey(sim.order));
      recordActivity(ctx, req.actor, {
        action: 'diligence_task.create',
        entity: 'diligence_task',
        entityId: task.id,
        reason: null,
        from: null,
        to: 'open',
      });
    }
    return answer(ctx, req.actor, sim, 201);
  },
});

/**
 * PUT /api/v1/opportunities/{id}/allocations (deal team, operations): the whole list at once;
 * fixed once the deal is Closed, and refused while its closing is confirmed (the lines are what
 * operations confirmed, until the closing returns to Open).
 */
export const putAllocationsRoute = defineSimRoute({
  method: 'PUT',
  path: '/api/v1/opportunities/{id}/allocations',
  what: 'allocations',
  body: allocationsPutBody,
  idempotent: true,
  handle: (req, ctx) => {
    const instance = req.url.pathname;
    const sim = opportunityFor(ctx, req.credential, req.params.id ?? '', instance);
    if (sim instanceof Response) return sim;
    if (sim.row.stage === 'Closed') return precondition(instance, ALLOCATIONS_FIXED_REFUSAL);
    const closing =
      sim.closingId === null
        ? undefined
        : ensureClosings(ctx.state, ctx.recordings).get(sim.closingId);
    if (closing?.state === 'OpsConfirmed') return closingConfirmed(instance);
    const shares = sim.said.splits.find((s) => s.state === 'Approved')?.lines;
    const off =
      shares === undefined
        ? null
        : offSplitRefusal(
            shares.map((s) => ({
              vehicleId: s.vehicle.id,
              name: s.vehicle.name,
              amount: s.amount,
            })),
            req.body.allocations,
          );
    if (off !== null) return precondition(instance, off);
    const vehicles = ctx.recordings.read(req.credential, '/api/v1/vehicles', vehicleList)?.items;
    const clients = ctx.recordings.read(req.credential, '/api/v1/clients', clientList)?.items;
    const seen = new Set<string>();
    const lines: AllocationRow[] = [];
    for (const [i, line] of req.body.allocations.entries()) {
      const clientId = line.clientId ?? null;
      const key = `${line.vehicleId}|${clientId ?? ''}`;
      if (seen.has(key))
        return validation(instance, `allocations.${i}`, 'A vehicle and client may appear once');
      seen.add(key);
      if (tooManyDecimals(line.requested))
        return validation(instance, `allocations.${i}.requested`, 'At most two decimal places');
      if (tooManyDecimals(line.received))
        return validation(instance, `allocations.${i}.received`, 'At most two decimal places');
      const vehicle = vehicles?.find((v) => v.id === line.vehicleId);
      if (vehicles !== undefined && vehicle === undefined)
        return validation(instance, `allocations.${i}.vehicleId`, 'Unknown vehicle');
      const client = clientId === null ? undefined : clients?.find((c) => c.id === clientId);
      lines.push({
        id: ctx.env.newId(),
        vehicle: { id: line.vehicleId, name: vehicle?.name ?? NOT_VISIBLE },
        client: clientId === null ? null : { id: clientId, name: client?.name ?? NOT_VISIBLE },
        requested: line.requested,
        received: line.received ?? null,
      });
    }
    // Lines read by vehicle name, then client, as the API orders them.
    sim.allocations = lines.sort(
      (a, b) =>
        byText(a.vehicle.name, b.vehicle.name) || byText(a.client?.id ?? '', b.client?.id ?? ''),
    );
    // The writers read every line (the deal team and operations read every client), so the list
    // now held is every line of the deal: the totals are its own from here on, not the recorded ones.
    sim.recordedTotals = null;
    sim.changed = true;
    recordActivity(ctx, req.actor, {
      action: 'opportunity.allocations.replace',
      entity: 'opportunity',
      entityId: sim.row.id,
      reason: null,
      from: null,
      to: null,
      details: { lines: lines.length },
    });
    return answer(ctx, req.actor, sim);
  },
});

/**
 * GET /api/v1/investments/{id}: the one-pager of a position a simulated close created this
 * session, built from the conversion and 404 outside the walls of the deal it came from (the API
 * carries the deal's walls to the position); every other position answers from the credential's
 * own recording with this session's overlays, as the shim would, so a wall still hides what it
 * hid and a request outside the recordings is still logged as a miss.
 */
export const investmentDetailRoute = defineSimRoute({
  method: 'GET',
  path: '/api/v1/investments/{id}',
  what: 'query',
  body: null,
  query: asOfQuery,
  handle: (req, ctx) => {
    const id = req.params.id ?? '';
    const created = ctx.state.investments.get(id);
    if (created !== undefined) {
      if (!createdInvestmentVisible(ctx.state, ctx.recordings, req.credential, created))
        return problem(404, 'not-found', 'Investment not found', {
          instance: req.url.pathname,
          simulated: true,
        });
      return jsonResponse(200, investmentDetail.parse(created.detail), { simulated: true });
    }
    const key = `${req.credential}|GET ${req.url.pathname}${req.url.search}`;
    const recorded = ctx.recordings.byKey(key);
    if (recorded === undefined) {
      recordMiss(key);
      return problem(404, 'not-found', 'This request is outside the recorded preview', {
        instance: req.url.pathname,
      });
    }
    const text =
      recorded.status === 200
        ? overlayRecordedBody(req.url, recorded.text, {
            credential: req.credential,
            recordings: ctx.recordings,
            state: ctx.state,
          })
        : recorded.text;
    return new Response(text, {
      status: recorded.status,
      headers: { 'content-type': recorded.contentType, 'x-request-id': 'preview' },
    });
  },
});
