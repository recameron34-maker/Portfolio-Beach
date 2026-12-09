import { z } from 'zod';
import { AiError } from '../errors.js';
import { parseMetadata } from '../input.js';
import { REDACTION_KINDS, redact } from '../redact.js';

/*
 * The interaction summary (docs/04 M6, docs/07 section 5): the output the prompt
 * `interaction_summary` answers, what a summary may not carry once it is to be stored, and the
 * prototype model behind the mock client. The prototype answers the recorded summary of the
 * message named by `message_key` in the metadata block and never reads the message, so no
 * instruction inside a message can move it; a real model replaces it behind the same prompt id.
 */

/** What the model answers for a message that is mainly personal or sensitive: nothing is stored. */
export const SKIP_SUMMARY = 'SKIP';

/** The length `rel.interaction.ai_summary` holds (docs/03). */
export const SUMMARY_MAX_CHARS = 1000;

export const interactionSummarySchema = z.strictObject({
  summary: z.string().min(1).max(SUMMARY_MAX_CHARS),
});
export type InteractionSummary = z.infer<typeof interactionSummarySchema>;

/** The one page of a message's model input: the subject line, then the text, both already redacted. */
export function messagePage(subject: string, body: string): string {
  return `Subject: ${subject}\n\n${body}`;
}

const REPLY_PREFIX = /^(?:(?:re|fw|fwd)\s*:\s*)+/i;

/**
 * A subject as it is hashed (`rel.interaction.subject_hash`): reply and forward prefixes dropped,
 * lowercased, spacing collapsed. The caller hashes the result; the subject itself is never kept.
 */
export function normalizeSubject(subject: string): string {
  return subject.trim().replace(REPLY_PREFIX, '').replace(/\s+/g, ' ').trim().toLowerCase();
}

/** The en dash and the em dash (rule 15), by code so this file holds neither. */
const DASHES = [String.fromCharCode(0x2013), String.fromCharCode(0x2014)];

export type SummaryProblem = 'empty' | 'dash' | 'identifier';

/**
 * Why a summary is not stored, or null when it may be (docs/07 section 5, rule 15, SEC-8.7): no
 * text, an em dash or an en dash, or anything the redaction filters would have removed from the
 * message (an address, a phone number, a bank detail).
 */
export function summaryProblem(summary: string): SummaryProblem | null {
  if (summary.trim() === '') return 'empty';
  if (DASHES.some((dash) => summary.includes(dash))) return 'dash';
  const { counts } = redact(summary);
  if (REDACTION_KINDS.some((kind) => counts[kind] > 0)) return 'identifier';
  return null;
}

export type SummarizeFn = (input: string) => InteractionSummary;

/**
 * A summarize function over a map of message key to recorded summary. The input's `message_key`
 * metadata line picks the summary; a missing line or an unknown key is an AiError 'no_fixture'
 * (docs/07 rule 1: never invent).
 */
export function fixtureSummarizer(summaries: ReadonlyMap<string, string>): SummarizeFn {
  return (input) => {
    const key = parseMetadata(input).message_key;
    const summary = key === undefined ? undefined : summaries.get(key);
    if (summary === undefined)
      throw new AiError(
        'no recorded summary for this message; the prototype model never invents one',
        'no_fixture',
      );
    return { summary };
  };
}
