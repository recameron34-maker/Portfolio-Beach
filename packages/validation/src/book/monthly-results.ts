import type { BookFinding } from '@pb/contracts';
import { coversOf } from './covers.js';
import { OVER_A_YEAR } from './figures.js';
import { fieldsOfHeading, readHeading } from './headings.js';
import { listed, say } from './say.js';
import type { TableColumn } from './table.js';

/*
 * The results of a company for a month and for the year to date (decision 0041, D51), as its
 * finance team sends them each month. The record keeps the last twelve months, so there is nothing
 * to read, and it is said in those words: with a day over each column, as a person was told to
 * write there, the month would be offered as twelve.
 */

/** So many of the columns are named; the rest are counted. */
const COLUMNS_SAID = 3;

/** Whether the lines are the results of a company: its revenue or its EBITDA is one of them. */
const areResults = (labels: Iterable<string>): boolean =>
  [...labels].some((text) => {
    const [first] = fieldsOfHeading('quarter', readHeading(text));
    return OVER_A_YEAR.has(first?.field ?? '');
  });

/** Of columns that run for a part of a year only, over the results of a company: that nothing is kept of them. */
export function resultsOfPart(
  columns: readonly TableColumn[],
  labels: Iterable<string>,
): BookFinding | null {
  const timed = columns.flatMap(({ letter, heading }) => {
    const length = coversOf(heading)?.length;
    return length === undefined ? [] : [{ letter, heading, length }];
  });
  const isPart = timed.every(({ length }) => ['month', 'quarter', 'part'].includes(length));
  if (timed.length === 0 || !isPart || !areResults(labels)) return null;
  const more = timed.length - COLUMNS_SAID;
  const said = timed
    .slice(0, more > 1 ? COLUMNS_SAID : timed.length)
    .map(({ letter, heading }) => `${letter} "${heading.text}"`);
  const which = listed(more > 1 ? [...said, `${String(more)} more`] : said);
  return say(
    'part_of_a_year',
    'warning',
    `It gives the results of a company for part of a year (${which}), and the record keeps the last twelve months only, so nothing on it is read. Add the figures for the last twelve months.`,
  );
}
