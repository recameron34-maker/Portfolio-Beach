import brand from '../../../../../config/brand.json';
import clientReportsConfig from '../../../../../config/client_reports.json';
import definitions from '../../../../../config/definitions.json';
import templatesConfig from '../../../../../config/report_templates.json';
import {
  addMonths,
  containingQuarterEnd,
  isQuarterEnd,
  latestQuarterEndOnOrBefore,
} from '@pb/calc';
import {
  canonicalJson,
  clientList,
  investmentDetail,
  isPackageRun,
  readClientReports,
  realizationOutlookDetail,
  reportOverridePath,
  reportOverrideSetBody,
  reportOverrideWithdrawBody,
  reportPackageCommandBody,
  reportPackageContent,
  reportPackageCreateBody,
  reportPackageFileQuery,
  reportPackageSendBack,
  reportTemplates,
  seesAllClients,
} from '@pb/contracts';
import type {
  ClientList,
  ClientReports,
  QaFindingRow,
  ReportFileRefusal,
  ReportPackageDetail,
  ReportPackageList,
  ReportPackagePlannedFile,
  ReportPackageReviewCopy,
  ReportPackageRow,
} from '@pb/contracts';
import {
  FileNotWritableError,
  NoteRefusedError,
  buildPackageContent,
  confirmPackageNotes,
  fileLockOf,
  fileRefusalOf,
  lintTemplates,
  listedFileOrder,
  packageFilesAhead,
  packageFilesFor,
  packageFilesRenderer,
  packageNoteCiter,
  overrideMarksOf,
  packagePositionCount,
  packagePriorRelease,
  plannedPackageFiles,
  qaOverridesOf,
  qaPassed,
  renderSettingsOf,
  reviewLockOf,
  runReportQa,
} from '@pb/report-engine';
import type {
  LiveOverride,
  PackageContent,
  PackageFilesRenderer,
  PackageFilesResult,
  PackageRenderSettings,
  PositionSource,
  QaSettings,
  Realization,
  ReportTemplateFile,
} from '@pb/report-engine';
import {
  REVIEW_COPY_REFUSAL,
  attempt,
  disclosureCiter,
  overrideCommandRecord,
  overrideElementOf,
  packageCommandRecord,
  packageGenerationRefusal,
  packageHasReviewCopies,
  packagePlansFiles,
  packageStepIsInvestorRelations,
  reportOverrideMachine,
  reportingPackageMachine,
} from '@pb/workflows';
import type {
  PackagePositionCounts,
  PackagePriorRelease,
  ReportingPackageCommand,
} from '@pb/workflows';
import { dayOf, zoneOfPerson } from '../../lib/day.js';
import { sha256Hex, subtleCrypto } from '../hash.js';
import { versionsNow } from '../overlay.js';
import {
  bytesResponse,
  jsonResponse,
  problem,
  validationProblem,
  workflowProblem,
} from '../problems.js';
import { ensureValuations } from '../state.js';
import type { SimActor, SimPackageFile, SimReportPackage } from '../state.js';
import {
  SYSTEM_ACTOR,
  actorFor,
  byText,
  canOpen,
  defineSimRoute,
  personOf,
  recordActivity,
  staleIfMatch,
  walledPosition,
} from './common.js';
import type { SimContext, SimRequest } from './common.js';
import { libraryVersions } from './disclosures.js';
import { sessionStatisticCiter, sessionStatisticRefusals } from './statistics.js';

/*
 * Reporting packages in the static preview (docs/04 M14, docs/18 section 5, docs/08 section 7,
 * decision 0024), the way apps/api/src/packages/packages.service.ts serves them. Nothing is
 * recorded: the synthetic book seeds no package, so the session holds the package the area opens
 * on, which the simulation makes with its own commands (the end of this file), and the packages
 * investor relations start in it; a reload or a reset forgets them and makes the first again.
 *
 * A package is client data. The roles of the contract read it (the dispatcher's guard), each
 * within the clients it reads: the roles that read every client, and investor relations
 * entitled to the client. Anything else is 404, never 403, so nothing says a package exists.
 *
 * Generating writes the content the API writes, by the same shared rule (buildPackageContent of
 * @pb/report-engine), from what the acting credential's own recordings hold: the client's
 * commitments in its recorded client list, and the one-pager of every position it may open,
 * with the names on it. The sentences of the notes are those of config/definitions.json, the
 * block the API reads (decision 0031, D7). The marks are the versions as they stand in this session, so a mark
 * locked here counts and one reopened here no longer does, each for the quarter it reports for
 * by the tolerance the API reads; the flows are the recorded ones. The
 * QA rules then run over the snapshot and the system step states the outcome (qaPass or qaFail),
 * never the caller. Every command runs through reportingPackageMachine, and everything that can
 * refuse comes before the first change.
 *
 * An approval keeps the package's files as the API's does (decision 0031, D10 and D13; "As
 * built: Group D, S21"): the shared renderer, made with the size limit and the placeholder of
 * config, renders in the browser the workbook and a Word document for each vehicle of the
 * content, from the content, the templates and the lock, and the session holds the bytes.
 * Nothing is added to the recorded files. The file route answers those bytes to whoever reads
 * the package, a document by the place of its vehicle in the query.
 *
 * A package is read by whoever reads its client and every position in it (decision 0031, D11):
 * a package that holds a position behind a wall the reader is outside is 404 with its file, by
 * the rule the other simulated routes ask a wall with (canOpen).
 */

const NOT_FOUND = 'Reporting package not found';
const FILE_NOT_FOUND = 'Report file not found';
const CLIENT_NOT_FOUND = 'Client not found';
const EXPLANATION_NOT_HELD = 'An explanation names a position the package does not hold';
const CLIENTS_PATH = '/api/v1/clients';
const PACKAGES_PATH = '/api/v1/report-packages';

export const notFound = (instance: string): Response =>
  problem(404, 'not-found', NOT_FOUND, { instance, simulated: true });

let settingsCache: QaSettings | null = null;
/**
 * The QA settings of config/definitions.json, the two keys the API reads (rule 9): the
 * roll-forward tolerance in dollars and how many movers a package lists. A missing or
 * malformed key throws, naming it; no default stands in for it.
 */
export function previewQaSettings(): QaSettings {
  if (settingsCache !== null) return settingsCache;
  const config = definitions as {
    rollForwardToleranceUsd?: unknown;
    reporting?: { weeklyMoversCount?: unknown };
  };
  const tolerance = config.rollForwardToleranceUsd;
  if (typeof tolerance !== 'number' || !Number.isFinite(tolerance))
    throw new Error('config/definitions.json: rollForwardToleranceUsd is missing or not a number');
  const movers = config.reporting?.weeklyMoversCount;
  if (typeof movers !== 'number' || !Number.isInteger(movers) || movers < 0)
    throw new Error(
      'config/definitions.json: reporting.weeklyMoversCount is missing or not a whole number',
    );
  settingsCache = { toleranceUsd: String(tolerance), moversCount: movers };
  return settingsCache;
}

/**
 * How many days a mark may be dated from the quarter end it reports for
 * (`priorYearPeriodEndToleranceDays`, the key the API reads): the tolerance the valuation board
 * and the weekly report match a quarter with. A missing or malformed key throws.
 */
