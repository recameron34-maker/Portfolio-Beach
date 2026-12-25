import definitions from '../../../../../config/definitions.json';
import { D } from '@pb/calc';
import {
  asOfQuery,
  clientList,
  closingConfirmBody,
  closingMonthQuery,
  committeeBody,
  decisionQuery,
  offerLogQuery,
  seesAllClients,
  sponsorPage,
} from '@pb/contracts';
import type {
  ClosingMonth,
  ClosingMonthRow,
  ComingBackList,
  Committee,
  DecisionList,
  DecisionRow,
  OfferRow,
  Person,
} from '@pb/contracts';
import {
  CLOSING_NOT_IN_FORCE_REFUSAL,
  DEAL_TAKEN,
  closesByClosing,
  closingsOfMonth,
  confirmationStands,
  daysToAnswer,
  findDecisions,
  fundsComingBack,
  isLiveStage,
  logOffers,
  quorumAbove,
  raiseWhen,
  vehiclesTakingPart,
} from '@pb/workflows';
import { BOOK_CURRENCY } from '../../lib/currency-words.js';
import { dayOf } from '../../lib/day.js';
import { jsonResponse, problem } from '../problems.js';
import { ensureClosings, ensureOpportunities, readFullest } from '../state.js';
import type { SimActor, SimOpportunity } from '../state.js';
import { closingVisibleTo, linesShownTo, totalsOfOpportunity } from './closings.js';
import { decodeCursor, defineSimRoute, encodeCursor, personOf, recordActivity } from './common.js';
import type { SimContext } from './common.js';
import {
  COMING_BACK_PATH,
  answersOf,
  byText,
  committeeOf,
  isFundDeal,
  lastDecisions,
  saidOfFunds,
  sponsorOf,
  tooManyDecimals,
  validation,
} from './deal-record.js';
import type { SimAnswer } from './deal-record.js';
import { named, peopleOf } from './tasks.js';

/**
 * What is learned from all the deals together, simulated the way apps/api/src/deals serves it
 * (docs/04 M5 and M8, decision 0041 D33): the log of offers, every decision, the funds that come
 * back, who sits on the committee and the closings of a month. Each list holds the deals the
 * credential may see, as they stand in this session, and says nothing of any other.
 */

const { pipeline } = definitions;
const today = (ctx: SimContext): string => dayOf(ctx.env.now());

/* ---- What each sponsor offered ---- */

/** The clients behind each vehicle, by the recording that shows the most of them. */
function clientsByVehicle(ctx: SimContext): Map<string, Set<string>> {
  const all = readFullest(ctx.recordings, '/api/v1/clients', clientList, (l) => -l.items.length);
  const out = new Map<string, Set<string>>();
  for (const client of all?.items ?? [])
    for (const { vehicleId } of client.vehicles)
      out.set(vehicleId, (out.get(vehicleId) ?? new Set()).add(client.id));
  return out;
}

function offerRowOf(
  ctx: SimContext,
  actor: SimActor,
  behind: ReadonlyMap<string, ReadonlySet<string>>,
  names: ReadonlyMap<string, string>,
  { sim, answer, answeredOn }: SimAnswer,
): OfferRow {
  const { row } = sim;
  const totals = totalsOfOpportunity(sim);
  const tookPart = (l: SimOpportunity['allocations'][number]): boolean =>
    l.received === null || D(l.received).gt(0);
  const lines = answer === 'taken' ? sim.allocations.filter(tookPart) : [];
  const clients = new Set([
    ...lines.flatMap((l) => l.client?.id ?? []),
    ...lines.flatMap((l) => [...(behind.get(l.vehicle.id) ?? [])]),
  ]);
  const shown = new Map(
    linesShownTo(actor, lines).flatMap((l) =>
      l.client === null ? [] : [[l.client.id, l.client.name] as const],
    ),
  );
  const known = [...clients].flatMap((id) => {
    const name = names.get(id) ?? shown.get(id);
    return name === undefined ? [] : [{ id, name }];
  });
  const hasLines = totals.lines > 0;
  return {
    opportunityId: row.id,
    name: row.name,
    companyName: row.companyName,
    sponsor: row.sponsor,
    dealType: row.dealType,
    offeredOn: row.receivedDate,
    answer,
    answeredOn,
    days: daysToAnswer(row.receivedDate, answeredOn),
    passReasonCode: row.passReasonCode,
    passNote: sim.passNote,
    currency: row.currency,
    offered: sim.said.given?.offer.offeredAmount ?? null,
    asked: hasLines ? totals.requested : null,
    received: hasLines && totals.missingReceived === 0 ? totals.received : null,
    clients: known.sort((a, b) => byText(a.name, b.name)),
    hasOtherClients: known.length < clients.size,
    followUp: sim.said.followUps[0] ?? null,
  };
}

