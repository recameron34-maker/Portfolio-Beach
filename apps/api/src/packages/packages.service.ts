import { createHash } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import { and, asc, desc, eq, inArray, isNull, sql } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import { z } from 'zod';
import type { Logger } from 'pino';
import type { AdapterSet, Principal } from '@pb/adapters';
import { isQuarterEnd } from '@pb/calc';
import { canonicalJson, reportPackageContent, reportPackageFile } from '@pb/contracts';
import type {
  ClientReports,
  QaFindingRow,
  ReportOverrideSetBody,
  ReportOverrideWithdrawBody,
  ReportPackageCommandBody,
  ReportFileRefusal,
  ReportPackageContent,
  ReportPackageCreateBody,
  ReportPackageDetail,
  ReportPackageFile,
  ReportPackageList,
  ReportPackageLogEntry,
  ReportPackageOverride,
  ReportPackagePlannedFile,
  ReportPackageReviewCopy,
  ReportPackageRow,
  ReportPackageSendBack,
  ReportPackageState,
  ReportTemplates,
} from '@pb/contracts';
import { asSystemActor, schema } from '@pb/db';
import type { Tx } from '@pb/db';
import {
  FileNotWritableError,
  buildPackageContent,
  fileLockOf,
  fileRefusalOf,
  overrideMarksOf,
  packageFilesAhead,
  packageFilesFor,
  packageNoteCiter,
  packagePositionCount,
  packagePriorRelease,
  plannedPackageFiles,
  qaOverridesOf,
  qaPassed,
  reviewLockOf,
  runReportQa,
} from '@pb/report-engine';
import type {
  FileLock,
  PackageFilesRenderer,
  PackageFilesResult,
  PositionSource,
  QaFinding,
  SnapshotSource,
} from '@pb/report-engine';
import {
  REVIEW_COPY_REFUSAL,
  attempt,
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
import type { PackagePositionCounts, PackagePriorRelease } from '@pb/workflows';
import type { KeptFile } from '../common/attachment.js';
import { configDecimal, configInteger } from '../common/definitions.js';
import { isSerializationFailure } from '../common/pg-errors.js';
import { ProblemError, workflowProblem } from '../common/problem.js';
import { requireFreshRow } from '../common/row-version.js';
import {
  ADAPTERS,
  CLIENT_REPORTS,
  DEFINITIONS,
  LOGGER,
  PACKAGE_FILE_RENDERER,
  REPORT_TEMPLATES,
} from '../common/tokens.js';
import { requireUuid } from '../common/validate.js';
import { DbService } from '../db/db.service.js';
import type { AuditEntry } from '../db/db.service.js';
import { confirmCitedNotes, libraryCiter, noteRefusalProblem } from '../disclosures/library.js';
import { distributionsOf } from '../distributions/log.js';
import { outlookCodeOf } from '../monitoring/settings.js';
import { confirmCitedStatistics, registerCiter } from '../statistics/register.js';
import { loadInvestmentsWithMetrics } from '../portfolio/loaders.js';
import { IN_ITS_OWN, inBookCurrency, loadExchanges } from '../portfolio/money.js';
import type { CurrencyDefinitions } from '../portfolio/money.js';

/*
 * Reporting packages (docs/04 M14, docs/18 section 5, docs/08 section 7). A package is one client
 * report for a quarter and a basis. Generating it builds its lines from Locked marks and approved
 * cash flows, as the caller may read them, stores that snapshot on the package and runs the report
 * QA rules over it; the findings are written by the system step, never by a person, and decide
 * whether the package is QAPassed or QAFailed. A failed package is regenerated once the data is
 * fixed, or an approver overrides the failed findings with a reason. Whoever started a package
 * or ran one of its generations neither overrides its failed findings nor approves it, and
 * whoever submitted it does not approve it (SEC-5.6); approval locks the content with a hash
 * (SEC-9.3); a Released package never changes, and a correction is a new version with a reason.
 * The content names its client and its lines and carries the sentence of each note it cites,
 * as they read when it was generated (decision 0031, D5 and D7), so the hash covers them.
 * Every command runs through reportingPackageMachine and is audited. A package of a client the
 * caller does not read is 404, and so is a step of investor relations for a client the caller is
 * not entitled to.
 * Approval also makes the package's file (docs/18 section 18, decision 0031 D10 and D11): in the
 * approval's own transaction the system step renders it from the stored content, the template
 * the content names and the lock, and keeps the bytes in rpt.report_file with their SHA-256. A
 * package that can have no file is approved all the same, and its detail says why. The file is
 * served, to whoever reads the package and every position in it, only while its content hash
 * and approval time are the package's; each download is audited with no content (SEC-11.4).
 */

const pkg = schema.reportingPackage;
const finding = schema.qaResult;
const file = schema.reportFile;
const override = schema.reportOverride;
const preparer = alias(schema.appUser, 'pkg_preparer');
const reviewer = alias(schema.appUser, 'pkg_reviewer');
const releaser = alias(schema.appUser, 'pkg_releaser');
const overrider = alias(schema.appUser, 'qa_overrider');

const ENTITY = 'rpt.package';
const NOT_FOUND = 'Reporting package not found';
// One answer whether the package, the file or a position in it is not the caller's (D11).
const FILE_NOT_FOUND = 'Report file not found';
const CLIENT_NOT_FOUND = 'Client not found';
const EXPLANATION_NOT_HELD = 'An explanation names a position the package does not hold';

interface Definitions extends CurrencyDefinitions {
  rollForwardToleranceUsd?: unknown;
  priorYearPeriodEndToleranceDays?: unknown;
  reporting?: { weeklyMoversCount?: unknown };
  [key: string]: unknown;
}

type PackageRecord = typeof pkg.$inferSelect;

/** 409: the package changed between this step's read of it and its write. */
const packageChanged = (): ProblemError =>
  new ProblemError(409, 'workflow-transition', 'The package changed while this ran');

/**
 * The book a generation reads, as the preparer reads it: the client's share of each vehicle it is
 * committed to, the positions of those vehicles, and the two counts of every position or no
 * package (decision 0031 S11); and the packages released to the client on the basis as the
 * preparer reads them, with the two picks of the release the package ties to (the amendment of
 * S11: the true last release or no package).
 */
interface PackageBook {
  commitments: { vehicleRef: string; ownershipPct: string | null }[];
  positions: PositionSource[];
  /** The currency the package is in, and what puts an amount into it (docs/08 rule 19.2). */
  currency: NonNullable<SnapshotSource['currency']>;
  counts: PackagePositionCounts;
  released: { periodEnd: string; version: number; content: unknown }[];
  priorRelease: PackagePriorRelease;
}

/**
 * One generation run as rpt.package.change_log holds it: the person is the user id, and the
 * detail answers the name (loadDetail). Only this service writes the column.
 */
const storedRun = z.object({
  at: z.string(),
  by: z.string().uuid(),
  runNo: z.number().int(),
  lines: z.number().int(),
  findings: z.number().int(),
  failed: z.number().int(),
});
type StoredRun = z.infer<typeof storedRun>;
/**
 * An override set or withdrawn as the change log holds it beside the runs (docs/18 section 19):
 * the person by user id, the element and the value. Its reason is on rpt.override.
 */
const storedOverrideEntry = z.object({
  at: z.string(),
  by: z.string().uuid(),
  override: z.enum(['set', 'withdraw']),
  elementId: z.string(),
  value: z.string(),
});
export const storedChangeLog = z.array(z.union([storedRun, storedOverrideEntry]));

/**
 * The company of each position of a package's latest content, by position number, as the
 * content names its lines (decision 0031 D5): what the package's page shows beside the number.
 * None for a package not generated yet, or for content stored before names.
 */
function contentCompanies(stored: unknown): Map<string, string> {
  const content = reportPackageContent.safeParse(stored);
  const lines = content.success ? (content.data.names?.lines ?? {}) : {};
  return new Map(Object.entries(lines).map(([ref, name]) => [ref, name.company]));
}

/** A move on the override of one element of a package: set with a value, or withdrawn; each with a reason. */
export type OverrideMove =
  | ({ command: 'set' } & ReportOverrideSetBody)
  | ({ command: 'withdraw' } & ReportOverrideWithdrawBody);

/**
 * One send back as rpt.package.send_backs holds it (migration 0032): the person is the user id,
 * and the detail answers the name (loadDetail). Only this service writes the column.
 */
const storedSendBack = z.object({
  at: z.string(),
  by: z.string().uuid(),
  from: z.enum(['QAPassed', 'InReview', 'Approved']),
  reason: z.string(),
});
const storedSendBacks = z.array(storedSendBack);

const iso = (value: Date | null): string | null => (value === null ? null : value.toISOString());
const person = (id: string | null, name: string | null): { id: string; name: string } | null =>
  id === null ? null : { id, name: name ?? '' };

@Injectable()
export class PackagesService {
  constructor(
    private readonly db: DbService,
    @Inject(ADAPTERS) private readonly adapters: AdapterSet,
    @Inject(DEFINITIONS) private readonly definitions: Definitions,
    @Inject(REPORT_TEMPLATES) private readonly templates: ReportTemplates,
    @Inject(CLIENT_REPORTS) private readonly clientReports: ClientReports,
    @Inject(PACKAGE_FILE_RENDERER) private readonly renderFiles: PackageFilesRenderer,
    @Inject(LOGGER) private readonly logger: Logger,
  ) {}

  async list(principal: Principal, requestId: string): Promise<ReportPackageList> {
    // The row of the contract and nothing more: the stored row, with its snapshot, stays here.
    return this.db.run(principal, requestId, async (tx) => ({
      items: (await this.rows(tx)).map(({ record: _record, ...row }) => row),
    }));
  }

  async detail(principal: Principal, requestId: string, id: string): Promise<ReportPackageDetail> {
    requireUuid(id, NOT_FOUND);
    return this.db.run(principal, requestId, (tx) => this.loadDetail(tx, id));
  }

  /**
   * The kept file of a package's approval, by its template code and, for a file of one vehicle,
   * by the vehicle's place among the content's. The row is read under the caller's own
   * row-level security, so a package of another client, or one that holds a position behind a
   * wall the caller is outside, has no file for this request (SEC-5.2, SEC-5.3, SEC-5.5). A
   * file of an approval the package no longer holds is not served. A file of the whole package
   * answers only with no vehicle, and a file of one vehicle only with its own.
   */
  async file(
    principal: Principal,
    requestId: string,
    id: string,
    code: string,
    vehicleRef: string | null,
  ): Promise<KeptFile> {
    requireUuid(id, FILE_NOT_FOUND);
    return this.db.run(principal, requestId, async (tx, audit) => {
      const kept = (
        await tx
          .select({ row: file })
          .from(file)
          .innerJoin(
            pkg,
            and(
              eq(pkg.id, file.packageId),
              eq(pkg.contentHash, file.contentHash),
              eq(pkg.approvedAt, file.lockedAt),
            ),
          )
          .where(
            and(
              eq(file.packageId, id),
              eq(file.code, code),
              vehicleRef === null ? isNull(file.vehicleRef) : eq(file.vehicleRef, vehicleRef),
            ),
          )
      )[0]?.row;
      if (kept === undefined) throw new ProblemError(404, 'not-found', FILE_NOT_FOUND);
      // Which file left the product, for whom and when: never what it holds (SEC-11.1, SEC-11.4).
      await audit({
        action: 'report_package.file_download',
        entity: ENTITY,
        entityId: id,
        details: {
          code: kept.code,
          format: kept.format,
          sha256: kept.sha256,
          bytes: kept.byteSize,
          // The vehicle's place among the content's, never its name.
          ...(kept.vehicleRef === null ? {} : { vehicleRef: kept.vehicleRef }),
        },
      });
      this.logger.info(
        {
          event: 'report_file.downloaded',
          format: kept.format,
          code: kept.code,
          template_version: kept.templateVersion,
        },
        'report file downloaded',
      );
      return { fileName: kept.fileName, mediaType: kept.mediaType, bytes: kept.bytes };
    });
  }

  /**
   * A review copy of a file the package will have at approval (docs/18 section 18, decision
   * 0031 D19), by its template code and, for a file of one vehicle, by the vehicle's place:
   * rendered on request from the stored content with the review lock, by the renderer of the
   * kept file, and never kept. The package is read under the caller's own row-level security,
   * so a package of another client, or one that holds a position behind a wall the caller is
   * outside, is the kept file's 404 (SEC-5.2, SEC-5.3, SEC-5.5). Outside QA passed and In review
   * it is a 422; a file the package will not have (a net package's, a code or a vehicle it has
   * no file for, files over the size limit) is the same 404 as a file that is not kept.
   */
  async reviewCopy(
    principal: Principal,
    requestId: string,
    id: string,
    code: string,
    vehicleRef: string | null,
  ): Promise<KeptFile> {
    requireUuid(id, FILE_NOT_FOUND);
    return this.db.run(principal, requestId, async (tx, audit) => {
      const record = (
        await tx
          .select({ state: pkg.state, version: pkg.version, content: pkg.content })
          .from(pkg)
          .where(eq(pkg.id, id))
      )[0];
      if (record === undefined) throw new ProblemError(404, 'not-found', FILE_NOT_FOUND);
      if (!packageHasReviewCopies(record.state) || record.content === null)
        throw new ProblemError(422, 'workflow-precondition', REVIEW_COPY_REFUSAL);
      const rendered = this.writableFiles(
        reportPackageContent.parse(record.content),
        reviewLockOf(record.version),
      );
      const copy =
        'refused' in rendered
          ? undefined
          : rendered.find((made) => made.code === code && made.vehicleRef === vehicleRef);
      if (copy === undefined) throw new ProblemError(404, 'not-found', FILE_NOT_FOUND);
      // Which copy left the product, for whom and when: never what it holds (SEC-11.1, SEC-11.4).
      await audit({
        action: 'report_package.review_copy',
        entity: ENTITY,
        entityId: id,
        details: {
          code: copy.code,
          format: copy.format,
          sha256: createHash('sha256').update(copy.bytes).digest('hex'),
          bytes: copy.bytes.length,
          // The vehicle's place among the content's, never its name.
          ...(copy.vehicleRef === null ? {} : { vehicleRef: copy.vehicleRef }),
        },
      });
      this.logger.info(
        {
          event: 'report_file.review_copy',
          format: copy.format,
          code: copy.code,
          template_version: copy.templateVersion,
        },
        'review copy made',
      );
      return { fileName: copy.fileName, mediaType: copy.mediaType, bytes: copy.bytes };
    });
  }

  async create(
    principal: Principal,
    requestId: string,
    body: ReportPackageCreateBody,
  ): Promise<ReportPackageDetail> {
    const today = this.adapters.clock.today();
    const asOf = body.asOf ?? today;
    if (!isQuarterEnd(body.periodEnd))
      throw new ProblemError(400, 'validation', 'Invalid body', [
        { path: 'periodEnd', message: 'A package period is a calendar quarter end' },
      ]);
    if (asOf < body.periodEnd)
      throw new ProblemError(400, 'validation', 'Invalid body', [
        { path: 'asOf', message: 'The as-of date is on or after the period end' },
      ]);
    // The record cannot be read as of a day that has not come: with the check above, a quarter
    // that has not ended is never packaged, whatever as-of date the caller names.
    if (asOf > today)
      throw new ProblemError(400, 'validation', 'Invalid body', [
        { path: 'asOf', message: 'The as-of date is not after today' },
      ]);
    // Investor relations prepare a package for a client they are entitled to, whatever a second
    // role lets them read (the insert policy of rpt.package asks the same): any other client
    // does not exist for this request (SEC-5.2).
    if (!principal.clientIds.includes(body.clientId))
      throw new ProblemError(404, 'not-found', CLIENT_NOT_FOUND);
    return this.db.run(principal, requestId, async (tx, audit) => {
      const client = (
        await tx
          .select({ id: schema.client.id })
          .from(schema.client)
          .where(eq(schema.client.id, body.clientId))
      )[0];
      if (client === undefined) throw new ProblemError(404, 'not-found', CLIENT_NOT_FOUND);

      // The latest version of this client, quarter and basis ON RECORD, not the latest the
      // caller reads: a package that holds a position behind a deal wall is hidden from a
      // preparer off that wall, and the key (client, quarter, basis, version) is one for
      // everybody. Read as the caller, a hidden package gave no latest version, the insert below
      // met the key and the request ended as an internal error. Only its version and state are
      // read, by the system, and neither is returned: the answer is the one any start over a
      // package in progress or a released one gets (decision 0031, "Amended: starting over a
      // package the caller cannot read").
      const latest = (
        await asSystemActor(tx, (stx) =>
          stx
            .select({ version: pkg.version, state: pkg.state })
            .from(pkg)
            .where(
              and(
                eq(pkg.clientId, body.clientId),
                eq(pkg.periodEnd, body.periodEnd),
                eq(pkg.basis, body.basis),
              ),
            )
            .orderBy(desc(pkg.version))
            .limit(1),
        )
      )[0];
      if (latest !== undefined && latest.state !== 'Released')
        throw new ProblemError(
          409,
          'workflow-transition',
          'A package for this client, period and basis is already in progress',
        );
      if (latest !== undefined && body.correctionReason === undefined)
        throw new ProblemError(
          422,
          'workflow-precondition',
          'A package for this client, period and basis was released; a new version needs a reason',
        );
      const version = latest === undefined ? 1 : latest.version + 1;
      const inserted = (
        await tx
          .insert(pkg)
          .values({
            clientId: body.clientId,
            periodEnd: body.periodEnd,
            asOf,
            basis: body.basis,
            label: body.label,
            version,
            preparedBy: principal.userId,
            correctionReason: version === 1 ? null : (body.correctionReason ?? null),
          })
          .returning()
      )[0];
      if (inserted === undefined) throw new Error('the package insert returned no row');
      await audit({
        action: 'report_package.create',
        entity: ENTITY,
        entityId: inserted.id,
        ...(version === 1 || body.correctionReason === undefined
          ? {}
          : { reason: body.correctionReason }),
        details: { state: { before: null, after: 'Draft' }, version },
      });
      return this.loadDetail(tx, inserted.id);
    });
  }

  async command(
    principal: Principal,
    requestId: string,
    id: string,
    body: ReportPackageCommandBody,
    ifMatch: readonly number[] | undefined,
  ): Promise<ReportPackageDetail> {
    requireUuid(id, NOT_FOUND);
    const readsTheBook = body.command === 'generate' || body.command === 'regenerate';
    return this.inCommandTransaction(principal, requestId, readsTheBook, async (tx, audit) => {
      const locked = (await tx.select().from(pkg).where(eq(pkg.id, id)).for('update'))[0];
      if (locked === undefined) throw new ProblemError(404, 'not-found', NOT_FOUND);
      const from = locked.state;
      // A step the table gives to investor relations is taken for a client they are entitled
      // to (SEC-5.2). The update policy admits an approver or operations for every client, so
      // a person who holds one of those beside investor relations is asked here: the package
      // is not theirs to move as investor relations, and it is not found for that step.
      if (
        packageStepIsInvestorRelations(from, body.command, principal.roles) &&
        !principal.clientIds.includes(locked.clientId)
      )
        throw new ProblemError(404, 'not-found', NOT_FOUND);
      requireFreshRow(ifMatch, locked.rowVersion, 'reporting_package');

      // A generation reads the book first, so the machine is told whether the preparer reads
      // every position of the client (decision 0031 S11) and the release the package ties to
      // (its amendment), by counts and picks taken in this transaction.
      const generation =
        body.command === 'generate' || body.command === 'regenerate'
          ? { book: await this.readBook(tx, locked), explanations: body.explanations ?? {} }
          : undefined;
      const result = attempt(reportingPackageMachine, from, body.command, {
        actorId: principal.userId,
        actorRoles: principal.roles,
        ...(body.command === 'overrideQa' || body.command === 'sendBack'
          ? { reason: body.reason }
          : {}),
        // Who prepared the package: whoever started it, everyone who ran a generation or set or
        // withdrew an override, and whoever submitted it. The machine refuses each of them where
        // the table says (SEC-5.6), and an override newer than the latest run where it says.
        // A generation also gives the counts, and is refused unless they are equal (decision
        // 0031 S11): a preparer outside a wall reads fewer positions than are on record. And it
        // gives the two picks of the last release, and is refused unless they are one release:
        // a preparer who cannot read it would tie the package to an older one, or to none.
        record: {
          ...packageCommandRecord(
            {
              preparedBy: locked.preparedBy,
              changeLog: storedChangeLog.parse(locked.changeLog),
              submittedBy: locked.submittedBy,
              // A refusal that names a position names its company as the content does.
              positionNames: contentCompanies(locked.content),
            },
            generation?.book.counts,
            generation?.book.priorRelease,
          ),
        },
      });
      if (!result.ok) {
        const refusal = packageGenerationRefusal(result);
        throw refusal === null
          ? workflowProblem(result)
          : new ProblemError(refusal.status, refusal.code, refusal.detail);
      }

      if (generation !== undefined) {
        const outcome = await this.generate(
          tx,
          principal,
          locked,
          generation.book,
          generation.explanations,
        );
        await audit({
          action: `report_package.${body.command}`,
          entity: ENTITY,
          entityId: id,
          details: {
            state: { before: from, after: outcome.state },
            runNo: outcome.runNo,
            findings: outcome.findings,
            failed: outcome.failed,
          },
        });
        return this.loadDetail(tx, id);
      }

      if (body.command === 'overrideQa') {
        const runNo = await this.latestRun(tx, id);
        const now = new Date(this.adapters.clock.now());
        const overridden = await tx
          .update(finding)
          .set({ overrideReason: body.reason, approverId: principal.userId, overriddenAt: now })
          .where(
            and(
              eq(finding.packageId, id),
              eq(finding.runNo, runNo ?? 0),
              eq(finding.passed, false),
              sql`${finding.overrideReason} is null`,
            ),
          )
          .returning();
        await this.claim(tx, locked, { state: result.to });
        await audit({
          action: 'report_package.overrideQa',
          entity: ENTITY,
          entityId: id,
          reason: body.reason,
          details: { state: { before: from, after: result.to }, overridden: overridden.length },
        });
        return this.loadDetail(tx, id);
      }

      if (body.command === 'approve') {
        // The library judged again in this transaction (decision 0031 D25): a note that is no
        // longer the version in effect at the period end refuses the approval by name (422),
        // and the package stays In review with no file.
        const content = reportPackageContent.parse(locked.content);
        await confirmCitedNotes(tx, content, this.templates, locked.basis);
        // So is the register: a statistic withdrawn or expired since it was cited refuses it too.
        await confirmCitedStatistics(tx, content.statistics ?? [], this.adapters.clock.today());
        // The canonical JSON of @pb/contracts (sorted keys, no spaces): the same text the static
        // preview hashes, so a hash taken on one side verifies on the other.
        const contentHash = createHash('sha256')
          .update(canonicalJson(locked.content))
          .digest('hex');
        const approvedAt = new Date(this.adapters.clock.now());
        await this.claim(tx, locked, {
          state: result.to,
          reviewerId: principal.userId,
          approvedAt,
          contentHash,
        });
        // The same transaction: a file that cannot be written leaves the package In review.
        const files = await this.keepFiles(tx, locked, contentHash, approvedAt);
        await audit({
          action: 'report_package.approve',
          entity: ENTITY,
          entityId: id,
          details: { state: { before: from, after: result.to }, contentHash, files },
        });
        return this.loadDetail(tx, id);
      }

      if (body.command === 'sendBack') {
        // Back to Draft (D18): the submitter, the reviewer, the approval time and the content
        // hash are cleared and the history keeps the row as it stood. A file kept at the
        // approval stays as a record that is no longer listed or served (migration 0032). The
        // change log keeps runs and overrides, never a send back, so the sender is never counted
        // a preparer.
        await this.claim(tx, locked, {
          state: result.to,
          submittedBy: null,
          reviewerId: null,
          approvedAt: null,
          contentHash: null,
          sendBacks: [
            ...storedSendBacks.parse(locked.sendBacks),
            {
              at: new Date(this.adapters.clock.now()).toISOString(),
              by: principal.userId,
              from: storedSendBack.shape.from.parse(from),
              reason: body.reason,
            },
          ],
        });
        await audit({
          action: 'report_package.send_back',
          entity: ENTITY,
          entityId: id,
          reason: body.reason,
          details: {
            state: { before: from, after: result.to },
            contentHash: { before: locked.contentHash, after: null },
          },
        });
        // A count by the state it left: no reason, no package and no person (SEC-11.4).
        this.logger.info({ event: 'report_package.sent_back', from }, 'report package sent back');
        return this.loadDetail(tx, id);
      }

      if (body.command === 'release') {
        // The register judged again at release as at approval (finding 7): a statistic withdrawn,
        // expired or no longer the rule's figure since the approval refuses the release by name,
        // and the approver sends the package back.
        const content = reportPackageContent.parse(locked.content);
        await confirmCitedStatistics(tx, content.statistics ?? [], this.adapters.clock.today());
        await this.claim(tx, locked, {
          state: result.to,
          releasedAt: new Date(this.adapters.clock.now()),
          releasedBy: principal.userId,
        });
      } else {
        // submit: who sent the package to review stays on it, and never approves it.
        await this.claim(tx, locked, { state: result.to, submittedBy: principal.userId });
      }
      await audit({
        action: `report_package.${body.command}`,
        entity: ENTITY,
        entityId: id,
        details: { state: { before: from, after: result.to } },
      });
      return this.loadDetail(tx, id);
    });
  }

  /**
   * Sets or withdraws the override of one element of a package (docs/18 section 19, decision
   * 0031 D23): investor relations entitled to the client, with a reason, while the package is
   * Draft or QA failed. A setting names a position of the package's latest content, a kind a
   * template of its files marks and a value of that kind's closed list, each refused at once in
   * words (422). One live override per element: another is 409, as is a withdrawal where none is
   * live, and a new override after a withdrawal is a new row. The change log names the person,
   * the element and the value: that person prepared the package (SEC-5.6), and the latest
   * generation is out of date until the next (section 5). Audited with the reason; the telemetry
   * counts it by kind alone.
   */
  async override(
    principal: Principal,
    requestId: string,
    id: string,
    elementId: string,
    move: OverrideMove,
    ifMatch: readonly number[] | undefined,
  ): Promise<ReportPackageDetail> {
    requireUuid(id, NOT_FOUND);
    return this.db.run(principal, requestId, async (tx, audit) => {
      const locked = (await tx.select().from(pkg).where(eq(pkg.id, id)).for('update'))[0];
      // Every move is investor relations' own, so a package of a client the caller is not
      // entitled to is not found, whatever other role reads it (SEC-5.2).
      if (locked === undefined || !principal.clientIds.includes(locked.clientId))
        throw new ProblemError(404, 'not-found', NOT_FOUND);
      requireFreshRow(ifMatch, locked.rowVersion, 'reporting_package');
      const live = (
        await tx
          .select()
          .from(override)
          .where(
            and(
              eq(override.packageId, id),
              eq(override.elementId, elementId),
              isNull(override.withdrawnAt),
            ),
          )
      )[0];
      const content = locked.content === null ? null : reportPackageContent.parse(locked.content);
      const result = attempt(
        reportOverrideMachine,
        live === undefined ? 'NotSet' : 'Set',
        move.command,
        {
          actorId: principal.userId,
          actorRoles: principal.roles,
          reason: move.reason,
          record: {
            ...overrideCommandRecord({
              packageState: locked.state,
              elementId,
              positions: content?.lines.map((line) => line.ref) ?? null,
              marks: content === null ? {} : overrideMarksOf(content, this.templates),
              value: move.command === 'set' ? move.value : null,
            }),
          },
        },
      );
      if (!result.ok) throw workflowProblem(result);
      const value = move.command === 'set' ? move.value : live?.value;
      if (value === undefined) throw new Error('a withdrawal passed the machine with none live');

      const now = new Date(this.adapters.clock.now());
      if (live === undefined)
        await tx.insert(override).values({
          packageId: id,
          elementId,
          value,
          reason: move.reason,
          setBy: principal.userId,
          setAt: now,
        });
      else
        await tx
          .update(override)
          .set({ withdrawnBy: principal.userId, withdrawnAt: now, withdrawReason: move.reason })
          .where(eq(override.id, live.id));
      await this.claim(tx, locked, {
        changeLog: [
          ...storedChangeLog.parse(locked.changeLog),
          { at: now.toISOString(), by: principal.userId, override: move.command, elementId, value },
        ],
      });
      await audit({
        action: `report_package.override_${move.command}`,
        entity: ENTITY,
        entityId: id,
        reason: move.reason,
        details: {
          elementId,
          value:
            live === undefined ? { before: null, after: value } : { before: value, after: null },
        },
      });
      // A count by kind: no package, no position, no value and no reason (SEC-11.4).
      this.logger.info(
        {
          event: `report_package.override_${move.command}`,
          kind: overrideElementOf(elementId)?.kind,
        },
        'report override',
      );
      return this.loadDetail(tx, id);
    });
  }

  /**
   * The transaction of a command. A generation compares two reads of the book (decision 0031
   * S11), so it reads one snapshot: at repeatable read a change committed after its first read
   * cannot move one count and not the other. A write that then meets a row changed since the
   * snapshot fails with a serialization failure, answered as the package's own conflict, and
   * nothing of the step is written.
   */
  private async inCommandTransaction<T>(
    principal: Principal,
    requestId: string,
    readsTheBook: boolean,
    fn: (tx: Tx, audit: (entry: AuditEntry) => Promise<void>) => Promise<T>,
  ): Promise<T> {
    try {
      return await this.db.run(
        principal,
        requestId,
        fn,
        readsTheBook ? { isolationLevel: 'repeatable read' } : undefined,
      );
    } catch (error) {
      if (readsTheBook && isSerializationFailure(error)) throw packageChanged();
      throw error;
    }
  }

  /**
   * The system step of an approval (docs/18 section 18): renders every file the package can
   * have from its stored content, the templates and the lock (its workbook, then a document for
   * each vehicle of the content), and keeps each. The renderer is handed nothing of the
   * package's row but its version. A package that can have no file keeps none; a render that
   * throws ends the approval. Returns what the audit event lists.
   */
  private async keepFiles(
    tx: Tx,
    locked: PackageRecord,
    contentHash: string,
    approvedAt: Date,
  ): Promise<
    { code: string; templateVersion: number; sha256: string; bytes: number; vehicleRef?: string }[]
  > {
    const content = reportPackageContent.parse(locked.content);
    const started = performance.now();
    const rendered = this.writableFiles(
      content,
      fileLockOf({
        version: locked.version,
        contentHash,
        approvedAt: approvedAt.toISOString(),
        zone: this.adapters.clock.zone,
      }),
    );
    // The time of the one render step that made every file of the approval.
    const renderMs = Math.round(performance.now() - started);
    if ('refused' in rendered) {
      this.logger.info(
        { event: 'report_file.refused', reason: rendered.refused },
        'report file not made',
      );
      return [];
    }
    const kept = rendered.map((made) => ({
      made,
      sha256: createHash('sha256').update(made.bytes).digest('hex'),
    }));
    await asSystemActor(tx, async (stx) => {
      await stx.insert(file).values(
        kept.map(({ made, sha256 }) => ({
          packageId: locked.id,
          code: made.code,
          templateVersion: made.templateVersion,
          format: made.format,
          vehicleRef: made.vehicleRef,
          fileName: made.fileName,
          mediaType: made.mediaType,
          byteSize: made.bytes.length,
          sha256,
          contentHash,
          bytes: made.bytes,
          lockedAt: approvedAt,
        })),
      );
    });
    for (const { made } of kept)
      this.logger.info(
        {
          event: 'report_file.made',
          format: made.format,
          code: made.code,
          template_version: made.templateVersion,
          duration_ms: renderMs,
        },
        'report file made',
      );
    return kept.map(({ made, sha256 }) => ({
      code: made.code,
      templateVersion: made.templateVersion,
      sha256,
      bytes: made.bytes.length,
      ...(made.vehicleRef === null ? {} : { vehicleRef: made.vehicleRef }),
    }));
  }

  /**
   * The render of an approval. A cell the workbook cannot hold, or text a document cannot keep,
   * is a 422 that names the place and never the value, and the approval's transaction ends: the
   * package stays In review and keeps no file.
   */
  private writableFiles(content: ReportPackageContent, lock: FileLock): PackageFilesResult {
    try {
      return this.renderFiles(content, this.templates, lock);
    } catch (error) {
      if (error instanceof FileNotWritableError)
        throw new ProblemError(422, error.problem, error.message);
      throw error;
    }
  }

  /**
   * The files served for a package: those of the approval it holds, by code and then by
   * vehicle, a file of the whole package first. A file of an approval that was sent back stays
   * in the table and is not listed. The bytes are not read.
   */
  private async filesOf(tx: Tx, record: PackageRecord): Promise<ReportPackageFile[]> {
    if (record.contentHash === null || record.approvedAt === null) return [];
    const rows = await tx
      .select({
        code: file.code,
        templateVersion: file.templateVersion,
        format: file.format,
        vehicleRef: file.vehicleRef,
        fileName: file.fileName,
        mediaType: file.mediaType,
        byteSize: file.byteSize,
        sha256: file.sha256,
      })
      .from(file)
      .where(
        and(
          eq(file.packageId, record.id),
          eq(file.contentHash, record.contentHash),
          eq(file.lockedAt, record.approvedAt),
        ),
      )
      // Codes by their bytes, as the static preview sorts them, whatever the database's collation;
      // a vehicle's place is a count: the tenth follows the ninth.
      .orderBy(sql`${file.code} collate "C" asc`, sql`${file.vehicleRef}::integer asc nulls first`);
    return rows.map(({ byteSize, format, ...row }) => ({
      ...row,
      format: reportPackageFile.shape.format.parse(format),
      // The template's title as config holds it; its code once that version has left config.
      title:
        this.templates.templates.find(
          (t) => t.code === row.code && t.version === row.templateVersion,
        )?.title ?? row.code,
      bytes: byteSize,
    }));
  }

  /**
   * The files a package will have at approval, each with a review copy, while it is QA passed
   * or In review (decision 0031, D19): named from the stored content and the templates without a
   * render, so a read never fails on one. None in any other state, and none for a content that
   * can have no file, whose detail says why.
   */
  private reviewCopiesOf(
    record: PackageRecord,
    content: ReportPackageContent | null,
  ): ReportPackageReviewCopy[] {
    if (content === null || !packageHasReviewCopies(record.state)) return [];
    const planned = plannedPackageFiles(content, this.templates, reviewLockOf(record.version));
    return 'refused' in planned ? [] : planned;
  }

  /**
   * The files a package will become at its approval, named from its latest content while it is
   * generated and not yet approved (S25 decision 8), as the static preview names them: none in
   * Draft, none from Approved on, and none for a content that can have no file, whose detail
   * says why.
   */
  private plannedFilesOf(
    record: PackageRecord,
    content: ReportPackageContent | null,
  ): ReportPackagePlannedFile[] {
    if (content === null || !packagePlansFiles(record.state)) return [];
    return packageFilesAhead(content, this.templates);
  }

  /**
   * Why a package has no file, or null when it has one or may still get one. Before approval
   * the reason is what the content and the templates tell without a render. After it, with no
   * file kept, the renderer is asked again with the approval's own lock, so the size is told
   * too; the renderer is pure, so while the templates stand the answer is the approval's. A read
   * never fails on a render: what a later template cannot hold tells no reason. In Draft the
   * content kept from before a send back is about to be built anew, so only the basis, which is
   * the package's own, tells a reason.
   */
  private fileRefusalFor(
    record: PackageRecord,
    content: ReportPackageContent | null,
    files: readonly ReportPackageFile[],
  ): ReportFileRefusal | null {
    if (content === null || files.length > 0) return null;
    const early = fileRefusalOf(content, this.templates);
    if (record.state === 'Draft') return early === 'net_basis' ? early : null;
    if (early !== null || record.contentHash === null || record.approvedAt === null) return early;
    try {
      const again = this.renderFiles(
        content,
        this.templates,
        fileLockOf({
          version: record.version,
          contentHash: record.contentHash,
          approvedAt: record.approvedAt.toISOString(),
          zone: this.adapters.clock.zone,
        }),
      );
      return 'refused' in again ? again.refused : null;
    } catch (error) {
      if (error instanceof FileNotWritableError) return null;
      throw error;
    }
  }

  /**
   * The book of a generation as the preparer reads it: the client's share of each vehicle it is
   * committed to and the positions of those vehicles, each with its payments, the totals others
   * state of it and its realization outlook on record (decision 0031, S24), under the preparer's
   * row-level security, so a position behind a wall the preparer is not on is not read. Beside it,
   * in the same transaction, the count of this read by the snapshot's rule (packagePositionCount:
   * every position entered by the quarter end, sold since or not) and whether it is the count on
   * record: pb.client_position_counts counts every position by the same rule, walled ones too, and
   * answers yes or no, never the number (migrations 0044 and 0056). Only a yes says
   * what the count on record is, namely the count of the read; a no, or no answer, leaves it
   * unknown, and the machine refuses the generation: every position or no package (decision
   * 0031 S11).
   * The package is in the currency all of the client's vehicles are kept in, else in the book's,
   * and where a position is kept in another one the rates on record are read with it, in the same
   * transaction (docs/08 section 7 and rule 19.2).
   * And the packages released to the client on the basis, read twice in the same transaction
   * (decision 0031, "Amended: S11, the prior release"): as the preparer reads them, with their
   * content, which is what the tie-out reads; and as the system actor reads them, walled ones
   * too, of which only the quarter and the version are kept. The release the package ties to is
   * picked in each by the snapshot's own rule (packagePriorRelease), and the machine refuses the
   * generation unless both picks are one release: a release behind a wall the preparer is
   * outside is never passed over for an older one, nor for none.
   */
  private async readBook(tx: Tx, locked: PackageRecord): Promise<PackageBook> {
    const commitments = await tx
      .select({
        vehicleId: schema.lpCommitment.vehicleId,
        ownershipPct: schema.lpCommitment.ownershipPct,
        currency: schema.vehicle.currency,
      })
      .from(schema.lpCommitment)
      .innerJoin(schema.vehicle, eq(schema.vehicle.id, schema.lpCommitment.vehicleId))
      .where(eq(schema.lpCommitment.clientId, locked.clientId))
      .orderBy(asc(schema.lpCommitment.vehicleId));
    const vehicleIds = [...new Set(commitments.map((c) => c.vehicleId))];
    const loaded =
      vehicleIds.length === 0
        ? []
        : await loadInvestmentsWithMetrics(
            tx,
            locked.asOf,
            IN_ITS_OWN,
            inArray(schema.investment.vehicleId, vehicleIds),
          );
    // The outlook on record of each position, read under the preparer's rights as the rest of
    // the record is (none on record is none): it shows in the position's line unless an override
    // is in force (decision 0031, S24 decisions 1 and 3).
    const outlook = schema.realizationOutlook;
    const outlooks = new Map(
      loaded.length === 0
        ? []
        : (
            await tx
              .select({ investmentId: outlook.investmentId, outlook: outlook.outlook })
              .from(outlook)
              .where(
                inArray(
                  outlook.investmentId,
                  loaded.map((p) => p.row.id),
                ),
              )
          ).map((r) => [r.investmentId, outlookCodeOf(r.outlook)] as const),
    );
    const book = {
      periodEnd: locked.periodEnd,
      commitments: commitments.map((c) => ({
        vehicleRef: c.vehicleId,
        ownershipPct: c.ownershipPct,
      })),
      positions: loaded.map((p) => ({
        ref: p.row.investmentNumber,
        vehicleRef: p.row.vehicleId,
        companyName: p.row.companyName,
        vehicleName: p.row.vehicleName,
        sponsorName: p.row.sponsorName,
        currency: p.row.currency,
        entryDate: p.row.entryDate,
        entryDateKnown: p.summary.entryDateKnown,
        exitDate: p.row.exitDate,
        valuations: p.valuations,
        flows: p.flows.map((f) => ({ date: f.flowDate, flowType: f.flowType, amount: f.amount })),
        statements: p.statements,
        outlook: outlooks.get(p.row.id) ?? null,
      })),
    };
    const read = packagePositionCount(book);
    const onRecord = await tx.execute<{ answer: boolean | null }>(
      sql`select pb.client_position_counts(${locked.clientId}::uuid, ${locked.periodEnd}::date, ${read}::integer) as answer`,
    );
    // Every package released to this client on this basis: the tie-out reads the last one before
    // this quarter. The preparer's read gives the content; the system actor's, past the walls,
    // says which release that is, by its quarter and version alone.
    const releasedTo = and(
      eq(pkg.clientId, locked.clientId),
      eq(pkg.basis, locked.basis),
      eq(pkg.state, 'Released'),
    );
    const released = await tx
      .select({ periodEnd: pkg.periodEnd, version: pkg.version, content: pkg.content })
      .from(pkg)
      .where(releasedTo);
    const releasedOnRecord = await asSystemActor(tx, (stx) =>
      stx.select({ periodEnd: pkg.periodEnd, version: pkg.version }).from(pkg).where(releasedTo),
    );
    const refOf = (release: { periodEnd: string; version: number } | null) =>
      release === null ? null : { periodEnd: release.periodEnd, version: release.version };
    const asked = inBookCurrency(this.definitions);
    const [shared, ...others] = new Set(commitments.map((c) => c.currency));
    const currency = shared === undefined || others.length > 0 ? asked.currency : shared;
    const exchanges = await loadExchanges(tx, asked, [
      currency,
      ...loaded.map((p) => p.row.currency),
    ]);
    return {
      commitments: book.commitments,
      positions: book.positions,
      currency: {
        package: currency,
        book: asked.currency,
        exchangeFrom: (from) => exchanges(from, currency),
      },
      counts: { onRecord: onRecord.rows[0]?.answer === true ? read : null, read },
      released,
      priorRelease: {
        onRecord: refOf(packagePriorRelease(releasedOnRecord, locked.periodEnd)),
        read: refOf(packagePriorRelease(released, locked.periodEnd)),
      },
    };
  }

  /**
   * Builds the content as the caller reads the book, stores it and runs the QA rules. The
   * findings and the QA outcome are the system step's (docs/18 section 5: qaPass and qaFail are
   * the service's commands), so no person states whether a package passed.
   */
  private async generate(
    tx: Tx,
    principal: Principal,
    locked: PackageRecord,
    book: PackageBook,
    explanations: Record<string, string>,
  ): Promise<{ state: ReportPackageState; runNo: number; findings: number; failed: number }> {
    const tolerance = configDecimal(
      this.definitions.rollForwardToleranceUsd,
      'rollForwardToleranceUsd',
    );
    const moversCount = configInteger(
      this.definitions.reporting?.weeklyMoversCount,
      'reporting.weeklyMoversCount',
    );
    // How far a mark may be dated from the quarter end it reports for: the tolerance the
    // valuation board and the weekly report match a quarter with.
    const toleranceDays = configInteger(
      this.definitions.priorYearPeriodEndToleranceDays,
      'priorYearPeriodEndToleranceDays',
    );
    const kept = { ...(locked.tieOutExplanations as Record<string, string>), ...explanations };

    // The client's name as the record holds it today: the content keeps it from here on.
    const client = (
      await tx
        .select({ name: schema.client.name })
        .from(schema.client)
        .where(eq(schema.client.id, locked.clientId))
    )[0];
    if (client === undefined) throw new ProblemError(404, 'not-found', NOT_FOUND);
    // The files the package becomes, by its client's spec at its name (decision 0031 D24, S25
    // decision 7), each at the version that serves the basis now; the content records them and
    // the approval makes exactly those. The disclosure library is cited at the period end for
    // the package's basis and those files' formats.
    const files = packageFilesFor(this.clientReports, this.templates, client.name, locked.basis);
    const notes = packageNoteCiter(await libraryCiter(tx), this.templates, locked.basis, files);
    // The approved statistics register, cited at the period end on the clock's day for the
    // statistics those files cite (S29).
    const statistics = await registerCiter(
      tx,
      this.adapters.clock.today(),
      this.templates,
      locked.basis,
      files,
    );

    // The overrides in force on the package: each shows in its line from this generation on
    // (decision 0031, S24 decision 3).
    const live = await tx
      .select({ elementId: override.elementId, value: override.value })
      .from(override)
      .where(and(eq(override.packageId, locked.id), isNull(override.withdrawnAt)))
      .orderBy(asc(override.setAt));

    // What the record says becomes the content by the one rule the static preview also runs
    // (@pb/report-engine): Locked marks only, each for the quarter it reports for, flows to the
    // as-of date, the shares on record, the names as they read now and each note as the library
    // cites it at the period end. A code it cannot cite refuses the generation by name.
    const snapshot = this.contentOf(
      {
        clientRef: locked.clientId,
        clientName: client.name,
        periodEnd: locked.periodEnd,
        asOf: locked.asOf,
        label: locked.label,
        basis: locked.basis,
        commitments: book.commitments,
        positions: book.positions,
        currency: book.currency,
        // The releases as the preparer reads them: snapshotRequestOf picks the last one before
        // this quarter, which the machine has held to be the last one on record (readBook).
        released: book.released.map((r) => {
          const content = reportPackageContent.safeParse(r.content);
          return {
            periodEnd: r.periodEnd,
            version: r.version,
            lines: content.success ? content.data.lines : null,
            currency: content.success ? content.data.currency : undefined,
          };
        }),
        explanations: kept,
        moversCount,
        toleranceDays,
      },
      { notes, files, overrides: live, statistics },
    );
    // An explanation is for a position of this package. One for any other number is refused
    // before anything is written, so nothing is kept for a position the package does not hold.
    const held = new Set(snapshot.lines.map((line) => line.ref));
    if (Object.keys(explanations).some((ref) => !held.has(ref)))
      throw new ProblemError(400, 'validation', 'Invalid body', [
        { path: 'explanations', message: EXPLANATION_NOT_HELD },
      ]);
    // Nothing is kept for a position this generation does not hold (migration 0045).
    const keptHeld = Object.fromEntries(Object.entries(kept).filter(([ref]) => held.has(ref)));
    const before = reportPackageContent.safeParse(locked.content);
    const findings = runReportQa(
      snapshot,
      { toleranceUsd: tolerance, moversCount },
      qaOverridesOf(live, snapshot, this.templates, before.success ? before.data : null),
    );
    const passed = qaPassed(findings);
    const failed = findings.filter((f) => !f.passed).length;
    const runNo = ((await this.latestRun(tx, locked.id)) ?? 0) + 1;

    const run: StoredRun = {
      at: this.adapters.clock.now(),
      by: principal.userId,
      runNo,
      lines: snapshot.lines.length,
      findings: findings.length,
      failed,
    };
    const log = [...(Array.isArray(locked.changeLog) ? (locked.changeLog as unknown[]) : []), run];
    await this.claim(tx, locked, {
      state: 'Generated',
      content: snapshot,
      tieOutExplanations: keptHeld,
      changeLog: log,
    });

    // The QA step: the system records what the rules found and states the outcome.
    const step = attempt(reportingPackageMachine, 'Generated', passed ? 'qaPass' : 'qaFail', {
      actorId: principal.userId,
      actorRoles: ['service'],
      record: {},
    });
    if (!step.ok) throw workflowProblem(step);
    await asSystemActor(tx, async (stx) => {
      await stx.insert(finding).values(findings.map((f) => this.findingRow(locked.id, runNo, f)));
      await stx.update(pkg).set({ state: step.to }).where(eq(pkg.id, locked.id));
    });
    return { state: step.to, runNo, findings: findings.length, failed };
  }

  /**
   * buildPackageContent, with a note the library cannot cite, or a statistic the register cannot,
   * refused as a 422 naming it.
   */
  private contentOf(...args: Parameters<typeof buildPackageContent>) {
    try {
      return buildPackageContent(...args);
    } catch (error) {
      throw noteRefusalProblem(error);
    }
  }

  private findingRow(packageId: string, runNo: number, f: QaFinding): typeof finding.$inferInsert {
    return {
      packageId,
      runNo,
      rule: f.rule,
      entityRef: f.entityRef,
      expected: f.expected,
      actual: f.actual,
      passed: f.passed,
      detail: f.detail,
    };
  }

  /** Writes with a guard on the state and row version read under the lock. */
  private async claim(
    tx: Tx,
    locked: PackageRecord,
    values: Partial<typeof pkg.$inferInsert>,
  ): Promise<void> {
    const updated = await tx
      .update(pkg)
      .set(values)
      .where(
        and(
          eq(pkg.id, locked.id),
          eq(pkg.state, locked.state),
          eq(pkg.rowVersion, locked.rowVersion),
        ),
      )
      .returning();
    if (updated.length === 0) throw packageChanged();
  }

  private async latestRun(tx: Tx, packageId: string): Promise<number | null> {
    const row = (
      await tx
        .select({ runNo: sql<number | null>`max(${finding.runNo})` })
        .from(finding)
        .where(eq(finding.packageId, packageId))
    )[0];
    return row?.runNo ?? null;
  }

  /** The packages the caller reads, newest period first, each with the counts of its latest QA run. */
  private async rows(
    tx: Tx,
    id?: string,
  ): Promise<(ReportPackageRow & { record: PackageRecord })[]> {
    const rows = await tx
      .select({
        record: pkg,
        clientName: schema.client.name,
        preparerName: preparer.displayName,
        reviewerName: reviewer.displayName,
      })
      .from(pkg)
      .innerJoin(schema.client, eq(schema.client.id, pkg.clientId))
      .innerJoin(preparer, eq(preparer.id, pkg.preparedBy))
      .leftJoin(reviewer, eq(reviewer.id, pkg.reviewerId))
      .where(id === undefined ? undefined : eq(pkg.id, id))
      .orderBy(desc(pkg.periodEnd), asc(schema.client.name), asc(pkg.basis), desc(pkg.version));
    if (rows.length === 0) return [];
    const counts = await tx
      .select({
        packageId: finding.packageId,
        runNo: finding.runNo,
        findings: sql<number>`count(*)::int`,
        failed: sql<number>`count(*) filter (where not ${finding.passed})::int`,
        overridden: sql<number>`count(*) filter (where ${finding.overrideReason} is not null)::int`,
      })
      .from(finding)
      .where(
        inArray(
          finding.packageId,
          rows.map((r) => r.record.id),
        ),
      )
      .groupBy(finding.packageId, finding.runNo);
    const latest = new Map<string, (typeof counts)[number]>();
    for (const c of counts) {
      const seen = latest.get(c.packageId);
      if (seen === undefined || c.runNo > seen.runNo) latest.set(c.packageId, c);
    }
    return rows.map(({ record, clientName, preparerName, reviewerName }) => {
      const qa = latest.get(record.id);
      return {
        record,
        id: record.id,
        client: { id: record.clientId, name: clientName },
        periodEnd: record.periodEnd,
        asOf: record.asOf,
        basis: record.basis,
        label: record.label,
        version: record.version,
        state: record.state,
        preparedBy: { id: record.preparedBy, name: preparerName },
        reviewer: person(record.reviewerId, reviewerName),
        approvedAt: iso(record.approvedAt),
        releasedAt: iso(record.releasedAt),
        qa: {
          runNo: qa?.runNo ?? null,
          findings: qa?.findings ?? 0,
          failed: qa?.failed ?? 0,
          overridden: qa?.overridden ?? 0,
        },
        rowVersion: record.rowVersion,
      };
    });
  }

  private async loadDetail(tx: Tx, id: string): Promise<ReportPackageDetail> {
    const found = (await this.rows(tx, id))[0];
    if (found === undefined) throw new ProblemError(404, 'not-found', NOT_FOUND);
    const { record, ...row } = found;
    const releasedBy =
      record.releasedBy === null
        ? null
        : ((
            await tx
              .select({ id: releaser.id, name: releaser.displayName })
              .from(releaser)
              .where(eq(releaser.id, record.releasedBy))
          )[0] ?? null);
    const findingRows =
      row.qa.runNo === null
        ? []
        : await tx
            .select({ row: finding, approverName: overrider.displayName })
            .from(finding)
            .leftJoin(overrider, eq(overrider.id, finding.approverId))
            .where(and(eq(finding.packageId, id), eq(finding.runNo, row.qa.runNo)))
            .orderBy(asc(finding.passed), asc(finding.rule), asc(finding.entityRef));
    const findings: QaFindingRow[] = findingRows.map(({ row: f, approverName }) => ({
      id: f.id,
      runNo: f.runNo,
      rule: f.rule,
      entityRef: f.entityRef,
      expected: f.expected,
      actual: f.actual,
      passed: f.passed,
      detail: f.detail,
      override:
        f.overrideReason === null || f.approverId === null || f.overriddenAt === null
          ? null
          : {
              reason: f.overrideReason,
              approver: { id: f.approverId, name: approverName ?? '' },
              at: f.overriddenAt.toISOString(),
            },
    }));
    const content = record.content === null ? null : reportPackageContent.parse(record.content);
    const files = await this.filesOf(tx, record);
    return {
      ...row,
      correctionReason: record.correctionReason,
      contentHash: record.contentHash,
      releasedBy,
      releasedOn: record.releasedAt === null ? null : this.adapters.clock.dayOf(record.releasedAt),
      content,
      findings,
      tieOutExplanations: record.tieOutExplanations as Record<string, string>,
      changeLog: await this.changeLogOf(tx, record),
      sendBacks: await this.sendBacksOf(tx, record),
      overrides: await this.overridesOf(tx, record.id),
      files,
      distributions: record.state === 'Released' ? await distributionsOf(tx, id) : [],
      fileRefusal: this.fileRefusalFor(record, content, files),
      reviewCopies: this.reviewCopiesOf(record, content),
      plannedFiles: this.plannedFilesOf(record, content),
    };
  }

  /**
   * The change log of a package in the order it was written (its runs in run order, and each
   * override set or withdrawn between them), each by a person: the column holds user ids and a
   * page shows names, so the names are read here, once for every entry.
   */
  private async changeLogOf(tx: Tx, record: PackageRecord): Promise<ReportPackageLogEntry[]> {
    const log = storedChangeLog.parse(record.changeLog);
    const nameOf = await this.namesOf(
      tx,
      log.map((entry) => entry.by),
    );
    return log.map((entry) => ({
      ...entry,
      by: { id: entry.by, name: nameOf.get(entry.by) ?? '' },
    }));
  }

  /**
   * The overrides of a package, live and withdrawn, in the order they were set, each person by
   * name. The reasons are for everyone who reads the package, as a send back's.
   */
  private async overridesOf(tx: Tx, packageId: string): Promise<ReportPackageOverride[]> {
    const rows = await tx
      .select()
      .from(override)
      .where(eq(override.packageId, packageId))
      .orderBy(asc(override.setAt), asc(override.createdAt), asc(override.id));
    const nameOf = await this.namesOf(
      tx,
      rows.flatMap((r) => [r.setBy, ...(r.withdrawnBy === null ? [] : [r.withdrawnBy])]),
    );
    const named = (id: string) => ({ id, name: nameOf.get(id) ?? '' });
    return rows.map((r) => ({
      elementId: r.elementId,
      value: r.value,
      reason: r.reason,
      setBy: named(r.setBy),
      setAt: r.setAt.toISOString(),
      withdrawn:
        r.withdrawnBy === null || r.withdrawnAt === null || r.withdrawReason === null
          ? null
          : { by: named(r.withdrawnBy), at: r.withdrawnAt.toISOString(), reason: r.withdrawReason },
    }));
  }

  /** The send backs of a package in the order they happened, each by a person, as the change log. */
  private async sendBacksOf(tx: Tx, record: PackageRecord): Promise<ReportPackageSendBack[]> {
    const sent = storedSendBacks.parse(record.sendBacks);
    const nameOf = await this.namesOf(
      tx,
      sent.map((s) => s.by),
    );
    return sent.map(({ by, ...rest }) => ({ ...rest, by: { id: by, name: nameOf.get(by) ?? '' } }));
  }

  /** The names of the people a package's lists hold by user id, read once for every list entry. */
  private async namesOf(tx: Tx, ids: readonly string[]): Promise<Map<string, string>> {
    if (ids.length === 0) return new Map();
    const people = await tx
      .select({ id: schema.appUser.id, name: schema.appUser.displayName })
      .from(schema.appUser)
      .where(inArray(schema.appUser.id, [...new Set(ids)]));
    return new Map(people.map((p) => [p.id, p.name]));
  }
}
