import { z } from 'zod';
import { isoDate, pageQuery, person, trimmedText, uuid } from './schemas.js';

/*
 * Tasks and comments (decision 0041 D32, docs/18 section 26): what a person has to do and what the
 * team says, about any record or, for a task, about none. Both follow the record: who does not
 * read it finds neither. A comment is never edited and never deleted; a correction is a new one.
 */

/**
 * The records a task or a comment can be about, by the table each is kept in. A task is none of
 * them: it has its own words, the note it is done with, and the comments of the record it is about.
 */
export const RECORD_KINDS = [
  'core.vehicle',
  'core.client',
  'core.portfolio_company',
  'core.sponsor',
  'core.sponsor_fund',
  'core.investment',
  'core.commitment',
  'deal.opportunity',
  'deal.diligence_task',
  'deal.closing',
  'mon.valuation',
  'mon.capital_notice',
  'mon.deal_change_request',
  'mon.underwriting_case',
  'doc.document',
  'rpt.package',
  'rel.interaction',
] as const;
export const recordKind = z.enum(RECORD_KINDS);
export type RecordKind = z.infer<typeof recordKind>;

/** One record, as a request names it. */
export const recordKey = z.object({ entity: recordKind, id: uuid }).strict();
export type RecordKey = z.infer<typeof recordKey>;

/** One record as a list shows it: its name, and the record whose page shows it when it has none of its own. */
export const recordRef = z
  .object({ entity: recordKind, id: uuid, name: z.string(), under: recordKey.nullable() })
  .strict();
export type RecordRef = z.infer<typeof recordRef>;

/**
 * What a note asks for next is a task the note keeps (docs/18 section 27): it is given, changed and
 * finished with the note, never here.
 */
export const taskAbout = recordKey.extend({ entity: recordKind.exclude(['rel.interaction']) });
export type TaskAbout = z.infer<typeof taskAbout>;

/**
 * The people a task or a deal can be given to, a comment can name and a committee can be made of:
 * whoever is active, by name.
 */
export const peopleList = z.object({ items: z.array(person) }).strict();
export type PeopleList = z.infer<typeof peopleList>;

/* ---- Tasks ---- */

export const taskState = z.enum(['open', 'done']);

/** Who asked at the client, and on which day. */
export const clientQuestion = z.object({ askedBy: trimmedText(200).min(1), askedOn: isoDate });
export type ClientQuestion = z.infer<typeof clientQuestion>;

/**
 * Whoever something was given to. `gone` is there only when they cannot open it any more: they left,
 * or a wall stands before its record now. It waits for somebody else to take it then.
 */
export const givenTo = person.extend({ gone: z.boolean().optional() });
export type GivenTo = z.infer<typeof givenTo>;

export const taskRow = z
  .object({
    id: uuid,
    title: z.string(),
    state: taskState,
    /** What it is about; null for a task about nothing on record. */
    about: recordRef.nullable(),
    owner: givenTo.nullable(),
    dueDate: isoDate.nullable(),
    createdOn: isoDate,
    createdBy: person.nullable(),
    /** Set when a client asked: the task is then their question. */
    question: clientQuestion.nullable(),
    /**
     * Who finished it, when, and what they wrote. It stays when the task is opened again, so what
     * was answered is not lost; null for a task that was never finished.
     */
    closed: z
      .object({ on: isoDate, by: person.nullable(), note: z.string().nullable() })
      .strict()
      .nullable(),
    rowVersion: z.number().int(),
  })
  .strict();
export type TaskRow = z.infer<typeof taskRow>;

const title = trimmedText(200).min(1);

/** A task for a person or for nobody yet. A question is a client's, so its task is about that client. */
export const taskCreateBody = z
  .object({
    title,
    about: taskAbout.nullable().default(null),
    ownerId: uuid.nullable().default(null),
    dueDate: isoDate.nullable().default(null),
    question: clientQuestion.strict().nullable().default(null),
  })
  .strict()
  .refine((b) => b.question === null || b.about?.entity === 'core.client', {
    path: ['question'],
    message: 'Only a task about a client can be a question of theirs',
  });
export type TaskCreateBody = z.infer<typeof taskCreateBody>;

/** docs/18 section 26. A change says only what changes; an owner or a day can be taken off with null. */
export const taskCommandBody = z.discriminatedUnion('command', [
  z
    .object({
      command: z.literal('change'),
      title: title.optional(),
      ownerId: uuid.nullable().optional(),
      dueDate: isoDate.nullable().optional(),
    })
    .strict(),
  z.object({ command: z.literal('done'), note: trimmedText(2000).min(1).optional() }).strict(),
  z.object({ command: z.literal('reopen') }).strict(),
]);
export type TaskCommandBody = z.infer<typeof taskCommandBody>;

/**
 * The tasks about one record, or every one the caller reads. Open ones come by the day they are
 * due, those without a day last; done ones by the day they were done, the latest first.
 */
export const taskListQuery = pageQuery.extend({
  entity: taskAbout.shape.entity.optional(),
  entityId: uuid.optional(),
  state: taskState.default('open'),
});

export const taskPage = z
  .object({ items: z.array(taskRow), nextCursor: z.string().nullable() })
  .strict();
export type TaskPage = z.infer<typeof taskPage>;

/* ---- Comments ---- */

export const COMMENT_MAX = 2000;
/** How many people one comment can name. */
export const MENTIONS_MAX = 10;

export const commentRow = z
  .object({
    id: uuid,
    body: z.string(),
    by: person,
    /** The moment it was written (UTC). */
    at: z.string(),
    names: z.array(person),
    /** It names the reader, who has not opened it yet. */
    waitsForYou: z.boolean(),
  })
  .strict();
export type CommentRow = z.infer<typeof commentRow>;

export const commentCreateBody = z
  .object({
    about: recordKey,
    body: trimmedText(COMMENT_MAX).min(1),
    /** The people it names, who find it in their work until they open it. */
    names: z.array(uuid).max(MENTIONS_MAX).default([]),
  })
  .strict();
export type CommentCreateBody = z.infer<typeof commentCreateBody>;

/** The comments on one record, the newest first. */
export const commentListQuery = pageQuery.extend({ entity: recordKind, entityId: uuid });

export const commentPage = z
  .object({ items: z.array(commentRow), nextCursor: z.string().nullable() })
  .strict();
export type CommentPage = z.infer<typeof commentPage>;

/** The caller has the record open: the comments on it that name them stop waiting. */
export const commentsOpenedBody = z.object({ about: recordKey }).strict();
export type CommentsOpenedBody = z.infer<typeof commentsOpenedBody>;
export const commentsOpened = z.object({ opened: z.number().int().min(0) }).strict();
export type CommentsOpened = z.infer<typeof commentsOpened>;
