import type { BookKind } from '@pb/contracts';
import type { Contents } from './contents.js';
import { currencyNamed, isSameCurrency } from './currencies.js';
import { bookField } from './kinds.js';
import { isOfFigures, saidOfNone, whyNoName } from './no-name.js';
import type { WhyNoName } from './no-name.js';
import { inSentence, listed } from './say.js';
import { IDENTITY } from './sections.js';
import type { GridTable } from './table.js';
import { currencyAsName } from './total-names.js';

/*
 * What becomes of a column and a row whose names are none (decision 0041, D51). `no-name.ts` says of
 * one text whether it names anybody. Where a column beside the names of the rows holds none, that
 * column is not read, and what it would have said is looked for elsewhere or asked. A line that
 * names nobody is left out alone. A list of such lines is left out whole, by list-of-nobody.ts.
 */

/** Fields that name somebody: a party, or a deal by its own name. A person has a name of any word. */
export const namesSomebody = (kind: BookKind, key: string): boolean =>
  bookField(kind, key)?.party !== undefined || (kind === 'deal' && key === 'name');

/** A deal is called by a number too, and a number can be the ID of whoever another sheet lists by it. */
export const isWholeNumber = (text: string): boolean => /^\d{1,9}$/.test(text);
const whyNone = (kind: BookKind, field: string, name: string): WhyNoName | null =>
  kind === 'deal' && field === 'name' && isWholeNumber(name) ? null : whyNoName(name);

/**
 * Whether something is called as a currency is, by what its row says it is in: "MAD" on a row in
 * euros is no line of the amounts in dirhams, and "Sterling" is a word that firms are called by.
 */
export function isCalledAsCurrency(name: string, own: string | null): boolean {
  const named = currencyNamed(name);
  if (named === null) return false;
  return currencyAsName(name) === null || (own !== null && !isSameCurrency(own, named));
}

/** So many of the names that are none are said. */
const SHOWN = 3;
export const shown = (names: readonly string[]): string => {
  const some = names.slice(0, SHOWN).map((name) => `"${name}"`);
  if (names.length > SHOWN) some.push(`${names.length - SHOWN} more`);
  return listed(some);
};

/** Whether more than half of the rows with something in a column have a text that is none. */
function areMost(table: GridTable, column: number, none: ReadonlySet<string>): boolean {
  let filled = 0;
  let ofNobody = 0;
  for (let row = table.header + 1; row < table.end; row += 1) {
    const text = table.grid.rows[row]?.[column]?.text.trim() ?? '';
    if (text === '' || table.repeats.has(row)) continue;
    filled += 1;
    if (none.has(text)) ofNobody += 1;
  }
  return ofNobody * 2 > filled;
}

/**
 * Why a column that would say whose each row is says nothing of the kind: "Account" over
 * "Operating". Null when it can. What names the row itself is looked at for the whole table.
 */
export function columnOfNobody(
  kind: BookKind,
  field: string | null,
  table: GridTable,
  column: number,
  { texts, filled, numbers, dates }: Contents,
): string | null {
  if (field === null || IDENTITY[kind].includes(field) || !namesSomebody(kind, field)) return null;
  // Of numbers and days it is said that they are not what the field keeps.
  if ((numbers + dates) * 2 >= filled) return null;
  const none = [...texts].flatMap((text) => {
    const why = whyNoName(text);
    return why === null || isOfFigures(why) ? [] : [{ text, why }];
  });
  const [first] = none;
  if (first === undefined) return null;
  if (!areMost(table, column, new Set(none.map(({ text }) => text)))) return null;
  const label = inSentence(bookField(kind, field)?.label ?? field);
  return none.length === 1
    ? `it says "${first.text}", which is ${first.why} and no ${label}`
    : `it says ${shown(none.map(({ text }) => text))}, and none of them is the name of a ${label}`;
}

/** What is said of one name on a record that is none; null for every name that can be one. */
export function nameOfNobody(kind: BookKind, field: string, name: string): string | null {
  const why = namesSomebody(kind, field) ? whyNone(kind, field, name) : null;
  if (why === null) return null;
  const label = inSentence(bookField(kind, field)?.label ?? field);
  return `"${name}" is ${why}, so the ${label} is left open.`;
}

/** One name of a row, by the field it is for. */
export interface NameOfRow {
  field: string;
  text: string;
}
/** Why a row names nobody, or null when one of its names can be one. */
export function rowOfNobody(
  kind: BookKind,
  names: readonly NameOfRow[],
): { reason: string; isOfFigures: boolean } | null {
  const own = names.filter(({ field }) => namesSomebody(kind, field));
  // An investment is known by its number too, whatever stands under its name.
  if (own.length < names.length) return null;
  const none = own.flatMap(({ field, text }): { text: string; why: WhyNoName }[] => {
    const why = whyNone(kind, field, text);
    return why === null ? [] : [{ text, why }];
  });
  // Who promised and to whom are two names, and one alone makes no promise.
  const isNeeded = kind === 'client_commitment' ? none.length > 0 : none.length === own.length;
  const [first] = none;
  if (first === undefined || !isNeeded) return null;
  return {
    reason: `"${first.text}" ${saidOfNone(first.why)}.`,
    isOfFigures: isOfFigures(first.why),
  };
}
