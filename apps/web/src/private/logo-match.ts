import type { LogoKind } from '../components/record-logos.js';
import { inLaw } from '@pb/validation';
import type { LogoEntry, LogoIndex } from './logo-file.js';

/*
 * Which logo of the file belongs beside a name on record (decision 0044). What the names prove is
 * attached without a question; a name that could be somebody else's is asked about.
 */

/** A picture for a name: what the file calls it, and the managers that list it. */
export interface LogoFound {
  piece: string;
  name: string;
  by: string[];
}
/** One picture that is sure, or up to three to choose from. */
export interface LogoMatch {
  sure: boolean;
  found: LogoFound[];
}
export interface LogoMatcher {
  /** `sponsors` are the names of those a company is held with, by the record. */
  match: (kind: LogoKind, name: string, sponsors?: readonly string[]) => LogoMatch | null;
  /** The pictures whose name holds every word that was typed, those that begin with it first. */
  search: (words: string) => LogoFound[];
}

const MOST_ASKED = 3;
const MOST_LISTED = 12;
/** A name of one word says who is meant when it has this many letters; two words always do. */
const TELLING = 8;

/** What many firms, or many companies, have in their names and what tells none of them apart. */
const COMMON: Record<LogoKind, ReadonlySet<string>> = {
  sponsor: new Set(
    'advisers advisors advisory asset assets associates capital co company equity fund funds global group growth holding holdings international investment investments investors management manager managers partner partners private venture ventures'.split(
      ' ',
    ),
  ),
  company: new Set(
    'acquisition bidco co companies company corporation enterprises global group holdco holding holdings intermediate international midco parent solutions services systems technologies technology topco worldwide'.split(
      ' ',
    ),
  ),
};

const wordsOf = (name: string): string[] =>
  name
    .split(/[^\p{L}\p{M}\p{Nd}]+/u)
    .map((word) => inLaw(word).base)
    .filter((word) => word !== '' && word !== 'the' && word !== 'and');
/** The words that tell a name from others of its kind, the legal form left out. */
const tellingWords = (kind: LogoKind, name: string): string[] => {
  const { form } = inLaw(name);
  return wordsOf(name).filter((word) => word !== form && !COMMON[kind].has(word));
};
const isTelling = (words: readonly string[]): boolean =>
  words.length > 1 || words.join('').length >= TELLING;

/** A name as it is compared, and kept with what a person says of it; null when it has no letter. */
export function logoKey(kind: LogoKind, name: string): string | null {
  const { base } = inLaw(name);
  return base === '' ? null : `${kind}:${base}`;
}

/** The name without what stands in brackets, and what stands in them. */
function readings(name: string): { own: string; within: string[] } {
  const within = [...name.matchAll(/\(([^()]*)\)/g)].map(([, inside = '']) => inside);
  return { own: name.replace(/\([^()]*\)/g, ' ').trim(), within };
}

/** Where each name leads, by what `keyOf` makes of it. */
function placesOf(
  entries: readonly LogoEntry[],
  keyOf: (name: string) => string,
): ReadonlyMap<string, readonly number[]> {
  const places = new Map<string, number[]>();
  entries.forEach(({ name, others }, at) => {
    for (const key of new Set([name, ...others].map(keyOf)))
      if (key !== '') places.set(key, [...(places.get(key) ?? []), at]);
  });
  return places;
}