export function previewPeriodEndToleranceDays(): number {
  const days: unknown = (definitions as { priorYearPeriodEndToleranceDays?: unknown })
    .priorYearPeriodEndToleranceDays;
  if (typeof days !== 'number' || !Number.isInteger(days) || days < 0)
    throw new Error(
      'config/definitions.json: priorYearPeriodEndToleranceDays is missing or not a whole number',
    );
  return days;
}

let templatesCache: ReportTemplateFile | null = null;
/**
 * config/report_templates.json as the API loads it at start: read against its contract, then
 * linted (decision 0031, D6). A file with a problem throws, naming where; none is used.
 */
export function previewReportTemplates(): ReportTemplateFile {
  if (templatesCache === null) {
    const file = reportTemplates.parse(templatesConfig);
    const problems = lintTemplates(file);
    if (problems.length > 0)
      throw new Error(`config/report_templates.json: ${problems.join('; ')}`);
    templatesCache = file;
  }
  return templatesCache;
}

let clientReportsCache: ClientReports | null = null;
/**
 * config/client_reports.json as the API loads it at start, read by the same `readClientReports`
 * against the templates (decision 0031 D24): a code the templates cannot give throws, naming it
 * and its place, as the API refuses to start and the preview's build stops; none is left out.
 */
export function previewClientReports(): ClientReports {
  clientReportsCache ??= readClientReports(clientReportsConfig, previewReportTemplates());
  return clientReportsCache;
}

let renderCache: PackageRenderSettings | null = null;
/**
 * What the API reads at start to render a file (apps/api/src/composition.ts), read by the same
 * `renderSettingsOf`: the size limit of `reporting.fileMaxBytes`, and the missing-value
 * placeholder and the colours of config/brand.json. A missing or malformed key throws, naming
 * it; no default stands in for it.
 */
export function previewRenderSettings(): PackageRenderSettings {
  renderCache ??= renderSettingsOf(definitions, brand);
  return renderCache;
}

let rendererCache: PackageFilesRenderer | null = null;
/** The renderer of a package's files as the API makes it at start, with the settings above. */
export function previewFileRenderer(): PackageFilesRenderer {
  rendererCache ??= packageFilesRenderer(previewRenderSettings());
  return rendererCache;
}

const entitled = (actor: SimActor, clientId: string): boolean =>
  (actor.clientIds ?? []).includes(clientId);

/**
 * Whether the credential reads every position the package names (the wall half of the select
 * policy, pb.content_lines_visible and pb.change_log_visible): each line's position, each
 * position its prior release is keyed by, and each position an override in its change log
 * names, is one it may open. An override stays in the change log once a later generation no
 * longer holds its position, and so does the wall of that position (migration 0044). A number
 * the book and the session do not know is not readable, and neither is an element that names
 * no position. A package with no content and no override names none.
 * "May open" is the answer of the position's own page (canOpen), which the API builds from a
 * position read with its company, its sponsor and its vehicle: so a wall on a position's sponsor
 * hides the package here as pb.position_readable hides it there (migration 0044).
 */
function linesVisible(ctx: SimContext, credential: string, sim: SimReportPackage): boolean {
  // The lines, the positions the prior release is keyed by (one may no longer be a line), and
  // the positions the overrides of the change log name (one may have left the content).
  const refs: (string | null)[] = [
    ...(sim.content?.lines ?? []).map((line) => line.ref),
    ...Object.keys(sim.content?.priorRelease?.endNav ?? {}),
    ...sim.changeLog.flatMap((entry) =>
      'elementId' in entry ? [overrideElementOf(entry.elementId)?.ref ?? null] : [],
    ),
  ];
  if (refs.length === 0) return true;
  const idOf = new Map<string, string>();
  for (const inv of ctx.book?.investments ?? []) idOf.set(inv.investmentNumber, inv.id);
  for (const [id, created] of ctx.state.investments) idOf.set(created.detail.investmentNumber, id);
  return refs.every((ref) => {
    const id = ref === null ? undefined : idOf.get(ref);
    return id !== undefined && canOpen(ctx, credential, id);
  });
}

/**
 * Who reads a package (the select policy of rpt.package): the roles that read every client and
 * whoever is entitled to its client, each only when they read every position in it.
 */
export const visibleTo = (
  ctx: SimContext,
  req: SimRequest<unknown>,
  sim: SimReportPackage,
): boolean =>
  (seesAllClients(req.actor.roles) || entitled(req.actor, sim.client.id)) &&
  linesVisible(ctx, req.credential, sim);

/**
 * Who may move a package. Its update policy first: investor relations entitled to its client,
 * and approvers and operations, who read every client. Then the step itself, as the API asks
 * it: one the table gives to investor relations is taken for a client the person is entitled to
 * (SEC-5.2), whatever second role lets them read or move the package. The machine then names
 * the role each step needs. For a person with one role this is the same as reading the package;
 * it differs only for investor relations who hold a second role without the entitlement.
 */
const movableBy = (
  actor: SimActor,
  sim: SimReportPackage,
  command: ReportingPackageCommand,
): boolean => {
  const isEntitled = entitled(actor, sim.client.id);
  const admitted =
    (actor.roles.includes('investor_relations') && isEntitled) ||
    actor.roles.includes('approver') ||
    actor.roles.includes('operations');
  return (
    admitted && (isEntitled || !packageStepIsInvestorRelations(sim.state, command, actor.roles))
  );
};

/** The counts of the latest QA run, read from its findings. */
export function qaOf(sim: Pick<SimReportPackage, 'findings'>): ReportPackageRow['qa'] {
  return {
    runNo: sim.findings[0]?.runNo ?? null,
    findings: sim.findings.length,
    failed: sim.findings.filter((f) => !f.passed).length,
    overridden: sim.findings.filter((f) => f.override !== null).length,
  };
}

/**
 * Why a package has no file, or null when it has one or may still get one, as the API tells it
 * (fileRefusalFor): before approval what the content and the templates tell without a render;
 * after an approval that kept none, the renderer's own answer for that approval's lock. A read
 * never fails on a render: what the templates of today cannot hold tells no reason. In Draft
 * only the basis tells one: the content kept from before a send back is about to be built anew.
 */
function fileRefusalFor(
  sim: Pick<
    SimReportPackage,
    'state' | 'content' | 'files' | 'contentHash' | 'approvedAt' | 'version'
  >,
): ReportFileRefusal | null {
  if (sim.content === null || sim.files.length > 0) return null;
  const early = fileRefusalOf(sim.content, previewReportTemplates());
  if (sim.state === 'Draft') return early === 'net_basis' ? early : null;
  if (early !== null || sim.contentHash === null || sim.approvedAt === null) return early;
  try {
    const again = previewFileRenderer()(
      sim.content,
      previewReportTemplates(),
      fileLockOf({
        version: sim.version,
        contentHash: sim.contentHash,
        approvedAt: sim.approvedAt,
        zone: zoneOfPerson(),
      }),
    );
    return 'refused' in again ? again.refused : null;
  } catch (error) {
    if (error instanceof FileNotWritableError) return null;
    throw error;
  }
}

