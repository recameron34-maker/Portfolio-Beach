import {
  DISCLOSURE_REFUSALS,
  disclosureCommandBody,
  disclosureDraftBody,
  disclosureLibrary,
} from '@pb/contracts';
import type { DisclosureLibrary, DisclosureVersion } from '@pb/contracts';
import { bannedPhraseIn } from '@pb/ai';
import {
  attempt,
  disclosureCommandRecord,
  disclosureMachine,
  disclosureFieldsToKeep,
  disclosureUnapprovableFrom,
  nextDisclosureVersion,
} from '@pb/workflows';
import type { Recordings } from '../fixtures.js';
import { jsonResponse, problem, workflowProblem } from '../problems.js';
import type { PreviewState, SimActor } from '../state.js';
import { defineSimRoute, personOf, recordActivity, staleIfMatch } from './common.js';
import { highlightStyle } from './extraction.js';
import type { SimContext } from './common.js';

/*
 * The disclosure library (docs/18 section 20, decision 0031 D25), simulated the way
 * apps/api/src/disclosures/disclosures.service.ts serves it, with the same rules from
 * @pb/workflows: the session starts from the library every user's sign-in recorded (the
 * reference wording the migration seeds), investor relations write a Draft that only they and
 * the approvers read, and an approver approves or retires a version through the machine. The
 * package generation and the weekly issue cite from the same versions (slice S28).
 */

export const DISCLOSURES_PATH = '/api/v1/disclosures';

/** The library as the build recorded it: every version any user's read listed, each once. */
function seedDisclosures(recordings: Recordings): Map<string, DisclosureVersion> {
  const seeded = new Map<string, DisclosureVersion>();
  for (const user of recordings.users)
    for (const entry of recordings.read(user.externalId, DISCLOSURES_PATH, disclosureLibrary)
      ?.codes ?? [])
      for (const version of entry.versions)
        if (!seeded.has(version.id)) seeded.set(version.id, version);
  return seeded;
}

/** The session's library, seeded from the recordings on first use and again after a reset. */
export function ensureDisclosures(
  state: PreviewState,
  recordings: Recordings,
): Map<string, DisclosureVersion> {
  return (state.disclosures ??= seedDisclosures(recordings));
}

/** Every version the session holds: what generation and an issue cite from. */
export const libraryVersions = (ctx: SimContext): DisclosureVersion[] => [
  ...ensureDisclosures(ctx.state, ctx.recordings).values(),
];

/** Whether the reader reads Drafts (the select policy of rpt.disclosure): investor relations and approvers. */
const readsDrafts = (actor: SimActor): boolean =>
  actor.roles.includes('investor_relations') || actor.roles.includes('approver');

const byText = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

/** The library as the reader reads it: each code in the order of its name, the newest version first. */
function libraryFor(versions: Iterable<DisclosureVersion>, actor: SimActor): DisclosureLibrary {
  const codes = new Map<string, DisclosureVersion[]>();
  for (const v of versions)
    if (v.state !== 'Draft' || readsDrafts(actor))
      codes.set(v.code, [...(codes.get(v.code) ?? []), v]);
  return {
    codes: [...codes]
      .sort(([a], [b]) => byText(a, b))
      .map(([code, list]) => ({ code, versions: list.sort((a, b) => b.version - a.version) })),
  };
}

const notFound = (instance: string): Response =>
  problem(404, 'not-found', DISCLOSURE_REFUSALS.notFound, { instance, simulated: true });

const precondition = (detail: string, instance: string): Response =>
  problem(422, 'workflow-precondition', detail, { instance, simulated: true });

/** GET /api/v1/disclosures: the library this session holds, a Draft only to its readers. */
export const disclosureLibraryRoute = defineSimRoute({
  method: 'GET',
  path: DISCLOSURES_PATH,
  what: 'query',
  body: null,
  handle: (req, ctx) =>
    jsonResponse(
      200,
      libraryFor(ensureDisclosures(ctx.state, ctx.recordings).values(), req.actor),
      {
        simulated: true,
      },
    ),
});

/**
 * POST /api/v1/disclosures: a Draft of a code the library holds, in the writer's own name, with
 * the next version number of its code, the placeholders of the code's earlier versions and,
 * unless the body names them, what the latest version may be cited for.
 */
