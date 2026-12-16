import {
  boolean,
  date,
  integer,
  jsonb,
  numeric,
  pgSchema,
  text,
  timestamp,
  uuid,
} from 'drizzle-orm/pg-core';
import { bytea, standardColumns } from './columns.js';

export const rpt = pgSchema('rpt');

/** docs/18 section 5. */
export const packageState = rpt.enum('package_state', [
  'Draft',
  'Generated',
  'QAFailed',
  'QAPassed',
  'InReview',
  'Approved',
  'Released',
]);
export const packageBasis = rpt.enum('package_basis', ['gross', 'net']);
export const packageLabel = rpt.enum('package_label', ['preliminary', 'final']);
/** docs/18 section 20. */
export const disclosureState = rpt.enum('disclosure_state', ['Draft', 'Approved', 'Retired']);
/** docs/18 section 21. */
export const statisticState = rpt.enum('statistic_state', ['Proposed', 'Approved', 'Withdrawn']);

/**
 * One client report for one period and basis (docs/04 M14, migration 0019). Prepared by one
 * person and reviewed by another (never whoever started it, ran one of its generations or
 * submitted it, migration 0024), locked with a content hash when approved, immutable once
 * Released: a correction is a new version with a reason.
 */
export const reportingPackage = rpt.table('package', {
  id: uuid('id').primaryKey().defaultRandom(),
  clientId: uuid('client_id').notNull(),
  periodEnd: date('period_end').notNull(),
  /** The date the package's figures were read as of. */
  asOf: date('as_of').notNull(),
  basis: packageBasis('basis').notNull(),
  label: packageLabel('label').notNull(),
  version: integer('version').notNull().default(1),
  state: packageState('state').notNull().default('Draft'),
  preparedBy: uuid('prepared_by').notNull(),
  /** Who submitted it for review (migration 0024); null until then. Never the reviewer. */
  submittedBy: uuid('submitted_by'),
  reviewerId: uuid('reviewer_id'),
  approvedAt: timestamp('approved_at', { withTimezone: true }),
  /** SHA-256 of the approved content, hex. */
  contentHash: text('content_hash'),
  releasedAt: timestamp('released_at', { withTimezone: true }),
  releasedBy: uuid('released_by'),
  correctionReason: text('correction_reason'),
  /** What changed between generations; never written into an output file. */
  changeLog: jsonb('change_log').notNull().default([]),
  /** Each send back to Draft (migration 0032): when, who, the state it left and the reason. */
  sendBacks: jsonb('send_backs').notNull().default([]),
  /**
   * The snapshot the package shows (docs/08 section 7): null until its first generation, an
   * object after, kept through a send back to Draft until the next generation replaces it.
   */
  content: jsonb('content'),
  /** Why a begin NAV differs from the last released package, by position number. */
  tieOutExplanations: jsonb('tie_out_explanations').notNull().default({}),
  ...standardColumns,
});

/** What the report QA engine found on one run (docs/08 section 7); only the override is ever added. */
export const qaResult = rpt.table('qa_result', {
  id: uuid('id').primaryKey().defaultRandom(),
  packageId: uuid('package_id').notNull(),
  runNo: integer('run_no').notNull(),
  rule: text('rule').notNull(),
  entityRef: text('entity_ref').notNull(),
  expected: text('expected'),
  actual: text('actual'),
  passed: boolean('passed').notNull(),
  detail: text('detail').notNull(),
  overrideReason: text('override_reason'),
  approverId: uuid('approver_id'),
  overriddenAt: timestamp('overridden_at', { withTimezone: true }),
  ...standardColumns,
});

/**
 * The kept file of an approved package (migration 0028, docs/18 section 18): made once by the
 * system step of an approval, with the SHA-256 and the size of its own bytes, the content hash
 * it was made from and the approval time it belongs to. Never updated or deleted.
 */
export const reportFile = rpt.table('report_file', {
  id: uuid('id').primaryKey().defaultRandom(),
  /** The approved package the file belongs to; null on a file of a weekly issue. */
  packageId: uuid('package_id'),
  /** The weekly issue the file belongs to (the weekly issue migration); exactly one of the two is set. */
  weeklyIssueId: uuid('weekly_issue_id'),
  /** The template's code and version (config/report_templates.json). */
  code: text('code').notNull(),
  templateVersion: integer('template_version').notNull(),
  format: text('format').notNull(),
  /**
   * The vehicle a file of one vehicle is for (migration 0031): its place among the vehicles of
   * the content the file was made from, from 1, as digits. Null on a file of the whole package
   * and on a file of a weekly issue.
   */
  vehicleRef: text('vehicle_ref'),
  fileName: text('file_name').notNull(),
  mediaType: text('media_type').notNull(),
  byteSize: integer('byte_size').notNull(),
  /** SHA-256 of the bytes, hex. */
  sha256: text('sha256').notNull(),
  /** The package's content hash the file was made from. */
  contentHash: text('content_hash').notNull(),
  bytes: bytea('bytes').notNull(),
  /** The approval time of the package the file was made at, or the issue time of its issue. */
  lockedAt: timestamp('locked_at', { withTimezone: true }).notNull(),
  ...standardColumns,
});

/**
 * An issue of the weekly report (the weekly issue migration, docs/18 section 23): the report as its issuer
 * read it, with its hash and how many positions it holds. A second issue of a date is a new
 * version. Never updated or deleted.
 */