/**
 * The files a package will have at approval, each with a review copy, at QA passed and In review
 * alone, as the API names them (reviewCopiesOf): from the content and the templates, with no render.
 */
function reviewCopiesOf(
  sim: Pick<SimReportPackage, 'state' | 'content' | 'version'>,
): ReportPackageReviewCopy[] {
  if (sim.content === null || !packageHasReviewCopies(sim.state)) return [];
  const planned = plannedPackageFiles(
    sim.content,
    previewReportTemplates(),
    reviewLockOf(sim.version),
  );
  return 'refused' in planned ? [] : planned;
}

/**
 * The files a package will become at its approval, from Generated to In review, as the API names
 * them (plannedFilesOf, S25 decision 8): from the latest content and the templates, with no render.
 */
function plannedFilesOf(
  sim: Pick<SimReportPackage, 'state' | 'content'>,
): ReportPackagePlannedFile[] {
  if (sim.content === null || !packagePlansFiles(sim.state)) return [];
  return packageFilesAhead(sim.content, previewReportTemplates());
}

/** The detail of the contract: the package as the session holds it, less what only the machine reads, the bytes of its files and the records of an approval sent back. */
const detailOf = ({
  submittedBy: _submittedBy,
  records: _records,
  ...sim
}: SimReportPackage): ReportPackageDetail => ({
  ...sim,
  qa: qaOf(sim),
  releasedOn: sim.releasedAt === null ? null : dayOf(sim.releasedAt),
  files: sim.files.map(({ body: _body, ...file }) => file),
  fileRefusal: fileRefusalFor(sim),
  reviewCopies: reviewCopiesOf(sim),
  plannedFiles: plannedFilesOf(sim),
});

/**
 * The system step of an approval (docs/18 section 18), as the API's keepFiles: every file the
 * package can have (its workbook, then a document for each vehicle of its content), rendered
 * from its content, the templates and the lock, each with the SHA-256 of its bytes. A package
 * that can have no file keeps none.
 */
async function renderFiles(
  sim: SimReportPackage,
  contentHash: string,
  approvedAt: string,
): Promise<SimPackageFile[]> {
  if (sim.content === null) return [];
  const templates = previewReportTemplates();
  const rendered = previewFileRenderer()(
    sim.content,
    templates,
    fileLockOf({ version: sim.version, contentHash, approvedAt, zone: zoneOfPerson() }),
  );
  if ('refused' in rendered) return [];
  // Listed as the API lists them: by code, then by the vehicle's place, no vehicle first.
  const ordered = [...rendered].sort(listedFileOrder);
  return Promise.all(
    ordered.map(async (made) => ({
      code: made.code,
      templateVersion: made.templateVersion,
      format: made.format,
      vehicleRef: made.vehicleRef,
      title: titleOfTemplate(templates, made.code, made.templateVersion),
      fileName: made.fileName,
      mediaType: made.mediaType,
      bytes: made.bytes.length,
      sha256: await sha256Hex(made.bytes),
      body: made.bytes,
    })),
  );
}

/** The title of the template a file was made with: the renderer made it, so the file holds it. */
function titleOfTemplate(templates: ReportTemplateFile, code: string, version: number): string {
  const template = templates.templates.find((t) => t.code === code && t.version === version);
  if (template === undefined) throw new Error('a rendered file has no template on record');
  return template.title;
}

/** The list row: the package without what only its detail carries. */
function rowOf(sim: SimReportPackage): ReportPackageRow {
  return {
    id: sim.id,
    client: sim.client,
    periodEnd: sim.periodEnd,
    asOf: sim.asOf,
    basis: sim.basis,
    label: sim.label,
    version: sim.version,
    state: sim.state,
    preparedBy: sim.preparedBy,
    reviewer: sim.reviewer,
    approvedAt: sim.approvedAt,
    releasedAt: sim.releasedAt,
    qa: qaOf(sim),
    rowVersion: sim.rowVersion,
  };
}

const answer = (sim: SimReportPackage, status = 200): Response =>
  jsonResponse(status, detailOf(sim), { simulated: true, etag: sim.rowVersion });

/** GET /api/v1/report-packages: the packages of the clients the caller reads, newest period first, then by client, basis and version. */
export const reportPackagesRoute = defineSimRoute({
  method: 'GET',
  path: '/api/v1/report-packages',
  what: 'query',
  body: null,
  handle: async (req, ctx) => {
    await openReporting(ctx);
    const items = [...ctx.state.reportPackages.values()]
      .filter((sim) => visibleTo(ctx, req, sim))
      .sort(
        (a, b) =>
          byText(b.periodEnd, a.periodEnd) ||
          byText(a.client.name, b.client.name) ||
          byText(a.basis, b.basis) ||
          b.version - a.version,
      )
      .map(rowOf);
    const body: ReportPackageList = { items };
    return jsonResponse(200, body, { simulated: true });
  },
});

/** GET /api/v1/report-packages/{id}: one package with its snapshot, the findings of its latest run and its change log. */
export const reportPackageRoute = defineSimRoute({
  method: 'GET',
  path: '/api/v1/report-packages/{id}',
  what: 'package',
  body: null,
  handle: async (req, ctx) => {
    await openReporting(ctx);
    const sim = ctx.state.reportPackages.get(req.params.id ?? '');
    if (sim === undefined || !visibleTo(ctx, req, sim)) return notFound(req.url.pathname);
    return answer(sim);
  },
});

/**
 * GET /api/v1/report-packages/{id}/files/{code}: the kept file of the package's approval, by its
 * template code and, for a file of one vehicle, by the vehicle's place in the query, as an
 * attachment. 404 for a package, a file or a position that is not the reader's. Each download is
 * one event that names the file and holds nothing of it (SEC-11.1, SEC-11.4).
 */
export const reportPackageFileRoute = defineSimRoute({
  method: 'GET',
  path: '/api/v1/report-packages/{id}/files/{code}',
  what: 'file',
  body: null,
  query: reportPackageFileQuery,
  handle: async (req, ctx) => {
    await openReporting(ctx);
    const instance = req.url.pathname;
    const sim = ctx.state.reportPackages.get(req.params.id ?? '');
    const file =
      sim === undefined || !visibleTo(ctx, req, sim)
        ? undefined
        : // A file of the whole package answers with no vehicle, a file of one vehicle with its own.
          sim.files.find(
            (f) => f.code === req.params.code && f.vehicleRef === (req.query.vehicle ?? null),
          );
    if (sim === undefined || file === undefined)
      return problem(404, 'not-found', FILE_NOT_FOUND, { instance, simulated: true });
    recordActivity(ctx, req.actor, {
      action: 'report_package.file_download',
      entity: 'report_package',
      entityId: sim.id,
      reason: null,
      from: null,
      to: null,
      details: {
        code: file.code,
        format: file.format,
        sha256: file.sha256,
        bytes: file.bytes,
        ...(file.vehicleRef === null ? {} : { vehicleRef: file.vehicleRef }),
      },
    });
    return bytesResponse(file.body, {
      mediaType: file.mediaType,
      fileName: file.fileName,
      simulated: true,
    });
  },
});

