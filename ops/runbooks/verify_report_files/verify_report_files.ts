import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { asc, eq, inArray, sql } from 'drizzle-orm';
import {
  canonicalJson,
  reportPackageContent,
  reportTemplates,
  weeklyIssueContent,
} from '@pb/contracts';
import { SYSTEM_USER_ID, schema, withUserContext } from '@pb/db';
import type { DbHandle, Tx } from '@pb/db';
import {
  fileLockOf,
  issueLockOf,
  lintTemplates,
  packageFilesRenderer,
  renderSettingsOf,
  templateKey,
  weeklyFileRenderer,
} from '@pb/report-engine';
import type {
  KeptLock,
  PackageFilesRenderer,
  ReportTemplateFile,
  WeeklyFileRenderer,
} from '@pb/report-engine';

/*
 * verify_report_files (docs/15 section 4, decision 0031 "As built: Group B, S12 to S14"): the
 * runbook a Beach Ops agent calls by name to prove that every kept file (rpt.report_file) is
 * what was approved or issued. For each file it recomputes the SHA-256 of the bytes and compares
 * it with the row; for a file whose template version is still in config it makes the file again
 * through the one renderer, from the stored content of its package or issue with the lock of its
 * approval or issue, and compares the bytes.
 *
 * It reads as the identity of the API's system steps (DbService.runAsSystem: the system actor,
 * role `service`), the one reader of every kept file, those of an approval sent back included
 * (migration 0032), and it adds no database role or grant. Its one transaction is read only, so
 * it changes nothing. Its report holds counts and the ids of kept files: never content, a name,
 * a figure or a file name.
 */

export const RUNBOOK = 'verify_report_files';

/** The identity of the API's system steps, and no other (DbService.runAsSystem). */
const SYSTEM = { userId: SYSTEM_USER_ID, roles: ['service'] } as const;

const file = schema.reportFile;
const pkg = schema.reportingPackage;
const issue = schema.weeklyIssue;

/** What a kept file is made again with: config as the API reads it at start, and the one renderer. */
export interface ReportFileRenderers {
  /** config/report_templates.json, read against its contract and linted. */
  templates: ReportTemplateFile;
  packageFiles: PackageFilesRenderer;
  weeklyFile: WeeklyFileRenderer;
}

export interface VerifyReportFilesReport {
  runbook: typeof RUNBOOK;
  /** Every kept file read. */
  files: number;
  /** The ids of the files whose bytes do not hash to the SHA-256 on their row. */
  hashMismatched: string[];
  /** The files made again, to the same bytes or not. */
  rendered: number;
  renderMatched: number;
  /** The ids of the files made again to other bytes than those kept. */
  renderMismatched: string[];
  /**
   * The ids of the files of a template version still in config that could not be made again:
   * the content of a standing approval no longer hashes to it, the content does not read, or
   * the renderer refused, failed or made no such file.
   */
  notReproducible: string[];
  /** The files checked by their hash alone, and why. */
  notRendered: {
    /** Their template version, or that of the content their approval was made from, has left config. */
    templateNotInConfig: number;
    /** Their approval was sent back and its package generated again: the content they were made from is no longer stored. */
    contentReplaced: number;
  };
  /** False when any file is named above. */
  ok: boolean;
}

type NotMade = 'templateNotInConfig' | 'contentReplaced' | 'notReproducible';
/** A kept file made again, or why it is not. */
type MadeAgain = { bytes: Uint8Array } | { not: NotMade };

interface KeptRow {
  id: string;
  packageId: string | null;
  weeklyIssueId: string | null;
  code: string;
  templateVersion: number;
  vehicleRef: string | null;
  sha256: string;
  contentHash: string;
  lockedAt: Date;
}

interface PackageRecord {
  id: string;
  version: number;
  content: unknown;
  contentHash: string | null;
  approvedAt: Date | null;
}

interface IssueRecord {
  id: string;
  version: number;
  content: unknown;
  contentHash: string;
  issuedAt: Date;
  /** Null on an issue made since migration 0039: it keeps no count of the positions on record. */
  positionsOnRecord: number | null;
}

