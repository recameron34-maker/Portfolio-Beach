import {
  boolean,
  char,
  date,
  integer,
  numeric,
  pgSchema,
  text,
  timestamp,
  uuid,
} from 'drizzle-orm/pg-core';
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

/** A person at a client, a prospect or their consultant (migration 0102, decision 0041 D40). */
export const clientPerson = rel.table('client_person', {
  id: uuid('id').primaryKey().defaultRandom(),
  clientId: uuid('client_id').notNull(),
  fullName: text('full_name').notNull(),
  firm: text('firm'),
  title: text('title'),
  roleCode: text('role_code'),
  /** Lowercased. One address is one person of a client. */
  email: text('email'),
  phone: text('phone'),
  city: text('city'),
  advisoryCommittees: text('advisory_committees'),
  prefers: text('prefers'),
  stillThere: boolean('still_there'),
  leftOn: date('left_on'),
  note: text('note'),
  source: text('source'),
  ...takenOut,
  ...standardColumns,
});

/** What investor relations keeps of a client, one kind to a row (rel.client_record). */
export const CLIENT_RECORD_KINDS = [
  'meeting',
  'request',
  'report',
  'term',
  'interest',
  'date',
] as const;
export type ClientRecordKind = (typeof CLIENT_RECORD_KINDS)[number];

/**
 * One thing investor relations keeps of a client (migration 0102): a meeting or a call, a request,
 * a report they get, a special term, how far they are with a vehicle, a date to keep in mind. Which
 * columns a kind fills is in apps/api/src/book/client-records.ts, and what it must hold is checked
 * by the database.
 */
export const clientRecord = rel.table('client_record', {
  id: uuid('id').primaryKey().defaultRandom(),
  clientId: uuid('client_id').notNull(),
  kind: text('kind').$type<ClientRecordKind>().notNull(),
  /** Our vehicle in the team's words: a talk can be about one that is still to come. */
  about: text('about'),
  typeCode: text('type_code'),
  /** What was said, asked for or agreed, in our words. Never the text of a mail (SEC-13.1). */
  subject: text('subject'),
  onDate: date('on_date'),
  dueDate: date('due_date'),
  endedOn: date('ended_on'),
  statusCode: text('status_code'),
  peopleThere: text('people_there'),
  peopleHere: text('people_here'),
  nextStep: text('next_step'),
  nextStepBy: text('next_step_by'),
  howOften: text('how_often'),
  daysAfter: integer('days_after'),
  formCode: text('form_code'),
  feesBasis: text('fees_basis'),
  amount: numeric('amount', { precision: 20, scale: 2 }),
  currency: char('currency', { length: 3 }),
  howSure: text('how_sure'),
  declinedBecause: text('declined_because'),
  note: text('note'),
  source: text('source'),
  ...takenOut,
  ...standardColumns,
});

/** A question investors ask again and again, with the answer the firm approved (migration 0102). */
export const clientAnswer = rel.table('client_answer', {
  id: uuid('id').primaryKey().defaultRandom(),
  question: text('question').notNull(),
  answer: text('answer').notNull(),
  topic: text('topic'),
  approvedBy: text('approved_by'),
  approvedOn: date('approved_on'),
  lookAgainOn: date('look_again_on'),
  source: text('source'),
  ...takenOut,
  ...standardColumns,
});
