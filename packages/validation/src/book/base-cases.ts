import type { BookFinding } from '@pb/contracts';
import { cellReference, columnLetters } from '@pb/xlsx';
import { contentsOf } from './contents.js';
import { factsPage, recognizePage } from './facts-page.js';
import type { FactsPage, PageRead } from './facts-page.js';
import { wordsAround } from './figures.js';
import type { Words } from './figures.js';
import { fieldsOfHeading, readHeading } from './headings.js';
import type { FileNames } from './names.js';
import { areCases, isBaseCase, isOtherCase } from './plan-words.js';
import type { BookCell } from './reading.js';
import { recognize } from './recognize.js';
import type { Recognition, SheetContext } from './recognize.js';
import { listed, say } from './say.js';
import type { GridTable, TableColumn } from './table.js';

/*
 * The base case of an investment where it is no list of cases (decision 0041, D51): the page of
 * returns that went to the committee, with a column for each case or for the one, and what the
 * company was planned to earn, with a column for each year. What was planned is no result of the
 * company, and this portal keeps it all the same: as the base case, and as nothing else.
 */

/** What an investment was made on, as a title, a tab or a heading calls it. */
const A_CASE =
  /\bbase[- ]?cases?\b|\b(?:ic|investment|sponsor|underwriting|underwritten|approved|acquisition|entry) (?:base[- ])?cases?\b|\bunderwriting (?:plans?|models?|projections?|figures|numbers)\b|^underwriting$/i;
/** What came true stands beside it, or another plan does, and nothing says which figure is which. */
const COMPARED =
  /\b(?:actuals?|versus|vs|against|compar(?:e|ed|ison)|variances?|track(?:ed|er|ing)?|now|today|latest|budgets?|reforecast)\b|\bv\.? /i;

/** The words around a table that name the base case and nothing beside it, the first of them. */
function caseNamed(table: GridTable, { fileName, only }: SheetContext): Words | null {
  const words = wordsAround(table, fileName, only);
  if (words.some(({ text }) => COMPARED.test(text) || isOtherCase(text))) return null;
  return words.find(({ text }) => A_CASE.test(text)) ?? null;
}

/** The day it was approved is the day of the case. */
const APPROVED =
  /^(?:approved(?: on| by ic| at ic)?|date approved|(?:ic |committee )?approval(?: date)?|(?:ic|investment committee|committee)(?: date| meeting| approval)?)$/i;

/* ---- By year ---- */

/** The figures of a year of a base case. */
const BY_YEAR: ReadonlySet<string> = new Set(['revenueLtm', 'ebitdaLtm', 'netDebt']);

export interface CaseByYear {
  table: GridTable;
  context: SheetContext;
}

/**
 * A table with a base case by year, ready to be read as one, or null when nothing says that it
 * is. Every year of it is planned, so "2027E" is a year like "2027". Where one of them is said to
 * be actual it is an account with a plan behind it, and nothing here.
 */
