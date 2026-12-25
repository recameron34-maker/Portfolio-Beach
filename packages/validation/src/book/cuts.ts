import type { BookFinding } from '@pb/contracts';
import { contentsOf } from './contents.js';
import type { Contents } from './contents.js';
import { COUNTS_THEM } from './heading-words.js';
import type { Heading } from './headings.js';
import { oneInvestment, rowsOf, VEHICLE, YEAR } from './rows-of.js';
import { isSeveralNames } from './several-names.js';
import { titlesOf } from './sheet-facts.js';
import type { GridTable, TableColumn } from './table.js';
import type { TermLists } from './terms.js';
import { addedUp, NO_INVESTMENT_BY_CURRENCY } from './under-dates.js';

/*
 * Cuts of the book (decision 0041, D51): its figures added up by sponsor, by vehicle, by year, as every
 * track record and every review has them. By sector they were left out. By sponsor or by vehicle the
 * same table is a list of names that a record has a place for, so the names went in, "Other" among
 * them, and a count of deals went in as the name of one. A list of sponsors says something of each
 * of them; a cut says what we have with them all.
 */

/** Headings that say how many there are where small whole numbers stand under them: "Deals". */
const COUNTED =
  /^(?:count|qty|quantity|how many|deals|investments|positions|holdings|companies|assets|funds|vehicles|exits|transactions|names|(?:deal|position|company|investment) count)$/i;
/** The same, or the number a row is known by: "#", "No.". */
const COUNTED_OR_NUMBERED = /^(?:#|no|nr|nos|number)\.?$/i;
/** Nobody has more deals with one sponsor. */
const MOST_COUNTED = 60;
/** The part that a row is of all of them: "% of NAV", "NAV %", "Share of total", "Weight". */
const SHARE_OF_ALL =
  /^(?:%|pct|percent(?:age)?|share|proportion)\s*(?:of\s+)?(?:the\s+)?(?:total|nav|portfolio|book|net assets?|(?:fair |market )?value|fv|cost|invested|exposure)\b|\b(?:nav|portfolio|total)\s*(?:%|share)$|^(?:% )?weight(?:ing)?\b/i;
/** Words of a tab or a title that say the figures are cut in parts. */
const CUT =
  /\b(?:by|per)\s+(?:(?:the|each|lead)\s+)*(?:gps?|sponsors?|managers?|general partners?|vehicles?|funds?|spvs?)\b|\b(?:cuts?|breakdown|split|exposures?|concentrations?|diversification|allocations?|attribution|league table)\b|\btop\s+(?:\d+|five|ten)\b/i;
/** Rows that stand for all the others and are the name of nobody. */
const ALL_OTHERS =
  /^(?:(?:all\s+)?others?|(?:others?|various|sundry|remaining|smaller)\s+(?:sponsors?|managers?|gps?|vehicles?|funds?|positions?|names)|various|unallocated|unassigned|not allocated|rest)$/i;

/** Whether whole numbers under a heading say how many there are, and name none of them. */
export function isHowMany({ text }: Heading, contents: Contents | undefined): boolean {
  if (contents === undefined || contents.numbers === 0) return false;
  const { filled, numbers, counting, texts } = contents;
  if (numbers < filled || ![...texts].every((said) => /^\d{1,4}$/.test(said))) return false;
  if (COUNTS_THEM.test(text) || COUNTED.test(text.trim())) return true;
  if (!COUNTED_OR_NUMBERED.test(text.trim()) || counting) return false;
  return texts.size < filled || [...texts].every((said) => Number(said) <= MOST_COUNTED);
}

/** A title that speaks of co-investments, and names no vehicle that is called after them. */
const OF_CO_INVESTMENTS = /\bco[- ]?investments\b(?! (?:[ivx]+|\d|fund)\b(?![-/])|,? l\.?p\b)/i;

/**
 * Whether a list by sponsor fund adds up what was bought beside each fund: a title speaks of
 * co-investments, and a column says how many there are. What they are worth is no value of ours in
 * the fund.
 */
export function isBesideFunds(table: GridTable, titles: readonly string[]): boolean {
  if (!titles.some((title) => OF_CO_INVESTMENTS.test(title))) return false;
  const contents = contentsOf(table);
  return table.columns.some(({ heading, index }) => isHowMany(heading, contents.get(index)));
}

/** "1 fund", "3 of our vehicles", "two companies". */
const COUNT_OF_THEM =
  /^(?:\d{1,3}|one|two|three|four|five|six|seven|eight|nine|ten|several|various) (?:of (?:our|the) )?(?:funds?|vehicles?|spvs?|compan(?:y|ies)|investments?|deals?|sponsors?|managers?|clients?|investors?)$/i;
/** Whether the cells of a column say how many hold something, where a name would say who: "2 funds". */
export const areCounted = ({ texts }: Contents): boolean =>
  texts.size > 0 && [...texts].every((text) => COUNT_OF_THEM.test(text));

/**
 * Whether a column has the names of all that each row adds up, which say as much as their number
 * does: most of its cells list several, or some do behind a column with a word of its own on each
 * row. One line for two companies on a list of them is left out alone.
 */
export function listsAddedUp(table: GridTable, { index }: TableColumn): boolean {
  const contents = contentsOf(table);
  const names = [...(contents.get(index)?.texts ?? [])];
  const several = names.filter(isSeveralNames).length;
  if (several === 0 || several * 2 > names.length) return several > 0;
  return table.columns.some((column) => {
    const { filled = 0, texts = new Set<string>() } = contents.get(column.index) ?? {};
    return column.index < index && texts.size === filled && filled >= names.length;
  });
}

/** What a table would be read as if it is no cut. */
export interface Guess {
  /** The columns that name what a row is of. */
  names: readonly TableColumn[];
  /** Whether a record says anything of a row but its name. */
  saysMore: boolean;
}

/**
 * Why a table is a cut of the book and holds no record, or null when its rows can be some. `figures`
 * are its columns with an amount of an investment; `guess` is null when nothing fits it.
 */
export function cutOfBook(
  table: GridTable,
  figures: readonly TableColumn[],
  guess: Guess | null,
  lists: TermLists,
  fileName: string,
): BookFinding | null {
  if (figures.length === 0) return null;
  const contents = contentsOf(table);
  const others = table.columns.filter((column) => !figures.includes(column));
  const beside = others.filter(
    (column) =>
      !isHowMany(column.heading, contents.get(column.index)) && !listsAddedUp(table, column),
  );
  const rows = rowsOf(table, beside, lists);
  if (rows?.is === 'currencies') return NO_INVESTMENT_BY_CURRENCY;
  if (rows?.is !== 'sums') return null;
  // Under the name of one company, a row for each vehicle is what each of them holds of it, and a
  // row for each year is what it was worth then.
  const isOfOne = rows.first === VEHICLE || rows.first === YEAR;
  if (isOfOne && oneInvestment(table, fileName) !== null) return null;
  if (guess === null) return addedUp(rows.by);
  // Figures by year that nobody's name stands beside are of the deals that are counted there.
  if (guess.names.length === 0) return beside.length < others.length ? addedUp(rows.by) : null;
  if (guess.saysMore) return null;
  const isCut =
    beside.length < others.length ||
    others.some(({ heading }) => SHARE_OF_ALL.test(heading.text.trim())) ||
    [table.grid.name, ...titlesOf(table)].some((text) => CUT.test(text)) ||
    guess.names.some(({ index }) =>
      [...(contents.get(index)?.texts ?? [])].some((text) => ALL_OTHERS.test(text.trim())),
    );
  return isCut ? addedUp(rows.by) : null;
}