/**
 * GET /api/v1/report-packages/{id}/files/{code}/review: a review copy of a file the package will
 * have at approval (decision 0031, D19), as the API's reviewCopy: rendered on request from the
 * stored content with the review lock by the shared renderer, and never kept. The kept file's 404
 * for a package or a position that is not the reader's, a net package and a file the package will
 * not have; 422 outside QA passed and In review. Each copy is one event that names the file and
 * holds nothing of it (SEC-11.1, SEC-11.4).
 */
export const reportPackageReviewRoute = defineSimRoute({
  method: 'GET',
  path: '/api/v1/report-packages/{id}/files/{code}/review',
  what: 'review copy',
  body: null,
  query: reportPackageFileQuery,
  handle: async (req, ctx) => {
    await openReporting(ctx);
    const instance = req.url.pathname;
    const absent = () => problem(404, 'not-found', FILE_NOT_FOUND, { instance, simulated: true });
    const sim = ctx.state.reportPackages.get(req.params.id ?? '');
    if (sim === undefined || !visibleTo(ctx, req, sim)) return absent();
    if (sim.content === null || !packageHasReviewCopies(sim.state))
      return problem(422, 'workflow-precondition', REVIEW_COPY_REFUSAL, {
        instance,
        simulated: true,
      });
    let rendered: PackageFilesResult;
    try {
      rendered = previewFileRenderer()(
        sim.content,
        previewReportTemplates(),
        reviewLockOf(sim.version),
      );
    } catch (error) {
      if (error instanceof FileNotWritableError)
        return problem(422, error.problem, error.message, { instance, simulated: true });
      throw error;
    }
    const copy =
      'refused' in rendered
        ? undefined
        : rendered.find(
            (made) =>
              made.code === req.params.code && made.vehicleRef === (req.query.vehicle ?? null),
          );
    if (copy === undefined) return absent();
    recordActivity(ctx, req.actor, {
      action: 'report_package.review_copy',
      entity: 'report_package',
      entityId: sim.id,
      reason: null,
      from: null,
      to: null,
      details: {
        code: copy.code,
        format: copy.format,
        sha256: await sha256Hex(copy.bytes),
        bytes: copy.bytes.length,
        ...(copy.vehicleRef === null ? {} : { vehicleRef: copy.vehicleRef }),
      },
    });
    return bytesResponse(copy.bytes, {
      mediaType: copy.mediaType,
      fileName: copy.fileName,
      simulated: true,
    });
  },
});

/**
 * POST /api/v1/report-packages (investor relations): a Draft for a client the caller is entitled
 * to, a quarter and a basis. One is in progress at a time for the three; once that one is
 * Released the next is a new version and needs a reason. The as-of date is the body's, else the
 * date of the recordings, which is the preview's own date as the API's clock is its own; one
 * after that date is refused.
 */
export const createReportPackageRoute = defineSimRoute({
  method: 'POST',
  path: '/api/v1/report-packages',
  what: 'body',
  body: reportPackageCreateBody,
  idempotent: true,
  handle: async (req, ctx) => {
    await openReporting(ctx);
    const instance = req.url.pathname;
    const body = req.body;
    const refusal = { instance, simulated: true } as const;
    const today = ctx.recordings.asOf;
    const asOf = body.asOf ?? today;
    if (!isQuarterEnd(body.periodEnd))
      return problem(400, 'validation', 'Invalid body', {
        ...refusal,
        errors: [{ path: 'periodEnd', message: 'A package period is a calendar quarter end' }],
      });
    if (asOf < body.periodEnd)
      return problem(400, 'validation', 'Invalid body', {
        ...refusal,
        errors: [{ path: 'asOf', message: 'The as-of date is on or after the period end' }],
      });
    // The record cannot be read as of a day that has not come, so a quarter that has not ended
    // is never packaged, whatever as-of date the caller names.
    if (asOf > today)
      return problem(400, 'validation', 'Invalid body', {
        ...refusal,
        errors: [{ path: 'asOf', message: 'The as-of date is not after today' }],
      });
    // A client the caller is not entitled to does not exist for it (SEC-5.2). The database lets
    // investor relations prepare a package only for a client they are entitled to, whatever a
    // second role lets them read, so the entitlement is asked for here and not the read alone.
    const client = entitled(req.actor, body.clientId)
      ? ctx.recordings
          .read(req.credential, CLIENTS_PATH, clientList)
          ?.items.find((c) => c.id === body.clientId)
      : undefined;
    if (client === undefined) return problem(404, 'not-found', CLIENT_NOT_FOUND, refusal);

    const packages = ctx.state.reportPackages;
    let latest: SimReportPackage | undefined;
    for (const sim of packages.values()) {
      if (
        sim.client.id === body.clientId &&
        sim.periodEnd === body.periodEnd &&
        sim.basis === body.basis &&
        (latest === undefined || sim.version > latest.version)
      )
        latest = sim;
    }
    if (latest !== undefined && latest.state !== 'Released')
      return problem(
        409,
        'workflow-transition',
        'A package for this client, period and basis is already in progress',
        refusal,
      );
    if (latest !== undefined && body.correctionReason === undefined)
      return problem(
        422,
        'workflow-precondition',
        'A package for this client, period and basis was released; a new version needs a reason',
        refusal,
      );
    const version = latest === undefined ? 1 : latest.version + 1;
    const correctionReason = version === 1 ? null : (body.correctionReason ?? null);
    const sim: SimReportPackage = {
      id: ctx.env.newId(),
      client: { id: client.id, name: client.name },
      periodEnd: body.periodEnd,
      asOf,
      basis: body.basis,
      label: body.label,
      version,
      state: 'Draft',
      preparedBy: personOf(req.actor),
      reviewer: null,
      approvedAt: null,
      releasedAt: null,
      rowVersion: 1,
      correctionReason,
      contentHash: null,
      releasedBy: null,
      content: null,
      findings: [],
      tieOutExplanations: {},
      changeLog: [],
      sendBacks: [],
      overrides: [],
      submittedBy: null,
      files: [],
      distributions: [],
      records: [],
    };
    packages.set(sim.id, sim);
    recordActivity(ctx, req.actor, {
      action: 'report_package.create',
      entity: 'report_package',
      entityId: sim.id,
      reason: correctionReason,
      from: null,
      to: 'Draft',
      details: { version },
    });
    return answer(sim, 201);
  },
});

/** The answer of a generate while the preview carries nothing to build the package from. */
const unavailable = (instance: string, detail: string): Response =>
  problem(503, 'unavailable', detail, { instance, simulated: true });

/**
 * The outlook on record of a position as the credential reads it, as generation in the API reads
 * mon.realization_outlook (decision 0031, S24 decision 1): one set in this session, else the
 * credential's recorded answer where it holds a row (a row has the time it was set; the default
 * the API answers for no row has none), else none.
 */
function outlookOf(ctx: SimContext, credential: string, investmentId: string): Realization | null {
  const set = ctx.state.outlooks.get(investmentId);
  if (set !== undefined) return set.outlook;
  const recorded = ctx.recordings.read(
    credential,
    `/api/v1/monitoring/outlook/${encodeURIComponent(investmentId)}`,
    realizationOutlookDetail,
  );
  return recorded === undefined || recorded.setAt === null ? null : recorded.outlook;
}

