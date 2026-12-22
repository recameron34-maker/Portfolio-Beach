/*
 * How a name is found by what a person types, in every list and in the search box of the shell
 * (decision 0041, D31): each word typed has to begin a word of one of the names, whatever its
 * case. A word ends at every sign and space, so "inv 0012" finds "INV-0012" and "o hara" finds
 * "O'Hara". The database cuts at these same signs (apps/api/src/common/text-search.ts), so a list
 * read by the API and the demo's own answer never differ.
 */

const TYPOGRAPHIC = [
  0x00a0, 0x00ab, 0x00b7, 0x00bb, 0x2010, 0x2011, 0x2012, 0x2013, 0x2014, 0x2015, 0x2018, 0x2019,
  0x201c, 0x201d, 0x2022, 0x2026,
];

/** Every sign and space at which a word ends, each once. */
export const WORD_ENDS = `\t\n\v\f\r !"#$%&'()*+,-./:;<=>?@[\\]^_\`{|}~${String.fromCharCode(...TYPOGRAPHIC)}`;

const ends = new Set(WORD_ENDS);

const wordsOf = (text: string): string[] => {
  const cut = Array.from(text, (sign) => (ends.has(sign) ? ' ' : sign)).join('');
  return cut.split(' ').filter((word) => word !== '');
};

/** The words of what a person typed, each once; none when it holds nothing but signs. */
export const searchWords = (search: string): string[] => [...new Set(wordsOf(search))];

/** Whether every word of the search begins a word of one of the names. A search with no word finds nothing. */
export function namesHold(names: readonly (string | null | undefined)[], search: string): boolean {
  const sought = searchWords(search.toLowerCase());
  const held = names.flatMap((name) => wordsOf((name ?? '').toLowerCase()));
  return sought.length > 0 && sought.every((word) => held.some((own) => own.startsWith(word)));
}
