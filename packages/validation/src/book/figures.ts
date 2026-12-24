import type { BookKind } from '@pb/contracts';
import { isMeasure, isMoney } from './columns.js';
import { FLAG_REASONS, OF_ONE_PERIOD, OF_OUR_HOLDING } from './heading-words.js';
import { datesAmong, fieldsOfHeading, headingKey, piecesOf, readHeading } from './headings.js';
import type { Heading } from './headings.js';
import { BOOK_KIND_ORDER, bookField } from './kinds.js';
import { isTakenBack } from './not-made.js';
import { inSentence } from './say.js';
import { tabAndFile } from './sheet-facts.js';
import { titlesOver } from './table.js';
import type { GridTable, TableColumn } from './table.js';

/*
 * What the figures of a sheet are when the heading over them is only a date (decision 0041, D7).
 * The words for it then stand over the names, in a title, on the tab or in the file's name, and
 * the same list of words is looked in as for any heading.
 */

/** The kinds whose figures are of a day, the ones most often kept over time first. */
export const DATED_KINDS = [
  'quarter',
  'mark',
  'statement',
  'holding',
  'commitment',
] as const satisfies readonly BookKind[];

/** Figures over a period, which the record keeps for twelve months. */
export const OVER_A_YEAR: ReadonlySet<string> = new Set(['revenueLtm', 'ebitdaLtm']);

export type Named =
  | { is: 'figure'; heading: Heading; label: string }
  /** Money that moved, or was promised, over a period: it is recorded on its own day. */
  | { is: 'moved'; what: 'cash flows' | 'commitments' }
  | { is: 'left out'; reason: string };

/** Some words in the form headings share. */
export const keysOf = (words: string): ReadonlySet<string> =>
  new Set(words.split('|').map(headingKey));
const FLOWS = keysOf(
  'cash flow|net cash flow|contribution|capital contribution|distribution|capital distribution|' +
    'capital call|call|drawdown|contribution and distribution|capital activity|capital called|' +
    'called capital|called|distributed|proceeds|net contribution|net distribution|fund flow|' +
    'investment activity|call and distribution|capital call and distribution',
);
const PROMISES = keysOf(
  'commitment|new commitment|commitment made|capital commitment|re-up|reup|re-up commitment',
);
/** Words that only sum up, and so say nothing of what is summed. */
const SAYS_NOTHING = keysOf('total|weight|age|rank|line|number|growth');

/** What one heading says a figure is, or null when it names none. */
export function figureOf(heading: Heading): Named | null {
  if ([heading.core, heading.key].some((key) => FLOWS.has(key)))
    return { is: 'moved', what: 'cash flows' };
  if ([heading.core, heading.key].some((key) => PROMISES.has(key)))
    return { is: 'moved', what: 'commitments' };
  if (SAYS_NOTHING.has(heading.core)) return null;
  let reason: string | null = null;
  for (const kind of DATED_KINDS) {
    for (const match of fieldsOfHeading(kind, heading)) {
      const field = match.field === null ? undefined : bookField(kind, match.field);
      // "Contributions by quarter" are cash flows added up, whoever looks for them.
      const isFlow =
        match.pieced === true && /^(?:contributions|distributions)/.test(match.field ?? '');
      if (match.reason === OF_ONE_PERIOD || isFlow) return { is: 'moved', what: 'cash flows' };
      if (match.reason === OF_OUR_HOLDING) continue;
      if (field === undefined) reason ??= match.reason ?? null;
      else if (match.strength === 'near') continue;
      else if (field.type === 'multiple' || field.type === 'percent')
        reason ??=
          field.key === 'ownership'
            ? 'the ownership is recorded with the cost and the value of an investment, and here it stands alone'
            : `the ${inSentence(field.label)} is worked out from the values and the cash flows`;
      else if (isMoney(field) && (match.strength === 'strong' || OVER_A_YEAR.has(field.key)))
        return { is: 'figure', heading, label: inSentence(field.label) };
    }
  }
  return reason === null ? null : { is: 'left out', reason };
}

/** Whether a figure is money that moved, as each payment on a day of its own is: "Distributions received". */
export const isPaid = (heading: Heading): boolean =>
  fieldsOfHeading('cash_flow', heading).some(
    ({ field, strength }) =>
      strength === 'strong' && (field === 'contribution' || field === 'distribution'),
  );

/** Whether a figure is what a company has in the bank, which "Cash" is on a list of figures: "Cash balance". */
export const isCashHeld = (heading: Heading): boolean =>
  fieldsOfHeading('quarter', heading).some(
    ({ field, strength }) => strength === 'strong' && field === 'cash',
  );

/** Whether a heading is over amounts, shares or multiples, and not over years or numbers of something. */
export const isOfFigures = (heading: Heading): boolean =>
  BOOK_KIND_ORDER.some((kind) =>
    fieldsOfHeading(kind, heading).some(({ field }) => {
      const found = field === null ? undefined : bookField(kind, field);
      return found !== undefined && (isMoney(found) || isMeasure(found));
    }),
  );

const LONGEST_PHRASE = 5;
/** Words over several dates that say which of them is meant, and nothing of the figure. */
const WHICH_DATE = /^(?:current|latest|prior|previous)$/i;
/** Costs that are expenses: those of a deal or of a fund, and not what an investment cost. */
const ARE_EXPENSES =
  /\b(?:(?:transaction|legal|advis[eo]r|advisory|professional|diligence|operating|running|organi[sz]ation(?:al)?|set-?up|formation|financing|audit|admin(?:istration)?|tax|insurance|travel|partnership|broken[ -]deal) costs?|(?:deal|fund|closing|holding|exit) costs)\b/i;
