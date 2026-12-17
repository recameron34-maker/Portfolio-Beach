import {
  canonicalJson,
  commitmentList,
  readsPipeline,
  weeklyIssueBody,
  weeklyReport,
} from '@pb/contracts';
import type {
  WeeklyIssueContent,
  WeeklyIssueDetail,
  WeeklyIssueList,
  WeeklyIssueSummary,
  WeeklyReport,
} from '@pb/contracts';
import {
  FileNotWritableError,
  NoteRefusedError,
  buildWeeklyIssueContent,
  issueLockOf,
  parseWeeklyWords,
  positionsHeld,
  positionsReadableOf,
  weeklyFileRenderer,
  weeklyNotesOf,
  weeklyReportOf,
  weeklyTemplatesOf,
} from '@pb/report-engine';
import type {
  ReadablePosition,
  WeeklyFileRenderer,
  WeeklyNotes,
  WeeklyWords,
} from '@pb/report-engine';
import definitions from '../../../../../config/definitions.json';
import { attempt, disclosureCiter, weeklyIssueMachine } from '@pb/workflows';
import { sha256Hex, subtleCrypto } from '../hash.js';
import {
  PROBLEM_BASE,
  bytesResponse,
  jsonResponse,
  problem,
  workflowProblem,
} from '../problems.js';
import type { SimReportFile, SimWeeklyIssue } from '../state.js';
import { actorFor, canOpen, defineSimRoute, noBook, recordActivity } from './common.js';
import type { SimContext } from './common.js';
import { previewRenderSettings, previewReportTemplates } from './reportPackages.js';
import { libraryVersions } from './disclosures.js';

/**
 * The weekly issue (docs/04 M12, docs/18 section 23, decision 0031 D29) simulated in the
 * browser, the way apps/api/src/reports/reports.service.ts serves it. The report an issuer
 * reads here is their own recorded GET /api/v1/reports/weekly, which the API assembled for
 * them; an issue freezes that recording through the engine's content builder, hashes the
 * canonical JSON of the contracts and goes through the machine, so content, hash and refusals
 * are the API's. Each reader is told how many of the positions they can read on the as-of date
 * an issue holds, counted by the API's rule (positionsReadableOf) from the positions their own
 * recordings open, and nothing says how many are on record (decision 0031, D29 as amended;
 * SEC-5.3). Nothing is recorded: an issue lives in the session. A reader who cannot open every position an issue
 * lists gets 404, by the rule the other simulated routes ask a wall with (canOpen), and so does
 * a reader whose role does not read the pipeline (a platform admin, SEC-5.4) or whose own
 * pipeline does not name every deal or every sponsor it lists (dealsVisible, sponsorsVisible).
 * The files of an issue are rendered when it is issued by the engine's renderer, with the templates and the
 * settings the simulated packages use, so the bytes are the ones the API keeps for the same
 * content and lock; they are held in the page's memory and gone with the session. The area opens
 * on one issue the simulation makes itself, through the issuing route, so the files of an issue
 * can be read before anyone issues (the end of this file).
 */

const LIVE = '/api/v1/reports/weekly';
const COMMITMENTS = '/api/v1/commitments';
const NOT_FOUND = 'Issued report not found';
const FILE_NOT_FOUND = 'Report file not found';

let wordsCache: WeeklyWords | null = null;
/**
 * What an issue reads of config beside the report, from the block the API reads: the word that
 * stands for an IRR that is not meaningful (`irr.displayShortPeriodAs`). A missing or malformed
 * key throws, naming it; no default stands in for it. The sentence of each note its files print
 * is the session's disclosure library's on the issue's date (the issuing route).
 */
export function previewWeeklyWords(): WeeklyWords {
  const config = definitions as { irr?: { displayShortPeriodAs?: unknown } };
  wordsCache ??= parseWeeklyWords(config.irr?.displayShortPeriodAs);
  return wordsCache;
}

let rendererCache: WeeklyFileRenderer | null = null;
/** The renderer as the API makes it at start (apps/api/src/composition.ts). */
function previewWeeklyFileRenderer(): WeeklyFileRenderer {
  rendererCache ??= weeklyFileRenderer(previewRenderSettings());
  return rendererCache;
}

