import { sql } from 'drizzle-orm';
import type { AnyColumn, SQL } from 'drizzle-orm';
import { PLAIN_LETTERS, WORD_ENDS, foldAccents, searchWords } from '@pb/workflows';

/** The accents over and under a letter, once each is a sign of its own. */
const ACCENTS = '[\\u0300-\\u036f]+';
const LETTERS = Object.entries(PLAIN_LETTERS);
const ONE_FOR_ONE = LETTERS.filter(([, plain]) => plain.length === 1);
const ONE_FOR_MORE = LETTERS.filter(([, plain]) => plain.length > 1);

const FROM = String.fromCharCode(...WORD_ENDS) + ONE_FOR_ONE.map(([letter]) => letter).join('');
const TO = ' '.repeat(WORD_ENDS.length) + ONE_FOR_ONE.map(([, plain]) => plain).join('');

/** A text in lower case without its accents: foldAccents of @pb/workflows, but for what `cut` does. */
const folded = (text: SQL): SQL =>
  ONE_FOR_MORE.reduce(
    (from, [letter, plain]) => sql`replace(${from}, ${letter}, ${plain})`,
    sql`regexp_replace(lower(normalize(${text}, NFD)), ${ACCENTS}, '', 'g')`,
  );

/**
 * Such a text with every word after a space, cut where namesHold of @pb/workflows cuts it, and with
 * the letters that become another one. Sign for sign, so a place in the one is that in the other.
 */
const cut = (text: SQL): SQL => sql`' ' || translate(${text}, ${FROM}, ${TO})`;

/** The words of a search that a name can hold: one that is nothing but an accent is none. */
export const wordsIn = (search: string): string[] =>
  searchWords(search).filter((word) => foldAccents(word) !== '');

/** Where a word of the search first begins a word of the text, counted from 1, or 0 when it begins none. */
const placeIn = (text: SQL, word: string): SQL =>
  sql`position(${cut(folded(sql`${word}::text`))} in ${cut(folded(text))})`;

/**
 * Rows of which one name or another holds every word of the search, each found by how it begins:
 * namesHold of @pb/workflows, asked of the database. A search with no word in it finds nothing.
 * Each word is asked for by its place and not as a pattern: of a pattern the database expects
 * hardly a row, and reads every other table again for each of the many it finds.
 */
export function namesHold(names: readonly (AnyColumn | SQL)[], search: string): SQL {
  const words = wordsIn(search);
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
 * What a text holds up to the first word of the search that none of the names has, or null when
 * the text holds none of them so. It is told as the search reads the text, without its accents.
 */
export function textUpTo(
  text: AnyColumn | SQL,
  names: readonly (AnyColumn | SQL)[],
  search: string,
): SQL {
  const all = sql`coalesce(${text}, '')`;
  const places = wordsIn(search).map(
    (word) =>
      sql`case when ${namesHold(names, word)} then null else nullif(${placeIn(all, word)}, 0) end`,
  );
  return places.length === 0
    ? sql`null::text`
    : sql`left(${folded(all)}, least(${sql.join(places, sql`, `)}))`;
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
