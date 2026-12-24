import { pgSchema, text, timestamp, uuid } from 'drizzle-orm/pg-core';
import { standardColumns, takenOut } from './columns.js';

export const rel = pgSchema('rel');

/** A person at a sponsor (docs/04 M6). The address is the natural key, lowercased. */
export const contact = rel.table('contact', {
  id: uuid('id').primaryKey().defaultRandom(),
  sponsorId: uuid('sponsor_id').notNull(),
  fullName: text('full_name').notNull(),
  email: text('email').notNull(),
  /** Of a record of the same person that was joined with this one (migration 0095). */
  otherEmails: text('other_emails').array().notNull().default([]),
  title: text('title'),
  ...takenOut,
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
 * One captured message (metadata and the summary, never a body or a subject: rule 4, SEC-6.4), or
 * a call, a meeting or a note a person wrote down by hand (migration 0064). It belongs to one
 * sponsor and follows that sponsor's wall, and the wall of the deal or the position it is about.
 * A removed interaction keeps its message id and nothing a reader could learn from.
 */
export const interaction = rel.table('interaction', {
  id: uuid('id').primaryKey().defaultRandom(),
  sponsorId: uuid('sponsor_id').notNull(),
  type: text('type').notNull(),
  occurredAt: timestamp('occurred_at', { withTimezone: true }).notNull(),
  /** SHA-256 of the normalized subject. */
  subjectHash: text('subject_hash'),
  aiSummary: text('ai_summary'),
  /** What a person wrote. A captured message never has one; the database refuses it. */
  note: text('note'),
  /** The deal or the position it is about, one at most; its sponsor alone when neither is named. */
  opportunityId: uuid('opportunity_id'),
  investmentId: uuid('investment_id'),
  /** Who captured it, or who wrote it. */
  capturedBy: uuid('captured_by').notNull(),
  /** The mailbox's id of a captured message. Null: written by hand. */
  sourceMessageId: text('source_message_id'),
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