export const weeklyIssue = rpt.table('weekly_issue', {
  id: uuid('id').primaryKey().defaultRandom(),
  asOf: date('as_of').notNull(),
  periodEnd: date('period_end').notNull(),
  version: integer('version').notNull(),
  /** The report, with every position it names under `lines`. */
  content: jsonb('content').notNull(),
  /** SHA-256 of the content's canonical JSON, hex. */
  contentHash: text('content_hash').notNull(),
  positionsHeld: integer('positions_held').notNull(),
  /**
   * The count of the positions on record on the as-of date, walled or not, kept by an issue made
   * before migration 0039 for the files it kept; null for one made since (decision 0031, D29 as
   * amended), and the database refuses a count from the role every request runs as (trigger
   * `no_count_on_record`). Never answered: each reader is told how many of the positions they
   * can read.
   */
  positionsOnRecord: integer('positions_on_record'),
  issuedBy: uuid('issued_by').notNull(),
  issuedAt: timestamp('issued_at', { withTimezone: true }).notNull(),
  ...standardColumns,
});

/**
 * One version of a sentence a report prints by code (migration 0034, docs/18 section 20,
 * decision 0031 D25): written as a Draft by investor relations, approved by an approver who did
 * not write it, retired by an approver with an end date. Its wording never changes; the
 * reference wording is seeded by the migration, of origin reference with no author. Never
 * deleted.
 */
export const disclosure = rpt.table('disclosure', {
  id: uuid('id').primaryKey().defaultRandom(),
  code: text('code').notNull(),
  version: integer('version').notNull(),
  text: text('text').notNull(),
  /** In effect from this day to the end a retirement gives it, both included. */
  effectiveFrom: date('effective_from').notNull(),
  effectiveTo: date('effective_to'),
  /** The reports, bases and formats it may be cited for. */
  appliesTo: jsonb('applies_to').notNull(),
  state: disclosureState('state').notNull().default('Draft'),
  /** reference (seeded by the migration) or written (by investor relations). */
  origin: text('origin').notNull().default('written'),
  writtenBy: uuid('written_by'),
  approvedBy: uuid('approved_by'),
  approvedAt: timestamp('approved_at', { withTimezone: true }),
  ...standardColumns,
});

/**
 * A person's decision on one element of a package that its template lets be overridden
 * (migration 0036, docs/18 section 19, decision 0031 D23): set and withdrawn by
 * investor relations entitled to the client while the package is Draft or QA failed, a reason
 * for both. One live override per package and element; the only change a row takes is its
 * withdrawal, and a new override is a new row. Never deleted.
 */
export const reportOverride = rpt.table('override', {
  id: uuid('id').primaryKey().defaultRandom(),
  packageId: uuid('package_id').notNull(),
  /** The kind of element and the position's number, "realization:INV-0001". */
  elementId: text('element_id').notNull(),
  /** One word of the element's closed list. */
  value: text('value').notNull(),
  reason: text('reason').notNull(),
  setBy: uuid('set_by').notNull(),
  setAt: timestamp('set_at', { withTimezone: true }).notNull().defaultNow(),
  withdrawnBy: uuid('withdrawn_by'),
  withdrawnAt: timestamp('withdrawn_at', { withTimezone: true }),
  withdrawReason: text('withdraw_reason'),
  ...standardColumns,
});

/**
 * One statistic of the approved statistics register (migration 0037, docs/18 section 21, decision
 * 0031 S29): a statistic of the closed register in @pb/contracts, with the value its rule gave at
 * a quarter end, computed when investor relations proposed it; approved by an approver who did
 * not propose it, or withdrawn by an approver with a reason. Its figure never changes; never
 * deleted.
 */
export const approvedStatistic = rpt.table('approved_statistic', {
  id: uuid('id').primaryKey().defaultRandom(),
  name: text('name').notNull(),
  /** The code of the register's rule that computed the value, with its version. */
  queryCode: text('query_code').notNull(),
  /** A decimal string. */
  value: numeric('value').notNull(),
  unit: text('unit').notNull(),
  /** The quarter end the value was computed at. */
  asOf: date('as_of').notNull(),
  /** The last day a document may cite it. */
  expiresAt: date('expires_at').notNull(),
  state: statisticState('state').notNull().default('Proposed'),
  proposedBy: uuid('proposed_by').notNull(),
  proposedAt: timestamp('proposed_at', { withTimezone: true }).notNull(),
  approverId: uuid('approver_id'),
  approvedAt: timestamp('approved_at', { withTimezone: true }),
  withdrawnBy: uuid('withdrawn_by'),
  withdrawnAt: timestamp('withdrawn_at', { withTimezone: true }),
  withdrawReason: text('withdraw_reason'),
  ...standardColumns,
});

/**
 * A record that a file of a Released package was sent to someone (migration 0038, docs/18
 * section 18, decision 0031 D27): the file the package serves, with the package's version and
 * the file's SHA-256 as the database reads them, the recipient's name, the day it was sent and
 * who recorded it. The product sends nothing. Never updated or deleted.
 */
export const distributionLog = rpt.table('distribution_log', {
  id: uuid('id').primaryKey().defaultRandom(),
  packageId: uuid('package_id').notNull(),
  fileId: uuid('file_id').notNull(),
  /** The package's version, as the guard reads it from the package. */
  version: integer('version').notNull(),
  /** SHA-256 of the file sent, hex, as the guard reads it from the file. */
  fileSha256: text('file_sha256').notNull(),
  /** Who the file was sent to: a short name, personal data. */
  recipient: text('recipient').notNull(),
  sentOn: date('sent_on').notNull(),
  note: text('note'),
  recordedBy: uuid('recorded_by').notNull(),
  recordedAt: timestamp('recorded_at', { withTimezone: true }).notNull(),
  ...standardColumns,
});
