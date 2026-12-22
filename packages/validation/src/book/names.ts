import type { BookParty } from '@pb/contracts';
import { normalizeName } from '../linking.js';

/** What an ID can stand for: a party, or one of those a commitment is between. */
export type IdOf = BookParty | `commitment ${'vehicle' | 'fund' | 'client'}`;

const keyOf = (id: string): string => id.trim().toLowerCase();

/**
 * The names a file gives its own records, by what they are. What one sheet lists as a vehicle is
 * a vehicle in the title of another, and an ID in one is a name once the sheet that lists the
 * IDs has been read.
 */
export class FileNames {
  private readonly names = new Map<BookParty, Set<string>>();
  private readonly ids = new Map<IdOf, Map<string, string>>();

  add(party: BookParty, name: string): void {
    const key = normalizeName(name);
    if (key === '') return;
    const names = this.names.get(party);
    if (names === undefined) this.names.set(party, new Set([key]));
    else names.add(key);
  }

  has(party: BookParty, name: string): boolean {
    return this.names.get(party)?.has(normalizeName(name)) === true;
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
