import { UTC, addDays, dayIn, daysBetween } from '@pb/calc';
import {
  STATISTIC_READERS,
  STATISTIC_REFUSALS,
  registeredStatistic,
  statisticCommandBody,
  statisticLabel,
  statisticProposalBody,
  statisticRegister,
} from '@pb/contracts';
import type { ApprovedStatistic, StatisticPosition } from '@pb/contracts';
import { packageStatisticCiter } from '@pb/report-engine';
import type { ContentFile, PackageStatisticCiter, ReportTemplateFile } from '@pb/report-engine';
import {
  approvedStatisticMachine,
  attempt,
  citedStatisticRefusals,
  statisticCiter,
  statisticCommandRecord,
} from '@pb/workflows';
import type { CitedStatistic, RegisterStatistic } from '@pb/workflows';
import { dayOf } from '../../lib/day.js';
import type { Recordings } from '../fixtures.js';
import { jsonResponse, problem, workflowProblem } from '../problems.js';
import { createdInvestmentVisible } from '../state.js';
import type { PreviewState, SimActor } from '../state.js';
import {
  defineSimRoute,
  noBook,
  personOf,
  recordActivity,
  staleIfMatch,
  walledPosition,
} from './common.js';
import type { SimContext } from './common.js';

/*
 * The approved statistics register (docs/18 section 21, decision 0031 D26), simulated the way
 * apps/api/src/statistics serves it, with the same rules from @pb/contracts and @pb/workflows:
 * the session starts from the register every reader's sign-in recorded (the statistic the seed
 * approves), investor relations propose a statistic whose value the register's rule computes over
 * the book, an approver who did not propose it approves it or withdraws it with a reason, and a
 * package's generation and approval cite it by the register's one rule. Investor relations,
 * approvers, operations and the auditor read it; anyone else gets 404. The clock's day is the
 * recordings' as-of date, the API clock's today when the preview was built.
 */

export const STATISTICS_PATH = '/api/v1/approved-statistics';

/** The register as the build recorded it: every statistic any reader's read listed, each once. */
function seedStatistics(recordings: Recordings): Map<string, ApprovedStatistic> {
  const seeded = new Map<string, ApprovedStatistic>();
  for (const user of recordings.users)
    for (const statistic of recordings.read(user.externalId, STATISTICS_PATH, statisticRegister)
      ?.statistics ?? [])
      if (!seeded.has(statistic.id)) seeded.set(statistic.id, statistic);
  return seeded;
}

/** The session's register, seeded from the recordings on first use and again after a reset. */
export function ensureStatistics(
  state: PreviewState,
  recordings: Recordings,
): Map<string, ApprovedStatistic> {
  return (state.statistics ??= seedStatistics(recordings));
}

/**
 * When a command is taken on the register, by the preview's clock: now, set back by whole days to
 * the recorded day the register is judged on (the API's clock when the preview was built), as the
 * visitor's own calendar tells that day. A statistic's dates then read in one calendar, proposed on
 * the day its expiry is counted from, as the API's own clock stamps them; the browser's date would
 * put it after an expiry it has not met.
 */
function registerNow(ctx: SimContext): string {
  const now = ctx.env.now();
  const day = addDays(dayIn(now, UTC), daysBetween(dayOf(now), ctx.recordings.asOf));
  return `${day}${now.slice(10)}`;
}

/**
 * The register as a report reads it: each Approved statistic with the rule counted again at its
 * own as-of date over the book as it stands this session (finding 6), as the API reads it.
 */
const registerOf = (ctx: SimContext): RegisterStatistic[] => {
  const statistics = [...ensureStatistics(ctx.state, ctx.recordings).values()];
  if (!statistics.some((s) => s.state === 'Approved')) return statistics;
  const positions = statisticPositions(ctx);
  return statistics.map((s) => {
    const entry = s.state === 'Approved' && positions !== null ? registeredStatistic(s.name) : null;
    return entry === null || positions === null
      ? s
      : { ...s, recounted: entry.valueAt(positions, s.asOf) };
  });
};

