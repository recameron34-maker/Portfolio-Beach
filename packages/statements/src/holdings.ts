import { ZERO } from '@pb/calc';
import type { DecimalValue } from '@pb/calc';
import { alsoSays, figureOf, sameFigure } from './answers.js';
import type { Held } from './companies.js';
import { note } from './draft.js';
import type { Draft } from './draft.js';
import { halfPlaceOf, roomOf, wholeUnits } from './facts.js';
import type { Fact } from './facts.js';
import { groupedBy } from './groups.js';
import { gap } from './reading.js';
import type { ReadFigure } from './reading.js';
import { shownFor } from './say.js';
import { KEYS, listsOf } from './schedules.js';
import type { Cell, Key, Line, List } from './schedules.js';
import type { Sheet } from './sheet.js';
import { plainWords } from './words.js';

/*
 * The schedule of investments of a fund's report: its companies with what each cost and what each
 * is worth. A schedule is nested, runs over pages and has several rows for one company, so it is
 * answered only when its rows add up to the total it prints. Otherwise it was seen and not read,
 * and the paper is the place to look.
 */

/** Rows and the total they make, by the places of the first of them and of the total. */
interface Run {
  first: number;
  total: number;
}

export function readHoldings(sheet: Sheet, draft: Draft, fund: string | null): void {
  const lists = listsOf(sheet, fund);
  const lines = lists.flatMap((list) => (list.why === null ? list.lines : []));
  const runs = wholeOnly(lines, runsOf(lines));
  const rows = runs.flatMap((run) =>
    rowsIn(lines, run).flatMap(({ held, cells }) => (held === null ? [] : [{ run, held, cells }])),
  );
  const nameOf = ({ company, security }: Held): string =>
    [company, security ?? ''].map((words) => plainWords(words).join(' ')).join('|');
  const named = groupedBy(rows, ({ held }) => nameOf(held));
  const read = new Set<Run>();
  for (const { run, held, cells } of rows) {
    const others = (named.get(nameOf(held)) ?? []).filter((other) => other.run !== run);
    // The largest investments are often printed again on a page of their own.
    if (others.some((other) => read.has(other.run) && isSame(other.cells, cells))) continue;
    read.add(run);
    const figure = (key: Key): ReadFigure =>
      figureIn(
        cells[key],
        others.map((other) => other.cells[key]),
      );
    draft.holdings.push({ ...held, cost: figure('cost'), value: figure('value') });
  }
  for (const run of read) checkTotal(draft, lines, run);
  noteUnread(draft, lists, new Set(runs.flatMap((run) => listsOfRun(lines, run))));
}

function figureIn(cell: Cell | null, others: readonly (Cell | null)[]): ReadFigure {
  if (cell === null) return gap();
  const { fact, also, doubt } = cell;
  const rival = [also, ...others.map((other) => other?.fact ?? null)].find(
    (other) => other !== null && !sameFigure(other, fact),
  );
  return figureOf({ fact, doubt }, 'money', rival ? alsoSays(fact, rival) : null);
}

/** Whether two rows give the same figures. */
const isSame = (a: Line['cells'], b: Line['cells']): boolean =>
  KEYS.every((key) => {
    const [one, two] = [a[key]?.fact ?? null, b[key]?.fact ?? null];
    return one === null || two === null ? one === two : sameFigure(one, two);
  });

function checkTotal(draft: Draft, lines: readonly Line[], run: Run): void {
  const count = rowsIn(lines, run).length;
  const parts = KEYS.flatMap((key) => {
    const fact = lines[run.total]?.cells[key]?.fact;
    return fact === undefined || fact.value === null ? [] : [{ key, fact }];
  });
  const { show, unit } = shownFor(parts.map(({ fact }) => fact));
  const sums = parts.map(({ key, fact }) => `${show(amountOf(fact))} of ${key}`).join(' and ');
  const makes =
    count === 1
      ? 'Its one row is the total it prints'
      : `The ${String(count)} rows add up to the total${parts.length > 1 ? 's' : ''} it prints`;
  draft.checks.push({
    name: 'Schedule of investments',
    agrees: true,
    says: `${makes}: ${sums}${unit}.`,
  });
}

