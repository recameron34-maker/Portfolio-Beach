import { dateWords } from '@pb/calc';

/* Calendar dates in sentences (docs/06 section 3), on ISO strings: no JS Date (docs/17 section 4). */

/**
 * An ISO date for sentences: "2025-03-31" -> "Mar 31, 2025" (report commentary, notice notes).
 * The words are @pb/calc's, the ones a report file prints, so a date reads the same in both.
 */
export function fmtDate(iso: string): string {
  return dateWords(iso);
}