/** GET /api/v1/deals/offers: what each sponsor offered and what we answered. */
export const offersRoute = defineSimRoute({
  method: 'GET',
  path: '/api/v1/deals/offers',
  what: 'query',
  body: null,
  query: offerLogQuery,
  handle: ({ actor, credential, query }, ctx) => {
    const { sponsorId, from, to } = query;
    const behind = clientsByVehicle(ctx);
    const own = ctx.recordings.read(credential, '/api/v1/clients', clientList)?.items ?? [];
    const names = new Map(
      own
        .filter((c) => seesAllClients(actor.roles) || (actor.clientIds ?? []).includes(c.id))
        .map((c) => [c.id, c.name]),
    );
    const items = answersOf(ctx, credential)
      .filter(
        ({ sim: { row } }) =>
          (sponsorId === undefined || row.sponsor.id === sponsorId) &&
          (from === undefined || row.receivedDate >= from) &&
          (to === undefined || row.receivedDate <= to),
      )
      .map((answer) => offerRowOf(ctx, actor, behind, names, answer));
    return jsonResponse(200, logOffers(items), { simulated: true });
  },
});

/* ---- Every decision ---- */

/** An id for a pass, which the recordings do not number: the deal's own, with the place of the move in its last digits. */
const passId = (dealId: string, at: number): string =>
  `${dealId.slice(0, 24)}${at.toString(16).padStart(4, '0')}${dealId.slice(28)}`;

function decisionsOf({ sim }: SimAnswer): DecisionRow[] {
  const { row } = sim;
  const deal = {
    opportunityId: row.id,
    dealName: row.name,
    companyName: row.companyName,
    sponsor: row.sponsor,
    dealType: row.dealType,
    currency: row.currency,
  };
  const passes = sim.stageHistory
    .map((move, at) => ({ move, at }))
    .filter(({ move }) => move.command === 'pass');
  const last = passes[passes.length - 1];
  return [
    ...sim.decisions.map((d) => ({
      ...deal,
      id: d.id,
      decision: d.decision,
      decidedOn: d.decisionDate,
      recordedOn: null,
      by: d.recordedBy,
      amount: d.amount,
      conditions: d.conditions,
      passReasonCode: null,
      note: null,
      votes: sim.said.decided.get(d.id) ?? null,
    })),
    ...passes.map((pass) => {
      // The reason of a deal that is passed now belongs to its last pass.
      const isNow = row.stage === 'Passed' && pass === last;
      return {
        ...deal,
        id: passId(row.id, pass.at),
        decision: 'passed' as const,
        decidedOn: dayOf(pass.move.changedAt),
        recordedOn: null,
        by: pass.move.changedBy,
        amount: null,
        conditions: [],
        passReasonCode: isNow ? row.passReasonCode : null,
        note: isNow ? sim.passNote : pass.move.reason,
        votes: null,
      };
    }),
    // A deal brought in finished has its answer from the time before: nobody here gave it.
    ...(row.outcome === null
      ? []
      : [
          {
            ...deal,
            id: row.id,
            decision: row.outcome === DEAL_TAKEN ? ('taken' as const) : ('passed' as const),
            decidedOn: row.decidedOn,
            recordedOn: row.decidedOn === null ? row.stageEnteredOn : null,
            by: null,
            amount: null,
            conditions: [],
            passReasonCode: row.passReasonCode,
            note: sim.passNote,
            votes: null,
          },
        ]),
  ];
}

/** GET /api/v1/deals/decisions: every committee decision and every pass, searched and filtered. */
export const decisionsRoute = defineSimRoute({
  method: 'GET',
  path: '/api/v1/deals/decisions',
  what: 'query',
  body: null,
  query: decisionQuery,
  handle: ({ credential, query, url }, ctx) => {
    const { limit, cursor, ...search } = query;
    // One that cannot be read names no decision, and is refused as such.
    const after = cursor === undefined ? undefined : (decodeCursor(cursor)?.id ?? '');
    const all = answersOf(ctx, credential).flatMap(decisionsOf);
    const found = findDecisions(all, search, { limit, after });
    if (found === null)
      return problem(400, 'validation', 'Invalid cursor', {
        instance: url.pathname,
        simulated: true,
      });
    const { last, ...list } = found;
    const body: DecisionList = {
      ...list,
      nextCursor:
        last === null
          ? null
          : encodeCursor({ at: `${last.decidedOn ?? '1900-01-01'}T00:00:00Z`, id: last.id }),
    };
    return jsonResponse(200, body, { simulated: true });
  },
});