/**
 * The system step of an issue as the API takes it (reports.service.ts, keepFiles): one file for
 * each weekly template at its highest version, from the content, that template and the lock.
 * The lock holds the session's own version of the issue, as the API's holds the row's; version 4
 * prints the issue time in its place and is named by it. A file over the size limit is not kept
 * and the issue stands without it.
 */
async function renderFiles(sim: Omit<SimWeeklyIssue, 'files'>): Promise<SimReportFile[]> {
  const lock = issueLockOf(sim);
  const files: SimReportFile[] = [];
  for (const template of weeklyTemplatesOf(previewReportTemplates())) {
    const rendered = previewWeeklyFileRenderer()(sim.content, template, lock);
    if ('refused' in rendered) continue;
    files.push({
      code: template.code,
      templateVersion: template.version,
      format: template.format,
      title: template.title,
      fileName: rendered.fileName,
      mediaType: rendered.mediaType,
      bytes: rendered.bytes.length,
      sha256: await sha256Hex(rendered.bytes),
      body: rendered.bytes,
    });
  }
  return files;
}

/**
 * The positions the credential reads, by number and the dates held, as the API reads them under
 * the reader's row-level security: the book's whose recorded detail opens for them (canOpen, so
 * a wall hides what it hid) and those a simulated close created that they read.
 */
function readablePositions(ctx: SimContext, credential: string): ReadablePosition[] {
  const book = (ctx.book?.investments ?? []).filter((i) => canOpen(ctx, credential, i.id));
  const created = [...ctx.state.investments.values()]
    .map((c) => c.detail)
    .filter((d) => canOpen(ctx, credential, d.id));
  return [...book, ...created].map((i) => ({
    ref: i.investmentNumber,
    entryDate: i.entryDate,
    exitDate: i.exitDate,
  }));
}

/**
 * An issue as the credential reads it: the count of the positions they can read is their own,
 * and it is named by its as-of date and issue time, never by the session's version of it.
 */
const summaryOf = (
  sim: SimWeeklyIssue,
  readable: readonly ReadablePosition[],
): WeeklyIssueSummary => ({
  id: sim.id,
  asOf: sim.asOf,
  periodEnd: sim.periodEnd,
  contentHash: sim.contentHash,
  positionsHeld: sim.positionsHeld,
  positionsReadable: positionsReadableOf(sim.content, readable).readable,
  issuedBy: sim.issuedBy,
  issuedAt: sim.issuedAt,
  // The files as the API lists them: never their bytes.
  files: sim.files.map(({ body: _body, ...listed }) => listed),
});

const detailOf = (
  sim: SimWeeklyIssue,
  readable: readonly ReadablePosition[],
): WeeklyIssueDetail => ({
  ...summaryOf(sim, readable),
  report: weeklyReportOf(sim.content),
});

/** Every deal a report's pipeline names: its live deals and its closes and passes; none when it has none. */
const dealsNamed = (pipeline: WeeklyReport['pipeline']): Set<string> =>
  new Set(
    pipeline === null
      ? []
      : [...pipeline.opportunities, ...pipeline.moves].map((d) => d.opportunityId),
  );

/**
 * Whether the credential reads every deal an issue of content version 2 lists (decision 0031,
 * As built: S38; pb.content_opportunities_visible). A deal is the reader's when the pipeline of
 * their own recorded weekly report names it: the API assembled that pipeline under the reader's
 * row-level security on deal.opportunity, with no role gate, for the one date the preview issues,
 * so it names a listed deal exactly when the database lets the reader read it. A reader with no
 * recorded report reads none. Version 1 lists no deal.
 */
function dealsVisible(ctx: SimContext, credential: string, content: WeeklyIssueContent): boolean {
  if (content.contentVersion === 1 || content.opportunities.length === 0) return true;
  const own = ctx.recordings.read(credential, LIVE, weeklyReport);
  if (own === undefined || own.pipeline === null) return false;
  const named = dealsNamed(own.pipeline);
  return content.opportunities.every((id) => named.has(id));
}

/**
 * Whether the credential reads every sponsor an issue of content version 2 lists
 * (pb.content_sponsors_visible). A sponsor is the reader's when the pipeline of their own
 * recorded weekly report names it by id: the API names a deal's sponsor only to a reader of that
 * sponsor, under their row-level security on core.sponsor, and the reader of an issue reads
 * every deal it names (dealsVisible), so each listed sponsor's deal is in their pipeline, named
 * or not. Version 1 lists no sponsor.
 */
