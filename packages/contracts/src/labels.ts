import { z } from 'zod';
import { paperPage } from './against-record.js';
import { person, trimmedText, uuid } from './schemas.js';

/*
 * What the papers of a manager call a figure (decision 0041 D41, docs/18 section 29). The reader
 * finds a figure by its label, and some managers have words of their own for a line every statement
 * has. Whoever pointed at such a figure can have its label remembered: it is tried on the papers of
 * that manager that are on record, waits for an approver, and is in use until it is switched off.
 * It is a rule of reading and never a figure: what is read by it is approved by a person like
 * everything else.
 */

/** The kinds of paper a figure is read from by its label. */
export const paperKind = z.enum([
  'capital_account',
  'capital_call',
  'distribution',
  'company_report',
  'fund_report',
]);
export type PaperKind = z.infer<typeof paperKind>;

export const LABEL_STATES = ['proposed', 'in_use', 'off'] as const;
export const labelState = z.enum(LABEL_STATES);
export type LabelState = z.infer<typeof labelState>;

const count = z.number().int().nonnegative();

/** A field of the book, by its key and as its form calls it. */
const namedField = z.strictObject({ key: z.string(), label: z.string() });

/**
 * What came of trying a label on the papers of its manager that are on record, newest first. Each
 * was read without it and with it, and held against the figures that were approved. A label that
 * would have read one of those otherwise is refused, so none that is kept says so.
 */
export const labelTrial = z.strictObject({
  at: z.string(),
  /** The papers it was tried on, the one it was seen on among them. */
  tried: count,
  /** Of those, the ones its words do not stand on, which read as before. */
  silent: count,
  /** Those it reads by itself where a person had to give a figure by hand. */
  right: count,
  /** Those it leaves as they were. */
  same: count,
  /** Those it would give a figure on that is not on record: to be looked at before it is used. */
  more: z.array(paperPage.extend({ field: namedField })),
  /** How many more there are of papers the reader may not open. */
  moreHidden: count,
  /** Papers that are not kept, or could not be read again, and older ones it was not tried on. */
  unread: count,
  beyond: count,
});
export type LabelTrial = z.infer<typeof labelTrial>;

export const rememberedLabel = z.strictObject({
  id: uuid,
  manager: person,
  /** The kind of paper it is printed on, and the words for it. */
  paperKind,
  paper: z.string(),
  /** As the page prints it. */
  label: z.string(),
  /** The words every other paper has for this line, by which it is read. */
  readsAs: z.string(),
  /** What it fills. */
  field: namedField,
  /** Where it was pointed at; null for a paper that is gone or that the reader may not open. */
  seenOn: paperPage.nullable(),
  state: labelState,
  trial: labelTrial,
  proposedBy: person,
  proposedAt: z.string(),
  decidedBy: person.nullable(),
  decidedAt: z.string().nullable(),
  decisionReason: z.string().nullable(),
  rowVersion: z.number().int(),
});
export type RememberedLabel = z.infer<typeof rememberedLabel>;

/** The papers of one kind that a manager sent and figures were taken from, with how much of it a person had to give. */
export const papersOfManager = z.strictObject({
  manager: person,
  paperKind,
  paper: z.string(),
  papers: count,
  /** The figures and words that are on record from them. */
  figures: count,
  /** Those a person pointed at, typed from the page or put in another field than the reader did. */
  byHand: count,
  /** Which they were, the most frequent first. */
  fields: z.array(namedField.extend({ times: count })),
});
export type PapersOfManager = z.infer<typeof papersOfManager>;

export const papersByManager = z.strictObject({
  /** Those that needed most by hand first. */
  papers: z.array(papersOfManager),
  /** Those that wait first, then those in use, then those that are off. */
  labels: z.array(rememberedLabel),
});
export type PapersByManager = z.infer<typeof papersByManager>;

/** A figure of an approved row that a person gave by hand: its value and its page stand with the row. */
export const givenByHand = z.strictObject({
  rowId: uuid,
  field: namedField,
  /** Whose papers it would be read on; null where the record does not say whose paper it is. */
  manager: person.nullable(),
  /** The label that was proposed for it from this paper, or that waits from another one of the manager. */
  remembered: rememberedLabel.nullable(),
});
export type GivenByHand = z.infer<typeof givenByHand>;

/** What was given by hand of one file, once its rows are on record. */
export const labelsOfFile = z.strictObject({
  items: z.array(givenByHand),
  /** Whether the paper is kept, so that it can be read again. Of one that is not, nothing is remembered. */
  kept: z.boolean(),
});
export type LabelsOfFile = z.infer<typeof labelsOfFile>;

/** "Read it here next time": the row and the field of the figure whose label is to be remembered. */
export const labelProposalBody = z.strictObject({
  rowId: uuid,
  field: z.string().min(1).max(60),
});
export type LabelProposalBody = z.infer<typeof labelProposalBody>;

export const LABEL_COMMANDS = ['approve', 'turn_down', 'switch_off', 'switch_on'] as const;
export type LabelCommand = (typeof LABEL_COMMANDS)[number];
export const labelCommandBody = z.strictObject({
  command: z.enum(LABEL_COMMANDS),
  reason: trimmedText(500).min(1).optional(),
});
export type LabelCommandBody = z.infer<typeof labelCommandBody>;
