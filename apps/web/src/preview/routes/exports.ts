import definitions from '../../../../../config/definitions.json';
import {
  EVERYTHING,
  LISTS,
  REASON_NEEDED,
  auditAskedFor,
  auditEvidenceCommand,
  auditPage,
  everything,
  everythingCommand,
  evidenceLines,
  evidenceText,
  exportCommand,
  mayCall,
} from '@pb/contracts';
import type { AuditEvidence, Everything, ExportRecord, ListDefinition } from '@pb/contracts';
import { withFilters } from '../../api/client.js';
import { sha256Hex } from '../hash.js';
import { jsonResponse, problem } from '../problems.js';
import type { SimActor } from '../state.js';
import { defineSimRoute, recordActivity } from './common.js';
import type { SimContext } from './common.js';
import { hashRefusal } from './intake.js';
import { recordsOf } from './records.js';

/*
 * Taking a list away (SEC-5.5; decision 0041, D31): what the API settles before a page hands a
 * file over, by the same settings (rule 9). The page writes the file itself, here as everywhere.
 */

const SETTINGS = definitions.exports;

/** The data file of a reader as it was recorded, a static file beside the page (scripts/build-preview.mjs). */
export const everythingPath = (credential: string): string =>
  `preview/everything/${encodeURIComponent(credential)}.json`;

interface Taken {
  list: string;
  rows: number;
  reason: string | undefined;
}

/** Notes the file in this session's activity and says what its first sheet must; a large one without a reason is refused. */
function keep(
  ctx: SimContext,
  actor: SimActor,
  instance: string,
  { list, rows, reason }: Taken,
): ExportRecord | Response {
  if (rows > SETTINGS.reasonAboveRows && reason === undefined)
    return problem(
      422,
      REASON_NEEDED,
      `This file has ${rows.toLocaleString('en-US')} rows. Above ${SETTINGS.reasonAboveRows.toLocaleString('en-US')}, say what it is for: the audit trail keeps the reason.`,
      { instance, simulated: true },
    );
  recordActivity(ctx, actor, {
    action: 'list.export',
    entity: 'list',
    entityId: list,
    reason: reason ?? null,
    from: null,
    to: null,
    details: { list, rows },
  });
  return {
    at: ctx.env.now(),
    by: actor.displayName,
    currency: definitions.book.currency,
    classification: SETTINGS.classification,
  };
}

/** POST /api/v1/exports: a list the reader's role reads. A page shows a table only of a record its reader may open, so which record it is of is not looked up again. */
export const recordExportRoute = defineSimRoute({
  method: 'POST',
  path: '/api/v1/exports',
  what: 'body',
  body: exportCommand,
  handle: ({ actor, body: { list, rows, reason }, url }, ctx) => {
    const instance = url.pathname;
    const { title, route }: ListDefinition = LISTS[list];
    if (!mayCall(actor.roles, 'GET', route))
      return problem(403, 'forbidden', `${title}: your role does not read this list.`, {
        instance,
        simulated: true,
      });
    const made = keep(ctx, actor, instance, { list, rows, reason });
    return made instanceof Response ? made : jsonResponse(201, made, { simulated: true });
  },
});

/**
 * POST /api/v1/exports/everything: the file of the reader's own that was recorded beside the page,
 * of the day the demo stands at. Nothing works a figure out here, so it has no other day, and what
 * was changed in the session is not in it; the page says so.
 */
export const everythingRoute = defineSimRoute({
  method: 'POST',
  path: '/api/v1/exports/everything',
  what: 'body',
  body: everythingCommand,
  handle: async ({ actor, credential, body: { asOf, reason }, url }, ctx) => {
    const instance = url.pathname;
    const day = ctx.recordings.asOf;
    if (asOf !== undefined && asOf !== day)
      return problem(
        422,
        'not-recorded',
        `This demo has the figures of ${day} only. Leave the date empty to take them.`,
        { instance, simulated: true },
      );
    const asset = await ctx.fetchAsset(everythingPath(credential));
    if (!asset.ok)
      return problem(503, 'unavailable', 'The data file is missing from this preview', {
        instance,
        simulated: true,
      });
    const file = everything.parse(await asset.json());
    const rows = file.sheets.reduce((sum, { lines }) => sum + lines.length, 0);
    const made = keep(ctx, actor, instance, { list: EVERYTHING.list, rows, reason });
    if (made instanceof Response) return made;
    return jsonResponse(201, { ...file, made } satisfies Everything, { simulated: true });
  },
});

/** POST /api/v1/audit/evidence: the recorded events under the filters of the page, with the SHA-256 of their lines. */
export const auditEvidenceRoute = defineSimRoute({
  method: 'POST',
  path: '/api/v1/audit/evidence',
  what: 'body',
  body: auditEvidenceCommand,
  handle: async ({ actor, credential, body: { filters, reason }, url }, ctx) => {
    const instance = url.pathname;
    const refused = hashRefusal(instance);
    if (refused !== null) return refused;
    const asked = withFilters('/api/v1/audit/events', { limit: '100', ...auditAskedFor(filters) });
    const events = (await recordsOf(ctx, credential).ask(asked, auditPage))?.items ?? [];
    const lines = events.flatMap(evidenceLines);
    const made = keep(ctx, actor, instance, { list: 'audit', rows: lines.length, reason });
    if (made instanceof Response) return made;
    const sha256 = await sha256Hex(evidenceText(lines));
    return jsonResponse(201, { made, events, sha256 } satisfies AuditEvidence, {
      simulated: true,
    });
  },
});
