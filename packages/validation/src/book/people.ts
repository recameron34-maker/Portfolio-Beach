import { normalizeName } from '../linking.js';
import { headingKey } from './headings.js';

/*
 * The people on a list of contacts (decision 0041, D51): a first and a last name in two columns are
 * one name in the order it is said, and a firm written once stands for the people under it.
 */

/** What the columns of a person's name are called, in the order a name is said. */
const PARTS_OF_A_NAME: readonly ReadonlySet<string>[] = [
  ['first name', 'given name', 'forename', 'christian name', 'first'],
  ['middle name', 'middle names', 'middle initial', 'middle'],
  ['last name', 'surname', 'family name', 'last'],
].map((words) => new Set(words.map(headingKey)));
const JUST_NAME = headingKey('name');

interface NameColumn {
  /** The words of its heading. */
  key: string;
  texts: ReadonlySet<string>;
}

/**
 * The columns that hold the parts of one name, in the order it is said; null where no two do.
 * "Name" beside "First name" is the last name, unless the first ones stand in it as well.
 */
export function partsOfNames(columns: readonly NameColumn[]): number[] | null {
  const at = (words: ReadonlySet<string> | undefined): number =>
    columns.findIndex(({ key }) => words?.has(key) === true);
  const [first = -1, middle = -1, last = -1] = PARTS_OF_A_NAME.map(at);
  if (first < 0) return null;
  let end = last;
  if (end < 0) {
    end = columns.findIndex(({ key }) => key === JUST_NAME);
    const words = new Set(
      [...(columns[end]?.texts ?? [])].flatMap((name) => name.toLowerCase().split(/[\s,]+/)),
    );
    const given = [...(columns[first]?.texts ?? [])];
    const inside = given.filter((name) => words.has(name.toLowerCase()));
    if (inside.length * 2 >= given.length) return null;
  }
  return [first, middle, end].filter((place) => place >= 0);
}

interface NamePart {
  field: { key: string };
  use: { column: { heading: { key: string } } };
}

/** The columns of a record, with the parts of a person's name in the order it is said. */
export function inOrderSaid<T extends NamePart>(columns: readonly T[]): readonly T[] {
  const parts = columns.filter(({ field }) => field.key === 'fullName');
  if (parts.length < 2) return columns;
  const placeOf = ({ use }: T): number => {
    const { key } = use.column.heading;
    const place = PARTS_OF_A_NAME.findIndex((words) => words.has(key));
    return place < 0 && key === JUST_NAME ? PARTS_OF_A_NAME.length : place;
  };
  if (parts.some((part) => placeOf(part) < 0)) return columns;
  const said = [...parts].sort((one, other) => placeOf(one) - placeOf(other));
  return columns.map((column) => (parts.includes(column) ? (said.shift() ?? column) : column));
}

/** Hosts of mail that anybody can have an address at, which say nothing of a firm. */
const FOR_ANYBODY =
  /^(?:gmail|googlemail|outlook|hotmail|live|msn|yahoo|ymail|icloud|me|mac|aol|gmx|web|proton|protonmail)\.[a-z.]+$/;

/** Where the first address of a cell is: "demokestrel.example" of "D.BRATT@DEMOKESTREL.EXAMPLE". */
export function hostOf(text: string): string {
  const at = text.indexOf('@');
  if (at < 1) return '';
  const host = /^[a-z\d.-]+/.exec(text.slice(at + 1).toLowerCase())?.[0] ?? '';
  return FOR_ANYBODY.test(host) ? '' : host;
}

export interface PersonLine {
  row: number;
  /** The firm the row names itself, or nothing. */
  firm: string;
  email: string;
}

export interface FirmsAbove {
  /** The rows without a firm that are of the firm over them, each with the row that names it. */
  from: ReadonlyMap<number, number>;
  /** Whether each stands at a place where one firm alone has its people. */
  sure: boolean;
}

/**
 * The people of a firm that is written once over them. A blank cell alone does not tell: in a list
 * out of a mail program it is a person nobody wrote a firm for. The address does, where it is at
 * the same place as the one over it. Where several firms are at that place the way the list is
 * written has to bear it out: none of them is written on two rows in turn.
 */
export function firmsFromAbove(lines: readonly PersonLine[]): FirmsAbove {
  const from = new Map<number, number>();
  const firmsAt = new Map<string, Set<string>>();
  let [isRepeated, before] = [false, ''];
  for (const { firm, email } of lines) {
    const [host, name] = [hostOf(email), normalizeName(firm)];
    isRepeated ||= name !== '' && name === before;
    before = name;
    if (name !== '') firmsAt.set(host, (firmsAt.get(host) ?? new Set()).add(name));
  }
  let sure = true;
  let last: { row: number; host: string } | null = null;
  for (const { row, firm, email } of lines) {
    const host = hostOf(email);
    if (firm !== '') last = { row, host };
    else if (last !== null && host !== '' && host === last.host) {
      const isTheirs = firmsAt.get(host)?.size === 1;
      if (!isTheirs && isRepeated) continue;
      sure &&= isTheirs;
      from.set(row, last.row);
    }
  }
  return { from, sure };
}
