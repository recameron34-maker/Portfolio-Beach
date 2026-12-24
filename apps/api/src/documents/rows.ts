import { and, desc, eq, exists, inArray, sql } from 'drizzle-orm';
import type { SQL } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import { isCalendarDate } from '@pb/calc';
import { classifierEvidence, documentReviewStatus, extractionRunState } from '@pb/contracts';
import type {
  DocumentDetail,
  DocumentDuplicate,
  DocumentReviewStatus,
  DocumentSummary,
  ExtractionRunState,
} from '@pb/contracts';
import { schema } from '@pb/db';
import type { Tx } from '@pb/db';
import { EXACT_AT_FORMAT } from '../common/cursor.js';
import { found } from '../common/names.js';
import { holdsWords, wordsIn } from '../common/text-search.js';
import { REPLACED_BY, otherPapers } from './other-papers.js';

/*
 * How the hub reads a document for a caller: one select with the names its links carry (the
 * fund, the investment number and company, the deal, the person who classified it), each joined
 * under the caller's own row-level security, so a document attached to a position or a deal past
 * their walls is not there at all (migrations 0011 and 0064, SEC-5.3), and the latest extraction
 * run per document read the same way. The list, the review queue, the detail and the commands
 * share these.
 */

export const NOT_FOUND = 'Document not found';
/** The store the prototype indexes (docs/04 M3: SharePoint in production). */
export const SOURCE_SYSTEM = 'local_folder';
/** The folder the index scans. A document added by hand (UPLOADS_FOLDER) has its row already. */
export const INBOX = 'inbox';

export const d = schema.document;
const run = schema.extractionRun;

/**
 * Documents of which each word of the search begins a word of the title, of the file name or of
 * the text kept. A file name is one word to the text index when it is joined by underscores, so
 * it is looked through as the names of a record are. The index keeps the text with its accents, so
 * a word of the text is found as it is written there.
 */
export function documentHolds(search: string): SQL {
  const parts = search.split(/\s+/).filter((part) => wordsIn(part).length > 0);
  if (parts.length === 0) return sql`false`;
  return sql`(${sql.join(
    parts.map((part) => sql`(${holdsWords(d.searchText, part)} or ${found('document', part)})`),
    sql` and `,
  )})`;
}

/** The day a document was received in a time zone, by its name, as an expected row carries it (expected.ts receivedOn): one expression for the tracker and the board. */
export const receivedOnSql = (zone: string): SQL<string | null> =>
  sql<string | null>`to_char(${d.receivedAt} at time zone ${zone}, 'YYYY-MM-DD')`;
const classifier = alias(schema.appUser, 'classifier');

export const documentColumns = {
  id: d.id,
  title: d.title,
  fileName: d.fileName,
  folder: d.folder,
  docType: d.docType,
  reviewStatus: d.reviewStatus,
  sponsorId: d.sponsorId,
  sponsorFundId: d.sponsorFundId,
  sponsorFundName: schema.sponsorFund.name,
  investmentId: d.investmentId,
  investmentNumber: schema.investment.investmentNumber,
  companyName: schema.portfolioCompany.name,
  opportunityId: d.opportunityId,
  opportunityName: schema.opportunity.name,
  periodEnd: d.periodEnd,
  confidentiality: d.confidentiality,
  contentHash: d.contentHash,
  sizeBytes: d.sizeBytes,
  pageCount: d.pageCount,
  receivedAt: d.receivedAt,
  indexedAt: d.indexedAt,
  classificationConfidence: d.classificationConfidence,
  classifierEvidence: d.classifierEvidence,
  classifiedBy: classifier.displayName,
  classifiedAt: d.classifiedAt,
  duplicateOfId: d.duplicateOfId,
  replacedById: REPLACED_BY,
  /** The exact index time the (indexedAt, id) cursor carries (common/cursor.ts). */
  exactAt: sql<string>`to_char(${d.indexedAt} at time zone 'UTC', ${EXACT_AT_FORMAT})`,
};

/** A document row as the select reads it. */
export interface LoadedDocument {
  id: string;
  title: string;
  fileName: string;
  folder: string;
  docType: string | null;
  reviewStatus: string;
  sponsorId: string | null;
  sponsorFundId: string | null;
  sponsorFundName: string | null;
  investmentId: string | null;
  investmentNumber: string | null;
  companyName: string | null;
  opportunityId: string | null;
  opportunityName: string | null;
  periodEnd: string | null;
  confidentiality: string;
  contentHash: string;
  sizeBytes: number;
  pageCount: number | null;
  receivedAt: Date;
  indexedAt: Date;
  classificationConfidence: string | null;
  classifierEvidence: unknown;
  classifiedBy: string | null;
  classifiedAt: Date | null;
  duplicateOfId: string | null;
  replacedById: string | null;
  exactAt: string;
}

/** The hub's one select: the rows matching the conditions, newest first by (indexedAt, id), at most `limit`. */
export function loadDocuments(
  tx: Tx,
  options: { where?: SQL | undefined; limit: number },
): Promise<LoadedDocument[]> {
  return tx
    .select(documentColumns)
    .from(d)
    .leftJoin(schema.sponsorFund, eq(schema.sponsorFund.id, d.sponsorFundId))
    .leftJoin(schema.investment, eq(schema.investment.id, d.investmentId))
    .leftJoin(
      schema.portfolioCompany,
      eq(schema.portfolioCompany.id, schema.investment.portfolioCompanyId),
    )
    .leftJoin(schema.opportunity, eq(schema.opportunity.id, d.opportunityId))
    .leftJoin(classifier, eq(classifier.id, d.classifiedBy))
    .where(options.where)
    .orderBy(desc(d.indexedAt), desc(d.id))
    .limit(options.limit);
}

