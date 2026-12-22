import type { BookParty } from '@pb/contracts';
import { normalizeName } from '../linking.js';

/**
 * The names a file gives its own records, by what they are. What one sheet lists as a vehicle is
 * a vehicle in the title of another, and an ID in one is a name once the sheet that lists the
 * IDs has been read.
 */
export class FileNames {
  private readonly names = new Map<BookParty, Set<string>>();
  private readonly ids = new Map<BookParty, Map<string, string>>();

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

  addId(party: BookParty, id: string, name: string): void {
    const ids = this.ids.get(party) ?? new Map<string, string>();
    ids.set(id.trim(), name);
    this.ids.set(party, ids);
  }

  /** The name an ID stands for, or null when no sheet of the file says. */
  nameOf(party: BookParty, id: string): string | null {
    return this.ids.get(party)?.get(id.trim()) ?? null;
  }
}