export function caseByYear(table: GridTable, context: SheetContext): CaseByYear | null {
  const isSaid = context.kind === 'base_case_year';
  if (!isSaid && (context.kind !== undefined || caseNamed(table, context) === null)) return null;
  const isActual = ({ heading: { text, period } }: TableColumn): boolean =>
    period !== null && /\bactuals?\b|\d\d ?\(?a\b/i.test(text);
  if (table.columns.some(isActual)) return null;
  const contents = contentsOf(table);
  const givesDay = ({ heading }: TableColumn): boolean =>
    fieldsOfHeading('base_case_year', heading).some(({ field }) => field === 'caseDate');
  const hasDay = table.columns.some(givesDay);
  const columns = table.columns.map((column): TableColumn => {
    const { heading, index } = column;
    if (heading.period !== null) {
      const flags = [...heading.flags].filter((flag) => flag !== 'forecast' && flag !== 'estimate');
      return { ...column, heading: { ...heading, flags: new Set(flags) } };
    }
    const isDay = (contents.get(index)?.dates ?? 0) > 0 && APPROVED.test(heading.text.trim());
    if (hasDay || !isDay) return column;
    return { ...column, heading: { ...readHeading('Case date'), text: heading.text } };
  });
  return { table: { ...table, columns }, context: { ...context, kind: 'base_case_year' } };
}

/** Whether what was read of such a table is a base case: a figure of one stands under its years. */
export const isCaseByYear = ({ use, columns }: Recognition): boolean =>
  use && columns.some(({ field }) => field !== null && BY_YEAR.has(field));

/* ---- Its returns ---- */

const NOTHING: BookCell = { text: '', kind: 'empty', percent: false };

/** Whether some columns give what a base case keeps: the exit, and what comes back by then. */
function areOfCase({ columns, use }: Recognition): boolean {
  const has = (field: string): boolean => columns.some((one) => one.field === field);
  return use && has('plannedExit') && ['moic', 'irr', 'exitMultiple'].filter(has).length >= 2;
}

/**
 * Reads a list with a row for each case of one investment: "Base | 2030-12-31 | 10.0x | 2.3x". The
 * rows of the other cases are left out by the column that names them, whatever stands over it.
 */
export function recognizeCases(table: GridTable, context: SheetContext): Recognition | null {
  if (context.kind !== undefined) return null;
  const contents = contentsOf(table);
  if (!table.columns.some(({ index }) => areCases(contents.get(index)?.texts ?? new Set())))
    return null;
  const words = wordsAround(table, context.fileName, context.only);
  if (words.some(({ text }) => COMPARED.test(text))) return null;
  const read = recognize(table, { ...context, kind: 'base_case' });
  return areOfCase(read) ? read : null;
}

/** A label or a title with the day of a case: "Case date", "Date of the base case". */
const A_CASE_DAY = /\bcase date\b|\bdate of (?:the )?(?:[a-z]+ )?case\b/i;

/** A page of labels read as a base case, where something on it says that it is one. */
export function casePage(
  page: FactsPage,
  context: SheetContext,
  names: FileNames,
  how: { isOver: boolean; isNamed: boolean },
): PageRead | null {
  if (context.kind !== undefined) return null;
  const { table, row, otherCases } = page;
  const isBase = otherCases !== undefined;
  const words = wordsAround(table, context.fileName, context.only).map(({ text }) => text);
  const isDated = [...words, ...row.columns.map(({ heading }) => heading.text)].some((text) =>
    A_CASE_DAY.test(text),
  );
  const isOther = words.some((text) => COMPARED.test(text) || (!isBase && isOtherCase(text)));
  if (isOther || !(isBase || isDated || caseNamed(table, context) !== null)) return null;
  const read = recognizePage(page, { ...context, kind: 'base_case' }, names, how);
  if (read === null || !areOfCase(read.recognition)) return null;
  const { recognition } = read;
  const notes = [...(recognition.notes ?? []), ...(isBase ? [otherCases] : [])];
  return { ...read, recognition: { ...recognition, notes } };
}

/** The words over the columns of a page, where they name a case each. */
interface CasesOver {
  row: number;
  others: { index: number; text: string }[];
}

/** So many rows from its top a sheet has the words over its columns. */
const OVER_COLUMNS = 12;
/** The row with a case over each column, one of them the base case: "Downside | Base | Upside". */
function casesOver({ grid, top, end }: GridTable): CasesOver | null {
  for (let row = top; row < Math.min(end, top + OVER_COLUMNS); row += 1) {
    const cases = (grid.rows[row] ?? []).flatMap(({ kind, text }, index) =>
      kind === 'text' && (isBaseCase(text) || isOtherCase(text)) ? [{ index, text }] : [],
    );
    if (cases.length < 2) continue;
    const others = cases.filter(({ text }) => !isBaseCase(text));
    return others.length === cases.length - 1 ? { row, others } : null;
  }
  return null;
}

/**
 * The column of the base case as a page of its own, where one stands for each case: "Downside |
 * Base | Upside". The others are named and left alone, because the portal keeps none of them.
 */
export function pageOfBaseCase(table: GridTable): FactsPage | null {
  const over = casesOver(table);
  if (over === null) return null;
  const left = new Set(over.others.map(({ index }) => index));
  const rows = table.grid.rows.map((cells, row) =>
    cells.map((cell, index) => (row >= over.row && left.has(index) ? NOTHING : cell)),
  );
  const page = factsPage({ ...table.grid, name: table.name, rows });
  return page === null ? null : { ...page, otherCases: sayOthers(over) };
}

const sayOthers = ({ row, others }: CasesOver): BookFinding => {
  const which = listed(others.map(({ index, text }) => `${columnLetters(index)} "${text.trim()}"`));
  const [isOne, first] = [others.length === 1, others[0]?.index ?? 0];
  return say(
    'other_cases',
    'note',
    `The case${isOne ? '' : 's'} in column${isOne ? '' : 's'} ${which} ${isOne ? 'is' : 'are'} not read: the portal keeps the base case of an investment, and no other.`,
    null,
    cellReference({ row, column: first }),
  );
};
