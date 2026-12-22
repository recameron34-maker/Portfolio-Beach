import { ZERO } from '@pb/calc';
import type { DecimalValue } from '@pb/calc';
import { alsoSays, figureOf, sameFigure } from './answers.js';
import {
  hasLegalForm,
  heldIn,
  isNamedIn,
  isShortOf,
  isSisterOf,
  isTotal,
  kindOfList,
  listsIn,
} from './companies.js';
import type { Before, Held } from './companies.js';
import { note } from './draft.js';
import type { Draft } from './draft.js';
import { halfPlaceOf, roomOf, wholeUnits } from './facts.js';
import type { Fact } from './facts.js';
import { groupedBy } from './groups.js';
import { isName } from './headings.js';
import type { Heading } from './headings.js';
import { gap } from './reading.js';
import type { ReadFigure } from './reading.js';
import { shownFor } from './say.js';
import type { Sheet } from './sheet.js';
import type { Row } from './tables.js';
import { plainWords } from './words.js';

/*
 * The schedule of investments of a fund's report: its companies with what each cost and what each
 * is worth. A schedule is nested, runs over pages and has several rows for one company, so it is
 * answered only when its rows add up to the total it prints, for the cost and for the value both.
 * Otherwise it was seen and not read, and the paper is the place to look.
 */

const CONCEPTS = { cost: 'fund_cost', value: 'fund_fair_value' } as const;
type Key = keyof typeof CONCEPTS;
const KEYS: readonly Key[] = ['cost', 'value'];

/** Rows of one table that are one list. */
interface List {
  page: number;
  /** The companies of its rows, one for each. */
  names: string[];
  lines: Line[];
  /** What keeps it from being read, whatever its rows add up to. */
  why: string | null;
}

/** One row: a company or one of its securities, a total, or what else the fund has. */
interface Line {
  list: List;
  isTotal: boolean;
  held: Held | null;
  cells: Record<Key, Cell | null>;
}

/** A figure of a row, the one in another column that may be meant as well, and what is open about its column. */
interface Cell {
  fact: Fact;
  also: Fact | null;
  doubt: string | null;
}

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

// Its lists.

function listsOf(sheet: Sheet, fund: string | null): List[] {
  const { facts, tables } = sheet;
  const lists: List[] = [];
  let before: Before | null = null;
  const money = facts.filter((fact) => fact.kind === 'plain' && keyOf(fact) !== null);
  for (const [index, own] of groupedBy(money, ({ table }) => table)) {
    const { rows, naming, page } = tables[index] ?? { rows: [], naming: null, page: 0 };
    const byRow = groupedBy(own, ({ row }) => rows[row]);
    const columns = { cost: columnsOf(own, 'cost', fund), value: columnsOf(own, 'value', fund) };
    const missing = KEYS.filter((key) => columns[key].length === 0);
    listsIn(rows.filter((row) => byRow.has(row))).forEach((some, place) => {
      const list: List = { page, names: [], lines: [], why: whyUnread(own, missing) };
      let last = before;
      for (const row of some) {
        const isSum = isTotal(row.label.text.trim(), fund);
        const held = isSum ? 'nobody' : heldIn(row, last, fund);
        if (held === 'unnamed') list.why ??= 'a row of it does not say whose security it is';
        else if (held !== 'nobody') {
          last = { company: held.company, section: row.section };
          list.names.push(held.company);
        }
        const cellOf = (key: Key): Cell | null => cellIn(columns[key], byRow.get(row) ?? [], fund);
        list.lines.push({
          list,
          isTotal: isSum,
          held: typeof held === 'string' ? null : held,
          cells: { cost: cellOf('cost'), value: cellOf('value') },
        });
      }
      const above = lists.at(-1);
      const kind = kindOfList({
        rows: some,
        over: [
          ...(place === 0 ? titleOver(sheet, some[0]) : []),
          ...(some[0]?.section.texts ?? []),
          ...(place === 0 && naming !== null ? [naming] : []),
        ],
        names: list.names,
        fund,
        goesOn:
          above !== undefined && page - above.page < 2 && above.lines.at(-1)?.isTotal === false,
      });
      list.why = NO_COMPANIES[kind] ?? list.why;
      // One column alone may be of anything: only the names of companies make it a schedule.
      const isNamed = kind === 'companies' && list.names.some(hasLegalForm);
      if (kind === 'others' || (missing.length > 0 && !isNamed)) return;
      before = last;
      lists.push(list);
    });
  }
  return lists;
}

