import { canonicalJson, weeklyIssueBody, weeklyReport } from '@pb/contracts';
import type { WeeklyIssueDetail, WeeklyIssueList, WeeklyIssueSummary } from '@pb/contracts';
import {
  buildWeeklyIssueContent,
  parseWeeklyNotes,
  positionsHeld,
  weeklyReportOf,
} from '@pb/report-engine';
import type { WeeklyNotes } from '@pb/report-engine';
import definitions from '../../../../../config/definitions.json';
import { attempt, weeklyIssueMachine } from '@pb/workflows';
import { sha256Hex } from '../hash.js';
import { jsonResponse, problem, workflowProblem } from '../problems.js';
import type { SimWeeklyIssue } from '../state.js';
import { canOpen, defineSimRoute, noBook, recordActivity } from './common.js';
import type { SimContext } from './common.js';

/**
 * The weekly issue (docs/04 M12, docs/18 section 23, decision 0031 D29) simulated in the
 * browser, the way apps/api/src/reports/reports.service.ts serves it. The report an issuer
 * reads here is their own recorded GET /api/v1/reports/weekly, which the API assembled for
 * them; an issue freezes that recording through the engine's content builder, hashes the
 * canonical JSON of the contracts and goes through the machine, so content, hash and refusals
 * are the API's. The count on record is the book's, which is the system actor's view. Nothing
 * is recorded: an issue lives in the session. A reader who cannot open every position an issue
 * lists gets 404, by the rule the other simulated routes ask a wall with (canOpen).
 */

const LIVE = '/api/v1/reports/weekly';
const NOT_FOUND = 'Issued report not found';

let notesCache: WeeklyNotes | null = null;
/**
 * The sentence of each note an issue's files print (`reporting.weeklyNotes`, the block the API
 * reads). A missing or malformed block throws, naming the key; no default stands in for it.
 */
export function previewWeeklyNotes(): WeeklyNotes {
  notesCache ??= parseWeeklyNotes(
    (definitions as { reporting?: { weeklyNotes?: unknown } }).reporting?.weeklyNotes,
  );
  return notesCache;
}

const summaryOf = (sim: SimWeeklyIssue): WeeklyIssueSummary => ({
  id: sim.id,
  asOf: sim.asOf,
  periodEnd: sim.periodEnd,
  version: sim.version,
  contentHash: sim.contentHash,
  positionsHeld: sim.positionsHeld,
  positionsOnRecord: sim.positionsOnRecord,
  issuedBy: sim.issuedBy,
  issuedAt: sim.issuedAt,
});

const detailOf = (sim: SimWeeklyIssue): WeeklyIssueDetail => ({
  ...summaryOf(sim),
  report: weeklyReportOf(sim.content),
});

/**
 * Whether the credential reads every position the issue lists (the select policy of
 * rpt.weekly_issue, pb.content_lines_visible). A number the book does not know is not readable.
 */
function linesVisible(ctx: SimContext, credential: string, sim: SimWeeklyIssue): boolean {
  const idOf = new Map<string, string>();
  for (const inv of ctx.book?.investments ?? []) idOf.set(inv.investmentNumber, inv.id);
  return sim.content.lines.every((line) => {
    const id = idOf.get(line.ref);
    return id !== undefined && canOpen(ctx, credential, id);
  });
}

/** POST /api/v1/reports/weekly/issues: operations issue the report they read. */
export const issueWeeklyReportRoute = defineSimRoute({
  method: 'POST',
  path: '/api/v1/reports/weekly/issues',
  what: 'body',
  body: weeklyIssueBody,
  idempotent: true,
  handle: async (req, ctx) => {
    const instance = req.url.pathname;
    const step = attempt(weeklyIssueMachine, 'NotIssued', 'issue', {
      actorId: req.actor.userId,
      actorRoles: req.actor.roles,
      record: {},
    });
    if (!step.ok) return workflowProblem(step, { instance, simulated: true });
    const book = ctx.book;
    const report = ctx.recordings.read(req.credential, LIVE, weeklyReport);
    if (book === null || report === undefined) return noBook(instance);
    const asOf = req.body.asOf ?? report.asOf;
    if (asOf !== report.asOf)
      return problem(
        422,
        'workflow-precondition',
        `The preview holds the weekly report of ${report.asOf} only, so only that date can be issued here.`,
        { instance, simulated: true },
      );
    const content = buildWeeklyIssueContent(report, { notes: previewWeeklyNotes() });
    const contentHash = await sha256Hex(canonicalJson(content));
    const issues = [...ctx.state.weeklyIssues.values()].filter((i) => i.asOf === asOf);
    const sim: SimWeeklyIssue = {
      id: ctx.env.newId(),
      asOf,
      periodEnd: report.periodEnd,
      // Counted over every issue of the date, read or not, as the system actor counts them.
      version: Math.max(0, ...issues.map((i) => i.version)) + 1,
      contentHash,
      positionsHeld: positionsHeld(content),
      // The book is the system actor's view: every position held on the date, walled or not.
      positionsOnRecord: book.investments.filter(
        (i) => i.entryDate <= asOf && (i.exitDate === null || i.exitDate > asOf),
      ).length,
      issuedBy: req.actor.displayName,
      issuedAt: ctx.env.now(),
      content,
    };
    ctx.state.weeklyIssues.set(sim.id, sim);
    recordActivity(ctx, req.actor, {
      action: 'weekly_report.issue',
      entity: 'weekly_issue',
      entityId: sim.id,
      reason: null,
      from: 'NotIssued',
      to: step.to,
      details: {
        asOf,
        version: sim.version,
        contentHash,
        positionsHeld: sim.positionsHeld,
        positionsOnRecord: sim.positionsOnRecord,
      },
    });
    return jsonResponse(201, detailOf(sim), { simulated: true });
  },
});

/** GET /api/v1/reports/weekly/issues: the issues the caller reads every position of, newest first. */
export const weeklyIssuesRoute = defineSimRoute({
  method: 'GET',
  path: '/api/v1/reports/weekly/issues',
  what: 'issues',
  body: null,
  handle: (req, ctx) => {
    const list: WeeklyIssueList = {
      items: [...ctx.state.weeklyIssues.values()]
        .filter((sim) => linesVisible(ctx, req.credential, sim))
        .sort((a, b) => (a.asOf === b.asOf ? b.version - a.version : a.asOf < b.asOf ? 1 : -1))
        .map(summaryOf),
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
  handle: (req, ctx) => {
    const sim = ctx.state.weeklyIssues.get(req.params.id ?? '');
    if (sim === undefined || !linesVisible(ctx, req.credential, sim))
      return problem(404, 'not-found', NOT_FOUND, { instance: req.url.pathname, simulated: true });
    return jsonResponse(200, detailOf(sim), { simulated: true });
  },
});
