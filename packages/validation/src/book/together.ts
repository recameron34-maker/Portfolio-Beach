import { contentsOf } from './contents.js';
import type { ColumnUse } from './recognize.js';
import type { GridTable, TableColumn } from './table.js';
import { meansAll } from './total-names.js';

/*
 * The figures of all companies or of the whole book together (decision 0041, D51). "All portfolio
 * companies taken together" over revenue by quarter, and an export with a line for "Total", one for
 * "Co-invest" and one for "Primaries", name no company and no fund, and the reader asked which one
 * they are of, with the word on the tab for an answer. Whoever gave one put the revenue of nine
 * companies into it.
 */

const SEVERAL = String.raw`(?:portfolio |active |underlying |held )?(?:companies|investments|holdings|positions|assets|deals)`;
/** Words that say the results of companies are of all of them. "Portfolio KPIs" over one of them does not. */
const COMPANIES_TOGETHER = [
  new RegExp(
    String.raw`\b(?:all|combined|aggregated?|total|average|median|weighted) (?:of )?(?:the |our )?${SEVERAL}\b`,
    'i',
  ),
  new RegExp(
    String.raw`\b(?:${SEVERAL}|portfolio|book)\b[^.;]{0,20}\b(?:together|combined|aggregated?|on average|as a whole|in total|weighted average|average|median|totals?)\b`,
    'i',
  ),
  /\b(?:the|our) (?:whole|entire) (?:portfolio|book)\b|^(?:in )?aggregate(?:d|s)?(?: (?:results?|figures?|kpis?|financials?|performance))?$/i,
];
/** Whether a title or a tab says that the results under it are of all companies together. */
export const areOfAll = (text: string): boolean =>
  COMPANIES_TOGETHER.some((words) => words.test(text.trim()));

/** The kinds of investment a book is split into, as a report has a line for each. */
const A_PART =
  /^(?:(?:direct )?co ?invest(?:s|ment|ments)?|primar(?:y|ies)|secondar(?:y|ies)|(?:primary |sponsor )?funds?|directs?|direct (?:deals|investments)|credit|private credit|direct lending|equity|(?:continuation|single asset) (?:vehicles?|funds?)|cvs?|gp leds?|programmes?|programs?|portfolio|vehicles?|co invest and secondaries)$/;
const isPart = (text: string): boolean =>
  A_PART.test(
    text
      .toLowerCase()
      .replace(/[^a-z]+/g, ' ')
      .trim(),
  );

/**
 * The column that says of each figure how much of the book it is of, a total and the parts of it
 * and nothing else, with the word it has for all. A list of funds with "Total" among them is none,
 * for the funds have names.
 */
export function levelIn(
  table: GridTable,
  columns: readonly ColumnUse[],
): { column: TableColumn; text: string } | null {
  const contents = contentsOf(table);
  const read = new Set(
    columns.flatMap(({ field, column }) => (field === null ? [] : column.letter)),
  );
  for (const column of table.columns) {
    if (read.has(column.letter)) continue;
    const { texts = new Set<string>(), numbers = 0, dates = 0 } = contents.get(column.index) ?? {};
    const levels = [...texts];
    const text = levels.find(meansAll);
    if (numbers + dates > 0 || text === undefined || column.heading.text === '') continue;
    if (levels.every((one) => meansAll(one) || isPart(one))) return { column, text };
  }
  return null;
}