/** The overrides in force on a package: each shows in its line from the next generation on. */
const liveOverrides = (sim: Pick<SimReportPackage, 'overrides'>): LiveOverride[] =>
  sim.overrides
    .filter((o) => o.withdrawn === null)
    .map(({ elementId, value }) => ({ elementId, value }));

/**
 * The positions the credential may open, as its own recordings hold them: every position the
 * book names and every one a simulated close created, with the one-pager the credential reads
 * (a walled position it cannot open is not there at all), the versions of its marks as they
 * stand in this session, its recorded approved flows and its outlook on record. The book gives
 * the ids only.
 */
function positionsOf(
  ctx: SimContext,
  credential: string,
  bookIds: readonly string[],
): PositionSource[] {
  const sims = ensureValuations(ctx.state, ctx.recordings);
  const out: PositionSource[] = [];
  for (const id of new Set([...bookIds, ...ctx.state.investments.keys()])) {
    if (!canOpen(ctx, credential, id)) continue;
    const detail =
      ctx.state.investments.get(id)?.detail ??
      ctx.recordings.read(
        credential,
        `/api/v1/investments/${encodeURIComponent(id)}`,
        investmentDetail,
      );
    if (detail === undefined) continue;
    out.push({
      ref: detail.investmentNumber,
      vehicleRef: detail.vehicleId,
      companyName: detail.companyName,
      vehicleName: detail.vehicleName,
      sponsorName: detail.sponsorName,
      entryDate: detail.entryDate,
      entryDateKnown: detail.entryDateKnown,
      exitDate: detail.exitDate,
      valuations: versionsNow(
        { credential, recordings: ctx.recordings, state: ctx.state },
        sims,
        id,
      ),
      flows: detail.cashFlows,
      // The made-up record states no totals: every payment of it is dated.
      statements: [],
      outlook: outlookOf(ctx, credential, id),
    });
  }
  return out;
}

/**
 * The packages released in this session to a client on a basis, whoever reads them: what the
 * API's system actor reads of rpt.package past the walls. Nothing is recorded, so a release made
 * here is the prior release of the next one until a reload or a reset.
 */
const releasedTo = (
  ctx: SimContext,
  clientId: string,
  basis: SimReportPackage['basis'],
): SimReportPackage[] =>
  [...ctx.state.reportPackages.values()].filter(
    (p) => p.client.id === clientId && p.basis === basis && p.state === 'Released',
  );

/**
 * The content of a package from the record as the credential reads it, by the shared rule the
 * API writes it with (buildPackageContent): the client's commitments in the credential's own
 * recorded client list, the positions it may open (positionsOf), the releases of this session
 * it reads (`released`), the files its client's spec gives it (S25), the notes the session's
 * disclosure library cites at the period end for them and the statistics the session's register
 * cites for them. Throws NoteRefusedError, as the API refuses, when the library cannot cite a
 * note or the register a statistic the package cites.
 */
function contentFor(
  ctx: SimContext,
  positions: readonly PositionSource[],
  client: ClientList['items'][number],
  pkg: Pick<SimReportPackage, 'periodEnd' | 'asOf' | 'label' | 'basis' | 'overrides'>,
  explanations: Readonly<Record<string, string>>,
  released: readonly SimReportPackage[],
): PackageContent {
  // The files the package becomes by its client's spec at the name the record holds, as the API
  // records them, each at the version that serves the basis now.
  const templates = previewReportTemplates();
  const files = packageFilesFor(previewClientReports(), templates, client.name, pkg.basis);
  return buildPackageContent(
    {
      clientRef: client.id,
      // The name the package was started under is the one the recorded client list holds.
      clientName: client.name,
      periodEnd: pkg.periodEnd,
      asOf: pkg.asOf,
      label: pkg.label,
      basis: pkg.basis,
      commitments: client.vehicles.map((v) => ({
        vehicleRef: v.vehicleId,
        ownershipPct: v.ownershipPct,
      })),
      positions,
      // The releases to the client on the basis as the credential reads them: the tie-out reads
      // the last one before this quarter, which the machine has held to be the last one of the
      // session (readBook).
      released: released.map((p) => ({
        periodEnd: p.periodEnd,
        version: p.version,
        lines: p.content?.lines ?? null,
      })),
      explanations,
      moversCount: previewQaSettings().moversCount,
      toleranceDays: previewPeriodEndToleranceDays(),
    },
    {
      notes: packageNoteCiter(disclosureCiter(libraryVersions(ctx)), templates, pkg.basis, files),
      files,
      overrides: liveOverrides(pkg),
      statistics: sessionStatisticCiter(ctx, templates, pkg.basis, files),
    },
  );
}

/**
 * A generation: its command and explanations, the book as the credential reads it with the two
 * counts, and the releases it reads with the two picks of the release the package ties to.
 */
interface Generation {
  command: 'generate' | 'regenerate';
  explanations: Readonly<Record<string, string>>;
  client: ClientList['items'][number];
  positions: PositionSource[];
  counts: PackagePositionCounts;
  released: SimReportPackage[];
  priorRelease: PackagePriorRelease;
}

/**
 * The book of a generation as the credential reads it, and the two counts of every position or
 * no package (decision 0031 S11) by the rule the API counts with (packagePositionCount): every
 * position of the client's vehicles the book and this session hold, sold or not and walled or not
 * (what pb.client_position_counts counts in the API), and the ones the credential opens. Beside it,
 * the releases to the client on the basis, and the two picks of the release the package ties to
 * (decision 0031, "Amended: S11, the prior release") by the snapshot's own rule
 * (packagePriorRelease): among every release of the session (what the API's system actor reads)
 * and among those the caller reads. Without the client's record or the book there is nothing to
 * count or build from, and the preview says so.
 */
function readBook(
  ctx: SimContext,
  req: SimRequest<unknown>,
  sim: SimReportPackage,
  command: Generation['command'],
  explanations: Generation['explanations'],
): Generation | Response {
  const instance = req.url.pathname;
  const client = ctx.recordings
    .read(req.credential, CLIENTS_PATH, clientList)
    ?.items.find((c) => c.id === sim.client.id);
  if (client === undefined)
    return unavailable(instance, "This preview carries no record of the client's commitments");
  if (ctx.book === null)
    return unavailable(instance, 'This preview carries no book to build a package from');
  const commitments = client.vehicles.map((v) => ({ vehicleRef: v.vehicleId }));
  const positions = positionsOf(
    ctx,
    req.credential,
    ctx.book.investments.map((i) => i.id),
  );
  const onRecord = [
    ...ctx.book.investments,
    ...[...ctx.state.investments.values()].map(({ detail }) => detail),
  ].map((i) => ({
    ref: i.investmentNumber,
    vehicleRef: i.vehicleId,
    entryDate: i.entryDate,
  }));
  const releasedOnRecord = releasedTo(ctx, sim.client.id, sim.basis);
  const released = releasedOnRecord.filter((p) => visibleTo(ctx, req, p));
  const refOf = (release: SimReportPackage | null) =>
    release === null ? null : { periodEnd: release.periodEnd, version: release.version };
  return {
    command,
    explanations,
    client,
    positions,
    counts: {
      onRecord: packagePositionCount({
        periodEnd: sim.periodEnd,
        commitments,
        positions: onRecord,
      }),
      read: packagePositionCount({ periodEnd: sim.periodEnd, commitments, positions }),
    },
    released,
    priorRelease: {
      onRecord: refOf(packagePriorRelease(releasedOnRecord, sim.periodEnd)),
      read: refOf(packagePriorRelease(released, sim.periodEnd)),
    },
  };
}