/** The register as a package's generation reads it on the clock's day, for the files it records. */
export const sessionStatisticCiter = (
  ctx: SimContext,
  templates: ReportTemplateFile,
  basis: 'gross' | 'net' | null,
  files: readonly ContentFile[],
): PackageStatisticCiter =>
  packageStatisticCiter(
    statisticCiter(registerOf(ctx), ctx.recordings.asOf, statisticLabel),
    templates,
    basis,
    files,
  );

/**
 * A package's statistics judged again at its approval and release, as the API judges them: the
 * sentence of each one withdrawn, expired or no longer the rule's figure since it was cited, or none.
 */
export const sessionStatisticRefusals = (
  ctx: SimContext,
  cited: readonly CitedStatistic[],
): string[] => citedStatisticRefusals(cited, registerOf(ctx), ctx.recordings.asOf, statisticLabel);

/** Whether the reader reads the register (the select policy of rpt.approved_statistic). */
const readsRegister = (actor: SimActor): boolean =>
  actor.roles.some((r) => (STATISTIC_READERS as readonly string[]).includes(r));

const notFound = (instance: string): Response =>
  problem(404, 'not-found', STATISTIC_REFUSALS.notFound, { instance, simulated: true });

const byText = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

/** The register in the API's order: the newest as-of date first, then by name, the latest proposal first. */
const inListOrder = (statistics: Iterable<ApprovedStatistic>): ApprovedStatistic[] =>
  [...statistics].sort(
    (a, b) =>
      byText(b.asOf, a.asOf) || byText(a.name, b.name) || byText(b.proposedAt, a.proposedAt),
  );

/**
 * The positions the register's rules read, as the system reads them in the API: every position of
 * the book and every one a simulated close created this session, each with whether a wall covers
 * it, so a value counts the same whoever proposes it and shows nothing of a walled position.
 */
function statisticPositions(ctx: SimContext): StatisticPosition[] | null {
  if (ctx.book === null) return null;
  const created = [...ctx.state.investments.values()].map((sim) => ({
    dealType: sim.detail.dealType,
    entryDate: sim.detail.entryDate,
    walled: ctx.recordings.users.some(
      (u) => !createdInvestmentVisible(ctx.state, ctx.recordings, u.externalId, sim),
    ),
  }));
  return [
    ...ctx.book.investments.map((i) => ({
      dealType: i.dealType,
      entryDate: i.entryDate,
      walled: walledPosition(ctx, i.id),
    })),
    ...created,
  ];
}

/** GET /api/v1/approved-statistics: the register this session holds, read on the clock's day. */
export const statisticRegisterRoute = defineSimRoute({
  method: 'GET',
  path: STATISTICS_PATH,
  what: 'query',
  body: null,
  handle: (req, ctx) => {
    if (!readsRegister(req.actor)) return notFound(req.url.pathname);
    return jsonResponse(
      200,
      {
        asOf: ctx.recordings.asOf,
        statistics: inListOrder(ensureStatistics(ctx.state, ctx.recordings).values()),
      },
      { simulated: true },
    );
  },
});

/**
 * POST /api/v1/approved-statistics: a statistic of the register in the proposer's own name, as of
 * a quarter end not after the clock's day, with an expiry; its value is the register's rule over
 * the book at that date, computed now, and nobody types it. One statistic of a name and date is
 * live at a time.
 */
