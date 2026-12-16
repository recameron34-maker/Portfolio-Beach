import { z } from 'zod';
import * as s from './schemas.js';

/*
 * The disclosure library (docs/04 M14 and M19, docs/18 section 20, decision 0031 D7 and D25):
 * every sentence a report prints by code, as versions. A version is written as a Draft by
 * investor relations, approved by an approver who did not write it and retired by an approver
 * with an end date; its words never change. The reference wording was seeded by the migration,
 * of origin reference with no author. Every signed-in role reads the Approved and Retired
 * versions; a Draft is read by investor relations and approvers alone.
 */

export const DISCLOSURE_STATES = ['Draft', 'Approved', 'Retired'] as const;
export const disclosureState = z.enum(DISCLOSURE_STATES);
export type DisclosureState = z.infer<typeof disclosureState>;

export const DISCLOSURE_ORIGINS = ['reference', 'written'] as const;
export const disclosureOrigin = z.enum(DISCLOSURE_ORIGINS);
export type DisclosureOrigin = z.infer<typeof disclosureOrigin>;

/** What a version may be cited for, as the database checks it (migration 0034). */
export const DISCLOSURE_REPORTS = ['package', 'weekly'] as const;
export const DISCLOSURE_BASES = ['gross', 'net'] as const;
export const DISCLOSURE_FORMATS = ['xlsx', 'docx', 'pptx', 'pdf'] as const;

/** A list of at least one of the values, none twice. */
const listOf = <const T extends readonly [string, ...string[]]>(values: T) =>
  z
    .array(z.enum(values))
    .min(1)
    .refine((list) => new Set(list).size === list.length, 'A value is listed twice');

/** The reports, bases and formats a version may be cited for (decision 0031, "As built: Group E"). */
export const disclosureScope = z
  .object({
    reports: listOf(DISCLOSURE_REPORTS),
    bases: listOf(DISCLOSURE_BASES),
    formats: listOf(DISCLOSURE_FORMATS),
  })
  .strict();
export type DisclosureScope = z.infer<typeof disclosureScope>;

/** A code of the library: lower-case words joined by underscores, as a template names a note. */
export const disclosureCode = z
  .string()
  .max(64)
  .regex(/^[a-z][a-z0-9_]*$/);

/** One version of a code, as every reader of it sees it. */
export const disclosureVersion = z
  .object({
    id: s.uuid,
    code: disclosureCode,
    version: z.number().int().min(1),
    text: z.string(),
    /** In effect from this day to its end, both days included. */
    effectiveFrom: s.isoDate,
    /** The last day it is in effect, set by a retirement; null while it has no end. */
    effectiveTo: s.isoDate.nullable(),
    appliesTo: disclosureScope,
    state: disclosureState,
    origin: disclosureOrigin,
    /** Null for the reference wording, which the migration seeded. */
    writtenBy: s.person.nullable(),
    /** Null for a Draft and for the reference wording. */
    approvedBy: s.person.nullable(),
    approvedAt: z.string().nullable(),
    rowVersion: z.number().int(),
  })
  .strict();
export type DisclosureVersion = z.infer<typeof disclosureVersion>;

/** The library: each code, in the order of its name, with the versions the reader reads, newest first. */
export const disclosureLibrary = z
  .object({
    codes: z.array(
      z.object({ code: disclosureCode, versions: z.array(disclosureVersion) }).strict(),
    ),
  })
  .strict();
export type DisclosureLibrary = z.infer<typeof disclosureLibrary>;

/** An em dash or an en dash, which no report prints (CLAUDE.md rule 15, docs/07). */
const LONG_DASH = /[\u2013\u2014]/;
const LONG_DASH_MESSAGE =
  'Write the wording without a long dash: use a comma, colon, period or parentheses.';

/**
 * A new version of a code the library holds: its words, its first day and, when they change,
 * the reports, bases and formats it may be cited for (else those of the code's latest version).
 * The server gives it the next version number of its code and the writer as its author.
 */
export const disclosureDraftBody = z
  .object({
    code: disclosureCode,
    text: s
      .trimmedText(1000)
      .min(3)
      .refine((text) => !LONG_DASH.test(text), LONG_DASH_MESSAGE),
    effectiveFrom: s.isoDate,
    appliesTo: disclosureScope.optional(),
  })
  .strict();
export type DisclosureDraftBody = z.infer<typeof disclosureDraftBody>;

/** approve takes nothing; retire names the last day the version is in effect. */
export const disclosureCommandBody = z.discriminatedUnion('command', [
  z.object({ command: z.literal('approve') }).strict(),
  z.object({ command: z.literal('retire'), effectiveTo: s.isoDate }).strict(),
]);
export type DisclosureCommandBody = z.infer<typeof disclosureCommandBody>;

/** A code as a page names it: "stale_valuation" is "Stale valuation". */
export function disclosureCodeWords(code: string): string {
  const words = code.replace(/_/g, ' ');
  return words.charAt(0).toUpperCase() + words.slice(1);
}

/** Names in braces joined as a sentence lists them: "{a}", "{a} and {b}", "{a}, {b} and {c}". */
const fieldList = (fields: readonly string[]): string => {
  const names = fields.map((field) => `{${field}}`);
  return names.length <= 1
    ? (names[0] ?? '')
    : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1] ?? ''}`;
};

/**
 * The refusals of a write (422), worded once for the API, the static preview (S28) and the form
 * that writes a version, which checks its fields before it sends. A code is named as the page
 * names it, and a name in braces that a report fills in is called a field.
 */
export const DISCLOSURE_REFUSALS = {
  unknownCode: (code: string): string =>
    `The library holds no code ${code}: a version is written for a code the library holds.`,
  /** `fields`: the fields the code's latest version holds, each once (disclosureFieldsToKeep in @pb/workflows). */
  placeholders: (code: string, fields: readonly string[]): string => {
    const name = disclosureCodeWords(code);
    if (fields.length === 0)
      return `The wording of ${name} has no field for a report to fill in, as its earlier versions have none. Write it without a name in braces.`;
    return fields.length === 1
      ? `The wording of ${name} must hold the field ${fieldList(fields)} exactly once and no other field, as its earlier versions do. A report fills the field in.`
      : `The wording of ${name} must hold the fields ${fieldList(fields)} exactly once each and no other field, as its earlier versions do. A report fills the fields in.`;
  },
  bannedPhrase: (phrase: string): string =>
    `Write the wording without "${phrase}": the house style does not allow it.`,
  raced:
    'Another version of this code was written or moved at the same time: read the library again.',
  notFound: 'Disclosure version not found',
} as const;
