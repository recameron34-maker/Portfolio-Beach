import { sql } from 'drizzle-orm';
import type { AnyColumn, SQL } from 'drizzle-orm';
import { WORD_ENDS, searchWords } from '@pb/workflows';

const SIGNS = String.fromCharCode(...WORD_ENDS);
const SPACES = ' '.repeat(SIGNS.length);

/** Names as one text in which every word stands after a space, cut where namesHold of @pb/workflows cuts them. */
const cutAtSigns = (names: SQL): SQL => sql`' ' || translate(lower(${names}), ${SIGNS}, ${SPACES})`;

/** Where a word of the search begins a word of the text, or 0; the word is never a pattern. */
const placeIn = (text: SQL, word: string): SQL =>
  sql`position(' ' || lower(${word}) in ${cutAtSigns(text)})`;

/**
 * Rows of which one name or another holds every word of the search, each found by how it begins:
 * namesHold of @pb/workflows, asked of the database. A search with no word in it finds nothing.
 */
export function namesHold(names: readonly (AnyColumn | SQL)[], search: string): SQL {
  const words = searchWords(search);
  if (words.length === 0) return sql`false`;
  const all = sql`concat_ws(' ', ${sql.join(
    names.map((name) => sql`${name}`),
    sql`, `,
  )})`;
  return sql`(${sql.join(
    words.map((word) => sql`${placeIn(all, word)} > 0`),
    sql` and `,
  )})`;
}

/**
 * The place in a text of the first word of the search that none of the names holds, or null when
 * the text holds none of them so.
 */
export function placeBeyondNames(
  text: AnyColumn,
  names: readonly AnyColumn[],
  search: string,
): SQL {
  const places = searchWords(search).map(
    (word) =>
      sql`case when ${namesHold(names, word)} then null else nullif(${placeIn(sql`coalesce(${text}, '')`, word)}, 0) end`,
  );
  return places.length === 0 ? sql`null::integer` : sql`least(${sql.join(places, sql`, `)})`;
}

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