export const proposeStatisticRoute = defineSimRoute({
  method: 'POST',
  path: STATISTICS_PATH,
  what: 'body',
  body: statisticProposalBody,
  idempotent: true,
  handle: (req, ctx) => {
    const instance = req.url.pathname;
    const body = req.body;
    const step = attempt(approvedStatisticMachine, 'NotProposed', 'propose', {
      actorId: req.actor.userId,
      actorRoles: req.actor.roles,
      record: {
        ...statisticCommandRecord(
          { proposedBy: req.actor.userId, asOf: body.asOf, expiresAt: body.expiresAt },
          ctx.recordings.asOf,
        ),
      },
    });
    if (!step.ok) return workflowProblem(step, { instance, simulated: true });
    const entry = registeredStatistic(body.name);
    if (entry === null) throw new Error(`the contract admitted ${body.name}, outside the register`);
    const positions = statisticPositions(ctx);
    if (positions === null) return noBook(instance);
    const register = ensureStatistics(ctx.state, ctx.recordings);
    if (
      [...register.values()].some(
        (s) => s.name === entry.name && s.asOf === body.asOf && s.state !== 'Withdrawn',
      )
    )
      return problem(409, 'conflict', STATISTIC_REFUSALS.live(body.name, body.asOf), {
        instance,
        simulated: true,
      });
    const proposed: ApprovedStatistic = {
      id: ctx.env.newId(),
      name: entry.name,
      queryCode: entry.queryCode,
      value: entry.valueAt(positions, body.asOf),
      unit: entry.unit,
      asOf: body.asOf,
      expiresAt: body.expiresAt,
      state: 'Proposed',
      proposedBy: personOf(req.actor),
      proposedAt: registerNow(ctx),
      approvedBy: null,
      approvedAt: null,
      withdrawnBy: null,
      withdrawnAt: null,
      withdrawReason: null,
      rowVersion: 1,
    };
    register.set(proposed.id, proposed);
    recordActivity(ctx, req.actor, {
      action: 'statistic.propose',
      entity: 'approved_statistic',
      entityId: proposed.id,
      reason: null,
      from: null,
      to: 'Proposed',
      details: { name: proposed.name, asOf: proposed.asOf },
    });
    return jsonResponse(201, proposed, { simulated: true, etag: proposed.rowVersion });
  },
});

/**
 * POST /api/v1/approved-statistics/{id}/commands: approve a Proposed statistic, never by its
 * proposer and only while its expiry has not passed, or withdraw a Proposed or Approved one with a
 * reason, each in the approver's own name. Its figures never change.
 */
export const statisticCommandRoute = defineSimRoute({
  method: 'POST',
  path: `${STATISTICS_PATH}/{id}/commands`,
  what: 'command',
  body: statisticCommandBody,
  idempotent: true,
  handle: (req, ctx) => {
    const instance = req.url.pathname;
    const body = req.body;
    const register = ensureStatistics(ctx.state, ctx.recordings);
    const target = register.get(req.params.id ?? '');
    if (target === undefined) return notFound(instance);
    const stale = staleIfMatch(req.headers, target.rowVersion, instance);
    if (stale !== null) return stale;
    // As the API: an approval counts the rule again at the statistic's as-of date (finding 6).
    const entry = registeredStatistic(target.name);
    let recounted: string | undefined;
    if (body.command === 'approve' && entry !== null) {
      const positions = statisticPositions(ctx);
      if (positions === null) return noBook(instance);
      recounted = entry.valueAt(positions, target.asOf);
    }
    const result = attempt(approvedStatisticMachine, target.state, body.command, {
      actorId: req.actor.userId,
      actorRoles: req.actor.roles,
      record: {
        ...statisticCommandRecord(
          { ...target, proposedBy: target.proposedBy.id },
          ctx.recordings.asOf,
          recounted,
        ),
      },
      ...(body.command === 'withdraw' ? { reason: body.reason } : {}),
    });
    if (!result.ok) return workflowProblem(result, { instance, simulated: true });
    const after = result.to;
    if (after === 'NotProposed') throw new Error('no command moves a statistic to NotProposed');
    const at = registerNow(ctx);
    const moved: ApprovedStatistic =
      body.command === 'approve'
        ? {
            ...target,
            state: after,
            approvedBy: personOf(req.actor),
            approvedAt: at,
            rowVersion: target.rowVersion + 1,
          }
        : {
            ...target,
            state: after,
            withdrawnBy: personOf(req.actor),
            withdrawnAt: at,
            withdrawReason: body.reason,
            rowVersion: target.rowVersion + 1,
          };
    register.set(moved.id, moved);
    recordActivity(ctx, req.actor, {
      action: `statistic.${body.command}`,
      entity: 'approved_statistic',
      entityId: moved.id,
      // The reason stays on the statistic; the event names the statistic and its date.
      reason: null,
      from: target.state,
      to: after,
      details: { name: target.name, asOf: target.asOf },
    });
    return jsonResponse(200, moved, { simulated: true, etag: moved.rowVersion });
  },
});
