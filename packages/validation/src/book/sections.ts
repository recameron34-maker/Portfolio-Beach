import type { BookKind, BookParty } from '@pb/contracts';
import { isFundLike, isVehicleLike } from './contents.js';
import { currencyNamed } from './currencies.js';
import { firstWord, headingKey, readHeading } from './headings.js';
import { BOOK_KIND_SPECS } from './kinds.js';
import type { BookField } from './kinds.js';
import { termOf, wordsOfList } from './terms.js';
import type { TermLists } from './terms.js';

/*
 * What a name alone over a group of rows says of them (decision 0041, D7): their vehicle, their
 * sponsor, their sector, or in a ledger the investment itself. A name is taken for one of these
 * only when something bears it out; a heading that could be anything is asked about, once for all
 * the headings of a sheet.
 */

/** A line that holds a name and nothing else. */
export interface AloneRow {
  /** Zero-based. */
  index: number;
  text: string;
  cell: string;
  /** The first name under it, for telling a sponsor from its fund's name. */
  under: string;
}

export interface SectionInput {
  kind: BookKind;
  /** Whether a column that is read gives a field. */
  gives: (field: string) => boolean;
  /** Whether another place of the file names a record so. */
  known: (party: BookParty, name: string) => boolean;
  /** What a person said such headings name: a field, 'none', or null. */
  answer: string | null;
  context: TermLists;
}

/** A heading over a group without its number, its colon and the count of what is under it. */
export function sectionName(text: string): string {
  const line = text.trim().replace(/\s+/g, ' ');
  const from = /^(?:\d{1,2}|[ivx]{1,4}|[a-h])[.)] /i.exec(line)?.[0].length ?? 0;
  let name = line.slice(from);
  if (name.endsWith(':')) name = name.slice(0, -1).trimEnd();
  const count = /\(\d{1,3}\)$/.exec(name);
  return count === null ? name : name.slice(0, count.index).trimEnd();
}

/** How far the investments or the deals of a group are, which is said of them elsewhere. */
const HOW_FAR =
  /^(?:(?:(?:fully|partially|partly) )?(?:un)?reali[sz]ed|(?:in)?active|exited|sold|current|former|legacy|live|open|closed|closing|on hold|paused|passed|declined|dead|lost|won|signed|approved|rejected|withdrawn|new|early stage|screening|due diligence|diligence|ic|investment committee|pre-ic|pending|completed|in progress|in process|in diligence|under review|pipeline|prospective|monitoring|written off|write-offs?)(?: (?:investments?|holdings?|positions?|companies|deals|funds|opportunities|projects|portfolio|stage))?$/i;
export const isHowFar = (name: string): boolean => HOW_FAR.test(name);

/** The fields that name what a row is of, by kind: a row without any of them names nothing. */
export const IDENTITY: Readonly<Record<BookKind, readonly string[]>> = {
  holding: ['company', 'investmentNumber'],
  commitment: ['fund'],
  cash_flow: ['company', 'fund', 'investmentNumber'],
  quarter: ['company', 'investmentNumber'],
  mark: ['company', 'fund', 'investmentNumber'],
  statement: ['fund', 'company', 'investmentNumber'],
  notice: ['fund', 'company', 'investmentNumber'],
  vehicle: ['vehicle'],
  sponsor: ['sponsor'],
  fund: ['fund'],
  company: ['company'],
  client: ['client'],
  client_commitment: ['client', 'vehicle'],
  contact: ['fullName', 'email'],
  deal: ['name', 'company'],
  fund_holding: ['company'],
};

/** The field that holds the day the figures of a kind are of. */
export const DAY_OF: Partial<Record<BookKind, string>> = {
  holding: 'asOf',
  commitment: 'asOf',
  mark: 'asOf',
  statement: 'asOf',
  quarter: 'periodEnd',
};

/** A name without the numeral at its end: "Sample Beach II" and "Sample Beach III" are one family. */
const family = (name: string): string | null => {
  const found = /^(.*\S)\s+(?:[ivx]{1,5}|\d{1,2})(?:-?[a-d])?$/i.exec(name);
  return found === null ? null : headingKey(found[1] ?? '');
};
const singular = (text: string): string => text.replace(/s$/i, '');

/** The parties a heading over a group can name, likeliest first. */
const PARTIES: readonly BookParty[] = ['vehicle', 'client', 'sponsor', 'fund', 'company'];

/** What each heading over a group names: a field of the kind, or null when that is not known. */
export function fieldsOfSections(
  rows: readonly AloneRow[],
  { kind, gives, known, answer, context }: SectionInput,
): (string | null)[] {
  const open = new Map<string, BookField>();
  for (const field of BOOK_KIND_SPECS[kind].fields)
    if (!gives(field.key)) open.set(field.key, field);
  const terms = [...open.values()].filter(({ type }) => type === 'term');
  const names = rows.map(({ text }) => sectionName(text));
  const families = names.map(family);
  const unidentified = !IDENTITY[kind].some(gives);

  const fieldOf = (name: string, i: number): string | null => {
    for (const party of PARTIES) if (open.has(party) && known(party, name)) return party;
    const heading = readHeading(name);
    if (open.has('currency') && (currencyNamed(name) ?? heading.currency) !== null)
      if (/^(?:|investment|holding|denominated)$/.test(heading.core)) return 'currency';
    for (const { key, domain = '' } of terms) {
      const words = wordsOfList(context, domain);
      if ((termOf(name, words) ?? termOf(singular(name), words)) !== null) return key;
    }
    if (isHowFar(name)) return null;
    if (open.has('vehicle')) {
      const kin = families[i];
      if (isVehicleLike(name)) return 'vehicle';
      if (kin !== null && families.filter((other) => other === kin).length > 1) return 'vehicle';
    }
    if (unidentified && open.has('company'))
      return isFundLike(name) && open.has('fund') ? 'fund' : 'company';
    if (unidentified && open.has('fund')) return 'fund';
    // "Example Partners" over "Example Growth III".
    const under = rows[i]?.under ?? '';
    if (open.has('sponsor') && under !== '' && firstWord(under) === firstWord(name))
      return 'sponsor';
    return null;
  };
  return names.map((name, i) => {
    const field = fieldOf(name, i);
    if (field !== null || answer === null || isHowFar(name)) return field;
    return open.has(answer) ? answer : null;
  });
}