/**
 * generate and regenerate: the content from the record as the caller reads it, the QA rules
 * over it, and the outcome stated by the system step. Two writes in the API (the snapshot as
 * the preparer, the outcome as the system), so the row version moves by two.
 */
function generate(
  ctx: SimContext,
  req: SimRequest<unknown>,
  sim: SimReportPackage,
  generation: Generation,
): Response {
  const instance = req.url.pathname;
  const { command, explanations } = generation;
  const kept = { ...sim.tieOutExplanations, ...explanations };

  let snapshot: PackageContent;
  try {
    snapshot = contentFor(
      ctx,
      generation.positions,
      generation.client,
      sim,
      kept,
      generation.released,
    );
  } catch (error) {
    // A note the library cannot cite refuses the generation by name, as the API does.
    if (!(error instanceof NoteRefusedError)) throw error;
    return problem(422, 'workflow-precondition', error.message, { instance, simulated: true });
  }
  // An explanation is for a position of this package: one for any other number is refused
  // before anything changes, in the API's words.
  const held = new Set(snapshot.lines.map((line) => line.ref));
  if (Object.keys(explanations).some((ref) => !held.has(ref)))
    return problem(400, 'validation', 'Invalid body', {
      instance,
      simulated: true,
      errors: [{ path: 'explanations', message: EXPLANATION_NOT_HELD }],
    });
  const found = runReportQa(
    snapshot,
    previewQaSettings(),
    qaOverridesOf(liveOverrides(sim), snapshot, previewReportTemplates(), sim.content),
  );
  const failed = found.filter((f) => !f.passed).length;
  const runNo = (sim.findings[0]?.runNo ?? 0) + 1;

  // The QA step: the system states what the rules found, through the machine as the API does.
  const step = attempt(
    reportingPackageMachine,
    'Generated',
    qaPassed(found) ? 'qaPass' : 'qaFail',
    {
      actorId: SYSTEM_ACTOR.actorId,
      actorRoles: [...SYSTEM_ACTOR.actorRoles],
      record: {},
    },
  );
  if (!step.ok) return workflowProblem(step, { instance, simulated: true });

  const from = sim.state;
  const findings: QaFindingRow[] = found
    .map((f) => ({ id: ctx.env.newId(), runNo, ...f, override: null }))
    // Failed first, then by rule and by what the finding is about: the API's order.
    .sort(
      (a, b) =>
        Number(a.passed) - Number(b.passed) ||
        byText(a.rule, b.rule) ||
        byText(a.entityRef, b.entityRef),
    );
  sim.state = step.to;
  // Read through the contract, as the API reads the stored snapshot back.
  sim.content = reportPackageContent.parse(snapshot);
  sim.findings = findings;
  // Nothing is kept for a position this generation does not hold, as the API keeps it.
  sim.tieOutExplanations = Object.fromEntries(
    Object.entries(kept).filter(([ref]) => held.has(ref)),
  );
  sim.changeLog = [
    ...sim.changeLog,
    {
      at: ctx.env.now(),
      by: personOf(req.actor),
      runNo,
      lines: snapshot.lines.length,
      findings: found.length,
      failed,
    },
  ];
  sim.rowVersion += 2;
  recordActivity(ctx, req.actor, {
    action: `report_package.${command}`,
    entity: 'report_package',
    entityId: sim.id,
    reason: null,
    from,
    to: step.to,
    details: { runNo, findings: found.length, failed },
  });
  return answer(sim);
}

/**
 * POST /api/v1/report-packages/{id}/commands (investor relations, approver, operations), in the
 * API's order: 404 for a package the caller cannot see or move, 412 for a stale If-Match, the
 * machine (403 role, 409 transition, 422 a missing reason, or someone who prepared the package
 * overriding its failed checks or approving it), then the write. overrideQa stamps the reason, the approver and the time on every failed finding of the
 * latest run. approve locks the content with SHA-256 over its canonical JSON, the text the API
 * hashes, and keeps the package's file; where the browser offers no SHA-256 the answer is 503
 * and nothing changes. sendBack (D18) takes the package to Draft with its reason, clears the
 * submitter, the reviewer, the approval time and the content hash, and keeps the files of that
 * approval as records that are no longer listed or served.
 */
