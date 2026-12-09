import { describe, expect, it } from 'vitest';
import { AiError } from '../errors.js';
import { buildInput } from '../input.js';
import { PROMPTS, renderSystemPrompt } from '../registry.js';
import {
  SKIP_SUMMARY,
  SUMMARY_MAX_CHARS,
  fixtureSummarizer,
  interactionSummarySchema,
  messagePage,
  normalizeSubject,
  summaryProblem,
} from './summarizer.js';

const EM_DASH = String.fromCharCode(0x2014);
const EN_DASH = String.fromCharCode(0x2013);
const KEY = 'a'.repeat(64);
const inputFor = (key: string): string =>
  buildInput({
    metadata: { message_key: key },
    pages: [messagePage('Annual meeting', 'Hello, the date is set.')],
  });

describe('the interaction summary prompt (docs/07 section 5)', () => {
  it('carries the discretion rules and asks for SKIP when a message is personal', () => {
    const text = renderSystemPrompt('interaction_summary');
    expect(PROMPTS.interaction_summary.placeholders).toEqual([]);
    expect(text).toContain('one or two sentences');
    expect(text).toContain('personal matters, compensation and health details');
    expect(text).toContain(`the literal text ${SKIP_SUMMARY}`);
    expect(text).toContain('No tools are available');
    expect(text).not.toContain('file_name');
  });

  it('accepts a summary of at most the stored length and nothing else', () => {
    expect(interactionSummarySchema.parse({ summary: 'A call was agreed.' })).toEqual({
      summary: 'A call was agreed.',
    });
    expect(() =>
      interactionSummarySchema.parse({ summary: 'x'.repeat(SUMMARY_MAX_CHARS + 1) }),
    ).toThrow();
    expect(() => interactionSummarySchema.parse({ summary: '' })).toThrow();
    expect(() => interactionSummarySchema.parse({ summary: 'ok', body: 'raw' })).toThrow();
  });
});

describe('the prototype summarizer', () => {
  const summarize = fixtureSummarizer(new Map([[KEY, 'The sponsor set the meeting date.']]));

  it('answers the recorded summary of the message key and never reads the message', () => {
    expect(summarize(inputFor(KEY))).toEqual({ summary: 'The sponsor set the meeting date.' });
  });

  it('refuses a message it has no recorded summary for', () => {
    expect(() => summarize(inputFor('b'.repeat(64)))).toThrow(AiError);
  });
});

describe('what a stored summary may not carry', () => {
  it('passes plain business text', () => {
    expect(summaryProblem('The sponsor confirmed the annual meeting for June.')).toBeNull();
  });

  it('refuses an address, a phone number, a dash of either length and an empty text', () => {
    expect(summaryProblem('Write to ines.varga@harborlight.example about it.')).toBe('identifier');
    expect(summaryProblem('Call +44 20 7946 0958 before Friday.')).toBe('identifier');
    expect(summaryProblem(`The fund ${EM_DASH} the fourth ${EM_DASH} is closing.`)).toBe('dash');
    expect(summaryProblem(`Pages 4${EN_DASH}6 cover the terms.`)).toBe('dash');
    expect(summaryProblem('   ')).toBe('empty');
  });
});

describe('the normalized subject', () => {
  it('drops reply and forward prefixes, case and spacing, so a thread hashes alike', () => {
    expect(normalizeSubject('RE: Fw:  Annual Meeting  date ')).toBe('annual meeting date');
    expect(normalizeSubject('annual meeting date')).toBe('annual meeting date');
    expect(normalizeSubject('Re: ')).toBe('');
  });
});