function sponsorsVisible(
  ctx: SimContext,
  credential: string,
  content: WeeklyIssueContent,
): boolean {
  if (content.contentVersion === 1 || content.sponsors.length === 0) return true;
  const pipeline = ctx.recordings.read(credential, LIVE, weeklyReport)?.pipeline;
  if (pipeline === undefined || pipeline === null) return false;
  const named = new Set(
    [...pipeline.opportunities, ...pipeline.moves].flatMap((d) =>
      d.sponsorId === null ? [] : [d.sponsorId],
    ),
  );
  return content.sponsors.every((id) => named.has(id));
}

/**
 * Whether the credential reads the issue (the select policy of rpt.weekly_issue): every
 * position it lists (pb.content_lines_visible; a position is read as its own page reads it, with
 * its sponsor, so a wall on a sponsor hides the issue, migration 0044), every commitment a notice
 * in it is read through (pb.content_commitments_visible), so a client's separate account stays
 * its client's (SEC-5.2, SEC-5.4), and, from content version 2, the pipeline section: a role that reads the
 * pipeline (readsPipeline, as pb.content_opportunities_visible asks) and every deal and every
 * sponsor it lists (dealsVisible, sponsorsVisible). A commitment is the reader's when
 * their own recorded list of commitments holds it, which the API answered under their row-level
 * security. A number the book does not know, or a commitment no recording of the reader holds,
 * is not readable.
 */
function issueVisible(
  ctx: SimContext,
  credential: string,
  roles: readonly string[],
  sim: SimWeeklyIssue,
): boolean {
  if (sim.content.contentVersion !== 1 && !readsPipeline(roles)) return false;
  const idOf = new Map<string, string>();
  for (const inv of ctx.book?.investments ?? []) idOf.set(inv.investmentNumber, inv.id);
  const lines = sim.content.lines.every((line) => {
    const id = idOf.get(line.ref);
    return id !== undefined && canOpen(ctx, credential, id);
  });
  if (!lines) return false;
  if (sim.content.commitments.length > 0) {
    const read = new Set(
      ctx.recordings.read(credential, COMMITMENTS, commitmentList)?.items.map((c) => c.id),
    );
    if (!sim.content.commitments.every((id) => read.has(id))) return false;
  }
  return (
    dealsVisible(ctx, credential, sim.content) && sponsorsVisible(ctx, credential, sim.content)
  );
}