/** What a line of words says the figures are; null when it names none, or more than one. */
function figureIn(text: string): Named | null {
  const words = piecesOf(text).flatMap(({ word }) => (WHICH_DATE.test(word) ? [] : [word]));
  for (const { at, length } of datesAmong(words).reverse()) words.splice(at, length);
  const found = new Map<string, Named>();
  for (let at = 0; at < words.length; at += 1) {
    for (let length = Math.min(LONGEST_PHRASE, words.length - at); length > 0; length -= 1) {
      const named = figureOf(readHeading(words.slice(at, at + length).join(' ')));
      if (named === null) continue;
      // "Approved, not funded" names nothing that was funded.
      if (isTakenBack(words, at)) break;
      found.set(
        named.is === 'figure' ? named.label : named.is === 'moved' ? named.what : named.reason,
        named,
      );
      at += length - 1;
      break;
    }
  }
  const [only] = found.values();
  if (found.size !== 1 || only === undefined) return null;
  const isCost = only.is === 'figure' && only.label === 'cost';
  return isCost && ARE_EXPENSES.test(text)
    ? {
        is: 'left out',
        reason: 'costs of a deal or of a fund are expenses, and no cost of an investment',
      }
    : only;
}

/** A line of words around a table, and where it stands. */
export interface Words {
  text: string;
  from: string;
  /** A tab or a file is named in a hurry: what only its name says is worth a look. */
  loose: boolean;
}

/** The words around a table that say what its figures are: its titles, its tab, and its file when it is the only sheet. */
export function wordsAround(table: GridTable, fileName: string, only: boolean): Words[] {
  const words = titlesOver(table)
    .flat()
    .flatMap(({ cell: { kind, text }, at }): Words[] =>
      kind === 'text' ? [{ text, from: `the title in ${at}`, loose: false }] : [],
    );
  for (const { text, from, where } of tabAndFile(table, fileName))
    if (where === 'sheet' || only) words.push({ text, from, loose: true });
  return words;
}

/** What a deal is shared out in, among the vehicles or the clients: "Allocations". */
const SHARED_OUT = /\ballocat(?:ions?|ed)\b/i;
/** What is shared out besides deals: what a portfolio is made of, and what is borne or earned. */
const NO_DEALS =
  /\b(?:portfolio|asset|target|sector|expenses?|costs?|fees?|income|gains?|profits?|loss(?:es)?|tax(?:es)?|interest|carry|returns?)\b/i;
/** Whether some words say that deals are shared out: the amounts are what each is to put in. */
export const sharesOut = (text: string): boolean => SHARED_OUT.test(text) && !NO_DEALS.test(text);

/** The first of some lines that says what the figures are, with where it stands. */
export function figureAround(words: readonly Words[]): { named: Named; from: Words } | null {
  for (const from of words) {
    const named = figureIn(from.text);
    if (named !== null) return { named, from };
  }
  return null;
}

/* ---- How long a figure is of ---- */

const A_YEAR =
  /^(?:(?:fy|cy|fiscal|calendar|full|years?|twelve|12)\b.*|(?:fy|cy)?\s?'?\d{2}(?:\d{2})?[abefp]?)$/i;
const TWELVE_MONTHS = /\b(?:twelve|12) months?\b/i;

/** Whether some words say a figure is of the last twelve months. */
export const saysLtm = (text: string): boolean =>
  headingKey(text).split(' ').includes('ltm') || TWELVE_MONTHS.test(text);

/** Whether a heading over a figure, or a cell with its period, is of twelve months: a year, or the last twelve. */
export function isOfAYear(text: string): boolean {
  if (saysLtm(text)) return true;
  return datesAmong(piecesOf(text).map(({ word }) => word)).some((date) => A_YEAR.test(date.text));
}

/* ---- Headings that are only a date ---- */

const BESIDE_A_DAY = keysOf(
  'as of|as|ltm|quarter|period|year|month|end|actual|fiscal|fy|cy|calendar|full|reported|audited|unaudited|final|restated|' +
    'current|current quarter|latest|preliminary|prelim|provisional|draft',
);
/** Whether a heading holds a date and nothing that says what stands under it. */
export const isOnlyDay = ({ core, period }: Heading): boolean =>
  period !== null && core.split(' ').every((word) => word === '' || BESIDE_A_DAY.has(word));

/**
 * Why a heading's figures are not the ones on record whatever they are: a forecast, a change; or
 * null. "Prior quarter (June 30, 2026)" names a day like any other.
 */
export function whyNotOnRecord(heading: Heading): string | null {
  for (const flag of heading.flags) {
    if (flag === 'local' || flag === 'base') continue;
    if (flag !== 'earlier' || !isOnlyDay(heading)) return FLAG_REASONS[flag];
  }
  return null;
}

export const SAME_DAY = 'it ends on the same day as a column that covers the whole year';

/** The columns with a date that can be read, and why the others are not. */
export function datedColumns(columns: readonly TableColumn[]): {
  kept: TableColumn[];
  reasons: Map<TableColumn, string>;
} {
  const reasons = new Map<TableColumn, string>();
  const dated = columns.filter(({ heading }) => heading.period !== null);
  for (const column of dated) {
    const why = whyNotOnRecord(column.heading);
    if (why !== null) reasons.set(column, why);
  }
  // A year and its last quarter end on one day; the year says what the record keeps.
  const years = dated.filter(
    (column) => !reasons.has(column) && isOnlyDay(column.heading) && isOfAYear(column.heading.text),
  );
  for (const column of dated) {
    if (reasons.has(column) || years.includes(column) || !isOnlyDay(column.heading)) continue;
    if (years.some(({ heading }) => heading.period === column.heading.period))
      reasons.set(column, SAME_DAY);
  }
  return { kept: dated.filter((column) => !reasons.has(column)), reasons };
}
