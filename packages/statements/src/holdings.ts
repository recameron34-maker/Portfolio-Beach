import { ZERO } from '@pb/calc';
import type { DecimalValue } from '@pb/calc';
import { alsoSays, figureOf, sameFigure } from './answers.js';
import { heldIn, isOfElse, sameName } from './companies.js';
import type { Held } from './companies.js';
import { detailsOf, NO_GROUPS } from './details.js';
import type { Detail } from './details.js';
import { note } from './draft.js';
import type { Draft } from './draft.js';
import { halfPlaceOf, roomOf, wholeUnits } from './facts.js';
import type { Fact } from './facts.js';
import { groupedBy } from './groups.js';
import { gap } from './reading.js';
import type { PaperHolding, ReadFigure } from './reading.js';
import { listed, shownFor } from './say.js';
import { isShare, KEYS, listsOf } from './schedules.js';
import type { Cell, Key, Line, List } from './schedules.js';
import type { Sheet } from './sheet.js';

/*
 * The schedule of investments of a fund's report: its companies with what each cost and what each
 * is worth, since when it is held, what it does and where it is. A schedule is nested, runs over
 * pages and has several rows for one company. Rows that add up to the total under them are sure.
 * Rows that do not, or that have no total, are answered with that said, for a person to look:
 * only a list whose columns are not known, or that is not of companies, is seen and not read.
 */

/** Rows and the total they make, by the places of the first of them and of the total. */
interface Run {
  first: number;
  total: number;
}

/** A company's row, or that of one of its securities, with what is open about it as a row. */
interface Entry {
  line: Line;
  held: Held;
  /** Its place among the lines, and the rows it is held against a total with. */
  index: number;
  run: Run | null;
  doubt: string | null;
}

export function readHoldings(sheet: Sheet, draft: Draft, fund: string | null): void {
  const lists = listsOf(sheet, fund);
  const lines = lists.flatMap((list) => (list.why === null ? list.lines : []));
  const adds = adderOf(lines);
  const { runs, misses } = totalled(lines, adds);
  const added = entriesIn(lines, runs);
  const entries = [...added, ...looseIn(lines, runs, misses, added)];
  const schedules = schedulesOf(lines, runs);
  const named = groupedBy(entries, ({ held }) => nameOf(held));
  const read = new Set<Run>();
  const taken: Entry[] = [];
  const holdings: { index: number; holding: PaperHolding }[] = [];
  for (const entry of entries) {
    const { line, held, index, run, doubt } = entry;
    const scheduleOf = (other: Entry): number => schedules.get(other.line.list) ?? 0;
    const others = (named.get(nameOf(held)) ?? []).filter(
      (other) =>
        other !== entry &&
        (run === null ? scheduleOf(other) !== scheduleOf(entry) : other.run !== run),
    );
    // The largest investments are often printed again on a page of their own.
    if (others.some((other) => taken.includes(other) && isSame(other.line.cells, line.cells)))
      continue;
    taken.push(entry);
    if (run !== null) read.add(run);
    const figure = (key: Key): ReadFigure =>
      figureIn(
        line.cells[key],
        others.map((other) => other.line.cells[key]),
        doubt,
      );
    holdings.push({
      index,
      holding: {
        ...held,
        cost: figure('cost'),
        value: figure('value'),
        ownership: line.owned === null ? gap() : figureOf(line.owned, 'percent'),
        ...line.details,
        sold: line.sold,
        schedule: scheduleOf(entry),
      },
    });
  }
  draft.holdings.push(
    ...holdings.toSorted((a, b) => a.index - b.index).map(({ holding }) => holding),
  );
  fillFrom(sheet, draft.holdings, fund);
  for (const run of read) checkTotal(draft, lines, run, adds(run));
  for (const { run, sums, says } of misses) {
    if (!taken.some(({ index }) => isIn(run, index))) continue;
    draft.checks.push({ name: NAME, agrees: false, says });
    keepTotals(draft, lines[run.total], sums);
  }
  noteUnread(draft, lists, new Set(taken.map(({ line }) => line.list)));
}