/** POST /api/v1/reports/weekly/issues: operations issue the report they read. */
export const issueWeeklyReportRoute = defineSimRoute({
  method: 'POST',
  path: '/api/v1/reports/weekly/issues',
  what: 'body',
  body: weeklyIssueBody,
  idempotent: true,
  handle: async (req, ctx) => {
    await openWeekly(ctx);
    const instance = req.url.pathname;
    const step = attempt(weeklyIssueMachine, 'NotIssued', 'issue', {
      actorId: req.actor.userId,
      actorRoles: req.actor.roles,
      record: {},
    });
    if (!step.ok) return workflowProblem(step, { instance, simulated: true });
    const book = ctx.book;
    const recorded = ctx.recordings.read(req.credential, LIVE, weeklyReport);
    if (book === null || recorded === undefined) return noBook(instance);
    // Operations, who alone issue, read the pipeline: their report holds the section.
    const { pipeline } = recorded;
    if (pipeline === null) throw new Error('the issuer reads no pipeline');
    const report = { ...recorded, pipeline };
    const asOf = req.body.asOf ?? report.asOf;
    if (asOf !== report.asOf)
      return problem(
        422,
        'workflow-precondition',
        `The preview holds the weekly report of ${report.asOf} only, so only that date can be issued here.`,
        { instance, simulated: true },
      );
    let notes: WeeklyNotes;
    try {
      notes = weeklyNotesOf(disclosureCiter(libraryVersions(ctx)), asOf, previewReportTemplates());
    } catch (error) {
      // A sentence the library cannot cite on the date refuses the issue by name, as the API does.
      if (!(error instanceof NoteRefusedError)) throw error;
      return problem(422, 'workflow-precondition', error.message, { instance, simulated: true });
    }
    const content = buildWeeklyIssueContent(report, { notes, words: previewWeeklyWords() });
    const contentHash = await sha256Hex(canonicalJson(content));
    const issues = [...ctx.state.weeklyIssues.values()].filter((i) => i.asOf === asOf);
    const issuedRow = {
      id: ctx.env.newId(),
      asOf,
      periodEnd: report.periodEnd,
      // The order of the date's issues, counted over every one of them, read or not, as the system
      // actor counts them: kept for the order of the list and never answered, printed or put in
      // a file's name (decision 0031, D29 as amended, the version).
      version: Math.max(0, ...issues.map((i) => i.version)) + 1,
      contentHash,
      positionsHeld: positionsHeld(content),
      issuedBy: req.actor.displayName,
      issuedAt: ctx.env.now(),
      content,
    };
    let files: SimReportFile[];
    try {
      files = await renderFiles(issuedRow);
    } catch (error) {
      // As the API: a cell the workbook cannot hold is a 422 naming the cell, never its value.
      if (error instanceof FileNotWritableError)
        return problem(422, error.problem, error.message, { instance, simulated: true });
      throw error;
    }
    const sim: SimWeeklyIssue = { ...issuedRow, files };
    ctx.state.weeklyIssues.set(sim.id, sim);
    recordActivity(ctx, req.actor, {
      action: 'weekly_report.issue',
      entity: 'weekly_issue',
      entityId: sim.id,
      reason: null,
      from: 'NotIssued',
      to: step.to,
      // As the API's event: no count of positions and no version, which would say what a wall
      // hides.
      details: {
        asOf,
        contentHash,
        // The session's activity holds flat values: the count, where the API lists each file.
        files: files.length,
      },
    });
    return jsonResponse(201, detailOf(sim, readablePositions(ctx, req.credential)), {
      simulated: true,
    });
  },
});

/**
 * GET /api/v1/reports/weekly/issues: the issues the caller reads every position of, newest first:
 * by as-of date, then by the order of the date's issues, which the session alone keeps.
 */
export const weeklyIssuesRoute = defineSimRoute({
  method: 'GET',
  path: '/api/v1/reports/weekly/issues',
  what: 'issues',
  body: null,
  handle: async (req, ctx) => {
    await openWeekly(ctx);
    const readable = readablePositions(ctx, req.credential);
    const list: WeeklyIssueList = {
      items: [...ctx.state.weeklyIssues.values()]
        .filter((sim) => issueVisible(ctx, req.credential, req.actor.roles, sim))
        .sort((a, b) => (a.asOf === b.asOf ? b.version - a.version : a.asOf < b.asOf ? 1 : -1))
        .map((sim) => summaryOf(sim, readable)),
    };
    return jsonResponse(200, list, { simulated: true });
  },
});

/** GET /api/v1/reports/weekly/issues/{id}: one issue as it was issued, or 404. */
export const weeklyIssueRoute = defineSimRoute({
  method: 'GET',
  path: '/api/v1/reports/weekly/issues/{id}',
  what: 'issue',
  body: null,
  handle: async (req, ctx) => {
    await openWeekly(ctx);
    const sim = ctx.state.weeklyIssues.get(req.params.id ?? '');
    if (sim === undefined || !issueVisible(ctx, req.credential, req.actor.roles, sim))
      return problem(404, 'not-found', NOT_FOUND, { instance: req.url.pathname, simulated: true });
    return jsonResponse(200, detailOf(sim, readablePositions(ctx, req.credential)), {
      simulated: true,
    });
  },
});

/**
 * GET /api/v1/reports/weekly/issues/{id}/files/{format}: the kept file of an issue, by its
 * format, as an attachment. 404 for an issue, a format or a position that is not the reader's.
 * Each download is one event that names the file and holds nothing of it (SEC-11.1, SEC-11.4).
 */
