import type { BookParty } from '@pb/contracts';
import { inLaw } from '../legal-form.js';
import { foldAccents, normalizeName } from '../linking.js';

/** What an ID can stand for: a party, or one of those a commitment is between. */
export type IdOf = BookParty | `commitment ${'vehicle' | 'fund' | 'client'}`;

/** The words of a name, however it is written. */
export const wordsOfName = (name: string): string[] =>
  foldAccents(name)
    .split(/[^\p{L}\p{Nd}]+/u)
    .filter((word) => word !== '');

/** What a vehicle is by law, which one sheet writes behind its name and the next leaves out. */
const LEGAL_FORM = new Set(['l', 'p', 'lp', 'llc', 'llp', 'ltd', 'limited', 'scsp', 'slp', 'sarl']);
/**
 * Whether two names are of one vehicle, written out on one sheet and shorter on another: "Beach
 * Co-Invest I" and "Sample Beach Co-Invest I, L.P.". A word more at the end makes it a sister of
 * the other: "Co-Invest I-A", "Co-Invest II".
 */
export function isSameVehicle(one: string, other: string): boolean {
  if (normalizeName(one) === normalizeName(other)) return true;
  const [short = [], long = []] = [one, other]
    .map((name) => wordsOfName(name).filter((word) => !LEGAL_FORM.has(word)))
    .sort((a, b) => a.length - b.length);
  return short.length > 1 && short.join(' ') === long.slice(-short.length).join(' ');
}

const keyOf = (id: string): string => id.trim().toLowerCase();

/**
 * The names a file gives its own records, by what they are. What one sheet lists as a vehicle is
 * a vehicle in the title of another, and an ID in one is a name once the sheet that lists the
 * IDs has been read.
 */
export class FileNames {
  private readonly names = new Map<BookParty, Set<string>>();
  private readonly lists = new Map<BookParty, Set<string>>();
  private readonly ids = new Map<IdOf, Map<string, string>>();
  /** The legal forms the names of a party end with, by the rest of the name. */
  private readonly forms = new Map<string, Set<string>>();

  /** A name of a party, from the sheet that lists that party or from any other. */
  add(party: BookParty, name: string, isFromList = false): void {
    const key = normalizeName(name);
    if (key === '') return;
    for (const all of isFromList ? [this.names, this.lists] : [this.names]) {
      const names = all.get(party);
      if (names === undefined) all.set(party, new Set([key]));
      else names.add(key);
    }
    const { base, form } = inLaw(name);
    if (form === null) return;
    const forms = this.forms.get(`${party} ${base}`);
    if (forms === undefined) this.forms.set(`${party} ${base}`, new Set([form]));
    else forms.add(form);
  }

  /** Whether the file has "Trial Cedar, Inc." and "Trial Cedar, LLC", so that "Trial Cedar" is either. */
  hasTwoForms(party: BookParty, name: string): boolean {
    return (this.forms.get(`${party} ${inLaw(name).base}`)?.size ?? 0) > 1;
  }

  has(party: BookParty, name: string): boolean {
    return this.names.get(party)?.has(normalizeName(name)) === true;
  }

  /** Whether the sheet that lists a party has the name, and not only one with figures. */
  isListed(party: BookParty, name: string): boolean {
    return this.lists.get(party)?.has(normalizeName(name)) === true;
  }

  /** An ID given to two names stands for neither. */
  addId(of: IdOf, id: string, name: string): void {
    const ids = this.ids.get(of) ?? new Map<string, string>();
    const key = keyOf(id);
    const known = ids.get(key);
    ids.set(key, known === undefined || normalizeName(known) === normalizeName(name) ? name : '');
    this.ids.set(of, ids);
  }

  /** The name an ID stands for, or null when no sheet of the file says. */
  nameOf(of: IdOf, id: string): string | null {
    const name = this.ids.get(of)?.get(keyOf(id)) ?? '';
    return name === '' ? null : name;
  }
}