const nameOf = ({ company, security }: Held): string =>
  [company, security ?? ''].map(sameName).join('|');
const isIn = ({ first, total }: Run, index: number): boolean => first <= index && index < total;

/** The rows of some runs: their figures are what the totals under them are made of. */
const entriesIn = (lines: readonly Line[], runs: readonly Run[]): Entry[] =>
  runs.flatMap((run) =>
    lines.slice(run.first, run.total).flatMap((line, place): Entry[] => {
      const { held, isTotal } = line;
      return held === null || isTotal
        ? []
        : [{ line, held, index: run.first + place, run, doubt: null }];
    }),
  );

/**
 * The rows that no total holds: of lists that say what each company cost and what it is worth.
 * Whom a sure row names already is no news in them.
 */
function looseIn(
  lines: readonly Line[],
  runs: readonly Run[],
  misses: readonly Miss[],
  added: readonly Entry[],
): Entry[] {
  const given = new Set(added.map(({ held }) => sameName(held.company)));
  const sure = new Set(added.map(({ line }) => line.list));
  return lines.flatMap((line, index): Entry[] => {
    const { held, isTotal, list } = line;
    if (held === null || isTotal || runs.some((run) => isIn(run, index))) return [];
    // The largest investments on a page of their own, printed without a total.
    const isTold = list.names.every((name) => given.has(sameName(name)));
    if (isTold && !sure.has(list)) return [];
    const miss = misses.find(({ run }) => isIn(run, index));
    return [{ line, held, index, run: null, doubt: miss?.says ?? NO_TOTAL }];
  });
}
const NO_TOTAL = 'The paper prints no total to hold it against.';

/** Which lists are one schedule: those that go on from one page to the next, and those with one total. */
function schedulesOf(lines: readonly Line[], runs: readonly Run[]): Map<List, number> {
  const schedules = new Map<List, number>();
  lines.forEach(({ list }, index) => {
    if (schedules.has(list)) return;
    const before = lines[index - 1];
    const isOne =
      before !== undefined &&
      ((!before.isTotal && list.page - before.list.page < 2) ||
        runs.some((run) => isIn(run, index - 1) && isIn(run, index)));
    schedules.set(list, new Set(schedules.values()).size - (isOne ? 1 : 0));
  });
  return schedules;
}

function figureIn(
  cell: Cell | null,
  others: readonly (Cell | null)[],
  isOpen: string | null,
): ReadFigure {
  if (cell === null) return gap();
  const { fact, also, doubt } = cell;
  const rival = [also, ...others.map((other) => other?.fact ?? null)].find(
    (other) => other !== null && !sameFigure(other, fact),
  );
  const doubts = [doubt, isOpen].filter((one) => one !== null);
  return figureOf(
    { fact, doubt: doubts.length === 0 ? null : doubts.join(' ') },
    'money',
    rival ? alsoSays(fact, rival) : null,
  );
}

/** Whether two rows give the same figures. */
const isSame = (a: Line['cells'], b: Line['cells']): boolean =>
  KEYS.every((key) => {
    const [one, two] = [a[key]?.fact ?? null, b[key]?.fact ?? null];
    return one === null || two === null ? one === two : sameFigure(one, two);
  });

// What stands elsewhere in the report.

const DETAILS: readonly Detail[] = ['since', 'sector', 'place'];

/**
 * A page on the companies often says what their schedule leaves out: the sector, the place, the
 * day of the first investment, the share of the company. The first table that says it is taken.
 */