const sha256 = (data: string | Uint8Array): string =>
  createHash('sha256').update(data).digest('hex');

const sameBytes = (a: Uint8Array, b: Uint8Array): boolean =>
  Buffer.from(a.buffer, a.byteOffset, a.byteLength).equals(b);

/** A file of an approval as the renderer makes it and as the row keeps it. */
const madeKey = (code: string, version: number, vehicleRef: string | null): string =>
  `${templateKey({ code, version })}/${vehicleRef ?? ''}`;

const inConfig = (renderers: ReportFileRenderers, code: string, version: number) =>
  renderers.templates.templates.find((t) => t.code === code && t.version === version);

/**
 * The zones whose days are all the days a moment can have: UTC, then as far behind it and as far
 * ahead of it as zones go (their names have the sign the other way round).
 */
const EVERY_DAY = ['UTC', 'Etc/GMT+12', 'Etc/GMT-14'] as const;

/**
 * The files of one approval made again by one call of the renderer, as the approval made them:
 * from the package's stored content, read as the contract reads it, with the lock of the
 * approval (the package's version, the content hash and approval time on the rows). Only the
 * template versions the approval kept are offered, so a later version in config changes
 * nothing. The content must still hash to the approval's: after a send back and a new
 * generation it does not, and the files are checked by their hash alone; under the approval the
 * package still holds, a content that does not is a fault.
 *
 * A file prints the day of its approval where the portal was set to (decision 0041, D47), and no
 * row keeps which zone that was. So the files are made with each day the approval had anywhere, at
 * most three, and all of them are judged by the one day that the most of them were kept with.
 */
function approvalMadeAgain(
  rows: readonly KeptRow[],
  record: PackageRecord | undefined,
  renderers: ReportFileRenderers,
): Map<string, MadeAgain> {
  const made = new Map<string, MadeAgain>();
  const all = (not: NotMade): Map<string, MadeAgain> => {
    for (const row of rows) made.set(row.id, { not });
    return made;
  };
  const first = rows[0];
  if (first === undefined || record === undefined) return all('notReproducible');
  if (sha256(canonicalJson(record.content)) !== first.contentHash) {
    const standing =
      record.contentHash === first.contentHash &&
      record.approvedAt?.getTime() === first.lockedAt.getTime();
    return all(standing ? 'notReproducible' : 'contentReplaced');
  }
  const content = reportPackageContent.safeParse(record.content);
  const own = content.success ? (content.data.template ?? null) : null;
  if (!content.success || own === null) return all('notReproducible');
  // The renderer makes every file of an approval from the content's own template.
  if (inConfig(renderers, own.code, own.version) === undefined) return all('templateNotInConfig');
  const kept = new Set([
    templateKey(own),
    ...rows.map((row) => templateKey({ code: row.code, version: row.templateVersion })),
  ]);
  const templates: ReportTemplateFile = {
    ...renderers.templates,
    templates: renderers.templates.templates.filter((t) => kept.has(templateKey(t))),
  };
  // A content that records its files names each one's template version; one that has left
  // config is checked by its hash alone (below), so its siblings still in config are made again
  // without it rather than refused with it (review finding 2).
  const recorded = content.data.files;
  const source =
    recorded === undefined
      ? content.data
      : {
          ...content.data,
          files: recorded.filter((f) => inConfig(renderers, f.code, f.version) !== undefined),
        };
  const madeWith = (lock: KeptLock): Map<string, Uint8Array> => {
    try {
      const result = renderers.packageFiles(source, templates, lock);
      if ('refused' in result) return new Map();
      return new Map(
        result.map((f) => [madeKey(f.code, f.templateVersion, f.vehicleRef), f.bytes]),
      );
    } catch {
      // What the renderer could not make is named by the file's id; its message stays here.
      return new Map();
    }
  };
  const bytesFor = (files: Map<string, Uint8Array>, row: KeptRow): Uint8Array | undefined =>
    files.get(madeKey(row.code, row.templateVersion, row.vehicleRef));
  const isAsKept = (files: Map<string, Uint8Array>, row: KeptRow): boolean => {
    const bytes = bytesFor(files, row);
    return bytes !== undefined && sha256(bytes) === row.sha256;
  };
  const days = new Map(
    EVERY_DAY.map((zone) => {
      const lock = fileLockOf({
        version: record.version,
        contentHash: first.contentHash,
        approvedAt: first.lockedAt.toISOString(),
        zone,
      });
      return [lock.approvedOn, lock];
    }),
  );
  let files = new Map<string, Uint8Array>();
  let most = -1;
  for (const lock of days.values()) {
    const again = madeWith(lock);
    const asKept = rows.filter((row) => isAsKept(again, row)).length;
    if (asKept > most) [files, most] = [again, asKept];
    if (most === rows.length) break;
  }
  for (const row of rows) {
    const bytes = bytesFor(files, row);
    if (inConfig(renderers, row.code, row.templateVersion) === undefined)
      made.set(row.id, { not: 'templateNotInConfig' });
    else made.set(row.id, bytes === undefined ? { not: 'notReproducible' } : { bytes });
  }
  return made;
}

