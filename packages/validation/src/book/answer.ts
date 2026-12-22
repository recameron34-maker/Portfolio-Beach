import type { BookKind } from '@pb/contracts';
import { bookField } from './kinds.js';
import type { BookCell, BookLists } from './reading.js';
import { PLAIN_STYLE, readCell } from './values.js';

export type TypedAnswer = { value: string } | { value: null; why: string };

/**
 * A value a person types for a field, read as a cell of a file is, or null when nothing is typed
 * or the kind has no such field. A day and a month that could be either way round are not used.
 */
export function typedAnswer(
  kind: BookKind,
  key: string,
  text: string,
  from: { lists: BookLists; bookCurrency: string },
): TypedAnswer | null {
  const field = bookField(kind, key);
  if (field === undefined || text.trim() === '') return null;
  const cell: BookCell = { text, kind: 'text', percent: false };
  const { value, problem } = readCell(field, cell, PLAIN_STYLE, { ...from, terms: new Map() });
  if (value !== null) return { value };
  const why = problem?.message ?? 'It could mean two things. Write a date as 30 Sep 2026.';
  return { value: null, why };
}