export function logoMatcher(index: LogoIndex): LogoMatcher {
  const { managers, companies, pieces } = index;
  const whole = (name: string): string => inLaw(name).base;
  const telling = (kind: LogoKind) => (name: string) => tellingWords(kind, name).join('');
  const firms = {
    whole: placesOf(managers, whole),
    telling: placesOf(managers, telling('sponsor')),
  };
  const held = {
    whole: placesOf(companies, whole),
    telling: placesOf(companies, telling('company')),
    first: placesOf(companies, (name) => tellingWords('company', name)[0] ?? ''),
  };

  /** The pictures of these entries, each once: there is nothing to choose between one and itself. */
  const foundAt = (entries: readonly LogoEntry[]): LogoFound[] => {
    const found = new Map<string, LogoFound>();
    for (const { name, picture, by } of entries) {
      const piece = picture === null ? undefined : pieces[picture];
      if (piece === undefined) continue;
      const listed = by.flatMap((at) => managers[at]?.name ?? []);
      const known = found.get(piece);
      found.set(piece, {
        piece,
        name: known?.name ?? name,
        by: [...new Set([...(known?.by ?? []), ...listed])],
      });
    }
    return [...found.values()];
  };
  const sure = (entry: LogoEntry | undefined): LogoMatch | null => {
    const found = foundAt(entry === undefined ? [] : [entry]);
    return found.length === 0 ? null : { sure: true, found };
  };
  const ask = (entries: readonly LogoEntry[]): LogoMatch | null => {
    const found = foundAt(entries).slice(0, MOST_ASKED);
    return found.length === 0 ? null : { sure: false, found };
  };

  const haveOnePicture = (at: readonly number[]): boolean =>
    new Set(at.map((one) => managers[one]?.picture)).size === 1;
  /** The managers a name can mean: those with this very name, else those it tells apart no further. */
  const firmsOf = (name: string): { at: readonly number[]; isSure: boolean } => {
    const same = firms.whole.get(whole(name));
    if (same !== undefined) return { at: same, isSure: haveOnePicture(same) };
    const words = tellingWords('sponsor', name);
    const like = firms.telling.get(words.join('')) ?? [];
    return { at: like, isSure: haveOnePicture(like) && isTelling(words) };
  };
  function matchSponsor(name: string): LogoMatch | null {
    const { at, isSure } = firmsOf(name);
    const entries = at.flatMap((one) => managers[one] ?? []);
    return isSure ? sure(entries[0]) : ask(entries);
  }

  const mostListed = (at: readonly number[]): LogoEntry[] =>
    at.flatMap((one) => companies[one] ?? []).sort((a, b) => b.by.length - a.by.length);
  function matchCompany(name: string, sponsors: readonly string[]): LogoMatch | null {
    const own = new Set(sponsors.flatMap((sponsor) => firmsOf(sponsor).at));
    const listedByOwn = (entry: LogoEntry): boolean => entry.by.some((at) => own.has(at));
    const words = tellingWords('company', name);
    const same = mostListed(held.whole.get(whole(name)) ?? []);
    const like = mostListed(held.telling.get(words.join('')) ?? []);
    const proven = same.find(listedByOwn) ?? like.find(listedByOwn);
    if (proven !== undefined) return sure(proven);
    if (same.length > 0) return isTelling(words) ? sure(same[0]) : ask(same);
    if (like.length > 0) return ask(like);
    // "Kelp Marine Services" of a manager that lists a "Kelp": one name is the beginning of the other.
    const [first = ''] = words;
    const near = mostListed(held.first.get(first) ?? []).filter((entry) => {
      const others = tellingWords('company', entry.name);
      const shorter = Math.min(words.length, others.length);
      return (
        listedByOwn(entry) && words.slice(0, shorter).join() === others.slice(0, shorter).join()
      );
    });
    return ask(near);
  }

  const match: LogoMatcher['match'] = (kind, name, sponsors = []) => {
    const { own, within } = readings(name);
    const read = (one: string): LogoMatch | null =>
      kind === 'sponsor' ? matchSponsor(one) : matchCompany(one, sponsors);
    const said = read(own);
    if (said !== null) return said;
    // What stands in brackets may be an earlier name, or the company behind the name of a deal.
    for (const one of within) {
      const found = read(one)?.found;
      if (found !== undefined) return { sure: false, found };
    }
    return null;
  };

  const listed = [...managers, ...companies].filter(({ picture }) => picture !== null);
  const search: LogoMatcher['search'] = (typed) => {
    const words = wordsOf(typed);
    if (words.length === 0) return [];
    const [first = ''] = words;
    const hits = listed.filter(({ name, others }) => {
      const its = [name, ...others].flatMap(wordsOf);
      return words.every((word) => its.some((one) => one.startsWith(word)));
    });
    const begins = ({ name }: LogoEntry): number => (wordsOf(name)[0]?.startsWith(first) ? 0 : 1);
    hits.sort((a, b) => begins(a) - begins(b) || (a.name < b.name ? -1 : 1));
    return foundAt(hits.slice(0, MOST_LISTED));
  };
  return { match, search };
}

/** What files of logos are called beside the name, and the colours they come in. */
const NOT_A_NAME: ReadonlySet<string> = new Set(
  'cmyk copy final horizontal icon image img logo logos picture png print rgb stacked svg transparent vertical web'.split(
    ' ',
  ),
);
const COLOURS: ReadonlySet<string> = new Set(
  'black blue color colour dark inverse light navy reversed white'.split(' '),
);
/** The beginning of a name has to be this long to stand for it. */
const BEGINNING = 3;

/**
 * Whose picture a file is, by its name: "dunegrass-logo (1).svg" is for Dunegrass Software, when no
 * other name on record begins so. The whole name comes before a part of it. Null when nobody is
 * meant, or more than one could be.
 */
export function fileNames<Named extends { name: string }>(
  records: readonly Named[],
): (fileName: string) => Named | null {
  const known = records.map((record) => ({ record, is: inLaw(record.name).base }));
  const whole = (is: string, said: string): boolean => is === said;
  const begins = (is: string, said: string): boolean =>
    said.length >= BEGINNING && is.startsWith(said);
  return (fileName) => {
    const name = fileName.replace(/\.[^.]*$/, '').replace(/(\p{Ll})(\p{Lu})/gu, '$1 $2');
    const words = wordsOf(name).filter((word) => !NOT_A_NAME.has(word) && !/^\d+$/.test(word));
    const readings = [name, words.join(' '), words.filter((word) => !COLOURS.has(word)).join(' ')]
      .map((one) => inLaw(one).base)
      .filter((one) => one !== '');
    for (const fits of [whole, begins])
      for (const said of readings) {
        const [first, ...others] = known.filter(({ is }) => fits(is, said));
        if (first !== undefined) return others.length === 0 ? first.record : null;
      }
    return null;
  };
}