/**
 * The files of one weekly issue made again as the issue made them: from its stored content, its
 * template version, and the lock of the issue (the order of its date's issues that its row keeps,
 * which versions 1 to 3 print as its version, its hash, its issue time and, for an issue made
 * before migration 0039, the positions on record that day). An issue is never changed, so its
 * content is always the one issued. An issue made since keeps no count on record, and its files
 * come from version 3 or 4 of the templates, which print none (decision 0031, D29 as amended);
 * version 4 prints the issue time in place of the version (issue 68).
 */
function issueMadeAgain(
  rows: readonly KeptRow[],
  record: IssueRecord | undefined,
  renderers: ReportFileRenderers,
): Map<string, MadeAgain> {
  const made = new Map<string, MadeAgain>();
  const content = weeklyIssueContent.safeParse(record?.content);
  for (const row of rows) {
    const template = inConfig(renderers, row.code, row.templateVersion);
    if (template === undefined) {
      made.set(row.id, { not: 'templateNotInConfig' });
      continue;
    }
    if (record === undefined || !content.success) {
      made.set(row.id, { not: 'notReproducible' });
      continue;
    }
    try {
      const result = renderers.weeklyFile(
        content.data,
        template,
        issueLockOf({
          version: record.version,
          contentHash: record.contentHash,
          issuedAt: record.issuedAt.toISOString(),
          positionsOnRecord: record.positionsOnRecord,
        }),
      );
      made.set(row.id, 'refused' in result ? { not: 'notReproducible' } : { bytes: result.bytes });
    } catch {
      made.set(row.id, { not: 'notReproducible' });
    }
  }
  return made;
}

async function packagesOf(tx: Tx, ids: string[]): Promise<Map<string, PackageRecord>> {
  if (ids.length === 0) return new Map();
  const rows = await tx
    .select({
      id: pkg.id,
      version: pkg.version,
      content: pkg.content,
      contentHash: pkg.contentHash,
      approvedAt: pkg.approvedAt,
    })
    .from(pkg)
    .where(inArray(pkg.id, ids));
  return new Map(rows.map((row) => [row.id, row]));
}

async function issuesOf(tx: Tx, ids: string[]): Promise<Map<string, IssueRecord>> {
  if (ids.length === 0) return new Map();
  const rows = await tx
    .select({
      id: issue.id,
      version: issue.version,
      content: issue.content,
      contentHash: issue.contentHash,
      issuedAt: issue.issuedAt,
      positionsOnRecord: issue.positionsOnRecord,
    })
    .from(issue)
    .where(inArray(issue.id, ids));
  return new Map(rows.map((row) => [row.id, row]));
}

/**
 * The runbook: reads every kept file as the system actor in a read-only transaction, checks its
 * hash, makes it again where its template version is in config, and reports counts and ids.
 */