/* ---- The funds that come back ---- */

/** GET /api/v1/deals/coming-back: every fund we are committed to whose manager may raise again. */
export const comingBackRoute = defineSimRoute({
  method: 'GET',
  path: COMING_BACK_PATH,
  what: 'query',
  body: null,
  query: asOfQuery,
  handle: ({ credential, query }, ctx) => {
    const sponsors =
      ctx.recordings
        .read(credential, '/api/v1/sponsors?limit=200', sponsorPage)
        ?.items.flatMap((s) => sponsorOf(ctx, credential, s.id) ?? []) ?? [];
    const answers = answersOf(ctx, credential);
    const last = lastDecisions(answers);
    const saidOf = saidOfFunds(ctx, credential);
    const open = answers
      .map(({ sim }) => sim)
      .filter(({ row }) => isFundDeal(row) && isLiveStage(row.stage))
      .map(({ row, said }) => ({
        id: row.id,
        name: row.name,
        sponsorFundId: row.sponsorFund?.id ?? null,
        previousFundId: said.given?.previousFundId ?? null,
      }));
    const funds = sponsors.flatMap((sponsor) =>
      sponsor.funds.map((fund) => ({
        ...fund,
        ...saidOf(fund.id),
        sponsorId: sponsor.id,
        sponsorName: sponsor.name,
      })),
    );
    const asOf = query.asOf ?? sponsors[0]?.asOf ?? today(ctx);
    const { soonMonths } = pipeline.comingBack;
    const body: ComingBackList = {
      asOf,
      soonMonths,
      items: fundsComingBack(funds, open)
        .flatMap(({ fund, nextDeal }) =>
          fund.ourCommitment === null ? [] : [{ fund, nextDeal, amount: fund.ourCommitment }],
        )
        .map(({ fund, nextDeal, amount }) => ({
          ...saidOf(fund.id),
          fund: { id: fund.id, name: fund.name },
          vintage: fund.vintage,
          sponsor: { id: fund.sponsorId, name: fund.sponsorName },
          // The made-up book commits in its own currency alone.
          ourCommitments: [{ currency: BOOK_CURRENCY, amount }],
          when: raiseWhen(fund.nextRaiseOn, asOf, soonMonths),
          lastDecision: last.get(fund.id) ?? null,
          nextDeal,
        })),
    };
    return jsonResponse(200, body, { simulated: true });
  },
});

/* ---- Who votes ---- */

/** GET /api/v1/committee: who votes on a deal; nobody means one recorded decision. */
export const committeeRoute = defineSimRoute({
  method: 'GET',
  path: '/api/v1/committee',
  what: 'committee',
  body: null,
  handle: ({ credential }, ctx) =>
    jsonResponse(200, committeeOf(ctx, credential), { simulated: true }),
});

/** PUT /api/v1/committee (approver): who votes from now on, or that nobody does. */
export const setCommitteeRoute = defineSimRoute({
  method: 'PUT',
  path: '/api/v1/committee',
  what: 'committee',
  body: committeeBody,
  idempotent: true,
  handle: ({ actor, body, credential, url }, ctx) => {
    const instance = url.pathname;
    const people = peopleOf(ctx).map(named);
    if (new Set(body.memberIds).size !== body.memberIds.length)
      return validation(instance, 'memberIds', 'A member may be named once');
    const members: Person[] = [];
    for (const [i, id] of body.memberIds.entries()) {
      const person = people.find((p) => p.id === id);
      if (person === undefined)
        return validation(instance, `memberIds.${i}`, 'Not a person who works here now');
      members.push(person);
    }
    if (body.quorum !== undefined && body.quorum > members.length)
      return validation(instance, 'quorum', 'The quorum is more than the members');
    const before = committeeOf(ctx, credential);
    const share = pipeline.committee.quorumAbove;
    const set: Committee = {
      members,
      quorum: members.length === 0 ? 0 : (body.quorum ?? quorumAbove(members.length, share)),
      setBy: personOf(actor),
      setAt: ctx.env.now(),
      quorumAbove: share,
    };
    ctx.state.committee = set;
    recordActivity(ctx, actor, {
      action: 'committee.set',
      entity: 'committee',
      entityId: ctx.env.newId(),
      reason: null,
      from: null,
      to: null,
      details: { before: before.members.length, after: members.length, quorum: set.quorum },
    });
    return jsonResponse(200, set, { simulated: true });
  },
});

