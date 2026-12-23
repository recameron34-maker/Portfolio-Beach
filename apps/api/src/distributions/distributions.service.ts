import { Inject, Injectable } from '@nestjs/common';
import { and, eq, isNull } from 'drizzle-orm';
import type { Logger } from 'pino';
import type { AdapterSet, Principal } from '@pb/adapters';
import type { ReportDistributionBody, ReportPackageDistribution } from '@pb/contracts';
import { schema } from '@pb/db';
import { distributionRefusal, mayRecordDistribution } from '@pb/workflows';
import { ProblemError } from '../common/problem.js';
import { ADAPTERS, LOGGER } from '../common/tokens.js';
import { requireUuid } from '../common/validate.js';
import { DbService } from '../db/db.service.js';
import { distributionOf } from './log.js';

const { reportingPackage: pkg, reportFile: file, distributionLog: log, appUser } = schema;

const ENTITY = 'rpt.distribution_log';
const NOT_FOUND = 'Reporting package not found';

/**
 * The distribution log (docs/04 M19, docs/18 section 18, decision 0031 D27): a person records
 * that a kept file of a Released package was sent to someone on a day. The product sends
 * nothing. The package is read under the caller's own row-level security, and the rules of
 * @pb/workflows judge the record, as the static preview judges it; the database refuses the same
 * records (migration 0038).
 */
@Injectable()
export class DistributionsService {
  constructor(
    private readonly db: DbService,
    @Inject(ADAPTERS) private readonly adapters: AdapterSet,
    @Inject(LOGGER) private readonly logger: Logger,
  ) {}

  /**
   * Records one, in the recorder's own name. A package the caller does not read, or one they read
   * but may not record for (investor relations not entitled to its client, whatever second role
   * lets them read it), is not found (decision 6, SEC-5.2). A package not Released, a file it does
   * not serve, a day after the clock's or before the release day is a 422 with a sentence. The
   * record keeps the package's version and the file's SHA-256 from the records, never the request.
   */
  async record(
    principal: Principal,
    requestId: string,
    id: string,
    body: ReportDistributionBody,
  ): Promise<ReportPackageDistribution> {
    requireUuid(id, NOT_FOUND);
    const today = this.adapters.clock.today();
    const recordedAt = new Date(this.adapters.clock.now());
    return this.db.run(principal, requestId, async (tx, audit) => {
      const found = (
        await tx
          .select({
            clientId: pkg.clientId,
            state: pkg.state,
            version: pkg.version,
            contentHash: pkg.contentHash,
            approvedAt: pkg.approvedAt,
            releasedAt: pkg.releasedAt,
          })
          .from(pkg)
          .where(eq(pkg.id, id))
      )[0];
      if (
        found === undefined ||
        !mayRecordDistribution(principal.roles, principal.clientIds, found.clientId)
      )
        throw new ProblemError(404, 'not-found', NOT_FOUND);
      // The file the package serves: of its current approval, by code and vehicle as the file
      // route names it.
      const served =
        found.contentHash === null || found.approvedAt === null
          ? undefined
          : (
              await tx
                .select({
                  id: file.id,
                  code: file.code,
                  vehicleRef: file.vehicleRef,
                  format: file.format,
                  fileName: file.fileName,
                  sha256: file.sha256,
                })
                .from(file)
                .where(
                  and(
                    eq(file.packageId, id),
                    eq(file.code, body.code),
                    body.vehicle === undefined
                      ? isNull(file.vehicleRef)
                      : eq(file.vehicleRef, body.vehicle),
                    eq(file.contentHash, found.contentHash),
                    eq(file.lockedAt, found.approvedAt),
                  ),
                )
            )[0];
      const refusal = distributionRefusal({
        state: found.state,
        releasedOn: found.releasedAt === null ? null : this.adapters.clock.dayOf(found.releasedAt),
        fileServed: served !== undefined,
        sentOn: body.sentOn,
        today,
      });
      if (refusal !== null) throw new ProblemError(422, 'workflow-precondition', refusal);
      if (served === undefined) throw new ProblemError(404, 'not-found', NOT_FOUND);
      const row = (
        await tx
          .insert(log)
          .values({
            packageId: id,
            fileId: served.id,
            version: found.version,
            fileSha256: served.sha256,
            recipient: body.recipient,
            sentOn: body.sentOn,
            note: body.note ?? null,
            recordedBy: principal.userId,
            recordedAt,
          })
          .returning()
      )[0];
      if (row === undefined) throw new ProblemError(404, 'not-found', NOT_FOUND);
      // Which package, which file and which record: never the recipient (decision 5, SEC-11.4).
      await audit({
        action: 'distribution.record',
        entity: ENTITY,
        entityId: row.id,
        details: { packageId: id, fileId: served.id },
      });
      this.logger.info(
        { event: 'distribution.recorded', format: served.format, code: served.code },
        'distribution recorded',
      );
      const recorder = (
        await tx
          .select({ name: appUser.displayName })
          .from(appUser)
          .where(eq(appUser.id, principal.userId))
      )[0];
      return distributionOf(row, served, recorder?.name ?? '');
    });
  }
}