export const reportPackageCommandRoute = defineSimRoute({
  method: 'POST',
  path: '/api/v1/report-packages/{id}/commands',
  what: 'command',
  body: reportPackageCommandBody,
  idempotent: true,
  handle: async (req, ctx) => {
    await openReporting(ctx);
    const instance = req.url.pathname;
    const body = req.body;
    const sim = ctx.state.reportPackages.get(req.params.id ?? '');
    if (sim === undefined || !visibleTo(ctx, req, sim) || !movableBy(req.actor, sim, body.command))
      return notFound(instance);
    const stale = staleIfMatch(req.headers, sim.rowVersion, instance);
    if (stale !== null) return stale;

    const from = sim.state;
    // A generation reads the book first, so the machine is told whether the preparer reads
    // every position of the client (decision 0031 S11) and the release the package ties to
    // (its amendment), as the API does. Where the preview carries nothing to read (a Response),
    // there is no count and no pick, and after the machine's own refusals the answer is that
    // the preview cannot build the package.
    const generation =
      body.command === 'generate' || body.command === 'regenerate'
        ? readBook(ctx, req, sim, body.command, body.explanations ?? {})
        : undefined;
    const result = attempt(reportingPackageMachine, from, body.command, {
      actorId: req.actor.userId,
      actorRoles: req.actor.roles,
      ...(body.command === 'overrideQa' || body.command === 'sendBack'
        ? { reason: body.reason }
        : {}),
      // Who prepared the package: whoever started it, everyone who ran a generation or set or
      // withdrew an override, and whoever submitted it. The machine refuses each of them where
      // the table says (SEC-5.6), and an override newer than the latest run where it says. A
      // generation also gives the counts, and is refused unless they are equal: a preparer who
      // reads fewer positions of the client than are on record would leave some out (decision
      // 0031 S11). And it gives the two picks of the last release, and is refused unless they
      // are one release: a preparer who cannot read it would tie the package to an older one,
      // or to none.
      record: {
        ...packageCommandRecord(
          {
            preparedBy: sim.preparedBy.id,
            changeLog: sim.changeLog.map((e) =>
              isPackageRun(e) ? { by: e.by.id } : { by: e.by.id, elementId: e.elementId },
            ),
            submittedBy: sim.submittedBy,
            // A refusal that names a position names its company as the content does.
            positionNames: new Map(
              Object.entries(sim.content?.names?.lines ?? {}).map(([ref, name]) => [
                ref,
                name.company,
              ]),
            ),
          },
          generation instanceof Response ? undefined : generation?.counts,
          generation instanceof Response ? undefined : generation?.priorRelease,
        ),
      },
    });
    if (!result.ok) {
      const refusal = packageGenerationRefusal(result);
      if (refusal === null) return workflowProblem(result, { instance, simulated: true });
      return generation instanceof Response
        ? generation
        : problem(refusal.status, refusal.code, refusal.detail, { instance, simulated: true });
    }

    // Never a Response here: with nothing to count, the machine refused the generation above.
    if (generation !== undefined)
      return generation instanceof Response ? generation : generate(ctx, req, sim, generation);

    const now = ctx.env.now();
    let reason: string | null = null;
    let details: Record<string, number> | undefined;
    if (body.command === 'overrideQa') {
      const override = { reason: body.reason, approver: personOf(req.actor), at: now };
      let overridden = 0;
      sim.findings = sim.findings.map((f) => {
        if (f.passed || f.override !== null) return f;
        overridden += 1;
        return { ...f, override };
      });
      reason = body.reason;
      details = { overridden };
    } else if (body.command === 'approve') {
      // The library judged again, as the API judges it: a note that is no longer the version in
      // effect at the period end refuses the approval by name, and nothing changes.
      try {
        confirmPackageNotes(
          sim.content ?? { periodEnd: sim.periodEnd },
          disclosureCiter(libraryVersions(ctx)),
          previewReportTemplates(),
          sim.basis,
        );
      } catch (error) {
        if (!(error instanceof NoteRefusedError)) throw error;
        return problem(422, 'workflow-precondition', error.message, { instance, simulated: true });
      }
      // So is the register: a statistic withdrawn, expired or recounted otherwise since refuses it.
      const withdrawn = sessionStatisticRefusals(ctx, sim.content?.statistics ?? []);
      if (withdrawn.length > 0)
        return problem(422, 'workflow-precondition', new NoteRefusedError(withdrawn).message, {
          instance,
          simulated: true,
        });
      if (subtleCrypto() === undefined)
        return unavailable(
          instance,
          'This browser offers SHA-256 only on secure (https) pages, so the content hash cannot be computed here.',
        );
      // The hash and the file come first: a render that throws leaves the package In review.
      const contentHash = await sha256Hex(canonicalJson(sim.content));
      let files: SimPackageFile[];
      try {
        files = await renderFiles(sim, contentHash, now);
      } catch (error) {
        // As the API: a cell the workbook cannot hold, or text a document cannot keep, is a 422
        // naming the place, never the value, and the package keeps no file.
        if (error instanceof FileNotWritableError)
          return problem(422, error.problem, error.message, { instance, simulated: true });
        throw error;
      }
      sim.contentHash = contentHash;
      sim.files = files;
      sim.reviewer = personOf(req.actor);
      sim.approvedAt = now;
    } else if (body.command === 'release') {
      // As the API: the register judged again at release as at approval (finding 7).
      const refused = sessionStatisticRefusals(ctx, sim.content?.statistics ?? []);
      if (refused.length > 0)
        return problem(422, 'workflow-precondition', new NoteRefusedError(refused).message, {
          instance,
          simulated: true,
        });
      sim.releasedAt = now;
      sim.releasedBy = personOf(req.actor);
    } else if (body.command === 'sendBack') {
      // As the API: the way back clears what the approval and the review set, keeps the content
      // to generate from, and the files of the approval stay as records nobody is served.
      sim.sendBacks = [
        ...sim.sendBacks,
        {
          at: now,
          by: personOf(req.actor),
          from: reportPackageSendBack.shape.from.parse(from),
          reason: body.reason,
        },
      ];
      sim.records = [...sim.records, ...sim.files];
      sim.files = [];
      sim.submittedBy = null;
      sim.reviewer = null;
      sim.approvedAt = null;
      sim.contentHash = null;
      reason = body.reason;
    } else {
      // submit: who sent the package to review stays on it, and never approves it.
      sim.submittedBy = req.actor.userId;
    }
    sim.state = result.to;
    sim.rowVersion += 1;
    recordActivity(ctx, req.actor, {
      action:
        body.command === 'sendBack' ? 'report_package.send_back' : `report_package.${body.command}`,
      entity: 'report_package',
      entityId: sim.id,
      reason,
      from,
      to: result.to,
      ...(details === undefined ? {} : { details }),
    });
    return answer(sim);
  },
});

/* ---- Overrides of an element of a package (docs/18 section 19, decision 0031 D23) ---- */

type OverrideMove =
  { command: 'set'; value: string; reason: string } | { command: 'withdraw'; reason: string };

/**
 * Sets or withdraws the override of one element of a package, in the API's order: 404 for a
 * package of a client the caller is not entitled to (every move is investor relations' own,
 * SEC-5.2), 412 for a stale If-Match, then the machine with the record the API reads
 * (overrideCommandRecord: the package's state, the positions of its latest content and the
 * marks of its files), so a refusal reads as the API's. The override takes effect at the next
 * generation; the change log names the person, the element and the value, and the activity
 * keeps the reason.
 */
function overrideMove(ctx: SimContext, req: SimRequest<unknown>, move: OverrideMove): Response {
  const instance = req.url.pathname;
  // The element of the path is checked first, as the API's controller checks it (finding 11).
  const path = reportOverridePath.safeParse({ elementId: req.params.elementId ?? '' });
  if (!path.success) return validationProblem(path.error, 'path', { instance, simulated: true });
  const { elementId } = path.data;
  const sim = ctx.state.reportPackages.get(req.params.id ?? '');
  if (sim === undefined || !visibleTo(ctx, req, sim) || !entitled(req.actor, sim.client.id))
    return notFound(instance);
  const stale = staleIfMatch(req.headers, sim.rowVersion, instance);
  if (stale !== null) return stale;
  const live = sim.overrides.find((o) => o.elementId === elementId && o.withdrawn === null);
  const result = attempt(
    reportOverrideMachine,
    live === undefined ? 'NotSet' : 'Set',
    move.command,
    {
      actorId: req.actor.userId,
      actorRoles: req.actor.roles,
      reason: move.reason,
      record: {
        ...overrideCommandRecord({
          packageState: sim.state,
          elementId,
          positions: sim.content?.lines.map((line) => line.ref) ?? null,
          marks: sim.content === null ? {} : overrideMarksOf(sim.content, previewReportTemplates()),
          value: move.command === 'set' ? move.value : null,
        }),
      },
    },
  );
  if (!result.ok) return workflowProblem(result, { instance, simulated: true });
  const value = move.command === 'set' ? move.value : live?.value;
  if (value === undefined) throw new Error('a withdrawal passed the machine with none live');

  const at = ctx.env.now();
  const by = personOf(req.actor);
  sim.overrides =
    live === undefined
      ? [
          ...sim.overrides,
          { elementId, value, reason: move.reason, setBy: by, setAt: at, withdrawn: null },
        ]
      : sim.overrides.map((o) =>
          o === live ? { ...o, withdrawn: { by, at, reason: move.reason } } : o,
        );
  sim.changeLog = [...sim.changeLog, { at, by, override: move.command, elementId, value }];
  sim.rowVersion += 1;
  recordActivity(ctx, req.actor, {
    action: `report_package.override_${move.command}`,
    entity: 'report_package',
    entityId: sim.id,
    reason: move.reason,
    from: sim.state,
    to: sim.state,
  });
  return answer(sim);
}

