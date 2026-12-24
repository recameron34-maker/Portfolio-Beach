import { sameFigure } from './answers.js';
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
import { cameBack, detailsOf, groupsOf, NO_GROUPS } from './details.js';
import type { Details } from './details.js';
import type { Fact } from './facts.js';
import { groupedBy } from './groups.js';
import { isName } from './headings.js';
import type { Heading } from './headings.js';
import type { Sheet } from './sheet.js';
import type { Row, Table } from './tables.js';

/*
 * The lists of a fund's report that set a cost and a value beside each row, where they are of
 * companies: whom each row is about, and which of several columns is the fund's own at the end of
 * the period. What keeps one from being read is said with it.
 */

const CONCEPTS = { cost: 'fund_cost', value: 'fund_fair_value' } as const;
export type Key = keyof typeof CONCEPTS;
export const KEYS: readonly Key[] = ['cost', 'value'];

/** Rows of one table that are one list. */
export interface List {
  page: number;
  lines: Line[];
  /** The companies of its rows, one for each. */
  names: string[];
  /** The last company named in it, for the securities the next page goes on with. */
  last: Before | null;
  /** What keeps it from being read, whatever its rows add up to. */
  why: string | null;
}

/** One row: a company or one of its securities, a total, or what else the fund has. */
export interface Line {
  list: List;
  row: Row;
  isTotal: boolean;
  held: Held | null;
  cells: Record<Key, Cell | null>;
  /** How much of the company is the fund's, where a column says it. */
  owned: Cell | null;
  /** Since when the fund holds it, what it does and where it is. */
  details: Details;
  /** The fund has sold it. */
  sold: boolean;
}

/** A figure of a row, the one in another column that may be meant as well, and what is open about its column. */
export interface Cell {
  fact: Fact;
  also: Fact | null;
  doubt: string | null;
}

export function listsOf(sheet: Sheet, fund: string | null): List[] {
  const lists: List[] = [];
  const money = sheet.facts.filter((fact) => fact.kind === 'plain' && keyOf(fact) !== null);
  const shares = groupedBy(sheet.facts.filter(isShare), ({ table }) => table);
  for (const [index, facts] of groupedBy(money, ({ table }) => table)) {
    const table = sheet.tables[index];
    if (table === undefined) continue;
    const byRow = groupedBy(facts, ({ row }) => table.rows[row]);
    const owned = groupedBy(shares.get(index) ?? [], ({ row }) => table.rows[row]);
    const parts = listsIn(table.rows.filter((row) => byRow.has(row)));
    parts.forEach((rows, place) => {
      const [first] = rows;
      const over =
        place === 0
          ? [...wordsOver(sheet, first), ...(first?.section.texts ?? []), table.naming ?? '']
          : (first?.section.texts ?? []);
      const before = lists.at(-1) ?? null;
      const list = listOf({ sheet, table, rows, facts, byRow, owned, over, before, fund });
      if (list !== null) lists.push(list);
    });
  }
  return lists;
}

interface ListInput {
  sheet: Sheet;
  table: Table;
  rows: readonly Row[];
  /** The figures of the whole table that are a cost or a value, and those of each row. */
  facts: readonly Fact[];
  byRow: ReadonlyMap<Row | undefined, readonly Fact[]>;
  /** How much of each company is the fund's, by its row. */
  owned: ReadonlyMap<Row | undefined, readonly Fact[]>;
  /** What stands over it and over its names, the nearest last. */
  over: readonly string[];
  /** The list of companies before it. */
  before: List | null;
  fund: string | null;
}

