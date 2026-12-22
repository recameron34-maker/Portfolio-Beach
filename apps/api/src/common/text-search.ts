import { sql } from 'drizzle-orm';
import type { AnyColumn, SQL } from 'drizzle-orm';

/**
 * Rows whose text holds every word of the search, each found by how it begins, so a word half
 * typed already finds its row. A search with no word in it finds nothing. The words are cut as the
 * column's own were (the simple configuration) and quoted, so no sign a person types is read as
 * an operator.
 */
export const holdsWords = (column: AnyColumn, search: string): SQL =>
  sql`${column} @@ (
    select string_agg('''' || replace(replace(word, '\\', '\\\\'), '''', '''''') || ''':*', ' & ')::tsquery
      from unnest(tsvector_to_array(to_tsvector('simple', ${search}))) as word
  )`;