export const writeDisclosureRoute = defineSimRoute({
  method: 'POST',
  path: DISCLOSURES_PATH,
  what: 'body',
  body: disclosureDraftBody,
  idempotent: true,
  handle: (req, ctx) => {
    const instance = req.url.pathname;
    const body = req.body;
    const step = attempt(disclosureMachine, 'NotWritten', 'write', {
      actorId: req.actor.userId,
      actorRoles: req.actor.roles,
      record: { origin: 'written' },
    });
    if (!step.ok) return workflowProblem(step, { instance, simulated: true });
    const banned = bannedPhraseIn(body.text, highlightStyle().bannedPhrases);
    if (banned !== null) return precondition(DISCLOSURE_REFUSALS.bannedPhrase(banned), instance);
    const library = ensureDisclosures(ctx.state, ctx.recordings);
    const versions = [...library.values()]
      .filter((v) => v.code === body.code)
      .sort((a, b) => b.version - a.version);
    const latest = versions[0];
    if (latest === undefined)
      return precondition(DISCLOSURE_REFUSALS.unknownCode(body.code), instance);
    const fields = disclosureFieldsToKeep(latest.text, body.text);
    if (fields !== null)
      return precondition(DISCLOSURE_REFUSALS.placeholders(body.code, fields), instance);
    const never = disclosureUnapprovableFrom(body.effectiveFrom, versions);
    if (never !== null) return precondition(never, instance);
    const written: DisclosureVersion = {
      id: ctx.env.newId(),
      code: body.code,
      version: nextDisclosureVersion(versions),
      text: body.text,
      effectiveFrom: body.effectiveFrom,
      effectiveTo: null,
      appliesTo: body.appliesTo ?? latest.appliesTo,
      state: 'Draft',
      origin: 'written',
      writtenBy: personOf(req.actor),
      approvedBy: null,
      approvedAt: null,
      rowVersion: 1,
    };
    library.set(written.id, written);
    recordActivity(ctx, req.actor, {
      action: 'disclosure.write',
      entity: 'disclosure',
      entityId: written.id,
      reason: null,
      from: null,
      to: 'Draft',
      details: { code: written.code, version: written.version },
    });
    return jsonResponse(201, written, { simulated: true, etag: written.rowVersion });
  },
});

/**
 * POST /api/v1/disclosures/{id}/commands: approve a Draft, never by its author and only once no
 * other version of its code is in effect on one of its days, or retire an Approved version with
 * an end date on or after its first day. A version the reader does not read is not found.
 */
export const disclosureCommandRoute = defineSimRoute({
  method: 'POST',
  path: `${DISCLOSURES_PATH}/{id}/commands`,
  what: 'command',
  body: disclosureCommandBody,
  idempotent: true,
  handle: (req, ctx) => {
    const instance = req.url.pathname;
    const body = req.body;
    const library = ensureDisclosures(ctx.state, ctx.recordings);
    const target = library.get(req.params.id ?? '');
    // Only an approver reaches here (the route's roles, 403 otherwise), and an approver reads
    // every version, so 404 is for an id that names none.
    if (target === undefined) return notFound(instance);
    const stale = staleIfMatch(req.headers, target.rowVersion, instance);
    if (stale !== null) return stale;
    const versions = [...library.values()].filter((v) => v.code === target.code);
    const endDate = body.command === 'retire' ? body.effectiveTo : null;
    const result = attempt(disclosureMachine, target.state, body.command, {
      actorId: req.actor.userId,
      actorRoles: req.actor.roles,
      record: {
        ...disclosureCommandRecord(
          { ...target, writtenBy: target.writtenBy?.id ?? null },
          versions,
          endDate,
        ),
      },
    });
    if (!result.ok) return workflowProblem(result, { instance, simulated: true });
    const after = result.to;
    if (after === 'NotWritten') throw new Error('no command moves a version to NotWritten');
    const moved: DisclosureVersion =
      body.command === 'approve'
        ? {
            ...target,
            state: after,
            approvedBy: personOf(req.actor),
            approvedAt: ctx.env.now(),
            rowVersion: target.rowVersion + 1,
          }
        : {
            ...target,
            state: after,
            effectiveTo: body.effectiveTo,
            rowVersion: target.rowVersion + 1,
          };
    library.set(moved.id, moved);
    recordActivity(ctx, req.actor, {
      action: `disclosure.${body.command}`,
      entity: 'disclosure',
      entityId: moved.id,
      reason: null,
      from: target.state,
      to: after,
      details: {
        code: target.code,
        version: target.version,
        ...(body.command === 'retire' ? { effectiveTo: body.effectiveTo } : {}),
      },
    });
    return jsonResponse(200, moved, { simulated: true, etag: moved.rowVersion });
  },
});