function listOf(input: ListInput): List | null {
  const { sheet, table, rows, facts, byRow, owned, over, before, fund } = input;
  const columns = { cost: columnsOf(facts, 'cost', fund), value: columnsOf(facts, 'value', fund) };
  const missing = KEYS.filter((key) => columns[key].length === 0);
  const list: List = {
    page: table.page,
    lines: [],
    names: [],
    last: before?.last ?? null,
    why: whyUnread(facts, missing),
  };
  const share = over.find((text) => OF_ONE.test(text)) ?? null;
  const isSumOf = ({ label }: Row): boolean => isTotal(label.text.trim(), fund);
  const groups = groupsOf(rows, isSumOf);
  const shares = bestOf([...owned.values()].flat(), fund);
  for (const [place, row] of rows.entries()) {
    const isSum = isSumOf(row);
    const held = isSum ? 'nobody' : heldIn(row, list.last, fund);
    if (held === 'unnamed') list.why ??= 'a row of it does not say whose security it is';
    else if (held !== 'nobody') {
      list.last = { company: held.company, section: row.section };
      list.names.push(held.company);
    }
    const cellOf = (key: Key): Cell | null =>
      cellIn(columns[key], byRow.get(row) ?? [], { share, fund });
    list.lines.push({
      list,
      row,
      isTotal: isSum,
      held: typeof held === 'string' ? null : held,
      cells: { cost: cellOf('cost'), value: cellOf('value') },
      owned: cellIn(shares, owned.get(row) ?? [], { share: null, fund }),
      details: detailsOf(row, groups[place] ?? NO_GROUPS, table.page, sheet),
      sold: groups[place]?.sold === true || cameBack(row, cellOf('value')),
    });
  }
  const goesOn =
    before !== null && list.page - before.page < 2 && before.lines.at(-1)?.isTotal === false;
  const kind = kindOfList({ rows, over, names: list.names, fund, goesOn });
  // One column alone may be of anything: only the names of companies make it a schedule.
  const isNamed = kind === 'companies' && list.names.some(hasLegalForm);
  if (kind === 'others' || (missing.length > 0 && !isNamed)) return null;
  // The name nearest to it is whose it is: a report may print this fund's over every page.
  const named = over.findLast((text) => isNamedIn(text, fund) || isSisterOf(text, fund));
  if (named !== undefined && isSisterOf(named, fund))
    list.why = `it is of another fund, "${named}"`;
  else if (kind !== 'companies') list.why = NO_COMPANIES[kind];
  return list;
}

const NO_COMPANIES = {
  open: 'nothing says that its rows are companies',
  both: 'some of its rows are groups and no companies',
};

/** "Your share of the portfolio", "Look-through schedule": one investor's part of what the fund holds. */
const OF_ONE =
  /\blook[ -]?through\b|\bpro[ -]?rata\b|\b(?:your|our) (?:share|portion|interest|allocation|investments?)\b|\b(?:investor|partner|member|lp)['\u2019]?s?['\u2019]? share\b/i;

/** The lines of words right over a list, which its title is one of: its day and its unit may stand between. */
function wordsOver({ lines }: Sheet, row: Row | undefined): string[] {
  const first = lines.findIndex(({ at }) => at === row?.at);
  const over: string[] = [];
  for (const { line, figures, prose, pieces } of lines.slice(0, Math.max(first, 0)).toReversed()) {
    if (figures || prose || line.page !== lines[first]?.line.page) break;
    over.unshift(...pieces.map(({ text }) => text));
  }
  return over;
}

// Its columns.

/** What a column of cost or of value holds, by the name over it: a row may have a name of its own ("Cash"). */
const keyOf = ({ heading }: Fact): Key | null =>
  KEYS.find((key) => heading.name?.concept === CONCEPTS[key]) ?? null;

/** "Fund ownership 62.0%" at the end of the paper's time, and not on the day of the deal or by plan. */
export const isShare = (fact: Fact): boolean =>
  fact.kind === 'percent' &&
  fact.heading.name?.concept === 'ownership' &&
  fact.basis === null &&
  !isOfOtherDay(fact);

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
    (fact) => keyOf(fact) === key && !isOfOtherDay(fact) && fact.basis === null,
  );
  return bestOf(
    own.filter(({ heading }) => heading.scope !== 'gp'),
    fund,
  );
}
/** The columns of some figures that are most likely the fund's own. */
function bestOf(facts: readonly Fact[], fund: string | null): number[] {
  const ranks = groupedBy(
    facts,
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
  { share, fund }: { share: string | null; fund: string | null },
): Cell | null {
  const [fact, ...others] = columns.map((column) => facts.find((one) => one.column === column));
  if (fact === undefined) return null;
  const also = others.find((other) => other !== undefined && !sameFigure(other, fact));
  const isOfOther = rankOf(fact.heading, fund) === 2;
  const under = isOfOther ? besideName(fact.heading) || fact.heading.text : share;
  return {
    fact,
    also: also ?? null,
    doubt:
      under === null ? null : `It stands under "${under}", and may not be the fund\u2019s own.`,
  };
}
