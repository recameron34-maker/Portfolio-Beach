import type { BookKind } from '@pb/contracts';
import { isDay, isNumber } from './contents.js';
import { fieldsOfHeading, knownHeading, readHeading } from './headings.js';
import type { Heading } from './headings.js';
import { bookField } from './kinds.js';
import { isLabel } from './labels.js';
import { formOf } from './names-by-form.js';
import { isNoName } from './no-name.js';
import type { BookCell, BookGrid } from './reading.js';
import type { GridTable } from './table.js';

/*
 * A page about one client or one sponsor (decision 0041, D51), printed before a meeting. The book
 * keeps hardly more of either than the name, so the labels that make a page of an investment are
 * not there to tell what it is. Its first label is: "Client | Sample Teachers Pension Plan". It is
 * read for the one record it is of, and what stands beside the other labels is said to have no
 * place.
 */

const OF_ONE_PARTY: readonly BookKind[] = ['client', 'sponsor'];
/** Whoever a page can be about, whether or not the name alone is a record. */
const PARTIES: readonly BookKind[] = [...OF_ONE_PARTY, 'company', 'fund', 'vehicle'];

/** Whether a heading is certainly over the names of one kind of party. */
const isOf = (kind: BookKind, heading: Heading): boolean =>
  fieldsOfHeading(kind, heading).some(
    ({ field, strength }) =>
      strength === 'strong' && field !== null && bookField(kind, field)?.party === kind,
  );

/** Whose page it is by its first label, or null where that says something else. */
export function partyOfPage({ columns, grid }: GridTable): BookKind | null {
  const [first] = columns;
  const name = first === undefined ? undefined : grid.rows[1]?.[first.index];
  if (first === undefined || name?.kind !== 'text' || isNoName(name.text)) return null;
  // "see list" stands where a name would: a name has a capital letter.
  if (!/\p{Lu}/u.test(name.text)) return null;
  return OF_ONE_PARTY.find((kind) => isOf(kind, first.heading)) ?? null;
}

type Pair = readonly [BookCell, BookCell];
/** The words of a name begin with a capital letter, or a number. "Key person" is none. */
const isWritten = (text: string): boolean =>
  text
    .trim()
    .split(/\s+/)
    .every((word) => /^[^\p{L}\d]*[\p{Lu}\d]/u.test(word) || !/[\p{L}\d]/u.test(word));
const sortOf = (cell: BookCell): string =>
  isDay(cell) ? 'day' : isNumber(cell) ? 'number' : 'words';

/** The pairs of a sheet that holds nothing but two columns, from its first pair on; none of another. */
function pairsOf({ rows }: BookGrid): Pair[] {
  const pairs: Pair[] = [];
  const columns = new Set<number>();
  for (const row of rows) {
    const filled = row.flatMap((cell, at) => (cell.kind === 'empty' ? [] : [at]));
    const [left = 0, right = 0] = filled;
    const [label, value] = [row[left], row[right]];
    if (filled.length < 2 && pairs.length === 0) continue;
    if (filled.length === 0) continue;
    if (filled.length !== 2 || label?.kind !== 'text' || value === undefined) return [];
    pairs.push([label, value]);
    for (const at of filled) columns.add(at);
  }
  return columns.size === 2 ? pairs : [];
}

/**
 * Whether a sheet is about one party, though few of its labels are known: "Sponsor | Trial
 * Northgate" over "Founded | 1998" and "Next fund | 2027". Taken for a list, its first line was
 * the headings, and "Founded" was a sponsor. A column of a list holds one sort of thing, and what
 * stands beside labels is of several.
 */
export function isPageOfOne(grid: BookGrid): boolean {
  const [first, ...under] = pairsOf(grid);
  if (first === undefined || under.length < 2) return false;
  const [label, { kind, text: name }] = first;
  const heading = readHeading(label.text);
  if (!PARTIES.some((party) => isOf(party, heading))) return false;
  if (kind !== 'text' || isNoName(name) || !isWritten(name)) return false;
  if (knownHeading(readHeading(name)) !== null) return false;
  if (new Set(under.map(([, value]) => sortOf(value))).size < 2) return false;
  // "Next fund" has the word of a fund and not the capitals of a name.
  const [labels, names] = [under.map(([{ text }]) => text.trim()), new Set<string>()];
  for (const text of labels) if (!isLabel(text) && isWritten(text)) names.add(text);
  return names.size < labels.length && ![...names].some((one) => formOf(new Set([one])) !== null);
}