export const weeklyIssueFileRoute = defineSimRoute({
  method: 'GET',
  path: '/api/v1/reports/weekly/issues/{id}/files/{format}',
  what: 'file',
  body: null,
  handle: async (req, ctx) => {
    await openWeekly(ctx);
    const sim = ctx.state.weeklyIssues.get(req.params.id ?? '');
    const file =
      sim === undefined || !issueVisible(ctx, req.credential, req.actor.roles, sim)
        ? undefined
        : sim.files.find((f) => f.format === req.params.format);
    if (sim === undefined || file === undefined)
      return problem(404, 'not-found', FILE_NOT_FOUND, {
        instance: req.url.pathname,
        simulated: true,
      });
    recordActivity(ctx, req.actor, {
      action: 'weekly_report.file_download',
      entity: 'weekly_issue',
      entityId: sim.id,
      reason: null,
      from: null,
      to: null,
      details: { code: file.code, format: file.format, sha256: file.sha256, bytes: file.bytes },
    });
    return bytesResponse(file.body, {
      mediaType: file.mediaType,
      fileName: file.fileName,
      simulated: true,
    });
  },
});

/* ---- The issue the weekly report opens on (decision 0031, D34, as the opening package) ---- */

/**
 * The id of the opening issue: the same in every session, so a link to it still opens after a
 * reload or a reset has made it again.
 */
export const OPENING_ISSUE_ID = '0a9e4c10-0000-4000-8000-000000000002';

/**
 * Makes the opening issue through the route a person's issue takes, so it is refused where a
 * person's would be and is on the session's activity under the issuer's name. The issuer is
 * found by properties and never by a name: of the people the machine lets issue and whose
 * report is recorded, the one whose report names the fewest positions, then the fewest deals
 * (the first of them in the recordings' order), so the issue lists no position or deal a wall
 * hides from the others and both the readers within a wall and those outside it read it. Nothing
 * is issued where nothing could be hashed (a browser with no SHA-256), or where the session
 * already holds the issue.
 */
async function makeOpeningIssue(ctx: SimContext): Promise<void> {
  if (subtleCrypto() === undefined || ctx.state.weeklyIssues.has(OPENING_ISSUE_ID)) return;
  let issuer: { actor: NonNullable<ReturnType<typeof actorFor>>; size: [number, number] } | null =
    null;
  for (const user of ctx.recordings.users) {
    const actor = actorFor(ctx, user.externalId);
    const report = ctx.recordings.read(user.externalId, LIVE, weeklyReport);
    if (actor === undefined || report === undefined) continue;
    const may = attempt(weeklyIssueMachine, 'NotIssued', 'issue', {
      actorId: actor.userId,
      actorRoles: actor.roles,
      record: {},
    });
    const size: [number, number] = [report.positions.length, dealsNamed(report.pipeline).size];
    const fewer =
      issuer === null ||
      size[0] < issuer.size[0] ||
      (size[0] === issuer.size[0] && size[1] < issuer.size[1]);
    if (may.ok && fewer) issuer = { actor, size };
  }
  if (issuer === null) return;
  const answered = await issueWeeklyReportRoute.handle(
    {
      credential: issuer.actor.externalId,
      actor: issuer.actor,
      url: new URL('/api/v1/reports/weekly/issues', window.location.href),
      headers: new Headers(),
      params: {},
      body: weeklyIssueBody.parse({}),
      query: undefined,
    },
    // The route as a person's request reaches it, less the wait for this very issue.
    { ...ctx, opensOnPackage: false, env: { ...ctx.env, newId: () => OPENING_ISSUE_ID } },
  );
  if (answered.ok) return;
  // A library that cannot cite the issue's sentence on the date leaves the area without an
  // opening issue, as a person's issue of the date is refused (decision 0031, Group E).
  const refused = (await answered.json()) as { type?: unknown };
  if (answered.status === 422 && refused.type === `${PROBLEM_BASE}workflow-precondition`) return;
  throw new Error(`the issue answered ${answered.status}`);
}

/**
 * Waits for the opening issue, making it when an issue is first asked for in the session (and
 * again after a reset). A fault is logged, which the probe fails on, and the page then opens
 * without it: no request of the page fails for it.
 */
function openWeekly(ctx: SimContext): Promise<void> {
  if (!ctx.opensOnPackage) return Promise.resolve();
  ctx.state.openingIssue ??= makeOpeningIssue(ctx).catch((error: unknown) => {
    console.error('preview: the opening weekly issue could not be made', error);
  });
  return ctx.state.openingIssue;
}
