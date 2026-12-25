import { dateWords } from '@pb/calc';
import type { BookFinding, BookKind } from '@pb/contracts';
import { datesIn } from './beside-name.js';
import { isMoney } from './columns.js';
import { contentsOf, isFundLike, isOurs, mostAre } from './contents.js';
import { oneDay } from './heading-text.js';
import { bookField } from './kinds.js';
import type { ColumnUse } from './recognize.js';
import { say } from './say.js';
import { isAhead } from './still-to-come.js';
import { rowsUnder } from './table.js';
import type { GridTable, TableColumn } from './table.js';
import { meansAll } from './total-names.js';

/*
 * What each of our vehicles takes of a deal, on a list with a line for each part (decision 0041,
 * D51). "Trial Birch Holdings" stands there three times, beside three vehicles, and the list was
 * read as three deals with the part of one vehicle for the size of the whole. What is on three
 * lines is one investment that three vehicles have, so the rows are what each of them holds.
 */

/** Headings of the one amount on such a list, which says of itself no more than that it is one. */
const PART =
  /^(?:(?:our |the )?(?:part|share|portion|ticket|amount|allocation|allotment|investment|equity)|allocated|invested|(?:investment|equity|share|allocated|ticket) amount|amount (?:invested|allocated))$/;
/** Headings of the part as a share of the deal, which is no share of the company. */
const SHARE =
  /^(?:% ?(?:of (?:the )?(?:deal|total|investment))?|share(?: of (?:the )?(?:deal|total))?|part|portion|split|pro rata|allocation)$/;
const plain = ({ heading }: TableColumn): string =>
  heading.text
    .toLowerCase()
    .replace(/\([^()]*\)/g, ' ')
    .replace(/[^a-z% ]+/g, ' ')
    .replace(/\b(?:usd|eur|gbp|chf|us|m|mm|k|in|millions?|thousands?)\b/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

/** The columns of such a list. */
export interface DealSplit {
  amount: TableColumn;
  share: TableColumn | null;
  /** What the names over several lines are: companies, unless they have the form of a fund. */
  kind: 'holding' | 'commitment';
}

const textAt = (table: GridTable, row: number, index: number): string =>
  (table.grid.rows[row]?.[index]?.text ?? '').trim();

/** The one amount and the one share on a list without a day; null where it has more, or a day. */
function figuresOf(table: GridTable): Pick<DealSplit, 'amount' | 'share'> | null {
  const contents = contentsOf(table);
  const isIn = (column: TableColumn, sort: 'numbers' | 'dates'): boolean => {
    const holds = contents.get(column.index);
    return holds !== undefined && holds.filled > 0 && holds[sort] * 2 > holds.filled;
  };
  const isShare = (column: TableColumn): boolean =>
    column.heading.percent ||
    rowsUnder(table).some((row) => table.grid.rows[row]?.[column.index]?.percent === true);
  if (table.columns.some((column) => isIn(column, 'dates'))) return null;
  const figures = table.columns.filter((column) => isIn(column, 'numbers'));
  const shares = figures.filter(isShare);
  const [amount, ...others] = figures.filter((column) => !shares.includes(column));
  const [share = null, ...more] = shares;
  if (amount === undefined || others.length > 0 || more.length > 0) return null;
  if (!PART.test(plain(amount)) || (share !== null && !SHARE.test(plain(share)))) return null;
  return { amount, share };
}

/**
 * Whether a list has a line for what each of our vehicles takes of a deal: the same name on several
 * lines, each time beside another vehicle, with one amount and no day. A name once on each line is
 * a list of deals that says which vehicle each is for.
 */
export function splitIn(table: GridTable, uses: readonly ColumnUse[]): DealSplit | null {
  const contents = contentsOf(table);
  const named = uses.find(
    ({ field }) => field === 'name' || field === 'company' || field === 'fund',
  );
  if (named === undefined) return null;
  const vehicle = table.columns.find(
    (column) =>
      column !== named.column &&
      mostAre(contents.get(column.index)?.texts ?? [], (name) => isOurs(name)),
  );
  if (vehicle === undefined) return null;
  const parts = new Map<string, Set<string>>();
  for (const row of rowsUnder(table)) {
    const [name, who] = [named.column, vehicle].map(({ index }) => textAt(table, row, index));
    if (row <= table.header || !name || !who || meansAll(name)) continue;
    const beside = parts.get(name) ?? new Set();
    // The same vehicle twice in one deal is no split of it.
    if (beside.has(who)) return null;
    parts.set(name, beside.add(who));
  }
  if (![...parts.values()].some(({ size }) => size > 1)) return null;
  const figures = figuresOf(table);
  if (figures === null) return null;
  return { ...figures, kind: mostAre(parts.keys(), isFundLike) ? 'commitment' : 'holding' };
}

/** Why such a list is left out while its deals are still looked at. */
export const splitAhead = (): BookFinding =>
  say(
    'split_ahead',
    'warning',
    'It says what each of our vehicles would take of a deal, and by their stages the deals are not made yet, so nothing on it is read. Once they are closed, say so on the list to have what each vehicle holds.',
  );

const CLOSES = /\b(?:clos(?:es|ing|ed)|completion|completes|signing|funding)\b/i;
/** Why the split of one investment is left out whose closing, by a title, has not come; null for any other. */
export function notClosed(
  titles: readonly string[],
  today: string | undefined,
): BookFinding | null {
  const days = titles
    .filter((title) => CLOSES.test(title))
    .flatMap((title) => datesIn(title).dates.flatMap(({ parts }) => oneDay(parts) ?? []));
  const day = days.find((one) => isAhead(one, today));
  if (day === undefined) return null;
  const message = `It says what each of our vehicles takes of one investment, and its closing is on ${dateWords(day)}, which has not come yet. What is not closed is not held, so nothing on it is read.`;
  return say('split_ahead', 'warning', message);
}

/** Takes the part of each vehicle for what it committed, where nothing else says what a line is worth. */
export function takeSplit(kind: BookKind, table: GridTable, uses: readonly ColumnUse[]): void {
  if (kind !== 'holding') return;
  const isTaken = uses.some(({ field }) => {
    const known = field === null ? undefined : bookField(kind, field);
    return known !== undefined && isMoney(known);
  });
  const split = isTaken ? null : splitIn(table, uses);
  if (split !== null) takeParts(split, uses);
}

/**
 * What each vehicle has of the one investment the title names: "Vehicle, Amount, %" under "Example
 * Granite Foods: closing on 4 December 2026".
 */
export function takePartsOfOne(table: GridTable, uses: readonly ColumnUse[]): void {
  const figures = uses.some(({ field }) => field === 'committed') ? null : figuresOf(table);
  if (figures !== null) takeParts(figures, uses);
}

function takeParts(split: Pick<DealSplit, 'amount' | 'share'>, uses: readonly ColumnUse[]): void {
  for (const use of uses) {
    if (use.strength === 'given') continue;
    if (use.column === split.amount) {
      Object.assign(use, { field: 'committed', strength: 'weak', reason: null });
      delete use.unknown;
    }
    if (use.column === split.share && use.field === null) {
      use.reason = 'it is the part of the deal each vehicle takes, and no share of the company';
      delete use.unknown;
    }
  }
}
