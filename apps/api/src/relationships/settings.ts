import type { QuoteLimits } from '@pb/ai';
import { configInteger, configStringList } from '../common/definitions.js';

/*
 * What mail capture reads of config/definitions.json (docs/04 M6, SEC-13.1; rule 9): how far
 * back a run reads, the two lists that keep a message out before any model sees it, and how much
 * of a message a summary may repeat before it is refused. Nothing has a default in code: a missing or unusable key is a 500 'configuration' problem naming the
 * key, and the composition calls this reader at startup.
 */
export interface CaptureSettings {
  lookbackDays: number;
  /** Lowercased: the part of a sender's address before the @ starts with one of these. */
  automatedSenderPrefixes: string[];
  /** Lowercased: a subject or a body that carries one of these is privileged, personal or HR. */
  excludedMarkers: string[];
  /** A summary that repeats this much of its message is refused (rule 4). */
  quote: QuoteLimits;
}

export function captureSettingsOf(definitions: unknown): CaptureSettings {
  const block = (definitions as { relationships?: Record<string, unknown> } | null | undefined)
    ?.relationships;
  const lower = (key: string): string[] =>
    configStringList(block?.[key], `relationships.${key}`).map((item) => item.toLowerCase());
  return {
    lookbackDays: configInteger(block?.captureLookbackDays, 'relationships.captureLookbackDays'),
    automatedSenderPrefixes: lower('automatedSenderPrefixes'),
    excludedMarkers: lower('excludedMarkers'),
    quote: {
      sentenceChars: configInteger(block?.quotedSentenceChars, 'relationships.quotedSentenceChars'),
      runWords: configInteger(block?.quotedRunWords, 'relationships.quotedRunWords'),
    },
  };
}
