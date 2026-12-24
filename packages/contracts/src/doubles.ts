import { z } from 'zod';
import { recordPair } from './schemas.js';
import { takeBackGroup, takeBackState } from './take-back.js';

/*
 * Two records that are one (decision 0041 D39, docs/18 section 28). Two sponsors, funds, companies,
 * clients or people that are likely one are shown side by side with everything that would move. A
 * second person decides, as when a file is taken back. Nothing is deleted: the record that closes
 * points to the one that stays, its name is another name of it, and the two can be parted again as
 * long as nothing new was added. That two likely ones are two is kept too.
 */

const uuid = z.uuid();

/** The kinds of records of which two may be one. A vehicle is ours, and never is. */
export const doubleKind = recordPair.shape.kind;
export type DoubleKind = z.infer<typeof doubleKind>;

export const doubleRecord = z.object({
  id: uuid,
  name: z.string(),
  /** The sponsor of a fund or of a person. */
  sponsor: z.string().nullable(),
});
export type DoubleRecord = z.infer<typeof doubleRecord>;

export const doubleSide = doubleRecord.extend({
  otherNames: z.array(z.string()),
  /** What names it, counted, the first of each sort by name. */
  holds: z.array(takeBackGroup),
  /** Whether something the reader has no access to names it as well. */
  holdsUnseen: z.boolean(),
});
export type DoubleSide = z.infer<typeof doubleSide>;

/** One field of the two records as their form names it, with what each says, as the form holds it. */
export const doubleField = z.object({
  field: z.string(),
  stays: z.string().nullable(),
  leaves: z.string().nullable(),
  /** Whether the one that stays takes what the other says; of a pair that was joined, whether it goes back. */
  takes: z.boolean(),
  /** What it goes back to; null for nothing. */
  before: z.string().nullable(),
  /** What the choice goes by, for a field on which the two differ: several fields may be one choice. */
  choice: z.string().nullable(),
});
export type DoubleField = z.infer<typeof doubleField>;

export const doubleWhat = z.enum(['join', 'part']);
export type DoubleWhat = z.infer<typeof doubleWhat>;

export const doubleRequest = z.object({
  id: uuid,
  /** Asked to join the two, or to undo that. */
  what: doubleWhat,
  state: takeBackState,
  reason: z.string(),
  /** Which of the two would stay. */
  stays: uuid,
  takes: z.array(z.string()),
  /** They are two: said by whoever let the request go, or refused it. */
  apart: z.boolean(),
  askedBy: z.string().nullable(),
  /** Whether the reader asked for it: then somebody else decides. */
  isOwn: z.boolean(),
  askedAt: z.string(),
  decidedBy: z.string().nullable(),
  decidedAt: z.string().nullable(),
  decisionReason: z.string().nullable(),
});
export type DoubleRequest = z.infer<typeof doubleRequest>;

export const doublePair = z.object({
  kind: doubleKind,
  /** The one that stays and the one that closes, or is closed. */
  stays: doubleSide,
  leaves: doubleSide,
  /** Whether they were joined: then what is shown is what undoing it would do. */
  isJoined: z.boolean(),
  fields: z.array(doubleField),
  /** What both have: the one of the record that closes leaves the book with it. */
  doubled: z.array(takeBackGroup),
  /** The names that become other names of the one that stays; undone, the ones that leave it. */
  names: z.array(z.string()),
  /** What is good to know before it is asked for, one sentence each. */
  notes: z.array(z.string()),
  /** Why it cannot be done, one sentence each. */
  stops: z.array(z.string()),
  /** One short sum of what is shown: a command names it, and is refused once it is another one. */
  digest: z.string(),
  /** The request that waits for a decision; what it would do has changed since when `changed`. */
  open: doubleRequest.extend({ changed: z.boolean() }).nullable(),
  /** The ones that were decided, the newest first. */
  earlier: z.array(doubleRequest),
});
export type DoublePair = z.infer<typeof doublePair>;

export const DOUBLE_REASON = 500;
export const doubleCommandBody = z
  .object({
    /** ask: to join the two, or to part them when they are joined. apart: they are two. */
    command: z.enum(['ask', 'approve', 'refuse', 'withdraw', 'apart']),
    reason: z.string().trim().min(1).max(DOUBLE_REASON).optional(),
    /** The choices for which the one that stays takes what the other says (doubleField.choice). */
    takes: z.array(z.string().min(1).max(40)).max(20).optional(),
    digest: z.string().min(1).max(100).optional(),
  })
  .strict();
export type DoubleCommandBody = z.infer<typeof doubleCommandBody>;

/** Two records in a list, the one that stays first. */
export const doubleItem = z.object({
  kind: doubleKind,
  stays: doubleRecord,
  leaves: doubleRecord,
});
export type DoubleItem = z.infer<typeof doubleItem>;

/** How many likely pairs and how many earlier joins one answer holds. */
export const DOUBLES_SHOWN = 200;
export const doubles = z.object({
  /** Likely one record, by their names; none that was said to be two. */
  likely: z.array(doubleItem).max(DOUBLES_SHOWN),
  /** How many there are in all. */
  likelyInAll: z.number().int().min(0),
  /** What was asked and waits for a decision, the oldest first. */
  waiting: z.array(
    doubleItem.extend({
      what: doubleWhat,
      reason: z.string(),
      askedBy: z.string().nullable(),
      isOwn: z.boolean(),
      askedAt: z.string(),
    }),
  ),
  /** Joined and not undone, the newest first. */
  joined: z
    .array(doubleItem.extend({ at: z.string(), by: z.string().nullable() }))
    .max(DOUBLES_SHOWN),
  /** How many of those there are in all. */
  joinedInAll: z.number().int().min(0),
});
export type Doubles = z.infer<typeof doubles>;
