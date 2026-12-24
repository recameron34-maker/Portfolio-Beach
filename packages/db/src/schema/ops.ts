import {
  bigint,
  boolean,
  date,
  integer,
  jsonb,
  pgSchema,
  primaryKey,
  text,
  time,
  timestamp,
  uuid,
} from 'drizzle-orm/pg-core';
import { standardColumns, takenOut } from './columns.js';

export const ops = pgSchema('ops');

export const schemaMigration = ops.table('schema_migration', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  hash: text('hash').notNull(),
  appliedAt: timestamp('applied_at', { withTimezone: true }).notNull().defaultNow(),
});

export const featureFlag = ops.table('feature_flag', {
  key: text('key').primaryKey(),
  enabled: boolean('enabled').notNull().default(false),
  description: text('description').notNull().default(''),
  ...standardColumns,
});

/**
 * A task (migrations 0003, 0064 and 0096): about one record, or about none ('none', no id). It is read
 * where its record is.
 */
export const task = ops.table('task', {
  id: uuid('id').primaryKey().defaultRandom(),
  regardingEntity: text('regarding_entity').notNull(),
  regardingId: uuid('regarding_id'),
  title: text('title').notNull(),
  ownerId: uuid('owner_id'),
  dueDate: date('due_date'),
  state: text('state').notNull().default('open'),
  priority: text('priority').notNull().default('normal'),
  /** Who asked at the client, and when: a question of theirs only. */
  askedBy: text('asked_by'),
  askedOn: date('asked_on'),
  /** What was written when it was done. */
  closingNote: text('closing_note'),
  closedBy: uuid('closed_by'),
  closedAt: timestamp('closed_at', { withTimezone: true }),
  ...takenOut,
  ...standardColumns,
});

/** What a person said about a record (migration 0096). Never changed and never deleted. */
export const comment = ops.table('comment', {
  id: uuid('id').primaryKey().defaultRandom(),
  entity: text('entity').notNull(),
  entityId: uuid('entity_id').notNull(),
  body: text('body').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  createdBy: uuid('created_by').notNull(),
  ...takenOut,
});

/** Who a comment names; it waits in their work until they open the record. */
export const commentMention = ops.table(
  'comment_mention',
  {
    commentId: uuid('comment_id').notNull(),
    userId: uuid('user_id').notNull(),
    openedAt: timestamp('opened_at', { withTimezone: true }),
  },
  (t) => [primaryKey({ columns: [t.commentId, t.userId] })],
);

/**
 * What the team wrote on its schedule itself: the first time of it and how it comes again; the days
 * are worked out when it is read (controls-schedule.ts of @pb/workflows).
 */
export const scheduleEntry = ops.table('schedule_entry', {
  id: uuid('id').primaryKey().defaultRandom(),
  kind: text('kind').notNull(),
  title: text('title'),
  firstDay: date('first_day').notNull(),
  lastDay: date('last_day').notNull(),
  startsAt: time('starts_at'),
  endsAt: time('ends_at'),
  place: text('place'),
  note: text('note'),
  regardingEntity: text('regarding_entity').notNull().default('none'),
  regardingId: uuid('regarding_id'),
  repeats: text('repeats').notNull().default('never'),
  repeatsUntil: date('repeats_until'),
  leftOut: date('left_out').array().notNull().default([]),
  cancelledAt: timestamp('cancelled_at', { withTimezone: true }),
  cancelledBy: uuid('cancelled_by'),
  ...takenOut,
  ...standardColumns,
});

/** Whom an entry of the schedule is for. None: the whole team. */
export const schedulePerson = ops.table(
  'schedule_person',
  { entryId: uuid('entry_id').notNull(), userId: uuid('user_id').notNull() },
  (t) => [primaryKey({ columns: [t.entryId, t.userId] })],
);

export const dataException = ops.table('data_exception', {
  id: uuid('id').primaryKey().defaultRandom(),
  source: text('source').notNull(),
  entity: text('entity').notNull(),
  entityId: uuid('entity_id'),
  ruleId: text('rule_id').notNull(),
  expected: text('expected'),
  actual: text('actual'),
  severity: text('severity').notNull(),
  ownerId: uuid('owner_id'),
  state: text('state').notNull().default('open'),
  externalTicket: text('external_ticket'),
  candidates: jsonb('candidates').notNull().default([]),
  ...takenOut,
  ...standardColumns,
});

export const job = ops.table('job', {
  id: uuid('id').primaryKey().defaultRandom(),
  jobType: text('job_type').notNull(),
  requestedBy: uuid('requested_by'),
  state: text('state').notNull().default('queued'),
  progress: integer('progress').notNull().default(0),
  resultRef: text('result_ref'),
  errorCode: text('error_code'),
  idempotencyKey: text('idempotency_key').unique(),
  startedAt: timestamp('started_at', { withTimezone: true }),
  finishedAt: timestamp('finished_at', { withTimezone: true }),
  ...standardColumns,
});

export const systemsIssue = ops.table('systems_issue', {
  id: uuid('id').primaryKey().defaultRandom(),
  code: text('code').notNull().unique(),
  problem: text('problem').notNull(),
  area: text('area').notNull(),
  severity: text('severity').notNull(),
  lane: text('lane').notNull().default('backlog'),
  decisionLog: jsonb('decision_log').notNull().default([]),
  ...standardColumns,
});

export const outbox = ops.table('outbox', {
  id: bigint('id', { mode: 'number' }).primaryKey().generatedAlwaysAsIdentity(),
  topic: text('topic').notNull(),
  payload: jsonb('payload').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  publishedAt: timestamp('published_at', { withTimezone: true }),
});

/**
 * The API's Idempotency-Key store (migration 0015, docs/17 section 3): one row per key a person
 * sent on an idempotent route. responseStatus is null while the first request is still running.
 */
export const idempotencyKey = ops.table(
  'idempotency_key',
  {
    userId: uuid('user_id').notNull(),
    method: text('method').notNull(),
    path: text('path').notNull(),
    key: text('key').notNull(),
    requestHash: text('request_hash').notNull(),
    responseStatus: integer('response_status'),
    responseBody: jsonb('response_body'),
    responseEtag: text('response_etag'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.method, t.path, t.key] })],
);

/**
 * The views people keep of a page's list (migration 0100, decision 0041 D31): the filters of its
 * address under a name. A shared one is the whole team's to open and its owner's to change.
 */
export const keptView = ops.table('kept_view', {
  id: uuid('id').primaryKey().defaultRandom(),
  ownerId: uuid('owner_id').notNull(),
  page: text('page').notNull(),
  name: text('name').notNull(),
  filters: jsonb('filters').$type<Readonly<Record<string, string>>>().notNull(),
  isShared: boolean('is_shared').notNull().default(false),
  ...standardColumns,
});

/** The kept view a page shows a person first (migration 0100). */
export const firstView = ops.table(
  'first_view',
  {
    userId: uuid('user_id').notNull(),
    page: text('page').notNull(),
    viewId: uuid('view_id').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.page] })],
);