export type LatestRun = { id: string; state: ExtractionRunState } | null;

/** The newest extraction run per document among those given, under the caller's row-level security. */
export async function latestRunsFor(
  tx: Tx,
  documentIds: readonly string[],
): Promise<Map<string, LatestRun>> {
  const out = new Map<string, LatestRun>();
  if (documentIds.length === 0) return out;
  const rows = await tx
    .selectDistinctOn([run.documentId], {
      documentId: run.documentId,
      id: run.id,
      state: run.state,
    })
    .from(run)
    .where(inArray(run.documentId, [...documentIds]))
    .orderBy(run.documentId, desc(run.createdAt), desc(run.id));
  for (const r of rows)
    out.set(r.documentId, { id: r.id, state: extractionRunState.parse(r.state) });
  return out;
}

/** A row for the caller, with the jsonb evidence checked against the contract. */
export function toSummary(r: LoadedDocument, latestRun: LatestRun): DocumentSummary {
  return {
    id: r.id,
    title: r.title,
    fileName: r.fileName,
    folder: r.folder,
    docType: r.docType,
    reviewStatus: documentReviewStatus.parse(r.reviewStatus),
    sponsorId: r.sponsorId,
    sponsorFundId: r.sponsorFundId,
    sponsorFundName: r.sponsorFundName,
    investmentId: r.investmentId,
    investmentNumber: r.investmentNumber,
    companyName: r.companyName,
    opportunityId: r.opportunityId,
    opportunityName: r.opportunityName,
    periodEnd: r.periodEnd !== null && isCalendarDate(r.periodEnd) ? r.periodEnd : null,
    confidentiality: documentConfidentialityOf(r.confidentiality),
    contentHash: r.contentHash,
    sizeBytes: r.sizeBytes,
    pageCount: r.pageCount,
    receivedAt: r.receivedAt.toISOString(),
    indexedAt: r.indexedAt.toISOString(),
    classificationConfidence: r.classificationConfidence,
    classifierEvidence: classifierEvidence.parse(evidenceOrEmpty(r.classifierEvidence)),
    classifiedBy: r.classifiedBy,
    classifiedAt: r.classifiedAt === null ? null : r.classifiedAt.toISOString(),
    duplicateOfId: r.duplicateOfId,
    latestRun,
    ...(r.replacedById === null ? {} : { replacedById: r.replacedById }),
  };
}

/** The stored evidence, or the empty evidence for a row the index wrote before any classification ({}). */
function evidenceOrEmpty(stored: unknown): unknown {
  if (stored !== null && typeof stored === 'object' && 'keywords' in stored) return stored;
  return { keywords: [], candidates: [] };
}

function documentConfidentialityOf(value: string): DocumentSummary['confidentiality'] {
  return value === 'internal' || value === 'restricted' ? value : 'confidential';
}

/** The other indexed items carrying the same content, newest first, as the caller may see them. */
export async function duplicatesOf(tx: Tx, documentId: string): Promise<DocumentDuplicate[]> {
  const rows = await tx
    .select({
      id: d.id,
      fileName: d.fileName,
      folder: d.folder,
      indexedAt: d.indexedAt,
      reviewStatus: d.reviewStatus,
    })
    .from(d)
    .where(eq(d.duplicateOfId, documentId))
    .orderBy(desc(d.indexedAt), desc(d.id));
  return rows.map((r) => ({
    id: r.id,
    fileName: r.fileName,
    folder: r.folder,
    indexedAt: r.indexedAt.toISOString(),
    reviewStatus: documentReviewStatus.parse(r.reviewStatus),
  }));
}

/**
 * The files of the book that hold the same content, newest first: what was read from a document is
 * found by what is in it, however it came in (decision 0041, D24). One of whose rows the caller
 * may read none is not there, so it tells of no record behind a wall (SEC-5.3), and a role that
 * reads no file of the book has none.
 */
async function takenInAs(
  tx: Tx,
  contentHash: string,
): Promise<NonNullable<DocumentDetail['takenInAs']>> {
  const f = schema.intakeFile;
  const r = schema.intakeRow;
  const files = await tx
    .select({ fileId: f.id, receivedAt: f.receivedAt })
    .from(f)
    .where(
      and(
        eq(f.source, 'book'),
        sql`${f.reading} ->> 'fileHash' = ${contentHash}`,
        exists(tx.select({ id: r.id }).from(r).where(eq(r.intakeFileId, f.id))),
      ),
    )
    .orderBy(desc(f.receivedAt), desc(f.id));
  return files.map(({ fileId, receivedAt }) => ({ fileId, receivedAt: receivedAt.toISOString() }));
}

/** The document as the detail answers it, or null when the caller cannot see it. */
export async function loadDetail(tx: Tx, documentId: string): Promise<DocumentDetail | null> {
  const rows = await loadDocuments(tx, { where: eq(d.id, documentId), limit: 1 });
  const row = rows[0];
  if (row === undefined) return null;
  const runs = await latestRunsFor(tx, [row.id]);
  const others = await otherPapers(tx, row);
  return {
    ...toSummary(row, runs.get(row.id) ?? null),
    duplicates: await duplicatesOf(tx, row.id),
    takenInAs: await takenInAs(tx, row.contentHash),
    ...(others.length === 0 ? {} : { otherPapers: others }),
  };
}

/** The stored review status as the machine knows it; anything else is a row the hub cannot work. */
export function reviewStatusOf(value: string): DocumentReviewStatus {
  return documentReviewStatus.parse(value);
}
