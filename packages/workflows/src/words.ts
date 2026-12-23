/*
 * How a name is found by what a person types, in every list and in the search box of the shell
 * (decision 0041, D31): each word typed has to begin a word of one of the names, whatever its
 * case and its accents. A word ends at every sign and space, so "inv 0012" finds "INV-0012" and
 * "o hara" finds "O'Hara". The database reads names by these same signs and letters
 * (apps/api/src/common/text-search.ts), so a list read by the API and the demo's own answer never
 * differ.
 */

/** Letters that carry their mark in themselves, so taking marks away leaves them as they are. */
export const PLAIN_LETTERS: Readonly<Record<string, string>> = {
  ß: 'ss',
  æ: 'ae',
  œ: 'oe',
  ø: 'o',
  đ: 'd',
  ð: 'd',
  ł: 'l',
  þ: 'th',
  ı: 'i',
  ﬁ: 'fi',
  ﬂ: 'fl',
};

/**
 * Lower case text without its accents: an accented letter becomes the plain one, because the same
 * name is written with them in one file and without them in the next.
 */
export function foldAccents(text: string): string {
  const lower = text.toLowerCase();
  // Nearly every name is plain already, and a large file asks this of every one of its rows.
  if (/^[\u0020-\u007e]*$/.test(lower)) return lower;
  return lower
    .normalize('NFD')
    .replace(/\p{M}+/gu, '')
    .replace(/[^\p{ASCII}]/gu, (letter) => PLAIN_LETTERS[letter] ?? letter);
}

/**
 * The signs of printed text, by their numbers alone: what builds the pages would write out a string
 * made of them, and no page of the portal may hold a long dash.
 */
const TYPOGRAPHIC = [
  0x00a0, 0x00ab, 0x00b7, 0x00bb, 0x2010, 0x2011, 0x2012, 0x2013, 0x2014, 0x2015, 0x2018, 0x2019,
  0x201c, 0x201d, 0x2022, 0x2026,
];

/** Every sign and space at which a word ends, each once, by its number. */
export const WORD_ENDS: readonly number[] = [
  ...Array.from(`\t\n\v\f\r !"#$%&'()*+,-./:;<=>?@[\\]^_\`{|}~`, (sign) => sign.charCodeAt(0)),
  ...TYPOGRAPHIC,
];

const ends = new Set(WORD_ENDS);
const isEnd = (sign: string): boolean => ends.has(sign.codePointAt(0) ?? 0);

const wordsOf = (text: string): string[] => {
  const cut = Array.from(text, (sign) => (isEnd(sign) ? ' ' : sign)).join('');
  return cut.split(' ').filter((word) => word !== '');
};

/** The words of what a person typed, each once; none when it holds nothing but signs. */
export const searchWords = (search: string): string[] => [...new Set(wordsOf(search))];

/** Whether every word of the search begins a word of one of the names. A search with no word finds nothing. */
export function namesHold(names: readonly (string | null | undefined)[], search: string): boolean {
  const sought = searchWords(foldAccents(search));
  const held = names.flatMap((name) => wordsOf(foldAccents(name ?? '')));
  return sought.length > 0 && sought.every((word) => held.some((own) => own.startsWith(word)));
}

/** A beginning shorter than this says nobody: "all" is no word about a company called Alliance. */
const TELLING_LETTERS = 4;
/** Every sentence has these words, so none of them says that a House of Cedar is meant. */
const LITTLE_WORDS: ReadonlySet<string> = new Set(
  'a an and as at by for from in is it of on or our the to with'.split(' '),
);
/** What says that something is somebody's is no word of their name. */
const POSSESSIVE = /['\u2019]s(?![\p{L}\p{N}])/gu;
/** The words of a text that could say who is meant. */
const tellingWords = (text: string): string[] =>
  searchWords(foldAccents(text).replace(POSSESSIVE, '')).filter((word) => !LITTLE_WORDS.has(word));

/**
 * The name behind a wall that a text gives away to whoever reads it, if there is one: the words the
 * text has of that name stand together in no name that is in the open. "Quillon, what is late" gives
 * away Quillon Test Partners, and "Partners" gives away nobody while others are called so too.
 */
export function givenAway(
  text: string,
  behindWalls: readonly string[],
  inTheOpen: readonly string[],
): string | undefined {
  const typed = tellingWords(text);
  const saidOf = (name: string): string[] => {
    const own = tellingWords(name);
    return typed.filter((word) =>
      own.some((it) => it === word || (word.length >= TELLING_LETTERS && it.startsWith(word))),
    );
  };
  return behindWalls.find((name) => {
    const said = saidOf(name);
    const isSaidOf = (other: string): boolean => {
      const words = saidOf(other);
      return said.every((word) => words.includes(word));
    };
    return said.length > 0 && !inTheOpen.some(isSaidOf);
  });
}