/* ---- The closings of a month ---- */

function closingMonthOf(ctx: SimContext, credential: string, asked?: string): ClosingMonth {
  const deals = ensureOpportunities(ctx.state, ctx.recordings);
  const rows = [...ensureClosings(ctx.state, ctx.recordings).values()].flatMap(
    (closing): ClosingMonthRow[] => {
      const sim = deals.get(closing.opportunityId);
      if (
        sim === undefined ||
        !closesByClosing(sim.row.stage) ||
        !closingVisibleTo(ctx, credential, closing)
      )
        return [];
      const look = ctx.state.confirmedClosings.get(closing.id);
      return [
        {
          closingId: closing.id,
          opportunityId: sim.row.id,
          dealName: sim.row.name,
          companyName: sim.row.companyName,
          sponsor: sim.row.sponsor,
          closeDate: closing.closeDate,
          commitmentAmount: closing.commitmentAmount,
          currency: closing.currency,
          state: closing.state,
          vehicles: vehiclesTakingPart(
            sim.allocations.map((l) => ({ vehicle: l.vehicle.name, received: l.received })),
          ),
          confirmed:
            look === undefined ? null : { ...look, isCurrent: confirmationStands(closing, look) },
        },
      ];
    },
  );
  return closingsOfMonth(rows, asked, today(ctx));
}

/** GET /api/v1/closings: the deals closed in a month, each to be confirmed by a person. */
export const closingMonthRoute = defineSimRoute({
  method: 'GET',
  path: '/api/v1/closings',
  what: 'query',
  body: null,
  query: closingMonthQuery,
  handle: ({ credential, query }, ctx) =>
    jsonResponse(200, closingMonthOf(ctx, credential, query.month), { simulated: true }),
});

/** POST /api/v1/closings/{id}/confirmations (operations, approver): the closing as the person has it before them. */
export const confirmClosingRoute = defineSimRoute({
  method: 'POST',
  path: '/api/v1/closings/{id}/confirmations',
  what: 'confirmation',
  body: closingConfirmBody,
  idempotent: true,
  handle: ({ actor, body, credential, params, url }, ctx) => {
    const instance = url.pathname;
    const refused = (status: number, code: string, detail: string): Response =>
      problem(status, code, detail, { instance, simulated: true });
    if (tooManyDecimals(body.commitmentAmount))
      return validation(instance, 'commitmentAmount', 'At most two decimal places');
    const closing = ensureClosings(ctx.state, ctx.recordings).get(params.id ?? '');
    if (closing === undefined || !closingVisibleTo(ctx, credential, closing))
      return refused(404, 'not-found', 'Closing not found');
    const given = { closedOn: body.closeDate, commitmentAmount: body.commitmentAmount };
    if (!confirmationStands(closing, given))
      return refused(
        409,
        'conflict',
        'closing: its date or its amount changed since you opened the list; look at it again',
      );
    const deal = ensureOpportunities(ctx.state, ctx.recordings).get(closing.opportunityId);
    if (deal === undefined || !closesByClosing(deal.row.stage))
      return refused(422, 'workflow-precondition', CLOSING_NOT_IN_FORCE_REFUSAL);
    if (closing.state !== 'OpsConfirmed')
      return refused(
        422,
        'workflow-precondition',
        'operations confirm the closing itself first (docs/18 section 12)',
      );
    ctx.state.confirmedClosings.set(closing.id, {
      by: personOf(actor),
      at: ctx.env.now(),
      ...given,
      isCurrent: true,
    });
    recordActivity(ctx, actor, {
      action: 'closing.month_confirm',
      entity: 'closing_confirmation',
      entityId: closing.id,
      reason: null,
      from: null,
      to: null,
    });
    return jsonResponse(201, closingMonthOf(ctx, credential, closing.closeDate.slice(0, 7)), {
      simulated: true,
    });
  },
});
