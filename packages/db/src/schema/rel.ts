import { pgSchema, text, timestamp, uuid } from 'drizzle-orm/pg-core';
import { standardColumns } from './columns.js';

export const rel = pgSchema('rel');

/** A person at a sponsor (docs/04 M6). The address is the natural key, lowercased. */
export const contact = rel.table('contact', {
  id: uuid('id').primaryKey().defaultRandom(),
  sponsorId: uuid('sponsor_id').notNull(),
  fullName: text('full_name').notNull(),
  email: text('email').notNull(),
  title: text('title'),
  ...standardColumns,
});

/** One row per person who has opted in to capture (SEC-13.1); opting out deletes it. */
export const captureOptin = rel.table('capture_optin', {
  id: uuid('id').primaryKey().defaultRandom(),
  userId: uuid('user_id').notNull(),
  scopes: text('scopes').array().notNull(),
  optedInAt: timestamp('opted_in_at', { withTimezone: true }).notNull().defaultNow(),
  ...standardColumns,
});

/**
 * One captured message: metadata and the summary, never a body or a subject (rule 4, SEC-6.4).
 * It belongs to one sponsor and follows that sponsor's wall. A removed interaction keeps its
 * message id and nothing a reader could learn from.
 */
export const interaction = rel.table('interaction', {
  id: uuid('id').primaryKey().defaultRandom(),
  sponsorId: uuid('sponsor_id').notNull(),
  type: text('type').notNull(),
  occurredAt: timestamp('occurred_at', { withTimezone: true }).notNull(),
  /** SHA-256 of the normalized subject. */
  subjectHash: text('subject_hash'),
  aiSummary: text('ai_summary'),
  capturedBy: uuid('captured_by').notNull(),
  sourceMessageId: text('source_message_id').notNull(),
  promptId: text('prompt_id'),
  promptVersion: text('prompt_version'),
  modelId: text('model_id'),
  removedAt: timestamp('removed_at', { withTimezone: true }),
  ...standardColumns,
});

/** Who was on an interaction: a contact of its sponsor, or one of us (exactly one of the two). */
export const interactionAttendee = rel.table('interaction_attendee', {
  id: uuid('id').primaryKey().defaultRandom(),
  interactionId: uuid('interaction_id').notNull(),
  sponsorId: uuid('sponsor_id').notNull(),
  contactId: uuid('contact_id'),
  userId: uuid('user_id'),
  ...standardColumns,
});
