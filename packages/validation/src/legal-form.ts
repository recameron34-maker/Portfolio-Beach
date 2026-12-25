import { normalizeName } from './linking.js';

/*
 * The legal form at the end of a name (decision 0041, D7). One list writes "Trial Cedar Holdings,
 * Inc." and the next "Trial Cedar Holdings": the two are one record when nothing else is different
 * and no second one could be meant.
 */

/**
 * The legal forms a name ends with, each under one word however it is written. Only these are
 * settled by rule: "Holdings", "Group" and "Fund" are words of a name, and a company and the one
 * that holds it may differ by nothing else.
 */
const FORMS: ReadonlyMap<string, string> = new Map(
  (
    [
      ['inc', 'inc incorporated'],
      ['corp', 'corp corporation'],
      ['llc', 'llc limitedliabilitycompany'],
      ['ltd', 'ltd limited ptyltd'],
      ['lp', 'lp limitedpartnership'],
      ['llp', 'llp limitedliabilitypartnership'],
      ['plc', 'plc publiclimitedcompany'],
      ['gmbh', 'gmbh'],
      ['scsp', 'scsp'],
      ...[
        'ab',
        'ag',
        'asa',
        'bv',
        'nv',
        'oy',
        'sa',
        'sarl',
        'sas',
        'sca',
        'scs',
        'slp',
        'spa',
        'srl',
      ].map((form) => [form, form] as const),
    ] as const
  ).flatMap(([form, written]) => written.split(' ').map((one) => [one, form] as const)),
);
/** Forms that are words or initials as well ("Spa"): read only in capitals, or with their points. */
const IN_CAPITALS = new Set('ab ag asa bv nv oy sa sas sca scs slp spa srl'.split(' '));
const LONGEST_FORM = 4;

/** The words of a name as one, without "The" in front and "and", which one list writes and the next leaves out. */
function baseOf(written: readonly string[]): string {
  const words = written.map(normalizeName);
  const telling = words.filter((word, at) => word !== 'and' && !(at === 0 && word === 'the'));
  return (telling.length === 0 ? words : telling).join('');
}

/** A name as names are compared without the legal form at its end, and that form; null when it has none. */
export function inLaw(name: string): { base: string; form: string | null } {
  const written = name.split(/[^\p{L}\p{M}\p{Nd}]+/u).filter((word) => normalizeName(word) !== '');
  const shouted = name === name.toUpperCase();
  for (let taken = Math.min(LONGEST_FORM, written.length - 1); taken > 0; taken--) {
    const last = written.slice(-taken);
    const form = FORMS.get(last.map(normalizeName).join(''));
    if (form === undefined) continue;
    // "L.P." comes as two letters. One word has to be written the way the form is.
    const [only = ''] = last;
    const isWord = taken === 1 && IN_CAPITALS.has(form);
    if (isWord && only !== 'SpA' && (shouted || only !== only.toUpperCase())) continue;
    if (taken > 1 && form === 'ab') continue;
    return { base: baseOf(written.slice(0, -taken)), form };
  }
  return { base: baseOf(written), form: null };
}

/**
 * Whether two names are one but for "The", "and" and the legal form at their end. "Inc." against "LLC" is two
 * companies; a name without a form is either.
 */
export function isOneInLaw(one: string, other: string): boolean {
  const [a, b] = [inLaw(one), inLaw(other)];
  return a.base === b.base && (a.form === null || b.form === null || a.form === b.form);
}
