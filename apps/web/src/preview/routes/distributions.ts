import { reportDistributionBody } from '@pb/contracts';
import type { ReportPackageDistribution } from '@pb/contracts';
import { distributionRefusal, mayRecordDistribution } from '@pb/workflows';
import { dayOf } from '../../lib/day.js';
import { jsonResponse, problem } from '../problems.js';
import { byText, defineSimRoute, personOf, recordActivity } from './common.js';
import { notFound, openReporting, visibleTo } from './reportPackages.js';

/**
 * POST /api/v1/report-packages/{id}/distributions: a person's record that a kept file of a
 * Released package was sent to someone on a day (docs/18 section 18, decision 0031 D27), as the
 * API's DistributionsService. The product sends nothing. Operations, or investor relations
 * entitled to the package's client, record in their own name, and anyone else who reads the
 * package finds it not found; the rules of @pb/workflows judge the record on the day of the
 * session's clock, the clock that stamped the release, where the visitor is. The record keeps
 * the package's version and the file's hash, and is listed on the package in the order the files
 * were sent; its event names the package and the file, never the recipient (decision 5).
 */
export const recordDistributionRoute = defineSimRoute({
  method: 'POST',
  path: '/api/v1/report-packages/{id}/distributions',
  what: 'body',
  body: reportDistributionBody,
  idempotent: true,
  handle: async (req, ctx) => {
    await openReporting(ctx);
    const instance = req.url.pathname;
    const sim = ctx.state.reportPackages.get(req.params.id ?? '');
    if (
      sim === undefined ||
      !visibleTo(ctx, req, sim) ||
      !mayRecordDistribution(req.actor.roles, req.actor.clientIds ?? [], sim.client.id)
    )
      return notFound(instance);
    const body = req.body;
    // A file of the package's current approval, by code and vehicle as the file route names it.
    const served = sim.files.find(
      (f) => f.code === body.code && f.vehicleRef === (body.vehicle ?? null),
    );
    const now = ctx.env.now();
    const refusal = distributionRefusal({
      state: sim.state,
      releasedOn: sim.releasedAt === null ? null : dayOf(sim.releasedAt),
      fileServed: served !== undefined,
      sentOn: body.sentOn,
      today: dayOf(now),
    });
    if (refusal !== null)
      return problem(422, 'workflow-precondition', refusal, { instance, simulated: true });
    if (served === undefined) return notFound(instance);
    const entry: ReportPackageDistribution = {
      id: ctx.env.newId(),
      code: served.code,
      vehicleRef: served.vehicleRef,
      format: served.format,
      fileName: served.fileName,
      version: sim.version,
      sha256: served.sha256,
      recipient: body.recipient,
      sentOn: body.sentOn,
      note: body.note ?? null,
      recordedBy: personOf(req.actor),
      recordedAt: now,
    };
    // In the order they were sent, two of one day in the order they were recorded (a stable sort).
    sim.distributions = [...sim.distributions, entry].sort(
      (a, b) => byText(a.sentOn, b.sentOn) || byText(a.recordedAt, b.recordedAt),
    );
    recordActivity(ctx, req.actor, {
      action: 'distribution.record',
      entity: 'distribution_log',
      entityId: entry.id,
      reason: null,
      from: null,
      to: null,
      details: {
        packageId: sim.id,
        code: served.code,
        ...(served.vehicleRef === null ? {} : { vehicleRef: served.vehicleRef }),
      },
    });
    return jsonResponse(201, entry, { simulated: true });
  },
});