function fillFrom(sheet: Sheet, holdings: PaperHolding[], fund: string | null): void {
  const isGap = ({ value }: ReadFigure): boolean => value === null;
  const lacking = new Map<string, PaperHolding[]>();
  for (const holding of holdings) {
    if (![...DETAILS, 'ownership' as const].some((key) => isGap(holding[key]))) continue;
    const name = sameName(holding.company);
    lacking.set(name, [...(lacking.get(name) ?? []), holding]);
  }
  if (lacking.size === 0) return;
  const shares = groupedBy(
    sheet.facts.filter(isShare),
    ({ table, row }) => `${String(table)} ${String(row)}`,
  );
  sheet.tables.forEach((table, index) => {
    table.rows.forEach((row, place) => {
      if (row.who === null) return;
      const held = heldIn(row, null, fund);
      const own = typeof held === 'string' ? [] : lacking.get(sameName(held.company));
      if (own === undefined || own.length === 0) return;
      const details = detailsOf(row, NO_GROUPS, table.page, sheet);
      const [share, other] = shares.get(`${String(index)} ${String(place)}`) ?? [];
      for (const holding of own) {
        for (const key of DETAILS) if (isGap(holding[key])) holding[key] = details[key];
        if (isGap(holding.ownership) && share !== undefined && other === undefined)
          holding.ownership = figureOf({ fact: share }, 'percent');
      }
    });
  });
}

// Its totals.

/** What some rows come to beside the total under them, for the cost or for the value. */
interface Sum {
  key: Key;
  fact: Fact;
  stated: DecimalValue;
  added: DecimalValue;
  fits: boolean;
}
type Adder = (run: Run) => Sum[];

/** A total that the rows over it do not make, and what is said of that. */
interface Miss {
  run: Run;
  sums: Sum[];
  says: string;
}

function keepTotals(draft: Draft, line: Line | undefined, sums: readonly Sum[]): void {
  if (line === undefined) return;
  for (const { key, fact, added, fits } of sums) {
    const stated = figureOf({ fact }, 'money');
    const unit = wholeUnits({ value: '1', scale: fact.scale ?? 'ones' }) ?? ZERO;
    draft.totals.push({
      page: line.list.page,
      label: line.row.label.text.trim(),
      of: key,
      stated,
      added: { ...stated, value: added.div(unit).toFixed(), amount: added.toFixed(), quote: null },
      agrees: fits,
    });
  }
}

function checkTotal(draft: Draft, lines: readonly Line[], run: Run, sums: readonly Sum[]): void {
  const count = rowsIn(lines, run).length;
  const { show, unit } = shownFor(sums.map(({ fact }) => fact));
  const said = listed(sums.map(({ key, stated }) => `${show(stated)} of ${key}`));
  const makes =
    count === 1
      ? 'Its one row is the total it prints'
      : `The ${String(count)} rows add up to the total${sums.length > 1 ? 's' : ''} it prints`;
  draft.checks.push({ name: NAME, agrees: true, says: `${makes}: ${said}${unit}.` });
  keepTotals(draft, lines[run.total], sums);
}
const NAME = 'Schedule of investments';

/** "Total" on page 2 does not add up: the 3 rows over it come to 75.0 of cost, 3.0 less than it says. */
function missIn(lines: readonly Line[], run: Run, sums: readonly Sum[]): string {
  const count = rowsIn(lines, run).length;
  const { show, unit } = shownFor(sums.map(({ fact }) => fact));
  const said = sums.map(({ key, stated, added, fits }) => {
    const apart = added.minus(stated);
    const than = apart.isNegative() ? 'less than' : 'more than';
    return `${show(added)} of ${key}, ${fits ? 'as' : `${show(apart.abs())} ${than}`} the ${show(stated)} it says`;
  });
  const { list, row } = lines[run.total] ?? {};
  const label = row?.label.text.trim() ?? '';
  const rows = count === 1 ? 'the row over it comes' : `the ${String(count)} rows over it come`;
  return `${label === '' ? 'The total' : `"${label}"`} on page ${String(list?.page ?? 0)} does not add up: ${rows} to ${said.join(', and to ')}${unit}.`;
}