/** PUT /api/v1/report-packages/{id}/overrides/{elementId} (investor relations): a value of the element's closed list, with a reason. */
export const setOverrideRoute = defineSimRoute({
  method: 'PUT',
  path: '/api/v1/report-packages/{id}/overrides/{elementId}',
  what: 'override',
  body: reportOverrideSetBody,
  idempotent: true,
  handle: async (req, ctx) => {
    await openReporting(ctx);
    return overrideMove(ctx, req, { command: 'set', ...req.body });
  },
});

/** DELETE /api/v1/report-packages/{id}/overrides/{elementId} (investor relations): the live override withdrawn, with a reason. */
export const withdrawOverrideRoute = defineSimRoute({
  method: 'DELETE',
  path: '/api/v1/report-packages/{id}/overrides/{elementId}',
  what: 'override',
  body: reportOverrideWithdrawBody,
  idempotent: true,
  handle: async (req, ctx) => {
    await openReporting(ctx);
    return overrideMove(ctx, req, { command: 'withdraw', ...req.body });
  },
});

/* ---- The package the reporting area opens on (decision 0031, D34; docs/14 section 14) ---- */

/**
 * The id of the opening package: the same in every session, so a link to it still opens after a
 * reload or a reset has made it again.
 */
export const OPENING_PACKAGE_ID = '0a9e4c10-0000-4000-8000-000000000001';

interface OpeningCase {
  preparer: SimActor;
  approver: SimActor;
  clientId: string;
  periodEnd: string;
}

/**
 * The case the reporting area opens on, found by its properties and never by a name (docs/14
 * section 14): the quarter before the latest one the recordings have reached, and the first
 * client, in the order an approver's client list answers, that reports gross, has an investor
 * relations user entitled to it, is committed to no vehicle that holds a position behind a
 * wall, and whose preliminary gross package passes every rule of the gate and can have a file.
 * The rules are asked here, over the content the generation below will write, so nobody has to
 * override anything. Null where the recordings give no such case.
 */
function openingCase(ctx: SimContext): OpeningCase | null {
  const book = ctx.book;
  if (book === null) return null;
  const actors = ctx.recordings.users.flatMap((u) => actorFor(ctx, u.externalId) ?? []);
  const approver = actors.find((a) => a.roles.includes('approver'));
  if (approver === undefined) return null;
  const asOf = ctx.recordings.asOf;
  const periodEnd = containingQuarterEnd(addMonths(latestQuarterEndOnOrBefore(asOf), -3));
  const listed = ctx.recordings.read(approver.externalId, CLIENTS_PATH, clientList)?.items ?? [];
  for (const { id, reportingBases } of listed) {
    if (!reportingBases.includes('gross')) continue;
    const preparer = actors.find(
      (a) =>
        a.userId !== approver.userId && a.roles.includes('investor_relations') && entitled(a, id),
    );
    if (preparer === undefined) continue;
    // The client as the preparer's own recording holds it: the package is built from that.
    const client = ctx.recordings
      .read(preparer.externalId, CLIENTS_PATH, clientList)
      ?.items.find((c) => c.id === id);
    if (client === undefined) continue;
    const vehicles = new Set(client.vehicles.map((v) => v.vehicleId));
    if (book.investments.some((i) => vehicles.has(i.vehicleId) && walledPosition(ctx, i.id)))
      continue;
    let content: PackageContent;
    try {
      content = contentFor(
        ctx,
        positionsOf(
          ctx,
          preparer.externalId,
          book.investments.map((i) => i.id),
        ),
        client,
        { periodEnd, asOf, label: 'preliminary', basis: 'gross', overrides: [] },
        {},
        // The releases the preparer reads, as the generation below will read them.
        releasedTo(ctx, id, 'gross').filter((p) => linesVisible(ctx, preparer.externalId, p)),
      );
    } catch (error) {
      // A library that cannot cite the package's notes leaves the demo without an opening package.
      if (error instanceof NoteRefusedError) continue;
      throw error;
    }
    if (
      content.lines.length > 0 &&
      runReportQa(content, previewQaSettings()).every((f) => f.passed) &&
      fileRefusalOf(content, previewReportTemplates()) === null
    )
      return { preparer, approver, clientId: id, periodEnd };
  }
  return null;
}

/**
 * Makes the opening package with the simulation's own commands, each by the person the gate
 * requires: investor relations entitled to the client start it, generate it and submit it, an
 * approver who prepared none of it approves it, which keeps its file, and investor relations
 * release it. Every step runs through the routes above, so it is refused where a person's
 * would be, and it is on the session's activity under their names. Nothing is started where
 * nothing could be approved (a browser with no SHA-256). A reset while it is being made stops
 * it quietly: the next request of the area makes it afresh.
 */
async function makeOpeningPackage(ctx: SimContext): Promise<void> {
  if (subtleCrypto() === undefined) return;
  const found = openingCase(ctx);
  if (found === null) return;
  // The routes as a person's request reaches them, less the wait for this very package.
  const own: SimContext = { ...ctx, opensOnPackage: false };
  const request = (actor: SimActor, path: string, body: unknown): SimRequest<unknown> => ({
    credential: actor.externalId,
    actor,
    url: new URL(path, window.location.href),
    headers: new Headers(),
    params: path === PACKAGES_PATH ? {} : { id: OPENING_PACKAGE_ID },
    body,
    query: undefined,
  });
  const started = await createReportPackageRoute.handle(
    request(
      found.preparer,
      PACKAGES_PATH,
      reportPackageCreateBody.parse({
        clientId: found.clientId,
        periodEnd: found.periodEnd,
        basis: 'gross',
        label: 'preliminary',
      }),
    ),
    { ...own, env: { ...ctx.env, newId: () => OPENING_PACKAGE_ID } },
  );
  if (!started.ok) throw new Error(`the start answered ${started.status}`);
  const made = ctx.state.reportPackages.get(OPENING_PACKAGE_ID);
  const steps: [ReportingPackageCommand, SimActor][] = [
    ['generate', found.preparer],
    ['submit', found.preparer],
    ['approve', found.approver],
    ['release', found.preparer],
  ];
  for (const [command, actor] of steps) {
    if (ctx.state.reportPackages.get(OPENING_PACKAGE_ID) !== made) return;
    const answered = await reportPackageCommandRoute.handle(
      request(
        actor,
        `${PACKAGES_PATH}/${OPENING_PACKAGE_ID}/commands`,
        reportPackageCommandBody.parse({ command }),
      ),
      own,
    );
    if (!answered.ok) throw new Error(`${command} answered ${answered.status}`);
  }
}

/**
 * Waits for the opening package, making it when the reporting area first loads in the session
 * (and again after a reset). A fault is logged, which the probe fails on, and the area then
 * opens without it: no request of the area fails for it.
 */
export function openReporting(ctx: SimContext): Promise<void> {
  if (!ctx.opensOnPackage) return Promise.resolve();
  ctx.state.openingPackage ??= makeOpeningPackage(ctx).catch((error: unknown) => {
    console.error('preview: the opening package could not be made', error);
  });
  return ctx.state.openingPackage;
}
