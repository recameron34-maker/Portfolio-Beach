import { MENTIONS_MAX } from '@pb/contracts';
import type { PeopleList } from '@pb/contracts';

/*
 * Naming a colleague in a comment: "@" and their name, as it stands on the list of people. The
 * text keeps the name as it was written; the comment carries who is meant beside it, so a name two
 * people share or somebody changes later still means who it meant. Pure.
 */

type Person = PeopleList['items'][number];

/** The word being typed after the last "@" before the caret, or null when none is. */
export function namingAt(text: string, caret: number): { from: number; typed: string } | null {
  const before = text.slice(0, caret);
  const from = before.lastIndexOf('@');
  if (from === -1) return null;
  // An "@" inside a word is an address, and a line break ends a name.
  if (from > 0 && !/[\s(]/.test(before.charAt(from - 1))) return null;
  const typed = before.slice(from + 1);
  return typed.includes('\n') || typed.length > 40 ? null : { from, typed };
}

const folded = (text: string): string => text.toLocaleLowerCase('en-US');

/** The people whose name, or any part of it, begins with what was typed. */
export function peopleFor(people: readonly Person[], typed: string): Person[] {
  const sought = folded(typed.trimStart());
  return people.filter(({ name }) => {
    const whole = folded(name);
    return whole.startsWith(sought) || whole.split(' ').some((part) => part.startsWith(sought));
  });
}

/** The text with the name in place of what was typed, and where the caret goes on. */
export function withName(
  text: string,
  at: { from: number; typed: string },
  name: string,
): { text: string; caret: number } {
  const start = `${text.slice(0, at.from)}@${name} `;
  const rest = text.slice(at.from + 1 + at.typed.length).replace(/^ /, '');
  return { text: `${start}${rest}`, caret: start.length };
}

/** Everybody whose "@name" stands in a text, and the text without those names. */
function readNames(
  text: string,
  people: readonly Person[],
  picked: readonly Person[],
): { found: Person[]; left: string } {
  let left = text;
  const found: Person[] = [];
  for (const person of [...picked, ...people].sort((a, b) => b.name.length - a.name.length)) {
    const mark = `@${person.name}`;
    if (!left.includes(mark)) continue;
    found.push(person);
    left = left.replaceAll(mark, '');
  }
  return { found, left };
}

/**
 * Whom a text names: every person whose "@name" stands in it, the longest name first where one
 * holds another. Of two who share a name it is the one `picked` from the list.
 */
export const namedIn = (
  text: string,
  people: readonly Person[],
  picked: readonly Person[] = [],
): Person[] =>
  readNames(text, people, picked).found.sort(
    (a, b) => text.indexOf(`@${a.name}`) - text.indexOf(`@${b.name}`),
  );

/**
 * The first "@name" typed by hand that nobody on the team has: half a name, or one with a slip in
 * it. Whoever wrote it would think that somebody is told. Null when there is none.
 */
export const namesNobody = (
  text: string,
  people: readonly Person[],
  picked: readonly Person[] = [],
): string | null =>
  /(?:^|[\s(])(@\p{L}[\p{L}\p{N}'’-]*)/u.exec(readNames(text, people, picked).left)?.[1] ?? null;

/** What is wrong with whom it names, or null. */
export const tooManyNamed = (named: readonly Person[]): string | null =>
  named.length > MENTIONS_MAX
    ? `Name at most ${String(MENTIONS_MAX)} people in one comment.`
    : null;
