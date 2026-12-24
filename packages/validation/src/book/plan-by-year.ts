import type { BookFinding, BookSheet } from '@pb/contracts';
import { apartFrom, isOfWhich, isTotal } from './across-parts.js';
import type { Named } from './across-parts.js';
import { fieldsOfHeading } from './headings.js';
import type { Heading } from './headings.js';
import { isOtherCase } from './plan-words.js';
import type { BookCell } from './reading.js';
import { listed, say } from './say.js';
import { GROUPED_BY, groupedBy } from './sections.js';
import type { GridTable } from './table.js';
import type { TermLists } from './terms.js';
import { isValue } from './unfold.js';
import { OF_A_PLAN } from './wide.js';

/*
 * A plan of commitments with a column for each year (decision 0041, D51). It is kept as one figure
 * for each vehicle and year. Where its rows are the parts of one plan, a strategy or a fund on
 * each, the line that adds them up is the plan, and the title or a person says whose it is. And
 * where the words over a year say that it is done, what was committed in it is no plan.
 */

/* ---- The years ---- */

const NOT_YET = /\b(?:not|yet to|still to|to be|to come|remaining)\b/i;
const DONE =
  /\b(?:actuals?|done|signed|made|closed|committed|completed|achieved|to date|ytd|histor(?:y|ic(?:al)?)|past)\b|\d\d ?\(?a\b/i;
const MEANT =
  /\b(?:plan(?:ned|s)?|budget(?:ed)?|forecast|target(?:ed)?|expected|projected|projections?|outlook|proposed|approved|estimated?|pacing)\b|\d\d ?\(?[befp]\b/i;

/** What some words over a year say of it: that it is done, or that it is planned; null where neither. */
export function saysOfYear(text: string): 'done' | 'planned' | null {
  if (NOT_YET.test(text)) return 'planned';
  const [isDone, isMeant] = [DONE.test(text), MEANT.test(text)];
  if (isDone === isMeant) return null;
  return isDone ? 'done' : 'planned';
}

/** Whether a title says that a plan has years of both kinds: "Commitments, actual and planned". */
export const saysBoth = (text: string): boolean =>
  !NOT_YET.test(text) && /\bactuals?\b/i.test(text) && MEANT.test(text);

/** Whether some words over years say nothing but that: "Actual", "Approved", "Plan". */
export const areOfYears = (over: readonly string[]): boolean =>
  over.length > 0 && over.every((text) => saysOfYear(text) !== null);

/* ---- The rows ---- */

/** What the figures of a whole plan are called, where one line gives them. */
const THE_PLAN =
  /^(?:(?:new|planned|total|annual|yearly|target(?:ed)?|expected|approved|budgeted|fund|primary|our|the) )*(?:commitments?|commitment (?:plan|pace|pacing|budget|target)|pacing(?: plan)?|pace|plan|planned|budget|target|to commit)(?: (?:planned|per year|a year|p\.?a\.?|in the year|for the year))?$/i;

const isOfPlan = (label: string): boolean => THE_PLAN.test(label.replace(/:$/, '').trim());

/** The rows of such a plan. */
export interface PlanRows {
  /** The rows with a figure under a year, zero-based, in order. */
  rows: readonly number[];
  label: (row: number) => string;
  /** All the words of a row beside its figures: "Buyout" and "New commitments". */
  words: (row: number) => readonly string[];
  /** The cell of a row under each of the years. */
  cells: (row: number) => readonly (BookCell | undefined)[];
  years: readonly Pick<Named, 'name'>[];
  /** What stands over the words the rows begin with. */
  heading: Heading | null;
  /** The rows are funds of sponsors, or a title names the one vehicle whose plan it is. */
  areParts: boolean;
  lists: TermLists;
}

/** What the parts of a plan are of: a strategy, a region, a manager. */
const PARTED_BY: ReadonlySet<string> = new Set([...Object.keys(GROUPED_BY), 'dealType', 'sponsor']);
const isOverParts = (heading: Heading): boolean =>
  (['fund', 'deal', 'commitment'] as const).some((kind) =>
    fieldsOfHeading(kind, heading).some(({ field }) => field !== null && PARTED_BY.has(field)),
  );

/** What says that some commitments by year are planned: the words around them. */
const OF_COMMITMENTS = /\b(?:commitments?|pacing)\b/i;
export const ofCommitments = <Said extends { text: string }>(
  words: readonly Said[],
): Said | undefined => words.find(({ text }) => OF_COMMITMENTS.test(text));

/**
 * Whether a table is such a plan with one line for the whole: "Total commitments" over 2027 and
 * 2028. By that line alone it would be the commitment of somebody at the end of each year.
 */
export function isPlanByYear(table: GridTable, words: readonly { text: string }[]): boolean {
  const { grid, columns, header, end } = table;
  const years = columns.filter(({ heading: { isYear } }) => isYear);
  if (years.length === 0 || ofCommitments(words) === undefined) return false;
  const isPlan =
    words.some(({ text }) => OF_A_PLAN.test(text)) ||
    years.some(({ heading: { text } }) => saysOfYear(text) === 'planned');
  if (!isPlan) return false;
  const lines = grid.rows.slice(header + 1, end).filter((row) => {
    const label = row.find(({ kind }) => kind !== 'empty')?.text ?? '';
    return isOfPlan(label) && years.some(({ index }) => isValue(row[index]));
  });
  return lines.length === 1;
}

/** Where the plan of one vehicle stands, and whether it adds its parts up; or why none of its rows is one. */
export type WholePlan = { row: number; isSum: boolean } | { why: string };

const ONE_FIGURE = 'A commitment plan has one figure for each vehicle and year';
/** The first of some rows, with the words each begins with. */
function some(rows: readonly number[], label: (row: number) => string): string {
  const more = rows.length - 2;
  const shown = rows
    .slice(0, more > 1 ? 2 : rows.length)
    .map((row) => `row ${String(row + 1)} "${label(row)}"`);
  return listed(more > 1 ? [...shown, `${String(more)} more`] : shown);
}

/**
 * The row with the plan of a vehicle as a whole: the total of its parts, or the one line that says
 * what is planned. Null where the rows can be of several vehicles, or of anything else.
 */
export function wholePlan(plan: PlanRows): WholePlan | null {
  const { label, cells, years, heading, lists } = plan;
  // A model has a line for what is called and what comes back beside each "New commitments".
  const said = plan.rows.filter((row) => plan.words(row).some((text) => OF_COMMITMENTS.test(text)));
  const rows = said.length > 1 ? said : plan.rows;
  const counted = rows.filter((row) => !isOfWhich(label(row)));
  const own = counted.filter((row) => isOfPlan(label(row)));
  const [only, another] = own;
  if (only !== undefined && another === undefined) return { row: only, isSum: false };
  const parts = counted.filter((row) => !isTotal(label(row)));
  const total = counted.filter((row) => isTotal(label(row)) && row > (parts[0] ?? 0)).at(-1);
  const over = parts.filter((row) => total === undefined || row < total);
  if (over.length === 0) return null;
  const cases = over.filter((row) => isOtherCase(label(row)));
  if (cases.length > 0)
    return {
      why: `It gives more than one plan for each year (${some(over, label)}). ${ONE_FIGURE}: leave only the lines of the one to keep, and load the file again.`,
    };
  const known = over.filter((row) => groupedBy(label(row), lists) !== null);
  const areParts =
    plan.areParts || known.length * 2 > over.length || (heading !== null && isOverParts(heading));
  if (!areParts) return null;
  if (total === undefined)
    return {
      why: `It plans commitments for each year in parts (${some(over, label)}), and no line adds them up. ${ONE_FIGURE}: add a line "Total" under them and load the file again.`,
    };
  for (const [i, { name }] of years.entries()) {
    const said = apartFrom(
      cells(total)[i],
      over.map((row) => cells(row)[i]),
    );
    if (said?.isApart === true)
      return {
        why: `It plans commitments for each year in parts, and the total in row ${String(total + 1)} is not what they add up to for ${name}: it states ${said.stated}, and they come to ${said.sum}. ${ONE_FIGURE}, so nothing on it is read until the two agree.`,
      };
  }
  return { row: total, isSum: true };
}

/** Whether a row says anything under the years. */
export const hasFigure = (cells: readonly (BookCell | undefined)[]): boolean => cells.some(isValue);

/**
 * What is said of a plan that nobody is named for, where another sheet of the file gives the plan
 * of each vehicle: the same plan by strategy, and not one more.
 */
export function besideVehicles(plan: BookSheet, sheets: readonly BookSheet[]): BookFinding | null {
  const isPlan = ({ kind, use }: BookSheet): boolean => use && kind === 'commitment_plan';
  if (!isPlan(plan) || !plan.needs.some(({ field }) => field === 'vehicle')) return null;
  const other = sheets.find(
    (sheet) =>
      sheet !== plan && isPlan(sheet) && sheet.columns.some(({ field }) => field === 'vehicle'),
  );
  if (other === undefined) return null;
  return say(
    'plan_by_year',
    'warning',
    `It plans commitments for each year and names no vehicle, and "${other.name}" gives the plan of each. A commitment plan is kept by vehicle and year, so nothing on this one is read.`,
  );
}