/** Says of the lists that were not read where they are and why: once for those that follow one another. */
function noteUnread(draft: Draft, lists: readonly List[], read: ReadonlySet<List>): void {
  const given = new Set(draft.holdings.map(({ company }) => plainWords(company).join(' ')));
  const isLeft = (list: List | undefined): boolean =>
    list !== undefined &&
    !read.has(list) &&
    !list.names.every((name) => given.has(plainWords(name).join(' ')));
  lists.forEach((first, index) => {
    if (!isLeft(first) || isLeft(lists[index - 1])) return;
    const next = lists.findIndex((list, place) => place > index && !isLeft(list));
    const own = lists.slice(index, next === -1 ? undefined : next);
    const why =
      own.find((list) => list.why !== null)?.why ??
      (own.some((list) => list.lines.some((line) => line.isTotal))
        ? 'its rows do not add up to its total'
        : 'it prints no total to hold its rows against');
    note(
      draft,
      `The paper has a schedule of investments on page ${String(first.page)} that was seen and not read: ${why}.`,
    );
  });
}

// What its rows make.

const rowsIn = (lines: readonly Line[], { first, total }: Run): Line[] =>
  lines.slice(first, total).filter((line) => !line.isTotal);
const listsOfRun = (lines: readonly Line[], { first, total }: Run): List[] =>
  lines.slice(first, total + 1).map(({ list }) => list);
/** In whole units, or as printed where the paper does not say in what unit that is. */
const amountOf = ({ value, scale }: Fact): DecimalValue =>
  wholeUnits({ value, scale: scale ?? 'ones' }) ?? ZERO;

/** How far back a total is tried: this many lists, and this many totals. */
const REACH = 50;

/**
 * The rows each total is made of, the longest of them first: a total over two groups takes the
 * place of the totals of each. "Net assets", which has cash and debts beside the same companies,
 * takes no place.
 */
function runsOf(lines: readonly Line[]): Run[] {
  const adds = adderOf(lines);
  const starts: number[] = [];
  const behind: number[] = [];
  let runs: Run[] = [];
  const countOf = (run: Run): number =>
    rowsIn(lines, run).filter(({ held }) => held !== null).length;
  lines.forEach((line, index) => {
    if (lines[index - 1]?.list !== line.list) starts.push(index);
    if (!line.isTotal) return;
    const from = [...new Set([...starts.slice(-REACH), ...behind.slice(-REACH)])].toSorted(
      (a, b) => a - b,
    );
    behind.push(index + 1);
    const first = from.find((start) => start < index && adds({ first: start, total: index }));
    if (first === undefined) return;
    const run = { first, total: index };
    const inside = runs.filter(({ total }) => total > first);
    const count = countOf(run);
    if (count === 0 || (inside.length === 1 && inside.some((one) => countOf(one) >= count))) return;
    runs = [...runs.filter((one) => !inside.includes(one)), run];
  });
  return runs;
}

/** Tells whether some rows make the total under them, for the cost and for the value it prints. */
function adderOf(lines: readonly Line[]): (run: Run) => boolean {
  const sums = KEYS.map((key) => {
    let [sum, room] = [ZERO, ZERO];
    const upTo = [{ sum, room }];
    for (const { isTotal: isSum, cells } of lines) {
      const fact = isSum ? undefined : cells[key]?.fact;
      if (fact !== undefined) {
        sum = sum.plus(amountOf(fact));
        room = room.plus(halfPlaceOf(fact));
      }
      upTo.push({ sum, room });
    }
    return { key, upTo };
  });
  return ({ first, total }) => {
    const met = sums.flatMap(({ key, upTo }) => {
      const fact = lines[total]?.cells[key]?.fact;
      const [from, to] = [upTo[first], upTo[total]];
      if (fact === undefined || fact.value === null) return [];
      if (from === undefined || to === undefined) return [];
      const room = roomOf(to.room.minus(from.room).plus(halfPlaceOf(fact)));
      return [to.sum.minus(from.sum).minus(amountOf(fact)).abs().lte(room)];
    });
    return met.length > 0 && met.every((one) => one);
  };
}

/** The runs of lists all of whose companies are in one: a list is read whole or not at all. */
function wholeOnly(lines: readonly Line[], runs: readonly Run[]): Run[] {
  const isIn = (index: number): boolean =>
    runs.some(({ first, total }) => first <= index && index < total);
  const open = new Set(
    lines.flatMap(({ held, list }, index) => (held === null || isIn(index) ? [] : [list])),
  );
  const isOpen = (run: Run): boolean => listsOfRun(lines, run).some((list) => open.has(list));
  const kept = runs.filter((run) => !isOpen(run));
  if (kept.length === runs.length || open.size === 0) return [...kept];
  return wholeOnly(lines, kept);
}
