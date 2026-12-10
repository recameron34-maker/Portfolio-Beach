import { asc, eq } from 'drizzle-orm';
import { reportPackageDistribution } from '@pb/contracts';
import type { ReportPackageDistribution } from '@pb/contracts';
import { schema } from '@pb/db';
import type { Tx } from '@pb/db';

const { distributionLog: log, reportFile: file, appUser } = schema;

type LogRow = typeof log.$inferSelect;

/** What a record says of the file it names: the file's own columns. */
export interface SentFile {
  code: string;
  vehicleRef: string | null;
  format: string;
  fileName: string;
}

/** A record as the contract answers it, with the file it names and the recorder's name. */
export const distributionOf = (
  row: LogRow,
  sent: SentFile,
  recorder: string,
): ReportPackageDistribution => ({
  id: row.id,
  code: sent.code,
  vehicleRef: sent.vehicleRef,
  format: reportPackageDistribution.shape.format.parse(sent.format),
  fileName: sent.fileName,
  version: row.version,
  sha256: row.fileSha256,
  recipient: row.recipient,
  sentOn: row.sentOn,
  note: row.note,
  recordedBy: { id: row.recordedBy, name: recorder },
  recordedAt: row.recordedAt.toISOString(),
});

/**
 * The distributions of a package in the order they were sent (decision 0031 D27), each with the
 * file it names and who recorded it. Read under the caller's own row-level security, so whoever
 * reads the package reads them (decision 6); a package that is not Released has none.
 */
export async function distributionsOf(
  tx: Tx,
  packageId: string,
): Promise<ReportPackageDistribution[]> {
  const rows = await tx
    .select({
      row: log,
      code: file.code,
      vehicleRef: file.vehicleRef,
      format: file.format,
      fileName: file.fileName,
      recorder: appUser.displayName,
    })
    .from(log)
    .innerJoin(file, eq(file.id, log.fileId))
    .leftJoin(appUser, eq(appUser.id, log.recordedBy))
    .where(eq(log.packageId, packageId))
    // Two records of one day and one clock time stand in the order they were written.
    .orderBy(asc(log.sentOn), asc(log.recordedAt), asc(log.createdAt), asc(log.id));
  return rows.map(({ row, recorder, ...sent }) => distributionOf(row, sent, recorder ?? ''));
}
