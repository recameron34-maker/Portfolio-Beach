import { sql } from 'drizzle-orm';
import type { SQL } from 'drizzle-orm';
import type { AnyPgColumn } from 'drizzle-orm/pg-core';
import type { Clock } from '@pb/adapters';
import { dateWords } from '@pb/calc';

/* Calendar dates in sentences (docs/06 section 3), on ISO strings: no JS Date (docs/17 section 4). */

/** The time zone the days of the portal are counted in (decision 0041, D47). */
export const zoneOf = (clock: Clock): string => clock.zone;

/** The day a time on record fell on in a zone, as YYYY-MM-DD; of one read already, @pb/calc's dayIn. */
export const dayOnRecord = (at: AnyPgColumn | SQL, zone: string): SQL<string> =>
  sql<string>`to_char(${at} at time zone ${zone}, 'YYYY-MM-DD')`;

/**
 * An ISO date for sentences: "2025-03-31" -> "Mar 31, 2025" (report commentary, notice notes).
 * The words are @pb/calc's, the ones a report file prints, so a date reads the same in both.
 */
export function fmtDate(iso: string): string {
  return dateWords(iso);
}
