import { z } from 'zod';
import * as s from './schemas.js';

/*
 * A call, a meeting or a note a person writes down by hand (docs/04 M6, docs/18 section 26,
 * decision 0041 D24). It is an interaction of the sponsor beside the captured ones, and can be
 * about one deal or one position of that sponsor. Only its writer corrects it or takes it back,
 * and what it said before stays on record. Nothing here takes the text of a message: a captured
 * interaction has no note, and a note has no message (rule 4, SEC-6.4).
 */

/** What can be written down by hand. */
export const NOTE_KINDS = ['call', 'meeting', 'note'] as const;
export const noteKind = z.enum(NOTE_KINDS);
export type NoteKind = z.infer<typeof noteKind>;

/** The roles that write one: those who read them, but for the auditor (SEC-5.4). */
export const NOTE_WRITE_ROLES = ['deal_team', 'approver', 'operations'] as const;

/** The longest note, as the database holds it (rel.interaction.note). */
export const LONGEST_NOTE = 4000;
export const LONGEST_NEXT_STEP = 200;

const words = (max: number): z.ZodString => z.string().trim().min(1).max(max);

/** What has to happen next, by when and by whom. It becomes a task of that person. */
export const nextStepBody = z
  .object({ title: words(LONGEST_NEXT_STEP), dueDate: s.isoDate, ownerId: s.uuid })
  .strict();
export type NextStepBody = z.infer<typeof nextStepBody>;

/**
 * A note as it is written and as it is corrected: always the whole of it. A next step left out
 * leaves the one there is as it is; null drops one that is still open.
 */
export const noteBody = z
  .object({
    type: noteKind,
    /** The day of the call or the meeting: today at the latest. */
    occurredOn: s.isoDate,
    /** The sponsor's contacts who were there. */
    contactIds: z.array(s.uuid).max(50),
    note: words(LONGEST_NOTE),
    nextStep: nextStepBody.nullable().optional(),
  })
  .strict();
export type NoteBody = z.infer<typeof noteBody>;

/** What a note said before it was corrected, the latest first. */
export const noteVersion = z.object({
  type: noteKind,
  occurredOn: s.isoDate,
  note: z.string(),
  /** When it was put right, and it stopped saying this. */
  until: z.string(),
});
export type NoteVersion = z.infer<typeof noteVersion>;
export const noteVersionList = z.object({ items: z.array(noteVersion) });

export const noteRemoved = z.object({ id: s.uuid });

/* ---- The next steps ---- */

export const NEXT_STEP_COMMANDS = ['complete', 'cancel', 'reopen'] as const;
export const nextStepCommandBody = z.object({ command: z.enum(NEXT_STEP_COMMANDS) }).strict();
export type NextStepCommandBody = z.infer<typeof nextStepCommandBody>;

/** Open next steps: the reader's own, or those about one deal or one position. */
export const nextStepListQuery = z
  .object({
    /** Only the steps given to the reader. */
    mine: z.enum(['true', 'false']).optional(),
    opportunityId: s.uuid.optional(),
    investmentId: s.uuid.optional(),
  })
  .strict();

/** An open next step where it is listed on its own, with the note it came from. */
export const openNextStep = s.nextStep.extend({
  noteId: s.uuid,
  noteType: noteKind,
  occurredOn: s.isoDate,
  sponsor: z.object({ id: s.uuid, name: z.string() }),
  about: s.noteSubject.nullable(),
});
export type OpenNextStep = z.infer<typeof openNextStep>;
/** By the day they are due, the first due first. */
export const openNextStepList = z.object({ items: z.array(openNextStep) });
export type OpenNextStepList = z.infer<typeof openNextStepList>;
