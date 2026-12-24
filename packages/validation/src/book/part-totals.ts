import type { D } from '@pb/calc';
import { headingKey } from './headings.js';
import { isHowFar } from './title-words.js';

/*
 * Which rows a total is over, where they are not simply the ones since the last total (decision
 * 0041, D51). "Total realized" and "Total unrealized" stand one after the other under the whole
 * list, and each held against all of it would be said to be wrong. The figures tell first: the rows
 * that follow each other and add up to it in every amount. Then a column that says how far each is.
 */

type Amount = ReturnType<typeof D>;

/** Some records that follow each other, by their places in the list. */
export interface Run {
  from: number;
  to: number;
}

/** What is looked at before it is given up: rows without a figure can begin and end a run anywhere. */
const MOST_TRIED = 400;
/** How far up a total is looked for: one over thousands of rows is over all of them. */
const MOST_ROWS = 2000;

/**
 * The records that follow each other and add up to a total in every amount it states, the ones
 * nearest to its end first; null when none do. `sums` has the sum over the first records for each
 * column of amounts, from none of them to all.
 */
export function runOver(
  stated: readonly (Amount | null)[],
  sums: readonly (readonly Amount[])[],
  least: number,
): Run | null {
  const column = stated.findIndex((amount) => amount !== null && !amount.isZero());
  const total = stated[column];
  const own = sums[column];
  if (total === undefined || total === null || own === undefined) return null;
  const isExact = (from: number, to: number): boolean =>
    stated.every((amount, i) => {
      const [begin, end] = [sums[i]?.[from], sums[i]?.[to]];
      return amount === null || begin === undefined || end?.minus(begin).eq(amount) === true;
    });
  const places = new Map<string, number[]>();
  const first = Math.max(0, own.length - MOST_ROWS);
  for (const [i, sum] of own.slice(first).entries()) {
    const place = first + i;
    const key = sum.toFixed();
    const known = places.get(key);
    if (known === undefined) places.set(key, [place]);
    else known.push(place);
  }
  let tried = 0;
  for (let to = own.length - 1; to >= first + least && tried < MOST_TRIED; to -= 1) {
    const begin = own[to]?.minus(total).toFixed() ?? '';
    for (const from of [...(places.get(begin) ?? [])].reverse()) {
      if (to - from < least) continue;
      tried += 1;
      if (isExact(from, to)) return { from, to };
      if (tried >= MOST_TRIED) break;
    }
  }
  return null;
}

/** Words of a total that say nothing of which rows it is over. */
const OF_ANY = new Set(
  (
    'total subtotal sub grand sum net gross all the of for in and investment holding position company deal ' +
    'fund portfolio value cost'
  )
    .split(' ')
    .map(headingKey),
);
/** What everything else is, where a list has the one: "Partially realized" is unrealized as well. */
const OPPOSITE: Readonly<Record<string, string>> = {
  realized: 'unrealized',
  unrealized: 'realized',
  active: 'exited',
  current: 'realized',
  exited: 'active',
};

/** What a total says of how far its rows are: "realized" of "Total realized investments". */
export const stateIn = (label: string): string =>
  label
    .split(/[^\p{L}\p{Nd}-]+/u)
    .map(headingKey)
    .filter((word) => word !== '' && !OF_ANY.has(word))
    .join(' ');

/**
 * The records a total can be over by what a column says of how far each is, the closest reading
 * first: the ones that say the same, the ones that say it among other words, and all but those that
 * say the opposite.
 */
export function placesInState(state: string, states: readonly string[]): number[][] {
  if (state === '') return [];
  const of = (is: (said: string) => boolean): number[] =>
    states.flatMap((said, place) => (said !== '' && is(said) ? [place] : []));
  const opposite = OPPOSITE[state];
  return [
    of((said) => said === state),
    of((said) => said.split(' ').includes(state)),
    opposite === undefined ? [] : of((said) => said !== opposite),
  ].filter((places) => places.length > 0 && places.length < states.length);
}

/**
 * The records that a column tells from the others: the ones that say anything in it, and the ones
 * that say the same. "Total closed" adds up the rows with a day under "Closed on".
 */
export function groupsTold(says: readonly string[]): number[][] {
  const by = new Map<string, number[]>();
  const any: number[] = [];
  for (const [place, text] of says.entries()) {
    if (text === '') continue;
    any.push(place);
    const key = text.toLowerCase();
    const same = by.get(key);
    if (same === undefined) by.set(key, [place]);
    else same.push(place);
  }
  return [any, ...by.values()].filter(({ length }) => length > 1 && length < says.length);
}

/** A record or a total, in the order of the sheet; `total` is what the total is called. */
export interface ListLine {
  row: number;
  total: string | null;
}

/**
 * The totals that say how far their rows are and stand beside one that says something else, with no
 * record between them: "Total realized" over "Total unrealized". Both are of the list over them,
 * and none is of all of it.
 */
export function totalsBeside(lines: readonly ListLine[]): ReadonlySet<number> {
  const beside = new Set<number>();
  let last: { row: number; state: string } | null = null;
  for (const { row, total } of lines) {
    if (total === null) {
      last = null;
      continue;
    }
    const state = stateIn(total);
    if (!isHowFar(state)) continue;
    if (last !== null && last.state !== state) beside.add(last.row).add(row);
    last = { row, state };
  }
  return beside;
}
