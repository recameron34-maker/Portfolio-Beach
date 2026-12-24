import type { BookKind } from '@pb/contracts';
import { bookField } from './kinds.js';
import type { BookCell, BookLists } from './reading.js';
import type { Term } from './terms.js';
import { PLAIN_STYLE, readCell } from './values.js';

export type TypedAnswer =
  | { value: string }
  /** Not used, with the reason; `isUnlisted` where its list has no such value. */
  | { value: null; why: string; isUnlisted?: true };

/**
 * A value a person types for a field, read as a cell of a file is, or null when nothing is typed
 * or the kind has no such field. A day and a month that could be either way round are not used.
 */
export function typedAnswer(
  kind: BookKind,
  key: string,
  text: string,
  from: {
    lists: BookLists;
    bookCurrency: string;
    /** What a person said that values no list has are. */
    answers?: ReadonlyMap<string, Term | null>;
  },
): TypedAnswer | null {
  const field = bookField(kind, key);
  if (field === undefined || text.trim() === '') return null;
  const cell: BookCell = { text, kind: 'text', percent: false };
  const { lists, bookCurrency, answers } = from;
  const { value, problem, question, notes } = readCell(field, cell, PLAIN_STYLE, {
    ...{ lists, bookCurrency, terms: new Map() },
    ...(answers === undefined ? {} : { answers }),
  });
  if (value !== null) return { value };
  const said = notes?.[0]?.message ?? 'It says that there is none.';
  const isOpen = question !== undefined;
  const why =
    problem?.message ?? (isOpen ? 'It could mean two things. Write a date as 30 Sep 2026.' : said);
  return { value: null, why, ...(problem?.code === 'unknown_term' ? { isUnlisted: true } : {}) };
}
