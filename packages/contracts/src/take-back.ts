import { z } from 'zod';
import { bookKind } from './book.js';
import { recordPair } from './schemas.js';

/*
 * Taking back what a file or a form wrote (decision 0041 D39, docs/18 section 28). A person is
 * shown everything it would do before they ask for it: what leaves the book, what goes back to what
 * it said before, and what stays because later work rests on it. A second person decides. Nothing
 * is deleted: the file, its rows and what was decided stay on its page.
 */

const uuid = z.uuid();
const count = z.number().int().min(1);

/** How many titles a list names; the rest are counted. */
export const TAKE_BACK_NAMED = 6;

/** Records of one sort, counted, the first of them by name. */
export const takeBackGroup = z.object({
  /** In the number it is counted by: "investment", "cash flows". */
  called: z.string(),
  count,
  titles: z.array(z.string()).max(TAKE_BACK_NAMED),
});
export type TakeBackGroup = z.infer<typeof takeBackGroup>;

/** A record on file that goes back to what it said before. With no change named it counts again. */
export const takeBackReturn = z.object({
  title: z.string(),
  changes: z.array(
    z.object({ label: z.string(), now: z.string().nullable(), before: z.string().nullable() }),
  ),
});
export type TakeBackReturn = z.infer<typeof takeBackReturn>;

/**
 * What a record of the file stays for. join: it was joined with another record since, or belongs to
 * one that was. file, form: another one says something of it, or changed it since. report: a client
 * package or a weekly report was made with it. work: something done in the portal since. unseen:
 * something the reader has no access to, of which nothing is said. later: the file changed it and
 * something gave it another value since, which stays and asks for nothing.
 */
export const takeBackCause = z.enum(['join', 'file', 'form', 'report', 'work', 'unseen', 'later']);
export type TakeBackCause = z.infer<typeof takeBackCause>;

export const takeBackStay = z.object({
  because: takeBackCause,
  /** One sentence that says what rests on them. */
  words: z.string(),
  /** The file or the form, to open it. */
  fileId: uuid.nullable(),
  /** The two that were joined, to undo it. */
  pair: recordPair.optional(),
  rows: z.array(takeBackGroup).min(1),
});
export type TakeBackStay = z.infer<typeof takeBackStay>;

/** Whether something rests on what the file wrote: then it goes in part, or not at all. */
export const restsOnIt = (stays: readonly Pick<TakeBackStay, 'because'>[]): boolean =>
  stays.some(({ because }) => because !== 'later');

export const takeBackState = z.enum(['Asked', 'Approved', 'Done', 'Refused', 'Withdrawn']);
export type TakeBackState = z.infer<typeof takeBackState>;

/** What came of a request that was carried out, in numbers. No name is kept with it. */
export const takeBackResult = z.object({
  left: z.array(z.object({ called: z.string(), count })),
  wentBack: z.number().int().min(0),
  stayed: z.array(z.object({ called: z.string(), count })),
});
export type TakeBackResult = z.infer<typeof takeBackResult>;

export const takeBackRequest = z.object({
  id: uuid,
  state: takeBackState,
  reason: z.string(),
  /** What later work rests on stays. */
  restOnly: z.boolean(),
  askedBy: z.string().nullable(),
  /** Whether the reader asked for it: then somebody else decides. */
  isOwn: z.boolean(),
  askedAt: z.string(),
  decidedBy: z.string().nullable(),
  decidedAt: z.string().nullable(),
  decisionReason: z.string().nullable(),
  result: takeBackResult.nullable(),
});
export type TakeBackRequest = z.infer<typeof takeBackRequest>;

export const takeBack = z.object({
  fileId: uuid,
  fileName: z.string(),
  source: z.enum(['book', 'entry']),
  /** The records that leave the book. */
  leaves: z.array(takeBackGroup),
  /** The records on file that go back, the first of them; how many there are in all. */
  goesBack: z.array(takeBackReturn),
  goingBack: z.number().int().min(0),
  stays: z.array(takeBackStay),
  /** One short sum of what is shown: a command names it, and is refused once it is another one. */
  digest: z.string(),
  /** Why there is nothing to ask for, in one sentence. Null when it can be asked for. */
  stops: z.string().nullable(),
  /**
   * The request that waits for a decision; what it would do has changed since when `changed`. Of a
   * file with rows that are not shown to the reader only their own requests are given: what was
   * written about it may be about those rows.
   */
  open: takeBackRequest.extend({ changed: z.boolean() }).nullable(),
  /** The ones that were decided, the newest first. */
  earlier: z.array(takeBackRequest),
});
export type TakeBack = z.infer<typeof takeBack>;

export const TAKE_BACK_REASON = 500;
export const takeBackCommandBody = z
  .object({
    command: z.enum(['ask', 'approve', 'refuse', 'withdraw']),
    /** Asked with one, and refused with one. */
    reason: z.string().trim().min(1).max(TAKE_BACK_REASON).optional(),
    /** Take back only what nothing rests on. */
    restOnly: z.boolean().optional(),
    /** What was shown to the person who asks or approves (takeBack.digest). */
    digest: z.string().min(1).max(100).optional(),
  })
  .strict();
export type TakeBackCommandBody = z.infer<typeof takeBackCommandBody>;

/**
 * What was asked to be taken back and waits for a decision, the oldest first: for a reader who may
 * see all of the file, or who asked for it.
 */
export const takeBackWaiting = z.object({
  fileId: uuid,
  source: z.enum(['book', 'entry']),
  fileName: z.string(),
  reason: z.string(),
  askedBy: z.string().nullable(),
  isOwn: z.boolean(),
  askedAt: z.string(),
});
export type TakeBackWaiting = z.infer<typeof takeBackWaiting>;
export const takeBacksWaiting = z.object({ items: z.array(takeBackWaiting) });
export type TakeBacksWaiting = z.infer<typeof takeBacksWaiting>;

/** The files and forms a record on file came from or was changed by, the newest first. */
export const bookOrigin = z.object({
  fileId: uuid,
  source: z.enum(['book', 'entry']),
  fileName: z.string(),
  at: z.string(),
  by: z.string().nullable(),
  /** Whether it added the record; else it changed it. */
  added: z.boolean(),
  /** How many records and changes the file brought in all: a form brings what is on it. */
  rows: count,
});
export type BookOrigin = z.infer<typeof bookOrigin>;
export const bookOrigins = z.object({
  kind: bookKind,
  recordId: uuid,
  items: z.array(bookOrigin),
});
export type BookOrigins = z.infer<typeof bookOrigins>;