/** Says of the lists that were not read where they are and why: once for those that follow one another. */
function noteUnread(draft: Draft, lists: readonly List[], read: ReadonlySet<List>): void {
  const given = new Set(draft.holdings.map(({ company }) => sameName(company)));
  const isLeft = (list: List | undefined): boolean =>
    list !== undefined && !read.has(list) && !list.names.every((name) => given.has(sameName(name)));
  lists.forEach((first, index) => {
    if (!isLeft(first) || isLeft(lists[index - 1])) return;
    const next = lists.findIndex((list, place) => place > index && !isLeft(list));
    const own = lists.slice(index, next === -1 ? undefined : next);
    const why = own.find((list) => list.why !== null)?.why;
    if (why === undefined || why === null) return;
    note(
      draft,
      `The paper has a schedule of investments on page ${String(first.page)} that was seen and not read: ${why}.`,
    );
  });
}

// What its rows make.

const rowsIn = (lines: readonly Line[], { first, total }: Run): Line[] =>
  lines.slice(first, total).filter((line) => !line.isTotal);
/** In whole units, or as printed where the paper does not say in what unit that is. */
const amountOf = ({ value, scale }: Fact): DecimalValue =>
  wholeUnits({ value, scale: scale ?? 'ones' }) ?? ZERO;

/** How far back a total is tried: this many lists, and this many totals. */
const REACH = 50;

/** The rows that each total is made of, and the totals that no rows make. */
interface Totalled {
  runs: Run[];
  misses: Miss[];
}

/**
 * The rows each total is made of, the longest of them first: a total over two groups takes the
 * place of the totals of each. "Net assets", which has cash and debts beside the same companies,
 * takes no place. A total that no rows over it make is set beside those that come nearest to it.
 */
function totalled(lines: readonly Line[], adds: Adder): Totalled {
  const starts: number[] = [];
  const behind: number[] = [];
  const misses: Miss[] = [];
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
    const tried = from
      .filter((first) => first < index)
      .map((first) => ({ run: { first, total: index }, sums: adds({ first, total: index }) }));
    const made = tried.find(({ sums }) => sums.length > 0 && sums.every(({ fits }) => fits));
    if (made === undefined) {
      const near = isOfElse(line.row.label.text) ? null : nearest(tried);
      // Where a group does not add up, neither does what it is part of: that is said once.
      const isSaid = near !== null && misses.some(({ run }) => isIn(near.run, run.total));
      if (near !== null && !isSaid && countOf(near.run) > 0)
        misses.push({ ...near, says: missIn(lines, near.run, near.sums) });
      return;
    }
    const { run } = made;
    const inside = runs.filter(({ total }) => total > run.first);
    const count = countOf(run);
    if (count === 0 || (inside.length === 1 && inside.some((one) => countOf(one) >= count))) return;
    runs = [...runs.filter((one) => !inside.includes(one)), run];
  });
  return { runs, misses };
}

/** Of some rows with one total, those that come nearest to it. */
function nearest(tried: readonly { run: Run; sums: Sum[] }[]): { run: Run; sums: Sum[] } | null {
  let best: { one: { run: Run; sums: Sum[] }; apart: DecimalValue } | null = null;
  for (const one of tried) {
    if (one.sums.length === 0) return null;
    const apart = one.sums.reduce((sum, { stated, added }) => {
      const size = stated.abs().gt(added.abs()) ? stated.abs() : added.abs();
      return size.isZero() ? sum : sum.plus(stated.minus(added).abs().div(size));
    }, ZERO);
    if (best === null || apart.lt(best.apart)) best = { one, apart };
  }
  return best?.one ?? null;
}

/** What the rows of any run come to, beside what the total under them prints. */
function adderOf(lines: readonly Line[]): Adder {
  const columns = KEYS.map((key) => {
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
  return ({ first, total }) =>
    columns.flatMap(({ key, upTo }): Sum[] => {
      const fact = lines[total]?.cells[key]?.fact;
      const [from, to] = [upTo[first], upTo[total]];
      if (fact === undefined || fact.value === null) return [];
      if (from === undefined || to === undefined) return [];
      const room = roomOf(to.room.minus(from.room).plus(halfPlaceOf(fact)));
      const [stated, added] = [amountOf(fact), to.sum.minus(from.sum)];
      return [{ key, fact, stated, added, fits: added.minus(stated).abs().lte(room) }];
    });
}
