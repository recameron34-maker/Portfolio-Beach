import { sql } from 'drizzle-orm';
import {
  boolean,
  customType,
  date,
  integer,
  jsonb,
  numeric,
  pgSchema,
  text,
  timestamp,
  uuid,
} from 'drizzle-orm/pg-core';
import { standardColumns, takenOut } from './columns.js';

export const doc = pgSchema('doc');

/** Postgres full-text search vector; read as text, never written (the column is generated). */
const tsvector = customType<{ data: string }>({
  dataType() {
    return 'tsvector';
  },
});

/**
 * The document hub index (docs/04 M3, migration 0011): one row per item the document store holds,
 * with its metadata, the classifier's evidence and the first 2000 characters of its text for
 * search. reviewStatus follows the document classification machine (docs/18 section 6).
 */
export const document = doc.table('document', {
  id: uuid('id').primaryKey().defaultRandom(),
  /** The store the item lives in ('local_folder' in the prototype). */
  sourceSystem: text('source_system').notNull(),
  /** The store's own id: the path relative to the root. Unique with sourceSystem and the deal. */
  sourceItemId: text('source_item_id').notNull(),
  fileName: text('file_name').notNull(),
  folder: text('folder').notNull(),
  title: text('title').notNull(),
  /** A core.taxonomy_term code of the doc_type domain, null until classified. */
  docType: text('doc_type'),
  sponsorId: uuid('sponsor_id'),
  sponsorFundId: uuid('sponsor_fund_id'),
  investmentId: uuid('investment_id'),
  /**
   * The deal the paper belongs to, whose wall is then the document's (migration 0064). A document
   * of a deal names no position and no fund: each position finds the papers of its deal.
   */
  opportunityId: uuid('opportunity_id'),
  periodEnd: date('period_end'),
  confidentiality: text('confidentiality').notNull().default('confidential'),
  /** SHA-256 of the bytes, hex: finds duplicates. */
  contentHash: text('content_hash').notNull(),
  sizeBytes: integer('size_bytes').notNull(),
  pageCount: integer('page_count'),
  receivedAt: timestamp('received_at', { withTimezone: true }).notNull(),
  indexedAt: timestamp('indexed_at', { withTimezone: true }).notNull().defaultNow(),
  reviewStatus: text('review_status').notNull().default('Received'),
  classificationConfidence: numeric('classification_confidence', { precision: 5, scale: 4 }),
  /** Matched keywords and candidates by reason only, as the contract shapes them. */
  classifierEvidence: jsonb('classifier_evidence').notNull().default({}),
  classifiedBy: uuid('classified_by'),
  classifiedAt: timestamp('classified_at', { withTimezone: true }),
  duplicateOfId: uuid('duplicate_of_id'),
  /** The first 2000 characters of the extracted text, for search only. */
  textExcerpt: text('text_excerpt'),
  searchText: tsvector('search_text').generatedAlwaysAs(
    sql`to_tsvector('simple', coalesce(title, '') || ' ' || coalesce(file_name, '') || ' ' || coalesce(text_excerpt, ''))`,
  ),
  ...takenOut,
  ...standardColumns,
});

/**
 * Two papers about the same (decision 0041 D39, migration 0099): that the later one replaces the
 * earlier one, found by an approval of its figures (`byRule`) or said by a person, or that both
 * count (`answer` 'beside'), said by a person. Both papers are kept. One row for the two.
 */
export const paperPair = doc.table('paper_pair', {
  id: uuid('id').primaryKey().defaultRandom(),
  laterId: uuid('later_id').notNull(),
  earlierId: uuid('earlier_id').notNull(),
  answer: text('answer').notNull(),
  byRule: boolean('by_rule').notNull().default(false),
  ...takenOut,
  ...standardColumns,
});

/**
 * A document asked for a period: of an investment, of a commitment of ours, or of a fund, for one
 * of our vehicles where it is a tax form (exactly one of the three). What a quarter waits for is
 * worked out when it is read (docs/18 section 6); a stored row opens a quarter from before the
 * book was kept here. The status is derived at read time, never stored.
 */
export const expectedDocument = doc.table('expected_document', {
  id: uuid('id').primaryKey().defaultRandom(),
  investmentId: uuid('investment_id'),
  sponsorFundId: uuid('sponsor_fund_id'),
  commitmentId: uuid('commitment_id'),
  vehicleId: uuid('vehicle_id'),
  periodEnd: date('period_end').notNull(),
  docType: text('doc_type').notNull(),
  dueDate: date('due_date').notNull(),
  receivedDocumentId: uuid('received_document_id'),
  ...takenOut,
  ...standardColumns,
});

/**
 * That a person reminded a manager of a document (migration 0096): one row for each document one
 * text asked for, under one sending. The app sends nothing and keeps no text.
 */
export const expectedReminder = doc.table('expected_reminder', {
  id: uuid('id').primaryKey().defaultRandom(),
  sendingId: uuid('sending_id').notNull(),
  sponsorId: uuid('sponsor_id').notNull(),
  contactId: uuid('contact_id'),
  investmentId: uuid('investment_id'),
  sponsorFundId: uuid('sponsor_fund_id'),
  commitmentId: uuid('commitment_id'),
  vehicleId: uuid('vehicle_id'),
  periodEnd: date('period_end').notNull(),
  docType: text('doc_type').notNull(),
  sentOn: date('sent_on').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  createdBy: uuid('created_by').notNull(),
  ...takenOut,
});

/**
 * One model call over one document against one extraction schema (a key of
 * config/extraction_schema.json), through the extraction run machine (docs/18 section 7). The
 * investment is denormalized so the run carries the wall of the document it reads.
 */
export const extractionRun = doc.table('extraction_run', {
  id: uuid('id').primaryKey().defaultRandom(),
  documentId: uuid('document_id').notNull(),
  investmentId: uuid('investment_id'),
  periodEnd: date('period_end'),
  schemaId: text('schema_id').notNull(),
  promptId: text('prompt_id').notNull(),
  promptVersion: text('prompt_version').notNull(),
  modelId: text('model_id'),
  state: text('state').notNull().default('Queued'),
  /** The ops.job row of the batch that queued the run. */
  batchId: uuid('batch_id'),
  tokensIn: integer('tokens_in'),
  tokensOut: integer('tokens_out'),
  costUsd: numeric('cost_usd', { precision: 12, scale: 4 }),
  startedAt: timestamp('started_at', { withTimezone: true }),
  finishedAt: timestamp('finished_at', { withTimezone: true }),
  errorCode: text('error_code'),
  /** 'schema' (the output failed validation) or 'transient' (the call failed), for the retry budget. */
  errorKind: text('error_kind'),
  schemaRetries: integer('schema_retries').notNull().default(0),
  transientRetries: integer('transient_retries').notNull().default(0),
  requestedBy: uuid('requested_by'),
  approvedBy: uuid('approved_by'),
  approvedAt: timestamp('approved_at', { withTimezone: true }),
  /** The mon.quarterly_performance row the approved values were promoted into. */
  promotedRecordId: uuid('promoted_record_id'),
  ...standardColumns,
});