const NO_COMPANIES: Partial<Record<ReturnType<typeof kindOfList>, string>> = {
  open: 'nothing says that its rows are companies',
  both: 'some of its rows are groups and no companies',
};

/** The lines of words right over a list, which its title is one of: its day and its unit may stand between. */
function titleOver({ lines }: Sheet, row: Row | undefined): string[] {
  const first = lines.findIndex(({ at }) => at === row?.at);
  const over: string[] = [];
  for (const { line, figures, prose, pieces } of lines.slice(0, Math.max(first, 0)).toReversed()) {
    if (figures || prose || line.page !== lines[first]?.line.page) break;
    over.unshift(...pieces.map(({ text }) => text));
  }
  return over;
}

/** What a column of cost or of value holds, by the name over it: a row may have a name of its own ("Cash"). */
const keyOf = ({ heading }: Fact): Key | null =>
  KEYS.find((key) => heading.name?.concept === CONCEPTS[key]) ?? null;

const isOfOtherDay = ({ prior, heading }: Fact): boolean =>
  prior !== null || heading.when === 'opening';

/** Why a schedule cannot be read without some of its columns. */
function whyUnread(facts: readonly Fact[], missing: readonly Key[]): string | null {
  if (missing.length === 0) return null;
  const isOld = missing.every((key) =>
    facts.some((fact) => keyOf(fact) === key && isOfOtherDay(fact)),
  );
  return isOld
    ? 'its figures are of another day than the paper'
    : `no column is known to give the ${missing.join(' or the ')}`;
}

/**
 * The columns that may be the fund's cost, or its value, at the end of the paper's time. "Fund
 * cost" goes before "Cost", and both before the cost to somebody else.
 */
function columnsOf(facts: readonly Fact[], key: Key, fund: string | null): number[] {
  const own = facts.filter(
    (fact) =>
      keyOf(fact) === key &&
      !isOfOtherDay(fact) &&
      fact.basis === null &&
      fact.heading.scope !== 'gp',
  );
  const ranks = groupedBy(
    own,
    ({ aside, heading }) => (aside === null ? 0 : 3) + rankOf(heading, fund),
  );
  const best = ranks.get(Math.min(...ranks.keys())) ?? [];
  return [...new Set(best.map(({ column }) => column))].toSorted((a, b) => a - b);
}

/** Whose figures a column holds: the fund's, nobody's in particular, or somebody else's. */
function rankOf(heading: Heading, fund: string | null): 0 | 1 | 2 {
  const over = besideName(heading);
  if (heading.scope === 'ours') return 2;
  if (isShortOf(over, fund) || isNamedIn(over, fund)) return 0;
  if (isSisterOf(over, fund) || isName(over)) return 2;
  return heading.scope !== null || /\bfund\b/i.test(heading.named) ? 0 : 1;
}
/** What stands over a column beside "Cost" itself. */
const besideName = ({ text, named }: Heading): string => text.replace(named, ' ').trim();

/** The figure of a row in the first of some columns, with what differs from it in the others. */
function cellIn(
  columns: readonly number[],
  facts: readonly Fact[],
  fund: string | null,
): Cell | null {
  const [fact, ...others] = columns.map((column) => facts.find((one) => one.column === column));
  if (fact === undefined) return null;
  const also = others.find((other) => other !== undefined && !sameFigure(other, fact));
  const over = besideName(fact.heading) || fact.heading.text;
  const isOfOther = rankOf(fact.heading, fund) === 2;
  return {
    fact,
    also: also ?? null,
    doubt: isOfOther ? `It stands under "${over}", and may not be the fund\u2019s own.` : null,
  };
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