export async function verifyReportFiles(
  handle: Pick<DbHandle, 'db'>,
  renderers: ReportFileRenderers,
): Promise<VerifyReportFilesReport> {
  return withUserContext(handle.db, SYSTEM, async (tx) => {
    // Nothing here writes: the transaction refuses a write before it could change a row.
    await tx.execute(sql`set transaction read only`);
    const kept: KeptRow[] = await tx
      .select({
        id: file.id,
        packageId: file.packageId,
        weeklyIssueId: file.weeklyIssueId,
        code: file.code,
        templateVersion: file.templateVersion,
        vehicleRef: file.vehicleRef,
        sha256: file.sha256,
        contentHash: file.contentHash,
        lockedAt: file.lockedAt,
      })
      .from(file)
      .orderBy(asc(file.id));
    const owners = <K extends 'packageId' | 'weeklyIssueId'>(key: K): string[] => [
      ...new Set(kept.flatMap((row) => (row[key] === null ? [] : [row[key]]))),
    ];
    const packages = await packagesOf(tx, owners('packageId'));
    const issues = await issuesOf(tx, owners('weeklyIssueId'));

    // The files of one approval are made together; those of an issue one by one.
    const groups = new Map<string, KeptRow[]>();
    for (const row of kept) {
      const key =
        row.packageId === null
          ? `issue/${row.weeklyIssueId ?? ''}`
          : `approval/${row.packageId}/${row.contentHash}/${row.lockedAt.toISOString()}`;
      groups.set(key, [...(groups.get(key) ?? []), row]);
    }

    const report: VerifyReportFilesReport = {
      runbook: RUNBOOK,
      files: kept.length,
      hashMismatched: [],
      rendered: 0,
      renderMatched: 0,
      renderMismatched: [],
      notReproducible: [],
      notRendered: { templateNotInConfig: 0, contentReplaced: 0 },
      ok: true,
    };
    for (const rows of groups.values()) {
      const owner = rows[0]?.packageId ?? null;
      const made =
        owner === null
          ? issueMadeAgain(rows, issues.get(rows[0]?.weeklyIssueId ?? ''), renderers)
          : approvalMadeAgain(rows, packages.get(owner), renderers);
      for (const row of rows) {
        // One file's bytes at a time.
        const [stored] = await tx
          .select({ bytes: file.bytes })
          .from(file)
          .where(eq(file.id, row.id));
        const bytes = stored?.bytes ?? new Uint8Array();
        if (sha256(bytes) !== row.sha256) report.hashMismatched.push(row.id);
        const again = made.get(row.id) ?? { not: 'notReproducible' };
        if ('bytes' in again) {
          report.rendered += 1;
          if (sameBytes(again.bytes, bytes)) report.renderMatched += 1;
          else report.renderMismatched.push(row.id);
        } else if (again.not === 'notReproducible') report.notReproducible.push(row.id);
        else report.notRendered[again.not] += 1;
      }
    }
    report.hashMismatched.sort();
    report.renderMismatched.sort();
    report.notReproducible.sort();
    report.ok =
      report.hashMismatched.length === 0 &&
      report.renderMismatched.length === 0 &&
      report.notReproducible.length === 0;
    return report;
  });
}

/** A config file as JSON; the error names the file, never a value. */
function configJson(configDir: string, fileName: string): unknown {
  let text: string;
  try {
    text = readFileSync(join(configDir, fileName), 'utf8');
  } catch {
    throw new Error(`config/${fileName} cannot be read`);
  }
  try {
    return JSON.parse(text) as unknown;
  } catch {
    throw new Error(`config/${fileName} is not JSON`);
  }
}

/**
 * The renderers from config as the API reads it at start: the templates against their contract
 * and their lint, and the settings by `renderSettingsOf`, so a file is made again with what it
 * was made with. A problem stops the runbook, naming the file and the key.
 */
export function renderersFromConfig(configDir: string): ReportFileRenderers {
  const read = reportTemplates.safeParse(configJson(configDir, 'report_templates.json'));
  if (!read.success)
    throw new Error(
      `config/report_templates.json: ${read.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ')}`,
    );
  const problems = lintTemplates(read.data);
  if (problems.length > 0) throw new Error(`config/report_templates.json: ${problems.join('; ')}`);
  const settings = renderSettingsOf(
    configJson(configDir, 'definitions.json'),
    configJson(configDir, 'brand.json'),
  );
  return {
    templates: read.data,
    packageFiles: packageFilesRenderer(settings),
    weeklyFile: weeklyFileRenderer(settings),
  };
}
